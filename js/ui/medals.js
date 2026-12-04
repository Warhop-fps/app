/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기고 훈장 탭. 맨 위 '내 칭호' 칸(게임 화면처럼 '[칭호] 닉네임', 칭호 떼기, 대표 훈장 3자리와 획득 수)과
 *          훈장 무리(MEDAL_GROUPS)별 카드(그림·등급 테두리·설명·딸린 칭호·진행 막대·특별 효과, 칭호 장착·대표 훈장 걸기)를 그린다.
 *          특별 훈장 무리는 하나도 없으면 카드 대신 '운영자가 주는 특별 훈장' 안내 한 줄만 보인다.
 *          그림(assets/medals/<id>.webp)을 못 읽으면 등급 색 원에 선 아이콘을 넣은 자리로 바꾼다(medalThumb, 마이페이지도 쓴다).
 *          목록·조건·칭호 글자는 account/titles.js, 장착·대표 훈장은 account.equipTitle·setShowcase.
 */
import { h, setText } from './dom.js';
import { uiIcon } from './icons.js';
import { MEDALS, MEDAL_GROUPS, SHOWCASE_MAX, medalById, medalProgress, titleText, withTitle } from '../account/titles.js';
import { t, loc, fmtNum, getLang } from '../core/i18n.js';

/** 무기고 훈장 탭 id */
export const MEDAL_TAB = 'medal';

const en = () => getLang() === 'en';

/**
 * 훈장 그림 자리. 그림을 못 읽으면(아직 없는 그림) 등급 색 원 + 선 아이콘으로 바뀐다(is-noimg)
 * @param {object} medal titles.js의 훈장
 * @param {string} [cls] 크기 등 덧붙일 class
 */
export function medalThumb(medal, cls = '') {
  const wrap = h('span', { class: 'sk-medal-thumb' + (cls ? ' ' + cls : ''), 'data-tier': medal.tier, 'aria-hidden': 'true' });
  const img = h('img', {
    class: 'sk-medal-img', src: medal.img, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false',
    onerror: () => { img.hidden = true; wrap.classList.add('is-noimg'); }
  });
  wrap.append(img, h('span', { class: 'sk-medal-glyph' }, uiIcon('medal')));
  return wrap;
}

/** 진행 글자: 플레이 시간은 시간 단위, 나머지는 천 단위 묶음 */
export function medalProgressText(row) {
  if (row.need == null) return '';
  if (row.medal.stat === 'secondsPlayed') {
    const hours = (s) => fmtNum(Math.floor((s / 3600) * 10) / 10);
    return t('shop.medal.hours', { have: hours(row.have), need: hours(row.need) });
  }
  return t('shop.medal.progress', { have: fmtNum(row.have), need: fmtNum(row.need) });
}

/** 열린 훈장 수 */
export function earnedCount(profile) {
  return medalProgress(profile.stats, profile.honors).filter((r) => r.unlocked).length;
}

/**
 * 훈장 탭 내용. say(text) = 무기고 위 알림 줄, after() = 바꾼 뒤 무기고 전체 다시 그리기
 * → { nodes(): 탭에 붙일 요소 목록, paint(), cards: Map(id → 카드) }
 */
export function createMedalTab(ctx, { say = () => {}, after = () => {} } = {}) {
  const account = () => ctx.account;
  const profile = () => account().profile;
  const showcase = () => (profile().loadout && profile().loadout.medals) || [];
  let fullFor = '';   // 대표 자리가 가득 차서 걸지 못한 훈장(그 카드에 이유를 보인다)

  // ---------- 내 칭호 칸 ----------
  const plate = h('p', { class: 'sk-medal-nameplate' });
  const countEl = h('span', { class: 'sk-medal-count' });
  const unequipBtn = h('button', { type: 'button', class: 'sk-btn sk-btn--sm sk-btn--ghost sk-medal-unequip', text: t('shop.medal.unequip'), onclick: () => unequip() });
  const showHead = h('h4', { class: 'sk-medal-showhead' });
  const slots = Array.from({ length: SHOWCASE_MAX }, (_, i) => {
    const el = h('button', { type: 'button', class: 'sk-medal-slot', onclick: () => unpinSlot(i) });
    return { el, key: null };
  });
  const box = h('section', { class: 'sk-av-box sk-steel sk-medal-box', 'aria-label': t('shop.medal.mine') },
    h('div', { class: 'sk-av-boxtext sk-medal-boxtext' },
      h('div', { class: 'sk-medal-boxhead' }, h('h3', { class: 'sk-shop-name', text: t('shop.medal.mine') }), countEl),
      h('div', { class: 'sk-medal-platerow' }, plate, unequipBtn),
      h('p', { class: 'sk-lo-tagline', text: t('shop.medal.tip') })),
    h('div', { class: 'sk-medal-show', role: 'group', 'aria-label': t('shop.medal.aria.showcase') },
      showHead, h('div', { class: 'sk-medal-slots' }, ...slots.map((s) => s.el))));

  // ---------- 무리 머리와 카드 ----------
  const groups = MEDAL_GROUPS.map((g) => {
    const count = h('span', { class: 'sk-medal-groupcount' });
    const head = h('h3', { class: 'sk-medal-grouphead', 'data-group': g.id }, h('span', { text: loc(g, 'label') }), count);
    const hint = g.id === 'special' ? h('p', { class: 'sk-medal-hint', text: t('shop.medal.specialHint') }) : null;
    return { g, head, count, hint };
  });

  const cards = new Map();
  for (const m of MEDALS) cards.set(m.id, buildCard(m));

  function buildCard(m) {
    const state = h('span', { class: 'sk-shop-state' });
    const fill = h('span', { class: 'sk-medal-fill' });
    const progText = h('span', { class: 'sk-medal-progtext' });
    const prog = m.need != null ? h('div', { class: 'sk-medal-prog' }, h('span', { class: 'sk-medal-bar', 'aria-hidden': 'true' }, fill), progText) : null;
    const effect = m.effectText ? h('p', { class: 'sk-av-perk sk-medal-effect' + (m.special ? ' is-special' : ''), text: loc(m, 'effectText') }) : null;
    const why = h('p', { class: 'sk-shop-need sk-medal-why' });
    const equip = h('button', { type: 'button', class: 'sk-btn sk-shop-action sk-medal-equip', onclick: () => equipTitle(m) });
    const pin = h('button', { type: 'button', class: 'sk-btn sk-btn--ghost sk-medal-pin', 'aria-pressed': 'false', onclick: () => togglePin(m) });
    const actions = h('div', { class: 'sk-medal-actions' }, equip, pin);
    const el = h('article', { class: 'sk-shop-card sk-steel sk-medal-card' + (m.special ? ' is-special' : ''), 'aria-label': loc(m, 'name'), 'data-tier': m.tier, 'data-medal': m.id },
      h('header', { class: 'sk-shop-head' },
        medalThumb(m),
        h('div', { class: 'sk-shop-names' },
          h('h3', { class: 'sk-shop-name', text: loc(m, 'name') },
            h('span', { class: 'sk-medal-tier', 'data-tier': m.tier, text: t('shop.medal.tier.' + m.tier) })),
          h('p', { class: 'sk-lo-tagline', text: loc(m, 'desc') }),
          h('p', { class: 'sk-medal-title', text: t('shop.medal.titleLine', { title: titleText(m.id, en()) }) })),
        state),
      prog, effect,
      h('footer', { class: 'sk-shop-foot' }, why, actions));
    return { id: m.id, m, el, state, fill, progText, why, equip, pin, actions };
  }

  // ---------- 동작 ----------
  function equipTitle(m) {
    const r = account().equipTitle(m.id);
    say(r.ok ? t('shop.medal.equipped', { title: titleText(m.id, en()) }) : t('shop.medal.cantEquip'));
    after();
  }

  function unequip() {
    const r = account().equipTitle('');
    if (r.ok) say(t('shop.medal.removed'));
    after();
  }

  function togglePin(m) {
    const now = showcase();
    const name = loc(m, 'name');
    if (now.includes(m.id)) {
      account().setShowcase(now.filter((id) => id !== m.id));
      fullFor = '';
      say(t('shop.medal.unpinned', { name }));
    } else if (now.length >= SHOWCASE_MAX) {
      fullFor = m.id;
      say(t('shop.medal.full', { max: SHOWCASE_MAX }));
    } else {
      const r = account().setShowcase([...now, m.id]);
      fullFor = '';
      if (r && r.medals && r.medals.includes(m.id)) say(t('shop.medal.pinned', { name }));
      else say(t('shop.medal.cantEquip'));
    }
    after();
  }

  function unpinSlot(i) {
    const id = showcase()[i];
    const m = medalById(id);
    if (!m) return;
    account().setShowcase(showcase().filter((x) => x !== id));
    fullFor = '';
    say(t('shop.medal.unpinned', { name: loc(m, 'name') }));
    after();
  }

  // ---------- 그리기 ----------
  function paintSlots(list) {
    slots.forEach((s, i) => {
      const m = medalById(list[i]);
      const key = m ? m.id : '';
      if (s.key !== key) {
        s.key = key;
        if (m) s.el.replaceChildren(medalThumb(m, 'sk-medal-thumb--sm'), h('span', { class: 'sk-medal-slotname', text: loc(m, 'name') }));
        else s.el.replaceChildren(h('span', { class: 'sk-medal-slotname', text: t('shop.medal.empty') }));
      }
      s.el.classList.toggle('is-empty', !m);
      s.el.disabled = !m;
      s.el.title = m ? t('shop.medal.unpinTip', { name: loc(m, 'name') }) : '';
      s.el.setAttribute('aria-label', m ? t('shop.medal.unpinTip', { name: loc(m, 'name') }) : t('shop.medal.empty'));
    });
  }

  function paint() {
    const a = account();
    if (!a) return;
    const p = profile();
    const rows = medalProgress(p.stats, p.honors);
    const title = (p.loadout && p.loadout.title) || '';
    const list = showcase();
    const full = list.length >= SHOWCASE_MAX;
    if (!full || list.includes(fullFor)) fullFor = '';
    const earned = rows.filter((r) => r.unlocked).length;

    setText(countEl, t('shop.medal.count', { n: earned, total: MEDALS.length }));
    const nick = p.nickname || t('account.noNickname');
    setText(plate, title ? withTitle(nick, title, en()) : nick);
    plate.classList.toggle('has-title', !!title);
    plate.title = title ? '' : t('shop.medal.noTitle');
    unequipBtn.disabled = !title;
    setText(unequipBtn, title ? t('shop.medal.unequip') : t('shop.medal.noTitle'));
    setText(showHead, t('shop.medal.showcase', { n: list.length, max: SHOWCASE_MAX }));
    paintSlots(list);

    for (const gr of groups) {
      const mine = rows.filter((r) => r.medal.group === gr.g.id);
      const n = mine.filter((r) => r.unlocked).length;
      const special = gr.g.id === 'special';
      setText(gr.count, special && !n ? '' : `${n} / ${mine.length}`);
      if (gr.hint) gr.hint.hidden = n > 0;
      gr.head.classList.toggle('is-quiet', special && !n);
    }

    for (const r of rows) {
      const c = cards.get(r.medal.id);
      const on = r.unlocked;
      const equipped = on && title === c.id;
      const pinned = on && list.includes(c.id);
      // 특별 훈장은 받기 전에는 카드를 숨긴다(안내 한 줄만)
      c.el.hidden = r.medal.special && !on;
      c.el.classList.toggle('is-locked', !on);
      c.el.classList.toggle('is-owned', on);
      c.el.classList.toggle('is-equipped', equipped);
      c.el.classList.toggle('is-pinned', pinned);
      setText(c.state, equipped ? t('shop.equipped') : on ? t('shop.medal.earned') : t('shop.medal.locked'));
      c.fill.style.width = `${Math.round(r.frac * 100)}%`;
      setText(c.progText, medalProgressText(r));
      c.actions.hidden = !on;
      setText(c.equip, equipped ? t('shop.equipped') : t('shop.medal.equip'));
      c.equip.disabled = equipped;
      c.equip.classList.toggle('sk-btn--primary', on && !equipped);
      c.equip.classList.toggle('sk-btn--ghost', equipped);
      setText(c.pin, pinned ? t('shop.medal.unpin') : t('shop.medal.pin'));
      c.pin.setAttribute('aria-pressed', pinned ? 'true' : 'false');
      c.pin.classList.toggle('is-on', pinned);
      c.pin.classList.toggle('is-full', on && !pinned && full);
      c.pin.title = on && !pinned && full ? t('shop.medal.full', { max: SHOWCASE_MAX }) : '';
      setText(c.why, fullFor === c.id ? t('shop.medal.full', { max: SHOWCASE_MAX }) : '');
    }
  }

  /** 탭에 붙일 순서: 내 칭호 칸 → 무리마다 머리, (특별이면 안내), 카드 */
  function nodes() {
    const out = [box];
    for (const gr of groups) {
      out.push(gr.head);
      if (gr.hint) out.push(gr.hint);
      for (const c of cards.values()) if (c.m.group === gr.g.id) out.push(c.el);
    }
    return out;
  }

  return { nodes, paint, cards, box };
}
