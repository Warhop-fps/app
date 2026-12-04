/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 관리 기록 쪽. 누가 언제 무엇을 했는지(로그인·공지·건의 답·회원 보기)를 새 기록부터 보여 준다. 묶음으로 거르고 50개씩 더 본다.
 *          기록은 서버가 넣기만 하고 아무도 고치거나 지울 수 없다(fps_admin_audit).
 */
import { badge, clear, emptyState, errorState, h, icon, skeleton } from '../dom.js';
import { AUDIT_GROUPS, auditRow, formatKst, formatNumber, relativeTime } from '../model.js';

const PAGE = 50;
const TONE = { 로그인: 'neutral', 로그아웃: 'neutral', '공지 보냄': 'accent', '공지 내림': 'neutral', '건의 답 저장': 'ok', '건의 상태 바꿈': 'ok', '회원 정보 봄': 'warn',
  '운영자 입장': 'accent', 강퇴: 'warn', '채팅 금지': 'warn', '채팅 금지 풂': 'neutral', '운영자 안내': 'accent', '방 닫기': 'warn' };

export default {
  render(main, { api, onAuthLost }) {
    let alive = true;
    const st = { group: '', rows: [], total: 0 };
    const tabs = h('div', { class: 'tabs', attrs: { role: 'tablist', 'aria-label': '묶음으로 거르기' } });
    const body = h('div', { id: 'au-body' });
    const more = h('button', { type: 'button', class: 'btn btn-secondary', id: 'au-more', hidden: true });

    function renderTabs() {
      clear(tabs);
      for (const g of AUDIT_GROUPS) {
        tabs.append(h('button', { type: 'button', class: 'tab', text: g.label, data: { group: g.id }, attrs: { role: 'tab', 'aria-selected': String(st.group === g.id) }, on: { click: () => { st.group = g.id; renderTabs(); load(false); } } }));
      }
    }

    function renderRows() {
      clear(body);
      if (!st.rows.length) { body.append(emptyState('기록이 없어요', '관리자가 로그인하거나 무언가를 하면 여기에 한 줄씩 남아요.')); more.hidden = true; return; }
      body.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table', id: 'au-table' },
        h('thead', {}, h('tr', {}, ['시각', '관리자', '한 일', '대상', '내용'].map((t) => h('th', { text: t, attrs: { scope: 'col' } })))),
        h('tbody', {}, st.rows.map((a) => h('tr', {},
          h('td', { class: 'num nowrap', text: formatKst(a.at), title: relativeTime(a.at) }),
          h('td', { class: 'nowrap', text: a.actor }),
          h('td', { class: 'nowrap' }, badge(a.action, TONE[a.action] || 'neutral')),
          h('td', { class: 'num nowrap muted', text: a.target || '–' }),
          h('td', { class: 'cell-wrap', text: a.detail || '–' })))))));
      more.hidden = st.rows.length >= st.total;
      more.textContent = `더 보기 (${formatNumber(st.rows.length)} / ${formatNumber(st.total)})`;
    }

    async function load(append) {
      if (!append) clear(body).append(skeleton(8));
      more.disabled = true;
      const r = await api.rpc('fps_admin_audit_list', { p_action: st.group || null, p_offset: append ? st.rows.length : 0, p_limit: PAGE });
      more.disabled = false;
      if (!alive) return;
      if (!r.ok) {
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        clear(body).append(errorState(r.message, () => load(append)));
        return;
      }
      const rows = (Array.isArray(r.data.items) ? r.data.items : []).map(auditRow).filter(Boolean);
      st.rows = append ? [...st.rows, ...rows.filter((x) => !st.rows.some((y) => y.id === x.id))] : rows;
      st.total = Number(r.data.total) || 0;
      renderRows();
    }
    more.addEventListener('click', () => load(true));

    main.append(
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', { class: 'page-title', text: '관리 기록' }), h('p', { class: 'page-sub', text: '운영자가 한 일이 모두 남아요. 이 기록은 고치거나 지울 수 없어요.' })),
        h('div', { class: 'page-actions' }, h('button', { type: 'button', class: 'btn btn-secondary', on: { click: () => load(false) } }, icon('refresh', { size: 16 }), '새로고침'))),
      h('div', { class: 'toolbar' }, tabs),
      h('section', { class: 'card card-flush' }, body, h('div', { class: 'card-foot' }, more)));
    renderTabs();
    load(false);
    return () => { alive = false; };
  }
};
