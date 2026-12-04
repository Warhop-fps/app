/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 파티(S1.5) 두뇌. DOM 없이 파티 맺기(방 채널 pty), 파티원 명단, 파티장 줄 서명과 확인, 따라가기 제안, 세션 연결(has, teamFor, noteMatch)을 맡는다.
 *          화면은 js/ui/party.js, 통신 규약은 js/net/party.js, 설계와 보안은 docs/PARTY_PLAN.md(4절 흐름, 5절 통신, 6절 보안).
 */
/*
 * 쓰는 법(js/ui/party.js)
 *   const core = createPartyCore({ name: () => 닉네임, emit: (ev, data) => {...}, record: ({ games, wins }) => {...} });
 *   세션(js/game/session.js)이 방에 붙고 떨어질 때 core.attach(room, { me }) / core.detach(), 결과를 기록할 때 core.noteMatch({...})
 *   초대 흐름(js/ui/invite.js)이 참가 직전에 core.inviteJoin(roomId, source)
 * 이벤트(emit)
 *   'change'  파티 상태가 바뀜(core.view()로 다시 읽는다)
 *   'follow'  따라가기 제안 { q, roomId, roomName, locked, leaderName } 또는 null(거둠)
 *   'toast'   { key, vars } 짧은 알림(room.party.* 글자)
 * 따라가기는 언제나 사용자가 고른다: 두뇌는 제안만 하고, 화면이 [따라가기]를 받으면 core.decide(q, true)가 갈 방을 돌려준다.
 */
import { TEAM_IDS } from '../core/consts.js';
import {
  PARTY, MEMBER_KEY_RE, cleanPartyText, createPartyLink, importLeaderKey, makeLeaderKeys, newMemberKey, newPartyId, newPartySecret,
  partyCryptoAvailable, partyRoomId, partyTopic, readMember, readTicket, signBeacon, ticketMessage, verifyBeacon
} from '../net/party.js';

/** 방 채널 이벤트 이름(js/net/room.js: '_'로 시작하면 안 된다) */
export const PARTY_EVENT = 'pty';

export const PARTY_TIMING = Object.freeze({
  ASK_WAIT_MS: 15000,      // ask를 보내고 offer를 기다리는 시간
  ASK_RETRY_MS: 1000,      // 방장을 아직 모를 때 다시 보는 간격(최대 ASK_TRIES번)
  ASK_TRIES: 5,
  EXPECT_MS: 60000,        // 초대 참가(inviteJoin) 뒤 그 방에 붙기까지
  BEACON_WAIT_MS: 20000,   // 파티표를 받고 파티장 줄이 보이기까지
  LEADER_GONE_MS: 180000,  // 파티장이 이만큼 안 보이면 파티 끝(탭을 닫았거나 새로 고침)
  ALONE_MS: 600000,        // 파티장이 혼자 이만큼이면 파티 끝
  ASK_GAP_MS: 10000,       // (방장) 한 사람의 ask를 받는 간격
  END_FLUSH_MS: 1500,      // 끝 줄을 올리고 연결을 닫기까지
  DETACH_PUBLISH_MS: 4000  // 방에서 나온 것을 올리기까지. 곧 다른 방에 붙으면 둘을 한 번에 올린다(presence는 31초에 4번까지, js/net/realtime.js)
});

const ASK_SEEN_MAX = 64;
const lower = (v) => String(v || '').toLowerCase();

/**
 * @param {{ name?: () => string, emit?: (ev:string, data:any) => void, record?: (r:{games:number,wins:number}) => void,
 *           link?: (topic:string, key:string) => object, now?: () => number, later?: (fn:Function, ms:number) => any,
 *           cancel?: (id:any) => void, crypto?: boolean, log?: Function }} [o]
 *   link = 파티 허브 연결을 만드는 함수(시험에서 가짜를 넣는다. 기본은 js/net/party.js createPartyLink)
 *   crypto = false면 WebCrypto가 없는 곳처럼 파티를 만들지도 받지도 않는다
 */
export function createPartyCore(o = {}) {
  const now = typeof o.now === 'function' ? o.now : () => Date.now();
  const later = typeof o.later === 'function' ? o.later : (fn, ms) => setTimeout(fn, ms);
  const cancel = typeof o.cancel === 'function' ? o.cancel : (id) => clearTimeout(id);
  const log = typeof o.log === 'function' ? o.log : () => {};
  const makeLink = typeof o.link === 'function' ? o.link : (topic, key) => createPartyLink({ topic, key, log });
  const canCrypto = () => o.crypto !== false && partyCryptoAvailable();
  const myName = () => cleanPartyText(typeof o.name === 'function' ? o.name() : '', PARTY.NAME_MAX);

  function emit(ev, data) {
    if (typeof o.emit !== 'function') return;
    try { o.emit(ev, data); } catch (e) { log('party emit', ev, e && e.message); }
  }
  const toast = (key, vars) => emit('toast', { key, vars: vars || {} });
  const offSafe = (f) => { try { if (typeof f === 'function') f(); } catch (_) { /* 이미 풀림 */ } };

  let disposed = false;
  let party = null;   // 지금 파티(아래 newParty)
  let room = null;    // { r, me, id, offs }
  let expect = null;  // { roomId, at } 초대 흐름으로 들어가는 방
  let asked = null;   // { roomId, hostId, at, timer } 방장에게 물은 것
  let askTimer = 0, askTries = 0;
  let follow = null;  // 따라가기 제안
  let partyIds = new Set();   // 내 방에 있는 파티원의 플레이어 id(나 포함, 둘 이상일 때만)
  let forming = null;         // (방장) 파티를 만드는 중인 Promise
  let joining = 0;            // 파티표로 들어가는 중(번호)
  const askSeen = new Map();  // (방장) 플레이어 id → 마지막 ask 시각

  /* ---------------- 파티 객체 ---------------- */

  function newParty(t) {
    return {
      pid: t.pid, sec: t.sec, lk: t.lk, pub: t.pub, ln: t.ln, leader: !!t.leader, myKey: t.myKey,
      joinedAt: now(), link: null, offs: [],
      priv: t.priv || null, verify: t.verify || null,
      q: 0, line: null, chain: Promise.resolve(), ending: false, closed: false,
      beacon: null, seenQ: 0, handledQ: t.leader ? Infinity : null, judged: new Set(),
      members: new Map(), synced: false, formed: false,
      timers: { beacon: 0, gone: 0, alone: 0, publish: 0 }
    };
  }

  /** 파티원 수(나 포함). presence가 아직 안 왔으면 나 하나 */
  function sizeOf(p) {
    if (!p) return 0;
    return p.members.has(p.myKey) ? p.members.size : p.members.size + 1;
  }
  const inRealParty = () => !!party && sizeOf(party) >= 2;

  function myMeta(p) {
    return { n: myName(), r: room ? room.id : '', p: room ? room.me : '', j: p.joinedAt };
  }

  function openLink(p) {
    let link;
    try { link = makeLink(partyTopic(p.pid, p.sec), p.myKey); } catch (e) { log('party link', e && e.message); return false; }
    p.link = link;
    p.offs.push(link.on('change', () => onPresence(p)), link.on('state', () => { if (party === p) emit('change'); }));
    link.start();
    return true;
  }

  function clearTimers(p) {
    for (const k of Object.keys(p.timers)) { if (p.timers[k]) cancel(p.timers[k]); p.timers[k] = 0; }
  }

  /** 파티를 내려놓는다(연결을 닫는다). toastKey가 있으면 알린다 */
  function drop(p, toastKey) {
    if (!p || p.closed) return;
    p.closed = true;
    log('party drop', p.pid, toastKey || '-');
    clearTimers(p);
    for (const f of p.offs.splice(0)) offSafe(f);
    if (p.link) { try { p.link.close(); } catch (_) { /* 이미 닫힘 */ } }
    if (party === p) {
      party = null;
      refresh();
      if (toastKey) toast(toastKey);
    }
  }

  /* ---------------- 파티장 ---------------- */

  /** 파티장 줄을 새 순번으로 서명해 올린다(방이 바뀔 때마다). 순서는 p.chain이 지킨다 */
  function publishBeacon(p) {
    if (!p || !p.leader || p.closed) return Promise.resolve();
    p.chain = p.chain.then(async () => {
      if (p.closed && !p.ending) return;
      const r = room && room.r;
      const meta = (r && r.meta) || {};
      const b = {
        q: ++p.q, r: room ? partyRoomId(room.id) : '', nm: meta.name || '',
        f: (meta.locked ? PARTY.FLAG_LOCKED : 0) | (p.ending ? PARTY.FLAG_ENDED : 0), at: now()
      };
      let line;
      try { line = await signBeacon(p.priv, p.pid, p.lk, b); } catch (e) { log('party sign', e && e.message); return; }
      if (p.closed && !p.ending) return;
      p.line = line;
      p.beacon = { q: line.q, r: line.r, nm: line.nm, f: line.f, at: line.at };
      if (p.link) await p.link.track({ ...myMeta(p), ...line });
    }).catch((e) => log('party beacon', e && e.message));
    return p.chain;
  }

  /** 내 presence 줄을 다시 올린다(방이 바뀜). 파티장은 새 파티장 줄과 함께 */
  function publishMine(p) {
    if (!p || p.closed || !p.link) return;
    if (p.timers.publish) { cancel(p.timers.publish); p.timers.publish = 0; }
    if (p.leader) { publishBeacon(p); return; }
    p.link.track(myMeta(p));
  }

  /**
   * 방에서 나온 것은 DETACH_PUBLISH_MS 뒤에 올린다. 그 사이 다른 방에 붙으면(방 옮기기) attach가 한 번에 올린다.
   * presence 올리기는 연결마다 31초에 4번까지라(js/net/realtime.js), 나오기와 붙기를 따로 올리면 파티장의 다음 이동이 30초 가까이 늦게 보일 수 있다
   */
  function publishLater(p) {
    if (!p || p.closed || p.timers.publish) return;
    p.timers.publish = later(() => { p.timers.publish = 0; if (party === p && !room) publishMine(p); }, PARTY_TIMING.DETACH_PUBLISH_MS);
  }

  /** (방장) 파티가 없으면 내가 파티장으로 만든다 → true(파티가 있다) */
  function ensureParty() {
    if (party) return Promise.resolve(true);
    if (forming) return forming;
    if (!canCrypto()) return Promise.resolve(false);
    forming = (async () => {
      try {
        const keys = await makeLeaderKeys();
        if (disposed) return false;
        if (party) return true;
        const myKey = newMemberKey();
        const p = newParty({ pid: newPartyId(), sec: newPartySecret(), lk: myKey, pub: keys.pub, ln: myName(), leader: true, myKey, priv: keys.privateKey });
        party = p;
        if (!openLink(p)) { party = null; return false; }
        log('party formed', p.pid);
        publishBeacon(p);
        armAlone(p, 0);
        refresh();
        return true;
      } catch (e) {
        log('party form', e && e.message);
        return false;
      } finally {
        forming = null;
      }
    })();
    return forming;
  }

  /** 파티장이 혼자면 ALONE_MS 뒤 파티를 끝낸다(others = 나 말고 파티원 수) */
  function armAlone(p, others) {
    if (!p.leader) return;
    if (others > 0) { if (p.timers.alone) { cancel(p.timers.alone); p.timers.alone = 0; } return; }
    if (!p.timers.alone) p.timers.alone = later(() => { p.timers.alone = 0; if (party === p) endAsLeader(p, p.formed ? 'room.party.alone' : null); }, PARTY_TIMING.ALONE_MS);
  }

  /** 파티장이 파티를 끝낸다: 끝 표시를 서명해 올리고 잠깐 뒤 연결을 닫는다 */
  function endAsLeader(p, toastKey) {
    if (!p || p.closed || p.ending) return;
    p.ending = true;
    if (party === p) { party = null; refresh(); if (toastKey) toast(toastKey); }
    clearTimers(p);
    const close = () => { p.ending = false; drop(p); };
    const guard = later(close, PARTY_TIMING.END_FLUSH_MS * 3);
    publishBeacon(p).then(() => later(() => { cancel(guard); close(); }, PARTY_TIMING.END_FLUSH_MS));
  }

  /* ---------------- 파티원 ---------------- */

  /** 파티표를 받아 그 파티에 든다 */
  async function joinParty(tk) {
    const mine = ++joining;
    let verify;
    try { verify = await importLeaderKey(tk.pub); } catch (e) { log('party key', e && e.message); return; }
    if (disposed || mine !== joining) return;
    if (party && party.pid === tk.pid) return;
    if (inRealParty()) return;                 // 그 사이 다른 파티에 들었다
    if (party) { if (party.leader) endAsLeader(party, null); else drop(party); }   // 혼자인 파티는 내려놓는다
    const p = newParty({ ...tk, leader: false, myKey: newMemberKey(), verify });
    log('party join', p.pid);
    party = p;
    if (!openLink(p)) { party = null; refresh(); return; }
    p.link.track(myMeta(p));
    p.timers.beacon = later(() => { p.timers.beacon = 0; if (party === p && !p.beacon) drop(p); }, PARTY_TIMING.BEACON_WAIT_MS);
    refresh();
  }

  /** 파티 허브 presence가 바뀜 */
  function onPresence(p) {
    if (party !== p || p.closed) return;
    const prev = p.members;
    const next = new Map();
    const leaderMetas = [];
    for (const { key, metas } of p.link.members()) {
      if (!MEMBER_KEY_RE.test(key) || !Array.isArray(metas)) continue;
      let best = null;
      for (const meta of metas) {
        const m = readMember(meta);
        if (m && (!best || m.j >= best.j)) best = m;
        if (key === p.lk && !p.leader) leaderMetas.push(meta);
      }
      if (best) next.set(key, best);
    }
    // 인원 한도: 먼저 든 사람부터(파티장과 나는 늘 남긴다)
    if (next.size > PARTY.MAX) {
      const keep = [...next.entries()].sort((a, b) => (a[0] === p.lk ? -1 : b[0] === p.lk ? 1 : a[0] === p.myKey ? -1 : b[0] === p.myKey ? 1 : a[1].j - b[1].j)).slice(0, PARTY.MAX);
      next.clear();
      for (const [k, m] of keep) next.set(k, m);
    }
    p.members = next;
    const others = [...next.keys()].filter((k) => k !== p.myKey);
    // 알림: 처음 둘 이상이 됐을 때 한 번, 그 뒤로는 들어옴과 나감(처음 받은 목록은 알리지 않는다)
    if (!p.formed && others.length) {
      p.formed = true;
      const who = p.leader ? next.get(others[0]) : next.get(p.lk);
      toast('room.party.formed', { name: (who && who.n) || p.ln || '' });
    } else if (p.synced) {
      for (const k of others) if (!prev.has(k) && k !== p.lk) { const m = next.get(k); toast('room.party.joined', { name: m.n }); }
      for (const [k, m] of prev) if (k !== p.myKey && k !== p.lk && !next.has(k)) toast('room.party.left', { name: m.n });
    }
    p.synced = true;
    if (p.leader) {
      armAlone(p, others.length);
    } else if (leaderMetas.length) {
      if (p.timers.gone) { cancel(p.timers.gone); p.timers.gone = 0; }
      judgeLeader(p, leaderMetas);
    } else if (p.beacon && !p.timers.gone) {
      // 파티장이 사라졌다(탭을 닫았거나 연결이 끊김): 잠깐 기다렸다가 끝낸다
      p.timers.gone = later(() => { p.timers.gone = 0; if (party === p) drop(p, 'room.party.leaderGone'); }, PARTY_TIMING.LEADER_GONE_MS);
    }
    refresh();
  }

  /**
   * 파티장 자리의 줄들 가운데 새 줄만 서명을 확인하고, 순번이 가장 큰 맞는 줄을 따른다.
   * 확인한 줄은 서명만이 아니라 줄 전체로 기억한다(서명을 베끼고 방 번호만 고친 줄을 먼저 본 탓에 진짜 줄을 건너뛰면 안 된다)
   */
  async function judgeLeader(p, metas) {
    const keyOf = (m) => JSON.stringify([m.sig, m.q, m.r, m.nm, m.f, m.at]);
    const fresh = metas.filter((m) => m && typeof m.sig === 'string' && !p.judged.has(keyOf(m)));
    if (!fresh.length) return;
    for (const m of fresh) {
      p.judged.add(keyOf(m));
      if (p.judged.size > 200) p.judged.delete(p.judged.values().next().value);
    }
    let best = null;
    for (const m of fresh) {
      const b = await verifyBeacon(p.verify, p.pid, p.lk, m);
      if (b && (!best || b.q > best.q)) best = b;
      else if (!b) log('party beacon dropped');
    }
    if (best && party === p && !p.closed) applyBeacon(p, best);
  }

  function applyBeacon(p, b) {
    if (b.q <= p.seenQ) return;          // 옛 줄(다시 올린 것 포함)
    p.seenQ = b.q;
    p.beacon = b;
    if (p.timers.beacon) { cancel(p.timers.beacon); p.timers.beacon = 0; }
    if (b.f & PARTY.FLAG_ENDED) { drop(p, 'room.party.ended'); return; }
    if (p.handledQ == null) p.handledQ = b.q;   // 든 때의 상태는 이동이 아니다
    refresh();
  }

  /* ---------------- 방 채널(pty) ---------------- */

  function sendPty(to, msg) {
    if (!room) return;
    try { room.r.sendTo(to, PARTY_EVENT, msg); } catch (e) { log('party send', e && e.message); }
  }

  function clearAsk() {
    if (askTimer) { cancel(askTimer); askTimer = 0; }
    if (asked && asked.timer) cancel(asked.timer);
    asked = null;
  }

  /** (초대로 들어온 사람) 방장에게 파티표를 달라고 묻는다 */
  function askHost() {
    askTimer = 0;
    if (!room || disposed || inRealParty() || !canCrypto()) return;
    const r = room.r;
    const host = typeof r.hostId === 'function' ? r.hostId() : null;
    if (!host) {
      if (++askTries < PARTY_TIMING.ASK_TRIES) askTimer = later(askHost, PARTY_TIMING.ASK_RETRY_MS);
      return;
    }
    if (host === room.me) return;   // 내가 방장이다(아무도 없는 방)
    clearAsk();
    asked = { roomId: lower(room.id), hostId: host, at: now(), timer: 0 };
    asked.timer = later(() => { asked = null; }, PARTY_TIMING.ASK_WAIT_MS);
    sendPty(host, { k: 'ask', pv: PARTY.VERSION });
  }

  function onRoomMessage(payload, m) {
    if (!room || disposed || !payload || typeof payload !== 'object' || payload.pv !== PARTY.VERSION) return;
    const from = m && typeof m.from === 'string' ? m.from : '';
    if (!from || from === room.me) return;
    if (m.to && m.to !== room.me) return;
    if (payload.k === 'ask') onAsk(from);
    else if (payload.k === 'offer') onOffer(from, payload);
    else if (payload.k === 'full') onFull(from);
  }

  /** (방장) ask: 방 명단에 있는 사람에게만, 한 사람에 ASK_GAP_MS에 한 번 */
  function onAsk(from) {
    const cur = room;
    const r = cur.r;
    if (!canCrypto() || typeof r.isHost !== 'function' || !r.isHost()) return;
    if (!(typeof r.players === 'function' ? r.players() : []).some((x) => x && x.id === from)) return;
    const t = now();
    const last = askSeen.get(from);
    if (last != null && t - last < PARTY_TIMING.ASK_GAP_MS) return;
    askSeen.set(from, t);
    if (askSeen.size > ASK_SEEN_MAX) askSeen.delete(askSeen.keys().next().value);
    if (party && sizeOf(party) >= PARTY.MAX) { sendPty(from, { k: 'full', pv: PARTY.VERSION }); return; }
    ensureParty().then((ok) => {
      if (!ok || !party || room !== cur) return;
      sendPty(from, ticketMessage(party));
    });
  }

  /** (물은 사람) offer: 내가 물은 방장에게서, 같은 방에서, 시간 안에 온 것만 */
  function onOffer(from, payload) {
    const a = asked;
    if (!a || from !== a.hostId || !room || lower(room.id) !== a.roomId || now() - a.at > PARTY_TIMING.ASK_WAIT_MS) return;
    const tk = readTicket(payload);
    if (!tk) return;
    clearAsk();
    if (party && party.pid === tk.pid) return;
    if (inRealParty()) return;
    joinParty(tk);
  }

  function onFull(from) {
    if (!asked || from !== asked.hostId) return;
    clearAsk();
    toast('room.party.full');
  }

  /* ---------------- 파생 값 ---------------- */

  function recomputeIds() {
    const next = new Set();
    const p = party;
    if (p && room) {
      const here = lower(room.id);
      for (const [k, m] of p.members) if (k !== p.myKey && m.p && m.r && lower(m.r) === here) next.add(m.p);
      if (next.size) next.add(room.me);
    }
    partyIds = next;
  }

  function recomputeFollow() {
    const p = party;
    let next = null;
    if (p && !p.leader && p.beacon && p.handledQ != null && p.beacon.q > p.handledQ && inRealParty()) {
      const b = p.beacon;
      if (b.r && lower(b.r) !== lower(room ? room.id : '')) {
        next = { q: b.q, roomId: b.r, roomName: b.nm, locked: !!(b.f & PARTY.FLAG_LOCKED), leaderName: leaderName(p) };
      }
    }
    const same = (a, b) => (!a && !b) || (!!a && !!b && a.q === b.q && a.roomId === b.roomId && a.locked === b.locked && a.roomName === b.roomName && a.leaderName === b.leaderName);
    if (!same(follow, next)) { follow = next; emit('follow', follow ? { ...follow } : null); }
  }

  function leaderName(p) {
    if (p.leader) return myName();
    const m = p.members.get(p.lk);
    return (m && m.n) || p.ln || '';
  }

  function refresh() {
    recomputeIds();
    recomputeFollow();
    emit('change');
  }

  /* ---------------- 세션 연결 ---------------- */

  function attach(r, { me } = {}) {
    if (disposed || !r) return;
    detach(true);
    const id = String(r.id || '');
    room = { r, me: String(me || (r.me && r.me.id) || ''), id, offs: [] };
    if (typeof r.handle === 'function') room.offs.push(r.handle(PARTY_EVENT, (payload, m) => onRoomMessage(payload, m)));
    if (party) publishMine(party);
    const ex = expect;
    expect = null;
    askTries = 0;
    if (ex && ex.roomId === lower(id) && now() - ex.at < PARTY_TIMING.EXPECT_MS && !inRealParty()) askHost();
    refresh();
  }

  function detach(quiet = false) {
    if (!room) return;
    for (const f of room.offs.splice(0)) offSafe(f);
    room = null;
    clearAsk();
    if (party) publishLater(party);
    if (!quiet) refresh();
  }

  /** 이 방 플레이어 id가 파티원인가(내 방에 파티원이 둘 이상일 때만 true) */
  function has(id) {
    return partyIds.has(String(id));
  }

  /** 팀 자동 배정: 파티원이 가장 많은 팀 가운데 자리가 남은 팀. 없으면 null(세션의 원래 규칙) */
  function teamFor(list, me, cap) {
    if (!partyIds.size || !Array.isArray(list)) return null;
    const n = {}, size = {};
    for (const t of TEAM_IDS) { n[t] = 0; size[t] = 0; }
    for (const x of list) {
      if (!x || x.id === me || !TEAM_IDS.includes(x.team)) continue;
      size[x.team]++;
      if (partyIds.has(String(x.id))) n[x.team]++;
    }
    const limit = Math.max(1, Number(cap) || 1);
    const order = TEAM_IDS.filter((t) => n[t] > 0).sort((a, b) => n[b] - n[a]);
    for (const t of order) if (size[t] < limit) return t;
    return null;
  }

  /**
   * 결과를 기록한 판(경기당 한 번). 파티원이 한 명이라도 같이 뛰었으면 함께한 판 +1.
   * 같이 이긴 판: 팀전과 폭파 미션은 내 팀이 이기고 같은 팀에 파티원이 있었을 때, 좀비 물량 막기는 깼을 때. 개인전은 없다.
   * @param {{ mode:string, win:boolean, team?:string, me:string, players:Array<{id,team?}> }} m
   * @returns {{ games:number, wins:number } | null}
   */
  function noteMatch(m) {
    if (!m || !Array.isArray(m.players) || !partyIds.size) return null;
    const me = String(m.me || '');
    const mates = m.players.filter((x) => x && String(x.id) !== me && partyIds.has(String(x.id)));
    if (!mates.length) return null;
    let won = false;
    if (m.mode === 'zombie') won = !!m.win;
    else if (m.mode !== 'ffa') won = !!m.win && !!m.team && mates.some((x) => x.team === m.team);
    const res = { games: 1, wins: won ? 1 : 0 };
    if (typeof o.record === 'function') { try { o.record(res); } catch (e) { log('party record', e && e.message); } }
    return res;
  }

  /* ---------------- 화면 쪽 ---------------- */

  /** 초대 흐름(js/ui/invite.js)이 참가 직전에 부른다. 따라가기('party')로 들어가는 방은 묻지 않는다 */
  function inviteJoin(roomId, source) {
    if (disposed) return;
    const id = partyRoomId(roomId);
    expect = id && source !== 'party' ? { roomId: lower(id), at: now() } : null;
  }

  /** 따라가기 제안에 답한다. go면 갈 방 { roomId, locked }을 돌려준다(그 사이 바뀌었으면 null) */
  function decide(q, go) {
    const p = party;
    if (!p || !follow || follow.q !== q) return null;
    const f = follow;
    p.handledQ = Math.max(p.handledQ || 0, q);
    follow = null;
    emit('follow', null);
    emit('change');
    return go ? { roomId: f.roomId, locked: f.locked } : null;
  }

  /** [파티장에게 가기]: 파티장이 다른 방에 있으면 그 방 */
  function leaderRoom() {
    const p = party;
    if (!p || p.leader || !p.beacon || !p.beacon.r) return null;
    if (room && lower(room.id) === lower(p.beacon.r)) return null;
    return { roomId: p.beacon.r, locked: !!(p.beacon.f & PARTY.FLAG_LOCKED) };
  }

  /** [파티 나가기](파티원) 또는 [파티 끝내기](파티장) */
  function leave() {
    const p = party;
    if (!p) return;
    if (p.leader) endAsLeader(p, 'room.party.ended');
    else drop(p);
    refresh();
  }

  /** 화면이 그릴 값. 파티가 없으면 null */
  function view() {
    const p = party;
    if (!p) return null;
    const here = room ? lower(room.id) : '';
    const rows = [];
    for (const [k, m] of p.members) {
      rows.push({ key: k, name: k === p.myKey ? myName() : m.n, leader: k === p.lk, me: k === p.myKey, here: !!here && lower(m.r) === here, j: m.j });
    }
    if (!p.members.has(p.myKey)) rows.push({ key: p.myKey, name: myName(), leader: p.leader, me: true, here: !!room, j: p.joinedAt });
    rows.sort((a, b) => (a.leader !== b.leader ? (a.leader ? -1 : 1) : a.j - b.j));
    const go = leaderRoom();
    return {
      leader: p.leader,
      size: rows.length,
      members: rows.map(({ j, ...x }) => x),
      leaderName: leaderName(p),
      leaderRoom: go ? go.roomId : '',
      connected: !!(p.link && p.link.connected)
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    detach(true);
    clearAsk();
    const p = party;
    if (p) { if (p.leader) endAsLeader(p, null); else drop(p); }
    party = null;
    follow = null;
    partyIds = new Set();
  }

  return {
    attach, detach: () => detach(false), has, teamFor, noteMatch, inviteJoin, decide, leaderRoom, leave, view, dispose,
    get follow() { return follow ? { ...follow } : null; },
    get active() { return inRealParty(); },
    /** 시험용: 지금 파티의 내부 값 */
    debug: () => (party ? { pid: party.pid, leader: party.leader, myKey: party.myKey, lk: party.lk, seenQ: party.seenQ, handledQ: party.handledQ, q: party.q, size: sizeOf(party) } : null)
  };
}
