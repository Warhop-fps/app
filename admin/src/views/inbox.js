/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 건의함 쪽. 상태 탭(개수)·종류·검색으로 거른 목록과 고른 글의 내용(본문·보낸 사람·진단 정보), 답 저장, 상태 바꾸기.
 *          서버는 fps_admin_feedback_list · _reply · _status(모두 관리 기록을 남긴다). 플레이어가 쓴 글은 textContent로만 그린다.
 */
import { badge, clear, emptyState, errorState, h, icon, skeleton, toast } from '../dom.js';
import {
  FEEDBACK_KINDS, FEEDBACK_KIND_LABEL, FEEDBACK_STATUS_LABEL, REPLY_MAX, formatKst, formatNumber, infoRows, normalizeFeedback, relativeTime,
  replyState, snippet, statusTabs
} from '../model.js';

const PAGE = 50;
const STATUS_TONE = { new: 'accent', read: 'neutral', done: 'ok', hold: 'warn' };

export default {
  render(main, { api, params, onAuthLost }) {
    let alive = true;
    const st = { status: params.status || '', kind: '', query: '', items: [], total: 0, counts: {}, selected: Number(params.id) || null, offset: 0, drafts: new Map() };
    const tabs = h('div', { class: 'tabs', attrs: { role: 'tablist', 'aria-label': '상태로 거르기' } });
    const kind = h('select', { class: 'input input-sm', id: 'ib-kind', attrs: { 'aria-label': '종류로 거르기' } },
      h('option', { value: '', text: '모든 종류' }), FEEDBACK_KINDS.map((k) => h('option', { value: k, text: FEEDBACK_KIND_LABEL[k] })));
    const search = h('input', { type: 'search', class: 'input input-sm', id: 'ib-search', placeholder: '본문·닉네임 검색', attrs: { 'aria-label': '본문이나 닉네임으로 찾기', maxlength: '40' } });
    const list = h('div', { class: 'list', id: 'ib-list' });
    const detail = h('section', { class: 'card detail', id: 'ib-detail', attrs: { 'aria-label': '건의 내용' } });
    const more = h('button', { type: 'button', class: 'btn btn-secondary btn-block', id: 'ib-more', hidden: true, text: '더 보기' });

    function renderTabs() {
      clear(tabs);
      for (const t of statusTabs(st.counts)) {
        tabs.append(h('button', {
          type: 'button', class: 'tab', data: { status: t.status },
          attrs: { role: 'tab', 'aria-selected': String(st.status === t.status) },
          on: { click: () => { st.status = t.status; reload(); } }
        }, t.label, h('span', { class: 'tab-count num', text: formatNumber(t.count) })));
      }
    }

    function row(item) {
      const on = item.id === st.selected;
      return h('button', {
        type: 'button', class: ['list-row', on ? 'is-current' : ''], data: { id: item.id, status: item.status },
        attrs: { 'aria-current': on ? 'true' : null },
        on: { click: () => select(item.id) }
      },
      h('div', { class: 'list-row-top' },
        h('span', { class: 'list-row-name', text: item.name || '(이름 없음)' }),
        h('span', { class: 'list-row-time num', text: relativeTime(item.createdAt), title: formatKst(item.createdAt) })),
      h('p', { class: 'list-row-snip', text: snippet(item.body, 90) }),
      h('div', { class: 'list-row-tags' }, badge(FEEDBACK_KIND_LABEL[item.kind], 'neutral'), badge(FEEDBACK_STATUS_LABEL[item.status], STATUS_TONE[item.status]),
        item.reply ? badge('답함', 'ok') : null, h('span', { class: 'list-row-id num', text: `#${item.id}` })));
    }

    function renderList() {
      clear(list);
      if (!st.items.length) {
        list.append(emptyState(st.status || st.kind || st.query ? '조건에 맞는 건의가 없어요' : '아직 건의가 없어요', st.status || st.kind || st.query ? '거르기를 바꾸거나 검색어를 지워 보세요.' : '플레이어가 게임에서 보낸 건의가 여기에 모여요.'));
      } else {
        list.append(...st.items.map(row));
      }
      more.hidden = st.items.length >= st.total;
      more.textContent = `더 보기 (${formatNumber(st.items.length)} / ${formatNumber(st.total)})`;
    }

    function renderDetail() {
      clear(detail);
      const item = st.items.find((x) => x.id === st.selected);
      if (!item) {
        detail.append(emptyState('건의를 골라 주세요', '왼쪽 목록에서 글을 고르면 내용과 답 칸이 여기에 보여요.'));
        return;
      }
      const draft = st.drafts.has(item.id) ? st.drafts.get(item.id) : item.reply || '';
      const reply = h('textarea', { class: 'input textarea', id: 'ib-reply', rows: 5, attrs: { maxlength: String(REPLY_MAX * 2), 'aria-describedby': 'ib-reply-count' } });
      reply.value = draft;
      const count = h('span', { class: 'counter num', id: 'ib-reply-count' });
      const save = h('button', { type: 'button', class: 'btn btn-primary', id: 'ib-reply-save', text: '답 저장' });
      const msg = h('p', { class: 'form-msg', id: 'ib-msg', attrs: { role: 'status', 'aria-live': 'polite' }, hidden: true });
      const sync = () => {
        const r = replyState(reply.value, item.reply);
        count.textContent = `${formatNumber(r.length)} / ${REPLY_MAX}`;
        count.classList.toggle('is-over', r.over);
        save.disabled = r.over || !r.changed;
        save.textContent = r.empty && item.reply ? '답 지우기' : '답 저장';
      };
      reply.addEventListener('input', () => { st.drafts.set(item.id, reply.value); sync(); });
      save.addEventListener('click', async () => {
        save.disabled = true;
        const r = await api.rpc('fps_admin_feedback_reply', { p_id: item.id, p_reply: reply.value });
        if (!alive) return;
        if (!r.ok) { if (r.reason === 'expired' || r.reason === 'denied') return onAuthLost(); showMsg(msg, r.message, 'error'); sync(); return; }
        st.drafts.delete(item.id);
        apply(r.data.item);
        toast(r.data.item.reply ? `건의 #${item.id}에 답을 저장했어요. 보낸 사람의 건의함에 보여요.` : `건의 #${item.id}의 답을 지웠어요.`, 'ok');
      });
      const statusRow = h('div', { class: 'seg', attrs: { role: 'group', 'aria-label': '상태 바꾸기' } },
        ['read', 'done', 'hold'].map((sKey) => h('button', {
          type: 'button', class: 'seg-btn', data: { status: sKey }, text: FEEDBACK_STATUS_LABEL[sKey],
          attrs: { 'aria-pressed': String(item.status === sKey) },
          on: { click: async (e) => {
            if (item.status === sKey) return;
            e.currentTarget.disabled = true;
            const r = await api.rpc('fps_admin_feedback_status', { p_id: item.id, p_status: sKey });
            if (!alive) return;
            if (!r.ok) { if (r.reason === 'expired' || r.reason === 'denied') return onAuthLost(); toast(r.message, 'error'); renderDetail(); return; }
            apply(r.data.item);
            toast(`건의 #${item.id}을(를) '${FEEDBACK_STATUS_LABEL[sKey]}'(으)로 바꿨어요.`, 'ok');
          } }
        })));
      const info = infoRows(item.info);
      detail.append(
        h('div', { class: 'detail-head' },
          h('div', {}, h('p', { class: 'detail-kicker num', text: `건의 #${item.id}` }), h('h2', { class: 'detail-title', text: `${FEEDBACK_KIND_LABEL[item.kind]} · ${item.name || '(이름 없음)'}` })),
          badge(FEEDBACK_STATUS_LABEL[item.status], STATUS_TONE[item.status])),
        h('dl', { class: 'meta-list' },
          h('div', {}, h('dt', { text: '받은 시각' }), h('dd', { class: 'num', text: formatKst(item.createdAt) })),
          h('div', {}, h('dt', { text: '보낸 사람' }), h('dd', {}, item.playerId
            ? h('a', { href: `#/players?id=${item.playerId}`, text: `${item.name} (회원 #${item.playerId})` })
            : h('span', { text: `${item.name} (탈퇴함)` }))),
          h('div', {}, h('dt', { text: '답한 시각' }), h('dd', { class: 'num', text: item.repliedAt ? formatKst(item.repliedAt) : '아직 없음' }))),
        h('div', { class: 'detail-body', id: 'ib-body', text: item.body }),
        info.length ? h('details', { class: 'disclosure' }, h('summary', { text: `진단 정보 ${info.length}개` }),
          h('dl', { class: 'kv' }, info.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v }))))) : null,
        h('div', { class: 'detail-section' }, h('h3', { class: 'section-title', text: '상태' }), statusRow,
          h('p', { class: 'field-hint', text: '답을 저장하면 접수 상태의 글은 확인함으로 바뀌어요.' })),
        h('div', { class: 'detail-section' },
          h('div', { class: 'section-row' }, h('label', { class: 'section-title', htmlFor: 'ib-reply', text: '운영자 답' }), count),
          reply,
          h('p', { class: 'field-hint', text: '저장하면 보낸 사람이 게임의 건의하기 화면에서 "운영자 답"으로 봐요. 비우고 저장하면 답을 지워요.' }),
          h('div', { class: 'section-row' }, msg, save)));
      sync();
    }

    function showMsg(el, text, tone) {
      el.textContent = text;
      el.className = `form-msg is-${tone}`;
      el.hidden = !text;
    }

    function apply(raw) {
      const item = normalizeFeedback(raw);
      if (!item) return;
      const before = st.items.find((x) => x.id === item.id);
      if (before && before.status !== item.status) {
        st.counts = { ...st.counts, [before.status]: Math.max(0, (st.counts[before.status] || 0) - 1), [item.status]: (st.counts[item.status] || 0) + 1 };
      }
      st.items = st.items.map((x) => (x.id === item.id ? item : x));
      renderTabs();
      renderList();
      renderDetail();
    }

    function select(id) {
      st.selected = id;
      renderList();
      renderDetail();
      const r = list.querySelector('.list-row.is-current');
      if (r) r.focus({ preventScroll: true });
      if (window.matchMedia('(max-width: 1100px)').matches) detail.scrollIntoView({ block: 'start' });
    }

    async function load(append = false) {
      if (!append) { clear(list).append(skeleton(6)); if (!st.selected) clear(detail).append(skeleton(8)); }
      more.disabled = true;
      const r = await api.rpc('fps_admin_feedback_list', { p_status: st.status || null, p_kind: st.kind || null, p_query: st.query || null, p_offset: append ? st.items.length : 0, p_limit: PAGE });
      more.disabled = false;
      if (!alive) return;
      if (!r.ok) {
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        clear(list).append(errorState(r.message, () => load(append)));
        clear(detail);
        return;
      }
      const items = (Array.isArray(r.data.items) ? r.data.items : []).map(normalizeFeedback).filter(Boolean);
      st.items = append ? [...st.items, ...items.filter((x) => !st.items.some((y) => y.id === x.id))] : items;
      st.total = Number(r.data.total) || 0;
      st.counts = r.data.counts || {};
      if (!append && !st.items.some((x) => x.id === st.selected) && !st.selected) st.selected = st.items.length ? st.items[0].id : null;
      renderTabs();
      renderList();
      renderDetail();
    }
    const reload = () => load(false);

    let timer = null;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { st.query = search.value.trim(); reload(); }, 300); });
    kind.addEventListener('change', () => { st.kind = kind.value; reload(); });
    more.addEventListener('click', () => load(true));

    main.append(
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', { class: 'page-title', text: '건의함' }), h('p', { class: 'page-sub', text: '플레이어가 게임에서 보낸 건의를 읽고 답해요. 저장한 답은 보낸 사람에게 바로 보여요.' })),
        h('div', { class: 'page-actions' }, h('button', { type: 'button', class: 'btn btn-secondary', on: { click: reload } }, icon('refresh', { size: 16 }), '새로고침'))),
      h('div', { class: 'toolbar' }, tabs, h('div', { class: 'toolbar-right' }, kind, h('div', { class: 'search' }, icon('search', { size: 16 }), search))),
      h('div', { class: 'split' }, h('div', { class: 'card list-card' }, list, more), detail));
    renderTabs();
    load();
    return () => { alive = false; clearTimeout(timer); };
  }
};
