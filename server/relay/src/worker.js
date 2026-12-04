/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: Cloudflare Worker 입구와 Durable Object(허브 하나 = 객체 하나). Worker는 주소·Origin을 보고 허브 객체로 WebSocket을 넘기고,
 *          객체는 WebSocket Hibernation API로 연결을 받아 hub.js에 처리를 맡긴다. 하트비트는 객체를 깨우지 않고 런타임이 답한다.
 */
/*
 * 주소
 *   GET /health                         { ok: true }
 *   GET /ws?hub=<허브 이름> (WebSocket)  로비 'skalafps:lobby', 방 'skalafps:room:<id>[:<비밀 값>]'
 *       하위 프로토콜 ['warhop.spectate.v1', <관전 표>]를 주면 숨은 관전자로 붙는다(admin.js가 표를 확인, hub.js 숨은 관전자)
 *       표 범위가 'op'면 운영자로 붙는다(hub.js 운영자 명령)
 *   GET /admin/rooms (Authorization: Bearer <방 목록 표>)  운영자 방 목록 { ok, rooms:[…], now }. 표가 없거나 틀리면 403
 * 허브 이름이 곧 Durable Object 이름이다(idFromName). 비밀번호 방은 비밀 값까지 이름에 들어가므로 비밀번호를 모르면 같은 객체를 찾지 못한다.
 * 방 허브는 자기 정보를 방 목록 객체(RelayRegistry, 이름 'rooms' 하나)에 알린다: 인원·방 메타가 바뀔 때와 알람(1분)마다, 비면 지운다.
 */
import { DurableObject } from 'cloudflare:workers';
import { Hub } from './hub.js';
import { RoomRegistry } from './registry.js';
import { OPERATOR_HEADER, SPECTATE, SPECTATOR_HEADER, adminCors, checkRoomsAuth, checkWatch } from './admin.js';
import { HEARTBEAT_REQUEST, HEARTBEAT_RESPONSE, originAllowed, parseHub } from './rules.js';

const REGISTRY_NAME = 'rooms';

const SWEEP_MS = 60000;   // 죽은 연결 정리와 통계 기록 간격. 연결이 있을 때만 알람을 건다

const json = (body, status = 200, extra = null) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*', ...(extra || {}) }
});

/** GET /admin/rooms: 방 목록 표를 확인한 뒤에만 목록을 준다 */
async function adminRooms(request, env) {
  const origin = request.headers.get('Origin');
  const okOrigin = !origin || originAllowed(origin, env.ALLOWED_ORIGINS);
  const cors = adminCors(origin, okOrigin && !!origin);
  const reply = (body, status) => json(body, status, { ...cors, 'access-control-allow-origin': cors['access-control-allow-origin'] || 'null' });
  if (!okOrigin) return reply({ ok: false, error: 'origin_not_allowed' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'GET') return reply({ ok: false, error: 'method_not_allowed' }, 405);
  const auth = await checkRoomsAuth(request.headers.get('Authorization'), env.SPECTATE_PUBLIC_KEY);
  if (!auth.ok) return reply({ ok: false, error: auth.reason === 'not_configured' ? 'not_configured' : 'forbidden' }, auth.reason === 'not_configured' ? 503 : 403);
  if (!env.REGISTRY) return reply({ ok: false, error: 'not_configured' }, 503);
  const rooms = await env.REGISTRY.get(env.REGISTRY.idFromName(REGISTRY_NAME)).list();
  return reply({ ok: true, rooms, now: Date.now() }, 200);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') return json({ ok: true, service: 'skala-relay' });
    if (url.pathname === '/admin/rooms') return adminRooms(request, env);
    if (url.pathname !== '/ws') return json({ ok: false, error: 'not_found' }, 404);
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return json({ ok: false, error: 'websocket_only' }, 426);
    if (!originAllowed(request.headers.get('Origin'), env.ALLOWED_ORIGINS)) return json({ ok: false, error: 'origin_not_allowed' }, 403);
    const hub = parseHub(url.searchParams.get('hub'));
    if (!hub) return json({ ok: false, error: 'bad_hub' }, 400);
    // 관전 표시가 있으면 표가 맞아야만 받는다. 클라이언트가 보낸 표시 헤더는 늘 지우고, 확인했을 때만 Worker가 붙인다
    const watch = await checkWatch(request.headers.get('Sec-WebSocket-Protocol'), hub.name, env.SPECTATE_PUBLIC_KEY);
    if (watch.asked && !watch.ok) return json({ ok: false, error: 'spectate_denied' }, 403);
    const headers = new Headers(request.headers);
    headers.delete(SPECTATOR_HEADER);
    headers.delete(OPERATOR_HEADER);
    if (watch.asked) headers.set(SPECTATOR_HEADER, '1');
    if (watch.asked && watch.op) headers.set(OPERATOR_HEADER, '1');
    return env.HUB.get(env.HUB.idFromName(hub.name)).fetch(new Request(request, { headers }));
  }
};

export class RelayHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.hub = null;
    this.conns = new WeakMap();   // WebSocket -> hub.js 연결
    this.armed = false;
    this.reported = null;         // 방 목록에 마지막으로 알린 값(글자). 깨어나면 비어 있어 처음 일에서 한 번 다시 알린다
    this.reportedRev = -1;        // 그때의 hub.rev
    // 잠든 동안에도 런타임이 하트비트에 바로 답한다(객체를 깨우지 않고, 실행 시간 요금도 붙지 않는다)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT_REQUEST, HEARTBEAT_RESPONSE));
    // 잠들었다 깨어났다면 연결마다 남긴 상태로 허브를 다시 세운다
    for (const ws of ctx.getWebSockets()) this._conn(ws);
  }

  _ensureHub(name) {
    if (!this.hub) this.hub = new Hub(name, { log: (line) => console.log(JSON.stringify(line)) });
    return this.hub.name === name ? this.hub : null;
  }

  _wrap(ws) {
    const c = {
      ws,
      send: (text) => ws.send(text),
      close: (code, reason) => ws.close(code, reason),
      save: (st) => ws.serializeAttachment(st)
    };
    this.conns.set(ws, c);
    return c;
  }

  /** WebSocket → 연결. 메모리에 없으면(깨어난 직후) 남긴 상태로 다시 붙인다. 붙일 수 없으면 null */
  _conn(ws) {
    const known = this.conns.get(ws);
    if (known) return known;
    let saved = null;
    try { saved = ws.deserializeAttachment(); } catch (_) { saved = null; }
    const hub = saved && typeof saved.hub === 'string' && parseHub(saved.hub) ? this._ensureHub(saved.hub) : null;
    const c = this._wrap(ws);
    if (!hub || !hub.attach(c, saved)) {
      try { ws.close(1011, 'state lost'); } catch (_) { /* 이미 닫힘 */ }
      return null;
    }
    return c;
  }

  async fetch(request) {
    const name = new URL(request.url).searchParams.get('hub');
    const hub = parseHub(name) ? this._ensureHub(name) : null;
    if (!hub) return json({ ok: false, error: 'bad_hub' }, 400);
    // 이 표시는 Worker(위 fetch)만 붙인다: 관전 표를 확인했다
    const hidden = request.headers.get(SPECTATOR_HEADER) === '1';
    const op = hidden && request.headers.get(OPERATOR_HEADER) === '1';   // 운영자 표(범위 'op')
    if (!hub.canAccept({ hidden })) return json({ ok: false, error: hub.isClosed() && !hidden ? 'room_closed' : 'hub_full' }, 503);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    hub.attach(this._wrap(server), null, { hidden, op });
    await this._arm();
    return new Response(null, { status: 101, webSocket: client, headers: hidden ? { 'Sec-WebSocket-Protocol': SPECTATE.PROTOCOL } : {} });
  }

  webSocketMessage(ws, message) {
    const c = this._conn(ws);
    if (c) { this.hub.receive(c, typeof message === 'string' ? message : null); this._report(false); }
  }

  webSocketClose(ws, code, reason) {
    const c = this.conns.get(ws) || this._conn(ws);
    if (c && this.hub) { this.hub.detach(c); this._report(false); }
    try { ws.close(code, reason); } catch (_) { /* 1005·1006 같은 코드는 되돌려 보낼 수 없다 */ }
  }

  webSocketError(ws) {
    const c = this.conns.get(ws) || this._conn(ws);
    if (c && this.hub) { this.hub.detach(c); this._report(false); }
  }

  /**
   * 방 목록에 알린다. 인원·방 메타가 바뀌었을 때만(force면 알람마다 살아 있다고). 보이는 참가자가 없으면 지운다.
   * 목록은 운영자만 보므로 실패해도 게임에는 영향이 없다(오래된 줄은 목록이 스스로 뺀다)
   */
  _report(force) {
    const hub = this.hub;
    if (!hub || hub.kind !== 'room' || !this.env.REGISTRY) return;
    if (!force && hub.rev === this.reportedRev) return;   // 프레임마다 다시 계산하지 않는다
    this.reportedRev = hub.rev;
    const info = hub.roomInfo();
    const sig = info ? JSON.stringify([info.players, info.members, info.meta]) : '';
    if (!force && sig === this.reported) return;
    if (!info && this.reported === '' && force) return;
    this.reported = sig;
    try {
      const stub = this.env.REGISTRY.get(this.env.REGISTRY.idFromName(REGISTRY_NAME));
      const p = info ? stub.report(info) : stub.remove(hub.name);
      this.ctx.waitUntil(Promise.resolve(p).catch(() => {}));
    } catch (_) { /* 목록 객체를 못 부름: 다음 알림에서 다시 */ }
  }

  async alarm() {
    this.armed = false;
    const hub = this.hub;
    if (!hub) return;
    hub.sweep((c) => {
      const at = c.ws ? this.ctx.getWebSocketAutoResponseTimestamp(c.ws) : null;
      return at ? at.getTime() : 0;
    });
    if (hub.stats.msgsIn || hub.size) console.log(JSON.stringify({ t: 'hub', ...hub.summary() }));
    this._report(true);
    if (hub.size) await this._arm();
  }

  /** 정리 알람을 건다. 저장소 쓰기라서 메시지마다 하지 않고 연결을 받을 때와 알람 안에서만 한다 */
  async _arm() {
    if (this.armed) return;
    this.armed = true;
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
  }
}

/**
 * 운영자 방 목록(이름 'rooms' 하나). 방 허브가 RPC(report·remove)로 알리고, Worker의 GET /admin/rooms가 list로 읽는다.
 * 저장소에는 값이 바뀔 때만 쓴다(살아 있다는 알림은 메모리의 seen만 바꾼다). 깨어나면 저장한 줄을 다시 올린다.
 */
export class RelayRegistry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.reg = new RoomRegistry();
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.list({ prefix: 'r:' });
      this.reg.load([...saved.values()]);
    });
  }

  async report(info) {
    const r = this.reg.report(info);
    if (r && r.changed) await this.ctx.storage.put('r:' + r.entry.hub, r.entry);
    return !!r;
  }

  async remove(hub) {
    if (this.reg.remove(hub)) await this.ctx.storage.delete('r:' + String(hub));
    return true;
  }

  async list() {
    const gone = this.reg.prune();
    if (gone.length) await this.ctx.storage.delete(gone.map((h) => 'r:' + h));
    return this.reg.list();
  }
}
