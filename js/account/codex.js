/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기 도감(이 기기에만 저장). 만난 좀비·보스와 본 증강, 내가 잡은 수·고른 수를 쌓는다(요청 2026-12-03).
 *          서버 프로필(fps_save_profile)에는 싣지 않는다. 판 진행(horde/client.js)이 모아 보내고 요원 기록부의 도감 칸(ui/codex.js)이 읽는다.
 */
import { resolveStorage } from './store.js';

export const CODEX_KEY = 'skalafps.codex.v1';
/** z = 일반 좀비 종류(rules.js ZOMBIE_TYPES), b = 보스(bosses.js), c = 증강 카드(cards.js), u = 열린 것(hard = 하드 난이도. 노말 이상에서 사신을 잡으면 열린다) */
export const CODEX_KINDS = Object.freeze(['z', 'b', 'c', 'u']);
const ID_MAX = 40;
const N_MAX = 1000000000;

const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** 도감 id로 쓸 수 있는 값. __proto__는 객체 키로 넣으면 프로토타입을 건드리므로 막는다 */
const okId = (id) => typeof id === 'string' && id.length >= 1 && id.length <= ID_MAX && id !== '__proto__';
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.min(N_MAX, Math.floor(v)) : 0);

/**
 * 어떤 값이 들어와도 온전한 도감을 돌려준다.
 * 형식: { z: { [좀비 종류]: { at, n } }, b: { [보스 id]: { at, n } }, c: { [증강 id]: { at, n } }, u: { [열린 것]: { at, n } } }
 * at = 처음 만난(본) 시각(ms), n = 내가 잡은 수(증강은 고른 수)
 */
export function normalizeCodex(raw) {
  const src = isRecord(raw) ? raw : {};
  const out = { z: {}, b: {}, c: {}, u: {} };
  for (const k of CODEX_KINDS) {
    const m = isRecord(src[k]) ? src[k] : {};
    for (const id of Object.keys(m)) {
      if (!okId(id) || !isRecord(m[id])) continue;
      out[k][id] = { at: Number.isFinite(m[id].at) && m[id].at > 0 ? Math.floor(m[id].at) : 0, n: count(m[id].n) };
    }
  }
  return out;
}

/**
 * delta = { z: { [id]: 더할 수 }, b: {…}, c: {…} }를 codex에 더한다(0이어도 처음이면 만난 것으로 남긴다). → 바뀌었으면 true
 */
export function addCodex(codex, delta, now = Date.now()) {
  let changed = false;
  for (const k of CODEX_KINDS) {
    const m = isRecord(delta) && isRecord(delta[k]) ? delta[k] : null;
    if (!m) continue;
    for (const id of Object.keys(m)) {
      if (!okId(id)) continue;
      const add = count(m[id]);
      const cur = codex[k][id];
      if (!cur) { codex[k][id] = { at: now, n: add }; changed = true; }
      else if (add) { cur.n = Math.min(N_MAX, cur.n + add); changed = true; }
    }
  }
  return changed;
}

function freeze(o) {
  for (const k of CODEX_KINDS) { for (const id of Object.keys(o[k])) Object.freeze(o[k][id]); Object.freeze(o[k]); }
  return Object.freeze(o);
}

/** opts.storage: localStorage와 같은 객체(null이면 저장하지 않고 이번 세션 메모리에만 둔다) */
export function createCodexStore({ storage } = {}) {
  const backing = resolveStorage(storage);
  let codex = load(null);
  let snap = null;

  /** 저장소의 도감. 읽지 못하면 fallback(없으면 빈 도감) */
  function load(fallback) {
    try {
      const raw = backing ? backing.getItem(CODEX_KEY) : null;
      return normalizeCodex(raw ? JSON.parse(raw) : null);
    } catch (_) {
      return fallback || normalizeCodex(null);
    }
  }
  function save() {
    try {
      if (backing) backing.setItem(CODEX_KEY, JSON.stringify(codex));
    } catch (_) { /* 용량 초과나 차단: 메모리의 값으로 계속 진행한다 */ }
  }

  return {
    /** 지금 도감(얼린 복사본) */
    get() {
      if (!snap) snap = freeze(normalizeCodex(codex));
      return snap;
    },
    /** 다른 탭이 쓴 것을 덮어쓰지 않게 저장소를 다시 읽고 더한다. → 바뀌었으면 true */
    note(delta, now = Date.now()) {
      if (backing) codex = load(codex);
      if (!addCodex(codex, delta, now)) return false;
      snap = null;
      save();
      return true;
    },
    /** 이 기기의 데이터 초기화 */
    clear() {
      codex = normalizeCodex(null);
      snap = null;
      try {
        if (backing) backing.removeItem(CODEX_KEY);
      } catch (_) { /* 저장소 차단 */ }
    }
  };
}
