/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 공지 쪽. 공지 쓰기(게임 화면과 같은 모양의 미리 보기), 확인 창을 거친 보내기, 떠 있는 공지와 남은 시간·내리기,
 *          지금 게임 화면을 연 사람 수, 보낸 기록(관리 기록의 공지 묶음). 서명은 API Worker가 하고 이 쪽은 받은 줄을 중계 서버에 올린다.
 */
import { badge, clear, confirmDialog, emptyState, errorState, h, icon, skeleton, toast } from '../dom.js';
import { NOTICE_MAX, TTL_OPTIONS, auditRow, formatKst, formatNumber, leftText, noticePreview, relativeTime, ttlLabel } from '../model.js';

function banner(text, empty) {
  return h('div', { class: 'game-stage', attrs: { 'aria-hidden': 'true' } },
    h('div', { class: ['game-banner', empty ? 'is-empty' : ''] }, h('span', { class: 'game-banner-tag', text: '공지' }), h('span', { class: 'game-banner-text', text })));
}

export default {
  render(main, { api, hub: getHub, onAuthLost }) {
    let alive = true;
    const hub = getHub();
    const text = h('textarea', { class: 'input textarea', id: 'nt-text', rows: 3, placeholder: '예: 오늘 밤 9시에 팀전 한 판 합니다!', attrs: { maxlength: String(NOTICE_MAX * 2), 'aria-describedby': 'nt-count nt-hint' } });
    const count = h('span', { class: 'counter num', id: 'nt-count' });
    const ttl = h('select', { class: 'input', id: 'nt-ttl' }, TTL_OPTIONS.map((v) => h('option', { value: String(v), text: ttlLabel(v), selected: v === 30 })));
    const send = h('button', { type: 'button', class: 'btn btn-primary', id: 'nt-send' }, icon('megaphone', { size: 16 }), '공지 보내기');
    const preview = h('div', { id: 'nt-preview' });
    const status = h('div', { class: 'conn', id: 'nt-conn', attrs: { role: 'status', 'aria-live': 'polite' } });
    const live = h('section', { class: 'card live', id: 'nt-live', attrs: { 'aria-labelledby': 'nt-live-title' } });
    const history = h('div', { id: 'nt-history' });

    function syncCompose() {
      const p = noticePreview(text.value);
      clear(preview).append(banner(p.text, p.empty));
      count.textContent = `${formatNumber(p.length)} / ${NOTICE_MAX}`;
      count.classList.toggle('is-over', p.over);
      const hs = hub.state();
      send.disabled = p.empty || p.over || hs.busy || !hs.connected;
    }

    let lastKey = '';
    function renderHub(hs) {
      if (!alive) return;
      // 1초마다 오는 알림은 남은 시간만 바꾼다(단추를 다시 만들면 키보드 포커스를 잃는다)
      const key = JSON.stringify([hs.available, hs.connected, hs.viewers, hs.busy, hs.current && hs.current.id]);
      if (key === lastKey) {
        const left = live.querySelector('#nt-left-text');
        if (left && hs.current) left.textContent = `${leftText(hs.current.until - Date.now())} 남음`;
        return;
      }
      lastKey = key;
      clear(status);
      if (!hs.available) status.append(badge('공지를 보낼 수 없음', 'danger'), h('span', { class: 'conn-text', text: hs.reason }));
      else if (hs.connected) status.append(badge('중계 서버 연결됨', 'ok'), h('span', { class: 'conn-text num', text: hs.viewers == null ? '접속 수 세는 중' : `지금 게임 화면을 연 사람 ${formatNumber(hs.viewers)}명` }));
      else status.append(badge('연결하는 중', 'warn'), h('span', { class: 'conn-text', text: '중계 서버에 연결하고 있어요.' }));
      clear(live);
      live.append(h('div', { class: 'card-head' }, h('h2', { class: 'card-title', id: 'nt-live-title', text: '지금 떠 있는 공지' })));
      if (hs.current) {
        const retract = h('button', { type: 'button', class: 'btn btn-danger-outline', id: 'nt-retract', text: '공지 내리기', disabled: hs.busy || !hs.connected });
        retract.addEventListener('click', async () => {
          const ok = await confirmDialog({ title: '공지를 내릴까요?', body: h('p', { text: '게임 화면에서 바로 사라져요.' }), confirm: '내리기', danger: true });
          if (!ok) return;
          const r = await hub.retract();
          if (!alive) return;
          if (!r.ok) { if (r.reason === 'expired' || r.reason === 'denied') return onAuthLost(); toast(r.message, 'error'); return; }
          toast('공지를 내렸어요.', 'ok');
          loadHistory();
        });
        live.append(banner(hs.current.text, false),
          h('div', { class: 'live-row' }, h('span', { class: 'live-left num', id: 'nt-left' }, icon('clock', { size: 16 }), h('span', { id: 'nt-left-text', text: `${leftText(hs.current.until - Date.now())} 남음` })), retract),
          h('p', { class: 'field-hint', text: '이 탭을 닫거나 로그아웃하면, 이미 받은 사람에게는 남은 시간 동안 보이고 그 뒤에 들어온 사람에게는 가지 않아요.' }));
      } else {
        live.append(emptyState('떠 있는 공지가 없어요', '공지를 보내면 여기에서 남은 시간을 보고 바로 내릴 수 있어요.'));
      }
      syncCompose();
    }

    send.addEventListener('click', async () => {
      const p = noticePreview(text.value);
      if (p.empty || p.over) return;
      const hs = hub.state();
      const secs = Number(ttl.value);
      const ok = await confirmDialog({
        title: '이 공지를 보낼까요?',
        body: h('div', { class: 'confirm-body' }, banner(p.text, false),
          h('dl', { class: 'kv' },
            h('div', {}, h('dt', { text: '받는 사람' }), h('dd', { class: 'num', text: hs.viewers == null ? '지금 게임 화면을 연 모든 사람' : `지금 게임 화면을 연 ${formatNumber(hs.viewers)}명과 떠 있는 동안 들어오는 사람` })),
            h('div', {}, h('dt', { text: '떠 있는 시간' }), h('dd', { text: ttlLabel(secs) })),
            h('div', {}, h('dt', { text: '앞의 공지' }), h('dd', { text: hs.current ? '새 공지로 바뀌어요' : '없음' })))),
        confirm: '보내기'
      });
      if (!ok) return;
      const r = await hub.send({ text: p.text, ttl: secs });
      if (!alive) return;
      if (!r.ok) { if (r.reason === 'expired' || r.reason === 'denied') return onAuthLost(); toast(r.message, 'error'); return; }
      text.value = '';
      syncCompose();
      toast('공지를 보냈어요. 게임 화면 맨 위에 떠요.', 'ok');
      loadHistory();
    });
    text.addEventListener('input', syncCompose);

    async function loadHistory() {
      clear(history).append(skeleton(4));
      const r = await api.rpc('fps_admin_audit_list', { p_action: 'notice', p_offset: 0, p_limit: 20 });
      if (!alive) return;
      if (!r.ok) {
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        clear(history).append(errorState(r.message, loadHistory));
        return;
      }
      const rows = (Array.isArray(r.data.items) ? r.data.items : []).map(auditRow).filter(Boolean);
      clear(history);
      if (!rows.length) { history.append(emptyState('보낸 공지가 없어요', '보낸 공지와 내린 기록이 여기에 남아요.')); return; }
      history.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, ['시각', '한 일', '내용', '보낸 사람'].map((t) => h('th', { text: t, attrs: { scope: 'col' } })))),
        h('tbody', {}, rows.map((a) => h('tr', {},
          h('td', { class: 'num nowrap', text: formatKst(a.at, { short: true }), title: relativeTime(a.at) }),
          h('td', { class: 'nowrap' }, badge(a.action, a.action === '공지 내림' ? 'neutral' : 'accent')),
          h('td', { class: 'cell-wrap', text: a.detail || a.target }),
          h('td', { class: 'nowrap muted', text: a.actor })))))));
    }

    main.append(
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', { class: 'page-title', text: '공지' }), h('p', { class: 'page-sub', text: '게임 화면을 연 모든 사람의 화면 맨 위에 한 줄 공지를 띄워요.' })),
        status),
      h('div', { class: 'nt-grid' },
        h('section', { class: 'card', attrs: { 'aria-labelledby': 'nt-compose-title' } },
          h('div', { class: 'card-head' }, h('h2', { class: 'card-title', id: 'nt-compose-title', text: '공지 쓰기' })),
          h('div', { class: 'field' }, h('div', { class: 'section-row' }, h('label', { class: 'field-label', htmlFor: 'nt-text', text: '내용' }), count), text,
            h('p', { class: 'field-hint', id: 'nt-hint', text: '한 줄로 보여요. 줄바꿈과 겹친 빈칸은 하나로 줄어요.' })),
          h('div', { class: 'field' }, h('p', { class: 'field-label', text: '게임 화면 미리 보기' }), preview),
          h('div', { class: 'compose-foot' }, h('div', { class: 'field field-inline' }, h('label', { class: 'field-label', htmlFor: 'nt-ttl', text: '떠 있는 시간' }), ttl), send)),
        live),
      h('section', { class: 'card', attrs: { 'aria-labelledby': 'nt-history-title' } },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title', id: 'nt-history-title', text: '보낸 기록' }), h('p', { class: 'card-meta', text: '최근 20개 · 관리 기록에서 가져와요' })),
        history));
    const unsub = hub.subscribe(renderHub);
    loadHistory();
    return () => { alive = false; unsub(); };
  }
};
