/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 전투 분석 장비 표시의 DOM 없는 계산. 맞힌 적의 남은 체력·방금 깎은 양·3초 안에 이어 맞힌 피해 합계와,
 *          조준만 한 적의 체력 표시 값을 만든다. 그리기는 ui/hud.js(hud.enemyIntel)가 한다.
 */
import { clamp, num } from './dom.js';

/** 같은 적을 이 시간(ms) 안에 다시 맞히면 피해를 더한다 */
export const INTEL_WINDOW_MS = 3000;
/** 마지막으로 맞힌 뒤 표시가 떠 있는 시간(ms) */
export const INTEL_SHOW_MS = 2500;
/** 남은 체력이 이 비율 이하면 막대를 위험 색으로 그린다 */
export const INTEL_LOW = 0.25;

const int = (v, d = 0) => Math.round(num(v, d));

/** 피해 숫자 글자: 34 → '−34'(빼기 기호는 U+2212, 콜아웃 '반샷! −50'과 같다) */
export function intelDamageText(n) {
  return `−${Math.max(0, int(n))}`;
}

function base(o) {
  const maxHp = Math.max(1, int(o.maxHp, 100));
  return { key: o.key == null ? '' : String(o.key), maxHp };
}

/**
 * 맞힌 결과 하나를 표시 값으로 바꾼다.
 * prev = 앞의 표시 값(없으면 null), o = { key, hp, maxHp, amount, head, half, kill }, now = 지금 시각(ms).
 * 같은 적(key)을 INTEL_WINDOW_MS 안에 다시 맞혔으면 total·hits가 이어진다. 처치한 뒤의 타격(부활한 적)은 새로 센다.
 * → { key, passive:false, hp, maxHp, ratio, chip, amount, total, hits, head, half, kill, at, hpText, hitText, totalText }
 *   ratio = 남은 체력 비율(0~1), chip = 방금 깎은 비율(막대에서 잠깐 보이는 조각), totalText는 두 번째 타격부터 채운다.
 */
export function intelHit(prev, o, now = 0) {
  if (!o || typeof o !== 'object') return null;
  const { key, maxHp } = base(o);
  const kill = !!o.kill || !(num(o.hp, 0) > 0);
  const hp = kill ? 0 : clamp(int(o.hp), 1, maxHp);
  const amount = Math.max(0, int(o.amount));
  const t = num(now, 0);
  const chain = !!prev && !prev.passive && !prev.kill && key !== '' && prev.key === key && t >= prev.at && t - prev.at <= INTEL_WINDOW_MS;
  const total = (chain ? prev.total : 0) + amount;
  const hits = (chain ? prev.hits : 0) + 1;
  const before = Math.min(maxHp, hp + amount);
  return {
    key, passive: false, hp, maxHp, ratio: hp / maxHp, chip: (before - hp) / maxHp,
    amount, total, hits, head: !!o.head, half: !!(o.half || o.halfShot), kill, at: t,
    hpText: String(hp), hitText: intelDamageText(amount), totalText: hits > 1 ? intelDamageText(total) : '',
  };
}

/**
 * 조준만 한 적의 표시 값(피해 숫자 없음). o = { key, hp, maxHp }. 체력을 모르거나 0 이하면 null
 * → { key, passive:true, hp, maxHp, ratio, chip:0, …, hpText, hitText:'', totalText:'' }
 */
export function intelAim(o) {
  if (!o || typeof o !== 'object' || o.hp == null || o.hp === '' || !Number.isFinite(Number(o.hp))) return null;
  const { key, maxHp } = base(o);
  const hp = clamp(int(o.hp), 0, maxHp);
  if (hp <= 0) return null;
  return {
    key, passive: true, hp, maxHp, ratio: hp / maxHp, chip: 0,
    amount: 0, total: 0, hits: 0, head: false, half: false, kill: false, at: 0,
    hpText: String(hp), hitText: '', totalText: '',
  };
}

/**
 * 지금 그릴 값을 고른다: 맞힌 표시가 아직 떠 있으면(INTEL_SHOW_MS 안) 그것, 아니면 조준 표시, 둘 다 없으면 null.
 * 맞힌 표시가 떠 있는 동안에는 다른 적을 조준해도 바꾸지 않는다(피해 숫자가 중간에 사라지지 않게).
 */
export function intelPick(hit, aim, now = 0) {
  const t = num(now, 0);
  if (hit && !hit.passive && t >= hit.at && t - hit.at < INTEL_SHOW_MS) return hit;
  return aim && aim.passive ? aim : null;
}

/** 표시 상태 이름: 'aim'(조준만) · 'kill'(처치) · 'hit'(맞힘). 값이 없으면 '' */
export function intelState(v) {
  return !v ? '' : v.passive ? 'aim' : v.kill ? 'kill' : 'hit';
}
