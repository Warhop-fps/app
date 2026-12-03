/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 회원 쪽(읽기만). 닉네임·회원 번호로 찾고, 고른 회원의 포인트·코인·가진 물건·전적, 최근 포인트 기록·결제·코인 원장을 본다.
 *          바꾸거나 지우는 단추는 없다. 회원 정보를 연 일은 서버가 관리 기록(player.view)에 남긴다.
 */
import { badge, clear, emptyState, errorState, h, icon, skeleton } from '../dom.js';
import {
  coinReasonLabel, formatKst, formatNumber, formatSigned, formatWon, orderStatusLabel, pointRow, providersText, relativeTime, statRows, toMs
} from '../model.js';

function table(head, rows, empty) {
  if (!rows.length) return h('p', { class: 'muted small', text: empty });
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table table-compact' },
    h('thead', {}, h('tr', {}, head.map((t) => h('th', { text: t, attrs: { scope: 'col' } })))),
    h('tbody', {}, rows.map((cells) => h('tr', {}, cells.map((c) => (c instanceof Node ? h('td', {}, c) : h('td', { class: c && c.cls, text: c && typeof c === 'object' ? c.text : c }))))))));
}

function detailView(d) {
  const p = d.player;
  const owned = Array.isArray(p.owned) ? p.owned.filter((x) => typeof x === 'string') : [];
  const stats = statRows(p.stats);
  const points = (Array.isArray(d.pointsLog) ? d.pointsLog : []).map(pointRow).filter(Boolean);
  const orders = Array.isArray(d.orders) ? d.orders : [];
  const coins = Array.isArray(d.coinLedger) ? d.coinLedger : [];
  return [
    h('div', { class: 'detail-head' },
      h('div', {}, h('p', { class: 'detail-kicker num', text: `회원 #${p.id}` }), h('h2', { class: 'detail-title', id: 'pl-name', text: p.name })),
      h('div', { class: 'head-badges' }, badge('읽기 전용', 'neutral'), p.feedbackBlocked ? badge('건의 막힘', 'warn') : null)),
    h('div', { class: 'mini-kpis' },
      h('div', { class: 'mini-kpi' }, h('p', { class: 'kpi-label', text: '포인트' }), h('p', { class: 'mini-value num', id: 'pl-points', text: formatNumber(p.points) })),
      h('div', { class: 'mini-kpi' }, h('p', { class: 'kpi-label', text: '코인' }), h('p', { class: 'mini-value num', text: formatNumber(p.coins) })),
      h('div', { class: 'mini-kpi' }, h('p', { class: 'kpi-label', text: '가진 물건' }), h('p', { class: 'mini-value num', text: `${formatNumber(owned.length)}개` }))),
    h('dl', { class: 'meta-list' },
      h('div', {}, h('dt', { text: '가입' }), h('dd', { class: 'num', text: formatKst(toMs(p.createdAt)) })),
      h('div', {}, h('dt', { text: '마지막 저장' }), h('dd', { class: 'num', text: `${formatKst(toMs(p.updatedAt))} (${relativeTime(toMs(p.updatedAt))})` })),
      h('div', {}, h('dt', { text: '로그인 연결' }), h('dd', { text: providersText(p.providers) }))),
    stats.length ? h('div', { class: 'detail-section' }, h('h3', { class: 'section-title', text: '전적' }),
      h('dl', { class: 'kv kv-grid' }, stats.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { class: 'num', text: v }))))) : null,
    h('div', { class: 'detail-section' }, h('h3', { class: 'section-title', text: `가진 물건 ${owned.length}개` }),
      owned.length ? h('div', { class: 'chips' }, owned.slice(0, 80).map((o) => h('span', { class: 'chip', text: o })), owned.length > 80 ? h('span', { class: 'chip', text: `외 ${owned.length - 80}개` }) : null)
        : h('p', { class: 'muted small', text: '아직 산 물건이 없어요.' })),
    h('div', { class: 'detail-section' }, h('h3', { class: 'section-title', text: '최근 포인트 기록' }),
      table(['시각', '종류', '변화', '결과', '메모'], points.map((r) => [
        { text: formatKst(r.at, { short: true }), cls: 'num nowrap' }, r.kind, { text: r.change, cls: `num nowrap delta-${r.tone || 'zero'}` }, { text: r.result, cls: 'num nowrap' }, { text: r.note, cls: 'muted' }
      ]), '경기 보상이나 운영 조정 기록이 없어요.')),
    h('div', { class: 'detail-section' }, h('h3', { class: 'section-title', text: '최근 결제' }),
      table(['시각', '상품', '금액', '코인', '상태'], orders.map((o) => [
        { text: formatKst(toMs(o.at), { short: true }), cls: 'num nowrap' }, String(o.product || ''), { text: formatWon(o.amount), cls: 'num' }, { text: formatNumber(o.coins), cls: 'num' }, orderStatusLabel(o.status)
      ]), '결제 기록이 없어요.')),
    h('div', { class: 'detail-section' }, h('h3', { class: 'section-title', text: '코인 원장' }),
      table(['시각', '까닭', '변화', '잔액', '물건'], coins.map((c) => [
        { text: formatKst(toMs(c.at), { short: true }), cls: 'num nowrap' }, coinReasonLabel(c.reason), { text: formatSigned(c.delta), cls: `num delta-${Number(c.delta) > 0 ? 'up' : 'down'}` }, { text: formatNumber(c.balance), cls: 'num' }, String(c.item || '–')
      ]), '코인 기록이 없어요.'))
  ];
}

export default {
  render(main, { api, params, onAuthLost }) {
    let alive = true;
    const st = { query: '', items: [], selected: Number(params.id) || null };
    const search = h('input', { type: 'search', class: 'input', id: 'pl-search', placeholder: '닉네임 또는 #회원번호', attrs: { 'aria-label': '닉네임이나 회원 번호로 찾기', maxlength: '24', autocomplete: 'off' } });
    const results = h('div', { id: 'pl-results' });
    const detail = h('section', { class: 'card detail', id: 'pl-detail', attrs: { 'aria-label': '회원 정보' } });

    function renderResults() {
      clear(results);
      if (!st.items.length) { results.append(emptyState(st.query ? '찾는 회원이 없어요' : '회원이 없어요', st.query ? '닉네임 일부나 #회원번호로 찾아보세요.' : '')); return; }
      results.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table table-select' },
        h('caption', { class: 'sr-only', text: st.query ? `"${st.query}" 찾은 결과` : '최근 가입한 회원' }),
        h('thead', {}, h('tr', {}, ['번호', '닉네임', '포인트', '코인', '가입'].map((t) => h('th', { text: t, attrs: { scope: 'col' } })))),
        h('tbody', {}, st.items.map((p) => {
          const on = p.id === st.selected;
          return h('tr', { class: on ? 'is-current' : '', data: { id: p.id } },
            h('td', { class: 'num muted', text: `#${p.id}` }),
            h('td', { class: 'nowrap' }, h('button', { type: 'button', class: 'link-btn', text: p.name, attrs: { 'aria-current': on ? 'true' : null }, on: { click: () => open(p.id) } })),
            h('td', { class: 'num', text: formatNumber(p.points) }),
            h('td', { class: 'num', text: formatNumber(p.coins) }),
            h('td', { class: 'num nowrap muted', text: formatKst(toMs(p.createdAt), { date: true }) }));
        })))));
    }

    async function find() {
      clear(results).append(skeleton(6));
      const r = await api.rpc('fps_admin_players_search', { p_query: st.query || null, p_limit: 30 });
      if (!alive) return;
      if (!r.ok) {
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        clear(results).append(errorState(r.message, find));
        return;
      }
      st.items = Array.isArray(r.data.items) ? r.data.items.filter((p) => p && Number.isSafeInteger(p.id)) : [];
      renderResults();
    }

    async function open(id) {
      st.selected = id;
      renderResults();
      clear(detail).append(skeleton(10));
      if (window.matchMedia('(max-width: 1100px)').matches) detail.scrollIntoView({ block: 'start' });
      const r = await api.rpc('fps_admin_player_detail', { p_id: id });
      if (!alive || st.selected !== id) return;
      if (!r.ok) {
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        clear(detail).append(errorState(r.message, () => open(id)));
        return;
      }
      clear(detail).append(...detailView(r.data));
    }

    let timer = null;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { st.query = search.value.trim(); find(); }, 300); });

    main.append(
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', { class: 'page-title', text: '회원' }), h('p', { class: 'page-sub', text: '회원 정보를 찾아봐요. 이 화면에서는 아무것도 바꾸지 않아요.' }))),
      h('div', { class: 'split split-players' },
        h('section', { class: 'card', attrs: { 'aria-label': '회원 찾기' } }, h('div', { class: 'search search-lg' }, icon('search', { size: 18 }), search), results),
        detail));
    clear(detail).append(emptyState('회원을 골라 주세요', '목록에서 닉네임을 누르면 자세한 정보가 여기에 보여요.'));
    find();
    if (st.selected) open(st.selected);
    return () => { alive = false; clearTimeout(timer); };
  }
};
