/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 순위 쪽(랭킹, 마이그레이션 0010). 종목과 기간을 골라 위에서부터 줄을 보고, 남에게 안 보이는 줄(보류, 로그인 안 함, 판 수 부족, 뺀 회원)도
 *          같은 순서로 본다. 줄마다 [순위에서 빼기](부계정, 신고), [확인함](빠른 킬 보류를 풀고 다시 보류하지 않음), [되돌리기]. 바꾼 사람(이메일)과 까닭은
 *          서버가 fps_rank_marks에 남기고 아래 '운영자 표시' 표에 보인다. 규칙과 절차는 docs/RANKING_PLAN.md, docs/RANKING_SOP.md.
 */
import { badge, clear, emptyState, errorState, h, icon, skeleton, toast } from '../dom.js';
import {
  RANK_BOARDS, RANK_BOARD_LABEL, RANK_MARK_LABEL, RANK_MISSING, RANK_PERIODS, RANK_PERIOD_LABEL, RANK_REASON_MAX, RANK_UNIT,
  formatKst, formatNumber, rankFlagText, rankRowTags, toMs
} from '../model.js';

const ACTIONS = Object.freeze([
  ['excluded', '순위에서 빼기', 'btn-danger'],
  ['trusted', '확인함', 'btn-secondary'],
  ['none', '되돌리기', 'btn-ghost']
]);

export default {
  render(main, { api, params, onAuthLost }) {
    let alive = true;
    const st = {
      board: RANK_BOARDS.includes(params.board) ? params.board : 'ffa',
      period: RANK_PERIODS.includes(params.period) ? params.period : 'week',
      data: null,
      busy: false
    };
    const boardSel = h('select', { class: 'input input-sm', id: 'rk-board', attrs: { 'aria-label': '종목' } },
      RANK_BOARDS.map((b) => h('option', { value: b, text: RANK_BOARD_LABEL[b] })));
    const periodSel = h('select', { class: 'input input-sm', id: 'rk-period', attrs: { 'aria-label': '기간' } },
      RANK_PERIODS.map((p) => h('option', { value: p, text: RANK_PERIOD_LABEL[p] })));
    boardSel.value = st.board;
    periodSel.value = st.period;
    const reason = h('input', { type: 'text', class: 'input input-sm', id: 'rk-reason', placeholder: '까닭(선택, 빼거나 확인할 때 같이 남아요)',
      attrs: { 'aria-label': '까닭', maxlength: String(RANK_REASON_MAX), autocomplete: 'off' } });
    const info = h('p', { class: 'page-sub', id: 'rk-info' });
    const list = h('section', { class: 'card', id: 'rk-list', attrs: { 'aria-label': '순위 줄' } });
    const marks = h('section', { class: 'card', id: 'rk-marks', attrs: { 'aria-label': '운영자 표시' } });

    function fail(r, retry) {
      if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
      const message = r.reason === 'missing' ? RANK_MISSING : r.message;
      clear(list).append(errorState(message, retry));
      clear(marks);
    }

    function rowActions(row) {
      return h('div', { class: 'row-actions' }, ACTIONS
        .filter(([state]) => (state === 'none' ? !!row.mark : row.mark !== state))
        .map(([state, label, cls]) => h('button', {
          type: 'button', class: ['btn', 'btn-sm', cls], text: label, disabled: st.busy,
          data: { act: state, id: row.playerId }, on: { click: () => mark(row, state) }
        })));
    }

    function renderList() {
      const d = st.data;
      clear(list);
      const rows = Array.isArray(d.rows) ? d.rows.filter((r) => r && Number.isSafeInteger(r.playerId)) : [];
      if (!rows.length) {
        list.append(emptyState('아직 이 기간의 기록이 없어요', '게임 서버가 서명한 결과가 들어오면 여기에 쌓여요. P2P 방 결과는 순위에 들어가지 않아요.'));
        return;
      }
      const unit = RANK_UNIT[d.board] || '';
      list.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table table-compact' },
        h('caption', { class: 'sr-only', text: `${RANK_BOARD_LABEL[d.board]} ${RANK_PERIOD_LABEL[d.period]} 순위` }),
        h('thead', {}, h('tr', {}, ['공개 등수', '닉네임', '점수', '판', '상태', '빠른 킬', ''].map((t) => h('th', { text: t, attrs: { scope: 'col' } })))),
        h('tbody', {}, rows.map((r) => h('tr', { data: { id: r.playerId }, class: r.shown ? '' : 'is-muted' },
          h('td', { class: 'num', text: r.rank ? `${formatNumber(r.rank)}위` : '–' }),
          h('td', { class: 'nowrap' }, h('a', { href: `#/players?id=${r.playerId}`, text: String(r.name || '') }), h('span', { class: 'muted small num', text: ` #${r.playerId}` })),
          h('td', { class: 'num nowrap', text: `${formatNumber(r.score)}${unit}` }),
          h('td', { class: 'num', text: formatNumber(r.matches) }),
          h('td', {}, h('div', { class: 'head-badges' }, rankRowTags(r, d.minMatches).map(([text, tone]) => badge(text, tone)))),
          h('td', { class: 'num nowrap muted', text: rankFlagText(r.flag) || '–' }),
          h('td', { class: 'nowrap' }, rowActions(r))))))));
    }

    function renderMarks() {
      const items = Array.isArray(st.data.marks) ? st.data.marks.filter((m) => m && Number.isSafeInteger(m.playerId)) : [];
      clear(marks).append(h('h2', { class: 'section-title', text: `운영자 표시 ${items.length}명` }));
      if (!items.length) { marks.append(h('p', { class: 'muted small', text: '순위에서 빼거나 확인한 회원이 아직 없어요.' })); return; }
      marks.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table table-compact' },
        h('thead', {}, h('tr', {}, ['닉네임', '표시', '까닭', '바꾼 사람', '시각', ''].map((t) => h('th', { text: t, attrs: { scope: 'col' } })))),
        h('tbody', {}, items.map((m) => h('tr', {},
          h('td', { class: 'nowrap' }, h('a', { href: `#/players?id=${m.playerId}`, text: String(m.name || '') })),
          h('td', {}, badge(RANK_MARK_LABEL[m.state] || String(m.state || ''), m.state === 'excluded' ? 'danger' : 'accent')),
          h('td', { class: 'muted', text: m.reason || '–' }),
          h('td', { class: 'muted nowrap', text: m.byEmail || '–' }),
          h('td', { class: 'num nowrap muted', text: formatKst(toMs(m.at), { short: true }) }),
          h('td', {}, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: '되돌리기', disabled: st.busy, on: { click: () => mark(m, 'none') } }))))))));
    }

    async function load() {
      clear(list).append(skeleton(8));
      clear(marks);
      const r = await api.rpc('fps_admin_rank_list', { p_board: st.board, p_period: st.period, p_limit: 100 });
      if (!alive) return;
      if (!r.ok) { fail(r, load); return; }
      st.data = r.data;
      const d = r.data;
      const ends = toMs(d.ends);
      info.textContent = `${RANK_BOARD_LABEL[d.board]} ${RANK_PERIOD_LABEL[d.period]} (${d.key}, ${formatKst(toMs(d.starts), { date: true })} ~ ${formatKst(ends == null ? NaN : ends - 1, { date: true })}). `
        + `이 기간은 ${formatNumber(d.minMatches)}판 이상 하고 로그인한 회원만 순위표에 보여요. 위에서 100줄까지 봐요.`;
      renderList();
      renderMarks();
    }

    async function mark(row, state) {
      if (st.busy) return;
      st.busy = true;
      const text = reason.value.trim().slice(0, RANK_REASON_MAX);
      const r = await api.rpc('fps_admin_rank_mark', { p_player_id: row.playerId, p_state: state, p_reason: state === 'none' ? null : (text || null) });
      st.busy = false;
      if (!alive) return;
      if (!r.ok) {
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        toast(r.reason === 'missing' ? RANK_MISSING : r.message, 'error');
        return;
      }
      toast(state === 'excluded' ? `${row.name}을(를) 모든 순위표에서 뺐어요.` : state === 'trusted' ? `${row.name}을(를) 확인했어요. 보류를 풀고 다시 보류하지 않아요.` : `${row.name}의 표시를 지웠어요.`, 'ok');
      if (state !== 'none') reason.value = '';
      load();
    }

    const go = () => { st.board = boardSel.value; st.period = periodSel.value; history.replaceState(null, '', `#/ranking?board=${st.board}&period=${st.period}`); load(); };
    boardSel.addEventListener('change', go);
    periodSel.addEventListener('change', go);

    main.append(
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', { class: 'page-title', text: '순위' }),
          h('p', { class: 'page-sub', text: '게임 서버가 서명한 결과로 센 순위예요. 남에게 안 보이는 줄도 같은 순서로 보여요.' }), info),
        h('div', { class: 'page-actions' }, boardSel, periodSel, h('button', { type: 'button', class: 'btn btn-secondary', on: { click: load } }, icon('refresh', { size: 16 }), '새로고침'))),
      h('div', { class: 'card' }, h('label', { class: 'small muted', attrs: { for: 'rk-reason' }, text: '빼기, 확인함에 같이 남길 까닭' }), reason),
      list,
      marks);
    load();
    return () => { alive = false; };
  }
};
