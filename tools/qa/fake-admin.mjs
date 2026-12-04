/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 시험용 가짜 서버(의존성 없음). Supabase Auth(/auth/v1: 비밀번호 로그인, 새로고침, 로그아웃, TOTP 등록·도전·확인·삭제)와
 *          운영 콘솔 RPC(/rest/v1/rpc/fps_admin_*, supabase/migrations/0005_admin_console.sql과 같은 모양의 JSON)를 흉내 내고,
 *          /admin/notice는 진짜 API Worker 코드(server/api/src/worker.js route)에 넘겨 서명까지 실제로 한다.
 *          규칙: 관리자 표에 있고 토큰이 aal2일 때만 RPC가 열린다(아니면 403 42501). 2단계 인증 스위치(0011, setMfaRequired(false))를 끄면 aal1도 열린다. 관리 기록은 넣기만 한다. 인증 앱 코드는 늘 FAKE_TOTP_CODE다.
 *          실제 Postgres·Supabase와 같다는 보장은 없다. SQL은 tests/admin-sql.test.mjs와 실제 Postgres에서 따로 확인한다.
 */
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { route } from '../../server/api/src/worker.js';
import { resetAdminKeyCache } from '../../server/api/src/admin.js';

export const FAKE_TOTP_CODE = '123456';
export const FAKE_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
// 관전(0007)과 게임 속 운영자 모드(0012) 기록도 받는다: API Worker의 /admin/spectate와 콘솔 탭 다리가 fps_admin_audit_add로 남긴다
const OP_ACTIONS = ['op.enter', 'op.kick', 'op.mute', 'op.unmute', 'op.say', 'op.close'];
const ACTIONS = ['auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'feedback.reply', 'feedback.status', 'player.view', 'spectate.rooms', 'spectate.watch', ...OP_ACTIONS];
const SELF_ACTIONS = ['auth.login', 'auth.logout', 'notice.send', 'notice.retract', 'spectate.rooms', 'spectate.watch', ...OP_ACTIONS];
const DAY = 86_400_000;

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
const kstDay = (ms) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);

/**
 * @param {{ key?:string, now?:()=>number, tokenSeconds?:number }} [opts]
 */
export function createFakeAdmin({ key = 'sb_publishable_test', now = Date.now, tokenSeconds = 3600 } = {}) {
  const users = new Map();
  const sessions = new Map();
  const refreshes = new Map();
  const challenges = new Map();
  const players = [];
  const feedback = [];
  const orders = [];
  const coinLedger = [];
  const pointsLog = [];
  const audit = [];
  const log = [];
  let mfaRequired = true;                // 0011 fps_admin_settings.mfa_required
  const rankMarks = new Map();          // 순위 운영자 표시(0010 fps_rank_marks): 회원 번호 → { state, reason, byEmail, at }
  let lifetime = tokenSeconds;
  let nextFeedback = 1;
  let nextAudit = 1;

  function addUser({ email, password, admin = false, totp = false }) {
    const user = { id: randomUUID(), email: String(email).toLowerCase(), password, admin, factors: [] };
    if (totp) user.factors.push({ id: randomUUID(), factor_type: 'totp', friendly_name: 'phone', status: 'verified' });
    users.set(user.email, user);
    return user;
  }
  function addPlayer(p) {
    const row = { owned: [], loadout: {}, stats: {}, feedbackBlocked: false, providers: [], points: 0, coins: 0, updatedAt: p.createdAt, ...p };
    players.push(row);
    return row;
  }
  function addFeedback({ name = '대원', kind = 'idea', body = '시험 건의 글입니다', info = { where: 'menu', ver: '2.0.0' }, status = 'new', reply = null, createdAt = now(), repliedAt = null, playerId = 7 } = {}) {
    const row = { id: nextFeedback++, playerId, name, kind, body, info, status, reply, repliedAt, createdAt };
    feedback.push(row);
    return row;
  }
  function addAudit({ at = now(), actorEmail = null, action, target = null, detail = {} }) {
    const row = { id: nextAudit++, at, actorEmail, action, target, detail };
    audit.push(row);
    return row;
  }

  function issue(user, aal) {
    const t = now();
    const exp = t + lifetime * 1000;
    const access = `${b64url({ alg: 'ES256', typ: 'JWT' })}.${b64url({ sub: user.id, email: user.email, role: 'authenticated', aal, iat: Math.floor(t / 1000), exp: Math.floor(exp / 1000) })}.${randomUUID().replace(/-/g, '')}`;
    const refresh = randomUUID().replace(/-/g, '').slice(0, 12);
    sessions.set(access, { userId: user.id, aal, exp });
    refreshes.set(refresh, { userId: user.id, aal });
    return {
      access_token: access, token_type: 'bearer', expires_in: lifetime, expires_at: Math.floor(exp / 1000), refresh_token: refresh,
      user: { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, factors: user.factors.map((f) => ({ ...f })) }
    };
  }
  const userById = (id) => [...users.values()].find((u) => u.id === id) || null;
  function who(headers) {
    const m = /^Bearer (.+)$/i.exec(headers.authorization || '');
    if (!m || m[1] === key) return { anon: true };
    const s = sessions.get(m[1]);
    if (!s) return { bad: 'invalid' };
    if (s.exp <= now()) return { bad: 'expired' };
    return { session: s, user: userById(s.userId) };
  }

  const json = (status, body, headers = {}) => ({ status, body, headers });
  const authError = (status, error_code, msg) => json(status, { code: status, error_code, msg });

  function authRoute(method, path, query, headers, body) {
    const w = who(headers);
    if (method === 'POST' && path === '/auth/v1/token') {
      const grant = query.get('grant_type');
      if (grant === 'password') {
        const user = users.get(String(body.email || '').toLowerCase());
        if (!user || user.password !== body.password) return authError(400, 'invalid_credentials', 'Invalid login credentials');
        return json(200, issue(user, 'aal1'));
      }
      if (grant === 'refresh_token') {
        const r = refreshes.get(body.refresh_token);
        if (!r) return authError(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
        refreshes.delete(body.refresh_token);
        return json(200, issue(userById(r.userId), r.aal));
      }
      return authError(400, 'validation_failed', 'unsupported grant_type');
    }
    if (method === 'POST' && path === '/auth/v1/logout') {
      if (!w.session) return authError(401, 'bad_jwt', 'invalid JWT');
      sessions.delete(headers.authorization.slice(7));
      return { status: 204, body: null, headers: {} };
    }
    if (!w.session) return authError(401, 'bad_jwt', 'missing or invalid authorization');
    const user = w.user;
    if (method === 'POST' && path === '/auth/v1/factors') {
      if (body.factor_type !== 'totp') return authError(422, 'validation_failed', 'unsupported factor');
      const f = { id: randomUUID(), factor_type: 'totp', friendly_name: body.friendly_name, status: 'unverified' };
      user.factors.push(f);
      // 진짜 QR 모양은 아니지만(찍어도 열리지 않는다) 크기·자리 확인에는 충분하다
      const cells = [];
      for (let y = 0; y < 29; y++) for (let x = 0; x < 29; x++) if (((x * 7 + y * 13 + x * y) % 5 === 0) || ((x < 7 || x > 21) && y < 7) || (x < 7 && y > 21)) cells.push(`M${x} ${y}h1v1h-1z`);
      return json(200, {
        id: f.id, type: 'totp', friendly_name: f.friendly_name,
        totp: {
          qr_code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" shape-rendering="crispEdges"><rect width="29" height="29" fill="#fff"/><path d="${cells.join('')}" fill="#000"/></svg>`,
          secret: FAKE_TOTP_SECRET,
          uri: `otpauth://totp/${encodeURIComponent(body.issuer || 'x')}:${encodeURIComponent(user.email)}?secret=${FAKE_TOTP_SECRET}`
        }
      });
    }
    const fm = /^\/auth\/v1\/factors\/([0-9a-f-]{36})(\/challenge|\/verify)?$/.exec(path);
    if (fm) {
      const factor = user.factors.find((f) => f.id === fm[1]);
      if (!factor) return authError(404, 'mfa_factor_not_found', 'MFA factor not found');
      if (method === 'POST' && fm[2] === '/challenge') {
        const id = randomUUID();
        challenges.set(id, factor.id);
        return json(200, { id, type: 'totp', expires_at: Math.floor(now() / 1000) + 300 });
      }
      if (method === 'POST' && fm[2] === '/verify') {
        if (challenges.get(body.challenge_id) !== factor.id) return authError(422, 'mfa_challenge_expired', 'MFA challenge has expired');
        challenges.delete(body.challenge_id);
        if (body.code !== FAKE_TOTP_CODE) return authError(400, 'mfa_verification_failed', 'Invalid TOTP code entered');
        factor.status = 'verified';
        return json(200, issue(user, 'aal2'));
      }
      if (method === 'DELETE' && !fm[2]) {
        if (factor.status === 'verified' && w.session.aal !== 'aal2') return authError(401, 'insufficient_aal', 'AAL2 required');
        user.factors = user.factors.filter((f) => f !== factor);
        return json(200, { id: factor.id });
      }
    }
    return authError(404, 'not_found', 'not found');
  }

  /* ---------------- RPC: 0005_admin_console.sql과 같은 모양 ---------------- */
  const like = (q) => (v) => String(v || '').toLowerCase().includes(q.toLowerCase());
  const feedbackJson = (f) => ({ id: f.id, playerId: f.playerId, name: f.name, kind: f.kind, body: f.body, info: f.info, status: f.status, reply: f.reply, repliedAt: iso(f.repliedAt), createdAt: iso(f.createdAt) });
  const byNew = (a, b) => (b.createdAt - a.createdAt) || (b.id - a.id);
  const page = (rows, offset, limit, max) => rows.slice(Math.max(0, offset | 0), Math.max(0, offset | 0) + Math.max(1, Math.min(limit || 50, max)));
  const actorLog = (user, action, target, detail) => addAudit({ actorEmail: user.email, action, target, detail });

  /** 순위 줄(0010 fps_admin_rank_list 모양). 앞 회원 8명: 3번째는 로그인 안 함, 4번째는 빠른 킬 보류, 7, 8번째는 판 수 부족 */
  function rankRows(board, period) {
    const min = period === 'season' ? 10 : 3;
    let pub = 0;
    return players.slice(0, 8).map((p, i) => {
      const kept = rankMarks.get(p.id);
      const m = kept && kept.state !== 'none' ? kept : null;   // 되돌린 표시(none)는 표시 없음과 같다(0010의 보기와 같은 뜻)
      const row = {
        playerId: p.id, name: p.name, score: 40 - i * 4, score2: i % 3, matches: i < 6 ? min + 2 : 1, wins: i % 3, kills: 40 - i * 4, deaths: 5, bestStage: board === 'zombie' ? 9 - i : 0,
        linked: i !== 2, held: i === 3 && !(m && m.state === 'trusted'), mark: m ? m.state : null,
        flag: i === 3 ? { resultId: 'room-A1:7', kills: 22, seconds: 110, at: now() - DAY } : null
      };
      row.shown = row.score > 0 && !row.held && row.matches >= min && row.linked && row.mark !== 'excluded';
      row.rank = row.shown ? ++pub : null;
      return row;
    });
  }

  const RPC = {
    fps_admin_rank_list: (u, a) => {
      if (!['ffa', 'team', 'zombie'].includes(a.p_board) || !['week', 'season'].includes(a.p_period)) return { ok: false, error: 'INVALID' };
      const t = now();
      return {
        ok: true, board: a.p_board, period: a.p_period, key: a.p_period === 'season' ? 'S1' : '2026-W49', starts: t - 3 * DAY, ends: t + 4 * DAY,
        minMatches: a.p_period === 'season' ? 10 : 3, rows: rankRows(a.p_board, a.p_period),
        marks: [...rankMarks.entries()].filter(([, m]) => m.state !== 'none').sort((x, y) => y[1].at - x[1].at).map(([id, m]) => ({
          playerId: id, name: (players.find((p) => p.id === id) || {}).name || '', state: m.state, reason: m.reason, byEmail: m.byEmail, at: iso(m.at)
        }))
      };
    },
    fps_admin_rank_mark: (u, a) => {
      const reason = typeof a.p_reason === 'string' && a.p_reason.trim() ? a.p_reason.trim() : null;
      if (!Number.isSafeInteger(a.p_player_id) || !['excluded', 'trusted', 'none'].includes(a.p_state) || (reason && reason.length > 200)) return { ok: false, error: 'INVALID' };
      if (!players.some((p) => p.id === a.p_player_id)) return { ok: false, error: 'NOT_FOUND' };
      // 0010처럼 되돌리기는 지우지 않고 none으로 남긴다(누가 언제 되돌렸는지). 표시가 없던 회원이면 그대로 둔다
      if (a.p_state === 'none') {
        const kept = rankMarks.get(a.p_player_id);
        if (kept && kept.state !== 'none') rankMarks.set(a.p_player_id, { state: 'none', reason: null, byEmail: u.email, at: now() });
      } else rankMarks.set(a.p_player_id, { state: a.p_state, reason, byEmail: u.email, at: now() });
      return { ok: true, playerId: a.p_player_id, state: a.p_state };
    },
    fps_admin_whoami: (u) => ({ ok: true, userId: u.id, email: u.email, note: '운영자', since: iso(now() - 30 * DAY) }),
    fps_admin_audit_add: (u, a) => {
      if (!SELF_ACTIONS.includes(a.p_action)) return { ok: false, error: 'INVALID' };
      const r = actorLog(u, a.p_action, a.p_target ?? null, a.p_detail || {});
      return { ok: true, id: r.id, at: iso(r.at) };
    },
    fps_admin_overview: () => {
      const t = now();
      const signups = [];
      const today = Date.parse(`${kstDay(t)}T00:00:00+09:00`);
      for (let i = 13; i >= 0; i--) {
        const day = kstDay(today - i * DAY);
        signups.push({ day, n: players.filter((p) => kstDay(p.createdAt) === day).length });
      }
      const week = (ms) => ms >= t - 7 * DAY;
      const done7 = orders.filter((o) => o.status === 'DONE' && week(o.doneAt));
      const notice = audit.filter((x) => x.action === 'notice.send').sort((a, b) => b.at - a.at)[0];
      const activity = [
        ...players.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 6).map((p) => ({ at: p.createdAt, j: { type: 'player', at: iso(p.createdAt), id: p.id, name: p.name } })),
        ...feedback.slice().sort(byNew).slice(0, 6).map((f) => ({ at: f.createdAt, j: { type: 'feedback', at: iso(f.createdAt), id: f.id, name: f.name, kind: f.kind } })),
        ...orders.filter((o) => ['DONE', 'CANCELED'].includes(o.status)).sort((a, b) => b.doneAt - a.doneAt).slice(0, 6).map((o) => ({ at: o.doneAt, j: { type: 'order', at: iso(o.doneAt), status: o.status, amount: o.amount, coins: o.coins } })),
        ...audit.filter((x) => x.action !== 'player.view').sort((a, b) => b.at - a.at).slice(0, 6).map((x) => ({ at: x.at, j: { type: 'admin', at: iso(x.at), action: x.action, by: x.actorEmail, target: x.target } }))
      ].sort((a, b) => b.at - a.at).slice(0, 15).map((x) => x.j);
      return {
        ok: true, now: iso(t),
        players: { total: players.length, new24h: players.filter((p) => p.createdAt >= t - DAY).length, new7d: players.filter((p) => week(p.createdAt)).length },
        feedback: { open: feedback.filter((f) => f.status === 'new').length, hold: feedback.filter((f) => f.status === 'hold').length, total: feedback.length },
        orders: { done7d: done7.length, amount7d: done7.reduce((s, o) => s + o.amount, 0), open: orders.filter((o) => ['READY', 'CONFIRMING', 'CANCELING'].includes(o.status)).length },
        coins: {
          purchased7d: coinLedger.filter((c) => c.reason === 'purchase' && week(c.at)).reduce((s, c) => s + c.delta, 0),
          spent7d: -coinLedger.filter((c) => c.reason === 'spend' && week(c.at)).reduce((s, c) => s + c.delta, 0)
        },
        lastNotice: notice ? { at: iso(notice.at), text: notice.detail.text || null, by: notice.actorEmail } : null,
        signups, activity
      };
    },
    fps_admin_feedback_list: (u, a) => {
      const st = a.p_status || null; const kind = a.p_kind || null; const q = String(a.p_query || '').trim();
      if (st && !['new', 'read', 'done', 'hold'].includes(st)) return { ok: false, error: 'INVALID' };
      if (kind && !['bug', 'idea', 'balance', 'other'].includes(kind)) return { ok: false, error: 'INVALID' };
      if (q.length > 40) return { ok: false, error: 'INVALID' };
      const base = feedback.filter((f) => (!kind || f.kind === kind) && (!q || like(q)(f.body) || like(q)(f.name)));
      const rows = base.filter((f) => !st || f.status === st).sort(byNew);
      const counts = { new: 0, read: 0, done: 0, hold: 0 };
      for (const f of base) counts[f.status]++;
      return { ok: true, items: page(rows, a.p_offset, a.p_limit, 100).map(feedbackJson), total: rows.length, counts };
    },
    fps_admin_feedback_reply: (u, a) => {
      const f = feedback.find((x) => x.id === a.p_id);
      const reply = a.p_reply == null ? null : String(a.p_reply).trim() || null;
      if (reply && Array.from(reply).length > 500) return { ok: false, error: 'REPLY_TOO_LONG' };
      if (!f) return { ok: false, error: 'NOT_FOUND' };
      f.reply = reply; f.repliedAt = reply ? now() : null;
      if (reply && f.status === 'new') f.status = 'read';
      actorLog(u, 'feedback.reply', `feedback:${f.id}`, { length: reply ? Array.from(reply).length : 0, cleared: !reply });
      return { ok: true, item: feedbackJson(f) };
    },
    fps_admin_feedback_status: (u, a) => {
      if (!['read', 'done', 'hold'].includes(a.p_status)) return { ok: false, error: 'INVALID' };
      const f = feedback.find((x) => x.id === a.p_id);
      if (!f) return { ok: false, error: 'NOT_FOUND' };
      const from = f.status; f.status = a.p_status;
      actorLog(u, 'feedback.status', `feedback:${f.id}`, { from, to: a.p_status });
      return { ok: true, item: feedbackJson(f) };
    },
    fps_admin_players_search: (u, a) => {
      const q = String(a.p_query || '').trim().toLowerCase();
      if (q.length > 24) return { ok: false, error: 'INVALID' };
      const id = /^#?\d{1,15}$/.test(q) ? Number(q.replace('#', '')) : null;
      const rank = (p) => (id != null && p.id === id ? 0 : q && p.name.toLowerCase() === q ? 1 : q && p.name.toLowerCase().startsWith(q) ? 2 : 3);
      const rows = players.filter((p) => !q || rank(p) < 3 || p.name.toLowerCase().includes(q))
        .sort((x, y) => (rank(x) - rank(y)) || (y.createdAt - x.createdAt)).slice(0, Math.max(1, Math.min(a.p_limit || 20, 50)));
      return { ok: true, items: rows.map((p) => ({ id: p.id, name: p.name, points: p.points, coins: p.coins, createdAt: iso(p.createdAt), updatedAt: iso(p.updatedAt), providers: p.providers })) };
    },
    fps_admin_player_detail: (u, a) => {
      const p = players.find((x) => x.id === a.p_id);
      if (!p) return { ok: false, error: 'NOT_FOUND' };
      actorLog(u, 'player.view', `player:${p.id}`, { name: p.name });
      return {
        ok: true,
        player: { id: p.id, name: p.name, points: p.points, coins: p.coins, owned: p.owned, loadout: p.loadout, stats: p.stats, feedbackBlocked: p.feedbackBlocked, createdAt: iso(p.createdAt), updatedAt: iso(p.updatedAt), providers: p.providers },
        pointsLog: pointsLog.filter((l) => l.playerId === p.id).sort((x, y) => y.at - x.at).slice(0, 20).map(({ playerId, ...l }) => ({ ...l, at: iso(l.at) })),
        orders: orders.filter((o) => o.playerId === p.id).sort((x, y) => y.at - x.at).slice(0, 20).map((o) => ({ at: iso(o.at), product: o.product, coins: o.coins, amount: o.amount, status: o.status })),
        coinLedger: coinLedger.filter((c) => c.playerId === p.id).sort((x, y) => y.at - x.at).slice(0, 20).map((c) => ({ at: iso(c.at), delta: c.delta, balance: c.balance, reason: c.reason, item: c.item }))
      };
    },
    fps_admin_audit_list: (u, a) => {
      const act = String(a.p_action || '').trim() || null;
      const group = ['auth', 'notice', 'feedback', 'player', 'spectate', 'op'].includes(act);
      if (act && !group && !ACTIONS.includes(act)) return { ok: false, error: 'INVALID' };
      const rows = audit.filter((x) => !act || (group ? x.action.split('.')[0] === act : x.action === act)).sort((x, y) => (y.at - x.at) || (y.id - x.id));
      return { ok: true, items: page(rows, a.p_offset, a.p_limit, 100).map((x) => ({ id: x.id, at: iso(x.at), actorEmail: x.actorEmail, action: x.action, target: x.target, detail: x.detail })), total: rows.length };
    }
  };

  function rest(method, path, headers, body) {
    const w = who(headers);
    if (w.bad) return json(401, { code: 'PGRST301', details: null, hint: null, message: w.bad === 'expired' ? 'JWT expired' : 'JWSError JWSInvalidSignature' });
    const m = /^\/rest\/v1\/rpc\/(fps_admin_[a-z_]+)$/.exec(path);
    if (method !== 'POST' || !m || (!RPC[m[1]] && m[1] !== 'fps_admin_mfa_required')) return json(404, { code: 'PGRST202', details: null, hint: null, message: 'Could not find the function in the schema cache' });
    if (w.anon) return json(401, { code: '42501', details: null, hint: null, message: `permission denied for function ${m[1]}` });
    if (m[1] === 'fps_admin_mfa_required') return json(200, mfaRequired);   // 0011: 로그인한 누구나 참·거짓만 본다
    // fps_admin_guard(): 관리자 표 + aal2(스위치가 꺼져 있으면 aal1도)
    if (!(w.user && w.user.admin && (w.session.aal === 'aal2' || !mfaRequired))) return json(403, { code: '42501', details: null, hint: null, message: 'admin only' });
    return json(200, RPC[m[1]](w.user, body || {}));
  }

  function handle({ method, url, headers = {}, body = null }) {
    const u = new URL(url, 'http://fake.local');
    const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    let parsed = body;
    if (typeof body === 'string') { try { parsed = body ? JSON.parse(body) : null; } catch (_) { parsed = undefined; } }
    log.push({ method, path: u.pathname, hasAuth: !!h.authorization, apikey: h.apikey || '', bodyKeys: parsed && typeof parsed === 'object' ? Object.keys(parsed) : [] });
    if (h.apikey !== key) return json(401, { message: 'No API key found in request' });
    if (parsed === undefined) return json(400, { code: 'PGRST102', message: 'Invalid JSON' });
    if (u.pathname.startsWith('/auth/v1/')) return authRoute(method, u.pathname, u.searchParams, h, parsed || {});
    if (u.pathname.startsWith('/rest/v1/')) return rest(method, u.pathname, h, parsed || {});
    return json(404, { message: 'not found' });
  }

  async function fakeFetch(url, init = {}) {
    const headers = init.headers instanceof Headers ? Object.fromEntries(init.headers) : { ...(init.headers || {}) };
    const r = handle({ method: init.method || 'GET', url: String(url), headers, body: init.body ?? null });
    return new Response(r.body === null ? null : JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', ...r.headers } });
  }

  return {
    key, handle, fetch: fakeFetch, users, players, feedback, orders, coinLedger, pointsLog, audit, log, sessions, rankMarks,
    addUser, addPlayer, addFeedback, addAudit,
    setTokenSeconds(s) { lifetime = s; },
    setMfaRequired(v) { mfaRequired = !!v; },
    expireAll() { for (const s of sessions.values()) s.exp = 0; }
  };
}

/** 그럴듯한 운영 데이터(회원 60명, 건의 48건, 결제·코인·포인트 기록, 관리 기록 몇 줄) */
export function seedAdminData(fake, { now = Date.now() } = {}) {
  const names = ['번개', '쏘는곰', '밤까마귀', '초록매실', '고요한늑대', '탄창장인', '대원A', '스나이퍼K', '레일야드', '헤드샷왕', '모래폭풍', '철갑', '파란불꽃', '조용한발', '야간순찰'];
  const items = ['sk_ak47', 'sk_m4', 'emote_l', 'av_gust', 'sk_awp', 'emote_dance', 'av_vector', 'sk_deagle', 'mg_m249', 'emote_wave'];
  for (let i = 1; i <= 60; i++) {
    const daysAgo = i <= 50 ? (i * 5) % 14 + (i % 3) * 0.2 : 14 + i;
    const createdAt = now - daysAgo * DAY - i * 3_600_000 % DAY;
    fake.addPlayer({
      id: 1000 + i, name: `${names[i % names.length]}${i}`, points: (i * 1373) % 50000, coins: (i * 37) % 900, createdAt, updatedAt: createdAt + ((i * 5) % 3) * DAY,
      owned: items.slice(0, i % items.length), providers: i % 4 === 0 ? ['google'] : i % 7 === 0 ? ['kakao'] : [],
      stats: { kills: i * 31, deaths: i * 19, wins: i * 3, matches: i * 9, headshots: i * 4, seconds: i * 3600 },
      feedbackBlocked: i === 13
    });
  }
  const star = fake.players.find((p) => p.id === 1007);
  Object.assign(star, { name: '골든이글', points: 48210, coins: 1250 });
  for (let k = 0; k < 8; k++) {
    fake.pointsLog.push({ playerId: 1007, at: now - k * 5 * 3_600_000, type: k % 3 === 0 ? 'adjust' : 'match', before: 48210 - (k + 1) * 120, after: 48210 - k * 120, delta: k % 4 === 1 ? -50 : 120, actor: k % 3 === 0 ? 'owner' : undefined, mode: k % 3 ? 'ffa' : undefined, map: k % 3 ? 'railyard' : undefined });
  }
  const kinds = ['bug', 'idea', 'balance', 'other'];
  const bodies = [
    '좀비 모드 3스테이지에서 보스가 벽 안에 끼어 나오지 않아요. 다시 시작해도 같습니다.',
    '팀전에 맵 투표 기능이 있으면 좋겠어요. 같은 맵만 계속 나와요.',
    '샷건이 너무 강한 것 같아요. 중거리에서도 한 방에 죽습니다.',
    '모바일에서 부활 단추가 채팅창에 가려져요.',
    '상점에서 미리 보기 화면을 돌려 볼 수 있으면 좋겠습니다.',
    '저격총 조준경 흔들림이 조금 줄었으면 해요.'
  ];
  for (let i = 1; i <= 48; i++) {
    const status = i % 6 === 0 ? 'done' : i % 9 === 0 ? 'hold' : i % 4 === 0 ? 'read' : 'new';
    fake.addFeedback({
      name: `${names[i % names.length]}${i}`, kind: kinds[i % 4], status, playerId: 1000 + (i % 60) + 1,
      createdAt: now - (48 - i) * 2.7 * 3_600_000 - 600_000,
      body: bodies[i % bodies.length],
      info: { where: i % 2 ? 'menu' : 'pause', ver: '2.4.1', scr: '1920x1080', touch: i % 5 === 0, br: 'Edge 157', mode: i % 3 ? 'ffa' : 'zombie', map: 'railyard' },
      reply: status === 'read' || status === 'done' ? '확인했어요. 다음 패치에서 살펴볼게요.' : null,
      repliedAt: status === 'read' || status === 'done' ? now - (48 - i) * 2 * 3_600_000 : null
    });
  }
  const products = [['coin_100', 1100, 100], ['coin_550', 5500, 550], ['coin_1200', 11000, 1200]];
  for (let i = 0; i < 14; i++) {
    const [product, amount, coins] = products[i % 3];
    const at = now - i * 11 * 3_600_000;
    const status = i === 3 ? 'CANCELED' : i === 9 ? 'READY' : 'DONE';
    fake.orders.push({ playerId: i % 2 ? 1007 : 1000 + i + 1, at, doneAt: at + 60_000, product, amount, coins, status });
    if (status === 'DONE') fake.coinLedger.push({ playerId: i % 2 ? 1007 : 1000 + i + 1, at: at + 60_000, delta: coins, balance: 1250 + coins, reason: 'purchase', item: null });
  }
  for (let i = 0; i < 6; i++) fake.coinLedger.push({ playerId: 1007, at: now - i * 7 * 3_600_000, delta: -(i + 1) * 50, balance: 1250 - i * 50, reason: 'spend', item: items[i] });
  fake.addAudit({ at: now - 3 * DAY, actorEmail: 'owner@example.com', action: 'auth.login', target: null, detail: {} });
  fake.addAudit({ at: now - 3 * DAY + 120_000, actorEmail: 'owner@example.com', action: 'notice.send', target: 'notice:k1a2b3c4d5', detail: { text: '오늘 밤 11시에 10분 동안 점검이 있어요.', ttl: 600 } });
  fake.addAudit({ at: now - 3 * DAY + 720_000, actorEmail: 'owner@example.com', action: 'notice.retract', target: 'notice:k1a2b3c4d5', detail: { ttl: 30 } });
  fake.addAudit({ at: now - 2 * DAY, actorEmail: 'owner@example.com', action: 'feedback.status', target: 'feedback:6', detail: { from: 'new', to: 'done' } });
  fake.addAudit({ at: now - 2 * DAY + 60_000, actorEmail: 'owner@example.com', action: 'auth.logout', target: null, detail: {} });
}

/**
 * QA용 HTTP 서버. Supabase(/auth, /rest)와 API Worker(/admin/notice 등, 진짜 route)를 같은 주소에서 받는다.
 * @param {{ key?:string, noticePrivateKey:string, adminOrigin?:string }} options
 * @returns {Promise<{ url, port, fake, setAdminOrigin(origin):void, close() }>}
 */
export async function startFakeAdmin({ noticePrivateKey, adminOrigin = '', ...options } = {}) {
  const fake = createFakeAdmin(options);
  let url = '';
  const env = { ALLOWED_ORIGINS: adminOrigin, ADMIN_ORIGINS: adminOrigin, SUPABASE_PUBLISHABLE_KEY: fake.key, NOTICE_PRIVATE_KEY: noticePrivateKey };
  resetAdminKeyCache();
  const handler = (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const path = (req.url || '/').split('?')[0];
      if (path.startsWith('/auth/') || path.startsWith('/rest/')) {
        const cors = {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || 'apikey, authorization, content-type, prefer, accept',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
        };
        if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
        const r = fake.handle({ method: req.method, url: req.url, headers: req.headers, body: text });
        const head = { ...cors, ...r.headers };
        if (r.body !== null) head['Content-Type'] = 'application/json';
        res.writeHead(r.status, head);
        res.end(r.body === null ? undefined : JSON.stringify(r.body));
        return;
      }
      // API Worker(진짜 코드). Supabase 호출은 같은 가짜로 간다
      const request = new Request(`${url}${req.url}`, { method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string'), body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : text });
      const out = await route(request, { ...env, SUPABASE_URL: url }, { fetch: fake.fetch, now: () => Date.now(), log: () => {} });
      const head = Object.fromEntries(out.headers);
      res.writeHead(out.status, head);
      res.end(Buffer.from(await out.arrayBuffer()));
    });
  };
  let server = null;
  for (let attempt = 1; !server; attempt++) {
    const candidate = createServer(handler);
    try {
      await new Promise((resolve, reject) => { candidate.once('error', reject); candidate.listen(0, '127.0.0.1', resolve); });
      server = candidate;
    } catch (err) {
      candidate.close();
      if (!err || err.code !== 'EFAULT' || attempt >= 10) throw err;
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  }
  const sockets = new Set();
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  const { port } = server.address();
  url = `http://127.0.0.1:${port}`;
  return {
    url, port, fake,
    setAdminOrigin(origin) { env.ALLOWED_ORIGINS = origin; env.ADMIN_ORIGINS = origin; },
    close() { return new Promise((resolve) => { for (const s of sockets) s.destroy(); server.close(() => resolve()); }); }
  };
}
