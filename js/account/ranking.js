/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 랭킹(순위표) 읽기. 서버 함수 fps_rank_top(위에서 N명)과 fps_rank_me(내 순위, 내 기기 토큰으로만)를 불러 화면이 쓰기 좋은 모양으로 고른다.
 *          값은 게임 서버가 서명한 결과로 서버가 센 것만 쓴다(브라우저 전적은 쓰지 않는다). 모양이 틀린 줄은 버린다.
 *          같은 탭(종목, 기간)은 30초 동안 다시 묻지 않는다. 서버에 0010이 없으면(HTTP 404) 'closed', 연결 실패는 'offline'.
 *          계획은 docs/RANKING_PLAN.md, 서버 쪽은 supabase/migrations/0010_ranking.sql.
 */
/**
 *   const ranking = createRanking({ remote, token: () => store.token() });   // account.ranking
 *   await ranking.load('ffa', 'week', { fresh })   → { state, top, me }
 *     state  'ok' | 'closed'(서버에 랭킹 함수가 없음) | 'offline'(서버가 꺼졌거나 연결 실패) | 'error'(서버가 이상한 답) | 'invalid'(모르는 탭)
 *     top    normalizeTop 모양 또는 null
 *     me     normalizeMe 모양 또는 null(내 순위만 못 불렀을 때)
 *   ranking.clear()                                 저장해 둔 답을 비운다(로그인으로 계정을 바꿨을 때 등)
 */

/** 종목: 개인전 킬, 팀전 승리(팀전과 폭파 미션), 좀비 최고 스테이지 */
export const RANK_BOARDS = Object.freeze(['ffa', 'team', 'zombie']);
/** 기간: 이번 주(월요일 0시, 한국 시간), 이번 시즌(6주) */
export const RANK_PERIODS = Object.freeze(['week', 'season']);
/** fps_rank_me의 상태. 뜻은 0010의 fps_rank_me 주석 */
export const RANK_STATUSES = Object.freeze(['guest', 'excluded', 'none', 'review', 'few', 'zero', 'ranked', 'unlinked']);
/** 한 번에 보이는 줄 수(서버는 1~100) */
export const RANK_LIMIT = 50;
export const RANK_CACHE_MS = 30000;
/** 닉네임은 12자까지지만 서버 답을 그대로 믿지 않고 넉넉히 자른다 */
const NAME_MAX = 24;
const MAX_ROWS = 100;

/** 정수이고 [min, max] 안이면 그 값, 아니면 null */
function int(v, min = 0, max = 1e9) {
  return Number.isInteger(v) && v >= min && v <= max ? v : null;
}
const MS_MAX = 8.64e15;

/**
 * fps_rank_top의 답 → { board, period, key, starts, ends, now, minMatches, dailyMatches, live, rows:[{ rank, name, score, score2, matches }] }.
 * ok가 아니거나 종목, 기간을 모르면 null. 등수가 없거나 겹치는 줄, 이름이 빈 줄은 버리고 등수 순서로 둔다.
 */
export function normalizeTop(r) {
  if (!r || r.ok !== true || !RANK_BOARDS.includes(r.board) || !RANK_PERIODS.includes(r.period)) return null;
  const rows = [];
  const seen = new Set();
  for (const x of Array.isArray(r.rows) ? r.rows.slice(0, MAX_ROWS) : []) {
    if (!x || typeof x !== 'object') continue;
    const rank = int(x.rank, 1, 1e6);
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, NAME_MAX) : '';
    if (rank === null || !name || seen.has(rank)) continue;
    seen.add(rank);
    rows.push({ rank, name, score: int(x.score) ?? 0, score2: int(x.score2) ?? 0, matches: int(x.matches) ?? 0 });
  }
  rows.sort((a, b) => a.rank - b.rank);
  return {
    board: r.board,
    period: r.period,
    key: typeof r.key === 'string' ? r.key.slice(0, 16) : '',
    starts: int(r.starts, 0, MS_MAX),
    ends: int(r.ends, 0, MS_MAX),
    now: int(r.now, 0, MS_MAX),
    minMatches: int(r.minMatches, 0, 1000) ?? 0,
    dailyMatches: int(r.dailyMatches, 0, 1000) ?? 0,
    live: r.live === true,
    rows
  };
}

/**
 * fps_rank_me의 답 → { status, linked, rank, need, score, score2, matches, wins, kills, bestStage, minMatches }.
 * 기기 토큰이 틀렸다는 답(TOKEN_INVALID)은 손님으로 본다. 그 밖의 실패는 null. 모르는 상태는 'none'.
 * rank는 ranked, unlinked일 때만, need는 few일 때만 숫자다.
 */
export function normalizeMe(r) {
  if (!r) return null;
  if (r.ok !== true) return r.error === 'TOKEN_INVALID' ? normalizeMe({ ok: true, status: 'guest' }) : null;
  const status = RANK_STATUSES.includes(r.status) ? r.status : 'none';
  return {
    status,
    linked: r.linked === true,
    rank: status === 'ranked' || status === 'unlinked' ? int(r.rank, 1, 1e9) : null,
    need: status === 'few' ? int(r.need, 1, 1000) : null,
    score: int(r.score) ?? 0,
    score2: int(r.score2) ?? 0,
    matches: int(r.matches) ?? 0,
    wins: int(r.wins) ?? 0,
    kills: int(r.kills) ?? 0,
    bestStage: int(r.bestStage) ?? 0,
    minMatches: int(r.minMatches, 0, 1000) ?? 0
  };
}

/**
 * @param {object} o
 * @param {{ enabled:boolean, call:Function }} o.remote  js/account/remote.js
 * @param {() => string} o.token  이 기기의 토큰(내 순위를 물을 때만 보낸다)
 * @param {() => number} [o.now]
 * @param {number} [o.cacheMs]
 */
export function createRanking({ remote, token, now = () => Date.now(), cacheMs = RANK_CACHE_MS } = {}) {
  const enabled = !!(remote && remote.enabled && typeof remote.call === 'function');
  /** 'ffa|week' → { at, tok, value } */
  const cache = new Map();

  async function load(board, period, { fresh = false } = {}) {
    if (!RANK_BOARDS.includes(board) || !RANK_PERIODS.includes(period)) return { state: 'invalid', top: null, me: null };
    if (!enabled) return { state: 'offline', top: null, me: null };
    let tok = null;
    try { tok = typeof token === 'function' ? token() : null; } catch (_) { tok = null; }
    const key = `${board}|${period}`;
    const hit = cache.get(key);
    if (!fresh && hit && hit.tok === tok && now() - hit.at < cacheMs) return hit.value;
    const [rt, rm] = await Promise.all([
      remote.call('fps_rank_top', { p_board: board, p_period: period, p_limit: RANK_LIMIT }, { quiet: true }),
      tok ? remote.call('fps_rank_me', { p_token: tok, p_board: board, p_period: period }, { quiet: true }) : Promise.resolve(null)
    ]);
    let value;
    if (rt && rt.status === 404) {
      value = { state: 'closed', top: null, me: null };
    } else {
      const top = normalizeTop(rt);
      if (top) value = { state: 'ok', top, me: normalizeMe(rm) };
      else value = { state: rt && rt.reason === 'network' ? 'offline' : 'error', top: null, me: null };
    }
    if (value.state === 'ok' || value.state === 'closed') cache.set(key, { at: now(), tok, value });
    return value;
  }

  return { enabled, load, clear: () => cache.clear() };
}
