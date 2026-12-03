/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔의 공지 연결 하나. 중계 서버 로비 허브에 붙어 지금 접속한 화면 수를 세고, 공지는 API Worker가 서명한 줄을 받아 올린다
 *          (js/net/notice.js createNoticeSender의 signer). 콘솔 안에서 쪽을 옮겨도 연결은 그대로라 올린 공지가 내려가지 않는다. 로그아웃하면 닫는다.
 */
import { NOTICE, createNoticeSender } from '../../js/net/notice.js';

/**
 * @param {{ api, onChange?:(state)=>void }} o
 * @returns {{ state(), send({text,ttl}), retract(), subscribe(fn), close() }}
 */
export function createNoticeHub({ api, onChange = () => {} }) {
  const cfg = api.config;
  const st = { available: !!(cfg.relayUrl && cfg.apiUrl), reason: '', connected: false, viewers: null, current: null, busy: false };
  if (!cfg.relayUrl) st.reason = '중계 서버 주소가 설정돼 있지 않아요(js/config.js의 transport·relay.url).';
  else if (!cfg.apiUrl) st.reason = '공지 서명 서버 주소가 설정돼 있지 않아요(js/config.js의 api.url).';
  const subs = new Set();
  const emit = () => {
    const snap = { ...st, current: st.current ? { ...st.current } : null };
    onChange(snap);
    for (const fn of subs) { try { fn(snap); } catch (_) { /* 듣는 쪽 오류는 무시 */ } }
  };
  let sender = null;
  let tick = null;

  if (st.available) {
    const signer = async ({ kind, text, ttl, id }) => {
      const r = await api.signNotice({ kind, text, ttl, id });
      if (!r.ok) { const e = new Error(r.message); e.reason = r.reason; throw e; }
      return r.line;
    };
    sender = createNoticeSender({ url: cfg.relayUrl, signer });
    sender.on('state', ({ connected }) => { st.connected = !!connected; if (!connected) st.viewers = null; emit(); });
    sender.on('viewers', (n) => { st.viewers = n; emit(); });
    sender.on('notice', (n) => { st.current = n; emit(); });
    sender.open().catch(() => { emit(); });
    tick = setInterval(() => { if (st.current) emit(); }, 1000);
  }

  async function run(fn) {
    if (!sender) return { ok: false, message: st.reason };
    if (!st.connected) return { ok: false, message: '중계 서버에 연결되지 않았어요. 잠시 뒤 다시 해 주세요.' };
    st.busy = true;
    emit();
    try {
      const res = await fn();
      if (res.ok) return res;
      const text = { error: '중계 서버가 공지를 받지 않았어요.', timeout: '중계 서버가 답하지 않아요.', disconnected: '중계 서버와 연결이 끊겼어요.', none: '내릴 공지가 없어요.' };
      return { ok: false, message: text[res.status] || '보내지 못했어요.' };
    } catch (err) {
      return { ok: false, message: (err && err.message) || '보내지 못했어요.', reason: err && err.reason };
    } finally {
      st.busy = false;
      emit();
    }
  }

  return {
    state: () => ({ ...st, current: st.current ? { ...st.current } : null }),
    subscribe(fn) { subs.add(fn); fn(this.state()); return () => subs.delete(fn); },
    send: ({ text, ttl }) => run(() => sender.send({ text, ttl: Math.min(NOTICE.MAX_TTL, Math.max(NOTICE.MIN_TTL, Number(ttl) || NOTICE.DEFAULT_TTL)) })),
    retract: () => run(() => sender.retract()),
    close() {
      clearInterval(tick);
      subs.clear();
      if (sender) sender.close();
      sender = null;
    }
  };
}
