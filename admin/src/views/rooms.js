/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 운영 콘솔 방 쪽(몰래 관전). 중계 서버에 지금 열린 방(비밀번호 방 포함)을 보여 주고, [관전]을 누르면 관전 표를 받아
 *          새 탭에서 게임을 관전 모드로 연다. 방 사람들에게는 보이지 않고 경기에 아무 영향이 없다. 목록 보기와 관전은 관리 기록에 남는다.
 *          비밀번호는 알 수 없고 쓰지 않는다: 중계 서버가 아는 방 허브 이름으로 붙는다.
 *          [운영자]는 운영자 표를 받아 같은 숨은 관전에 운영자 명령 콘솔을 켠 탭을 연다(docs/ADMIN_INGAME_PLAN.md 7절).
 *          이 탭은 opener를 남기고 콘솔 탭 다리(op-bridge.js)에 등록해, 게임 탭이 이 콘솔의 로그인으로 기록과 조회를 부탁하게 한다.
 */
import { badge, clear, emptyState, errorState, h, icon, skeleton, toast } from '../dom.js';
import { formatKst, relativeTime, roomRow } from '../model.js';

const REFRESH_MS = 15000;

/** 관전 탭 주소: 게임 주소 + 조각(#). 조각은 서버로 가지 않아 로그에 남지 않는다(js/game/spectate-link.js가 읽고 지운다) */
function watchUrl(gameUrl, hub, ticket, op = false) {
  const base = String(gameUrl).replace(/#.*$/, '');
  return `${base}#spectate=${encodeURIComponent(hub)}&t=${encodeURIComponent(ticket)}${op ? '&op=1' : ''}`;
}

export default {
  render(main, { api, onAuthLost, opBridge = null }) {
    let alive = true;
    let timer = null;
    const body = h('div', { id: 'rm-body' });
    const stamp = h('span', { class: 'muted num', id: 'rm-stamp' });

    async function watch(row, btn) {
      // 팝업 차단을 피하려고 누른 즉시 빈 탭을 연다. 표를 받으면 그 탭을 게임 주소로 보낸다
      const gameUrl = api.config && api.config.gameUrl;
      if (!gameUrl) { toast('게임 주소 설정(site.url)이 없어 관전 탭을 열 수 없어요. 콘솔을 다시 빌드해 주세요.', 'error'); return; }
      const tab = window.open('about:blank', '_blank');
      btn.disabled = true;
      const r = await api.spectateTicket(row.hub);
      btn.disabled = false;
      if (!alive) { if (tab) tab.close(); return; }
      if (!r.ok) {
        if (tab) tab.close();
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        toast(r.message, 'error');
        return;
      }
      const url = watchUrl(gameUrl, row.hub, r.ticket);
      if (!tab) { toast('새 탭을 열지 못했어요. 브라우저의 팝업 차단을 풀고 다시 눌러 주세요.', 'error'); return; }
      try { tab.opener = null; } catch (_) { /* 이미 끊김 */ }
      tab.location.replace(url);
      toast(`${row.name} 관전 탭을 열었어요. 방 사람들에게는 보이지 않아요.`, 'ok');
    }

    /** 운영자 탭: 관전과 같이 열되 opener를 지우지 않고 다리에 등록한다(게임 탭이 이 콘솔에 기록, 조회를 부탁한다) */
    async function operate(row, btn) {
      const gameUrl = api.config && api.config.gameUrl;
      if (!gameUrl) { toast('게임 주소 설정(site.url)이 없어 운영자 탭을 열 수 없어요. 콘솔을 다시 빌드해 주세요.', 'error'); return; }
      const tab = window.open('about:blank', '_blank');
      btn.disabled = true;
      const r = await api.opTicket(row.hub);
      btn.disabled = false;
      if (!alive) { if (tab) tab.close(); return; }
      if (!r.ok) {
        if (tab) tab.close();
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        toast(r.message, 'error');
        return;
      }
      if (!tab) { toast('새 탭을 열지 못했어요. 브라우저의 팝업 차단을 풀고 다시 눌러 주세요.', 'error'); return; }
      if (opBridge) opBridge.register(tab);
      tab.location.replace(watchUrl(gameUrl, row.hub, r.ticket, true));
      toast(`${row.name} 운영자 탭을 열었어요. 게임 탭에서 \` 키로 명령 콘솔을 열어요.`, 'ok');
    }

    function renderRows(rows, now) {
      clear(body);
      stamp.textContent = `${formatKst(now)} 기준`;
      if (!rows.length) { body.append(emptyState('지금 열린 방이 없어요', '누군가 방을 만들면 여기에 나타나요. 15초마다 다시 봐요.')); return; }
      body.append(h('div', { class: 'table-wrap' }, h('table', { class: 'table', id: 'rm-table' },
        h('thead', {}, h('tr', {}, ['방', '모드', '맵', '인원', '상태', '열린 지', ''].map((t) => h('th', { text: t, attrs: { scope: 'col' } })))),
        h('tbody', {}, rows.map((r) => {
          const btn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', data: { hub: r.id } }, icon('eye', { size: 16 }), '관전');
          btn.addEventListener('click', () => watch(r, btn));
          const opBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', data: { hub: r.id, act: 'op' } }, icon('terminal', { size: 16 }), '운영자');
          opBtn.addEventListener('click', () => operate(r, opBtn));
          return h('tr', {},
            h('td', { class: 'nowrap' }, r.locked ? icon('lock', { size: 16, label: '비밀번호 방' }) : null, h('span', { text: ` ${r.name}` }), h('span', { class: 'muted num', text: ` #${r.id}` })),
            h('td', { class: 'nowrap', text: r.mode }),
            h('td', { class: 'nowrap', text: r.map }),
            h('td', { class: 'num nowrap', text: r.max ? `${r.players} / ${r.max}` : String(r.players) }),
            h('td', { class: 'nowrap' }, badge(r.status, r.status === '경기 중' ? 'accent' : 'neutral')),
            h('td', { class: 'num nowrap', text: r.since ? relativeTime(r.since, now) : '–', title: r.since ? formatKst(r.since) : '' }),
            h('td', { class: 'nowrap' }, h('div', { class: 'row-actions' }, btn, opBtn)));
        })))));
    }

    async function load(quiet) {
      if (!quiet) clear(body).append(skeleton(5));
      const r = await api.listRooms();
      if (!alive) return;
      if (!r.ok) {
        if (r.reason === 'expired' || r.reason === 'denied') { onAuthLost(); return; }
        clear(body).append(errorState(r.message, () => load(false)));
        return;
      }
      renderRows(r.rooms.map(roomRow).filter(Boolean), r.now);
    }

    main.append(
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', { class: 'page-title', text: '방' }),
          h('p', { class: 'page-sub', text: '지금 열린 방이에요(비밀번호 방 포함). [관전]을 누르면 새 탭에서 경기를 볼 수 있어요. 방 사람들에게는 보이지 않고 경기에 영향이 없어요. [운영자]는 같은 숨은 관전에 명령 콘솔을 켜서 강퇴, 채팅 금지, 안내, 방 닫기를 할 수 있어요. 목록 보기, 관전, 운영자 명령은 모두 관리 기록에 남아요.' })),
        h('div', { class: 'page-actions' }, stamp, h('button', { type: 'button', class: 'btn btn-secondary', id: 'rm-refresh', on: { click: () => load(false) } }, icon('refresh', { size: 16 }), '새로고침'))),
      h('section', { class: 'card card-flush' }, body));
    load(false);
    timer = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, REFRESH_MS);
    return () => { alive = false; clearInterval(timer); };
  }
};
