/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔의 순수 함수 모음(DOM에 닿지 않는다). 숫자·시각 표시, 서버 응답 정리, KPI 카드·가입 막대그래프·활동 목록·관리 기록의 보여 줄 모양,
 *          건의 상태·종류 이름, 공지 미리 보기, 자리 비움 자동 로그아웃 판단, 오류 → 화면 문구를 만든다. tests/admin-console.test.mjs가 시험한다.
 *          순위(랭킹, 0010) 줄의 상태 표시와 빠른 킬 글자도 여기 있다(docs/RANKING_PLAN.md).
 */
import { NOTICE, cleanNoticeText } from '../../js/net/notice-sign.js';

export const IDLE = Object.freeze({ TIMEOUT_MS: 30 * 60 * 1000, WARN_MS: 2 * 60 * 1000 });

export const NAV = Object.freeze([
  Object.freeze({ id: 'overview', label: '개요', icon: 'grid' }),
  Object.freeze({ id: 'inbox', label: '건의함', icon: 'inbox' }),
  Object.freeze({ id: 'notices', label: '공지', icon: 'megaphone' }),
  Object.freeze({ id: 'players', label: '회원', icon: 'users' }),
  Object.freeze({ id: 'ranking', label: '순위', icon: 'trophy' }),
  Object.freeze({ id: 'rooms', label: '방', icon: 'eye' }),
  Object.freeze({ id: 'audit', label: '관리 기록', icon: 'shield' })
]);

export const FEEDBACK_STATUSES = Object.freeze(['new', 'read', 'done', 'hold']);
export const FEEDBACK_STATUS_LABEL = Object.freeze({ new: '접수', read: '확인함', done: '반영', hold: '보류' });
export const FEEDBACK_KINDS = Object.freeze(['bug', 'idea', 'balance', 'other']);
export const FEEDBACK_KIND_LABEL = Object.freeze({ bug: '버그', idea: '제안', balance: '밸런스', other: '기타' });
export const REPLY_MAX = 500;
export const FEEDBACK_MAX = 1000;

export const AUDIT_LABEL = Object.freeze({
  'auth.login': '로그인', 'auth.logout': '로그아웃', 'notice.send': '공지 보냄', 'notice.retract': '공지 내림',
  'feedback.reply': '건의 답 저장', 'feedback.status': '건의 상태 바꿈', 'player.view': '회원 정보 봄',
  'spectate.rooms': '방 목록 봄', 'spectate.watch': '방 관전',
  // 게임 속 운영자 모드(docs/ADMIN_INGAME_PLAN.md 7절, 마이그레이션 0012)
  'op.enter': '운영자 입장', 'op.kick': '강퇴', 'op.mute': '채팅 금지', 'op.unmute': '채팅 금지 풂', 'op.say': '운영자 안내', 'op.close': '방 닫기'
});
export const AUDIT_GROUPS = Object.freeze([
  Object.freeze({ id: '', label: '전체' }), Object.freeze({ id: 'auth', label: '로그인' }), Object.freeze({ id: 'notice', label: '공지' }),
  Object.freeze({ id: 'feedback', label: '건의' }), Object.freeze({ id: 'player', label: '회원' }), Object.freeze({ id: 'spectate', label: '관전' }),
  Object.freeze({ id: 'op', label: '운영자' })
]);

export const TTL_OPTIONS = Object.freeze([10, 30, 60, 180, 600, 1800, 3600]);
export const NOTICE_MAX = NOTICE.MAX_TEXT;   // 게임과 같은 한도(js/net/notice-sign.js)

/** 서버·네트워크 실패 이유 → 화면 문구. 로그인 실패는 이유를 나누지 않는다(계정이 있는지 알려 주지 않는다) */
export const MESSAGES = Object.freeze({
  config: '콘솔 설정이 비어 있어요. 배포 담당자에게 알려 주세요.',
  fields: '아이디(또는 이메일)와 비밀번호를 넣어 주세요.',
  credentials: '로그인할 수 없어요. 아이디(또는 이메일)와 비밀번호를 확인해 주세요.',
  rate: '시도가 너무 잦아요. 몇 분 뒤에 다시 해 주세요.',
  mfaFormat: '인증 앱에 보이는 6자리 숫자를 넣어 주세요.',
  mfaCode: '인증 코드가 맞지 않아요. 인증 앱에 지금 보이는 6자리를 넣어 주세요.',
  denied: '이 계정으로는 들어갈 수 없어요.',
  expired: '로그인이 끝났어요. 다시 로그인해 주세요.',
  idle: '30분 동안 쓰지 않아 안전하게 로그아웃했어요.',
  network: '서버에 닿지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.',
  server: '서버에서 문제가 났어요. 잠시 뒤 다시 해 주세요.',
  missing: '서버에 콘솔 기능이 아직 없어요. 마이그레이션 0005를 실행했는지 확인해 주세요.',
  invalid: '입력을 다시 확인해 주세요.',
  notFound: '찾는 항목이 없어요. 목록을 새로 불러와 주세요.',
  replyLong: `답은 ${REPLY_MAX}자까지 쓸 수 있어요.`,
  noticeOff: '공지 서명 서버가 아직 준비되지 않았어요(NOTICE_PRIVATE_KEY).',
  spectateOff: '관전 서버가 아직 준비되지 않았어요(API·중계 서버 배포와 SPECTATE_PUBLIC_KEY를 확인해 주세요).',
  spectateDb: '관리 기록을 남기지 못해 관전 표를 받지 못했어요. 마이그레이션 0007을 실행했는지 확인해 주세요.',
  spectateRelay: '중계 서버가 관전 표를 받지 않았어요. 중계 서버의 SPECTATE_PUBLIC_KEY가 공지 공개 열쇠와 같은지, ALLOWED_ORIGINS에 콘솔 주소가 있는지, 이 컴퓨터 시계가 맞는지 확인해 주세요.',
  opDb: '관리 기록을 남기지 못해 운영자 표를 받지 못했어요. 마이그레이션 0012를 실행했는지 확인해 주세요.',
  popup: '새 탭을 열지 못했어요. 브라우저의 팝업 차단을 풀고 다시 눌러 주세요.',
  unknown: '알 수 없는 문제가 났어요. 다시 해 주세요.'
});

export const messageOf = (reason) => MESSAGES[reason] || MESSAGES.unknown;

/* ───────────── 순위(랭킹, 마이그레이션 0010) ───────────── */
export const RANK_BOARDS = Object.freeze(['ffa', 'team', 'zombie']);
export const RANK_BOARD_LABEL = Object.freeze({ ffa: '개인전 킬', team: '팀전 승리', zombie: '좀비 최고 스테이지' });
export const RANK_UNIT = Object.freeze({ ffa: '킬', team: '승', zombie: '스테이지' });
export const RANK_PERIODS = Object.freeze(['week', 'season']);
export const RANK_PERIOD_LABEL = Object.freeze({ week: '이번 주', season: '이번 시즌' });
export const RANK_MARK_LABEL = Object.freeze({ excluded: '순위에서 뺌', trusted: '확인함' });
export const RANK_REASON_MAX = 200;
export const RANK_MISSING = '서버에 순위 기능이 아직 없어요. 마이그레이션 0010을 실행했는지 확인해 주세요(docs/RANKING_SOP.md).';

/**
 * fps_admin_rank_list의 한 줄 → 상태 표시 [글자, 색] 목록. 보이는 줄은 '순위표에 보임' 하나와 운영자 표시,
 * 안 보이는 줄은 까닭(뺌, 보류, 로그인 안 함, 판 수 부족, 점수 0)을 모두 단다.
 */
export function rankRowTags(row, minMatches = 0) {
  if (!row || typeof row !== 'object') return [];
  const tags = [];
  if (row.mark === 'excluded') tags.push(['순위에서 뺌', 'danger']);
  if (row.held) tags.push(['빠른 킬 보류', 'warn']);
  if (!row.linked) tags.push(['로그인 안 함', 'neutral']);
  if (int(row.matches) < int(minMatches)) tags.push([`판 수 부족 ${int(row.matches)}/${int(minMatches)}`, 'neutral']);
  if (int(row.score) <= 0) tags.push(['점수 0', 'neutral']);
  if (row.shown) tags.unshift(['순위표에 보임', 'ok']);
  if (row.mark === 'trusted') tags.push(['확인함', 'accent']);
  return tags;
}

/** 가장 최근 보류 판 { resultId, kills, seconds, at } → '20킬 / 100초'. 없으면 '' */
export function rankFlagText(flag) {
  if (!flag || typeof flag !== 'object') return '';
  const kills = int(flag.kills);
  const secs = int(flag.seconds);
  return `${formatNumber(kills)}킬 / ${secs >= 60 ? `${Math.floor(secs / 60)}분 ${secs % 60}초` : `${secs}초`}`;
}

/* ------------------------------------------------------------------ 숫자 · 시각 */

const NUM = new Intl.NumberFormat('ko-KR');
export const formatNumber = (n) => (Number.isFinite(Number(n)) ? NUM.format(Math.round(Number(n))) : '–');
export const formatWon = (n) => (Number.isFinite(Number(n)) ? `${NUM.format(Math.round(Number(n)))}원` : '–');
export const formatSigned = (n) => {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return '–';
  return v > 0 ? `+${NUM.format(v)}` : v < 0 ? `−${NUM.format(-v)}` : '0';
};

/** 서버 시각 글자(마이크로초까지 있어도 된다) → ms. 없으면 null */
export function toMs(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v.replace(/(\.\d{3})\d+/, '$1'));
  return Number.isFinite(t) ? t : null;
}

const KST = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

/** 한국 시간. 기본 '2026-12-03 14:05', short면 '12-03 14:05', date면 '2026-12-03'. 값이 없으면 '–' */
export function formatKst(ms, { short = false, date = false } = {}) {
  if (!Number.isFinite(ms)) return '–';
  const p = Object.fromEntries(KST.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  if (date) return `${p.year}-${p.month}-${p.day}`;
  return `${short ? '' : `${p.year}-`}${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** '방금', '5분 전', '3시간 전', '2일 전', 일주일이 넘으면 날짜 */
export function relativeTime(ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return '–';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}일 전`;
  return formatKst(ms, { date: true });
}

/** 남은 시간 '2분 05초', '45초' */
export function leftText(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return sec >= 60 ? `${Math.floor(sec / 60)}분 ${String(sec % 60).padStart(2, '0')}초` : `${sec}초`;
}

/** 공지 시간(초) → '30초', '3분', '1시간' */
export function ttlLabel(sec) {
  const s = Math.round(Number(sec) || 0);
  if (s >= 3600 && s % 3600 === 0) return `${s / 3600}시간`;
  if (s >= 60 && s % 60 === 0) return `${s / 60}분`;
  return `${s}초`;
}

/** 글자 수(이모지도 한 글자) */
export const charLength = (s) => Array.from(String(s ?? '')).length;

/** 목록에 보이는 한 줄: 줄바꿈·연속 공백을 한 칸으로 줄이고 max자에서 자른다 */
export function snippet(body, max = 80) {
  const one = String(body ?? '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(one);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : one;
}

/* ------------------------------------------------------------------ 자리 비움 */

/**
 * 마지막으로 만진 시각에서 지금까지 → 'active' | 'warn'(곧 로그아웃) | 'expired'
 * @returns {{ state:'active'|'warn'|'expired', leftMs:number }}
 */
export function idleState(lastActive, now, { timeoutMs = IDLE.TIMEOUT_MS, warnMs = IDLE.WARN_MS } = {}) {
  if (!Number.isFinite(lastActive)) return { state: 'expired', leftMs: 0 };
  const left = lastActive + timeoutMs - now;
  if (left <= 0) return { state: 'expired', leftMs: 0 };
  return { state: left <= warnMs ? 'warn' : 'active', leftMs: left };
}

/* ------------------------------------------------------------------ 개요 */

const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);

/** fps_admin_overview 결과 → KPI 카드 [{ id, label, value, sub, href, tone }] */
export function kpiCards(o, now = Date.now()) {
  const d = o && typeof o === 'object' ? o : {};
  const p = d.players || {}, f = d.feedback || {}, or = d.orders || {}, c = d.coins || {};
  const last = d.lastNotice && typeof d.lastNotice === 'object' ? d.lastNotice : null;
  const lastAt = last ? toMs(last.at) : null;
  return [
    { id: 'players', label: '전체 회원', value: formatNumber(int(p.total)), sub: `7일 동안 새로 ${formatNumber(int(p.new7d))}명`, href: '#/players', tone: '' },
    { id: 'new24h', label: '새 회원 (24시간)', value: formatNumber(int(p.new24h)), sub: '닉네임을 등록한 기기 기준', href: '#/players', tone: '' },
    { id: 'feedback', label: '답할 건의', value: formatNumber(int(f.open)), sub: `보류 ${formatNumber(int(f.hold))} · 전체 ${formatNumber(int(f.total))}`, href: '#/inbox', tone: int(f.open) > 0 ? 'attention' : '' },
    { id: 'orders', label: '결제 (7일)', value: formatNumber(int(or.done7d)), sub: `${formatWon(int(or.amount7d))} · 처리 중 ${formatNumber(int(or.open))}`, href: '', tone: '' },
    { id: 'coins', label: '코인 (7일)', value: formatNumber(int(c.purchased7d)), sub: `충전 · 사용 ${formatNumber(int(c.spent7d))}`, href: '', tone: '' },
    {
      id: 'notice', label: '마지막 공지', value: lastAt ? relativeTime(lastAt, now) : '없음',
      sub: last && last.text ? snippet(last.text, 28) : '아직 보낸 공지가 없어요', href: '#/notices', tone: ''
    }
  ];
}

/** 막대그래프 눈금: 0부터 max를 넘는 깔끔한 값까지 4칸 */
export function niceTicks(max) {
  const m = Math.max(1, Number(max) || 0);
  const raw = m / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw) || 10 * mag;
  const top = Math.max(step, Math.ceil(m / step) * step);
  const out = [];
  for (let v = 0; v <= top + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

/**
 * 14일 가입 막대그래프의 좌표. SVG viewBox(width × height) 안에서 왼쪽 축 글자 자리(pad.left)와 아래 날짜 자리(pad.bottom)를 뺀다.
 * @returns {{ bars:{ x, y, w, h, n, day, label, tick }[], ticks:{ v, y }[], total, max, plot:{ x, y, w, h } }}
 */
export function signupChart(signups, { width = 640, height = 220, pad = { top: 12, right: 8, bottom: 28, left: 36 } } = {}) {
  const rows = Array.isArray(signups) ? signups.filter((r) => r && /^\d{4}-\d{2}-\d{2}$/.test(r.day)).map((r) => ({ day: r.day, n: Math.max(0, int(r.n)) })) : [];
  const plot = { x: pad.left, y: pad.top, w: width - pad.left - pad.right, h: height - pad.top - pad.bottom };
  const max = rows.reduce((m, r) => Math.max(m, r.n), 0);
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const slot = rows.length ? plot.w / rows.length : plot.w;
  const w = Math.max(2, Math.min(28, slot * 0.62));
  const bars = rows.map((r, i) => {
    const h = top > 0 ? (r.n / top) * plot.h : 0;
    const [, mm, dd] = r.day.split('-');
    return {
      x: Math.round((plot.x + slot * i + (slot - w) / 2) * 10) / 10,
      y: Math.round((plot.y + plot.h - h) * 10) / 10,
      w: Math.round(w * 10) / 10,
      h: Math.round(h * 10) / 10,
      n: r.n,
      day: r.day,
      label: `${Number(mm)}/${Number(dd)}`,
      tick: i % 2 === (rows.length - 1) % 2   // 날짜 글자는 하나 건너 하나(마지막 날은 늘 보인다)
    };
  });
  return {
    bars,
    ticks: ticks.map((v) => ({ v, y: Math.round((plot.y + plot.h - (top > 0 ? (v / top) * plot.h : 0)) * 10) / 10 })),
    total: rows.reduce((s, r) => s + r.n, 0),
    max,
    plot
  };
}

const ORDER_STATUS = Object.freeze({ DONE: '결제 완료', CANCELED: '환불', READY: '결제 대기', CONFIRMING: '승인 중', CANCELING: '환불 중', FAILED: '실패', EXPIRED: '만료' });
export const orderStatusLabel = (s) => ORDER_STATUS[s] || String(s || '–');

/** fps_admin_overview.activity → [{ type, icon, title, meta, at, href }] */
export function activityItems(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const a of list) {
    if (!a || typeof a !== 'object') continue;
    const at = toMs(a.at);
    const when = relativeTime(at, now);
    if (a.type === 'player') out.push({ type: 'player', icon: 'user-plus', title: `새 회원 ${String(a.name || '')}`, meta: when, at, href: `#/players?id=${int(a.id)}` });
    else if (a.type === 'feedback') out.push({ type: 'feedback', icon: 'inbox', title: `건의 #${int(a.id)} · ${FEEDBACK_KIND_LABEL[a.kind] || '기타'}`, meta: `${String(a.name || '')} · ${when}`, at, href: `#/inbox?id=${int(a.id)}` });
    else if (a.type === 'order') out.push({ type: 'order', icon: 'card', title: `${orderStatusLabel(a.status)} ${formatWon(a.amount)}`, meta: `코인 ${formatNumber(a.coins)} · ${when}`, at, href: '' });
    else if (a.type === 'admin') out.push({ type: 'admin', icon: 'shield', title: AUDIT_LABEL[a.action] || String(a.action || ''), meta: `${String(a.by || '관리자')} · ${when}`, at, href: '#/audit' });
  }
  return out;
}

/* ------------------------------------------------------------------ 건의 */

const isId = (n) => Number.isSafeInteger(n) && n > 0;

function cleanInfo(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const k of Object.keys(raw).sort()) {
    if (Object.keys(out).length >= 12) break;
    const v = raw[k];
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
    else if (typeof v === 'string' && v.length <= 200) out[k] = v;
  }
  return out;
}

/** 서버의 건의 한 건 → 화면이 믿고 쓰는 모양. 쓸 수 없으면 null */
export function normalizeFeedback(row) {
  if (!row || typeof row !== 'object' || !isId(Number(row.id)) || typeof row.body !== 'string') return null;
  const reply = typeof row.reply === 'string' && row.reply.trim() ? row.reply : null;
  return {
    id: Number(row.id),
    playerId: isId(Number(row.playerId)) ? Number(row.playerId) : null,
    name: typeof row.name === 'string' ? row.name : '',
    kind: FEEDBACK_KINDS.includes(row.kind) ? row.kind : 'other',
    body: Array.from(row.body).slice(0, FEEDBACK_MAX).join(''),
    info: cleanInfo(row.info),
    status: FEEDBACK_STATUSES.includes(row.status) ? row.status : 'new',
    reply,
    repliedAt: reply ? toMs(row.repliedAt) : null,
    createdAt: toMs(row.createdAt)
  };
}

/** 상태별 개수 → 탭 [{ status, label, count }] ('' = 전체) */
export function statusTabs(counts) {
  const c = counts || {};
  const total = FEEDBACK_STATUSES.reduce((s, k) => s + int(c[k]), 0);
  return [{ status: '', label: '전체', count: total }, ...FEEDBACK_STATUSES.map((s) => ({ status: s, label: FEEDBACK_STATUS_LABEL[s], count: int(c[s]) }))];
}

const INFO_LABELS = Object.freeze({ where: '연 곳', ver: '버전', scr: '화면 크기', touch: '터치 기기', br: '브라우저', mode: '모드', map: '맵' });
const INFO_WHERE = Object.freeze({ menu: '메인 메뉴', pause: '일시정지 메뉴' });
const INFO_ORDER = Object.freeze(['where', 'mode', 'map', 'ver', 'br', 'scr', 'touch']);

/** 진단 정보 → [[이름, 값]]. 아는 칸을 먼저, 모르는 칸은 키 그대로 뒤에 둔다 */
export function infoRows(info) {
  const src = info && typeof info === 'object' ? info : {};
  const known = INFO_ORDER.filter((k) => k in src);
  const rest = Object.keys(src).filter((k) => !INFO_ORDER.includes(k)).sort();
  return [...known, ...rest].map((k) => {
    const v = src[k];
    let text;
    if (typeof v === 'boolean') text = v ? '예' : '아니요';
    else if (k === 'where' && INFO_WHERE[v]) text = INFO_WHERE[v];
    else text = String(v);
    return [INFO_LABELS[k] || k, text];
  });
}

/** 답 칸 → { length, over, empty, changed } */
export function replyState(text, saved) {
  const t = String(text ?? '');
  const length = charLength(t.trim());
  return { length, over: length > REPLY_MAX, empty: length === 0, changed: t.trim() !== String(saved ?? '').trim() };
}

/* ------------------------------------------------------------------ 공지 */

/** 공지 미리 보기: 게임과 같은 정리(한 줄, 공백 줄임) → { text, length, over, empty } */
export function noticePreview(raw) {
  const loose = String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const text = cleanNoticeText(raw);
  return { text: text || '게임 화면 맨 위에 이렇게 보여요', length: loose.length, over: loose.length > NOTICE_MAX, empty: !text };
}

/* ------------------------------------------------------------------ 회원 */

const STAT_LABELS = Object.freeze({ kills: '킬', deaths: '데스', wins: '승리', matches: '경기', headshots: '헤드샷', knifeKills: '칼 킬', seconds: '플레이 시간(초)' });
const STAT_ORDER = Object.freeze(['matches', 'wins', 'kills', 'deaths', 'headshots', 'knifeKills', 'seconds']);

/** stats jsonb → [[이름, 값]] (숫자만, 아는 칸 먼저) */
export function statRows(stats) {
  const s = stats && typeof stats === 'object' && !Array.isArray(stats) ? stats : {};
  const keys = Object.keys(s).filter((k) => typeof s[k] === 'number' && Number.isFinite(s[k]));
  const known = STAT_ORDER.filter((k) => keys.includes(k));
  const rest = keys.filter((k) => !STAT_ORDER.includes(k)).sort();
  return [...known, ...rest].slice(0, 16).map((k) => [STAT_LABELS[k] || k, formatNumber(s[k])]);
}

const PROVIDER_LABEL = Object.freeze({ google: '구글', kakao: '카카오' });
export const providersText = (list) => (Array.isArray(list) && list.length ? list.map((p) => PROVIDER_LABEL[p] || p).join(', ') : '기기 토큰만');

/** 포인트 기록 한 줄 → { at, kind, change, result, note } */
export function pointRow(r) {
  const at = toMs(r && r.at);
  if (!r || typeof r !== 'object') return null;
  const match = r.type === 'match';
  return {
    at,
    kind: match ? '경기 보상' : '운영 조정',
    change: formatSigned(r.delta),
    tone: Number(r.delta) > 0 ? 'up' : Number(r.delta) < 0 ? 'down' : '',
    result: `${formatNumber(r.before)} → ${formatNumber(r.after)}`,
    note: match ? [r.mode, r.map].filter(Boolean).join(' · ') : String(r.actor || '')
  };
}

const COIN_REASON = Object.freeze({ purchase: '충전', refund: '환불', refund_undo: '환불 취소', spend: '사용' });
export const coinReasonLabel = (r) => COIN_REASON[r] || String(r || '–');

/* ------------------------------------------------------------------ 관리 기록 */

/** 관리 기록 한 줄 → { at, actor, action, target, detail } (모두 글자) */
export function auditRow(a) {
  if (!a || typeof a !== 'object') return null;
  const d = a.detail && typeof a.detail === 'object' ? a.detail : {};
  let detail = '';
  if (a.action === 'notice.send') detail = `${snippet(d.text || '', 60)}${d.ttl ? ` (${ttlLabel(d.ttl)})` : ''}`;
  else if (a.action === 'feedback.status') detail = `${FEEDBACK_STATUS_LABEL[d.from] || d.from || '–'} → ${FEEDBACK_STATUS_LABEL[d.to] || d.to || '–'}`;
  else if (a.action === 'feedback.reply') detail = d.cleared ? '답을 지움' : `${formatNumber(d.length)}자`;
  else if (a.action === 'player.view') detail = String(d.name || '');
  else if (a.action === 'spectate.watch' || a.action === 'op.enter') detail = d.locked ? '비밀번호 방' : '';
  else if (/^op\.(kick|mute|unmute|say|close)$/.test(String(a.action))) detail = [d.name, d.text, d.reason].filter((x) => typeof x === 'string' && x).map((x) => snippet(x, 60)).join(' / ');
  const target = typeof a.target === 'string'
    ? a.target.replace(/^feedback:/, '건의 #').replace(/^player:/, '회원 #').replace(/^notice:/, '공지 ').replace(/^skalafps:room:([A-Za-z0-9_-]+)(:\*\*\*)?$/, '방 $1').replace(/^rooms$/, '방 목록')
    : '';
  return { id: int(a.id), at: toMs(a.at), actor: String(a.actorEmail || '–'), action: AUDIT_LABEL[a.action] || String(a.action || ''), target, detail };
}

/* ------------------------------------------------------------------ 방(몰래 관전) */

export const ROOM_MODE_LABEL = Object.freeze({ team: '팀전', ffa: '개인전', bomb: '폭파 미션', zombie: '좀비' });
/** 운영 콘솔이 관전 탭을 여는 게임 주소. js/config.js에 site.url이 있으면 그것을 쓴다 */

/** 중계 서버 방 목록 한 줄 → 화면 한 줄 { hub, id, name, mode, map, players, max, status, locked, since } | null */
export function roomRow(r) {
  if (!r || typeof r !== 'object' || typeof r.hub !== 'string') return null;
  const m = /^skalafps:room:([A-Za-z0-9_-]{1,40})(?::[0-9a-f]{24})?$/.exec(r.hub);
  if (!m) return null;
  const meta = r.meta && typeof r.meta === 'object' ? r.meta : {};
  const players = int(r.players);
  return {
    hub: r.hub,
    id: m[1],
    name: String(meta.name || '').slice(0, 32) || `방 ${m[1]}`,
    mode: ROOM_MODE_LABEL[meta.mode] || '모름',
    map: String(meta.mapId || '') || '–',
    players,
    max: int(meta.max) || null,
    status: meta.status === 'playing' ? '경기 중' : meta.mode ? '대기실' : '–',
    locked: !!r.locked,
    since: Number(r.since) > 0 ? Number(r.since) : null
  };
}

/* ------------------------------------------------------------------ 주소(해시) */

/** '#/inbox?id=12' → { page:'inbox', params:{ id:'12' } }. 모르는 쪽은 overview */
export function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const page = NAV.some((n) => n.id === path) ? path : 'overview';
  const params = {};
  for (const [k, v] of new URLSearchParams(query)) if (/^[a-z]{1,12}$/.test(k)) params[k] = v.slice(0, 64);
  return { page, params };
}
