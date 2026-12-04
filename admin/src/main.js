/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔의 시작점. 로그인 단계(이메일·비밀번호 → 인증 앱 코드 확인 또는 첫 등록 → 관리자 확인)를 거쳐야 화면 틀(왼쪽 메뉴·윗줄)을 열고,
 *          주소(#/overview 등)에 맞는 쪽을 그린다. 30분 동안 아무것도 만지지 않으면 로그아웃한다. 데이터는 aal2 관리자만 불러온다.
 *          로그인 뒤에는 콘솔 탭 다리(op-bridge.js)를 켜서, 방 쪽에서 연 운영자 게임 탭의 부탁(기록, 조회)을 이 탭의 로그인으로 처리한다.
 */
import { createConsoleApi } from './api.js';
import { clear, h, icon, toast } from './dom.js';
import { IDLE, NAV, idleState, leftText, messageOf, parseRoute } from './model.js';
import { renderAuth } from './views/auth.js';
import { createNoticeHub } from './notice-hub.js';
import { createOpBridge } from './op-bridge.js';
import overview from './views/overview.js';
import inbox from './views/inbox.js';
import notices from './views/notices.js';
import players from './views/players.js';
import ranking from './views/ranking.js';
import audit from './views/audit.js';
import rooms from './views/rooms.js';

const PAGES = { overview, inbox, notices, players, ranking, rooms, audit };
const ACTIVE_KEY = 'warhop.admin.active.v1';
const DEBUG = new URLSearchParams(location.search).get('debug') === '1';

const $ = (id) => document.getElementById(id);
const api = createConsoleApi();
const state = { view: 'loading', page: '', email: '', idle: 'active', notice: null };
let pageCleanup = null;
let hub = null;
let idleTimer = null;
let idleWarn = null;
let clockTimer = null;
let opBridge = null;

function setView(view) {
  state.view = view;
  $('root').dataset.view = view;
  $('boot').hidden = view !== 'loading';
  $('auth').hidden = view !== 'auth';
  $('app').hidden = view !== 'app';
}

/* ------------------------------------------------------------------ 자리 비움 */

function markActive() {
  try { sessionStorage.setItem(ACTIVE_KEY, String(Date.now())); } catch (_) { /* 저장소가 막혀 있으면 메모리만 */ }
  lastActive = Date.now();
}
let lastActive = Date.now();
function storedActive() {
  try { const v = Number(sessionStorage.getItem(ACTIVE_KEY)); return Number.isFinite(v) && v > 0 ? v : null; } catch (_) { return null; }
}

let lastMark = 0;
function onActivity() {
  const t = Date.now();
  if (t - lastMark < 5000) return;   // 5초에 한 번만 적는다
  lastMark = t;
  markActive();
  if (idleWarn) { idleWarn(); idleWarn = null; }
}

function startIdleWatch() {
  stopIdleWatch();
  markActive();
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, onActivity, { passive: true });
  idleTimer = setInterval(checkIdle, 15000);
}
function stopIdleWatch() {
  clearInterval(idleTimer);
  idleTimer = null;
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.removeEventListener(ev, onActivity);
  if (idleWarn) { idleWarn(); idleWarn = null; }
}
/** 콘솔 탭 다리: 운영자 게임 탭의 요청도 콘솔을 쓰는 일로 센다(게임 탭에서 일하는 동안 자리 비움으로 로그아웃되지 않게) */
function getOpBridge() {
  if (!opBridge) {
    opBridge = createOpBridge({
      api,
      onActivity,
      onAuthLost: () => { if (state.view === 'app') signOut('expired'); },
      onConnect: () => toast('운영자 탭이 연결됐어요.', 'ok')
    });
  }
  return opBridge;
}

/* ------------------------------------------------------------------ 시계 · 세션 표시 */

const pad2 = (n) => String(n).padStart(2, '0');
/** 윗줄 시계(한국 시간 + UTC)와 왼쪽 아래 세션 표시를 1초마다 고친다. 서버에 묻지 않는다 */
function tickClock() {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const hm = (d) => `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
  const clock = $('clock');
  clock.textContent = `KST ${hm(kst)} `;
  clock.append(Object.assign(document.createElement('span'), { textContent: `/ UTC ${hm(now)}` }));
  const st = idleState(lastActive, now.getTime(), IDLE);
  const sec = Math.max(0, Math.ceil(st.leftMs / 1000));
  $('sys-idle').textContent = `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
  $('sys-session').textContent = st.state === 'warn' ? '곧 끝남' : '정상';
  $('sys').dataset.state = st.state;
}
function startClock() { stopClock(); tickClock(); clockTimer = setInterval(tickClock, 1000); }
function stopClock() { clearInterval(clockTimer); clockTimer = null; }

function checkIdle() {
  const st = idleState(lastActive, Date.now(), IDLE);
  state.idle = st.state;
  if (st.state === 'expired') { signOut('idle'); return; }
  if (st.state === 'warn' && !idleWarn) {
    idleWarn = toast(`${leftText(st.leftMs)} 뒤에 자동으로 로그아웃돼요.`, 'info', { action: { label: '계속 쓰기', run: markActive }, timeoutMs: 0 });
  }
}

/* ------------------------------------------------------------------ 로그인 · 로그아웃 */

async function signOut(reason = '') {
  stopIdleWatch();
  stopClock();
  if (opBridge) opBridge.stop();
  if (pageCleanup) { try { pageCleanup(); } catch (_) { /* 무시 */ } pageCleanup = null; }
  if (hub) { hub.close(); hub = null; }
  if (api.state().step === 'ready' && reason !== 'idle' && reason !== 'expired') await api.rpc('fps_admin_audit_add', { p_action: 'auth.logout' });
  await api.signOut();
  try { sessionStorage.removeItem(ACTIVE_KEY); } catch (_) { /* 무시 */ }
  showAuth(reason ? messageOf(reason) : '', reason === 'idle' || reason === 'expired' ? 'info' : '');
}

function showAuth(message = '', tone = '') {
  setView('auth');
  renderAuth($('auth'), { api, message, tone, onReady: enterApp, onSignOut: () => signOut() });
}

/** aal2가 된 뒤(서버가 2단계 인증을 껐으면 비밀번호 로그인 뒤): 관리자인지 서버에 묻고, 맞으면 화면 틀을 연다 */
async function enterApp({ fresh = false } = {}) {
  setView('loading');
  const who = await api.rpc('fps_admin_whoami');
  if (!who.ok) {
    if (who.reason === 'network' || who.reason === 'server') { showAuth(who.message, 'error'); return; }
    // 관리자가 아니거나 서버에 기능이 없으면 이유를 나누지 않고 로그아웃한다(계정 정보를 알려 주지 않는다)
    await api.signOut();
    showAuth(who.reason === 'missing' ? messageOf('missing') : messageOf('denied'), 'error');
    return;
  }
  state.email = String(who.data.email || api.state().email || '');
  if (fresh) await api.rpc('fps_admin_audit_add', { p_action: 'auth.login' });
  buildShell();
  setView('app');
  startIdleWatch();
  startClock();
  getOpBridge().start();
  route();
}

/* ------------------------------------------------------------------ 화면 틀 */

function buildShell() {
  const nav = $('nav');
  clear(nav);
  for (const item of NAV) {
    nav.append(h('a', { class: 'nav-link', href: `#/${item.id}`, data: { page: item.id } },
      icon(item.icon, { size: 20 }), h('span', { class: 'nav-label', text: item.label })));
  }
  $('who').textContent = state.email;
  $('who').title = state.email;
}

function setActiveNav(page) {
  for (const a of document.querySelectorAll('#nav .nav-link')) {
    if (a.dataset.page === page) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

function getHub() {
  if (!hub) {
    hub = createNoticeHub({ api, onChange: (s) => { state.notice = s.current; renderLivePill(s); } });
  }
  return hub;
}

function renderLivePill(s) {
  const pill = $('live-pill');
  if (!s || !s.current) { pill.hidden = true; return; }
  pill.hidden = false;
  pill.textContent = `공지 게시 중 · ${leftText(s.current.until - Date.now())} 남음`;
}

async function route() {
  if (state.view !== 'app') return;
  const { page, params } = parseRoute(location.hash);
  if (pageCleanup) { try { pageCleanup(); } catch (_) { /* 무시 */ } pageCleanup = null; }
  state.page = page;
  setActiveNav(page);
  const view = PAGES[page];
  const main = $('main');
  clear(main);
  document.title = `${NAV.find((n) => n.id === page).label} · Warhop 운영 콘솔`;
  $('page-title').textContent = NAV.find((n) => n.id === page).label;
  const ctx = {
    api, params, hub: getHub, opBridge: getOpBridge(),
    navigate: (hash) => { if (location.hash === hash) route(); else location.hash = hash; },
    onAuthLost: () => signOut('expired')
  };
  pageCleanup = view.render(main, ctx) || null;
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

/* ------------------------------------------------------------------ 시작 */

async function boot() {
  setView('loading');
  $('logout').addEventListener('click', () => signOut());
  $('live-pill').addEventListener('click', () => { location.hash = '#/notices'; });
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', (e) => {
    if (hub && hub.state().current) { e.preventDefault(); e.returnValue = ''; }
  });
  api.onSignedOut(() => { if (state.view === 'app') signOut('expired'); });
  if (DEBUG) {
    window.__admin = { state: () => ({ ...state, api: api.state(), hub: hub ? hub.state() : null }), setIdle: (ms) => { lastActive = Date.now() - ms; checkIdle(); } };
  }
  if (!api.enabled) { showAuth(messageOf('config'), 'error'); return; }
  const r = await api.restore();
  if (!r.ok) { showAuth(r.message, 'error'); return; }
  if (r.restored) {
    const last = storedActive();
    if (last != null && idleState(last, Date.now(), IDLE).state === 'expired') { await signOut('idle'); return; }
    if (r.step === 'ready') { lastActive = last ?? Date.now(); await enterApp(); return; }
  }
  showAuth();
}

boot().catch((err) => {
  console.error('[admin]', err);
  showAuth(messageOf('unknown'), 'error');
});
