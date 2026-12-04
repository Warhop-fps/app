/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 게임 속 운영자 콘솔의 명령(docs/ADMIN_INGAME_PLAN.md 7.3). 한 줄을 나누고, 대상(번호·닉네임·presence 키)을 찾고,
 *          결과를 고정폭 표로 만든다. 화면(js/ui/op-console.js)과 세션(js/game/session.js)을 모르는 순수 함수와 실행기만 둔다.
 *          강퇴·채팅 금지·안내·방 닫기는 콘솔 탭에 기록(audit)을 먼저 부탁하고, 성공해야만 중계 서버에 보낸다.
 */
/**
 *   const run = createOpRunner(env);
 *   const out = await run('kick 2 욕설');   // → { lines: [{ text, tone }], clear?, exit? }
 *
 * env(세션이 채운다)
 *   roomInfo()  → { name, mode, map, status, count, max, host, transport, hub } | null
 *   players()   → [{ key, name, title, team, kills, deaths }]   (방 명단 순서. 번호는 1부터)
 *   opCommand(cmd, args) → Promise<{ ok, n } | { ok:false, reason }>   (room.opCommand)
 *   bridge      { request(cmd, args) → Promise<{ ok, data } | { ok:false, error }> }   (js/game/op-bridge.js)
 *   status()    → { conn, ticketExp(ms) }
 * tone: 'info' | 'ok' | 'err' | 'dim' | 'head'
 */
import { t } from '../core/i18n.js';

/** 명령 목록. audit = 기록할 때 쓰는 action. 순서가 help 순서다 */
export const OP_COMMANDS = Object.freeze([
  { name: 'help', usage: 'help [command]' },
  { name: 'room', usage: 'room' },
  { name: 'players', usage: 'players', alias: ['who', 'ls'] },
  { name: 'kick', usage: 'kick <target> [reason]', audit: 'op.kick' },
  { name: 'mute', usage: 'mute <target>', audit: 'op.mute' },
  { name: 'unmute', usage: 'unmute <target>', audit: 'op.unmute' },
  { name: 'say', usage: 'say <text>', audit: 'op.say' },
  { name: 'closeroom', usage: 'closeroom confirm [reason]', audit: 'op.close' },
  { name: 'lookup', usage: 'lookup <nickname>' },
  { name: 'player', usage: 'player <id>' },
  { name: 'honor', usage: 'honor <nickname> <medal id> [off]' },
  { name: 'rooms', usage: 'rooms' },
  { name: 'overview', usage: 'overview' },
  { name: 'inbox', usage: 'inbox [n]' },
  { name: 'audit', usage: 'audit [n]' },
  { name: 'status', usage: 'status' },
  { name: 'clear', usage: 'clear' },
  { name: 'exit', usage: 'exit' }
].map((c) => Object.freeze({ alias: [], ...c })));

/** Tab 채우기에 쓰는 모든 이름(별칭 포함) */
export const OP_NAMES = Object.freeze(OP_COMMANDS.flatMap((c) => [c.name, ...c.alias]));

/** 이름·별칭 → 명령. 모르면 null */
export function findCommand(name) {
  const n = String(name || '').toLowerCase();
  return OP_COMMANDS.find((c) => c.name === n || c.alias.includes(n)) || null;
}

/** 운영자가 적는 글(사유·안내): 제어 문자를 지우고 max자까지 */
export function cleanArg(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * 한 줄 → { cmd, args, rest }. cmd는 소문자, args는 공백으로 나눈 말(큰따옴표로 묶으면 한 말), rest = 명령 뒤 원문.
 * 빈 줄이면 cmd ''.
 */
export function parseLine(line) {
  const src = String(line == null ? '' : line).trim();
  const m = /^(\S+)\s*([\s\S]*)$/.exec(src);
  if (!m) return { cmd: '', args: [], rest: '' };
  const rest = m[2].trim();
  const args = [];
  const re = /"([^"]*)"|(\S+)/g;
  let x;
  while ((x = re.exec(rest))) args.push(x[1] !== undefined ? x[1] : x[2]);
  return { cmd: m[1].toLowerCase(), args, rest };
}

/** 말 목록에서 i번째부터 끝까지를 한 글로(사유) */
const tail = (args, i) => args.slice(i).join(' ');

/**
 * 대상 찾기. list = players()의 목록, q = 번호(1부터) | presence 키 | 닉네임(대소문자 무시, 앞부분이 하나만 맞으면 됨).
 * → { ok:true, row, n } | { ok:false, reason:'empty'|'none'|'many', matches? }
 */
export function resolveTarget(list, q) {
  const rows = Array.isArray(list) ? list : [];
  const s = String(q == null ? '' : q).trim();
  if (!s) return { ok: false, reason: 'empty' };
  if (/^\d{1,3}$/.test(s)) {
    const i = parseInt(s, 10) - 1;
    if (i >= 0 && i < rows.length) return { ok: true, row: rows[i], n: i + 1 };
  }
  const byKey = rows.findIndex((r) => String(r.key) === s);
  if (byKey >= 0) return { ok: true, row: rows[byKey], n: byKey + 1 };
  const low = s.toLowerCase();
  const exact = [];
  const pre = [];
  rows.forEach((r, i) => {
    const nm = String(r.name || '').toLowerCase();
    if (nm === low) exact.push(i);
    else if (nm.startsWith(low)) pre.push(i);
  });
  const pick = exact.length ? exact : pre;
  if (pick.length === 1) return { ok: true, row: rows[pick[0]], n: pick[0] + 1 };
  if (pick.length > 1) return { ok: false, reason: 'many', matches: pick.map((i) => rows[i]) };
  return { ok: false, reason: 'none' };
}

/** Tab 채우기: 앞부분 → { done, matches }. 하나면 done = 이름 + ' ', 여럿이면 공통 앞부분 */
export function completeCommand(prefix, names = OP_NAMES) {
  const p = String(prefix || '').toLowerCase();
  const matches = names.filter((n) => n.startsWith(p));
  if (!matches.length) return { done: String(prefix || ''), matches };
  if (matches.length === 1) return { done: matches[0] + ' ', matches };
  let common = matches[0];
  for (const m of matches) { let i = 0; while (i < common.length && common[i] === m[i]) i++; common = common.slice(0, i); }
  return { done: common.length >= p.length ? common : String(prefix || ''), matches };
}

/** 고정폭 글꼴에서 한 글자가 차지하는 칸(한글·한자·전각 = 2) */
export function charWidth(ch) {
  const c = ch.codePointAt(0);
  if (c < 0x1100) return 1;
  if ((c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1faff)) return 2;
  return 1;
}
export function textWidth(s) { let w = 0; for (const ch of String(s)) w += charWidth(ch); return w; }

/** 칸 너비 max를 넘으면 자르고 '~'를 붙인다 */
export function clip(s, max) {
  const str = String(s == null ? '' : s);
  if (textWidth(str) <= max) return str;
  let out = '', w = 0;
  for (const ch of str) { const cw = charWidth(ch); if (w + cw > max - 1) break; out += ch; w += cw; }
  return out + '~';
}

export function padEnd(s, width) { const str = String(s); return str + ' '.repeat(Math.max(0, width - textWidth(str))); }
export function padStart(s, width) { const str = String(s); return ' '.repeat(Math.max(0, width - textWidth(str))) + str; }

/**
 * 표 → 글 줄 목록. headers = ['번호', ...], rows = [[...], ...], o.align = ['r', 'l', ...], o.max = 칸 최대 너비(기본 24).
 * 첫 줄 머리, 둘째 줄 '-' 선, 그 뒤 행. 칸 사이는 공백 두 칸
 */
export function formatTable(headers, rows, o = {}) {
  const max = o.max > 0 ? o.max : 24;
  const align = o.align || [];
  const body = (rows || []).map((r) => r.map((v) => clip(v == null || v === '' ? '-' : v, max)));
  const head = headers.map((h) => clip(h, max));
  const widths = head.map((h, i) => Math.max(textWidth(h), ...body.map((r) => textWidth(r[i] == null ? '' : r[i]))));
  const line = (cells) => cells.map((c, i) => {
    const last = i === cells.length - 1;
    if (align[i] === 'r') return padStart(c, widths[i]);
    return last ? String(c) : padEnd(c, widths[i]);
  }).join('  ').replace(/\s+$/, '');
  return [line(head), widths.map((w) => '-'.repeat(w)).join('  '), ...body.map(line)];
}

/** 이름: 값 목록 → 줄. 이름 칸을 맞춘다 */
export function formatPairs(pairs) {
  const list = pairs.filter((p) => p && p[1] !== undefined);
  const w = Math.max(0, ...list.map((p) => textWidth(p[0])));
  return list.map(([k, v]) => padEnd(k, w) + '  ' + (v == null || v === '' ? '-' : String(v)));
}

/** ISO 시각 같은 글이면 'YYYY-MM-DD HH:MM'(내 시간대)로 줄인다 */
export function shortTime(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return v;
  const d = new Date(v);
  if (!Number.isFinite(d.getTime())) return v;
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 시각 칸 이름(콘솔 탭은 시각을 ms 숫자로 준다) */
const TIME_KEY = /^(at|since|now|createdAt|updatedAt|.*At)$/;

/** 값 하나를 칸 글로: 시각 칸의 ms 숫자·ISO 글은 'YYYY-MM-DD HH:MM', 글자 배열은 쉼표로, 객체는 짧은 JSON */
export function cellText(v, key) {
  if (v == null) return '';
  if (typeof v === 'number' && key && TIME_KEY.test(key) && v > 1e12) return shortTime(new Date(v).toISOString());
  if (Array.isArray(v) && v.every((x) => x == null || typeof x !== 'object')) return v.join(',');
  if (typeof v === 'boolean') return v ? 'Y' : 'N';
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch (_) { return String(v); } }
  return String(shortTime(v));
}

/** 중첩 객체 → [['players.total', 3], ...] (깊이 2까지, 배열은 그대로 한 칸) */
export function flatPairs(obj, prefix = '', depth = 0) {
  const out = [];
  if (!obj || typeof obj !== 'object') return out;
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    const name = prefix ? prefix + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && depth < 1) out.push(...flatPairs(v, name, depth + 1));
    else out.push([name, cellText(v, k)]);
  }
  return out;
}

/** 콘솔 탭이 돌려준 목록 데이터에서 행 배열 찾기: 배열 그대로, 또는 { rows | items | list | data } */
export function rowsOf(data) {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') for (const k of ['rows', 'items', 'list', 'rooms', 'data']) if (Array.isArray(data[k])) return data[k];
  return null;
}

/**
 * 어떤 데이터든 줄로. 객체 배열이면 표(prefer에 있는 칸 먼저, 최대 cols칸), 객체면 이름: 값, 그 밖은 짧은 JSON
 */
export function renderData(data, prefer = [], cols = 6) {
  const rows = rowsOf(data);
  if (rows && data && !Array.isArray(data) && typeof data === 'object') {
    // { items:[...], total, counts{...} }: 표 아래에 나머지 숫자를 한 줄로
    const rest = {};
    for (const k of Object.keys(data)) if (data[k] !== rows && k !== 'now') rest[k] = data[k];
    const extra = flatPairs(rest).map(([k, v]) => `${k} ${v}`).join(' | ');
    const out = renderData(rows, prefer, cols);
    if (extra) out.push({ text: extra, tone: 'dim' });
    return out;
  }
  if (rows) {
    if (!rows.length) return [{ text: t('room.op.empty'), tone: 'dim' }];
    const objs = rows.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
    if (objs.length !== rows.length) return rows.map((r) => ({ text: cellText(r) }));
    const keys = [];
    for (const k of prefer) if (objs.some((r) => r[k] !== undefined)) keys.push(k);
    for (const r of objs) for (const k of Object.keys(r)) if (!keys.includes(k) && keys.length < cols) keys.push(k);
    const use = keys.slice(0, Math.max(cols, prefer.length));
    const align = use.map((k) => (!TIME_KEY.test(k) && objs.every((r) => r[k] == null || typeof r[k] === 'number') ? 'r' : 'l'));
    return formatTable(use, objs.map((r) => use.map((k) => cellText(r[k], k))), { align, max: 28 }).map((text, i) => ({ text, tone: i < 2 ? 'head' : undefined }));
  }
  if (data && typeof data === 'object') return formatPairs(flatPairs(data)).map((text) => ({ text }));
  return [{ text: cellText(data) || t('room.op.empty'), tone: data == null ? 'dim' : undefined }];
}

/**
 * player 답 { player:{..., stats{...}}, pointsLog:[...], orders:[...] } → 줄. 모양이 다르면 renderData로
 */
export function renderPlayer(data) {
  if (!data || typeof data !== 'object' || !data.player || typeof data.player !== 'object') return renderData(data);
  const out = [];
  const pl = data.player;
  const base = {};
  for (const k of Object.keys(pl)) if (k !== 'stats') base[k] = pl[k];
  out.push(...formatPairs(flatPairs(base)).map((text) => ({ text })));
  if (pl.stats && typeof pl.stats === 'object') {
    const st = Object.keys(pl.stats).map((k) => `${k} ${cellText(pl.stats[k], k)}`);
    if (st.length) out.push({ text: 'stats', tone: 'head' }, { text: st.join(' | ') });
  }
  if (Array.isArray(data.pointsLog) && data.pointsLog.length) {
    out.push({ text: 'pointsLog', tone: 'head' }, ...renderData(data.pointsLog, ['at', 'type', 'delta', 'before', 'after', 'mode', 'map', 'actor'], 8));
  }
  if (Array.isArray(data.orders) && data.orders.length) {
    out.push({ text: 'orders', tone: 'head' }, ...renderData(data.orders, ['at', 'product', 'amount', 'coins', 'status'], 5));
  }
  return out;
}

/** 관전 표의 내용(서명 확인 없이). 읽지 못하면 null. 화면 안내에만 쓴다(권한은 중계 서버가 서명으로 판단한다) */
function ticketClaims(ticket) {
  const body = String(ticket || '').split('.')[0];
  if (!body) return null;
  try {
    const b64 = body.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((body.length + 3) % 4);
    const bin = typeof atob === 'function' ? atob(b64) : '';
    const claims = JSON.parse(decodeURIComponent(Array.from(bin, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join('')));
    return claims && typeof claims === 'object' ? claims : null;
  } catch (_) { return null; }
}

/** 관전 표에서 끝나는 시각(ms). 읽지 못하면 0 */
export function ticketExpMs(ticket) {
  const c = ticketClaims(ticket);
  return c && Number.isSafeInteger(c.exp) ? c.exp * 1000 : 0;
}

/** 관전 표의 범위('op' | 'watch' | ''). 운영자 단추가 아닌 관전 표로 연 탭이면 'watch' */
export function ticketScope(ticket) {
  const c = ticketClaims(ticket);
  return c && typeof c.s === 'string' ? c.s : '';
}

/** 남은 시간 글: 125000 → '2분 5초' */
export function spanText(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const m = Math.floor(s / 60), r = s % 60;
  return m ? (r ? t('room.spanMinSec', { m, s: r }) : t('room.spanMin', { m })) : t('room.spanSec', { s: r });
}

/** 숫자 인자(n): 1..50, 기본 10 */
export function countArg(v, dflt = 10) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.max(1, Math.min(50, n)) : dflt;
}

/**
 * 실행기. env는 위 머리 주석. 돌려주는 함수 run(line) → Promise<{ lines, clear?, exit? }>. 거절하지 않는다
 */
export function createOpRunner(env = {}) {
  const now = typeof env.now === 'function' ? env.now : () => Date.now();
  const bridge = env.bridge || { request: async () => ({ ok: false, error: 'NO_CONSOLE' }) };

  const L = (text, tone) => ({ text: String(text), tone });
  const usage = (c) => L(t('room.op.usage', { usage: c.usage }), 'err');

  function playersList() {
    try { const p = typeof env.players === 'function' ? env.players() : []; return Array.isArray(p) ? p : []; } catch (_) { return []; }
  }
  function info() {
    try { return typeof env.roomInfo === 'function' ? env.roomInfo() : null; } catch (_) { return null; }
  }

  function targetError(r, q) {
    if (r.reason === 'empty') return L(t('room.op.targetEmpty'), 'err');
    if (r.reason === 'many') return L(t('room.op.targetMany', { list: r.matches.map((x) => x.name).join(', ') }), 'err');
    return L(t('room.op.targetNone', { q }), 'err');
  }

  /** 기록 먼저: 콘솔 탭에 audit를 부탁하고 성공하면 null, 아니면 거절 줄 */
  async function auditFirst(action, target, detail) {
    const r = await bridge.request('audit', { action, target, detail });
    if (r && r.ok) return null;
    const err = String((r && r.error) || 'NO_CONSOLE');
    return L(err === 'NO_CONSOLE' ? t('room.op.noConsole') : t('room.op.auditFailed', { reason: err }), 'err');
  }

  /** 중계 서버에 보내기 */
  async function relay(cmd, args) {
    if (typeof env.opCommand !== 'function') return { ok: false, reason: 'no_room' };
    try { return (await env.opCommand(cmd, args)) || { ok: false, reason: 'error' }; } catch (e) { return { ok: false, reason: (e && e.message) || 'error' }; }
  }
  const relayFail = (r) => L(r.reason === 'op_expired' ? t('room.op.expired') : t('room.op.relayFailed', { reason: r.reason || 'error' }), 'err');

  /** 콘솔 탭 조회 */
  async function ask(cmd, args, prefer, cols, render) {
    const r = await bridge.request(cmd, args);
    if (!r || !r.ok) {
      const err = String((r && r.error) || 'NO_CONSOLE');
      return [L(err === 'NO_CONSOLE' ? t('room.op.noConsoleRead') : t('room.op.bridgeFailed', { reason: err }), 'err')];
    }
    return render ? render(r.data) : renderData(r.data, prefer, cols);
  }

  // 관리 기록의 대상: 방 이름은 겹칠 수 있어 허브 이름(비밀 값은 가린 것)을 앞에 둔다
  const roomTag = () => { const i = info(); return `${(i && i.hub) || '?'} ${(i && i.name) || ''}`.trim(); };
  const auditTarget = (extra) => (extra ? `${roomTag()} ${extra}` : roomTag()).slice(0, 120);

  const handlers = {
    help(p) {
      const c = p.args[0] ? findCommand(p.args[0]) : null;
      if (p.args[0] && !c) return [L(t('room.op.unknown', { cmd: p.args[0] }), 'err')];
      if (c) {
        const out = [L(c.usage, 'head'), L(t('room.op.help.' + c.name))];
        if (c.alias.length) out.push(L(t('room.op.aliases', { list: c.alias.join(', ') }), 'dim'));
        return out;
      }
      const w = Math.max(...OP_COMMANDS.map((x) => x.usage.length));
      return [L(t('room.op.helpHead'), 'head'), ...OP_COMMANDS.map((x) => L(padEnd(x.usage, w) + '  ' + t('room.op.help.' + x.name)))];
    },
    room() {
      const i = info();
      if (!i) return [L(t('room.op.noRoom'), 'err')];
      return formatPairs([
        [t('room.op.rName'), i.name], [t('room.op.rMode'), i.mode], [t('room.op.rMap'), i.map], [t('room.op.rStatus'), i.status],
        [t('room.op.rPlayers'), i.max ? `${i.count}/${i.max}` : i.count], [t('room.op.rHost'), i.host], [t('room.op.rNet'), i.transport], [t('room.op.rHub'), i.hub]
      ]).map((text) => L(text));
    },
    players() {
      const list = playersList();
      if (!list.length) return [L(t('room.op.noPlayers'), 'dim')];
      const rows = list.map((p, i) => [i + 1, p.name, p.title, p.team, p.kills == null && p.deaths == null ? '' : `${p.kills | 0}/${p.deaths | 0}`, p.key]);
      const head = [t('room.op.cNo'), t('room.op.cName'), t('room.op.cTitle'), t('room.op.cTeam'), t('room.op.cKd'), t('room.op.cKey')];
      return formatTable(head, rows, { align: ['r', 'l', 'l', 'l', 'r', 'l'], max: 26 }).map((text, i) => L(text, i < 2 ? 'head' : undefined));
    },
    async kick(p, c) {
      if (!p.args[0]) return [usage(c)];
      const r = resolveTarget(playersList(), p.args[0]);
      if (!r.ok) return [targetError(r, p.args[0])];
      const reason = cleanArg(tail(p.args, 1), 40);
      const { key, name } = r.row;
      const no = await auditFirst(c.audit, auditTarget(name), { reason, key, name });
      if (no) return [no];
      const res = await relay('kick', { key, reason });
      return [res.ok ? L(t('room.op.kicked', { name, n: res.n | 0 }), 'ok') : relayFail(res)];
    },
    async mute(p, c) { return muteCmd(p, c, true); },
    async unmute(p, c) { return muteCmd(p, c, false); },
    async say(p, c) {
      const text = cleanArg(p.rest, 120);
      if (!text) return [L(t('room.op.needText'), 'err'), usage(c)];
      const no = await auditFirst(c.audit, auditTarget(), { text });
      if (no) return [no];
      const res = await relay('say', { text });
      return [res.ok ? L(t('room.op.said', { n: res.n | 0 }), 'ok') : relayFail(res)];
    },
    async closeroom(p, c) {
      if (String(p.args[0] || '').toLowerCase() !== 'confirm') return [L(t('room.op.closeConfirm'), 'err'), usage(c)];
      const reason = cleanArg(tail(p.args, 1), 40);
      const no = await auditFirst(c.audit, auditTarget(), { reason });
      if (no) return [no];
      const res = await relay('close', { reason });
      return [res.ok ? L(t('room.op.closed', { n: res.n | 0 }), 'ok') : relayFail(res)];
    },
    async lookup(p, c) {
      const q = cleanArg(p.rest, 24);
      if (!q) return [usage(c)];
      return ask('lookup', { q }, ['id', 'name', 'points', 'coins', 'createdAt', 'providers'], 6);
    },
    async player(p, c) {
      const raw = cleanArg(p.args[0], 24).replace(/^#/, '');
      if (!raw) return [usage(c)];
      return ask('player', { id: /^\d+$/.test(raw) ? Number(raw) : raw }, null, 0, renderPlayer);
    },
    async honor(p, c) {
      const [name, honor, flag] = p.args;
      if (!name || !honor || (flag && flag.toLowerCase() !== 'off')) return [usage(c)];
      const on = !flag;
      const r = await bridge.request('honor', { name: cleanArg(name, 24), honor: cleanArg(honor, 24), on });
      if (!r || !r.ok) {
        const err = String((r && r.error) || 'NO_CONSOLE');
        return [L(err === 'NO_CONSOLE' ? t('room.op.noConsoleRead') : t('room.op.bridgeFailed', { reason: err }), 'err')];
      }
      const d = r.data && typeof r.data === 'object' ? r.data : {};
      const out = [L(t(on ? 'room.op.honorOn' : 'room.op.honorOff', { name: d.name || name, honor }), d.changed === false ? 'dim' : 'ok')];
      if (Array.isArray(d.honors)) out.push(L('honors ' + (d.honors.join(',') || '-'), 'dim'));
      return out;
    },
    async rooms() { return ask('rooms', {}, ['name', 'mode', 'map', 'players', 'max', 'status', 'locked', 'since'], 8); },
    async overview() { return ask('overview', {}); },
    async inbox(p) { return ask('inbox', { n: Math.min(20, countArg(p.args[0])) }, ['id', 'createdAt', 'name', 'kind', 'status', 'body'], 6); },
    async audit(p) { return ask('audit_list', { n: Math.min(30, countArg(p.args[0])) }, ['at', 'actorEmail', 'action', 'target', 'detail'], 5); },
    async status() {
      let st = {};
      try { st = (typeof env.status === 'function' && env.status()) || {}; } catch (_) { st = {}; }
      const ping = await bridge.request('ping', {});
      const who = ping && ping.ok && ping.data && typeof ping.data === 'object' ? (ping.data.email || '') : '';
      const left = (+st.ticketExp || 0) - now();
      return formatPairs([
        [t('room.op.stConsole'), ping && ping.ok ? t('room.op.stConsoleOk', { who: who || '-' }) : t('room.op.stConsoleNo')],
        [t('room.op.stRelay'), st.conn === 'reconnecting' ? t('room.op.stConnRe') : st.conn === 'closed' ? t('room.op.stConnOff') : t('room.op.stConnOk')],
        [t('room.op.stTicket'), st.ticketExp ? (left > 0 ? spanText(left) : t('room.op.stTicketGone')) : '-']
      ]).map((text) => L(text));
    },
    clear() { return { lines: [], clear: true }; },
    exit() { return { lines: [L(t('room.op.bye'), 'dim')], exit: true }; }
  };

  async function muteCmd(p, c, on) {
    if (!p.args[0]) return [usage(c)];
    let r = resolveTarget(playersList(), p.args[0]);
    // 이미 나간 사람의 채팅 금지도 풀 수 있게, 풀 때는 명단에 없는 키도 받는다(중계 서버가 키 모양을 다시 본다)
    const raw = String(p.args[0]);
    if (!r.ok && !on && r.reason === 'none' && /^[A-Za-z0-9_-]{1,40}$/.test(raw) && !raw.startsWith('_op')) r = { ok: true, row: { key: raw, name: raw } };
    if (!r.ok) return [targetError(r, p.args[0])];
    const { key, name } = r.row;
    const no = await auditFirst(c.audit, auditTarget(name), { key, name });
    if (no) return [no];
    const res = await relay(on ? 'mute' : 'unmute', { key });
    return [res.ok ? L(t(on ? 'room.op.muted' : 'room.op.unmuted', { name }), 'ok') : relayFail(res)];
  }

  return async function run(line) {
    const p = parseLine(line);
    if (!p.cmd) return { lines: [] };
    const c = findCommand(p.cmd);
    if (!c) return { lines: [L(t('room.op.unknown', { cmd: p.cmd }), 'err')] };
    try {
      const out = await handlers[c.name](p, c);
      return Array.isArray(out) ? { lines: out } : out;
    } catch (e) {
      return { lines: [L(t('room.op.failed', { reason: (e && e.message) || 'error' }), 'err')] };
    }
  };
}
