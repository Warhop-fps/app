/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 개요 쪽. KPI 카드 6개(회원·새 회원·답할 건의·결제·코인·마지막 공지), 최근 14일 가입 막대그래프(SVG), 최근 활동 목록.
 *          데이터는 fps_admin_overview 한 번으로 받는다.
 */
import { clear, emptyState, errorState, h, icon, s, skeleton } from '../dom.js';
import { activityItems, formatKst, formatNumber, kpiCards, signupChart, toMs } from '../model.js';

function header(onRefresh) {
  return h('div', { class: 'page-head' },
    h('div', {}, h('h1', { class: 'page-title', text: '개요' }), h('p', { class: 'page-sub', text: '게임 운영 상황을 한눈에 봐요. 숫자는 한국 시간 기준이에요.' })),
    h('div', { class: 'page-actions' }, h('button', { type: 'button', class: 'btn btn-secondary', id: 'ov-refresh', on: { click: onRefresh } }, icon('refresh', { size: 16 }), '새로고침')));
}

function kpiGrid(cards) {
  return h('div', { class: 'kpi-grid' }, cards.map((c) => {
    const inner = [h('p', { class: 'kpi-label', text: c.label }), h('p', { class: 'kpi-value num', text: c.value }), h('p', { class: 'kpi-sub', text: c.sub })];
    return c.href
      ? h('a', { class: ['kpi', c.tone ? `kpi-${c.tone}` : ''], href: c.href, data: { kpi: c.id } }, inner)
      : h('div', { class: ['kpi', c.tone ? `kpi-${c.tone}` : ''], data: { kpi: c.id } }, inner);
  }));
}

function chart(signups) {
  const W = 640, H = 220;
  const c = signupChart(signups, { width: W, height: H });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-labelledby': 'chart-title chart-desc', preserveAspectRatio: 'none' });
  for (const t of c.ticks) {
    svg.append(s('line', { x1: c.plot.x, x2: c.plot.x + c.plot.w, y1: t.y, y2: t.y, class: t.v === 0 ? 'chart-axis' : 'chart-grid' }));
    svg.append(s('text', { x: c.plot.x - 8, y: t.y + 4, 'text-anchor': 'end', class: 'chart-tick' }, formatNumber(t.v)));
  }
  for (const b of c.bars) {
    const g = s('g', { class: 'chart-bar' });
    g.append(s('title', {}, `${b.day}: ${formatNumber(b.n)}명`));
    g.append(s('rect', { x: b.x, y: b.h > 0 ? b.y : c.plot.y + c.plot.h - 1, width: b.w, height: Math.max(1, b.h), rx: 2 }));
    svg.append(g);
    if (b.tick) svg.append(s('text', { x: b.x + b.w / 2, y: H - 8, 'text-anchor': 'middle', class: 'chart-tick' }, b.label));
  }
  const table = h('table', { class: 'sr-only' }, h('caption', { text: '최근 14일 가입 수' }),
    h('tbody', {}, c.bars.map((b) => h('tr', {}, h('th', { text: b.day, attrs: { scope: 'row' } }), h('td', { text: `${b.n}명` })))));
  return h('section', { class: 'card card-chart', attrs: { 'aria-labelledby': 'chart-title' } },
    h('div', { class: 'card-head' },
      h('h2', { class: 'card-title', id: 'chart-title', text: '최근 14일 가입' }),
      h('p', { class: 'card-meta num', id: 'chart-desc', text: `합계 ${formatNumber(c.total)}명 · 하루 최고 ${formatNumber(c.max)}명` })),
    h('div', { class: 'chart-wrap' }, svg), table);
}

function activity(list) {
  const items = activityItems(list);
  const body = items.length
    ? h('ul', { class: 'feed' }, items.map((it) => h('li', { class: 'feed-item', data: { type: it.type } },
      h('span', { class: 'feed-ic' }, icon(it.icon, { size: 16 })),
      h('div', { class: 'feed-main' },
        it.href ? h('a', { class: 'feed-title', href: it.href, text: it.title }) : h('p', { class: 'feed-title', text: it.title }),
        h('p', { class: 'feed-meta', text: it.meta, title: formatKst(it.at) })))))
    : emptyState('아직 활동이 없어요', '새 회원·건의·결제·관리 작업이 생기면 여기에 보여요.');
  return h('section', { class: 'card card-feed', attrs: { 'aria-labelledby': 'feed-title' } },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title', id: 'feed-title', text: '최근 활동' })), body);
}

function loading() {
  return [
    h('div', { class: 'kpi-grid' }, Array.from({ length: 6 }, () => h('div', { class: 'kpi kpi-loading' }, skeleton(3)))),
    h('div', { class: 'ov-row' }, h('div', { class: 'card card-chart' }, skeleton(6, { kind: 'block' })), h('div', { class: 'card card-feed' }, skeleton(8)))
  ];
}

export default {
  render(main, { api, onAuthLost }) {
    let alive = true;
    const body = h('div', { class: 'page-body', attrs: { 'aria-live': 'polite' } });
    async function load() {
      clear(body).append(...loading());
      const r = await api.rpc('fps_admin_overview');
      if (!alive) return;
      if (!r.ok) {
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        clear(body).append(errorState(r.message, load));
        return;
      }
      const d = r.data;
      const at = toMs(d.now);
      clear(body).append(
        kpiGrid(kpiCards(d, at || Date.now())),
        h('div', { class: 'ov-row' }, chart(d.signups), activity(d.activity)),
        h('p', { class: 'page-foot num', text: `기준 시각 ${formatKst(at)}` }));
    }
    main.append(header(load), body);
    load();
    return () => { alive = false; };
  }
};
