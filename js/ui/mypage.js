/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 마이페이지 = 요원 기록부(OPERATOR FILE). 닉네임 변경, 포인트, 전적, 장비 3칸(상점과 같은 무기 그림, 없으면 선 아이콘), 캐릭터(초상·등급 표시·전투 분석 장비 한 줄·가진 캐릭터 고르기), 찾은 비밀 스팟,
 *          도감 탭(기본)은 만난 좀비·보스·특성을(ui/codex.js), 기록 탭은 전적과 계정 관리(이 기기의 데이터 초기화, 두 번 확인)를 보여 준다.
 *          여는 쪽이 탭을 고를 수 있다: ctx.hooks.myPageTab('codex' | 'record' | 'friends'). 메뉴의 프로필 단추는 기록 탭(받은 친구 요청이 있으면 친구 탭), 도감 단추는 도감 탭(ui/menu.js).
 *          친구 탭과 기록 탭의 친구 코드 줄은 ui/friends.js가 만든다.
 *          계정 연결 칸(account.online): 구글·카카오 계정 잇기, 다른 닉네임에 연결된 계정으로 이 기기를 바꿀지 묻기, 이 기기에서 로그아웃(두 번 확인).
 *          기록 탭의 훈장 칸: 장착한 칭호를 붙인 이름('[칭호] 닉네임')과 대표 훈장 그림(작게), 무기고 훈장 탭으로 가는 단추. 머리 줄 이름 앞에도 [칭호]가 붙는다.
 *          이벤트: mypage:back, mypage:shop { tab? }. 계정이 바뀌면 index.js가 다시 그린다.
 */
import { h, btn, setText, fmtPlayTime } from './dom.js';
import { avatarArtEl, avatarPerkText, createChoiceRow, makeScreen, paintAvatarTier, pointsBadge } from './parts.js';
import { createCodexPanel } from './codex.js';
import { createFriendsPanel } from './friends.js';
import { uiIcon, weaponGlyph } from './icons.js';
import { createNicknameField } from './nickname.js';
import { createProviderRow, onlineState, paintNote, providerLabel } from './online.js';
import { TEAM_IDS } from '../core/consts.js';
import { AVATARS, DEFAULT_AVATAR, avatarById } from '../core/avatar-defs.js';
import { t, loc, fmtNum, getLang } from '../core/i18n.js';
import { platform } from '../platform/index.js';
import { MEDALS, medalById, titleText, withTitle } from '../account/titles.js';
import { MEDAL_TAB, earnedCount, medalThumb } from './medals.js';
import { createPartyStatsPanel } from './party-stats.js';

const STAT_CELLS = [
  ['kills', t('account.statKills')], ['deaths', t('account.statDeaths')], ['kd', 'K/D'],
  ['headshots', t('account.statHeadshots')], ['halfShots', t('account.statHalfShots')], ['knifeKills', t('account.statKnifeKills')],
  ['matches', t('account.statMatches')], ['wins', t('account.statWins')], ['time', t('account.statTime')],
];
const EQUIP_SLOTS = [['primary', 1, t('account.slotPrimary')], ['secondary', 2, t('account.slotSecondary')], ['melee', 3, t('account.slotMelee')]];

const count = (n) => fmtNum(Number(n || 0));

/** 탭: 도감 | 기록 | 친구. 열 때는 기본 탭(도감)이고, 여는 쪽이 고르면(ctx.hooks.myPageTab) 그 탭으로 바꾼다 */
const TABS = Object.freeze(['codex', 'record', 'friends']);
const TAB_LABEL = Object.freeze({ codex: 'account.tabCodex', record: 'account.tabRecord', friends: 'friends.tab' });
const DEFAULT_TAB = 'codex';
/** 탭 이름 거르기: 목록에 있는 이름만 받고, 모르는 값이면 기본 탭 */
const tabOf = (id) => (TABS.includes(id) ? id : DEFAULT_TAB);

export function createMyPage(ctx) {
  const account = () => ctx.account;
  const back = () => ctx.emit('mypage:back', {});

  // ---------- 닉네임 ----------
  const nameNow = h('strong', { class: 'sk-my-name' });
  const titleNow = h('span', { class: 'sk-medal-tag', hidden: true });
  const saveBtn = h('button', { type: 'submit', class: 'sk-btn sk-btn--primary sk-my-save', disabled: true, text: t('account.save') });
  const nameNote = h('p', { class: 'sk-note' });
  const field = createNicknameField(ctx, {
    id: 'sk-my-nick',
    label: t('account.newNickname'),
    current: () => account().profile.nickname,
    onState: () => { saveBtn.disabled = !field.canSubmit; },
    onSaved: () => {
      renderName();
      field.input.focus({ preventScroll: true }); // 저장 버튼이 꺼지므로 포커스를 입력칸으로 돌린다
    },
  });
  const nameForm = h('form', { class: 'sk-my-nickform', novalidate: true, onsubmit: (e) => { e.preventDefault(); field.submit(); } },
    field.el, saveBtn);

  function renderName() {
    const a = account();
    setText(nameNow, a.profile.nickname || t('account.noNickname'));
    const title = titleText(a.profile.loadout && a.profile.loadout.title, getLang() === 'en');
    setText(titleNow, title ? `[${title}]` : '');
    titleNow.hidden = !title;
    let note = '';
    if (!a.remoteEnabled) note = t('account.offlineMode');
    else if (a.nicknamePending) note = t('account.namePending');
    setText(nameNote, note);
    nameNote.hidden = !note;
  }

  // ---------- 전적 ----------
  const statValues = new Map(STAT_CELLS.map(([key]) => [key, h('dd', { text: '0' })]));
  const statGrid = h('dl', { class: 'sk-my-stats' },
    STAT_CELLS.map(([key, label]) => h('div', { class: 'sk-my-stat' }, h('dt', { text: label }), statValues.get(key))));

  const partyStats = createPartyStatsPanel();   // 파티 기록(함께한 판, 같이 이긴 판. 이 기기에만)

  function renderStats(stats) {
    const ratio = stats.kills / Math.max(1, stats.deaths);
    const cell = { ...stats, kd: ratio.toFixed(2), time: fmtPlayTime(stats.secondsPlayed) };
    for (const [key] of STAT_CELLS) {
      const v = cell[key];
      setText(statValues.get(key), typeof v === 'number' ? count(v) : v);
    }
  }

  // ---------- 포인트 ----------
  const points = pointsBadge('sk-points--big');

  // ---------- 장비 ----------
  const equipRows = EQUIP_SLOTS.map(([key, slot, label]) => {
    const current = h('span', { class: 'sk-my-equipnow' });
    const row = createChoiceRow({ label: t('account.pickSlot', { label }), onPick: (id) => { account().equip(key, id); renderEquip(); } });
    const el = h('div', { class: 'sk-my-equiprow' },
      h('div', { class: 'sk-my-equiphead' }, h('span', { class: 'sk-field-label', text: label }), current),
      row.el);
    return { key, slot, current, row, el };
  });

  function ownedInSlot(slot) {
    const a = account();
    const list = [];
    for (const w of ctx.weapons.values()) if (w.slot === slot && (!w.zombieOnly || w.shop) && a.isOwned(w.id)) list.push(w);
    return list;
  }

  function renderEquip() {
    const loadout = account().loadout;
    for (const r of equipRows) {
      const items = ownedInSlot(r.slot).map((w) => ({ id: w.id, label: loc(w, 'short') || loc(w, 'name'), glyph: weaponGlyph(w.id, w.slot), art: w.id, title: loc(w, 'name') }));
      r.row.set(items, loadout[r.key]);
      const def = ctx.weapons.get(loadout[r.key]);
      setText(r.current, def ? loc(def, 'name') : loadout[r.key]);
    }
  }

  // ---------- 캐릭터 ----------
  const avArt = avatarArtEl(AVATARS[0], 'sk-av-art--my');
  const avName = h('b', { class: 'sk-my-avname' });
  // 등급 표시(정예·특수·코인 전용)와 전투 분석 장비 한 줄: 지금 캐릭터에 있을 때만 보인다(상점 카드와 같은 글자)
  const avTier = h('span', { class: 'sk-av-tier', hidden: true });
  const avPerk = h('p', { class: 'sk-av-perk', hidden: true });
  const avDesc = h('p', { class: 'sk-my-avdesc' });
  const avRow = createChoiceRow({
    label: t('account.pickAvatar'), cls: 'sk-my-avchoices',
    onPick: (id) => { const a = account(); if (typeof a.equipAvatar === 'function') a.equipAvatar(id); renderAvatar(); }
  });
  const avShopBtn = btn(t('account.avatarShop'), () => ctx.emit('mypage:shop', { tab: 'avatar' }), 'sk-btn--sm');

  function renderAvatar() {
    const a = account();
    const now = avatarById(a.loadout && a.loadout.avatar) || avatarById(DEFAULT_AVATAR);
    setText(avName, loc(now, 'name'));
    paintAvatarTier(avTier, now);
    setText(avDesc, loc(now, 'desc'));
    const perk = avatarPerkText(now);
    setText(avPerk, perk);
    avPerk.hidden = !perk;
    avArt.paint(ctx.avatarArt, TEAM_IDS[0], now);
    avRow.set(AVATARS.filter((x) => a.isOwned(x.id)).map((x) => ({ id: x.id, label: loc(x, 'name'), title: loc(x, 'name') })), now.id);
  }

  // ---------- 훈장과 칭호 ----------
  const medalPlate = h('p', { class: 'sk-medal-nameplate' });
  const medalCount = h('span', { class: 'sk-medal-count' });
  const medalRow = h('div', { class: 'sk-my-medalrow' });
  const medalShopBtn = btn(t('account.medalShop'), () => ctx.emit('mypage:shop', { tab: MEDAL_TAB }), 'sk-btn--sm');
  let medalKey = null;

  function renderMedals() {
    const p = account().profile;
    const title = (p.loadout && p.loadout.title) || '';
    const nick = p.nickname || t('account.noNickname');
    setText(medalPlate, withTitle(nick, title, getLang() === 'en'));
    medalPlate.classList.toggle('has-title', !!title);
    setText(medalCount, t('account.medalCount', { n: earnedCount(p), total: MEDALS.length }));
    const list = ((p.loadout && p.loadout.medals) || []).map(medalById).filter(Boolean);
    const key = list.map((m) => m.id).join(',');
    if (key === medalKey) return;
    medalKey = key;
    medalRow.replaceChildren(...(list.length
      ? list.map((m) => h('span', { class: 'sk-my-medal', title: loc(m, 'name') }, medalThumb(m, 'sk-medal-thumb--sm'), h('span', { class: 'sk-my-medalname', text: loc(m, 'name') })))
      : [h('p', { class: 'sk-set-hint', text: t('account.noShowcase') })]));
  }

  // ---------- 비밀 스팟 ----------
  const secretsTitle = h('h2', { class: 'sk-panel-title' });
  const secretsBox = h('div', { class: 'sk-my-secrets' });

  /** 맵 데이터에 적힌 비밀 스팟 수(맵 데이터를 아직 받지 않았으면 목록표의 수). 모르면 null. 이스터 에그(egg: true)는 기록되지 않으므로 세지 않는다(game/world.js) */
  function secretTotal(mapId) {
    const data = ctx.mapData && Object.prototype.hasOwnProperty.call(ctx.mapData, mapId) ? ctx.mapData[mapId] : null;
    if (data && Array.isArray(data.secrets)) return data.secrets.filter((s) => !(s && s.egg)).length;
    return ctx.secretCounts && Object.prototype.hasOwnProperty.call(ctx.secretCounts, mapId) ? ctx.secretCounts[mapId] : null;
  }

  function secretRow(mapId, found) {
    const map = ctx.maps.get(mapId);
    const names = Object.values(found).map((s) => s.name).filter(Boolean);
    const total = secretTotal(mapId);
    const n = Object.keys(found).length;
    return h('div', { class: 'sk-my-secret' + (n ? ' is-found' : '') },
      h('div', { class: 'sk-my-secrethead' },
        h('b', { text: map ? loc(map, 'name') : mapId }),
        h('span', { class: 'sk-my-secretcount', text: total != null ? `${n} / ${total}` : t('account.secretCount', { n }) })),
      names.length ? h('p', { class: 'sk-my-secretnames', text: names.join(', ') }) : null);
  }

  function renderSecrets(secrets) {
    const known = [...ctx.maps.keys()].filter((id) => !ctx.maps.get(id).test && (secrets[id] || secretTotal(id)));
    const lost = Object.keys(secrets).filter((id) => !ctx.maps.has(id));
    const ids = [...known, ...lost];
    const found = ids.reduce((sum, id) => sum + Object.keys(secrets[id] || {}).length, 0);
    setText(secretsTitle, t('account.secretsFound', { n: found }));
    secretsBox.replaceChildren(...ids.map((id) => secretRow(id, secrets[id] || {})));
    if (!found) {
      secretsBox.prepend(h('p', { class: 'sk-set-hint', text: t('account.secretsHint') }));
    }
  }

  // ---------- 좀비 물량 막기 도감 ----------
  const codexPanel = createCodexPanel();
  const codexContent = h('div', { id: 'sk-my-panel-codex', role: 'tabpanel', 'aria-labelledby': 'sk-my-tab-codex' }, codexPanel.el);
  // 친구 탭(ui/friends.js). 게스트 안내의 [계정 연결하러 가기]는 기록 탭의 계정 연결 칸으로
  const friendsPanel = createFriendsPanel(ctx, { onLink: () => { showTab('record'); if (typeof linkPanel.scrollIntoView === 'function') linkPanel.scrollIntoView({ block: 'nearest' }); } });
  const tabButtons = TABS.map((id) => h('button', {
    id: `sk-my-tab-${id}`, type: 'button', class: 'sk-tab', role: 'tab', 'aria-controls': `sk-my-panel-${id}`,
    onclick: () => showTab(id),
  }, t(TAB_LABEL[id]), id === 'friends' ? friendsPanel.badge : null));
  /** 탭을 보인다. 모르는 이름이면 기본 탭(tabOf) */
  function showTab(want) {
    const id = tabOf(want);
    codexContent.hidden = id !== 'codex';
    recordContent.hidden = id !== 'record';
    friendsPanel.el.hidden = id !== 'friends';
    if (id === 'friends') friendsPanel.onShow(); else friendsPanel.onHide();
    for (let i = 0; i < TABS.length; i++) {
      const selected = TABS[i] === id;
      tabButtons[i].classList.toggle('is-on', selected);
      tabButtons[i].setAttribute('aria-selected', String(selected));
      tabButtons[i].tabIndex = selected ? 0 : -1;
    }
  }
  const tabBar = h('div', {
    class: 'sk-tabs', role: 'tablist', 'aria-label': t('account.title'),
    onkeydown: (e) => {
      const i = tabButtons.indexOf(e.target);
      if (i < 0) return;
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1
        : e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i - 1 + TABS.length) % TABS.length : -1;
      if (next < 0) return;
      e.preventDefault();
      showTab(TABS[next]);
      tabButtons[next].focus();
    },
  }, tabButtons);

  // ---------- 초기화 ----------
  const resetText = h('p', { class: 'sk-confirm-text' });
  const resetCancel = btn(t('account.cancel'), () => closeReset(true), 'sk-btn--ghost');
  const resetYes = btn(t('account.resetYes'), () => {
    closeReset(false);
    account().resetLocal();
    back();
  }, 'sk-btn--danger');
  const resetBox = h('div', { class: 'sk-confirm sk-my-resetbox', hidden: true, role: 'alertdialog', 'aria-label': t('account.resetConfirm') },
    resetText, h('div', { class: 'sk-row' }, resetYes, resetCancel));
  const resetBtn = btn(t('account.resetBtn'), openReset, 'sk-btn--danger sk-my-resetbtn');

  function openReset() {
    setText(resetText, account().remoteEnabled
      ? t('account.resetTextRemote')
      : t('account.resetTextLocal'));
    resetBox.hidden = false;
    resetBtn.hidden = true;
    resetCancel.focus({ preventScroll: true });
  }

  function closeReset(refocus) {
    resetBox.hidden = true;
    resetBtn.hidden = false;
    if (refocus) resetBtn.focus({ preventScroll: true });
  }

  // ---------- 계정 연결 (account.online) ----------
  const online = () => account().online;
  const linkState = h('p', { class: 'sk-my-linkstate' });
  // 포털(CrazyGames) 안에서는 바깥 로그인(구글·카카오)을 쓰지 않는다: 연결 줄을 만들지 않고 칸을 숨긴다. 기기 토큰 계정은 그대로 쓴다
  const linkRow = platform.isPortal ? null : createProviderRow('sk-row sk-my-linkrow', (id) => online().startLogin(id));
  const linkNote = h('p', { class: 'sk-nick-status sk-my-linknote', role: 'status', hidden: true });
  const switchText = h('p', { class: 'sk-confirm-text' });
  const switchYes = btn(t('account.switch'), () => online().confirmSwitch(), 'sk-btn--primary');
  const switchNo = btn(t('account.keep'), () => online().cancelSwitch(), 'sk-btn--ghost');
  const switchBox = h('div', { class: 'sk-confirm sk-my-switch', hidden: true, role: 'alertdialog', 'aria-label': t('account.switchLabel') },
    switchText, h('div', { class: 'sk-row' }, switchYes, switchNo));
  const logoutText = h('p', { class: 'sk-confirm-text', text: t('account.logoutText') });
  const logoutNo = btn(t('account.cancel'), () => closeLogout(true), 'sk-btn--ghost');
  const logoutYes = btn(t('account.logoutYes'), () => { closeLogout(false); online().logout(); }, 'sk-btn--danger');
  const logoutBox = h('div', { class: 'sk-confirm', hidden: true, role: 'alertdialog', 'aria-label': t('account.logoutConfirm') },
    logoutText, h('div', { class: 'sk-row' }, logoutYes, logoutNo));
  const logoutBtn = btn(t('account.logoutBtn'), openLogout, 'sk-btn--danger sk-btn--sm sk-my-logout');
  const linkPanel = h('section', { class: 'sk-panel sk-steel sk-my-link', hidden: true },
    h('h2', { class: 'sk-panel-title' }, uiIcon('lock'), t('account.linkTitle')), linkState, linkRow && linkRow.el, switchBox, logoutBtn, logoutBox, linkNote);

  function openLogout() {
    logoutBox.hidden = false;
    logoutBtn.hidden = true;
    logoutNo.focus({ preventScroll: true });
  }

  function closeLogout(refocus) {
    logoutBox.hidden = true;
    renderLink();
    if (refocus && !logoutBtn.hidden) logoutBtn.focus({ preventScroll: true });
  }

  function renderLink() {
    const a = account();
    const s = onlineState(ctx);
    if (!s || s.status === 'off' || !linkRow) { linkPanel.hidden = true; return; }
    linkPanel.hidden = false;
    const registered = a.hasNickname() && !a.nicknamePending && a.remoteEnabled;
    const names = s.linked.map((id) => providerLabel(s, id)).join(', ');
    let text;
    if (s.status === 'checking') text = t('account.linkChecking');
    else if (s.status === 'error') text = t('account.linkError');
    else if (!registered) text = t('account.linkNeedName');
    else if (s.linked.length) text = t('account.linkedWith', { names });
    else text = t('account.linkNone');
    setText(linkState, text);
    const ready = s.status === 'ready' && registered;
    linkRow.paint(ready ? s.providers.filter((p) => !s.linked.includes(p.id)).map((p) => ({ id: p.id, label: t('account.linkProvider', { name: p.name }) })) : [], { disabled: !!s.busy });
    // 다른 닉네임에 연결된 계정으로 로그인했다: 이 기기를 바꿀지 묻는다
    const sw = s.pending && s.pending.kind === 'switch' ? s.pending : null;
    switchBox.hidden = !sw;
    if (sw) {
      const keep = s.linked.length ? t('account.switchKeepLinked') : t('account.switchKeepLost');
      setText(switchText, t('account.switchText', { provider: sw.providerName, name: sw.name, current: a.profile.nickname, keep }));
      setText(switchYes, t('account.switchTo', { name: sw.name }));
      switchYes.disabled = switchNo.disabled = !!s.busy;
    }
    logoutBtn.hidden = !ready || !s.linked.length || !logoutBox.hidden;
    logoutBtn.disabled = !!s.busy;
    if (!ready || !s.linked.length) logoutBox.hidden = true;
    paintNote(linkNote, s, { kinds: ['login', 'logout'] });
  }

  // ---------- 화면 ----------
  const backBtn = btn([uiIcon('back'), h('span', { text: t('account.menu') })], back, 'sk-btn--ghost', { 'aria-label': t('account.toMenu') });
  const shopBtn = btn(t('account.toShop'), () => ctx.emit('mypage:shop', {}), 'sk-btn--sm');

  const recordContent = h('div', { class: 'sk-my-grid', id: 'sk-my-panel-record', role: 'tabpanel', 'aria-labelledby': 'sk-my-tab-record' },
        h('div', { class: 'sk-my-col' },
          h('section', { class: 'sk-panel sk-steel' },
            h('h2', { class: 'sk-panel-title' }, uiIcon('user'), t('account.panelName')), nameForm, nameNote, friendsPanel.codeRow),
          h('section', { class: 'sk-panel sk-steel sk-my-medals' },
            h('div', { class: 'sk-my-panelhead' },
              h('h2', { class: 'sk-panel-title' }, uiIcon('medal'), t('account.panelMedals'), medalCount), medalShopBtn),
            medalPlate, medalRow),
          h('section', { class: 'sk-panel sk-steel' },
            h('div', { class: 'sk-my-panelhead' },
              h('h2', { class: 'sk-panel-title' }, uiIcon('armory'), t('account.panelGear')), shopBtn),
            equipRows.map((r) => r.el)),
          h('section', { class: 'sk-panel sk-steel sk-my-avatar' },
            h('div', { class: 'sk-my-panelhead' },
              h('h2', { class: 'sk-panel-title' }, uiIcon('helmet'), t('account.panelAvatar')), avShopBtn),
            h('div', { class: 'sk-my-avnow' }, avArt.el, h('div', { class: 'sk-my-avtext' }, h('div', { class: 'sk-my-avhead' }, avName, avTier), avDesc, avPerk)),
            avRow.el)),
        h('div', { class: 'sk-my-col' },
          linkPanel,
          h('section', { class: 'sk-panel sk-steel' },
            h('h2', { class: 'sk-panel-title' }, uiIcon('target'), t('account.panelStats')), statGrid),
          partyStats.el,
          h('section', { class: 'sk-panel sk-steel' }, secretsTitle, secretsBox),
          h('section', { class: 'sk-panel sk-steel' },
            h('h2', { class: 'sk-panel-title' }, uiIcon('alert'), t('account.panelData')), resetBtn, resetBox)));

  const el = h('section', { class: 'sk-screen sk-page sk-mypage', hidden: true, tabindex: '-1', 'aria-label': t('account.title') },
    h('div', { class: 'sk-page-inner' },
      h('header', { class: 'sk-bar' },
        backBtn,
        h('div', { class: 'sk-bar-title' },
          h('h1', { class: 'sk-h1 sk-stencil', text: t('account.title') }),
          h('p', { class: 'sk-bar-sub' }, h('span', { text: t('account.currentName') }), titleNow, nameNow)),
        points.el),
      tabBar, codexContent, recordContent, friendsPanel.el));

  // 입력칸에서 친 키는 index.js가 전파를 막으므로 캡처 단계에서 듣는다. 게이트가 위에 떠 있으면(inert) 무시한다.
  ctx.listen(window, 'keydown', (e) => {
    if (e.key !== 'Escape' || !screen.visible || el.inert) return;
    e.preventDefault();
    if (!logoutBox.hidden) closeLogout(true);
    else if (resetBox.hidden) back();
    else closeReset(true);
  }, true);

  function render(p, { first }) {
    const a = account();
    if (!a) return;
    const { profile } = a;
    renderName();
    points.set(profile.points);
    renderStats(profile.stats);
    partyStats.render(profile);
    renderEquip();
    renderAvatar();
    renderMedals();
    renderSecrets(profile.secrets);
    codexPanel.render(a.codex);
    renderLink();
    friendsPanel.render();
    // 저장이 끝난 뒤나 입력 중에는 건드리지 않는다. 다른 탭이나 서버가 닉네임을 바꿨을 때만 따라간다.
    if (first || (field.state === 'same' && field.value() !== profile.nickname)) field.reset(profile.nickname);
  }

  const screen = makeScreen(el, {
    render,
    onShow: () => { showTab(DEFAULT_TAB); backBtn.focus({ preventScroll: true }); },
    onHide: () => { field.stop(); closeReset(false); logoutBox.hidden = true; friendsPanel.onHide(); },
    onDispose: () => field.dispose(),
  });
  // 여는 쪽이 탭을 고른다: 메뉴의 프로필 단추는 마이페이지를 연 바로 뒤 이것을 불러 기록 탭으로 바꾼다(ui/menu.js).
  // 떠 있을 때만 바꾸므로 마이페이지가 열리지 않았으면 아무 일도 없다. 탭 이름은 tabOf가 거른다
  ctx.hooks.myPageTab = (id) => { if (screen.visible) showTab(id); };
  return screen;
}
