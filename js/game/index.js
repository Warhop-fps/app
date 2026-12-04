/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: game 플러그인. UI, World(무기·FX·오디오), 연습장 봇전, 멀티 세션, 계정(닉네임 게이트·마이페이지·상점)을 한곳에서 엮는다.
 */
/**
 * main.js가 부팅 때 install(ctx)를 부른다(CORE_API 3절). provides로 core 임시 총·기본 메뉴·기본 HUD를 끈다.
 *   - UI: createUI(ctx.ui.root, { settings, account, maps }). 앱에 하나. 메뉴는 core 'menu' 화면에 맞춰 띄운다.
 *   - 마이페이지·상점은 core 화면이 아니라 메뉴 안의 UI 페이지다. core 화면은 'menu' 그대로다.
 *   - 닉네임 게이트: 메뉴 위에 뜨는 UI 오버레이. ?autoplay=1은 게이트를 건너뛰고, ?sandbox=는 메뉴로 돌아올 때까지 미룬다.
 *   - World: createWorld({ ctx, ui }). 연습장과 멀티가 같은 것을 쓴다(./WORLD_API.md).
 *   - 연습장: core 'sandbox' 화면을 practice.js로 바꿔 등록한다(?sandbox=<mapId>도 그대로 동작).
 *   - 멀티: 멀티플레이를 처음 누를 때 ./session.js를 불러 createSession({ ctx, ui, world, settings, bus })를 만든다.
 *     메뉴 좀비 물량 막기의 '같이 하기'도 같은 길로 로비를 열고, 로비가 준비되면 곧바로 공개 좀비 방을 만든다(open({ create })).
 *   - 전체 공지: 부팅 때 ../net/notice.js를 불러 운영자 공지를 받고 ui.notice로 화면 맨 위에 띄운다(중계 서버를 쓸 때만).
 */
import { createUI } from '../ui/index.js';
import { takeSpectateLink } from './spectate-link.js';
import { WEAPONS } from '../weapons/defs.js';
import { createAvatarPortraits } from '../engine/avatars.js';
import { operatorPortraitUrl } from '../engine/operator-portraits.js';
import { prefetchPaint } from '../engine/operator-model.js';
import { setPaintEnabled, setPaintMaxSize } from '../engine/operator-paint.js';
import { setOperatorTexMaxSize } from '../engine/operator-tex.js';
import { createWorld, setWorldContext } from './world.js';
import { createPractice, createPracticeSetup } from './practice.js';
import { ownsWeapon } from './modes.js';
import { wirePlatform } from '../platform/wire.js';
import { t } from '../core/i18n.js';
import { createPrep } from './prep.js';
import { afterBoot } from '../core/boot-gate.js';
import { loadOperators } from '../engine/operator-model.js';
import { ARMS_MODEL, WEAPON_MODELS, hasWeaponModel, loadArmsModel, loadWeaponModel } from '../weapons/models.js';

const SCREEN_LABEL = { lobby: t('common.screenLobby'), room: t('common.screenRoom'), match: t('common.screenMatch'), results: t('common.screenResults') };

/** 오류·안내 알림 */
function createToast(ui) {
  const el = document.createElement('div');
  el.className = 'sk-game-toast';
  el.setAttribute('role', 'alert');
  el.hidden = true;
  ui.el.append(el);
  let timer = 0;
  el.addEventListener('click', () => { el.hidden = true; });
  return {
    notify(text, ms = 5000) {
      el.textContent = String(text || '');
      el.hidden = !text;
      clearTimeout(timer);
      if (text) timer = setTimeout(() => { el.hidden = true; }, ms);
    },
    dispose() { clearTimeout(timer); },
  };
}

/**
 * core 화면 상태가 세션을 따라가게(lobby/room/match/results) 얇은 화면을 등록한다.
 * 'match'에서만 캔버스 클릭 → 포인터 잠금 → 조작(main.js GAME_SCREENS)이 켜진다. 맵·액터는 세션이 world로 다룬다.
 */
function registerSessionScreens(ctx) {
  return ['lobby', 'room', 'match', 'results'].map((name) => ctx.registerScreen(name, {
    enter() {
      if (name === 'match') { ctx.input.setEnabled(ctx.input.locked || !!(ctx.flags && ctx.flags.autoplay)); return; }
      ctx.input.exitLock();
      ctx.input.setEnabled(false);
    },
  }));
}

/** 멀티 세션. 멀티플레이를 누를 때 만들고, 로비에서 메뉴로 나오면 정리한다(연습장과 UI 이벤트가 섞이지 않게). */
function createMultiFlow({ ctx, ui, world, bus }) {
  let sessionP = null;

  function close() {
    const p = sessionP;
    sessionP = null;
    if (p) p.then((s) => { try { if (s && s.dispose) s.dispose(); } catch (err) { /* ignore */ } }, () => {});
  }

  function load() {
    if (!sessionP) {
      sessionP = import('./session.js').then(async (mod) => {
        const make = mod.createSession || mod.default;
        if (typeof make !== 'function') throw new Error('session.js에 createSession이 없어요'); // i18n-ok: 개발자용 오류(아래 catch가 일반 안내로 바꾼다)
        const s = await make({ ctx, ui, world, settings: ctx.settings, bus, playerName: ctx.session.name, setScreens: true });
        if (s && typeof s.on === 'function') {
          s.on('exit', () => { close(); ctx.setScreen('menu'); });
          s.on('error', (e) => console.warn('[game] session', e && e.where, e && e.error));
        }
        return s;
      });
      sessionP.catch(() => { sessionP = null; });
    }
    return sessionP;
  }

  /** opts는 세션 open에 그대로 간다. opts.create = 로비가 준비되면 바로 만들 방(메뉴 좀비 '같이 하기'는 { mode: 'zombie' }) */
  async function open(opts) {
    // 오프라인 때 정한 닉네임을 서버에 다시 등록한다. 거절되면 게이트가 다시 열리므로 입장을 멈춘다.
    const claim = await ctx.account.retryNickname();
    if (!claim.ok) return;
    try {
      const s = await load();
      if (s && typeof s.open === 'function') await s.open({ name: ctx.session.name, ...opts });
      else await ctx.setScreen('lobby');
    } catch (err) {
      console.warn('[game] 멀티플레이를 열 수 없어요', err);
      close();
      ui.update('menu', { multiDisabled: t('common.multiUnavailable') });
    }
  }

  /**
   * 운영자 몰래 관전 탭(#spectate=…, ./spectate-link.js): 닉네임 확인 없이 그 방에 숨은 관전자로 붙는다.
   * req = { hub, ticket, op? }를 그대로 세션에 넘긴다. op(&op=1)면 세션이 운영자 명령 콘솔도 켠다
   */
  async function spectate(req) {
    try {
      const s = await load();
      if (s && typeof s.spectate === 'function') await s.spectate(req);
    } catch (err) {
      console.warn('[game] 관전을 열 수 없어요', err);
      close();
      ui.update('menu', { multiDisabled: t('common.multiUnavailable') });
    }
  }

  return { open, close, spectate };
}

/**
 * 전체 공지 받기(net/notice.js). 중계 서버를 쓰고 공지 공개 열쇠(SKALA_CONFIG.notice.key)가 있을 때만 켠다.
 * 게임의 로비·방 연결과 별개로 로비 허브에 연결 하나를 열어 두므로 메뉴·연습장·경기 어디에 있든 공지를 받는다.
 * 모듈을 못 받거나 연결이 안 돼도 게임은 그대로 돈다.
 */
function createNotices({ ui }) {
  const cfg = globalThis.SKALA_CONFIG || {};
  const relay = cfg.relay && typeof cfg.relay.url === 'string' ? cfg.relay.url.trim() : '';
  const key = cfg.notice && typeof cfg.notice.key === 'string' ? cfg.notice.key.trim() : '';
  let feed = null, disposed = false;
  if (cfg.transport === 'relay' && relay && key) {
    import('../net/notice.js').then((mod) => {
      if (disposed) return;
      feed = mod.createNoticeFeed({
        url: relay,
        publicKey: key,
        onShow: (n) => ui.notice.show(n),
        onHide: (id) => ui.notice.hide(id),
      });
      feed.start();
    }).catch((err) => console.warn('[game] 전체 공지를 받을 수 없어요', err));
  }
  return {
    state: () => (feed ? feed.state() : { started: false, connected: false, shown: 0, current: null }),
    dispose() { disposed = true; if (feed) feed.dispose(); feed = null; },
  };
}

/** 닉네임 게이트를 언제 열지 정한다. 닫는 일은 게이트가 계정 변경을 보고 스스로 한다. */
function createGateControl({ ctx, ui }) {
  let conflict = null;
  let bootSandbox = !!ctx.flags.sandbox;   // ?sandbox=로 바로 들어간 경우 메뉴로 돌아올 때까지 미룬다

  function allowed() {
    return !ctx.flags.autoplay && !bootSandbox && ctx.screen === 'menu';
  }

  function sync() {
    if (ui.isVisible('nickname')) {
      ui.update('nickname', { conflict });
    } else if (ui.nicknameNeeded() && allowed()) {
      ui.show('nickname', { conflict });
    }
  }

  return {
    sync,
    leftSandbox() { bootSandbox = false; },
    onConflict(e) {
      conflict = e || null;
      sync();
    },
  };
}

export async function install(ctx) {
  const { bus, account } = ctx;
  // 운영 콘솔이 연 몰래 관전 탭이면 주소 조각을 먼저 읽고 지운다(아래에서 메뉴를 띄운 뒤 그 방으로 간다)
  const watchReq = takeSpectateLink();
  setWorldContext(ctx);
  const ui = createUI(ctx.ui.root, { settings: ctx.settings, account, maps: ctx.maps });
  // 무기 표 전부를 등록한다: HUD(슬롯·탄약 칸)와 무기 고르기 카드가 id로 이름·아이콘을 찾는다.
  // 좀비 물량 막기 전용 무기(기관총·유탄 발사기·바주카포, zombieOnly)는 상점·마이페이지·빠른 교체 줄이 스스로 거른다(ui/shop.js·mypage.js·loadout.js). shop이 붙은 공기총·말뚝건은 판다
  ui.setWeapons(WEAPONS);
  // 상점·마이페이지·친구 목록 캐릭터 초상: 대원 콘셉트 그림에서 오린 초상(assets/ui/operators/, tools/portraits/cut.py)이 있으면 그것을 쓴다(빠르고 실사풍).
  // 목록에 없는 대원(새 대원 등)만 같은 대원 모델을 게임 렌더러로 캐릭터 × 팀마다 한 번 그려 둔다(처음 보여 줄 때).
  // 모델을 받기 전에는 아이콘을 보이고, 받으면 다시 연결해 열려 있는 화면도 초상으로 바꾼다
  const portraits = ctx.renderer && ctx.renderer.three ? createAvatarPortraits(ctx.renderer.three) : null;
  const art = (id, team, kind) => operatorPortraitUrl(id, team, kind) || (portraits ? portraits.get(id, team) : null);
  ui.setAvatarArt(art);
  if (portraits) {
    // 상점 이모트 미리 보기: 내 캐릭터가 그 이모트를 하는 모습을 같은 모델로 그린다
    if (typeof ui.setEmoteStage === 'function') ui.setEmoteStage((canvas, id, team, emote, dt) => portraits.stage(canvas, id, team, emote, dt));
    portraits.ready.then(() => ui.setAvatarArt(art), () => { /* 모델 오류는 맵 불러오기가 화면에 알린다 */ });
    // 덧칠 무늬를 받으면 그 대원의 초상을 다시 그린다(열려 있는 상점·마이페이지도 바뀐다)
    portraits.onChange(() => ui.setAvatarArt(art));
  }
  // 대원 덧칠 무늬(2048² webp, 대원마다 한 장): 부팅 때 모두 받지 않는다. 대원이 처음 보일 때 받고(operator-model.js paintMaterialOf),
  // 내 캐릭터 것만 메뉴를 누를 수 있게 된 뒤 미리 받는다(prefetchMyPaint). 품질 '낮음'(설정 또는 휴대폰 자동 시작)이면 새로 받지 않는다.
  // 자동 품질이 프레임 때문에 내려가도 켜 둔다(경기 중에 대원마다 칠이 달라지지 않게)
  // 휴대폰(터치)은 무늬를 1024²로 줄여 올린다(GPU 메모리 대원마다 약 22 MB → 5.5 MB). 품질을 '높음'으로 고른 PC는 원본 2048²
  function applyPaintQuality(q) {
    setPaintMaxSize(q === 'high' || !(ctx.flags && ctx.flags.touch) ? 2048 : 1024);
    setPaintEnabled(q !== 'low');
    // 몸 무늬 세 장(살·옷·머리카락)은 품질과 상관없이 받는다(머리카락이 무늬에 있다). 휴대폰과 '낮음'은 1024²로 줄여 올린다
    setOperatorTexMaxSize(q === 'low' || (ctx.flags && ctx.flags.touch && q !== 'high') ? 1024 : 2048);
  }
  applyPaintQuality(ctx.renderer && ctx.renderer.quality);
  let paintPrefetchOn = false;
  function prefetchMyPaint() {
    if (!paintPrefetchOn) return;
    const lo = account && account.loadout;
    try { prefetchPaint(lo && lo.avatar); } catch (err) { /* 무늬는 꾸밈이다: 못 받아도 정점색으로 그린다 */ }
  }
  // 작전 지휘소 배경: 휴게소 맵의 전투 장면을 전용 렌더러로 되풀이한다(마지막 생존자 = 메뉴의 data-avatar).
  // 맵·모델을 만들고 GPU로 그리는 일이 무거워서, 메뉴 버튼을 먼저 누를 수 있게 한 뒤 브라우저가 한가할 때(최대 STAGE_IDLE_MS 기다림) 시작한다.
  // 그동안은 어두운 무대, 준비되면 캔버스가 흐려지며 나타난다. 탭이 숨겨져 있으면 보일 때까지 미룬다
  const STAGE_DELAY_MS = 600, STAGE_IDLE_MS = 2000;
  let stageBattle = null, stageGone = false, stageStarted = false;
  function whenIdle(fn) {
    const go = () => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: STAGE_IDLE_MS }) : setTimeout(fn, 0));
    const later = () => setTimeout(go, STAGE_DELAY_MS);
    if (typeof document !== 'undefined' && document.hidden) {
      const onVis = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', onVis); later(); } };
      document.addEventListener('visibilitychange', onVis);
    } else later();
  }
  function startStageBattle() {
    if (stageStarted || !ctx.renderer || typeof ui.operatorStage !== 'function') return;
    stageStarted = true;
    requestAnimationFrame(() => whenIdle(() => {
      if (stageGone) return;
      import('./lobby-battle.js')
        .then((m) => m.createLobbyBattle({ container: ui.operatorStage(), settings: ctx.settings, preferLow: !!(ctx.flags && ctx.flags.touch), team: 'owner' }))
        .then((b) => { if (stageGone) b.stop(); else stageBattle = b; },
          (err) => console.warn('[lobby-battle] 배경 장면을 띄우지 못해 빈 무대를 그대로 둔다', err && err.message));
    }));
  }
  const world = await createWorld({ ctx, ui });
  // 경기 준비물(맵 데이터·대원·팔·내 장비 무기 모형): 첫 화면 뒤에 받고, 대기실 준비 버튼은 다 받은 뒤에 누를 수 있다(game/prep.js, ui/room.js)
  const prep = createPrep({
    maps: ctx.maps,
    loaders: {
      operators: loadOperators,
      arms: loadArmsModel,
      armsBytes: (ARMS_MODEL && ARMS_MODEL.bytes) || 1,
      weapon: loadWeaponModel,
      hasWeapon: hasWeaponModel,
      weaponBytes: (id) => (WEAPON_MODELS[id] && WEAPON_MODELS[id].bytes) || 1,
    },
  });
  ui.setPrep(prep);
  const equipped = () => {
    const lo = account && account.loadout;
    return lo ? ['primary', 'secondary', 'melee', 'grenade'].map((k) => lo[k]).filter((id) => typeof id === 'string') : [];
  };
  afterBoot(() => { prep.background({ weapons: equipped() }).catch((err) => console.warn('[prep]', err)); });
  const practice = createPractice({ ctx, world, ui });
  // 시험용(&debug=1에서만): window.__skalafps.practice.run 으로 연습장 판 상태(배틀로얄 royale 등)를 읽는다
  if (ctx.flags && ctx.flags.debug) ctx.practice = practice;
  const toast = createToast(ui);
  const gate = createGateControl({ ctx, ui });
  const multi = createMultiFlow({ ctx, ui, world, bus });
  const notices = createNotices({ ui });
  const offs = [...registerSessionScreens(ctx)];
  // 포털: 실제 조작 중일 때만 gameplayStart, 광고 중 소리·입력 정지, SDK 음소거 우선(platform/wire.js)
  offs.push(wirePlatform({ ctx, ui, world }));
  offs.push(() => prep.dispose());

  /* ---------- 연습장 ---------- */
  offs.push(ctx.registerScreen('sandbox', {
    enter: (params) => practice.enter(params || {}),
    exit: () => practice.exit(),
  }));
  const setup = createPracticeSetup({
    ui, maps: ctx.maps, account: () => ctx.account,
    localTestOpen: () => ctx.localTestOpen,
    onStart: (o) => { ctx.setScreen('sandbox', o); },
  });
  offs.push(bus.on('devtools:visibility', () => setup.refreshDifficulty()));

  /* ---------- 메뉴 ---------- */
  function showMenu() {
    ui.show('menu', { name: ctx.session.name });
    gate.sync();
    takeAccountNotice();   // 돌아온 결제·로그인 결과가 남아 있으면 지금 보여 준다
    startStageBattle();
    if (!paintPrefetchOn) { paintPrefetchOn = true; whenIdle(prefetchMyPaint); }
  }
  function onScreenChange(e) {
    if (!e || e.to !== 'menu') return;
    if (e.from === 'sandbox') gate.leftSandbox();
    showMenu();
  }
  /** opts.mode: 'zombie'면 좀비 물량 막기를, 'jump'면 점프맵을 고른 채로 연다(메뉴의 좀비 물량 막기 버튼 · menu:jump) */
  function openPracticeSetup(opts) {
    multi.close();
    setup.open(opts && opts.mode ? { mode: opts.mode } : undefined);
  }

  /* ---------- 마이페이지 · 상점 (메뉴 안의 UI 페이지) ---------- */
  let shopReturn = 'menu';
  function openShop(from, tab) {
    shopReturn = from;
    ui.show('shop', { tab: tab || null });
  }
  function leaveShop() {
    if (typeof world.stopEmotePreview === 'function') world.stopEmotePreview();
    if (shopReturn === 'mypage') ui.show('mypage');
    else showMenu();
  }

  /* ---------- 계정 ---------- */
  function onAccountChange() {
    ui.refreshAccount();
    gate.sync();
  }
  /**
   * 로그인·테스트 결제를 마치고 돌아온 결과(account.online). 짧게 알리고 결과를 볼 화면(상점 코인 탭·마이페이지)을 연다.
   * 메뉴가 아니면(부팅 중·경기 중) 가져가지 않고 남겨 두었다가 메뉴로 올 때(showMenu) 보여 준다.
   * 닉네임 게이트가 떠 있으면 게이트가 결과를 보여 주므로 화면을 바꾸지 않는다.
   */
  function takeAccountNotice() {
    const online = account && account.online;
    if (!online || typeof online.takeNotice !== 'function' || ctx.screen !== 'menu') return;
    const n = online.takeNotice();
    if (!n || !n.text) return;
    toast.notify(n.text, 7000);
    if (ui.isVisible('nickname')) return;
    if (n.open === 'shop') openShop('menu', n.tab || null);
    else if (n.open === 'mypage') ui.show('mypage');
  }
  /** 로드아웃 화면의 보조·근접 빠른 교체. 이미 스폰한 뒤에도 바로 적용한다. */
  function equipFromLoadout(e) {
    // 좀비 물량 막기의 교체 창(free)은 계정 장비는 그대로 두고 손에 든 장비만 바꾼다. 상점에서 사지 않은 무기는 받지 않는다(modes.js ownsWeapon)
    if (e && e.free) { if (ownsWeapon(account.profile.owned, e.id)) world.setLocalLoadout(e.id); return; }
    if (e && account.equip(e.slot, e.id).ok) world.setLocalLoadout(e.id);
  }

  offs.push(
    bus.on('screen:change', onScreenChange),
    bus.on('account:change', onAccountChange),
    bus.on('account:change', prefetchMyPaint),   // 로그인·장착으로 내 캐릭터가 바뀌면 그 무늬를 받는다(메뉴가 뜬 뒤에만)
    // 설정 초기화(key '*')도 품질을 바꾼다
    bus.on('settings:change', (e) => { if (e && (e.key === 'quality' || e.key === '*')) applyPaintQuality(e.key === '*' ? e.settings && e.settings.quality : e.value); }),
    bus.on('account:nickname-conflict', (e) => gate.onConflict(e)),
    bus.on('account:notice', takeAccountNotice),
    bus.on('app:error', (e) => toast.notify((e && e.message) || t('common.error'))),
    bus.on('fullscreen:denied', (e) => { if (e && e.notify) toast.notify(t('common.fullscreenDenied')); }),
    bus.on('map:error', (e) => toast.notify(t('common.mapLoadFailed', { detail: (e && (e.message || e.id)) || '' }))),
    bus.on('screen:unavailable', (e) => toast.notify(t('common.screenNotReady', { screen: SCREEN_LABEL[e && e.name] || (e && e.name) || '' }))),
    ui.on('menu:sandbox', () => openPracticeSetup()),
    ui.on('menu:zombie', () => openPracticeSetup({ mode: 'zombie' })),
    // 점프맵을 고른 채로 작전 브리핑을 연다(메뉴에 전용 버튼을 두면 이 이벤트를 내면 된다. 지금은 브리핑의 모드에서 고른다)
    ui.on('menu:jump', () => openPracticeSetup({ mode: 'jump' })),
    // 메뉴 좀비 '같이 하기': 로비를 열고 곧바로 공개 좀비 방을 만들어 대기실로 간다
    ui.on('menu:zombieRoom', () => multi.open({ create: { mode: 'zombie' } })),
    ui.on('menu:multi', () => multi.open()),
    ui.on('menu:mypage', () => ui.show('mypage')),
    ui.on('menu:shop', () => openShop('menu')),
    ui.on('mypage:back', showMenu),
    ui.on('mypage:shop', (e) => openShop('mypage', e && e.tab)),
    ui.on('shop:back', leaveShop),
    ui.on('shop:preview', (e) => { if (e && e.id && typeof world.previewEmote === 'function') world.previewEmote(e.id); }),
    ui.on('loadout:equip', equipFromLoadout),
    ui.on('ui:sound', (e) => { if (e && e.name && world.sound) world.sound(e.name); }),
  );
  if (ctx.screen === 'menu') showMenu();
  if (watchReq) multi.spectate(watchReq);

  return {
    provides: ['weapons', 'menu', 'hud'],
    ui, world, practice, notices,
    dispose() {
      offs.forEach((o) => { try { o(); } catch (err) { /* ignore */ } });
      offs.length = 0;
      notices.dispose();
      toast.dispose();
      setup.dispose();
      stageGone = true;
      if (stageBattle) { stageBattle.stop(); stageBattle = null; }
      if (portraits) portraits.dispose();
      if (practice.active) { try { practice.exit(); } catch (err) { /* ignore */ } }
      multi.close();
      world.dispose();
      ui.dispose();
    },
  };
}

export default install;
