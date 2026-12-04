/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 랭킹 클라이언트(js/account/ranking.js, js/ui/ranking.js) 시험. 서버 답 고르기(틀린 줄 버림, 토큰 오류는 손님), 부르는 RPC와 인자,
 *          30초 저장과 새로 읽기, 기기 토큰이 바뀌면 다시 묻기, 함수가 없는 서버(404)는 closed, 연결 실패는 offline, 계정 객체에 붙음,
 *          내 순위 칸 글자(로그인 안 한 사람은 로그인 안내, 포털은 보기만), 남은 기간 글자, 글자 표(한국어와 영어 짝, 가운데 점 없음)를 본다.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import {
  RANK_BOARDS, RANK_CACHE_MS, RANK_LIMIT, RANK_PERIODS, RANK_STATUSES, createRanking, normalizeMe, normalizeTop
} from '../js/account/ranking.js';
import { createRemote } from '../js/account/remote.js';
import { createAccount } from '../js/account/index.js';
import { TOKEN_KEY } from '../js/account/store.js';
import { leftText, meView, scoreText, subText } from '../js/ui/ranking.js';
import RANK_TEXT from '../js/core/lang/ranking.js';
import { TABLES } from '../js/core/i18n.js';

const CONFIG = Object.freeze({ url: 'https://proj.supabase.co', anonKey: 'sb_publishable_test' });
const TOKEN = 'a'.repeat(64);
const SQL = readFileSync(new URL('../supabase/migrations/0010_ranking.sql', import.meta.url), 'utf8');

const TOP = Object.freeze({
  ok: true, board: 'ffa', period: 'week', key: '2026-W49', starts: 1796050800000, ends: 1796655600000, now: 1796400000000,
  minMatches: 3, dailyMatches: 30, live: true,
  rows: [
    { rank: 2, name: '브라보', score: 19, score2: 0, matches: 3 },
    { rank: 1, name: '알파', score: 32, score2: 3, matches: 3 },
    { rank: 3, name: '  찰리  ', score: 9, score2: 1, matches: 4 }
  ]
});

/** fetch 흉내. answers[fn] = 답(객체) 또는 (args) => 답. 'missing'이면 404, 'down'이면 네트워크 실패 */
function fakeFetch(answers = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const fn = url.split('/rpc/')[1];
    const args = JSON.parse(init.body);
    calls.push({ fn, args });
    let a = answers[fn];
    if (typeof a === 'function') a = a(args);
    if (a === 'down') throw new TypeError('Failed to fetch');
    if (a === 'missing') return { ok: false, status: 404, json: async () => ({ code: 'PGRST202' }) };
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(a === undefined ? { ok: false, error: 'NOT_FOUND' } : a)) };
  };
  return { fetch, calls, count: (fn) => calls.filter((c) => c.fn === fn).length };
}

function fakeStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); }, removeItem: (k) => { map.delete(k); } };
}

// ─────────────────────────────── 서버 답 고르기 ───────────────────────────────
describe('normalizeTop', () => {
  test('줄을 등수 순서로 두고 이름을 다듬는다. 기간 값은 그대로', () => {
    const top = normalizeTop(TOP);
    assert.deepEqual(top.rows.map((r) => [r.rank, r.name, r.score]), [[1, '알파', 32], [2, '브라보', 19], [3, '찰리', 9]]);
    assert.equal(top.board, 'ffa');
    assert.equal(top.period, 'week');
    assert.equal(top.key, '2026-W49');
    assert.equal(top.minMatches, 3);
    assert.equal(top.dailyMatches, 30);
    assert.equal(top.live, true);
    assert.equal(top.ends - top.now, 255600000);
  });

  test('틀린 줄(등수 없음, 겹친 등수, 빈 이름, 객체 아님)은 버리고 이상한 숫자는 0', () => {
    const top = normalizeTop({ ...TOP, rows: [
      null, 'x', { rank: 0, name: '영' }, { rank: 1.5, name: '소수' }, { rank: 1, name: '   ' },
      { rank: 1, name: '하나', score: -3, score2: '7', matches: 1e12 }, { rank: 1, name: '겹침' }, { name: '등수없음' }
    ] });
    assert.deepEqual(top.rows, [{ rank: 1, name: '하나', score: 0, score2: 0, matches: 0 }]);
  });

  test('ok가 아니거나 종목, 기간을 모르면 null', () => {
    assert.equal(normalizeTop(null), null);
    assert.equal(normalizeTop({ ok: false, error: 'INVALID' }), null);
    assert.equal(normalizeTop({ ...TOP, board: 'br' }), null);
    assert.equal(normalizeTop({ ...TOP, period: 'month' }), null);
    assert.deepEqual(normalizeTop({ ...TOP, rows: 'nope' }).rows, []);
  });

  test('이름은 24자로 자르고 줄은 100개까지만 본다', () => {
    const rows = Array.from({ length: 150 }, (_, i) => ({ rank: i + 1, name: 'n'.repeat(40), score: 1, score2: 0, matches: 3 }));
    const top = normalizeTop({ ...TOP, rows });
    assert.equal(top.rows.length, 100);
    assert.equal(top.rows[0].name.length, 24);
  });
});

describe('normalizeMe', () => {
  test('상태별로 rank는 ranked, unlinked일 때만, need는 few일 때만', () => {
    assert.equal(normalizeMe({ ok: true, status: 'ranked', linked: true, rank: 4, need: 9, score: 59 }).rank, 4);
    assert.equal(normalizeMe({ ok: true, status: 'ranked', linked: true, rank: 4, need: 9 }).need, null);
    assert.equal(normalizeMe({ ok: true, status: 'unlinked', rank: 7 }).rank, 7);
    assert.equal(normalizeMe({ ok: true, status: 'few', rank: 3, need: 2 }).rank, null);
    assert.equal(normalizeMe({ ok: true, status: 'few', need: 2 }).need, 2);
  });

  test('기기 토큰 오류는 손님, 모르는 상태는 none, 그 밖의 실패는 null', () => {
    assert.equal(normalizeMe({ ok: false, error: 'TOKEN_INVALID' }).status, 'guest');
    assert.equal(normalizeMe({ ok: true, status: 'boss' }).status, 'none');
    assert.equal(normalizeMe({ ok: false, error: 'INVALID' }), null);
    assert.equal(normalizeMe({ ok: false, reason: 'network' }), null);
    assert.equal(normalizeMe(null), null);
    assert.equal(normalizeMe({ ok: true, status: 'none', linked: 'yes' }).linked, false);
  });
});

// ─────────────────────────────── 불러오기 ───────────────────────────────
describe('createRanking', () => {
  const answers = () => ({
    fps_rank_top: (a) => ({ ...TOP, board: a.p_board, period: a.p_period }),
    fps_rank_me: (a) => ({ ok: true, status: 'ranked', linked: true, board: a.p_board, period: a.p_period, rank: 1, score: 32 })
  });

  test('상위 N과 내 순위를 같이 묻는다(인자: 종목, 기간, 50줄, 내 기기 토큰)', async () => {
    const f = fakeFetch(answers());
    const ranking = createRanking({ remote: createRemote({ fetch: f.fetch, config: CONFIG }), token: () => TOKEN });
    const r = await ranking.load('team', 'season');
    assert.equal(r.state, 'ok');
    assert.equal(r.top.board, 'team');
    assert.equal(r.me.status, 'ranked');
    assert.deepEqual(f.calls.find((c) => c.fn === 'fps_rank_top').args, { p_board: 'team', p_period: 'season', p_limit: RANK_LIMIT });
    assert.deepEqual(f.calls.find((c) => c.fn === 'fps_rank_me').args, { p_token: TOKEN, p_board: 'team', p_period: 'season' });
  });

  test('30초 안에 같은 탭은 다시 묻지 않고, fresh거나 시간이 지나거나 토큰이 바뀌면 다시 묻는다', async () => {
    const f = fakeFetch(answers());
    let clock = 1000;
    let tok = TOKEN;
    const ranking = createRanking({ remote: createRemote({ fetch: f.fetch, config: CONFIG }), token: () => tok, now: () => clock });
    await ranking.load('ffa', 'week');
    await ranking.load('ffa', 'week');
    assert.equal(f.count('fps_rank_top'), 1);
    await ranking.load('ffa', 'season');
    assert.equal(f.count('fps_rank_top'), 2, '다른 탭은 따로');
    await ranking.load('ffa', 'week', { fresh: true });
    assert.equal(f.count('fps_rank_top'), 3);
    clock += RANK_CACHE_MS + 1;
    await ranking.load('ffa', 'week');
    assert.equal(f.count('fps_rank_top'), 4);
    tok = 'b'.repeat(64);
    await ranking.load('ffa', 'week');
    assert.equal(f.count('fps_rank_top'), 5, '로그인으로 기기 토큰이 바뀌면 다시');
    assert.equal(f.calls.filter((c) => c.fn === 'fps_rank_me').at(-1).args.p_token, tok);
    ranking.clear();
    await ranking.load('ffa', 'week');
    assert.equal(f.count('fps_rank_top'), 6);
  });

  test('함수가 없는 서버(404)는 closed, 연결 실패는 offline(저장하지 않음), 이상한 답은 error', async () => {
    const closed = createRanking({ remote: createRemote({ fetch: fakeFetch({ fps_rank_top: 'missing', fps_rank_me: 'missing' }).fetch, config: CONFIG }), token: () => TOKEN });
    assert.deepEqual(await closed.load('ffa', 'week'), { state: 'closed', top: null, me: null });
    const f = fakeFetch({ fps_rank_top: 'down', fps_rank_me: 'down' });
    const offline = createRanking({ remote: createRemote({ fetch: f.fetch, config: CONFIG }), token: () => TOKEN });
    assert.equal((await offline.load('ffa', 'week')).state, 'offline');
    await offline.load('ffa', 'week');
    assert.equal(f.count('fps_rank_top'), 2, '실패는 저장하지 않고 다시 묻는다');
    const weird = createRanking({ remote: createRemote({ fetch: fakeFetch({ fps_rank_top: { ok: false, error: 'INVALID' } }).fetch, config: CONFIG }), token: () => TOKEN });
    assert.equal((await weird.load('ffa', 'week')).state, 'error');
  });

  test('내 순위만 실패하면 순위표는 그대로 보이고 me는 null', async () => {
    const f = fakeFetch({ ...answers(), fps_rank_me: 'down' });
    const r = await createRanking({ remote: createRemote({ fetch: f.fetch, config: CONFIG }), token: () => TOKEN }).load('ffa', 'week');
    assert.equal(r.state, 'ok');
    assert.equal(r.me, null);
    assert.equal(r.top.rows.length, 3);
  });

  test('서버 설정이 없으면 묻지 않고 offline, 모르는 탭은 invalid', async () => {
    const f = fakeFetch(answers());
    const off = createRanking({ remote: createRemote({ fetch: f.fetch, config: { url: '', anonKey: '' } }), token: () => TOKEN });
    assert.equal(off.enabled, false);
    assert.equal((await off.load('ffa', 'week')).state, 'offline');
    const on = createRanking({ remote: createRemote({ fetch: f.fetch, config: CONFIG }), token: () => TOKEN });
    assert.equal((await on.load('br', 'week')).state, 'invalid');
    assert.equal((await on.load('ffa', 'month')).state, 'invalid');
    assert.equal(f.calls.length, 0);
  });

  test('계정 객체의 ranking은 이 기기 토큰으로 묻는다', async (t) => {
    const f = fakeFetch(answers());
    const storage = fakeStorage();
    const account = createAccount({ bus: null, storage, target: null, config: CONFIG, fetch: f.fetch });
    t.after(() => account.dispose());
    assert.equal(typeof account.ranking.load, 'function');
    const r = await account.ranking.load('ffa', 'week');
    assert.equal(r.state, 'ok');
    const sent = f.calls.find((c) => c.fn === 'fps_rank_me').args.p_token;
    assert.match(sent, /^[0-9a-f]{64}$/);
    assert.equal(sent, storage.getItem(TOKEN_KEY), '이 기기에 저장된 토큰과 같다');
  });
});

// ─────────────────────────────── 화면 글자 ───────────────────────────────
describe('내 순위 칸', () => {
  const me = (over) => normalizeMe({ ok: true, linked: true, minMatches: 3, ...over });

  test('순위에 있으면 등수와 점수, 단추 없음', () => {
    const v = meView(me({ status: 'ranked', rank: 4, score: 59, score2: 1, matches: 9 }), 'ffa');
    assert.equal(v.rank, '4위');
    assert.equal(v.text, '59킬 | 1등 1번, 9판');
    assert.equal(v.action, '');
  });

  test('로그인 안 한 사람은 상태와 함께 로그인 안내와 로그인 단추', () => {
    const unlinked = meView(me({ status: 'unlinked', linked: false, rank: 7 }), 'ffa');
    assert.match(unlinked.text, /^로그인하면 순위에 올라요/);
    assert.match(unlinked.text, /7위/);
    assert.equal(unlinked.action, 'login');
    const guest = meView(normalizeMe({ ok: false, error: 'TOKEN_INVALID' }), 'ffa');
    assert.equal(guest.text, '로그인하면 순위에 올라요');
    assert.equal(guest.action, 'login');
    const few = meView(me({ status: 'few', linked: false, need: 2, matches: 1 }), 'ffa');
    assert.match(few.text, /2판 더 하면 순위에 올라요 \(1\/3판\) 로그인해야 순위에 보여요/);
    assert.equal(few.action, 'login');
    assert.equal(meView(me({ status: 'few', need: 2, matches: 1 }), 'ffa').action, '', '로그인한 사람은 단추 없음');
  });

  test('포털 판(로그인 없음)은 보기만 된다고 알리고 단추를 숨긴다', () => {
    for (const status of ['guest', 'unlinked', 'few', 'none']) {
      const v = meView(me({ status, linked: false, rank: 7, need: 1 }), 'ffa', { canLink: false });
      assert.equal(v.text, '여기서는 순위표를 보기만 할 수 있어요', status);
      assert.equal(v.action, '', status);
    }
  });

  test('보류, 빠짐, 기록 없음, 점수 0, 불러오기 실패', () => {
    assert.match(meView(me({ status: 'review' }), 'ffa').text, /확인하고 있어요/);
    assert.match(meView(me({ status: 'excluded', linked: false }), 'ffa').text, /빠졌어요/);
    assert.equal(meView(me({ status: 'excluded', linked: false }), 'ffa').action, '', '빠진 사람에게는 로그인 단추가 없다');
    assert.match(meView(me({ status: 'none' }), 'ffa').text, /기록이 없어요/);
    assert.match(meView(me({ status: 'zero' }), 'team').text, /점수를 올리면/);
    assert.match(meView(null, 'ffa').text, /불러오지 못했어요/);
  });

  test('종목별 점수 글자와 작은 글자', () => {
    assert.equal(scoreText('ffa', 1234), '1,234킬');
    assert.equal(scoreText('team', 5), '5승');
    assert.equal(scoreText('zombie', 12), '12스테이지');
    assert.equal(subText('team', 40, 7), '40킬, 7판');
    assert.equal(subText('zombie', 0, 3), '3판');
  });

  test('남은 기간: 하루 넘으면 일, 아니면 시간, 한 시간 안이면 곧 끝나요', () => {
    const base = { now: 1000, ends: 1000 };
    assert.equal(leftText({ ...base, ends: 1000 + 3 * 86400000 + 5 }), '3일 남음');
    assert.equal(leftText({ ...base, ends: 1000 + 5 * 3600000 + 5 }), '5시간 남음');
    assert.equal(leftText({ ...base, ends: 1000 + 60000 }), '곧 끝나요');
    assert.equal(leftText({ now: null, ends: 5 }), '');
  });
});

describe('글자 표와 약속', () => {
  test('랭킹 글자 표는 i18n에 등록되고, 모든 글자가 한국어와 영어 짝이며 가운데 점이 없다', () => {
    assert.equal(TABLES.ranking, RANK_TEXT);
    for (const [key, pair] of Object.entries(RANK_TEXT)) {
      assert.match(key, /^rank\./, key);
      assert.ok(Array.isArray(pair) && pair.length === 2 && pair.every((s) => typeof s === 'string' && s.trim()), key);
      for (const s of pair) assert.ok(!s.includes('·'), `${key}: 가운데 점 금지`);
    }
  });

  test('종목, 기간, 상태, 줄 수가 서버(0010)와 같다', () => {
    assert.match(SQL, new RegExp(`board text not null check \\(board in \\(${RANK_BOARDS.map((b) => `'${b}'`).join(', ')}\\)\\)`));
    assert.match(SQL, new RegExp(`period text not null check \\(period in \\(${RANK_PERIODS.map((p) => `'${p}'`).join(', ')}\\)\\)`));
    const me = SQL.slice(SQL.indexOf('create or replace function public.fps_rank_me('), SQL.indexOf('create or replace function public.fps_admin_rank_list('));
    for (const s of RANK_STATUSES) assert.ok(me.includes(`'${s}'`), `fps_rank_me가 ${s}를 낼 수 있다`);
    const maxLimit = Number(/'maxLimit', (\d+)/.exec(SQL)[1]);
    assert.ok(RANK_LIMIT >= 1 && RANK_LIMIT <= maxLimit);
  });
});
