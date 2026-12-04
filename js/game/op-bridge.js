/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 게임 속 운영자 탭과 그 탭을 연 운영 콘솔 탭(window.opener) 사이의 postMessage 다리(docs/ADMIN_INGAME_PLAN.md 7.4).
 *          관리자 토큰은 콘솔 탭 밖으로 나오지 않는다. 게임은 부탁({ wh:'op', v:1, id, cmd, args })만 보내고 콘솔이 RPC를 부른 결과만 받는다.
 *          보낼 곳은 SKALA_CONFIG.admin.url의 origin 하나이고, 답은 그 origin이면서 event.source가 window.opener일 때만 받는다.
 */
/**
 *   const bridge = createOpBridge();                       // 브라우저: window, SKALA_CONFIG
 *   const r = await bridge.request('audit', { action: 'op.kick', target, detail });
 *   // r = { ok:true, data } | { ok:false, error }   (거절하지 않는다. 콘솔이 없거나 8초 안에 답이 없으면 error 'NO_CONSOLE')
 *   bridge.dispose();
 *
 * 콘솔이 받는 cmd: audit, lookup {q}, player {id}, honor {name, honor, on}, rooms, overview, inbox {n}, audit_list {n}, ping
 */
export const OP_BRIDGE = Object.freeze({
  tag: 'op',          // 메시지 표시 wh
  version: 1,
  timeoutMs: 8000
});

/** SKALA_CONFIG.admin.url → origin. 비었거나 http(s)가 아니면 '' */
export function adminOrigin(config) {
  const url = config && config.admin && typeof config.admin.url === 'string' ? config.admin.url.trim() : '';
  if (!url) return '';
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : '';
  } catch (_) { return ''; }
}

/** 받은 message 이벤트가 이 다리의 답인가(origin과 보낸 창, 모양까지) */
export function isBridgeReply(e, origin, opener) {
  if (!e || !origin || !opener) return false;
  if (e.origin !== origin || e.source !== opener) return false;
  const d = e.data;
  return !!d && typeof d === 'object' && d.wh === OP_BRIDGE.tag && d.v === OP_BRIDGE.version && typeof d.id === 'string';
}

/**
 * createOpBridge({ win?, config?, timeoutMs? })
 * win = 게임 창(기본 globalThis.window). opener는 부탁할 때마다 다시 본다(콘솔 탭이 닫히면 null이 된다)
 */
export function createOpBridge(o = {}) {
  const win = o.win || globalThis.window || null;
  const config = o.config || globalThis.SKALA_CONFIG || {};
  const origin = adminOrigin(config);
  const timeoutMs = o.timeoutMs > 0 ? o.timeoutMs : OP_BRIDGE.timeoutMs;
  const pending = new Map();   // id -> { resolve, timer }
  let seq = 0;
  let disposed = false;

  function onMessage(e) {
    if (disposed || !win || !isBridgeReply(e, origin, win.opener)) return;
    const d = e.data;
    const p = pending.get(d.id);
    if (!p) return;
    pending.delete(d.id);
    clearTimeout(p.timer);
    p.resolve(d.ok === true ? { ok: true, data: d.data === undefined ? null : d.data } : { ok: false, error: String(d.error || 'ERROR') });
  }
  if (win && typeof win.addEventListener === 'function') win.addEventListener('message', onMessage);

  /** 콘솔 탭이 열려 있어 부탁할 수 있는가(답까지 오는지는 request로 안다) */
  function available() {
    const op = win && win.opener;
    return !disposed && !!origin && !!op && !op.closed && typeof op.postMessage === 'function';
  }

  /** 부탁 하나. → Promise<{ ok:true, data } | { ok:false, error }> */
  function request(cmd, args) {
    if (!available()) return Promise.resolve({ ok: false, error: 'NO_CONSOLE' });
    const id = 'op' + (++seq) + '-' + Math.random().toString(36).slice(2, 8);
    const msg = { wh: OP_BRIDGE.tag, v: OP_BRIDGE.version, id, cmd: String(cmd || ''), args: args && typeof args === 'object' ? args : {} };
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pending.delete(id)) resolve({ ok: false, error: 'NO_CONSOLE' });
      }, timeoutMs);
      pending.set(id, { resolve, timer });
      try { win.opener.postMessage(msg, origin); }
      catch (_) { pending.delete(id); clearTimeout(timer); resolve({ ok: false, error: 'NO_CONSOLE' }); }
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (win && typeof win.removeEventListener === 'function') win.removeEventListener('message', onMessage);
    for (const p of pending.values()) { clearTimeout(p.timer); p.resolve({ ok: false, error: 'NO_CONSOLE' }); }
    pending.clear();
  }

  return { request, available, dispose, origin };
}
