/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 파티 기록(함께한 판, 같이 이긴 판). 이 기기 localStorage(skalafps.party.v1)에만 남기고 포인트와 상관없다(docs/PARTY_PLAN.md 7절).
 *          마이페이지 기록 탭의 '파티 기록' 칸도 여기서 만든다. 계정이 바뀌면(계정을 만든 시각 createdAt이 다르면) 0부터 다시 센다.
 */
import { h, setText } from './dom.js';
import { uiIcon } from './icons.js';
import { t, fmtNum } from '../core/i18n.js';

export const PARTY_STATS_KEY = 'skalafps.party.v1';

function defaultStore() {
  try { return globalThis.localStorage || null; } catch (_) { return null; }
}
const whoOf = (profile) => (profile && Number.isFinite(Number(profile.createdAt)) ? String(Number(profile.createdAt)) : '');
const countOf = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

/** 이 계정의 파티 기록 → { games, wins }. 다른 계정의 기록이거나 모양이 틀리면 0 */
export function readPartyStats(profile, store = defaultStore()) {
  const who = whoOf(profile);
  let raw = null;
  try { raw = store ? JSON.parse(store.getItem(PARTY_STATS_KEY) || 'null') : null; } catch (_) { raw = null; }
  if (!who || !raw || typeof raw !== 'object' || raw.v !== 1 || raw.who !== who) return { games: 0, wins: 0 };
  const games = countOf(raw.games);
  return { games, wins: Math.min(countOf(raw.wins), games) };
}

/** 한 판을 더한다(res = 두뇌 noteMatch의 { games, wins }) → 새 기록 */
export function addPartyStats(profile, res, store = defaultStore()) {
  const who = whoOf(profile);
  const cur = readPartyStats(profile, store);
  if (!who || !res) return cur;
  const next = { games: cur.games + (res.games ? 1 : 0), wins: cur.wins + (res.games && res.wins ? 1 : 0) };
  try { if (store) store.setItem(PARTY_STATS_KEY, JSON.stringify({ v: 1, who, games: next.games, wins: next.wins })); } catch (_) { /* 저장소가 가득 참 */ }
  return next;
}

/** 마이페이지 기록 탭의 '파티 기록' 칸 → { el, render(profile) } */
export function createPartyStatsPanel() {
  const games = h('dd', { class: 'sk-party-games', text: '0' });
  const wins = h('dd', { class: 'sk-party-wins', text: '0' });
  const el = h('section', { class: 'sk-panel sk-steel sk-my-party' },
    h('h2', { class: 'sk-panel-title' }, uiIcon('squad'), t('room.party.stats.title')),
    h('dl', { class: 'sk-my-stats' },
      h('div', { class: 'sk-my-stat' }, h('dt', { text: t('room.party.stats.games') }), games),
      h('div', { class: 'sk-my-stat' }, h('dt', { text: t('room.party.stats.wins') }), wins)),
    h('p', { class: 'sk-set-hint', text: t('room.party.stats.note') }));
  return {
    el,
    render(profile) {
      const s = readPartyStats(profile);
      setText(games, fmtNum(s.games));
      setText(wins, fmtNum(s.wins));
    }
  };
}
