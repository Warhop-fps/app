/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 랭킹 창(메뉴의 [랭킹] 단추가 연다). 기간 탭(이번 주, 이번 시즌)과 종목 탭(개인전 킬, 팀전 승리, 좀비 스테이지), 위 50명 목록과 내 줄 강조,
 *          아래에 고정한 내 순위 칸(손님은 로그인 안내, 연결 안 한 회원은 연결 안내), 빈 상태, 준비 중(서버에 0010이 없음), 연결 실패.
 *          값은 ctx.account.ranking(js/account/ranking.js)에서 받는다. 스타일은 처음 열 때 css/ranking.css를 한 번 붙인다(휴대폰 배치 포함).
 *          계획과 순위 규칙은 docs/RANKING_PLAN.md.
 */
import { h, btn, setText } from './dom.js';
import { sheet } from './parts.js';
import { t, fmtNum } from '../core/i18n.js';
import { platform } from '../platform/index.js';
import { RANK_BOARDS, RANK_PERIODS } from '../account/ranking.js';

const STYLE_ATTR = 'data-sk-ranking-css';
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;

/** css/ranking.css를 한 번만 붙인다(랭킹 창을 처음 열 때) */
function ensureStyle() {
  if (typeof document === 'undefined' || document.querySelector(`link[${STYLE_ATTR}]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../../css/ranking.css', import.meta.url).href;
  link.setAttribute(STYLE_ATTR, '');
  document.head.append(link);
}

/** 이번 기간이 끝날 때까지: '3일 남음', '5시간 남음', '곧 끝나요'. 서버 시각(now)으로 센다 */
export function leftText(top) {
  if (!top || !Number.isInteger(top.ends) || !Number.isInteger(top.now)) return '';
  const ms = top.ends - top.now;
  if (ms <= HOUR_MS) return t('rank.leftSoon');
  if (ms < DAY_MS) return t('rank.leftHours', { n: Math.floor(ms / HOUR_MS) });
  return t('rank.leftDays', { n: Math.floor(ms / DAY_MS) });
}

/** 점수 글자: '34킬', '5승', '12스테이지' */
export function scoreText(board, n) {
  return t('rank.unit.' + board, { n: fmtNum(n) });
}

/** 점수 밑 작은 글자: 개인전은 1등 횟수와 판 수, 팀전은 킬과 판 수, 좀비는 판 수 */
export function subText(board, score2, matches) {
  if (board === 'ffa') return t('rank.sub.ffa', { wins: fmtNum(score2), matches: fmtNum(matches) });
  if (board === 'team') return t('rank.sub.team', { kills: fmtNum(score2), matches: fmtNum(matches) });
  return t('rank.sub.zombie', { matches: fmtNum(matches) });
}

/**
 * 내 순위 칸에 쓸 것. → { rank, text, action: ''|'login' }
 * 로그인(구글, 카카오 연결)을 하지 않은 사람은 상태와 함께 "로그인하면 순위에 올라요"를 알리고 로그인 단추를 보인다.
 * canLink: 이 판에서 로그인을 할 수 있는가. 포털 판에는 로그인이 없어 순위표를 보기만 할 수 있다고 알린다
 */
export function meView(me, board, { canLink = true } = {}) {
  if (!me) return { rank: '', text: t('rank.meError'), action: '' };
  if (me.status === 'excluded') return { rank: '', text: t('rank.meExcluded'), action: '' };
  if (me.status === 'ranked') {
    return { rank: t('rank.meRank', { rank: fmtNum(me.rank) }), text: `${scoreText(board, me.score)} | ${subText(board, me.score2, me.matches)}`, action: '' };
  }
  if (me.status === 'guest' || !me.linked) {
    if (!canLink) return { rank: '', text: t('rank.meViewOnly'), action: '' };
    if (me.status === 'guest') return { rank: '', text: t('rank.meGuest'), action: 'login' };
    if (me.status === 'unlinked') return { rank: '', text: t('rank.meUnlinked', { rank: fmtNum(me.rank) }), action: 'login' };
  }
  const base = {
    few: () => t('rank.meFew', { need: me.need || 1, matches: me.matches, min: me.minMatches }),
    zero: () => t('rank.meZero'),
    review: () => t('rank.meReview')
  }[me.status];
  const text = base ? base() : t('rank.meNone');
  return me.linked ? { rank: '', text, action: '' } : { rank: '', text: `${text} ${t('rank.meAlsoLogin')}`, action: 'login' };
}

/** 라디오 단추 묶음(탭). 화살표 키로 옮긴다. onPick은 사람이 바꿨을 때만 부른다 */
function segGroup(items, aria, cls, onPick) {
  let value = items[0][0];
  const btns = items.map(([id, label]) => btn(label, () => pick(id, true), 'sk-seg-btn', { role: 'radio', 'data-id': id }));
  const el = h('div', { class: 'sk-seg ' + cls, role: 'radiogroup', 'aria-label': aria }, btns);
  el.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const i = items.findIndex(([id]) => id === value);
    const next = (i + step + items.length) % items.length;
    pick(items[next][0], true);
    btns[next].focus();
  });
  function pick(id, byUser) {
    if (!items.some(([k]) => k === id)) return;
    const changed = id !== value;
    value = id;
    btns.forEach((b, i) => {
      const on = items[i][0] === id;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    if (byUser && changed) onPick(id);
  }
  pick(value, false);
  return { el, pick };
}

/**
 * @param {object} ctx  UI 컨텍스트(ctx.account.ranking으로 읽는다)
 * @param {{ onClose?: Function, onLogin?: Function }} opts  onLogin: 로그인, 계정 연결 단추(메뉴가 창을 닫고 요원 기록부 기록 탭을 연다)
 * @returns {{ el, refresh() }}  refresh: 열기 직전에 부른다(지금 탭을 서버에서 새로 읽는다)
 */
export function createRankingPanel(ctx, { onClose, onLogin } = {}) {
  let board = RANK_BOARDS[0];
  let period = RANK_PERIODS[0];
  let seq = 0;

  const periodSeg = segGroup(RANK_PERIODS.map((id) => [id, t('rank.period.' + id)]), t('rank.periodAria'), 'sk-rank-periods',
    (id) => { period = id; load(false); });
  const boardSeg = segGroup(RANK_BOARDS.map((id) => [id, t('rank.board.' + id)]), t('rank.boardAria'), 'sk-rank-boards',
    (id) => { board = id; load(false); });
  const when = h('p', { class: 'sk-rank-when' });
  const rules = h('p', { class: 'sk-rank-rules' });
  const list = h('ol', { class: 'sk-rank-list', 'aria-label': t('rank.listAria') });
  const stateText = h('p', { class: 'sk-rank-state-text' });
  const retryBtn = btn(t('rank.retry'), () => load(true), 'sk-btn--sm sk-btn--ghost sk-rank-retry');
  const state = h('div', { class: 'sk-rank-state', role: 'status' }, stateText, retryBtn);

  const meRank = h('strong', { class: 'sk-rank-me-rank' });
  const meText = h('span', { class: 'sk-rank-me-text' });
  const meBtn = btn('', () => { if (typeof onLogin === 'function') onLogin(); }, 'sk-btn--sm sk-btn--primary sk-rank-me-btn');
  const meCard = h('section', { class: 'sk-rank-me', 'aria-label': t('rank.meTitle'), 'aria-live': 'polite' },
    h('span', { class: 'sk-rank-me-label', text: t('rank.meTitle') }), meRank, meText, meBtn);

  const close = () => onClose && onClose();
  const el = sheet({
    title: t('rank.title'),
    kicker: t('rank.kicker'),
    cls: 'sk-rank',
    onClose: close,
    body: [
      h('div', { class: 'sk-rank-tabs' }, periodSeg.el, boardSeg.el),
      h('div', { class: 'sk-rank-info' }, when, rules),
      state,
      list
    ],
    foot: [meCard, btn(t('menu.close'), close, 'sk-btn--ghost sk-rank-close')]
  });

  function showState(kind) {
    const text = { loading: t('rank.loading'), closed: t('rank.closed'), offline: t('rank.offline'), empty: t('rank.empty'), emptyNoLive: t('rank.emptyNoLive') }[kind] || '';
    state.hidden = !kind;
    state.dataset.kind = kind || '';
    setText(stateText, text);
    retryBtn.hidden = kind !== 'offline';
    list.hidden = !!kind;
  }

  function paintInfo(top) {
    if (!top) { setText(when, ''); setText(rules, ''); return; }
    const season = top.period === 'season' && /^S\d+$/.test(top.key) ? t('rank.seasonName', { n: Number(top.key.slice(1)) }) : '';
    setText(when, [season, leftText(top)].filter(Boolean).join(' | '));
    setText(rules, t('rank.rules', { min: top.minMatches, daily: top.dailyMatches }));
  }

  function paintMe(me, top) {
    meCard.hidden = !top;
    if (!top) return;
    const v = meView(me, top.board, { canLink: !platform.isPortal && typeof onLogin === 'function' });
    setText(meRank, v.rank);
    meRank.hidden = !v.rank;
    setText(meText, v.text);
    meCard.dataset.status = me ? me.status : 'error';
    meBtn.hidden = !v.action;
    setText(meBtn, t('rank.login'));
  }

  function rowEl(row, b, isMe) {
    return h('li', {
      class: 'sk-rank-row' + (row.rank <= 3 ? ' is-top' + row.rank : '') + (isMe ? ' is-me' : ''),
      'aria-current': isMe ? 'true' : null,
      'data-rank': String(row.rank)
    },
      h('span', { class: 'sk-rank-no', text: String(row.rank) }),
      h('span', { class: 'sk-rank-who' },
        h('span', { class: 'sk-rank-name', text: row.name }),
        // 칭호 칸 자리: 서버가 줄의 칭호 id(row.title)를 주게 되면(0010 다음 번호 파일), 여기 이름 앞에 ./title-tag.js의 titleTag(row.title)를 붙인다
        isMe ? h('span', { class: 'sk-rank-you', text: t('rank.you') }) : null,
        h('span', { class: 'sk-rank-sub', text: subText(b, row.score2, row.matches) })),
      h('span', { class: 'sk-rank-score', text: scoreText(b, row.score) }));
  }

  function paint(res) {
    el.dataset.state = res.state;
    list.replaceChildren();
    if (res.state !== 'ok' || !res.top) {
      showState(res.state === 'closed' ? 'closed' : 'offline');
      paintInfo(null);
      paintMe(null, null);
      return;
    }
    const { top, me } = res;
    paintInfo(top);
    paintMe(me, top);
    // 내 줄: 닉네임은 서버에서 겹치지 않으므로 이름으로 찾고, 이름을 모르면 등수로 찾는다
    const profile = ctx.account && ctx.account.profile;
    const myName = (profile && profile.nickname) || '';
    const mine = (row) => !!me && me.status === 'ranked' && (myName ? row.name === myName : row.rank === me.rank);
    list.append(...top.rows.map((row) => rowEl(row, top.board, mine(row))));
    showState(top.rows.length ? '' : (top.live ? 'empty' : 'emptyNoLive'));
    const mineEl = list.querySelector('.is-me');
    if (mineEl && typeof mineEl.scrollIntoView === 'function') mineEl.scrollIntoView({ block: 'nearest' });
  }

  async function load(fresh) {
    const my = ++seq;
    const ranking = ctx.account && ctx.account.ranking;
    showState('loading');
    let res;
    try {
      res = ranking ? await ranking.load(board, period, { fresh }) : { state: 'offline', top: null, me: null };
    } catch (_) {
      res = { state: 'offline', top: null, me: null };
    }
    if (my !== seq) return;   // 그 사이 다른 탭을 눌렀다
    paint(res);
  }

  function refresh() {
    ensureStyle();
    periodSeg.pick(period, false);
    boardSeg.pick(board, false);
    load(true);
  }

  return { el, refresh };
}
