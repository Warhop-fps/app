/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 친구 목록(docs/SOCIAL_PLAN.md 5절 S2)의 브라우저 쪽과 가짜 서버를 검사한다.
 *          친구 코드 맞추기(서버 fps_friend_norm_code와 같은 순서인지 대조), 서버 목록 거르기와 한도, 최근 접속 글자, 결과 글자,
 *          account.friends의 상태 흐름(서버 설정 없음, 0009 실행 전 404, 닉네임 등록 전 NOT_FOUND가 되풀이되지 않음, 계정 바뀜, 다시 묻는 간격, 한 번에 한 가지),
 *          같이 하기의 작은 함수(초대 링크, 친구 방 찾기, 들어갈 수 있는지, 복사),
 *          가짜 서버(tools/qa/fake-friends.mjs)의 RPC 계약: 남의 목록을 읽을 길이 없다, 차단 뒤에는 요청할 수 없고 차단을 알 수 없다, 돌려주는 칸이 정해져 있다.
 *          SQL 글자 검사는 tests/friends-sql.test.mjs.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CODE_CHARS, FRIEND_CODE_RE, FRIEND_LIMITS, LIST_MIN_MS, LIST_POLL_MS, SEEN_CAP_MIN,
  createFriends, friendFail, friendResult, normalizeFriendCode, normalizeFriendList, seenText
} from '../js/account/friends.js';
import { copyText, findFriendRoom, friendInviteLink, roomInviteLink, roomVerdict } from '../js/ui/friends.js';
import { createFakeFriends, seenMinOf } from '../tools/qa/fake-friends.mjs';
import { t } from '../js/core/i18n.js';

const SQL = readFileSync(new URL('../supabase/migrations/0009_friends.sql', import.meta.url), 'utf8');
const tick = () => new Promise((res) => setTimeout(res, 0));

/** 0009 fps_friend_norm_code를 그대로 옮긴 것(아래 시험이 SQL 글자도 함께 본다) */
function sqlNorm(input) {
  const left40 = Array.from(input == null ? '' : String(input)).slice(0, 40).join('');
  const raw = left40.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const c = Array.from(raw).length === 8 && raw.slice(0, 2) === 'WH' ? raw.slice(2) : raw;
  return /^[2-9A-HJKMNP-Z]{6}$/.test(c) ? `WH-${c.slice(0, 4)}-${c.slice(4, 6)}` : null;
}

describe('친구 코드', () => {
  test('모양 맞추기: 대소문자, 띄어쓰기, 붙임표, 앞의 WH를 가리지 않는다', () => {
    assert.equal(normalizeFriendCode('WH-7K3Q-9P'), 'WH-7K3Q-9P');
    assert.equal(normalizeFriendCode('wh-7k3q-9p'), 'WH-7K3Q-9P');
    assert.equal(normalizeFriendCode(' 7k3q 9p '), 'WH-7K3Q-9P');
    assert.equal(normalizeFriendCode('wh7k3q9p'), 'WH-7K3Q-9P');
    assert.equal(normalizeFriendCode('WH—7K3Q—9P'), 'WH-7K3Q-9P');
  });

  test('틀린 코드는 null: 헷갈리는 글자(0, O, 1, I, L), 길이, 빈 값, 문자열이 아닌 값', () => {
    for (const bad of ['WH-7K3Q-90', 'WH-OK3Q-9P', 'WH-1K3Q-9P', 'WH-IK3Q-9P', 'WH-LK3Q-9P', 'WH-7K3Q-9', 'WH-7K3Q-9PP', 'XX-7K3Q-9P', '', null, undefined, {}, 'ㄱ', 'WHWH7K3Q9P']) {
      assert.equal(normalizeFriendCode(bad), null, String(bad));
    }
  });

  test('앞 40자만 본다(긴 글자에 숨긴 코드는 받지 않는다)', () => {
    assert.equal(normalizeFriendCode(' '.repeat(34) + '7K3Q9P'), 'WH-7K3Q-9P');
    assert.equal(normalizeFriendCode(' '.repeat(35) + '7K3Q9P'), null);
  });

  test('서버 fps_friend_norm_code와 같은 순서이고 같은 답을 낸다', () => {
    const body = /create or replace function public\.fps_friend_norm_code[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(SQL)[1];
    for (const piece of ["left(coalesce(p_code, ''), 40)", "regexp_replace(", "'[^0-9A-Za-z]', '', 'g'", 'upper(', "char_length(r.raw) = 8 and left(r.raw, 2) = 'WH'", "'^[2-9A-HJKMNP-Z]{6}$'"]) {
      assert.ok(body.includes(piece), piece);
    }
    const corpus = ['WH-7K3Q-9P', 'wh 7k3q 9p', '7K3Q9P', 'WH7K3Q9P', 'WHWH7K', 'WH-WH7K-3Q', '한글WH-7K3Q-9P', 'WH-7K3Q-9P!!', '  wh--7k3q--9p  ',
      'WH-ABCD-EF', 'wh-abcd-ef', 'W H 2 3 4 5 6 7', '0O1IL2', ' '.repeat(39) + 'A', '😀WH-7K3Q-9P', 'WH-7K3Q-9P'.repeat(5), null, '', 'WHABCDEF', 'WHABCDE'];
    for (let i = 0; i < 400; i++) {
      let s = '';
      const n = 1 + (i * 7) % 14;
      for (let k = 0; k < n; k++) s += 'wh-23456789ABCDEFGHJKMNPQRSTUVWXYZ0O1IL abc '[(i * 31 + k * 17) % 44];
      corpus.push(s);
    }
    for (const s of corpus) assert.equal(normalizeFriendCode(s), sqlNorm(s), JSON.stringify(s));
  });

  test('코드 글자는 31자이고 정규식과 맞는다', () => {
    assert.equal(CODE_CHARS.length, 31);
    assert.equal(new Set(CODE_CHARS).size, 31);
    assert.ok(FRIEND_CODE_RE.test(`WH-${CODE_CHARS.slice(0, 4)}-${CODE_CHARS.slice(-2)}`));
  });
});

describe('서버 목록 거르기', () => {
  const A = 'WH-AAAA-AA', B = 'WH-BBBB-BB', C = 'WH-CCCC-CC';

  test('모양이 틀린 줄과 겹친 코드는 버리고, 모르는 칸은 남기지 않는다', () => {
    const r = normalizeFriendList({
      ok: true, code: A, points: 99, token: 'x',
      friends: [
        { code: B, name: '  둘째 ', avatar: 'av_sapper', seenMin: 7, points: 5, token: 'secret' },
        { code: B, name: '겹침', avatar: 'av_sapper', seenMin: 1 },
        { code: 'nope', name: '틀린 코드' },
        { code: C, name: '' },
        { code: C, name: '셋째', avatar: '../evil', seenMin: -3 },
        null, 'x'
      ],
      incoming: [{ code: C, name: '셋째', avatar: 'av_trooper', seenMin: 2 }],
      outgoing: 'not array',
      blocked: [{ code: B, name: '둘째', avatar: 'av_sapper', seenMin: 1 }]
    });
    assert.equal(r.code, A);
    assert.deepEqual(r.friends, [{ code: B, name: '둘째', avatar: 'av_sapper', seenMin: 7 }, { code: C, name: '셋째', avatar: 'av_trooper', seenMin: null }]);
    assert.deepEqual(r.incoming, [{ code: C, name: '셋째', avatar: 'av_trooper' }]);
    assert.deepEqual(r.outgoing, []);
    assert.deepEqual(r.blocked, [{ code: B, name: '둘째' }]);
    assert.ok(Object.isFrozen(r) && Object.isFrozen(r.friends) && Object.isFrozen(r.friends[0]));
    assert.equal(normalizeFriendList(null).code, null);
  });

  test('한도보다 많이 오면 한도만큼만 남긴다', () => {
    // i를 31진법 여섯 자리로 적은 서로 다른 코드
    const codeAt = (i) => {
      let s = '';
      for (let k = 0, x = i; k < 6; k++, x = Math.floor(x / 31)) s = CODE_CHARS[x % 31] + s;
      return `WH-${s.slice(0, 4)}-${s.slice(4)}`;
    };
    const many = (n) => Array.from({ length: n }, (_, i) => ({ code: codeAt(i), name: `대원${i}`, avatar: 'av_trooper', seenMin: 0 }));
    const r = normalizeFriendList({ friends: many(130), incoming: many(70), outgoing: many(70), blocked: many(230) });
    assert.equal(r.friends.length, FRIEND_LIMITS.friends);
    assert.equal(r.incoming.length, FRIEND_LIMITS.incoming);
    assert.equal(r.outgoing.length, FRIEND_LIMITS.outgoing);
    assert.equal(r.blocked.length, FRIEND_LIMITS.blocked);
  });

  test('최근 접속 글자: 5분 안, 분, 시간, 일, 오래전, 기록 없음', () => {
    assert.equal(seenText(null), t('friends.seenNever'));
    assert.equal(seenText(-1), t('friends.seenNever'));
    assert.equal(seenText(0), t('friends.seenNow'));
    assert.equal(seenText(17), t('friends.seenMin', { n: 15 }));
    assert.equal(seenText(130), t('friends.seenHour', { n: 2 }));
    assert.equal(seenText(1440 * 3), t('friends.seenDay', { n: 3 }));
    assert.equal(seenText(SEEN_CAP_MIN), t('friends.seenLong'));
    assert.equal(seenText(SEEN_CAP_MIN * 5), t('friends.seenLong'));
  });

  test('가짜 서버의 뭉갬은 SQL fps_friend_seen_min과 같다', () => {
    const now = 1e12;
    const ago = (m) => now - m * 60000;
    assert.equal(seenMinOf(undefined, now), null);
    assert.equal(seenMinOf(ago(4), now), 0);
    assert.equal(seenMinOf(ago(17), now), 15);
    assert.equal(seenMinOf(ago(130), now), 120);
    assert.equal(seenMinOf(ago(1440 * 2 + 70), now), 2880);
    assert.equal(seenMinOf(ago(1440 * 45), now), SEEN_CAP_MIN);
    assert.equal(seenMinOf(now + 60000, now), 0);
  });

  test('결과 글자: 성공은 상태, 404는 closed, 모르는 오류와 네트워크는 network', () => {
    assert.deepEqual(friendResult({ ok: true, status: 'pending' }), { ok: true, status: 'pending' });
    assert.deepEqual(friendResult({ ok: true }), { ok: true, status: 'none' });
    assert.equal(friendResult({ ok: false, reason: 'network', status: 404 }).reason, 'closed');
    assert.equal(friendResult({ ok: false, error: 'CODE_NOT_FOUND' }).reason, 'notFound');
    assert.equal(friendResult({ ok: false, error: 'BLOCKED' }).message, t('friends.err.blocked'));
    assert.equal(friendResult({ ok: false, error: 'RATE_LIMITED' }).reason, 'rate');
    assert.equal(friendResult({ ok: false, error: 'toString' }).reason, 'network');
    assert.equal(friendResult(null).reason, 'network');
    assert.equal(friendFail('constructor').reason, 'network');
  });
});

/** 가짜 원격: 답을 차례로 준다. 답이 함수면 인자로 부른다 */
function fakeRemote(answers = {}, { enabled = true } = {}) {
  const calls = [];
  const queues = Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  return {
    enabled,
    calls,
    async call(fn, args) {
      calls.push({ fn, args });
      const q = queues[fn];
      if (!q || !q.length) return { ok: false, reason: 'network' };
      const a = q.length > 1 ? q.shift() : q[0];
      return typeof a === 'function' ? a(args) : a;
    }
  };
}
const LIST = (over = {}) => ({ ok: true, code: 'WH-MMMM-MM', friends: [], incoming: [], outgoing: [], blocked: [], ...over });
const IN = { code: 'WH-PPPP-PP', name: '방장친구', avatar: 'av_trooper' };

function setup(answers, { enabled = true, registered = true, token = 'tk-1' } = {}) {
  const remote = fakeRemote(answers, { enabled });
  let clock = 1000;
  let changes = 0;
  const env = { tk: token, reg: registered };
  const { api, dispose } = createFriends({ remote, token: () => env.tk, registered: () => env.reg, onChange: () => { changes++; }, now: () => clock });
  return { api, dispose, remote, env, advance: (ms) => { clock += ms; }, changes: () => changes };
}

describe('account.friends 상태 흐름', () => {
  test('서버 설정이 없으면 off: 묻지 않고 요청은 offline', async () => {
    const s = setup({}, { enabled: false });
    assert.equal(s.api.state.status, 'off');
    assert.equal(await s.api.refresh({ force: true }), false);
    assert.equal((await s.api.request('WH-7K3Q-9P')).reason, 'offline');
    assert.equal(s.remote.calls.length, 0);
  });

  test('닉네임 등록 전에는 묻지 않고 noname', async () => {
    const s = setup({ fps_friend_list: LIST() }, { registered: false });
    await s.api.refresh();
    assert.equal(s.api.state.status, 'noname');
    assert.equal(s.remote.calls.length, 0);
    assert.equal((await s.api.request('WH-7K3Q-9P')).reason, 'nickname');
  });

  test('0009 실행 전 서버(404)는 closed이고 5분에 한 번만 다시 묻는다', async () => {
    const s = setup({ fps_friend_list: { ok: false, reason: 'network', status: 404 } });
    await s.api.refresh();
    assert.equal(s.api.state.status, 'closed');
    await s.api.refresh();
    await s.api.refresh({ maxAgeMs: 0 });
    assert.equal(s.remote.calls.length, 1, '탭을 오가도 다시 묻지 않는다');
    assert.equal((await s.api.request('WH-7K3Q-9P')).reason, 'closed');
    assert.equal(s.remote.calls.length, 1, '닫힌 서버에는 요청도 보내지 않는다');
    s.advance(LIST_POLL_MS);
    await s.api.refresh();
    assert.equal(s.remote.calls.length, 2, '5분 뒤에는 다시 묻는다(그 사이 0009를 실행했을 수 있다)');
  });

  test('등록이 끝나기 전에 받은 NOT_FOUND는 쉬지 않고 다시 묻되, 같은 답이면 알림이 되풀이되지 않는다', async () => {
    const s = setup({ fps_friend_list: [{ ok: false, error: 'NOT_FOUND' }, { ok: false, error: 'NOT_FOUND' }, LIST({ incoming: [IN] })] });
    await s.api.refresh();
    assert.equal(s.api.state.status, 'noname');
    await tick();
    const after1 = s.changes();
    await s.api.refresh();
    await tick();
    assert.equal(s.remote.calls.length, 2, '쉬는 시간 없이 다시 묻는다');
    assert.equal(s.api.state.status, 'noname');
    assert.equal(s.changes(), after1, '같은 답이면 알리지 않는다(메뉴가 다시 그리며 또 묻는 고리가 없다)');
    await s.api.refresh();
    assert.equal(s.api.state.status, 'ready');
    assert.equal(s.api.incomingCount, 1);
  });

  test('받은 목록은 15초 안에는 다시 묻지 않고, 메뉴는 5분, force는 바로', async () => {
    const s = setup({ fps_friend_list: LIST() });
    await s.api.refresh();
    assert.equal(s.api.state.status, 'ready');
    s.advance(LIST_MIN_MS - 1);
    await s.api.refresh();
    assert.equal(s.remote.calls.length, 1);
    s.advance(1);
    await s.api.refresh({ maxAgeMs: LIST_POLL_MS });
    assert.equal(s.remote.calls.length, 1, '메뉴 점은 5분에 한 번');
    await s.api.refresh();
    assert.equal(s.remote.calls.length, 2, '탭은 15초에 한 번');
    await s.api.refresh({ force: true });
    assert.equal(s.remote.calls.length, 3);
  });

  test('네트워크 실패: 받은 목록이 있으면 그대로 두고 표시만, 없으면 error', async () => {
    const s = setup({ fps_friend_list: [LIST({ incoming: [IN] }), { ok: false, reason: 'network' }] });
    await s.api.refresh();
    await s.api.refresh({ force: true });
    assert.equal(s.api.state.status, 'ready');
    assert.equal(s.api.state.netError, true);
    assert.equal(s.api.state.incoming.length, 1);
    const e = setup({ fps_friend_list: { ok: false, reason: 'network' } });
    await e.api.refresh();
    assert.equal(e.api.state.status, 'error');
    assert.equal(e.api.incomingCount, 0);
  });

  test('기기 토큰이 바뀌면(다른 계정) 받은 것을 버리고, 늦게 온 옛 답은 쓰지 않는다', async () => {
    let release;
    const slow = new Promise((res) => { release = res; });
    const s = setup({ fps_friend_list: [() => slow, LIST({ code: 'WH-NNNN-NN' })] });
    const first = s.api.refresh();
    s.env.tk = 'tk-2';
    assert.equal(s.api.state.status, 'idle');
    await s.api.refresh();
    assert.equal(s.api.state.code, 'WH-NNNN-NN');
    release(LIST({ code: 'WH-MMMM-MM', incoming: [IN] }));
    assert.equal(await first, false);
    assert.equal(s.api.state.code, 'WH-NNNN-NN');
    assert.equal(s.api.incomingCount, 0);
    assert.equal(s.remote.calls[1].args.p_token, 'tk-2');
  });

  test('요청: 모양이 틀리거나 내 코드면 묻지 않는다. 성공하면 결과 글자와 함께 목록을 다시 읽는다', async () => {
    const s = setup({ fps_friend_list: LIST(), fps_friend_request: { ok: true, status: 'pending' } });
    await s.api.refresh();
    assert.equal((await s.api.request('abc')).message, t('friends.err.code'));
    assert.equal((await s.api.request('wh mmmm mm')).message, t('friends.err.self'));
    assert.equal(s.remote.calls.length, 1);
    const r = await s.api.request(' 7k3q-9p ');
    assert.deepEqual([r.ok, r.status, r.message], [true, 'pending', t('friends.done.requested')]);
    assert.deepEqual(s.remote.calls[1], { fn: 'fps_friend_request', args: { p_token: 'tk-1', p_code: 'WH-7K3Q-9P' } });
    await tick();
    assert.equal(s.remote.calls[2].fn, 'fps_friend_list', '성공하면 목록을 바로 다시 읽는다');
  });

  test('답, 삭제, 차단은 목록이 준 코드만 받는다', async () => {
    const s = setup({ fps_friend_list: LIST({ incoming: [IN] }), fps_friend_respond: { ok: true, status: 'accepted' }, fps_friend_block: { ok: true, status: 'blocked' } });
    await s.api.refresh();
    assert.equal((await s.api.respond('WH-7K3Q-9P', true)).reason, 'gone');
    assert.equal((await s.api.block('WH-7K3Q-9P')).reason, 'gone');
    assert.equal(s.remote.calls.length, 1);
    const r = await s.api.respond(IN.code, true);
    assert.equal(r.message, t('friends.done.accepted'));
    assert.deepEqual(s.remote.calls[1].args, { p_token: 'tk-1', p_id: IN.code, p_accept: true });
  });

  test('한 번에 한 가지: 앞의 일이 끝나기 전에는 busy', async () => {
    let release;
    const s = setup({ fps_friend_list: LIST({ incoming: [IN] }), fps_friend_respond: () => new Promise((res) => { release = res; }) });
    await s.api.refresh();
    const first = s.api.respond(IN.code, false);
    await tick();
    assert.equal(s.api.state.busy, 'respond');
    assert.equal((await s.api.block(IN.code)).reason, 'busy');
    release({ ok: true, status: 'none' });
    assert.equal((await first).message, t('friends.done.declined'));
    assert.equal(s.api.state.busy, '');
  });

  test('요청 중에 404가 오면 closed로 바뀐다', async () => {
    const s = setup({ fps_friend_list: LIST(), fps_friend_request: { ok: false, reason: 'network', status: 404 } });
    await s.api.refresh();
    assert.equal((await s.api.request('WH-7K3Q-9P')).reason, 'closed');
    assert.equal(s.api.state.status, 'closed');
  });
});

describe('같이 하기의 작은 함수', () => {
  test('초대 링크는 주소 + ?join=방 번호뿐이다(다른 인자, 조각, 닉네임, 토큰 없음)', () => {
    assert.equal(friendInviteLink('https://warhop.example/play/?debug=1&nick=x#top', 'room_1-A'), 'https://warhop.example/play/?join=room_1-A');
    assert.equal(friendInviteLink('http://127.0.0.1:8080/', 'abc'), 'http://127.0.0.1:8080/?join=abc');
    for (const bad of ['', 'a b', 'a/b', 'x'.repeat(41), null, 7]) assert.equal(friendInviteLink('https://warhop.example/', bad), null, String(bad));
    for (const href of ['javascript:alert(1)', 'file:///c:/x.html', 'not a url', '', null]) assert.equal(friendInviteLink(href, 'abc'), null, String(href));
  });

  test('포털은 포털이 주는 링크, 링크가 없거나 오류면 null(방 번호를 알린다), 웹은 friendInviteLink', () => {
    const portal = (fn) => ({ isPortal: true, inviteLink: fn });
    assert.equal(roomInviteLink('abc', { pf: portal((id) => `https://portal.example/g?room=${id}`), href: 'https://warhop.example/' }), 'https://portal.example/g?room=abc');
    assert.equal(roomInviteLink('abc', { pf: portal(() => null) }), null);
    assert.equal(roomInviteLink('abc', { pf: portal(() => { throw new Error('x'); }) }), null);
    assert.equal(roomInviteLink('abc', { pf: { isPortal: false }, href: 'https://warhop.example/?a=1' }), 'https://warhop.example/?join=abc');
    assert.equal(roomInviteLink('a b', { pf: { isPortal: false }, href: 'https://warhop.example/' }), null);
  });

  const room = (over) => ({ roomId: 'r1', name: '방', hostName: '방장친구', players: 1, max: 6, status: 'waiting', mode: 'team', ...over });

  test('들어갈 수 있는가: 로비 참가 단추와 같은 규칙', () => {
    assert.equal(roomVerdict(null), 'missing');
    assert.equal(roomVerdict(room()), 'join');
    assert.equal(roomVerdict(room({ players: 6 })), 'full');
    assert.equal(roomVerdict(room({ players: [1, 2], max: 2 })), 'full');
    assert.equal(roomVerdict(room({ status: 'playing' })), 'playing');
    assert.equal(roomVerdict(room({ status: 'playing', mode: 'bomb' })), 'playing');
    assert.equal(roomVerdict(room({ status: 'playing', mode: 'ffa' })), 'join');
    assert.equal(roomVerdict(room({ status: 'playing', mode: 'zombie' })), 'join');
  });

  test('친구 방 찾기: 방장 이름(대소문자 무시), 들어갈 수 있는 방 먼저, 틀린 방 번호는 버린다', () => {
    const rooms = [
      room({ roomId: 'full1', hostName: 'Pal', players: 6 }),
      room({ roomId: 'bad id', hostName: 'pal' }),
      room({ roomId: 'ok2', hostName: ' PAL ' }),
      room({ roomId: 'other', hostName: '다른사람' })
    ];
    assert.equal(findFriendRoom(rooms, 'pal').roomId, 'ok2');
    assert.equal(findFriendRoom(rooms.slice(0, 2), 'pal').roomId, 'full1');
    assert.equal(findFriendRoom(rooms, '없는사람'), null);
    assert.equal(findFriendRoom(rooms, ''), null);
    assert.equal(findFriendRoom(null, 'pal'), null);
    assert.equal(findFriendRoom([null, 3, room({ roomId: 7, hostName: 'pal' })], 'pal'), null);
  });

  test('복사: 클립보드 API, 막히면 보이지 않는 입력칸, 둘 다 안 되면 false', async () => {
    let got = null;
    assert.equal(await copyText('https://x/?join=a', { nav: { clipboard: { writeText: async (s) => { got = s; } } }, doc: null }), true);
    assert.equal(got, 'https://x/?join=a');
    assert.equal(await copyText('', { nav: { clipboard: { writeText: async () => {} } } }), false);

    const added = [];
    let focused = 0;
    const ta = { value: '', style: {}, setAttribute() {}, select() {}, remove() { added.splice(added.indexOf(ta), 1); } };
    const doc = {
      body: { append: (n) => added.push(n) },
      activeElement: { focus: () => { focused++; } },
      createElement: () => ta,
      execCommand: (cmd) => cmd === 'copy' && ta.value === 'abc'
    };
    assert.equal(await copyText('abc', { nav: { clipboard: { writeText: async () => { throw new Error('denied'); } } }, doc }), true);
    assert.equal(added.length, 0, '입력칸을 치운다');
    assert.equal(focused, 1, '포커스를 돌려준다');
    assert.equal(await copyText('abc', { nav: {}, doc: { body: {} } }), false);
  });
});

describe('가짜 서버 RPC 계약(tools/qa/fake-friends.mjs, 0009와 같은 답)', () => {
  function world(n = 3) {
    const players = new Map();
    for (let i = 0; i < n; i++) players.set(`tk${i}`, { name: `대원${i}`, points: 1000 + i, loadout: { avatar: i === 1 ? 'av_sapper' : 'bad avatar' }, owned: ['x'] });
    let seed = 1;
    const f = createFakeFriends(players, { random: () => ((seed = (seed * 48271) % 2147483647) / 2147483647) });
    const code = (i) => f.codeOf(`tk${i}`);
    const as = (i) => ({
      list: () => f.call('fps_friend_list', { p_token: `tk${i}` }),
      request: (j) => f.call('fps_friend_request', { p_token: `tk${i}`, p_code: typeof j === 'number' ? code(j) : j }),
      respond: (j, accept) => f.call('fps_friend_respond', { p_token: `tk${i}`, p_id: code(j), p_accept: accept }),
      remove: (j) => f.call('fps_friend_remove', { p_token: `tk${i}`, p_id: code(j) }),
      block: (j) => f.call('fps_friend_block', { p_token: `tk${i}`, p_id: code(j) })
    });
    return { players, f, code, as };
  }

  test('모르는 토큰은 NOT_FOUND이고, 목록은 부른 사람의 것뿐이다(남을 가리키는 인자가 없다)', () => {
    const w = world(3);
    assert.deepEqual(w.f.call('fps_friend_list', { p_token: 'nobody' }), { ok: false, error: 'NOT_FOUND' });
    assert.deepEqual(w.f.call('fps_friend_list', {}), { ok: false, error: 'NOT_FOUND' });
    assert.equal(w.as(0).request(1).status, 'pending');
    assert.equal(w.as(1).respond(0, true).status, 'accepted');
    // 셋째가 남의 코드나 토큰을 넣어도 자기 목록만 받는다
    const third = w.f.call('fps_friend_list', { p_token: 'tk2', p_code: w.code(0), p_id: w.code(1), p_other: 'tk0' });
    assert.deepEqual([third.friends, third.incoming, third.outgoing, third.blocked], [[], [], [], []]);
    assert.equal(third.code, w.code(2));
    assert.equal(w.as(0).list().friends[0].name, '대원1');
  });

  test('돌려주는 칸: 목록 위 여섯, 친구 넷, 요청 셋, 차단 둘. 토큰, 포인트, 가진 것은 어디에도 없다', () => {
    const w = world(4);
    w.as(0).request(1); w.as(1).respond(0, true);
    w.as(2).request(0);
    w.as(0).request(3);
    w.as(0).block(2);
    w.as(3).request(0);   // 서로 요청하면 친구가 된다
    w.as(1).request(2);
    w.as(0).block(1);
    const l = w.as(0).list();
    assert.deepEqual(Object.keys(l).sort(), ['blocked', 'code', 'friends', 'incoming', 'ok', 'outgoing']);
    const keys = (rows) => rows.map((r) => Object.keys(r).sort().join(','));
    assert.deepEqual(keys(l.friends), ['avatar,code,name,seenMin']);
    assert.deepEqual(keys(l.blocked), ['code,name', 'code,name']);
    const l2 = w.as(2).list();
    assert.deepEqual(keys(l2.incoming), ['avatar,code,name']);
    const text = JSON.stringify([l, l2]);
    for (const secret of ['tk0', 'tk1', 'tk2', 'tk3', '1000', '1001', 'points', 'owned']) assert.ok(!text.includes(secret), secret);
    assert.equal(l.friends[0].avatar, 'av_trooper', '모양이 틀린 캐릭터는 기본 캐릭터');
  });

  test('차단 뒤: 차단당한 쪽은 요청할 수 없고(코드가 없는 것처럼) 목록에도 내가 없다. 차단한 쪽은 BLOCKED', () => {
    const w = world(2);
    w.as(0).request(1); w.as(1).respond(0, true);
    assert.equal(w.as(0).block(1).status, 'blocked');
    assert.deepEqual(w.as(1).request(0), { ok: false, error: 'CODE_NOT_FOUND' });
    assert.deepEqual(w.as(0).request(1), { ok: false, error: 'BLOCKED' });
    const theirs = w.as(1).list();
    assert.ok(!JSON.stringify(theirs).includes('대원0'));
    assert.deepEqual(w.as(1).remove(0), { ok: false, error: 'FRIEND_NOT_FOUND' }, '차단당한 쪽은 차단을 풀 수 없다');
    assert.equal(w.as(0).list().blocked[0].name, '대원1');
  });

  test('서로 차단하면 한쪽이 풀어도 다른 쪽 차단은 남는다', () => {
    const w = world(2);
    w.as(0).block(1);
    assert.equal(w.as(1).block(0).status, 'blocked');
    assert.equal(w.as(0).list().blocked.length, 1);
    assert.equal(w.as(1).list().blocked.length, 1);
    assert.equal(w.as(0).remove(1).status, 'none');
    assert.equal(w.as(0).list().blocked.length, 0);
    assert.equal(w.as(1).list().blocked.length, 1);
    assert.deepEqual(w.as(0).request(1), { ok: false, error: 'CODE_NOT_FOUND' });
    assert.equal(w.as(1).remove(0).status, 'none');
    assert.deepEqual([w.f.rowOf('tk0', 'tk1').status, w.f.rowOf('tk0', 'tk1').by], ['none', null], '둘 다 풀면 줄이 비워진다');
    assert.deepEqual(w.as(1).remove(0), { ok: false, error: 'FRIEND_NOT_FOUND' }, '빈 줄은 없는 것과 같다');
    assert.equal(w.as(0).request(1).status, 'pending', '빈 줄은 다음 요청이 다시 쓴다');
    assert.equal(w.as(1).list().incoming[0].name, '대원0');
  });

  test('차단 한도는 새로 막는 모든 경우에 센다(친구를 막을 때도)', () => {
    const w = world(FRIEND_LIMITS.blocked + 3);
    for (let j = 2; j < FRIEND_LIMITS.blocked + 2; j++) assert.equal(w.as(0).block(j).status, 'blocked', String(j));
    assert.equal(w.as(0).list().blocked.length, FRIEND_LIMITS.blocked);
    w.as(1).request(0);
    assert.equal(w.as(0).respond(1, true).status, 'accepted');
    assert.deepEqual(w.as(0).block(1), { ok: false, error: 'BLOCK_FULL' });
    assert.equal(w.as(0).block(2).status, 'blocked', '이미 막은 사람은 그대로 성공');
    assert.equal(w.f.rowOf('tk0', 'tk1').status, 'accepted', '한도에 걸리면 친구 그대로');
  });

  test('요청, 답의 경우: 내 코드, 없는 코드, 틀린 코드, 이미 보냄, 이미 친구, 보낸 사람은 답할 수 없음', () => {
    const w = world(3);
    assert.deepEqual(w.as(0).request(0), { ok: false, error: 'SELF' });
    assert.deepEqual(w.as(0).request('WH-2222-22'), { ok: false, error: 'CODE_NOT_FOUND' });
    assert.deepEqual(w.as(0).request('nope'), { ok: false, error: 'CODE_INVALID' });
    assert.equal(w.as(0).request(1).status, 'pending');
    assert.deepEqual(w.as(0).request(1), { ok: false, error: 'ALREADY_REQUESTED' });
    assert.deepEqual(w.as(0).respond(1, true), { ok: false, error: 'REQUEST_NOT_FOUND' });
    assert.deepEqual(w.as(1).respond(0, 'yes'), { ok: false, error: 'INVALID' });
    assert.equal(w.as(1).respond(0, true).status, 'accepted');
    assert.deepEqual(w.as(1).request(0), { ok: false, error: 'ALREADY_FRIENDS' });
    assert.equal(w.as(2).request(0).status, 'pending');
    assert.equal(w.as(0).respond(2, false).status, 'none');
    assert.deepEqual([w.f.rowOf('tk0', 'tk2').status, w.f.rowOf('tk0', 'tk2').by], ['none', null], '거절하면 줄을 비운다(0009처럼 지우지 않는다)');
    assert.deepEqual([w.as(0).list().incoming, w.as(2).list().outgoing], [[], []], '빈 줄은 어느 목록에도 없다');
    assert.deepEqual(w.as(0).respond(2, true), { ok: false, error: 'REQUEST_NOT_FOUND' });
    assert.equal(w.as(2).request(0).status, 'pending', '거절당한 뒤 다시 요청할 수 있다');
  });

  test('한도: 보낸 요청 50개, 받은 요청 50개', () => {
    const w = world(FRIEND_LIMITS.outgoing + 3);
    for (let j = 1; j <= FRIEND_LIMITS.outgoing; j++) assert.equal(w.as(0).request(j).status, 'pending', String(j));
    assert.deepEqual(w.as(0).request(FRIEND_LIMITS.outgoing + 1), { ok: false, error: 'OUTGOING_FULL' });
    const v = world(FRIEND_LIMITS.incoming + 3);
    for (let j = 1; j <= FRIEND_LIMITS.incoming; j++) assert.equal(v.as(j).request(0).status, 'pending', String(j));
    assert.deepEqual(v.as(FRIEND_LIMITS.incoming + 1).request(0), { ok: false, error: 'TARGET_FULL' });
  });
});
