/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 중계 허브 하나(로비 또는 방 하나)의 상태와 메시지 처리. 참가·퇴장, broadcast(전원·특정 대상), presence(입장·퇴장·메타),
 *          연결별 크기·속도 제한과 죽은 연결 정리. 네트워크와 타이머를 모르는 모듈이라 Durable Object와 node 시험이 같이 쓴다.
 */
/*
 * 연결(conn)은 { send(text), close(code, reason), save(state) }를 가진 물건이다.
 *   Durable Object: WebSocket을 감싸고 save = ws.serializeAttachment(state)   (worker.js)
 *   Node 어댑터·시험: node 소켓이나 가짜 연결을 감싼 물건                      (src/node.js, tests/relay.test.mjs)
 * 연결마다 남기는 상태(save) = { v, id, hub, at, seen, m, h?, o?, mu?, closed? }, m = { jr, key, pres, self, meta, ref } | null
 *   at = 연결 시각, seen = 마지막으로 메시지를 받은 시각(SEEN_SAVE_MS마다 갱신), h = 1이면 숨은 관전자(운영자, 아래),
 *   o = 1이면 운영자 명령을 보낼 수 있는 숨은 연결, mu = 1이면 채팅 금지된 키로 참가한 연결,
 *   jr = 참가 join_ref, key = presence 키(플레이어 id), pres = presence 사용, self = 내 broadcast도 받기,
 *   meta = track한 presence 한 줄, ref = 그 줄의 phx_ref
 * Durable Object가 잠들었다 깨어나면 메모리는 비고 이 상태만 남는다. attach(conn, 남긴 상태)로 허브를 다시 세운다.
 * 죽은 연결 판단은 seen과, 잠든 동안 런타임이 하트비트에 대신 답한 시각(sweep의 seenAt)으로 한다.
 *
 * 숨은 관전자(attach(conn, null, { hidden: true }), 운영자 몰래 관전. 관전 표 확인은 worker.js·node.js가 연결을 받기 전에 한다)
 *   - 참가(phx_join)·나가기·하트비트만 처리한다. broadcast·presence track·그 밖의 것은 답 없이 버린다(경고·끊기도 없다)
 *   - presence에 오르지 않으므로 다른 사람의 presence_state·diff에 나오지 않는다. 인원(members·maxConns·maxMembers)에도 세지 않는다
 *   - 방의 presence와 대상 없는 프레임을 받는다. 특정 사람에게 가는 메시지(to)는 받지 않는다
 *   - 연결 상태에 h를 남겨 Durable Object가 잠들었다 깨어나도 숨은 관전자로 다시 붙는다
 * 방 정보(roomInfo): 보이는 참가자 수, 비밀번호 방인지, 방장이 보낸 _meta에서 본 방 이름·모드·맵. 운영자 방 목록(registry.js)에 올린다.
 *
 * 운영자(attach(conn, null, { hidden: true, op: true }), 표 범위 'op'. docs/ADMIN_INGAME_PLAN.md 7.2)
 *   - 숨은 관전자와 같고, 연결 상태에 o = 1을 더 남긴다(깨어나도 운영자로 다시 붙는다)
 *   - 참가한 뒤 { event:'op', payload:{ cmd, key?, text?, reason? } }를 보낼 수 있다. 답은 phx_reply ok { n } 또는 error { reason }
 *       kick {key, reason}   그 키의 보이는 연결마다 _opkick을 보내고 4010 'op_kick'으로 끊는다. n = 끊은 수
 *       mute {key} / unmute {key}  채팅 금지 키 목록(muted)에 넣고 뺀다. 그 키의 연결에 _opmute {on}. n = 알린 연결 수
 *       say {text}           참가한 모든 연결(숨은 연결 포함)에 _opsay {text}. n = 받은 연결 수
 *       close {reason}       보이는 연결 모두에 _opclose를 보내고 4011 'op_close'로 끊는다. 10분 동안 보이는 연결·참가를 받지 않는다
 *   - 운영자가 보내는 것은 방 프레임 모양이다: broadcast 'f' { f:'_op', t, m:[['_opkick'|'_opmute'|'_opsay'|'_opclose', {…}]] }.
 *     일반 클라이언트는 키·메시지 이름에 '_op'를 쓸 수 없고(rules.js reserved_key·reserved_event) f는 보낸 사람 키여야 하므로 위조할 수 없다
 *   - 채팅 금지 키(muted)와 방 닫힘(closedUntil)은 메모리 값이다. 채팅 금지는 그 키 연결의 상태에 mu = 1을 남겨
 *     연결이 남아 있는 동안은 깨어나도 다시 세운다. 그 키의 연결이 모두 나간 뒤 객체가 잠들면 풀린다. 방 닫힘은 잠들면 풀린다
 */
import {
  Bucket, LIMITS, checkFrame, cleanMeta, cleanOpText, cleanRoomMeta, frameFor, isChatEvent, isKey, joinConfig, maskHub, parseEnvelope, parseHub, randomTag,
  broadcastText, presenceDiffText, presenceStateText, replyText, systemText
} from './rules.js';

const SAVED_VERSION = 1;
/** 마지막 활동 시각을 연결 상태에 남기는 간격. 깨어난 뒤 죽은 연결을 가릴 수 있을 만큼만 자주 남긴다 */
const SEEN_SAVE_MS = 30000;

/** 운영자 명령(docs/ADMIN_INGAME_PLAN.md 7.2) */
export const OP = Object.freeze({
  EVENT: 'op',                 // 운영자 연결이 보내는 메시지 이름
  FROM: '_op',                 // 운영자 프레임의 f
  CMDS: Object.freeze(['kick', 'mute', 'unmute', 'say', 'close']),
  CODE_KICK: 4010,             // 강퇴로 끊을 때의 닫기 코드(이유 'op_kick')
  CODE_CLOSE: 4011,            // 방 닫기로 끊을 때의 닫기 코드(이유 'op_close')
  CLOSE_MS: 10 * 60 * 1000,    // 방을 닫은 뒤 새 보이는 연결을 받지 않는 시간
  SESSION_MS: 60 * 60 * 1000,  // 운영자 연결이 명령을 보낼 수 있는 시간(연결한 때부터). 지나면 콘솔에서 운영자 탭을 다시 연다
  SAY_CHARS: 120,
  REASON_CHARS: 40
});

export class Hub {
  /**
   * @param {string} name 허브 이름(rules.parseHub)
   * @param {{ now?: () => number, limits?: object, log?: (line: object) => void }} [opts]
   */
  constructor(name, { now = () => Date.now(), limits = LIMITS, log = () => {} } = {}) {
    const info = parseHub(name);
    if (!info) throw new Error('허브 이름이 아닙니다: ' + name);
    this.name = name;
    this.kind = info.kind;
    this.topic = info.topic;
    this.limits = limits;
    this.cap = limits[info.kind];
    this.now = now;
    this.log = log;
    this.conns = new Map();          // conn -> 실행 중 정보 { st, last, msg, chars, pres, drops, dropAt, warnAt }
    this.refPrefix = randomTag(6);   // 깨어날 때마다 새로 정하므로 잠들기 전의 ref와 겹치지 않는다
    this.refSeq = 0;
    this.since = now();              // 통계는 이 객체가 생기거나 깨어난 뒤부터 센다
    this.roomMeta = null;            // 방장이 보낸 _meta에서 본 방 이름·모드·맵(운영자 방 목록용). 깨어나면 다음 _meta까지 비어 있다
    this.hidden = 0;                 // 숨은 관전자 연결 수
    this.rev = 0;                    // 방 정보(roomInfo)가 바뀔 수 있는 일(참가·퇴장·presence·_meta)마다 1씩. 어댑터가 이 값으로 다시 알릴지 정한다
    this.muted = new Set();          // 운영자가 채팅을 막은 presence 키(메모리 값, 위 설명)
    this.closedUntil = 0;            // 운영자가 방을 닫았으면 이 시각까지 보이는 연결·참가를 받지 않는다(메모리 값)
    this.stats = { opened: 0, closedIdle: 0, closedAbuse: 0, msgsIn: 0, msgsOut: 0, charsIn: 0, charsOut: 0, dropped: 0, rejected: 0, op: 0 };
  }

  /** 운영자가 닫은 방인가(닫은 뒤 OP.CLOSE_MS 동안) */
  isClosed() {
    return this.closedUntil > this.now();
  }

  /** 연결 수(숨은 관전자 포함). 알람·빈 허브 정리가 이 값을 본다 */
  get size() { return this.conns.size; }

  /** 새 연결을 더 받을 수 있는가. hidden = 숨은 관전자(따로 maxHidden까지) */
  canAccept({ hidden = false } = {}) {
    if (hidden) return this.kind === 'room' && this.hidden < (this.limits.maxHidden || 0);
    if (this.isClosed()) return false;
    return this.conns.size - this.hidden < this.cap.maxConns;
  }

  /**
   * 새 연결(saved 없음) 또는 깨어난 뒤 다시 세우는 연결(saved = 남긴 상태). 받지 않는 상태면 false.
   * opts.hidden = 숨은 관전자, opts.op = 운영자(hidden과 함께만 뜻이 있다). 새 연결일 때만 본다
   */
  attach(conn, saved, { hidden = false, op = false } = {}) {
    const t = this.now();
    let st;
    if (saved) {
      if (typeof saved !== 'object' || saved.hub !== this.name || saved.closed) return false;
      const at = Number.isFinite(+saved.at) ? +saved.at : t;
      st = { v: SAVED_VERSION, id: String(saved.id || randomTag()), hub: this.name, at, seen: Number.isFinite(+saved.seen) ? +saved.seen : at, m: saved.m && typeof saved.m === 'object' ? { ...saved.m } : null };
      if (saved.h === 1) {
        st.h = 1;
        if (saved.o === 1) st.o = 1;
        if (st.m) { st.m.meta = null; st.m.ref = null; }
      } else if (saved.mu === 1 && st.m && isKey(st.m.key)) {
        // 채팅 금지된 키의 연결: 깨어난 뒤에도 금지를 이어 간다
        st.mu = 1;
        this.muted.add(st.m.key);
      }
    } else {
      st = { v: SAVED_VERSION, id: randomTag(), hub: this.name, at: t, seen: t, m: null };
      if (hidden) { st.h = 1; if (op) st.o = 1; }
      this.stats.opened++;
    }
    if (st.h) this.hidden++;
    const L = this.limits;
    this.conns.set(conn, {
      st,
      // 깨어난 연결의 마지막 활동은 남긴 seen이다. "지금"으로 두면 하트비트가 끊긴 연결이 깨어날 때마다 되살아난다
      last: st.seen,
      msg: new Bucket(L.msgPerSec, L.msgBurst, t),
      chars: new Bucket(L.charsPerSec, L.charsBurst, t),
      pres: [], drops: 0, dropAt: t, warnAt: -Infinity
    });
    if (!saved) this._save(conn, st);
    return true;
  }

  /** 들어온 글자 하나. text가 문자열이 아니면(바이너리) 거절한다 */
  receive(conn, text) {
    const rt = this.conns.get(conn);
    if (!rt) return;
    const t = this.now();
    this._seen(conn, rt, t);
    const len = typeof text === 'string' ? text.length : 0;
    if (!rt.msg.take(1, t) || !rt.chars.take(len, t)) { this._abuse(conn, rt, t, 'rate_limited', true); return; }
    this.stats.msgsIn++;
    this.stats.charsIn += len;
    const { msg, error } = parseEnvelope(text, this.limits);
    if (error) { this._abuse(conn, rt, t, error); return; }
    if (msg.topic === 'phoenix') {
      if (msg.event === 'heartbeat') this._send(conn, replyText('phoenix', msg.ref, 'ok'));
      return;
    }
    if (msg.topic !== this.topic) { this._reply(conn, msg, 'error', { reason: 'topic_not_allowed' }); return; }
    if (rt.st.h) {
      // 숨은 관전자: 듣기만 한다. 보내려는 것은 답 없이 버린다(다른 사람에게 아무 흔적도 남기지 않는다)
      if (msg.event === 'phx_join') this._join(conn, rt, msg);
      else if (msg.event === 'phx_leave') this._leave(conn, rt, msg);
      else if (msg.event === OP.EVENT && rt.st.o === 1) this._op(conn, rt, msg);   // 운영자 표로 붙은 연결만
      else this.stats.hiddenDropped = (this.stats.hiddenDropped || 0) + 1;
      return;
    }
    switch (msg.event) {
      case 'phx_join': this._join(conn, rt, msg); return;
      case 'phx_leave': this._leave(conn, rt, msg); return;
      case 'broadcast': this._broadcast(conn, rt, msg, t); return;
      case 'presence': this._presence(conn, rt, msg, t); return;
      case 'access_token': return;   // Supabase 클라이언트가 보내는 토큰 갱신. 이 서버는 쓰지 않는다
      default: this._reply(conn, msg, 'error', { reason: 'unknown_event' });
    }
  }

  /** 허브를 거치지 않은 활동(어댑터가 직접 답한 하트비트)을 마지막 활동으로 적는다 */
  touch(conn) {
    const rt = this.conns.get(conn);
    if (rt) this._seen(conn, rt, this.now());
  }

  _seen(conn, rt, t) {
    rt.last = t;
    if (t - rt.st.seen >= SEEN_SAVE_MS) {
      rt.st.seen = t;
      this._save(conn, rt.st);
    }
  }

  /** 연결이 닫혔다(클라이언트가 닫음·오류). 두 번 불려도 된다 */
  detach(conn) {
    const rt = this.conns.get(conn);
    if (!rt) return;
    this.conns.delete(conn);
    if (rt.st.h) this.hidden--;
    this.rev++;
    const m = rt.st.m;
    rt.st.m = null;
    rt.st.closed = true;
    this._save(conn, rt.st);   // 깨어날 때 이 연결을 다시 세우지 않게 한다
    if (m && m.meta) this._diff({}, { [m.key]: { metas: [metaOut(m)] } });
  }

  /** 서버가 연결을 끊는다 */
  kill(conn, code, reason) {
    try { conn.close(code, reason); } catch (_) { /* 이미 닫힘 */ }
    this.detach(conn);
  }

  /**
   * 오래 아무 소리가 없는 연결을 닫는다(주기 작업). seenAt(conn) = 허브가 모르는 마지막 활동 시각
   * (Durable Object가 잠든 채 런타임이 하트비트에 대신 답한 시각). → 닫은 수
   */
  sweep(seenAt = () => 0) {
    const t = this.now();
    let n = 0;
    for (const [conn, rt] of [...this.conns]) {
      const last = Math.max(rt.last, +seenAt(conn) || 0);
      if (t - last <= this.limits.idleMs) continue;
      this.stats.closedIdle++;
      this.kill(conn, 4001, 'idle');
      n++;
    }
    return n;
  }

  /** 참가 중인 사람 수, presence를 올린 사람 수(숨은 관전자는 세지 않는다. hidden에 따로) */
  counts() {
    let members = 0, tracked = 0;
    for (const rt of this.conns.values()) {
      if (!rt.st.m || rt.st.h) continue;
      members++;
      if (rt.st.m.meta) tracked++;
    }
    return { conns: this.conns.size - this.hidden, members, tracked, hidden: this.hidden };
  }

  /** 기록용 요약. 비밀번호 방의 비밀 값은 지운다 */
  summary() {
    return { hub: maskHub(this.name), kind: this.kind, ...this.counts(), upSec: Math.round((this.now() - this.since) / 1000), ...this.stats };
  }

  /**
   * 운영자 방 목록에 올릴 정보. 로비이거나 보이는 참가자가 없으면 null.
   * { hub(비밀 값 포함 전체 이름), players(presence를 올린 사람), members, locked, since(가장 먼저 붙은 보이는 연결 시각), meta }
   */
  roomInfo() {
    if (this.kind !== 'room') return null;
    let members = 0, tracked = 0, since = Infinity;
    for (const rt of this.conns.values()) {
      if (rt.st.h || !rt.st.m) continue;
      members++;
      if (rt.st.m.meta) tracked++;
      if (rt.st.at < since) since = rt.st.at;
    }
    if (!members) return null;
    return { hub: this.name, players: tracked, members, locked: /:[0-9a-f]{24}$/.test(this.name), since, meta: this.roomMeta ? { ...this.roomMeta } : null };
  }

  /* ---------------- 처리 ---------------- */

  _join(conn, rt, msg) {
    const cfg = joinConfig(msg.payload);
    if (cfg.error) { this._reply(conn, msg, 'error', { reason: cfg.error }); return; }
    // 같은 채널에 다시 참가하면 앞의 참가를 먼저 정리한다(Phoenix와 같다)
    if (rt.st.m) this._removeMember(conn, rt);
    if (!rt.st.h && this.isClosed()) { this._reply(conn, msg, 'error', { reason: 'room_closed' }); return; }
    if (!rt.st.h && this.counts().members >= this.cap.maxMembers) { this._reply(conn, msg, 'error', { reason: 'hub_full' }); return; }
    rt.st.m = { jr: msg.joinRef || msg.ref || '', key: cfg.key, pres: cfg.presence, self: cfg.self, meta: null, ref: null };
    if (!rt.st.h && this.muted.has(cfg.key)) rt.st.mu = 1; else delete rt.st.mu;
    this.rev++;
    rt.pres = [];
    this._save(conn, rt.st);
    this._reply(conn, msg, 'ok', {});
    if (cfg.presence) this._send(conn, presenceStateText(this.topic, this._presenceState()));
    // 채팅이 막힌 키로 다시 들어오면 다시 알린다(게임이 보낸 채팅이 조용히 사라지지 않게)
    if (rt.st.mu) this._send(conn, this._opText('_opmute', { on: true }));
  }

  _leave(conn, rt, msg) {
    const m = rt.st.m;
    // 다시 참가한 뒤에 늦게 온 이전 참가의 퇴장은 지금 참가를 지우지 않는다
    if (m && (msg.joinRef == null || msg.joinRef === m.jr)) {
      this._removeMember(conn, rt);
      this._save(conn, rt.st);
    }
    this._reply(conn, msg, 'ok', {});
  }

  _removeMember(conn, rt) {
    const m = rt.st.m;
    this.rev++;
    rt.st.m = null;
    rt.pres = [];
    if (m && m.meta) this._diff({}, { [m.key]: { metas: [metaOut(m)] } });
  }

  _broadcast(conn, rt, msg, t) {
    const m = rt.st.m;
    if (!m) { this._abuse(conn, rt, t, 'not_joined'); return; }
    if (msg.joinRef != null && msg.joinRef !== m.jr) return;   // 지난 참가에서 보낸 것
    if (this.kind !== 'room') { this._abuse(conn, rt, t, 'broadcast_not_allowed'); return; }
    const p = msg.payload;
    if (p.type !== 'broadcast' || p.event !== 'f') { this._abuse(conn, rt, t, 'bad_event'); return; }
    const chk = checkFrame(p.payload, m.key, this.limits);
    if (chk.error) { this._abuse(conn, rt, t, chk.error); return; }
    this._peekMeta(chk.frame.m);
    let frame = chk.frame;
    if (this.muted.size && this.muted.has(m.key)) {
      // 채팅 금지: 채팅 메시지만 지우고 나머지(움직임·사격 등)는 그대로 보낸다. 다 지워져도 빈 m으로 보낸다(frameFor 설명)
      const kept = frame.m.filter((x) => !isChatEvent(x[0]));
      if (kept.length !== frame.m.length) {
        this.stats.mutedChat = (this.stats.mutedChat || 0) + (frame.m.length - kept.length);
        frame = { f: frame.f, t: frame.t, m: kept };
      }
    }
    const common = broadcastText(this.topic, 'f', frameFor(frame, chk.targets, null));
    const own = new Map();
    for (const [c, r] of this.conns) {
      const mm = r.st.m;
      if (!mm || (c === conn && !mm.self)) continue;
      let text = common;
      // 숨은 관전자는 대상 없는 메시지만 받는다(키가 누군가와 같아도 그 사람 몫은 받지 않는다)
      if (chk.targets && !r.st.h && chk.targets.has(mm.key)) {
        text = own.get(mm.key);
        if (!text) { text = broadcastText(this.topic, 'f', frameFor(frame, chk.targets, mm.key)); own.set(mm.key, text); }
      }
      this._send(c, text);
    }
  }

  /* ---------------- 운영자 명령 ---------------- */

  /** 운영자 프레임 글자: { f:'_op', t, m:[[event, payload]] } */
  _opText(event, payload) {
    return broadcastText(this.topic, 'f', { f: OP.FROM, t: this.now(), m: [[event, payload]] });
  }

  /** 운영자 연결(st.o)이 보낸 명령. 위 머리말 표. 답은 ok { n } 또는 error { reason } */
  _op(conn, rt, msg) {
    const fail = (reason) => this._reply(conn, msg, 'error', { reason });
    if (!rt.st.m) { fail('not_joined'); return; }
    if (msg.joinRef != null && msg.joinRef !== rt.st.m.jr) { fail('stale_join'); return; }
    // 표는 붙을 때만 확인한다. 열어 둔 운영자 탭이 끝없이 힘을 갖지 않게 연결한 때부터 SESSION_MS까지만 받는다
    if (this.now() - rt.st.at > OP.SESSION_MS) { fail('op_expired'); return; }
    const p = msg.payload;
    const cmd = typeof p.cmd === 'string' ? p.cmd : '';
    if (!OP.CMDS.includes(cmd)) { fail('bad_op'); return; }
    const reason = cleanOpText(p.reason, OP.REASON_CHARS);
    let n = 0;
    if (cmd === 'kick' || cmd === 'mute' || cmd === 'unmute') {
      const key = p.key;
      if (!isKey(key)) { fail('bad_key'); return; }
      const targets = [];
      for (const [c, r] of this.conns) if (!r.st.h && r.st.m && r.st.m.key === key) targets.push([c, r]);
      if (cmd === 'kick') {
        if (!targets.length) { fail('no_target'); return; }
        const text = this._opText('_opkick', { reason });
        for (const [c] of targets) {
          this._send(c, text);   // 끊기 직전에 그 연결에만 이유를 알린다
          this.kill(c, OP.CODE_KICK, 'op_kick');
          n++;
        }
      } else {
        const on = cmd === 'mute';
        // 금지는 지금 방에 있는 키에만. 풀기는 그 키가 나갔어도 목록에 있으면 된다
        if (!targets.length && (on || !this.muted.has(key))) { fail('no_target'); return; }
        if (on) this.muted.add(key); else this.muted.delete(key);
        const text = this._opText('_opmute', { on });
        for (const [c, r] of targets) {
          if (on) r.st.mu = 1; else delete r.st.mu;
          this._save(c, r.st);
          this._send(c, text);
          n++;
        }
      }
    } else if (cmd === 'say') {
      const text = cleanOpText(p.text, OP.SAY_CHARS);
      if (!text) { fail('bad_text'); return; }
      const out = this._opText('_opsay', { text });
      for (const [c, r] of this.conns) if (r.st.m) { this._send(c, out); n++; }
    } else {
      // close: 보이는 연결을 모두 내보내고 한동안 새로 받지 않는다. 숨은 연결(운영자·관전자)은 남는다
      this.closedUntil = this.now() + OP.CLOSE_MS;
      const text = this._opText('_opclose', { reason });
      for (const [c, r] of [...this.conns]) {
        if (r.st.h) continue;
        this._send(c, text);
        this.kill(c, OP.CODE_CLOSE, 'op_close');
        n++;
      }
    }
    this.stats.op++;
    this.log({ t: 'op', hub: maskHub(this.name), conn: rt.st.id, cmd, n });
    this._reply(conn, msg, 'ok', { n });
  }

  /** 방장 공지(_meta)에서 방 이름·모드·맵을 본다(운영자 방 목록용). 누가 보냈든 마지막 값 */
  _peekMeta(m) {
    for (const x of m) {
      if (x[0] !== '_meta' || x.length !== 2 || !x[1] || typeof x[1] !== 'object') continue;
      const meta = cleanRoomMeta(x[1].meta);
      if (meta && JSON.stringify(meta) !== JSON.stringify(this.roomMeta)) { this.roomMeta = meta; this.rev++; }
    }
  }

  _presence(conn, rt, msg, t) {
    const m = rt.st.m;
    if (!m) { this._reply(conn, msg, 'error', { reason: 'not_joined' }); return; }
    if (msg.joinRef != null && msg.joinRef !== m.jr) { this._reply(conn, msg, 'error', { reason: 'stale_join' }); return; }
    if (!m.pres) { this._reply(conn, msg, 'error', { reason: 'presence_disabled' }); return; }
    const p = msg.payload;
    if (p.type !== 'presence' || (p.event !== 'track' && p.event !== 'untrack')) { this._reply(conn, msg, 'error', { reason: 'bad_presence' }); return; }
    rt.pres = rt.pres.filter((x) => t - x < this.limits.presenceWindowMs);
    if (rt.pres.length >= this.limits.presencePerWindow) { this._reply(conn, msg, 'error', { reason: 'rate_limited' }); return; }
    rt.pres.push(t);
    this.rev++;
    if (p.event === 'track') {
      const c = cleanMeta(p.payload, { key: m.key, kind: this.kind }, this.limits);
      if (c.error) { this._reply(conn, msg, 'error', { reason: c.error }); return; }
      const leaves = m.meta ? { [m.key]: { metas: [metaOut(m)] } } : {};
      m.meta = c.meta;
      m.ref = this.refPrefix + (++this.refSeq).toString(36);
      this._save(conn, rt.st);
      this._reply(conn, msg, 'ok', {});
      this._diff({ [m.key]: { metas: [metaOut(m)] } }, leaves);
      return;
    }
    const had = m.meta ? metaOut(m) : null;
    m.meta = null;
    m.ref = null;
    this._save(conn, rt.st);
    this._reply(conn, msg, 'ok', {});
    if (had) this._diff({}, { [m.key]: { metas: [had] } });
  }

  _presenceState() {
    const state = Object.create(null);
    for (const rt of this.conns.values()) {
      const m = rt.st.m;
      if (!m || !m.meta) continue;
      (state[m.key] || (state[m.key] = { metas: [] })).metas.push(metaOut(m));
    }
    return state;
  }

  /** presence 변화를 presence를 쓰는 모든 참가자에게(자기 자신 포함, Supabase와 같다) */
  _diff(joins, leaves) {
    const text = presenceDiffText(this.topic, joins, leaves);
    for (const [c, r] of this.conns) if (r.st.m && r.st.m.pres) this._send(c, text);
  }

  /** 버리거나 거절한 메시지. 너무 많으면 연결을 끊는다. 경고는 연결마다 warnGapMs에 한 번 */
  _abuse(conn, rt, t, reason, dropped = false) {
    if (dropped) this.stats.dropped++; else this.stats.rejected++;
    if (t - rt.dropAt > this.limits.dropWindowMs) { rt.dropAt = t; rt.drops = 0; }
    if (++rt.drops >= this.limits.dropLimit) {
      this.stats.closedAbuse++;
      this.log({ t: 'abuse', hub: maskHub(this.name), conn: rt.st.id, reason });
      this.kill(conn, 4008, 'policy: ' + reason);
      return;
    }
    if (t - rt.warnAt >= this.limits.warnGapMs) {
      rt.warnAt = t;
      this._send(conn, systemText(this.topic, reason));
    }
  }

  _reply(conn, msg, status, response) {
    if (msg.ref == null) return;
    this._send(conn, replyText(msg.topic, msg.ref, status, response));
  }

  _send(conn, text) {
    try { conn.send(text); } catch (_) { return; }   // 닫히는 중인 연결
    this.stats.msgsOut++;
    this.stats.charsOut += text.length;
  }

  _save(conn, st) {
    try { conn.save(st); } catch (_) { /* 닫힌 소켓 */ }
  }
}

/** presence 한 줄을 보낼 모양으로: 남이 보낸 칸 + 서버가 붙인 phx_ref */
function metaOut(m) {
  return { ...m.meta, phx_ref: m.ref };
}
