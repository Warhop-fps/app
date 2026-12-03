/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 점프맵 HUD. 화면 위 가운데에 달린 시간(100분의 1초)과 최고 기록, 체크포인트 진행, 떨어진 횟수를 보이고,
 *          완주하면 결과 칸(기록·최고 기록·신기록)을 띄운다. 스타일은 css/jump.css이고 이 모듈이 필요할 때 붙인다.
 */
import { h, setText } from './dom.js';
import { t } from '../core/i18n.js';
import { fmtRunTime } from '../game/jump/course.js';

const STYLE_ATTR = 'data-sk-jump';

/** css/jump.css를 한 번만 붙인다(점프맵을 처음 열 때) */
function ensureJumpStyles() {
  if (typeof document === 'undefined' || document.querySelector(`link[${STYLE_ATTR}]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/jump.css', import.meta.url).href;
  link.setAttribute(STYLE_ATTR, '');
  document.head.append(link);
}

/**
 * @param {{ root: HTMLElement }} o root = UI 뿌리(ui.el). 팀 점수 띠는 root의 is-jump 표시로 감춘다
 * @returns {{ el, set(view), finish(result|null), dispose() }}
 *   view   = { timeMs, running, bestMs, checkpoint(0부터 지난 수), total, falls, title, difficulty }
 *   result = { timeMs, bestMs, prevBestMs, newBest, falls, parMs }
 */
export function createJumpHud({ root }) {
  ensureJumpStyles();
  const time = h('b', { class: 'sk-jump-time', text: fmtRunTime(0) });
  const title = h('span', { class: 'sk-jump-title' });
  const best = h('span', { class: 'sk-jump-best' });
  const cp = h('span', { class: 'sk-jump-cp' });
  const falls = h('span', { class: 'sk-jump-falls' });
  const panel = h('div', { class: 'sk-jump-panel', role: 'group', 'aria-label': t('game.jump.hudAria') },
    title, time, h('div', { class: 'sk-jump-row' }, best, cp, falls));
  const doneTitle = h('b', { class: 'sk-jump-done-title' });
  const doneTime = h('b', { class: 'sk-jump-done-time' });
  const doneSub = h('span', { class: 'sk-jump-done-sub' });
  const doneKeys = h('span', { class: 'sk-jump-done-keys' });
  const done = h('div', { class: 'sk-jump-done', role: 'status', hidden: true }, doneTitle, doneTime, doneSub, doneKeys);
  const el = h('div', { class: 'sk-jump', 'aria-live': 'off' }, panel, done);
  // HUD 바로 위에 끼운다(일시정지·결과 같은 뒤 화면이 이 칸을 덮는다. 화면은 DOM 순서로 쌓인다)
  const hudEl = root.querySelector('.sk-hud');
  if (hudEl) hudEl.after(el); else root.append(el);
  root.classList.add('is-jump');
  let sig = '';

  function set(v) {
    const o = v || {};
    const ms = Math.max(0, Number(o.timeMs) || 0);
    // 100분의 1초까지 보이므로 그 자리가 바뀔 때만 DOM에 쓴다
    const s = [Math.floor(ms / 10), o.running ? 1 : 0, o.bestMs | 0, o.checkpoint | 0, o.total | 0, o.falls | 0, o.title || '', o.difficulty || ''].join('|');
    if (s === sig) return;
    sig = s;
    setText(time, o.running || ms > 0 ? fmtRunTime(Math.max(10, ms)) : '0:00.00');
    panel.classList.toggle('is-running', !!o.running);
    panel.dataset.difficulty = o.difficulty || '';
    setText(title, o.title || '');
    setText(best, t('game.jump.best', { time: o.bestMs > 0 ? fmtRunTime(o.bestMs) : t('game.jump.none') }));
    setText(cp, t('game.jump.cp', { n: Math.max(0, o.checkpoint | 0), total: Math.max(0, o.total | 0) }));
    setText(falls, t('game.jump.falls', { n: Math.max(0, o.falls | 0) }));
  }

  /** 완주 결과 칸. null이면 감춘다 */
  function finish(r) {
    done.hidden = !r;
    if (!r) return;
    setText(doneTitle, r.newBest ? t('game.jump.newBest') : t('game.jump.clear'));
    done.classList.toggle('is-best', !!r.newBest);
    setText(doneTime, fmtRunTime(r.timeMs));
    const parts = [];
    if (r.newBest && r.prevBestMs > 0) parts.push(t('game.jump.faster', { time: fmtRunTime(r.prevBestMs - r.timeMs) }));
    else if (!r.newBest) parts.push(t('game.jump.best', { time: fmtRunTime(r.bestMs) }));
    parts.push(t('game.jump.falls', { n: Math.max(0, r.falls | 0) }));
    if (r.parMs > 0) parts.push(r.timeMs <= r.parMs ? t('game.jump.parBeat', { time: fmtRunTime(r.parMs) }) : t('game.jump.par', { time: fmtRunTime(r.parMs) }));
    setText(doneSub, parts.join(' | '));
    setText(doneKeys, r.touch ? t('game.jump.againTouch') : t('game.jump.againKeys'));
  }

  return {
    el, set, finish,
    dispose() {
      root.classList.remove('is-jump');
      el.remove();
    }
  };
}
