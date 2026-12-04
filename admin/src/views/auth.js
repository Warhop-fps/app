/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔의 로그인 화면들. 이메일·비밀번호 → (인증 앱이 있으면) 6자리 코드 확인, (없으면) 인증 앱 첫 등록(QR·직접 입력 키·코드 확인).
 *          인증 앱 단계를 건너뛸 길은 없다. 실패 문구는 이유를 나누지 않는다. 가입 화면은 없다.
 */
import { clear, h, icon } from '../dom.js';

function brand() {
  return h('div', { class: 'auth-brand' },
    h('img', { class: 'auth-logo', src: 'img/brand-mark.png', alt: '', width: 40, height: 40 }),
    h('div', {}, h('p', { class: 'auth-product', text: 'Warhop' }), h('p', { class: 'auth-sub', text: '운영 콘솔' })));
}

function messageBox(text, tone) {
  const el = h('p', { class: ['form-msg', tone ? `is-${tone}` : ''], attrs: { role: tone === 'error' ? 'alert' : 'status', 'aria-live': 'polite' }, id: 'auth-msg' });
  el.textContent = text || '';
  el.hidden = !text;
  return el;
}

function setMsg(el, text, tone = 'error') {
  el.textContent = text || '';
  el.className = ['form-msg', tone ? `is-${tone}` : ''].join(' ');
  el.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  el.hidden = !text;
}

function field(id, label, input, hint = '') {
  input.id = id;
  if (hint) input.setAttribute('aria-describedby', `${id}-hint`);
  return h('div', { class: 'field' }, h('label', { class: 'field-label', htmlFor: id, text: label }), input, hint ? h('p', { class: 'field-hint', id: `${id}-hint`, text: hint }) : null);
}

function busy(btn, on, label) {
  btn.disabled = on;
  btn.setAttribute('aria-busy', on ? 'true' : 'false');
  if (label) btn.textContent = label;
}

/** 6자리 숫자 칸 */
function codeInput() {
  return h('input', { type: 'text', class: 'input input-code', attrs: { inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]*', maxlength: '6', spellcheck: 'false' } });
}

/**
 * @param {HTMLElement} root
 * @param {{ api, message?:string, tone?:string, onReady:(o:{fresh:boolean})=>void, onSignOut:()=>void }} o
 */
export function renderAuth(root, { api, message = '', tone = '', onReady, onSignOut }) {
  const step = api.state().step;
  if (step === 'verify') return verifyStep(root, { api, onReady, onSignOut });
  if (step === 'enroll') return enrollStep(root, { api, onReady, onSignOut });
  return loginStep(root, { api, message, tone, onReady, onSignOut });
}

function card(root, title, lead, ...body) {
  clear(root);
  const titleEl = h('h1', { class: 'auth-title', text: title, attrs: { tabindex: '-1' } });
  root.append(h('div', { class: 'auth-card' }, brand(), titleEl, lead ? h('p', { class: 'auth-lead', text: lead }) : null, ...body),
    h('p', { class: 'auth-foot' }, icon('lock', { size: 14 }), '운영자 전용 화면입니다. 접속과 작업은 모두 기록됩니다.'));
  titleEl.focus({ preventScroll: true });
}

function loginStep(root, { api, message, tone, onReady, onSignOut }) {
  const email = h('input', { type: 'text', class: 'input', attrs: { autocomplete: 'username', spellcheck: 'false', required: true } });
  const password = h('input', { type: 'password', class: 'input', attrs: { autocomplete: 'current-password', required: true } });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block', text: '로그인' });
  const msg = messageBox(message, tone || 'error');
  // name 속성이 없는 칸이라 스크립트가 멈춰도 비밀번호가 주소에 실리지 않는다
  const form = h('form', { class: 'form', id: 'login-form', attrs: { novalidate: true, autocomplete: 'on' } },
    field('login-email', '아이디 또는 이메일', email), field('login-password', '비밀번호', password), msg, submit);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    setMsg(msg, '');
    busy(submit, true, '확인하는 중…');
    const r = await api.signIn(email.value, password.value);
    password.value = '';
    busy(submit, false, '로그인');
    if (!r.ok) { setMsg(msg, r.message); (r.reason === 'fields' && !email.value ? email : password).focus(); return; }
    if (r.step === 'ready') { onReady({ fresh: true }); return; }   // 서버가 2단계 인증을 껐을 때(0011 스위치)
    renderAuth(root, { api, onReady, onSignOut });
  });
  card(root, '로그인', '관리자 계정과 인증 앱 코드가 필요해요.', form);
  if (message && root.querySelector('#auth-msg')) root.querySelector('#auth-msg').hidden = false;
}

function verifyStep(root, { api, onReady, onSignOut }) {
  const code = codeInput();
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block', text: '확인' });
  const msg = messageBox('', 'error');
  const form = h('form', { class: 'form', id: 'mfa-form', attrs: { novalidate: true } },
    field('mfa-code', '인증 코드 6자리', code, '휴대폰 인증 앱(Google Authenticator 등)의 Warhop 운영 콘솔 항목에 보이는 숫자예요.'), msg, submit,
    h('button', { type: 'button', class: 'btn btn-ghost btn-block', text: '다른 계정으로 로그인', on: { click: onSignOut } }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    busy(submit, true, '확인하는 중…');
    const r = await api.verifyTotp(code.value);
    busy(submit, false, '확인');
    if (!r.ok) { setMsg(msg, r.message); code.select(); code.focus(); if (r.reason === 'expired') onSignOut(); return; }
    onReady({ fresh: true });
  });
  card(root, '2단계 인증', `${api.state().email} 계정으로 로그인하는 중이에요.`, form);
  code.focus();
}

function enrollStep(root, { api, onReady, onSignOut }) {
  const area = h('div', { class: 'enroll' }, h('div', { class: 'skel-wrap' }, h('div', { class: 'skel skel-qr' })));
  card(root, '인증 앱 등록', '처음 한 번만 해요. 등록을 마쳐야 콘솔이 열려요.',
    h('ol', { class: 'steps' },
      h('li', {}, h('strong', { text: '인증 앱 준비' }), h('span', { text: ' 휴대폰에 Google Authenticator나 Microsoft Authenticator를 설치해요.' })),
      h('li', {}, h('strong', { text: 'QR 코드 찍기' }), h('span', { text: ' 앱에서 "QR 코드 스캔"을 눌러 아래 그림을 찍어요. 찍을 수 없으면 아래 키를 직접 넣어요.' })),
      h('li', {}, h('strong', { text: '코드 넣기' }), h('span', { text: ' 앱에 새로 생긴 항목의 6자리 숫자를 넣어요.' }))),
    area,
    h('button', { type: 'button', class: 'btn btn-ghost btn-block', text: '다른 계정으로 로그인', on: { click: onSignOut } }));

  (async () => {
    const r = await api.mfaEnroll();
    clear(area);
    if (!r.ok) {
      const retry = h('button', { type: 'button', class: 'btn btn-secondary', text: '다시 시도', on: { click: () => enrollStep(root, { api, onReady, onSignOut }) } });
      area.append(h('p', { class: 'form-msg is-error', attrs: { role: 'alert' }, text: r.message }), retry);
      if (r.reason === 'expired') onSignOut();
      return;
    }
    const qr = r.qrSvg
      ? h('img', { class: 'qr', alt: '인증 앱으로 찍을 QR 코드', width: 176, height: 176, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.qrSvg)}` })
      : null;
    const secret = h('code', { class: 'secret', id: 'mfa-secret', text: r.secret.replace(/(.{4})/g, '$1 ').trim() });
    const copy = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', on: { click: async () => {
      try { await navigator.clipboard.writeText(r.secret); copy.textContent = '복사했어요'; } catch (_) { copy.textContent = '직접 골라 복사해 주세요'; }
    } } }, icon('copy', { size: 16 }), '키 복사');
    const code = codeInput();
    const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block', text: '등록 마치기' });
    const msg = messageBox('', 'error');
    const form = h('form', { class: 'form', id: 'enroll-form', attrs: { novalidate: true } }, field('enroll-code', '인증 코드 6자리', code), msg, submit);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      busy(submit, true, '확인하는 중…');
      const v = await api.mfaConfirm(r.factorId, code.value);
      busy(submit, false, '등록 마치기');
      if (!v.ok) { setMsg(msg, v.message); code.select(); code.focus(); if (v.reason === 'expired') onSignOut(); return; }
      onReady({ fresh: true });
    });
    area.append(h('div', { class: 'enroll-grid' }, qr ? h('div', { class: 'qr-box' }, qr) : null,
      h('div', { class: 'enroll-key' }, h('p', { class: 'field-label', text: '직접 입력할 키' }), secret, copy)), form);
    code.focus();
  })();
}
