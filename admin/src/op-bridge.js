/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 콘솔 탭 다리(docs/ADMIN_INGAME_PLAN.md 7.4). 방 쪽에서 연 운영자 게임 탭이 postMessage로 부탁하면,
 *          콘솔 탭이 자기 로그인으로 관리자 RPC를 부르고 결과(평범한 JSON)만 돌려준다. 관리자 토큰은 이 탭 밖으로 나가지 않는다.
 *          받는 조건: 보낸 창이 이 콘솔이 연 운영자 탭이고, origin이 게임 주소(site.url)의 origin이며, 모양이 { wh:'op', v:1, id, cmd, args }일 때.
 *          허용한 명령만 처리하고 그 밖은 UNKNOWN으로 답한다. 받은 요청은 콘솔의 자리 비움 시계를 늦춘다. DOM에 닿지 않는다(시험하기 쉽게).
 */
import { roomRow, toMs } from './model.js';

export const OP_BRIDGE = Object.freeze({
  WH: 'op',
  V: 1,
  ID_MAX: 40,
  MAX_TABS: 8,
  TARGET_MAX: 120,
  DETAIL_KEYS: 12,
  DETAIL_TEXT: 200,
  DETAIL_JSON: 1500,
  INBOX_MAX: 20,
  INBOX_DEFAULT: 10,
  AUDIT_MAX: 30,
  AUDIT_DEFAULT: 10,
  LOOKUP_LIMIT: 30,
  BODY_MAX: 200
});

/** 게임 탭이 기록을 부탁할 수 있는 관리 기록 이름(그 밖은 BAD_ARGS) */
export const OP_AUDIT_ACTIONS = Object.freeze(['op.kick', 'op.mute', 'op.unmute', 'op.say', 'op.close']);

/** 다리가 받는 명령 이름 */
export const OP_COMMANDS = Object.freeze(['ping', 'audit', 'lookup', 'player', 'honor', 'rooms', 'overview', 'inbox', 'audit_list']);

/** api.js 실패 이유 → 게임에 돌려줄 오류 코드 */
const ERROR_OF = Object.freeze({
  notFound: 'NOT_FOUND', invalid: 'INVALID', network: 'NETWORK', server: 'SERVER', missing: 'MISSING', rate: 'RATE',
  spectateOff: 'ROOMS_OFF', spectateRelay: 'ROOMS_RELAY', spectateDb: 'SERVER', config: 'CONFIG'
});

class BadArgs extends Error {}
const bad = () => { throw new BadArgs('BAD_ARGS'); };

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const strList = (v, max = 16) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, max).map((x) => x.slice(0, 40)) : []);

/** 게임 주소 → origin. 쓸 수 없으면 '' */
export function gameOriginOf(gameUrl) {
  try { return /^https?:\/\//.test(String(gameUrl || '')) ? new URL(gameUrl).origin : ''; } catch (_) { return ''; }
}

/** 개수 인자: 정수로 바꿔 1..max 안에 넣는다. 없으면 기본값 */
export function clampCount(v, def, max) {
  if (v == null || v === '') return def;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return def;
  return Math.max(1, Math.min(max, n));
}

/** 기록 detail: 평범한 객체, 키 12개까지, 값은 글자(200자)·유한한 숫자·참거짓·null만. 그 밖은 BAD_ARGS */
export function cleanDetail(raw) {
  if (raw == null) return {};
  if (!isObj(raw) || Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null) bad();
  const keys = Object.keys(raw);
  if (keys.length > OP_BRIDGE.DETAIL_KEYS) bad();
  const out = {};
  for (const k of keys) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(k)) bad();
    const v = raw[k];
    if (v === null || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string') out[k] = v.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, OP_BRIDGE.DETAIL_TEXT);
    else bad();
  }
  if (JSON.stringify(out).length > OP_BRIDGE.DETAIL_JSON) bad();
  return out;
}

/* ------------------------------------------------------------------ 결과를 평범한 JSON으로(토큰 같은 칸은 넣지 않는다) */

function playerItem(p) {
  return { id: num(p.id), name: str(p.name, 40), points: num(p.points), coins: num(p.coins), createdAt: toMs(p.createdAt), providers: strList(p.providers, 4) };
}

function statsOnly(s) {
  const out = {};
  if (!isObj(s)) return out;
  for (const k of Object.keys(s).slice(0, 32)) if (typeof s[k] === 'number' && Number.isFinite(s[k])) out[k.slice(0, 32)] = s[k];
  return out;
}

function playerDetail(d) {
  const p = isObj(d.player) ? d.player : {};
  return {
    player: {
      id: num(p.id), name: str(p.name, 40), points: num(p.points), coins: num(p.coins),
      ownedCount: Array.isArray(p.owned) ? p.owned.length : 0,
      stats: statsOnly(p.stats), feedbackBlocked: !!p.feedbackBlocked,
      createdAt: toMs(p.createdAt), updatedAt: toMs(p.updatedAt), providers: strList(p.providers, 4)
    },
    pointsLog: (Array.isArray(d.pointsLog) ? d.pointsLog : []).filter(isObj).slice(0, 10).map((r) => ({
      at: toMs(r.at), type: r.type === 'match' ? 'match' : 'adjust', delta: num(r.delta), before: num(r.before), after: num(r.after),
      mode: str(r.mode, 20), map: str(r.map, 40), actor: str(r.actor, 80)
    })),
    orders: (Array.isArray(d.orders) ? d.orders : []).filter(isObj).slice(0, 5).map((o) => ({
      at: toMs(o.at), product: str(o.product, 40), amount: num(o.amount), coins: num(o.coins), status: str(o.status, 20)
    }))
  };
}

function overviewData(d) {
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, num(isObj(o) ? o[k] : 0)]));
  const n = isObj(d.lastNotice) ? d.lastNotice : null;
  return {
    now: toMs(d.now),
    players: pick(d.players, ['total', 'new24h', 'new7d']),
    feedback: pick(d.feedback, ['open', 'hold', 'total']),
    orders: pick(d.orders, ['done7d', 'amount7d', 'open']),
    coins: pick(d.coins, ['purchased7d', 'spent7d']),
    lastNotice: n ? { at: toMs(n.at), text: str(n.text, 120), by: str(n.by, 120) } : null
  };
}

function inboxData(d) {
  const c = isObj(d.counts) ? d.counts : {};
  return {
    items: (Array.isArray(d.items) ? d.items : []).filter(isObj).map((f) => ({
      id: num(f.id), playerId: f.playerId == null ? null : num(f.playerId), name: str(f.name, 40), kind: str(f.kind, 12), status: str(f.status, 12),
      body: str(f.body, OP_BRIDGE.BODY_MAX), replied: typeof f.reply === 'string' && f.reply.trim() !== '', createdAt: toMs(f.createdAt)
    })),
    total: num(d.total),
    counts: { new: num(c.new), read: num(c.read), done: num(c.done), hold: num(c.hold) }
  };
}

function auditData(d) {
  return {
    items: (Array.isArray(d.items) ? d.items : []).filter(isObj).map((a) => ({
      id: num(a.id), at: toMs(a.at), actorEmail: str(a.actorEmail, 120), action: str(a.action, 40), target: str(a.target, 120),
      detail: (() => { try { return isObj(a.detail) ? JSON.parse(JSON.stringify(a.detail).slice(0, 4000)) : {}; } catch (_) { return {}; } })()
    })),
    total: num(d.total)
  };
}

function roomsData(r) {
  return {
    now: num(r.now),
    // 허브 이름은 비밀번호 방의 비밀 값을 담으므로 보내지 않는다(방 번호만)
    rooms: (Array.isArray(r.rooms) ? r.rooms : []).map(roomRow).filter(Boolean).map((x) => ({
      id: x.id, name: x.name, mode: x.mode, map: x.map, players: x.players, max: x.max, status: x.status, locked: x.locked, since: x.since
    }))
  };
}

/* ------------------------------------------------------------------ 다리 */

/**
 * @param {{ api, win?:Window, onActivity?:()=>void, onAuthLost?:()=>void, onConnect?:()=>void, now?:()=>number }} o
 *   api: createConsoleApi()의 결과(config.gameUrl, state(), rpc(), listRooms())
 *   onActivity: 받은 요청마다(자리 비움 시계 늦추기), onAuthLost: RPC가 로그인 문제로 실패했을 때, onConnect: 운영자 탭의 첫 ping
 */
export function createOpBridge({ api, win = globalThis.window, onActivity = () => {}, onAuthLost = () => {}, onConnect = () => {}, now = Date.now } = {}) {
  let tabs = [];
  let retired = [];            // 로그아웃 전에 연 탭: 무엇을 물어도 SIGNED_OUT만 답한다(다음에 로그인한 사람의 권한을 쓰지 않게)
  let active = false;
  let listening = false;
  const greeted = new Set();   // 첫 ping을 알린 탭(같은 탭은 한 번만)

  const origin = () => gameOriginOf(api && api.config && api.config.gameUrl);
  const prune = () => { tabs = tabs.filter((w) => w && !w.closed); retired = retired.filter((w) => w && !w.closed); };
  const signedIn = () => active && !!api && api.state().signedIn && api.state().step === 'ready';

  async function call(fn, args) {
    const r = await api.rpc(fn, args);
    if (r.ok) return { ok: true, data: isObj(r.data) ? r.data : {} };
    return { ok: false, reason: r.reason };
  }

  /** 명령 하나를 처리한다. → { ok:true, data } | { ok:false, error } */
  async function run(cmd, args, source) {
    const a = isObj(args) ? args : {};
    let r;
    switch (cmd) {
      case 'ping': {
        if (!greeted.has(source)) { greeted.add(source); try { onConnect(); } catch (_) { /* 알림 실패는 무시 */ } }
        return { ok: true, data: { email: str(api.state().email, 320), at: now() } };
      }
      case 'audit': {
        if (!OP_AUDIT_ACTIONS.includes(a.action)) bad();
        if (a.target != null && typeof a.target !== 'string') bad();
        const target = a.target == null ? null : a.target.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, OP_BRIDGE.TARGET_MAX);
        r = await call('fps_admin_audit_add', { p_action: a.action, p_target: target || null, p_detail: cleanDetail(a.detail) });
        return r.ok ? { ok: true, data: { id: num(r.data.id), at: toMs(r.data.at) } } : r;
      }
      case 'lookup': {
        if (typeof a.q !== 'string') bad();
        const q = a.q.trim();
        if (!q || q.length > 24) bad();
        r = await call('fps_admin_players_search', { p_query: q, p_limit: OP_BRIDGE.LOOKUP_LIMIT });
        return r.ok ? { ok: true, data: { items: (Array.isArray(r.data.items) ? r.data.items : []).filter((p) => isObj(p) && Number.isSafeInteger(p.id)).map(playerItem) } } : r;
      }
      case 'player': {
        const id = typeof a.id === 'string' && /^#?\d{1,15}$/.test(a.id.trim()) ? Number(a.id.trim().replace('#', '')) : a.id;
        if (!Number.isSafeInteger(id) || id <= 0) bad();
        r = await call('fps_admin_player_detail', { p_id: id });
        return r.ok ? { ok: true, data: playerDetail(r.data) } : r;
      }
      case 'honor': {
        if (typeof a.name !== 'string' || typeof a.honor !== 'string') bad();
        const name = a.name.trim();
        if (name.length < 2 || name.length > 12 || !/^[a-z0-9_]{1,32}$/.test(a.honor)) bad();
        if (a.on != null && typeof a.on !== 'boolean') bad();
        r = await call('fps_admin_set_honor', { p_name: name, p_honor: a.honor, p_on: a.on !== false });
        return r.ok ? { ok: true, data: { id: num(r.data.id), name: str(r.data.name, 40), honors: strList(r.data.honors), changed: !!r.data.changed } } : r;
      }
      case 'rooms': {
        const lr = await api.listRooms();
        return lr.ok ? { ok: true, data: roomsData(lr) } : { ok: false, reason: lr.reason };
      }
      case 'overview': {
        r = await call('fps_admin_overview', {});
        return r.ok ? { ok: true, data: overviewData(r.data) } : r;
      }
      case 'inbox': {
        const n = clampCount(a.n, OP_BRIDGE.INBOX_DEFAULT, OP_BRIDGE.INBOX_MAX);
        r = await call('fps_admin_feedback_list', { p_status: 'new', p_kind: null, p_query: null, p_offset: 0, p_limit: n });
        return r.ok ? { ok: true, data: inboxData(r.data) } : r;
      }
      case 'audit_list': {
        const n = clampCount(a.n, OP_BRIDGE.AUDIT_DEFAULT, OP_BRIDGE.AUDIT_MAX);
        r = await call('fps_admin_audit_list', { p_action: null, p_offset: 0, p_limit: n });
        return r.ok ? { ok: true, data: auditData(r.data) } : r;
      }
      default:
        return { ok: false, error: 'UNKNOWN' };
    }
  }

  /** window 'message' 하나를 처리한다. 받지 않는 메시지면 false(답하지 않는다), 받으면 답을 보낸 뒤 true */
  async function handle(event) {
    const gameOrigin = origin();
    if (!event || !gameOrigin || event.origin !== gameOrigin) return false;
    prune();
    const source = event.source;
    const isRetired = !!source && !tabs.includes(source) && retired.includes(source);
    if (!source || (!tabs.includes(source) && !isRetired)) return false;
    const d = event.data;
    if (!isObj(d) || d.wh !== OP_BRIDGE.WH || d.v !== OP_BRIDGE.V || typeof d.id !== 'string' || !d.id || d.id.length > OP_BRIDGE.ID_MAX) return false;
    const reply = (body) => {
      try { source.postMessage({ wh: OP_BRIDGE.WH, v: OP_BRIDGE.V, id: d.id, ...body }, gameOrigin); } catch (_) { /* 탭이 닫힘 */ }
    };
    if (isRetired || !signedIn()) { reply({ ok: false, error: 'SIGNED_OUT' }); return true; }
    try { onActivity(); } catch (_) { /* 무시 */ }
    const cmd = typeof d.cmd === 'string' ? d.cmd : '';
    let out;
    try {
      out = OP_COMMANDS.includes(cmd) ? await run(cmd, d.args, source) : { ok: false, error: 'UNKNOWN' };
    } catch (err) {
      out = { ok: false, error: err instanceof BadArgs ? 'BAD_ARGS' : 'FAILED' };
    }
    if (!out.ok && out.reason) {
      if (out.reason === 'expired' || out.reason === 'denied') {
        reply({ ok: false, error: 'EXPIRED' });
        try { onAuthLost(); } catch (_) { /* 무시 */ }
        return true;
      }
      out = { ok: false, error: ERROR_OF[out.reason] || 'FAILED' };
    }
    if (!signedIn() && out.ok) { reply({ ok: false, error: 'SIGNED_OUT' }); return true; }
    reply(out.ok ? { ok: true, data: out.data } : { ok: false, error: out.error });
    return true;
  }

  const listener = (event) => { handle(event).catch(() => { /* 답을 못 보내도 콘솔은 계속 */ }); };

  return {
    /** 로그인 뒤: 듣기 시작(리스너는 한 번만 단다) */
    start() {
      active = true;
      if (!listening && win && typeof win.addEventListener === 'function') { win.addEventListener('message', listener); listening = true; }
    },
    /** 로그아웃: 명령을 받지 않는다. 리스너는 남겨 열린 운영자 탭에 SIGNED_OUT을 답한다 */
    // 로그아웃: 다른 관리자가 같은 콘솔 탭에 로그인해도 앞 사람이 연 운영자 탭이 그 권한을 쓰지 않게 탭 목록도 비운다
    stop() { active = false; retired = retired.concat(tabs); tabs = []; greeted.clear(); },
    /** 리스너까지 떼고 탭 목록을 비운다 */
    dispose() {
      active = false;
      if (listening && win) win.removeEventListener('message', listener);
      listening = false;
      tabs = [];
      retired = [];
      greeted.clear();
    },
    /** 이 콘솔이 연 운영자 탭을 등록한다(이 창이 보낸 메시지만 받는다) */
    register(tab) {
      if (!tab) return;
      prune();
      if (!tabs.includes(tab)) tabs.push(tab);
      if (tabs.length > OP_BRIDGE.MAX_TABS) tabs = tabs.slice(-OP_BRIDGE.MAX_TABS);
    },
    tabCount() { prune(); return tabs.length; },
    handle
  };
}
