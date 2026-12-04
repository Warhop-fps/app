/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 좀비 물량 막기의 화면 쪽 진행. 방장 스냅샷(혼자면 이 탭의 시뮬레이션)을 World·HUD 띠·카드 화면에 옮기고,
 *          내 카드 효과(무기 배율·이동·관통·탄 채우기·처치 탄약·광란·탄약 제조)를 내 무기에 건다. 연습장(혼자)과 멀티(방장·손님)가 같이 쓴다.
 *          무기는 1스테이지가 시작되기 전 준비 시간에만 N으로 모든 무기 중에서 고른다(World 교체 창의 free 모드). 바닥 보급품에 닿으면 방장에게
 *          줍기를 청하고, 방장이 확정한 'loot' 이벤트를 받으면 탄창을 내 무기에 넣는다(구급 상자 체력·보물 상자 증강은 방장이 준다).
 *          팀 레벨이 오르거나 보물 상자를 주우면 증강 제안이 오고(멀티는 고르는 동안 무적·20초 뒤 무작위), 좀비를 맞히면 피해 숫자를 띄운다.
 *          방장이 잰 밀려남(좀비에게 맞음)을 내 몸에 한 번 걸고, 멀티에서는 쓰러진 동료 옆에서 F(E·휴대폰 살리기 버튼)를 누르는 동안 방장에게 살리기를 청한다.
 */
import { computePerks, playerPerks, perkSummary, cardById, TIERS } from './cards.js';
import { HORDE, HORDE_DIFFICULTY, LOOT_TYPES, isChest, fmtClock, hordeAmmo, autoRevives } from './rules.js';
import { zombieHitDamage, nadeDamage } from './damage.js';
import { randomHordeLoadout } from './random-loadout.js';
import { WEAPONS } from '../../weapons/defs.js';
import { SKILL_NAMES, skillKindOf, HAZARD_KINDS, bossById } from './bosses.js';
import { ZF } from './wire.js';
import { t, loc } from '../../core/i18n.js';
import { pickableWeapons } from '../modes.js';
import { defaultOwned } from '../../account/economy.js';

const FRENZY_MAX = 300;          // 광란 최대 겹 수
const FRENZY_IDLE_MS = 5000;     // 광란: 총으로 좀비를 이만큼 못 맞히면 그때부터 겹이 줄어든다(맞히면 다시 이만큼 기다린다)
const FRENZY_DECAY_PER_S = 30;   // 줄어들기 시작하면 초당 이만큼 겹이 빠진다(300겹이 10초 만에 다 빠진다)

/**
 * 광란의 지금 겹 수. f = { n: 마지막으로 맞혔을 때의 겹 수, at: 그 시각 }. 맞힌 뒤 FRENZY_IDLE_MS가 지나면 초당 FRENZY_DECAY_PER_S겹씩 준다
 */
export function frenzyStacks(f, now) {
  if (!f || !(f.n > 0)) return 0;
  const idle = Math.max(0, now - f.at - FRENZY_IDLE_MS);
  return Math.max(0, Math.min(FRENZY_MAX, f.n) - Math.floor((idle * FRENZY_DECAY_PER_S) / 1000));
}
const REVIVE_SEND_MS = 300;      // 살리기를 누르고 있는 동안 방장에게 다시 알리는 간격(방장은 reviveKeepMs 동안 소식이 없으면 끊는다)
const REVIVE_KEEP_M = 0.5;       // 살리던 동료는 reviveTouchM보다 이만큼 멀어져도 이어 간다(경계에서 켜졌다 꺼졌다 하지 않게)
const CODEX_FLUSH_MS = 5000;     // 도감에 모은 것을 이 간격으로 보낸다(저장소 쓰기를 줄인다. 판이 끝나거나 닫을 때는 바로)
/** 보스 이름은 이 화면의 말로(방장이 보낸 이름은 방장의 말이다) */
const bossName = (b) => { const d = b && bossById(b.id || b.boss); return d ? d.name : (b && b.name) || t('horde.bossFallback'); };
const HAZARD_LABEL = Object.freeze({
  [HAZARD_KINDS.acid]: 'acid', [HAZARD_KINDS.fire]: 'fire', [HAZARD_KINDS.web]: 'web',
  [HAZARD_KINDS.frost]: 'frost', [HAZARD_KINDS.shock]: 'shock', [HAZARD_KINDS.gas]: 'gas'
});

/**
 * 카드 능력치 → 무기 배율(arsenal.setMods). rush = 탄약 폭주 중(탄이 줄지 않고 연사 2배).
 * frost = 빙결 장판 디버프 중(무기 교체 시간 ×HORDE.frostSwapTime, 공격 속도 ×HORDE.frostAttack: 총의 연사·볼트·점사와 칼질 모두)
 */
export function modsFromPerks(k, frenzyStacks = 0, rush = false, frost = false) {
  // 재장전 시간 −reloadCut(0.5 = 절반, 1 = 거의 즉시). 탄은 그대로 줄고 가진 탄만큼만 쏜다
  const cut = Math.min(1, Math.max(0, k.reloadCut || 0));
  return {
    mag: 1 + k.mag, fire: (1 + k.fireRate) * (1 + (k.frenzy || 0) * Math.min(FRENZY_MAX, frenzyStacks)) * (rush ? 2 : 1) * (frost ? HORDE.frostAttack : 1),
    reload: Math.max(0.3, 1 + k.reload) / Math.max(0.02, 1 - cut),
    draw: (1 + k.draw) / (frost ? HORDE.frostSwapTime : 1), spread: Math.max(0.2, 1 - k.spread), recoil: Math.max(0.2, 1 - k.recoil),
    reserve: HORDE.reserveMul * (1 + k.reserve), finiteMags: HORDE.premiumReserveMags, nades: Math.round(k.nades), thrift: rush ? 1 : k.thrift,
    // 보조무기 마스터: 보조무기만 연사 2배 · 탄창 2배
    sideFire: k.sideMaster > 0 ? 2 : 1, sideMag: k.sideMaster > 0 ? 2 : 1,
    // 근력팔: 던진 뒤 딜레이 ×(1 − throwCut), 최소 10%
    throwRecover: Math.max(0.1, 1 - (k.throwCut || 0))
  };
}

/** 발밑 장판 → [아이콘, 이름, 피해가 있는가]. 장판 안에서는 회복이 절반이 되고, 피해가 있는 장판은 0.5초마다 피해를 준다(director healPlayer·stepHazards, bosses.js의 dps) */
const FIELD_STATUS = Object.freeze({
  acid: ['☣️', t('horde.field.acid'), true], fire: ['🌋', t('horde.field.fire'), true], web: ['🕸️', t('horde.field.web'), false], frost: ['🧊', t('horde.field.frost'), true], shock: ['⚡', t('horde.field.shock'), true],
  gas: ['☁️', t('horde.field.gas'), true]
});
/** 빙결 장판 디버프 설명 조각: '무기 교체 시간 +200%, 공격 속도 −50%'(HORDE.frostSwapTime·frostAttack에서 읽는다) */
const frostFx = () => t('horde.st.fx.frost', { swap: Math.round((HORDE.frostSwapTime - 1) * 100), atk: Math.round((1 - HORDE.frostAttack) * 100) });

/** 이 스테이지에 쓰러지면 다음 스테이지에 자동 부활하지 않는가(director nextStage와 같은 rules.js autoRevives: 이지 늘 부활, 노말 HORDE.noAutoReviveStage부터 안 함, 하드 늘 안 함) */
export const noAutoRevive = (stage, difficulty) => !autoRevives((Number(stage) || 0) + 1, difficulty);

/**
 * 내 버프·디버프 목록. HUD 체력 칸 위 줄(ui.hud.set({ status }))과 ESC 일시정지의 '버프·디버프'(details.status)가 같이 쓴다.
 * 모두 실제 값에서 읽고, 없는 타이머는 만들지 않는다. name은 짧은 이름, desc는 마우스를 올리면 보이는 자세한 설명(수치 포함).
 * @param {object} o
 * @param {object} o.me        스냅샷의 내 행(applyHordeSnapshot): alive·invuln·invulnMs·offer·shield·hp·maxHp·burnMs·noHealMs
 * @param {number} [o.stage]   지금 스테이지(자동 부활 없음)
 * @param {string} [o.difficulty] 난이도(자동 부활 없음: 이지는 없고, 하드는 처음부터)
 * @param {boolean} [o.solo]   혼자 하기(쓰러지면 바로 끝이라 '자동 부활 없음'을 보이지 않는다)
 * @param {number} [o.since]   그 스냅샷 뒤 흐른 ms(남은 시간을 줄인다)
 * @param {object} [o.perks]   내 능력치(computePerks): frenzy·lastStand·secondChance
 * @param {{ n: number, at: number }} [o.frenzy] 광란(마지막으로 맞혔을 때의 겹 수와 그 시각, o.now와 같은 시계). frenzyStacks로 지금 겹 수를 센다
 * @param {number} [o.now]
 * @param {{ slowMs, slowMul, stunMs, grabbed }} [o.local]  World.hordeLocalStatus(): 내 화면의 느려짐·기절·좀비 몸에 붙잡힘
 * @param {boolean} [o.grabStun]    지금 기절이 사슬꾼 그랩에 끌려온 것인가('grabbed' 이벤트와 같이 온 기절)
 * @param {boolean} [o.secondReady] 두 번째 기회를 이번 스테이지에 아직 쓰지 않았는가
 * @param {{ kind, leftMs }} [o.field] 발밑 장판(그 장판의 남은 시간)
 * @param {{ dmg, everyMs }} [o.poison] 중독(하드 핵심 연구원이 살아 있는 동안, bosses.js poison)
 * @returns {{ id, kind: 'buff'|'debuff', icon, name, desc, stacks?, value?, leftMs?, totalMs? }[]} 버프 먼저, 그다음 디버프.
 *          쓰러져 있으면 '자동 부활 없음'만(일시정지 목록용. HUD는 쓰러지면 줄을 숨긴다)
 */
export function hordeStatusList(o) {
  const me = o && o.me;
  if (!me) return [];
  const out = [];
  const noRevive = !o.solo && noAutoRevive(o.stage, o.difficulty) ? {
    id: 'noRevive', kind: 'debuff', icon: '⚰️', name: t('horde.st.noRevive'),
    desc: o.difficulty === 'hard'
      ? t('horde.st.noReviveDescHard', { secs: Math.round(HORDE.reviveHoldMs / 1000) })
      : t('horde.st.noReviveDesc', { stage: HORDE.noAutoReviveStage, secs: Math.round(HORDE.reviveHoldMs / 1000) })
  } : null;
  if (!me.alive) return noRevive ? [noRevive] : out;
  const since = Math.max(0, Number(o.since) || 0);
  const k = o.perks || {};
  const now = Number(o.now) || 0;
  const left = (ms) => Math.max(0, (Number(ms) || 0) - since);
  // 버프
  if (me.invuln) {
    const picking = Array.isArray(me.offer) && me.offer.length > 0;
    const ms = picking ? 0 : left(me.invulnMs);
    if (picking) out.push({ id: 'invuln', kind: 'buff', icon: '🛡', name: t('horde.st.invuln'), desc: t('horde.st.invulnPickDesc') });
    else if (ms > 0) out.push({ id: 'invuln', kind: 'buff', icon: '🛡', name: t('horde.st.invuln'), desc: t('horde.st.invulnDesc'), leftMs: ms });
  }
  if (me.shield > 0) {
    const n = Math.round(me.shield);
    out.push({ id: 'shield', kind: 'buff', icon: '💠', name: t('horde.st.shield'), desc: t('horde.st.shieldDesc', { n }), value: n });
  }
  const fzN = frenzyStacks(o.frenzy, now);
  const rushMs = Math.max(0, Number(o.rushMs) || 0);
  if (rushMs > 0) out.push({ id: 'rush', kind: 'buff', icon: '🔥', name: t('horde.st.rush'), desc: t('horde.st.rushDesc'), leftMs: rushMs });
  if (fzN > 0) {
    // 남은 시간: 기다리는 5초 + 남은 겹이 다 빠지는 시간(한 번 더 맞히면 다시 늘어난다)
    const f = o.frenzy, perStack = 1000 / FRENZY_DECAY_PER_S;
    const totalMs = FRENZY_IDLE_MS + Math.min(FRENZY_MAX, f.n) * perStack;
    const leftMs = Math.max(0, f.at + totalMs - now);
    const per = (k.frenzy || 0) * 100;
    out.push({
      id: 'frenzy', kind: 'buff', icon: '🌀', name: t('horde.st.frenzy'), stacks: fzN, leftMs, totalMs,
      desc: t('horde.st.frenzyDesc', { idle: FRENZY_IDLE_MS / 1000, rate: FRENZY_DECAY_PER_S, max: FRENZY_MAX, per: +per.toFixed(2), n: fzN, total: +(per * fzN).toFixed(1) })
    });
  }
  if (o.secondReady && (k.secondChance || 0) > 0) out.push({ id: 'second', kind: 'buff', icon: '🪽', name: t('horde.st.second'), desc: t('horde.st.secondDesc') });
  if ((k.lastStand || 0) > 0 && me.hp / Math.max(1, me.maxHp) <= 0.35) out.push({ id: 'lastStand', kind: 'buff', icon: '💢', name: t('horde.st.lastStand'), desc: t('horde.st.lastStandDesc', { pct: Math.round(k.lastStand * 100) }) });
  // 디버프
  const burn = left(me.burnMs);
  if (burn > 0) out.push({ id: 'burn', kind: 'debuff', icon: '🔥', name: t('horde.st.burn'), desc: t('horde.st.burnDesc'), leftMs: burn });
  const curse = left(me.noHealMs);
  if (curse > 0) out.push({ id: 'noHeal', kind: 'debuff', icon: '🧪', name: t('horde.st.curse'), desc: t('horde.st.curseDesc'), leftMs: curse });
  if (o.poison) out.push({ id: 'poison', kind: 'debuff', icon: '🤢', name: t('horde.st.poison'), desc: t('horde.st.poisonDesc', { dmg: o.poison.dmg, secs: Math.round(o.poison.everyMs / 1000) }) });
  const L = o.local;
  if (L && L.stunMs > 0) {
    out.push(o.grabStun
      ? { id: 'stun', kind: 'debuff', icon: '🪝', name: t('horde.st.chainStun'), desc: t('horde.st.chainStunDesc'), leftMs: L.stunMs }
      : { id: 'stun', kind: 'debuff', icon: '💫', name: t('horde.st.stun'), desc: t('horde.st.stunDesc'), leftMs: L.stunMs });
  }
  if (L && L.slowMs > 0) out.push({ id: 'slow', kind: 'debuff', icon: '❄️', name: t('horde.st.slow'), desc: t('horde.st.slowDesc', { pct: Math.round((1 - (Number(L.slowMul) || 1)) * 100) }), leftMs: L.slowMs });
  if (L && L.grabbed) out.push({ id: 'grab', kind: 'debuff', icon: '✋', name: t('horde.st.grab'), desc: t('horde.st.grabDesc', { pct: Math.round((1 - HORDE.grabSlow) * 100) }) });
  // 하드 장판 디버프: 장판을 벗어나도 남은 시간 동안 이어진다(종류마다 하나). 같은 종류를 밟고 있으면 '발밑 장판' 줄은 이것으로 갈음한다
  const lingering = new Set();
  for (const fd of Array.isArray(me.fields) ? me.fields : []) {
    const name = HAZARD_LABEL[fd.kind], s = name && FIELD_STATUS[name];
    const ms = left(fd.leftMs);
    if (!s || ms <= 0) continue;
    lingering.add(name);
    const tick = fd.dps * 0.5 * (1 - Math.min(0.9, Math.max(0, k.fieldGuard || 0)));   // 방호 장화만큼 줄인 0.5초 피해(director fieldDmgMul과 같다)
    const effects = [fd.dps > 0 ? t('horde.st.fx.dmg', { n: +tick.toFixed(1) }) : '', fd.slow > 0 ? t('horde.st.fx.slow', { pct: Math.round(fd.slow * 100) }) : '', name === 'frost' ? frostFx() : '', t('horde.st.fx.heal')].filter(Boolean).join(', ');
    out.push({ id: 'linger:' + name, kind: 'debuff', icon: s[0], name: s[1], desc: t('horde.st.fieldLingerDesc', { name: s[1], effects }), leftMs: ms, totalMs: HORDE_DIFFICULTY.hard.fieldLingerMs });
  }
  const f = o.field && !lingering.has(o.field.kind) && FIELD_STATUS[o.field.kind];
  if (f) {
    const ms = Math.max(0, Number(o.field.leftMs) || 0);
    const desc = o.field.kind === 'frost' ? t('horde.st.fieldFrostDesc', { name: f[1], frost: frostFx() }) : t(f[2] ? 'horde.st.fieldDmgDesc' : 'horde.st.fieldDesc', { name: f[1] });
    out.push({ id: 'field', kind: 'debuff', icon: f[0], name: f[1], desc, ...(ms > 0 ? { leftMs: ms } : {}) });
  }
  if (noRevive) out.push(noRevive);
  return out;
}

/**
 * @param {object} o
 * @param {object} o.world, o.ui
 * @param {string} o.meId
 * @param {() => string} [o.myName]
 * @param {() => string} [o.loadout]    내 주무기(스폰할 때)
 * @param {() => string[] | null} [o.owned]   계정이 가진 무기 id(상점에서 산 것과 기본 지급). 무기 고르기 창은 이것만 보인다. 없으면 기본 지급 무기만
 * @param {{ pick(id), reroll(), loot?(id), revive?(id, on) }} o.actions   카드 고르기·보급품 줍기·동료 살리기(멀티만)를 방장에게(혼자면 시뮬레이션에) 보낸다
 * @param {object} [o.input]           engine/input.js(살리기: state.interact·state.use, touchMode)
 * @param {(view) => void} [o.onOver]     전멸 뒤 결과 화면을 띄울 때
 * @param {(id, spawn) => void} [o.onActorSpawn]   다른 사람이 일어났을 때(세션이 아바타를 세운다)
 * @param {(id) => void} [o.onActorDown]
 * @param {(line) => void} [o.onFeed]     카드·보스 소식(채팅 줄)
 * @param {boolean} [o.solo]
 * @param {(delta) => void} [o.onCodex]   도감에 더할 것 { z|b|c|u: { [id]: 더할 수 } }(account.noteCodex). 몇 초마다 모아서, 판이 끝날 때와 닫을 때 한 번 더
 * @param {() => boolean} [o.hardUnlocked]   이 기기에 하드 난이도가 이미 열렸는지(사신을 잡았을 때 처음 열리는 것만 알린다)
 */
export function createHordeClient(o) {
  const { world, ui } = o;
  const meId = String(o.meId);
  const W = (name, ...a) => { const f = world && world[name]; if (typeof f === 'function') { try { return f.apply(world, a); } catch (e) { console.error('[horde]', name, e); } } return undefined; };
  const nameOf = (id) => { const p = last && last.players.find((x) => x.id === id); return p ? p.name : ''; };
  let last = null;
  let tintShown = null;   // 화면 덮개(HUD tint): 중독 보스가 살아 있으면 'poison'
  let dfxShown = '';      // 화면 가장자리 디버프 효과(HUD debuffFx)로 지금 켜 둔 종류들(쉼표로 이은 글자)
  /** 이 스냅샷에 살아 있는 중독 보스의 중독 값(bosses.js poison) 또는 null */
  const poisonOf = (v) => { const b = v && v.phase !== 'over' ? (v.bosses || []).find((x) => x.def && x.def.poison) : null; return b ? b.def.poison : null; };
  let phase = null, stage = 0, ammoStage = 0, overAt = 0, overShown = false;
  let randomStage = 0;
  let cardsSig = '', appliedCards = 0, perks = computePerks([]), maxHp = HORDE.baseHp;
  let myKills = 0, myHp = null, myAlive = false, spawnedOnce = false;
  let frenzy = { n: 0, at: 0 };    // 광란: 마지막으로 맞혔을 때의 겹 수와 그 시각(frenzyStacks)
  let frenzyOn = 0;                // 무기에 걸어 둔 광란 겹 수(줄어들면 다시 건다)
  let rushEnd = 0, rushOn = false; // 탄약 폭주(증강)가 끝나는 때(performance.now)와 무기에 걸어 두었는가
  let frostOn = false;             // 빙결 장판 디버프를 무기에 걸어 두었는가(교체 시간 ×3, 공격 속도 −50%)
  let swordUlt = false;            // 어느 검사의 검 공중 연타로 내 몸이 묶여 있는가(이벤트를 놓쳐도 스냅샷으로 맞춘다)
  let swordUltCd = 0;              // 지난 스냅샷의 공중 연타 재사용 대기(ms). 0이 되는 순간 준비 알림
  let ammoAcc = 0, hudAt = 0, timeBase = null, timeAt = 0;
  let endlessAnnounced = false;
  const killSeen = new Set();
  // 도감: 이 판에서 이미 알린 것(z·b·c + id), 아직 보내지 않은 몫, 마지막으로 보낸 때, 지난 스냅샷의 내 카드 수
  const codexSeen = new Set();
  let codexDelta = null, codexAt = 0;
  const codexCards = new Map();
  let pickSent = null;             // 보낸 카드(방장 확인을 기다리는 동안 다시 보내지 않는다)
  let pickSentAt = 0;
  let cardsUiSig = '';
  let disposed = false;
  let myShot = { id: 0, n: 0 };    // 관통: 같은 발로 몇 번째 좀비를 맞혔나(피해 숫자 계산)
  let swapTicket = false;          // 무기 교체권으로 연 교체 창(한 번 바꾸면 닫는다)
  const perkCache = new Map();     // 사람 id → { sig, perks } (남의 수류탄 폭발 반경)
  const lootPending = new Map();   // 줍기를 청한 보급품 번호 → 보낸 시각(확정 전에는 화면에서 감춘다)
  const lootDone = new Set();      // 효과를 넣은 'loot' 이벤트(같은 이벤트가 스냅샷마다 다시 와도 한 번만)
  const LOOT_RESEND_MS = 900, LOOT_HIDE_MS = 1500;
  let lastKnockSeq = null;         // 마지막으로 받은 밀려남 번호(같은 밀려남이 스냅샷마다 다시 와도 한 번만)
  // 살리기(멀티만): 방장에게 'on'을 보내고 있는 동료 id와 보낸 시각, World 안내 줄에 마지막으로 넘긴 값
  const canRevive = !o.solo && !!(o.actions && typeof o.actions.revive === 'function');
  let reviveId = null, reviveSentAt = 0, interactSig = '';
  // 쓰러져 기어 다니는 동안 관전하기·관전 취소(E·휴대폰 버튼): 지난 프레임에 그 키가 눌려 있었는가(누른 순간에만 바꾼다)
  let watchKeyWas = false;
  // 버프·디버프 줄: 두 번째 기회를 쓴 스테이지, 마지막 기절·그랩 시각(그랩과 같이 온 기절은 그랩으로 보인다), 발밑 장판 행(hud()가 잰다)
  let secondUsedStage = -1, stunAt = -Infinity, grabbedAt = -Infinity, fieldHaz = null;
  // 디버프 알림: 걸린 디버프 종류 → 마지막으로 걸려 있던 시각(1.5초 넘게 풀렸다가 다시 걸려야 다시 알린다, noteDebuffs)
  const debuffSeen = new Map();
  // 무적 알림: 알린(또는 다른 알림이 대신 알린) 무적이 끝나는 시각(performance.now). 이보다 0.5초 넘게 늘어날 때만 'n초간 무적입니다'
  let invulnEnd = -Infinity;

  /**
   * 좀비 물량 막기의 무기 고르기 창(World openSwap free): 상점에서 산(가진) 무기만. 상점에서 팔지 않는 좀비 전용 기관총은 누구나(modes.js ownsWeapon).
   * 1스테이지가 시작되기 전 준비 시간에만 연다
   */
  function swapProps() {
    // 좀비 전용 주무기(기관총)도 이 목록에만 든다(다른 모드의 pickableWeapons에는 나오지 않는다)
    const weapons = pickableWeapons('classic', (o.owned && o.owned()) || defaultOwned(), true);
    // 카드의 '탄' 칸은 이 모드의 탄(예비 3배, 프리미엄 총도 탄창 2개 × 3)으로 보여 준다
    const ammo = Object.fromEntries(weapons.map((id) => { const a = hordeAmmo(WEAPONS[id]); return [id, a ? `${a.mag}/${a.reserve}` : '']; }));
    return {
      free: true, weapons, ammo, ruleset: 'classic', title: t('horde.swap.title'),
      foot: t('horde.swap.foot'),
      note: t('horde.swap.note'), prompt: true
    };
  }

  /** 다른 사람의 능력치(카드가 바뀔 때만 다시 계산) */
  function perksOf(id) {
    if (String(id) === meId) return perks;
    const p = last && last.players.find((x) => x.id === String(id));
    if (!p) return null;
    const sig = p.cards.join(',') + '|' + (p.ttl || '');
    const c = perkCache.get(p.id);
    if (c && c.sig === sig) return c.perks;
    const k = playerPerks(p.cards, p.ttl);   // 칭호 보너스까지(방장 director와 같은 계산)
    perkCache.set(p.id, { sig, perks: k });
    return k;
  }

  function applyPerks() {
    W('setHordePerks', {
      mods: modsFromPerks(perks, frenzyOn, rushOn, frostOn), speed: 1 + perks.move, maxSpeed: 1 + perks.maxSpeed, jump: 1 + perks.jump,
      pierce: perks.pierce, maxHp, nadeMulti: Math.round(perks.nadeMulti || 0), guard: perks.guard || 0,
      // 수류탄 폭발 반경은 던진 사람의 증강을 따른다(방장 화면이 남의 수류탄 피해도 잰다)
      nadeRadiusOf: (owner) => { const k = perksOf(owner); return 1 + ((k && k.nadeRadius) || 0); },
      // C4 수류탄(좀비에 붙는다)과 검기 거리. 남의 칼질에도 검기를 그리려고 다른 사람의 검기 거리도 넘긴다
      sticky: perks.stickyNade > 0, waveRange: perks.wave || 0, autoAim: perks.autoAim > 0, sideOnly: perks.sideMaster > 0,
      waveRangeOf: (owner) => ((perksOf(owner) || {}).wave || 0)
    });
  }

  /**
   * 내가 나온다. revive(동료가 F로 살림)면 쓰러질 때 들고 있던 무기·탄·수류탄을 그대로 쓴다
   * (이 모드는 탄이 스테이지 사이에 채워지지 않는다. 살리기가 탄약 보급이 되지 않게). 다음 스테이지에 일어날 때는 예전처럼 새 탄
   */
  function spawnMe(sp, revive = false) {
    const spawn = sp && Number.isFinite(sp.x) ? sp : null;
    if (!spawn) return;
    // 배율(예비 탄 3배·카드)을 먼저 걸어야 스폰할 때 채우는 탄이 이 모드의 양이 된다
    applyPerks();
    W('spawnLocal', { id: meId, name: o.myName ? o.myName() : undefined, team: 'owner', spawn, loadout: o.loadout ? o.loadout() : undefined, ...(revive ? { keepArsenal: true } : {}) });
    myAlive = true;
    spawnedOnce = true;
    applyPerks();
    if (revive) return;
    randomStage = 0;
    // 무기는 1스테이지가 시작되기 전에만 고른다(쓰러졌다 일어날 때는 고른 무기 그대로)
    if (phase == null || phase === 'prep') W('openSwap', swapProps());
    // 카드로 바뀐 주·보조무기는 다음 스테이지에 일어나도 유지한다(나중에 고른 카드가 우선).
    const cards = last ? ((last.players.find((p) => p.id === meId) || {}).cards || []) : [];
    const primary = primaryOf(cards), side = sidearmOf(cards), melee = meleeOf(cards);
    if (primary) W('equipHordePrimary', primary);
    if (side) W('equipSidearm', side);
    if (melee) W('equipHordeMelee', melee);
  }

  function centerFor(ev) {
    const H = ui && ui.hud;
    if (!H) return;
    if (ev.phase === 'prep') {
      H.center(t('horde.modeName'), 2600, { sub: t('horde.c.prepSub', { secs: Math.round((ev.ms || 0) / 1000) }), tone: 'warn' });
    } else if (ev.phase === 'wave' && !ev.resumed) {
      const bosses = Array.isArray(ev.bosses) ? ev.bosses : [];
      const secs = Math.round((ev.stageMs || HORDE.stageMs) / 1000);
      H.center(t('horde.c.stage', { n: ev.stage }), 2000, { sub: bosses.length ? t('horde.c.bossSub', { list: bosses.map((b) => `${b.icon || ''} ${bossName(b)}`).join(', ') }) : t('horde.c.waveSub', { secs, n: ev.count || 0 }), tone: bosses.length ? 'charterer' : undefined });
      W('sound', 'horde_wave');
    }
  }

  function onEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    const H = ui && ui.hud;
    switch (ev.type) {
      case 'phase':
        phase = ev.phase; stage = ev.stage | 0; centerFor(ev);
        if (ev.phase === 'over' && ui && ui.isVisible('cards')) ui.hide('cards');
        // 무기는 준비 시간에만 바꾼다. 1스테이지가 시작되면 교체 창을 닫는다(무기 교체권으로 연 창은 한 번 바꿀 때까지 둔다)
        if (ev.phase === 'over' || (ev.phase !== 'prep' && !swapTicket)) { swapTicket = false; W('closeSwap'); }
        break;
      case 'levelUp':
        if (H) H.banner({ icon: '⭐', title: t('horde.c.levelUp', { lv: ev.level }), sub: (ev.ups | 0) > 1 ? t('horde.c.pickN', { n: ev.ups }) : t('horde.c.pickOne') });
        W('sound', 'horde_clear');
        break;
      case 'offer':
        if (String(ev.id) === meId) { pickSent = null; W('sound', 'card_shuffle'); }
        break;
      case 'clear':
        if (H) H.callout(t('horde.c.clear', { xp: ev.bonus | 0 }));
        break;
      case 'timeup':
        if (H) H.callout(t('horde.c.timeup', { n: ev.left | 0 }));
        break;
      case 'decoyDown':
        if (H && String(ev.owner) === meId) H.callout(t('horde.c.decoyDown'));
        break;
      case 'spawn':
        if (String(ev.id) === meId) { if (!ev.keep) spawnMe(ev.spawn, !!ev.revive); }
        else if (o.onActorSpawn) o.onActorSpawn(String(ev.id), ev.spawn);
        break;
      case 'down':
        if (String(ev.id) === meId) {
          // 멀티는 쓰러져도 기어 다닐 수 있다(동료에게 가서 살려 달라고). 혼자 하기는 쓰러지면 끝이다
          if (myAlive) { myAlive = false; W('killLocal', { crawl: canRevive }); }
          // 자동 부활은 난이도를 따른다(이지 늘, 노말 30스테이지 전까지, 하드 안 함)
          const mine = last && last.players.find((p) => p.id === meId);
          const mustRevive = noAutoRevive(ev.stage | 0, last && last.difficulty);
          const sub = canRevive && mine && mine.down
            ? mustRevive ? t('horde.c.downMust', { secs: Math.round(HORDE.reviveHoldMs / 1000) })
              : t('horde.c.downCan', { secs: Math.round(HORDE.reviveHoldMs / 1000) })
            : mustRevive ? t('horde.c.downMustNear') : t('horde.c.downNext');
          if (H) H.center(t('horde.c.down'), 2200, { sub, tone: 'warn' });
        } else { if (o.onActorDown) o.onActorDown(String(ev.id)); if (H) H.callout(t('horde.c.mateDown', { name: nameOf(String(ev.id)) || t('horde.mate') })); }
        break;
      case 'revive': {
        // 동료가 F를 눌러 쓰러진 사람을 그 자리에서 일으켰다(멀티). 일어난 사람의 스폰은 같은 메시지의 'spawn'이 한다
        const id = String(ev.id), by = String(ev.by);
        const name = nameOf(id) || t('horde.mate'), byName = nameOf(by) || t('horde.mate');
        if (id === meId) { invulnEnd = performance.now() + HORDE.reviveInvulnMs; if (H) H.center(t('horde.c.revived'), 1800, { sub: t('horde.c.revivedSub', { name: byName, secs: Math.round(HORDE.reviveInvulnMs / 1000) }), tone: 'warn' }); }
        else if (by === meId) { if (H) H.callout(t('horde.c.iRevived', { name })); }
        else if (H) H.callout(t('horde.c.revivedBy', { by: byName, name }));
        if (o.onFeed) o.onFeed(t('horde.c.revivedBy', { by: byName, name }));
        break;
      }
      case 'knock': if (String(ev.id) === meId) W('pushLocal', ev.v); break;
      // 느려짐: 하드 장판 디버프는 밟고 있는 동안 1초마다 다시 건다(refresh). 알림은 처음 걸릴 때만, 장판 디버프(src 'field')는 장판 알림(noteDebuffs)이 대신 알린다
      case 'slow': if (String(ev.id) === meId) { W('slowLocal', 1 - (Number(ev.mul) || 0), ev.ms); if (H && !ev.refresh && ev.src !== 'field') H.callout(t('horde.c.slowed')); } break;
      case 'shielded': if (String(ev.id) === meId) W('hurtLocal', ev.amount); break;
      case 'stun': if (String(ev.id) === meId) { stunAt = performance.now(); W('stunLocal', ev.ms); if (H) H.callout(t('horde.c.stunned')); } break;
      case 'grabbed': if (String(ev.id) === meId) { grabbedAt = performance.now(); if (H) H.callout(t('horde.c.grabbed')); } break;
      case 'noHeal': if (String(ev.id) === meId && H) H.callout(t('horde.c.cursed', { secs: Math.round((Number(ev.ms) || 0) / 1000) })); break;
      case 'burn': if (String(ev.id) === meId && H) H.callout(t('horde.c.burned', { secs: Math.round((Number(ev.ms) || 0) / 1000) })); break;
      case 'second':
        if (String(ev.id) !== meId) break;
        // 방장은 스테이지가 시작될 때 다시 쓸 수 있게 한다(director beginStage)
        secondUsedStage = last ? last.stage : stage;
        if (H) H.banner({ icon: '🪽', title: t('horde.c.second'), sub: t('horde.c.secondSub') });
        break;
      case 'boss':
        // 최종 보스(사신), 전설의 보스(하드 70스테이지 화룡)와 안개를 부르는 하드 고정 보스(암흑 군주 = 검은 안개, 핵심 연구원 = 초록 독안개) 스테이지는 따로 크게 알린다
        if (H) {
          const list = ev.bosses || [];
          const fin = list.find((b) => b.final);
          const epic = list.find((b) => b.epic);
          const dark = list.find((b) => b.veil === 'dark');
          const tox = list.find((b) => b.veil === 'poison');
          const names = list.map((b) => `${b.icon || ''} ${bossName(b)}`).join(', ');
          H.banner(fin ? { icon: fin.icon || '☠️', title: t('horde.c.finalBoss'), sub: t('horde.c.finalBossSub', { name: bossName(fin) }), ms: 4500 }
            : epic ? { icon: epic.icon || '🐉', title: t('horde.c.epicBoss'), sub: t('horde.c.epicBossSub', { name: bossName(epic) }), ms: 4500 }
              : dark ? { icon: dark.icon || '🌘', title: t('horde.c.darkBoss'), sub: t('horde.c.darkBossSub', { name: bossName(dark) }), ms: 4500 }
                : tox ? { icon: tox.icon || '🧪', title: t('horde.c.poisonBoss'), sub: t('horde.c.poisonBossSub', { list: names }), ms: 4500 }
                  : { icon: '👑', title: t('horde.c.boss'), sub: names });
        }
        break;
      case 'bossDown': {
        const reaper = ev.boss === 'reaper';
        const unlock = reaper && last && last.difficulty !== 'easy' && typeof o.onCodex === 'function';
        const fresh = unlock && typeof o.hardUnlocked === 'function' && !o.hardUnlocked();
        if (unlock) {
          codexAdd('u', 'hard');
          codexFlush(true);
        }
        // 무한 모드 전환 알림(처음 한 번): 노말은 사신, 하드는 70스테이지 전설의 화룡을 잡으면 그 난이도를 클리어한 것
        const hardClear = ev.boss === 'dragon' && last?.difficulty === 'hard';
        const endless = ((reaper && last?.difficulty === 'normal') || hardClear) && !endlessAnnounced;
        if (endless) endlessAnnounced = true;
        if (H) {
          const title = t('horde.c.bossDown', { name: bossName(ev) });
          const finish = ev.by ? (String(ev.by) === meId ? t('horde.c.bossFinishMe') : t('horde.c.bossFinish', { name: nameOf(String(ev.by)) })) : '';
          const lead = hardClear ? t('horde.c.hardCleared') : fresh ? t('horde.c.hardUnlocked') : '';
          const sub = endless ? (lead ? `${lead} ${t('horde.c.endlessTransition')}` : t('horde.c.endlessTransition')) : finish;
          H.banner({ icon: '🏆', title, sub, ...(endless ? { ms: 4500 } : null) });
          if (fresh && !endless) H.callout(t('horde.c.hardUnlocked'));
        }
        W('sound', 'boss_down');
        if (o.onFeed) o.onFeed(ev.by ? t('horde.c.bossFeedBy', { name: bossName(ev), by: nameOf(String(ev.by)) }) : t('horde.c.bossFeed', { name: bossName(ev) }));
        break;
      }
      case 'card': {
        const c = cardById(ev.card);
        if (String(ev.id) === meId) { W('sound', 'card_pick'); if (H && c) H.callout(ev.auto ? t('horde.c.cardAuto', { icon: c.icon, name: c.name }) : `${c.icon} ${c.name}`); }
        if (o.onFeed && c) o.onFeed(`${nameOf(String(ev.id))}: ${c.icon} ${c.name}`);
        break;
      }
      case 'reroll': if (String(ev.id) === meId) W('sound', 'card_shuffle'); break;
      case 'loot': onLoot(ev); break;
      case 'crit': onCrit(ev); break;
      case 'bash': onCrit(ev); if (String(ev.by) === meId && H) H.callout(t('horde.c.shieldBash')); break;
      case 'yasuo':
        W('hordeEvent', ev);
        // 어느 검사의 검: 회오리, 보스에 닿으면 공중 연타(방장이 정한 보스 뒤 자리에 묶인다) → 착지
        if (String(ev.by) === meId) {
          if (ev.kind === 'ult') { swordUlt = true; W('hordeSwordPosition', ev.pos, true, ev.at); if (H) H.callout(t('horde.c.yasuoUlt')); }
          else if (ev.kind === 'land') { swordUlt = false; W('hordeSwordPosition', ev.pos, false); }
          else if (ev.kind === 'tornado' && H) H.callout(t('horde.c.yasuoTornado'));
          else if (ev.kind === 'ultCd' && H) H.callout(t('horde.c.yasuoUltCd', { s: Math.ceil((ev.leftMs || 0) / 1000) }));
        }
        break;
      case 'skill': case 'enrage': case 'bossSpawn': W('hordeEvent', ev); break;
      // 물건이 부서졌다: 깨지는 연출은 모두에게, 알림(자판기의 무적의 방패)은 부순 사람에게. 유리는 금이 갈 때도 소리를 낸다
      case 'propBreak': W('hordeEvent', ev); if (H && String(ev.by) === meId && ev.mat !== 'glass') H.callout(t('horde.c.propBreak')); break;
      case 'propCrack': W('hordeEvent', ev); break;
      // 탈것(승용차·버스): 불이 붙으면 모두에게 '곧 터진다' 경고(불길·소리는 화면이 스냅샷 bf로), 터지는 연출은 스냅샷 fx 'car'
      case 'carFire': W('hordeEvent', ev); if (H) H.callout(t('horde.c.carFire', { name: t(ev.kind === 'bus' ? 'horde.vehicle.bus' : 'horde.vehicle.car'), secs: Math.round(HORDE.vehicleFuseMs / 1000) })); break;
      // 전설의 화룡이 체력 절반에서 날아올랐다: 포효와 알림
      case 'bossFlight': W('hordeEvent', ev); if (H) H.callout(t('horde.c.bossFlight', { name: bossName(ev) })); break;
      case 'over': overAt = performance.now(); break;
      case 'join': if (H && String(ev.id) !== meId) H.callout(t('horde.c.join', { name: ev.name || t('horde.mate') })); break;
      case 'leave': if (H && String(ev.id) !== meId) H.callout(t('horde.c.leave', { name: nameOf(String(ev.id)) || t('horde.mate') })); break;
      default: break;
    }
  }

  /** 방장이 굴린 치명타·보호막 강타. 쏜 사람 화면에만 그 좀비 머리 위에 큰 빨간 숫자를 띄운다(먼저 뜬 보통 숫자보다 위) */
  function onCrit(ev) {
    if (String(ev.by) !== meId) return;
    const z = zombieOf('z' + ev.z);
    if (!z) return;
    const scale = z.boss ? z.boss.scale || 1 : 1;
    W('hordeDamageNumber', [z.pos[0], z.pos[1] + 2.1 * scale, z.pos[2]], ev.dmg, 'crit');
  }

  /** 방장이 확정한 보급품 줍기. 내가 주운 것만 내 무기에 넣는다(구급 상자 체력·보물 상자 증강은 방장이 준다) */
  function onLoot(ev) {
    lootPending.delete(ev.id);
    if (String(ev.by) !== meId || lootDone.has(ev.id)) return;
    lootDone.add(ev.id);
    if (lootDone.size > 400) { const keep = [...lootDone].slice(-200); lootDone.clear(); for (const k of keep) lootDone.add(k); }
    const a = world.internals && world.internals.arsenal;
    let text = '';
    if (ev.kind === 'mag' && a) {
      // 주무기·보조무기의 탄창과 예비 탄을 모두 최대까지 채운다
      W('refillAmmo');
      text = t('horde.c.lootAmmo');
      // 투척 장비도 최대까지 채운다(늘었을 때만 알린다)
      const grenadeId = a.getLoadout().grenade;
      const nade = a.getAmmo(grenadeId);
      const before = nade && nade.kind === 'count' ? nade.mag : null;
      const after = W('refillGrenades');
      if (before != null && Number(after) > before) text = t('horde.c.lootAmmoNades');
      // 탄약 폭주: 방장이 더한 남은 시간을 바로 건다(다음 스냅샷이 맞춘다)
      if (ev.rushMs > 0) {
        rushEnd = performance.now() + ev.rushMs;
        text = `${text} | ${t('horde.c.lootRush', { s: Math.ceil(ev.rushMs / 1000) })}`;
      }
    } else if (ev.kind === 'med') {
      if (ev.heal > 0) text = t('horde.c.lootMed', { n: ev.heal });
      if (ev.shield > 0) {
        const shield = t('horde.c.lootMedShield', { n: +ev.shield.toFixed(2) });
        text = text ? `${text}, ${shield}` : t('horde.c.lootMedShieldOnly', { shield });
      }
      if (!text) text = t('horde.c.lootMedNoHeal');
    } else if (isChest(ev.kind)) {
      text = t('horde.c.lootChest', { grade: t('horde.c.chestGrade.' + LOOT_TYPES[ev.kind].grade) });
    } else if (ev.kind === 'shield') {
      // 무적의 방패: 남은 무적 시간을 알린다(HUD의 무적 표시는 다음 스냅샷이 맞춘다)
      text = t('horde.c.lootShield', { s: Math.ceil((ev.invulnMs || HORDE.shieldInvulnMs) / 1000) });
      invulnEnd = Math.max(invulnEnd, performance.now() + (ev.invulnMs || HORDE.shieldInvulnMs));   // 방패 알림이 무적 시간을 알렸다
    }
    W('sound', ev.kind === 'shield' ? 'secret_found' : 'loot_pick');
    if (ui && ui.hud && text) ui.hud.callout(text);
  }

  /** 닿은 보급품을 방장에게 청한다(확정 전 0.9초마다 다시). 화면은 lootTouchM, 방장은 그보다 넉넉한 lootPickM으로 잰다 */
  function tryPickLoot(now) {
    if (!myAlive || !last || !Array.isArray(last.loot) || !last.loot.length || phase === 'over') return;
    if (!o.actions || typeof o.actions.loot !== 'function') return;
    const st = W('getLocalState');
    const pos = st && st.pos;
    if (!pos) return;
    for (const L of last.loot) {
      const sent = lootPending.get(L.id);
      if (sent && now - sent < LOOT_RESEND_MS) continue;
      if (Math.hypot(L.pos[0] - pos[0], L.pos[2] - pos[2]) > HORDE.lootTouchM || Math.abs(L.pos[1] - pos[1]) > 1.6) continue;
      lootPending.set(L.id, now);
      o.actions.loot(L.id);
    }
  }

  /**
   * 살릴 수 있는 동료: 쓰러진 자리가 내 발에서 수평 reviveTouchM 안(높이 차 1.6 m 미만)인 가장 가까운 사람.
   * 살리던 동료는 조금 더 멀어져도(REVIVE_KEEP_M) 그대로 두고, 더 가까운 사람이 와도 바꾸지 않는다
   */
  function reviveTarget(pos) {
    let best = null, bestD = Infinity;
    for (const p of last.players) {
      if (p.id === meId || !p.connected || p.alive || !p.down || !Array.isArray(p.down.pos)) continue;
      const d = Math.hypot(p.down.pos[0] - pos[0], p.down.pos[2] - pos[2]);
      if (d > HORDE.reviveTouchM + (p.id === reviveId ? REVIVE_KEEP_M : 0) || Math.abs(p.down.pos[1] - pos[1]) >= 1.6) continue;
      if (p.id === reviveId) return p;
      if (d < bestD) { best = p; bestD = d; }
    }
    return best;
  }

  /** World 안내 줄(살리기)과 휴대폰 살리기 버튼. 바뀔 때만 넘긴다 */
  function showInteract(target, holding) {
    const touch = !!(o.input && o.input.touchMode);
    const name = target ? target.name || t('horde.mate') : '';
    const secs = Math.round(HORDE.reviveHoldMs / 1000);
    // 다른 동료가 이미 살리는 중이면 그 사람 이름을 보여 준다(방장은 그 사람만 센다. 그 사람이 떼면 내가 이어서 살린다)
    const other = target && target.down && target.down.by && target.down.by !== meId ? nameOf(target.down.by) || t('horde.mate') : '';
    const hint = !target ? ''
      : other ? t('horde.c.otherReviving', { by: other, name })
        : holding ? t('horde.c.reviving', { name })
          : touch ? t('horde.c.reviveTouch', { secs, name }) : t('horde.c.reviveKey', { secs, name });
    const sig = hint ? `${hint}|${touch ? 1 : 0}` : '';
    if (sig === interactSig) return;
    interactSig = sig;
    W('setHordeInteract', hint ? { hint, touch } : null);
  }

  /** 살리기를 멈춘다: 'on'을 보내던 중이면 방장에게 'off'를 한 번 */
  function stopRevive() {
    if (reviveId == null) return;
    const id = reviveId;
    reviveId = null;
    try { o.actions.revive(id, false); } catch (e) { console.error('[horde] revive', e); }
  }

  /**
   * 멀티 살리기: 살아 있고 웨이브 중이고 증강을 고르지 않을 때, 쓰러진 동료 옆에서 F(E·휴대폰 살리기 버튼)를 누르고 있으면
   * 방장에게 바로 'on'을 보내고 REVIVE_SEND_MS마다 다시 알린다. 떼거나 멀어지거나 내가 쓰러지면 'off'를 한 번 보낸다(3초는 방장이 센다)
   */
  function tryRevive(now) {
    if (!canRevive) return;
    const s = o.input && o.input.state;
    const pressed = !!(s && (s.interact || s.use));
    const pressedNow = pressed && !watchKeyWas;
    watchKeyWas = pressed;
    if (crawlWatchFrame(pressedNow)) return;
    const me = last.players.find((p) => p.id === meId);
    // 쓰러진 동료가 있을 때만 내 위치를 읽는다(getLocalState는 매번 새 객체를 만든다)
    const able = myAlive && !!world.localAlive && phase === 'wave' && !!me && me.alive && !me.offer.length
      && last.players.some((p) => p.id !== meId && p.connected && !p.alive && p.down);
    const st = able ? W('getLocalState') : null;
    const target = st && Array.isArray(st.pos) ? reviveTarget(st.pos) : null;
    const holding = !!(target && pressed);
    if (reviveId != null && (!holding || target.id !== reviveId)) stopRevive();
    if (holding) {
      if (reviveId !== target.id) { reviveId = target.id; reviveSentAt = -Infinity; }
      if (now - reviveSentAt >= REVIVE_SEND_MS) {
        reviveSentAt = now;
        try { o.actions.revive(reviveId, true); } catch (e) { console.error('[horde] revive', e); }
      }
    }
    showInteract(target, holding);
  }

  /**
   * 멀티에서 쓰러져 기어 다니는 동안: E(휴대폰 '관전' 버튼)를 누를 때마다 동료 시점 관전과 다시 기어 다니기를 오간다(World setCrawlSpectate).
   * 관전 중에는 클릭(발사)하면 다음 동료로 바뀐다. 안내 줄과 휴대폰 버튼 글자도 여기서 정한다 → 기어 다니는 중이라 이 프레임을 맡았는가
   */
  function crawlWatchFrame(pressedNow) {
    if (myAlive || !world.localCrawling || phase === 'over') {
      if (world.crawlSpectating) W('setCrawlSpectate', false);
      return false;
    }
    if (reviveId != null) stopRevive();
    if (pressedNow) W('setCrawlSpectate', !world.crawlSpectating);
    const watching = !!world.crawlSpectating;
    const touch = !!(o.input && o.input.touchMode);
    const hint = watching ? t(touch ? 'horde.c.unwatchTouch' : 'horde.c.unwatchKey') : t(touch ? 'horde.c.watchTouch' : 'horde.c.watchKey');
    const label = t(watching ? 'horde.c.unwatchBtn' : 'horde.c.watchBtn');
    const sig = `crawl|${hint}|${touch ? 1 : 0}`;
    if (sig !== interactSig) { interactSig = sig; W('setHordeInteract', { hint, touch, label }); }
    return true;
  }

  /** 고른 카드 중 보조무기를 바꾸는 증강(나중 것이 이긴다) → 무기 id | null */
  function primaryOf(cards) {
    let id = null;
    for (const cid of cards) { const c = cardById(cid); if (c && c.instant && c.instant.primary) id = c.instant.primary; }
    return id;
  }

  function sidearmOf(cards) {
    let id = null;
    for (const cid of cards) { const c = cardById(cid); if (c && c.instant && c.instant.side) id = c.instant.side; }
    return id;
  }

  function meleeOf(cards) {
    let id = null;
    for (const cid of cards) { const c = cardById(cid); if (c && c.instant && c.instant.melee) id = c.instant.melee; }
    return id;
  }

  /** 새로 생긴 내 카드의 한 번짜리 효과(재장전 탄창·수류탄 채우기·무기 교체권·보조무기 바꾸기) */
  function applyNewCards(cards) {
    let swapNow = false;
    const random = cards.includes('allRandom');
    for (let i = appliedCards; i < cards.length; i++) {
      const c = cardById(cards[i]);
      const inst = c && c.instant;
      if (!inst || (random && (inst.primary || inst.side || inst.melee || inst.swap))) continue;
      if (inst.refill) W('refillAmmo');   // 탄약 상자: 주무기·보조무기의 지금 탄창과 예비 탄을 모두 가득(요청 2026-12-03)
      if (inst.nades) W('refillGrenades');
      if (inst.swap) swapNow = true;
      if (inst.side && W('equipSidearm', inst.side) && ui && ui.hud) ui.hud.callout(t('horde.c.gotSide', { icon: c.icon, name: loc(WEAPONS[inst.side], 'name') || inst.side }));
      if (inst.primary && W('equipHordePrimary', inst.primary) && ui && ui.hud) ui.hud.callout(t('horde.c.gotPrimary', { icon: c.icon, name: loc(WEAPONS[inst.primary], 'name') || inst.primary }));
      if (inst.melee && W('equipHordeMelee', inst.melee) && ui && ui.hud) ui.hud.callout(t('horde.c.gotMelee', { icon: c.icon, name: loc(WEAPONS[inst.melee], 'name') || inst.melee }));
    }
    appliedCards = cards.length;
    // 무기 교체권: 무기 목록을 한 번 연다(고르면 닫힌다. 못 골랐으면 N으로 다시 연다)
    if (swapNow && myAlive) {
      swapTicket = true;
      W('openSwap', { ...swapProps(), title: t('horde.swap.ticketTitle'), foot: t('horde.swap.ticketFoot'), note: t('horde.swap.ticketNote') });
      W('openSwapList');
    }
  }

  function pauseDetails() {
    const me = last && last.players.find((p) => p.id === meId);
    const counts = new Map();
    for (const id of me ? me.cards : []) counts.set(id, (counts.get(id) || 0) + 1);
    const cards = [];
    for (const [id, count] of counts) {
      const c = cardById(id);
      if (c) cards.push({ name: c.name, desc: c.desc, icon: c.icon, count });
    }
    const stats = [
      { label: t('horde.p.dmg'), value: `${perks.dmg >= 0 ? '+' : ''}${Math.round(perks.dmg * 100)}%` },
      { label: t('horde.p.dodge'), value: t('horde.p.dodgeVal', { pct: Math.round(Math.min(0.9, perks.dodge) * 100) }) },
      { label: t('horde.p.iframe'), value: t('horde.p.secs', { n: (HORDE.hitInvulnMs / 1000 + Math.max(0, perks.iframe)).toFixed(1) }) },
      { label: t('horde.perk.maxHp'), value: `${maxHp}` },
      { label: t('horde.p.shield'), value: `${me ? me.shield : 0}` },
      ...perkSummary(perks).filter((row) => ![t('horde.perk.dmg'), t('horde.perk.iframe'), t('horde.perk.maxHp'), t('horde.perk.guard')].includes(row.label))
    ];
    if (perks.guard > 0) stats.push({ label: t('horde.perk.guard'), value: t('horde.p.guardVal', { pct: Math.round(perks.guard * 100) }) });
    if (perks.lifesteal > 0) stats.push({ label: t('horde.p.aoeLeech'), value: `${+(perks.lifesteal * 20).toFixed(2)}%` });
    return { cards, stats, status: statusNow(performance.now()) || [] };
  }

  function cardProps(me) {
    const taken = me.cards;
    const lv = last && last.xp ? last.xp.level : 1;
    return {
      stage, picked: false, rerolls: me.rerolls,
      title: me.chest ? t('horde.c.chestTitle', { grade: t('horde.c.chestGrade.' + me.chest) }) : `⭐ ${t('horde.c.levelUp', { lv })}`,
      // 멀티는 고르는 동안 무적이고 20초 뒤 무작위로 정해진다. 혼자는 게임이 멈춰 있어 시간을 보여 주지 않는다
      sub: o.solo ? t('horde.c.pickPaused') : t('horde.c.pickInvuln'),
      seconds: !o.solo ? (me.offerLeftMs || 0) / 1000 : 0,
      more: Math.max(0, (me.picks | 0) - 1),
      cards: me.offer.map((id) => {
        const c = cardById(id);
        const t = TIERS[c.tier];
        return { id: c.id, family: c.family, name: c.name, desc: c.desc, icon: c.icon, tier: c.tier, tierName: t.name, owned: taken.filter((x) => x === c.id).length };
      }),
      perks: perkSummary(perks).slice(0, 12)
    };
  }

  function teamRows(v) {
    return v.players.filter((p) => p.connected).map((p) => ({
      id: p.id, name: p.name, hp: p.hp, maxHp: p.maxHp, alive: p.alive, me: p.id === meId, picking: p.offer.length > 0, invuln: p.invuln, shield: p.shield,
      // 쓰러진 사람: 누가 살리는 중인지와 진행(0..1). 멀티에서 방장이 쓰러진 자리를 알려 준 사람만 동료가 살릴 수 있다
      // 처음 합류해 아직 나오지 않은 사람만 다음 스테이지에 스폰된다. 쓰러진 사람의 자동 부활은 난이도를 따른다(noAutoRevive).
      down: !p.alive && p.down ? { by: p.down.by || null, progress: p.down.progress || 0 } : null, canRevive: canRevive && !p.alive && !!p.down,
      noAutoRevive: noAutoRevive(v.stage, v.difficulty) && !!p.spawned
    }));
  }
  /** 가운데 살리기 막대: 내가 동료를 살리는 중이거나, 쓰러진 나를 동료가 살리는 중이면 { text, frac } */
  function reviveBar(v, me) {
    if (!canRevive || !me || v.phase !== 'wave') return null;
    // 쓰러진 나(down: true)는 관전 이름표와 겹치지 않는 자리에 그린다(ui/horde.js)
    if (!me.alive) return me.down && me.down.by ? { text: t('horde.c.beingRevived', { name: nameOf(me.down.by) || t('horde.mate') }), frac: me.down.progress || 0, down: true } : null;
    const tg = v.players.find((p) => p.id !== meId && !p.alive && p.down && p.down.by === meId);
    return tg ? { text: t('horde.c.revivingBar', { name: tg.name || t('horde.mate') }), frac: tg.down.progress || 0, down: false } : null;
  }
  /** 방장 장판의 유효 시간·반경·바닥 높이와 같은 조건으로 내 발이 닿은 종류를 찾는다. 그 장판 행은 fieldHaz에 둔다(버프·디버프 줄의 남은 시간) */
  function fieldUnderfoot(v, now) {
    fieldHaz = null;
    if (!myAlive || !world.localAlive || v.phase !== 'wave' || !v.hazards || !v.hazards.length) return null;
    const st = W('getLocalState');
    const pos = st && st.pos;
    if (!pos) return null;
    let nearest = Infinity;
    const elapsed = Math.max(0, now - timeAt);
    for (const h of v.hazards) {
      if (h.leftMs <= elapsed || !HAZARD_LABEL[h.kind] || Math.abs(pos[1] - h.pos[1]) >= 1.2) continue;
      const d = Math.hypot(pos[0] - h.pos[0], pos[2] - h.pos[2]);
      if (d <= h.r && d < nearest) { fieldHaz = h; nearest = d; }
    }
    return fieldHaz ? HAZARD_LABEL[fieldHaz.kind] : null;
  }

  /**
   * 지금 내 버프·디버프(hordeStatusList). 스냅샷 값(무적·보호막·화상·저주)은 받은 뒤 흐른 시간만큼 줄이고,
   * 느려짐·기절·붙잡힘은 World 내 몸 타이머, 광란·두 번째 기회·배수의 진은 이 화면이 아는 값에서 읽는다. 판이 끝났으면 null
   */
  function statusNow(now) {
    const v = last;
    const me = v && v.phase !== 'over' ? v.players.find((p) => p.id === meId) : null;
    if (!me) return null;
    const alive = me.alive && myAlive && !!world.localAlive;
    const L = alive ? W('hordeLocalStatus') : null;
    // 혼자 하기의 증강 고르기(phase 'cards')는 방장 시계가 멈춰 있다
    const since = v.phase !== 'cards' ? Math.max(0, now - timeAt) : 0;
    return hordeStatusList({
      me: alive ? me : { ...me, alive: false }, stage: v.stage, difficulty: v.difficulty, solo: !!o.solo, since, perks, frenzy, now, local: L, rushMs: rushEnd - now,
      grabStun: !!(L && L.stunMs > 0 && Math.abs(stunAt - grabbedAt) < 100),
      secondReady: secondUsedStage !== v.stage,
      field: alive && fieldHaz ? { kind: HAZARD_LABEL[fieldHaz.kind], leftMs: fieldHaz.leftMs - since } : null,
      poison: poisonOf(v)
    });
  }

  /**
   * 매 프레임: 체력 칸 위 버프·디버프 줄(쓰러졌거나 판이 끝나면 숨긴다). ESC 일시정지가 떠 있으면(멀티는 게임이 멈추지 않는다)
   * 그 화면의 버프·디버프 목록도 같은 값으로 갱신한다
   */
  function statusFrame(now) {
    const H = ui && ui.hud;
    if (!H || typeof H.set !== 'function') return;
    const list = statusNow(now);
    H.set({ status: list && myAlive && world.localAlive ? list : null });
    // 중독 보스가 살아 있는 동안 화면 가장자리에 연한 초록 독안개(쓰러지면 걷힌다)
    const tint = poisonOf(last) ? 'poison' : null;
    if (tint !== tintShown) { tintShown = tint; H.set({ tint }); }
    // 디버프가 걸린 동안 화면 가장자리 효과(불이 붙으면 불길, 빙결 서리, 감전 번갯줄 등)
    const fx = debuffFxNow(now).join(',');
    if (fx !== dfxShown) { dfxShown = fx; H.set({ debuffFx: fx ? fx.split(',') : [] }); }
    if (typeof ui.isVisible === 'function' && ui.isVisible('pause')) ui.update('pause', { status: list || [] });
  }

  /** 살아 있는 내 스냅샷 행(판이 끝났거나 쓰러졌으면 null) */
  function aliveMe() {
    const v = last;
    const me = v && v.phase !== 'over' ? v.players.find((p) => p.id === meId) : null;
    return me && me.alive && myAlive && world.localAlive ? me : null;
  }
  /** 마지막 스냅샷 뒤로 흐른 방장 시간(ms). 혼자 하기의 증강 고르기(phase 'cards')는 방장 시계가 멈춰 있다 */
  const sinceSnap = (now) => (last && last.phase !== 'cards' ? Math.max(0, now - timeAt) : 0);

  /** 화면 가장자리 디버프 효과의 종류(hud debuffFx): 발밑 장판과 하드 장판 디버프의 종류, 보스 화상은 'fire'. 살아 있을 때만 */
  function debuffFxNow(now) {
    const me = aliveMe();
    if (!me) return [];
    const since = sinceSnap(now);
    const out = new Set();
    for (const f of me.fields || []) if (HAZARD_LABEL[f.kind] && f.leftMs - since > 0) out.add(HAZARD_LABEL[f.kind]);
    if (fieldHaz && HAZARD_LABEL[fieldHaz.kind]) out.add(HAZARD_LABEL[fieldHaz.kind]);
    if (me.burnMs - since > 0) out.add('fire');
    return [...out].sort();
  }

  /** 빙결 장판 디버프가 걸려 있는가(발밑 빙결 장판, 하드는 벗어난 뒤 남은 빙결 디버프도). 살아 있을 때만 */
  function frostNow(now) {
    const me = aliveMe();
    if (!me) return false;
    if (fieldHaz && fieldHaz.kind === HAZARD_KINDS.frost) return true;
    const since = sinceSnap(now);
    return (me.fields || []).some((f) => f.kind === HAZARD_KINDS.frost && f.leftMs - since > 0);
  }

  function hud(now) {
    const v = last;
    if (!v || !ui) return;
    const since = Math.max(0, now - timeAt);
    const leftMs = timeBase == null ? null : Math.max(0, timeBase - since);
    // 스테이지 남은 시간: 웨이브 중에만 흐른다(증강 고르기로 멈춘 혼자 판은 그대로)
    const stageLeft = v.stageLeftMs == null ? null : Math.max(0, v.stageLeftMs - (v.phase === 'wave' ? since : 0));
    const picking = v.players.filter((p) => p.connected && p.offer.length);
    const me = v.players.find((p) => p.id === meId);
    let warn = '';
    if (me && me.alive && v.phase === 'wave' && world.internals) {
      const a = world.internals.arsenal;
      const slots = [a.getAmmo(a.getLoadout().primary), a.getAmmo(a.getLoadout().secondary)];
      if (slots.every((s) => s && s.kind === 'mag' && s.mag <= 0 && s.reserve <= 0)) warn = t('horde.c.noAmmo');
    }
    if (me && me.alive && me.invuln && !me.offer.length && v.phase === 'wave') warn = t('horde.c.invulnWarn', { secs: Math.max(1, Math.ceil((me.invulnMs - since) / 1000)) });
    const revive = reviveBar(v, me);
    // 살리기 안내·막대가 떠 있는 동안은 아래 경고 줄을 감춘다(좁은 화면에서 안내 줄과 겹친다)
    if (revive || interactSig) warn = '';
    ui.update('horde', {
      stage: v.stage, phase: v.phase, timeLeft: leftMs == null ? 0 : leftMs / 1000, left: v.left,
      stageLeft: stageLeft == null ? null : stageLeft / 1000, xp: v.xp,
      bosses: v.bosses.map((b) => ({ name: b.def.name, icon: b.def.icon, hpFrac: b.hp / b.maxHp, enraged: b.enraged, skill: b.skill && b.skillPhase === 1 ? SKILL_NAMES[skillKindOf(b.skill)] || '' : '' })),
      team: teamRows(v), elapsed: v.elapsedMs ? fmtClock(v.elapsedMs + (v.phase === 'wave' ? Math.min(1000, since) : 0)) : '',
      pickedText: picking.length ? picking.map((p) => p.name).join(', ') : '',
      // 혼자 하기의 증강 고르기 줄: 보물 상자 몫이면 '보물 상자'라고 말한다
      pickWhy: picking.some((p) => p.chest) ? 'chest' : 'level',
      warn, revive, field: fieldUnderfoot(v, now)
    });
    noteDebuffs(v, me, fieldHaz ? HAZARD_LABEL[fieldHaz.kind] : null, now);
  }

  /**
   * 새로 걸린 디버프를 알림 줄로 알린다: 발밑 장판·하드 장판 디버프(me.fields)는 종류마다 '산성에 부식되었습니다'·'불이 붙었습니다' 등,
   * 핵심 연구원의 중독은 '중독되었습니다'. 같은 종류는 1.5초 넘게 풀렸다가 다시 걸릴 때만 다시 알린다(장판 가장자리에서 들락날락해도 한 번).
   * 쓰러지면 기록을 비우고, 증강 고르기 등 웨이브 밖에서는 알리지도 비우지도 않는다
   */
  function noteDebuffs(v, me, underfoot, now) {
    const H = ui && ui.hud;
    if (!H || !me || !me.alive || !myAlive) { debuffSeen.clear(); return; }
    if (v.phase !== 'wave') return;
    const kinds = [];
    for (const f of me.fields || []) if (HAZARD_LABEL[f.kind]) kinds.push(HAZARD_LABEL[f.kind]);
    if (underfoot) kinds.push(underfoot);
    if (poisonOf(v)) kinds.push('poison');
    for (const k of kinds) {
      const seen = debuffSeen.get(k);
      if (seen == null || now - seen > 1500) H.callout(t('horde.c.debuff.' + k));
      debuffSeen.set(k, now);
    }
  }

  /**
   * 방장 스냅샷 하나(applyHordeSnapshot 결과)와 같은 메시지의 이벤트를 반영한다.
   * @param {object} v 뷰
   * @param {object[]} [events]
   * @param {number} [at] 받은 시각(performance.now)
   */
  function apply(v, events = [], at = performance.now()) {
    if (disposed || !v) return;
    const H = ui?.hud;
    last = v;
    if (ui && !ui.isVisible('horde')) ui.show('horde', {});
    W('setRound', { mode: 'zombie', phase: v.phase === 'over' ? 'matchEnd' : 'live', timeLeftMs: null });
    for (const ev of Array.isArray(events) ? events : []) onEvent(ev);
    phase = v.phase; stage = v.stage;
    timeBase = v.timeLeftMs; timeAt = at;
    // 줍기를 청한 보급품은 방장 확정을 기다리는 동안 감춘다(1.5초 안에 확정되지 않으면 다시 보인다)
    if (lootPending.size) {
      const present = new Set((v.loot || []).map((L) => L.id));
      for (const [id] of lootPending) if (!present.has(id)) lootPending.delete(id);
    }
    W('hordePush', lootPending.size ? { ...v, loot: (v.loot || []).filter((L) => { const s = lootPending.get(L.id); return !(s && at - s < LOOT_HIDE_MS); }) } : v, at);
    const me = v.players.find((p) => p.id === meId);
    if (me) {
      // 공중 연타: 스냅샷의 내 행으로 묶기·풀기를 맞춘다('ult'·'land' 이벤트를 놓쳤을 때. 풀 때 자리를 모르면 그 자리에서 풀기만 한다)
      if (me.yasuoUlt && Array.isArray(me.yasuoUlt.pos)) {
        if (!swordUlt) {
          swordUlt = true;
          const B = v.zombies.find((z) => z.id === me.yasuoUlt.z);
          W('hordeSwordPosition', me.yasuoUlt.pos, true, B ? [B.pos[0], B.pos[1] + 1.1 * ((B.boss && B.boss.scale) || 1), B.pos[2]] : null);
        }
      } else if (swordUlt) {
        swordUlt = false;
        W('hordeSwordPosition', null, false);
      }
      // 공중 연타 재사용 대기가 끝나면 알린다(어느 검사의 검을 든 사람만)
      if (swordUltCd > 0 && !me.yasuoUltCdMs && me.cards.includes('yasuoSword') && H) H.callout(t('horde.c.yasuoUltReady'));
      swordUltCd = me.yasuoUltCdMs || 0;
      // 탄약 폭주: 방장의 남은 시간으로 끝나는 때를 맞춘다(무기 배율은 frame이 바꾼다)
      rushEnd = me.rushMs > 0 ? at + me.rushMs : 0;
      // 카드 → 능력치(바뀔 때만)
      const sig = me.cards.join(',') + '|' + (me.ttl || '');
      if (sig !== cardsSig || me.maxHp !== maxHp) {
        cardsSig = sig;
        perks = playerPerks(me.cards, me.ttl);   // 칭호 보너스까지(방장 director와 같은 계산)
        maxHp = me.maxHp;
        if (me.cards.length < appliedCards) appliedCards = 0;   // 새 판
        // 새 최대(수류탄 +2·재장전 탄창)를 먼저 무기에 걸어야 '가득 채움'이 새 최대까지 채운다
        applyPerks();
        applyNewCards(me.cards);
        applyPerks();
      }
      // 보급 투하: 새 스테이지마다 한 번(증강 고르기로 잠시 멈춰도 스테이지 번호를 기록한다).
      if (v.stage !== ammoStage && me.alive && world.localAlive) {
        ammoStage = v.stage;
        if (me.cards.includes('drop')) { W('refillAmmo'); W('refillGrenades'); }
      }
      if (v.stage > 0 && v.stage !== randomStage && me.alive && world.localAlive && me.cards.includes('allRandom') &&
          W('equipHordeRandom', randomHordeLoadout(v.seed, meId, v.stage))) {
        randomStage = v.stage;
        H?.callout(t('horde.c.allRandom'));
      }
      // 살아남/쓰러짐 보정(이벤트를 놓쳤을 때)
      const localAlive = !!world.localAlive;
      if (!me.alive && localAlive && spawnedOnce) { myAlive = false; W('killLocal', { crawl: canRevive }); }
      myAlive = !!me.alive;
      // 밀려남(좀비에게 맞음): 방장이 정한 속도를 내 몸에 한 번만 건다. 늦게 온 것(knockKeepMs보다 오래된 것)은 버린다
      if (me.knock && me.knock.seq !== lastKnockSeq) {
        lastKnockSeq = me.knock.seq;
        if (me.alive && localAlive && me.knock.ago <= HORDE.knockKeepMs) W('pushLocal', me.knock.v);
      }
      if (me.alive && localAlive && me.hp !== myHp) {
        if (myHp != null && me.hp < myHp && me.hurt && me.hurt.ago < 700) {
          const lp = (W('getLocalState') || {}).pos;
          W('feedbackDamage', { attackerPos: [me.hurt.x, lp ? lp[1] + 1.2 : 1.2, me.hurt.z], amount: myHp - me.hp, incoming: true });
        }
        W('setLocalHp', me.hp);
      }
      myHp = me.hp;
      // 무적이 새로 걸리거나 늘면 'n초간 무적입니다'(증강을 고르는 동안은 빼고, 살리기·무적의 방패는 그 알림이 대신 알린다)
      if (me.alive && me.invuln && !me.offer.length && me.invulnMs > 0) {
        const end = at + me.invulnMs;
        if (end > invulnEnd + 500 && ui && ui.hud) ui.hud.callout(t('horde.c.invulnStart', { secs: Math.max(1, Math.round(me.invulnMs / 1000)) }));
        invulnEnd = Math.max(invulnEnd, end);
      }
      // 처치: 탄약 회수, 내가 마무리한 좀비는 킬 표시
      if (me.kills > myKills && perks.killAmmo > 0) W('addMagAmmo', perks.killAmmo * (me.kills - myKills));
      myKills = me.kills;
      // 증강 화면: 제안이 있으면(레벨업·보물 상자) 띄운다. 멀티는 게임이 멈추지 않으므로 단계와 상관없다
      const offered = v.phase !== 'over' && me.offer.length && !me.picked && me.connected;
      if (offered && pickSent && me.offer.includes(pickSent) && performance.now() - pickSentAt < 1500) { /* 방장 확인 대기 */ }
      else if (offered) {
        const props = cardProps(me);
        const sigC = JSON.stringify([props.cards.map((c) => c.id), props.rerolls, props.title]);
        if (!ui.isVisible('cards') || sigC !== cardsUiSig) { cardsUiSig = sigC; ui.show('cards', props); }
        else if (!o.solo) ui.update('cards', { seconds: props.seconds, rerolls: props.rerolls, more: props.more });
      } else if (ui && ui.isVisible('cards')) { ui.hide('cards'); cardsUiSig = ''; }
    }
    for (const z of v.zombies) {
      if (!z.dead || killSeen.has(z.id)) continue;
      killSeen.add(z.id);
      if (z.killer === meId) W('feedbackDamage', { amount: 0, kill: true, incoming: false });
      if (z.killer === meId) codexAdd(z.boss ? 'b' : 'z', z.boss ? z.boss.id : z.type && z.type.id, 1);
    }
    if (killSeen.size > 2000) { const keep = [...killSeen].slice(-500); killSeen.clear(); for (const k of keep) killSeen.add(k); }
    noteCodexView(v, me);
    hud(at);
    if (v.phase === 'over' && !overShown) {
      if (!overAt) overAt = at;
      if (ui && ui.hud) ui.hud.center(t('horde.c.wiped'), 0, { sub: t('horde.c.wipedSub', { stage: v.over ? v.over.stage : v.stage, time: fmtClock(v.over ? v.over.ms : v.elapsedMs) }), tone: 'charterer' });
    }
  }

  /* ---------- 도감(account.noteCodex) ---------- */
  /** 도감에 하나 더한다. n = 0이면 처음 본 것만(이 판에서 이미 알렸으면 건너뛴다) */
  function codexAdd(kind, id, n = 0) {
    if (typeof o.onCodex !== 'function' || !id) return;
    const key = kind + ':' + id;
    if (!n && codexSeen.has(key)) return;
    codexSeen.add(key);
    if (!codexDelta) codexDelta = { z: {}, b: {}, c: {}, u: {} };
    codexDelta[kind][id] = (codexDelta[kind][id] || 0) + n;
  }
  /** 스냅샷 하나: 맵 위의 좀비·보스, 나에게 온 증강 제안, 새로 고른 증강(내 카드 수가 는 만큼). 몇 초마다 모아 보낸다 */
  function noteCodexView(v, me) {
    if (typeof o.onCodex !== 'function') return;
    for (const z of v.zombies) codexAdd(z.boss ? 'b' : 'z', z.boss ? z.boss.id : z.type && z.type.id);
    if (me) {
      for (const id of me.offer) codexAdd('c', id);
      const now = new Map();
      for (const id of me.cards) now.set(id, (now.get(id) || 0) + 1);
      for (const [id, n] of now) { const was = codexCards.get(id) || 0; if (n > was) codexAdd('c', id, n - was); }
      codexCards.clear();
      for (const [id, n] of now) codexCards.set(id, n);
    }
    codexFlush(v.phase === 'over');
  }
  function codexFlush(force) {
    if (!codexDelta || (!force && performance.now() - codexAt < CODEX_FLUSH_MS)) return;
    const d = codexDelta;
    codexDelta = null;
    codexAt = performance.now();
    try { o.onCodex(d); } catch (e) { console.error('[horde] codex', e); }
  }

  function frame(dt) {
    if (disposed || !last) return;
    const now = performance.now();
    // 광란: 5초 동안 못 맞히면 겹이 줄어든다. 줄어든 만큼 연사를 되돌린다
    const fzNow = frenzyStacks(frenzy, now);
    if (fzNow !== frenzyOn) { frenzyOn = fzNow; applyPerks(); }
    const rushNow = now < rushEnd;
    if (rushNow !== rushOn) { rushOn = rushNow; applyPerks(); }
    // 빙결 장판 디버프: 걸리면 무기 교체가 느려지고 공격 속도가 절반, 풀리면 되돌린다
    const frz = frostNow(now);
    if (frz !== frostOn) { frostOn = frz; applyPerks(); }
    // 탄약 제조: 1초마다 탄창 크기의 일정 비율을 예비 탄에
    if (perks.ammoRegen > 0 && myAlive && phase === 'wave' && world.internals) {
      ammoAcc += dt;
      if (ammoAcc >= 1) {
        ammoAcc -= 1;
        const a = world.internals.arsenal;
        const am = a.getAmmo();
        if (am && am.kind === 'mag' && am.magSize) W('addReserve', Math.max(1, Math.round(am.magSize * perks.ammoRegen)));
      }
    }
    tryPickLoot(now);
    tryRevive(now);
    if (now - hudAt > 200) { hudAt = now; hud(now); }
    statusFrame(now);
    if (overAt && !overShown && now - overAt > 3200) {
      overShown = true;
      if (o.onOver) o.onOver(last);
    }
  }

  /**
   * 증강 화면에서 고름(UI 이벤트). 고를 몫이 더 남았으면(레벨업이 겹쳤거나 보물 상자) 화면을 닫지 않고 다음 제안을 기다린다:
   * 닫았다가 곧바로 다시 열면 그 사이에 건 포인터 잠금이 다음 카드 화면 위에서 잡혀 커서 없이 카드를 고를 수 없었다.
   * → 화면을 닫았으면 true(포인터를 다시 잠가도 된다)
   */
  function pick(id) {
    if (!last || last.phase === 'over') return false;
    pickSent = String(id);
    pickSentAt = performance.now();
    cardsUiSig = '';   // 다음 제안(방장이 거절했으면 같은 제안)은 언제나 새로 그린다
    const me = last.players.find((p) => p.id === meId);
    const more = !!me && (me.picks | 0) > 1;
    if (!more && ui && ui.isVisible('cards')) ui.hide('cards');
    if (o.actions && o.actions.pick) o.actions.pick(String(id));
    return !more;
  }
  function reroll() {
    if (!last || last.phase === 'over') return;
    if (o.actions && o.actions.reroll) o.actions.reroll();
  }
  const offs = ui ? [
    ui.on('cards:pick', (e) => {
      // 고른 클릭 안에서 다시 포인터를 잠근다(다시 누르지 않아도 바로 움직인다). 다음 제안이 남아 화면이 그대로면 잠그지 않는다
      if (!pick(e && e.id)) return;
      const input = o.input;
      if (input && !input.locked && !input.touchMode) input.requestLock();
    }),
    ui.on('cards:reroll', () => reroll())
  ] : [];
  /** 지금 내가 점프로 떠 있는가(공중 강타의 피해 숫자) */
  const airNow = () => { const s = W('getLocalState'); return !!s && s.onGround === false; };
  /** 좀비 한 마리(스냅샷의 좀비 행) */
  const zombieOf = (vid) => { const n = Number(String(vid).slice(1)) | 0; return last ? last.zombies.find((z) => z.id === n) : null; };
  /**
   * 이 좀비 행이 하늘을 나는 적인가(director Z.fly와 같게): 나는 좀비·자폭 새·나는 보스, 그리고 날아오른 보스(전설의 화룡 flight, 날아 있는 동안 ZF.air).
   * 대공 사격(antiAir) 피해 숫자 미리 보기가 쓴다
   */
  const fliesNow = (z) => !!z && !!((z.type && z.type.flying) || (z.boss && (z.boss.flying || (z.boss.flight && (z.flags & ZF.air)))));
  const offHit = typeof world.on === 'function' ? world.on('hitClaim', (c) => {
    if (!c || c.kind === 'yasuoSwing' || String(c.victimId)[0] !== 'z') return;
    // 피해 숫자: 방장과 같은 공식. 치명타는 방장이 굴려 'crit' 이벤트로 오면 따로 크게 띄운다(onCrit). 머리는 크고 노랗게, 몸은 작게
    const z = zombieOf(c.victimId);
    // 검기는 한 번에 여러 마리를 맞혀도 칼과 같은 피해다(관통처럼 줄지 않는다): 관통 순서를 세지 않는다
    const wave = c.kind === 'wave' || c.kind === 'waveStab';
    const shot = Number(c.shotId) | 0;
    if (!wave) myShot = shot && shot === myShot.id ? { id: shot, n: myShot.n + 1 } : { id: shot, n: 0 };
    const me = last && last.players.find((p) => p.id === meId);
    const hit = zombieHitDamage(c, perks, { boss: !!(z && z.boss), hpFrac: z ? z.hpFrac : 1, air: fliesNow(z) }, { myHpFrac: me ? me.hp / Math.max(1, me.maxHp) : 1, nth: wave ? 0 : myShot.n, air: airNow() });
    if (!hit) return;
    // 방장과 같은 부위 판정으로 히트마커를 표시한다. 처치 표시는 스냅샷이 확인한다.
    W('feedbackDamage', { amount: 0, head: hit.head, kill: false, incoming: false });
    // 광란: 총으로 맞힐 때마다 한 겹(칼·검기·수류탄은 쌓지 않는다). 맞히면 5초 기다림이 처음부터 다시 시작한다
    if (perks.frenzy > 0 && !wave && !hit.melee) {
      const now = performance.now();
      frenzy = { n: Math.min(FRENZY_MAX, frenzyStacks(frenzy, now) + 1), at: now };
      frenzyOn = frenzy.n;
      applyPerks();
    }
    const at = Array.isArray(c.point) ? c.point : z ? [z.pos[0], z.pos[1] + 1.7, z.pos[2]] : null;
    if (at) W('hordeDamageNumber', at, Math.max(1, Math.round(hit.dmg)), hit.melee ? 'melee' : hit.part);
  }) : null;
  // 무기 교체권: 한 번 바꾸면 교체 창을 닫는다
  const offPick = typeof world.on === 'function' ? world.on('loadoutPick', () => {
    if (!swapTicket || phase === 'prep') return;
    swapTicket = false;
    W('closeSwap');
  }) : null;
  // 내 수류탄 피해 숫자(내 화면이 잰 폭발)
  const offBlast = typeof world.on === 'function' ? world.on('explosion', (x) => {
    if (!x || !x.local || x.kind === 'gravity') return;   // 특이점포는 피해가 없다(끌어당기기만)
    for (const v of Array.isArray(x.victims) ? x.victims : []) {
      if (String(v.id)[0] !== 'z') continue;
      const z = zombieOf(v.id);
      if (!z) continue;
      W('hordeDamageNumber', [z.pos[0], z.pos[1] + 1.4 * (z.boss ? z.boss.scale || 1 : 1), z.pos[2]], Math.max(1, Math.round(nadeDamage(v.dmg, perks, !!z.boss, x.kind, fliesNow(z)))), 'nade');
    }
  }) : null;

  W('setPauseDetails', pauseDetails);
  function dispose() {
    if (disposed) return;
    disposed = true;
    codexFlush(true);
    for (const f of offs) { try { f(); } catch (e) { /* ignore */ } }
    if (offHit) offHit();
    if (offBlast) offBlast();
    if (offPick) offPick();
    if (canRevive) stopRevive();
    interactSig = '';
    W('setHordeInteract', null);
    if (ui) { ui.hide('cards'); ui.hide('horde'); if (ui.hud && typeof ui.hud.set === 'function') ui.hud.set({ status: null, tint: null, debuffFx: [] }); }
    W('closeSwap');
    W('setHordePerks', null);
    W('setPauseDetails', null);
  }

  return {
    apply, frame, dispose, pick, reroll,
    get view() { return last; },
    get perks() { return { ...perks }; },
    get phase() { return phase; },
    get stage() { return stage; },
    get alive() { return myAlive; }
  };
}

/** 점수판(Tab) 데이터: 한 팀 표에 처치·헤드샷·보스·피해·쓰러짐 */
export function hordeScoreboard(v, meId, extra = {}) {
  if (!v) return null;
  return {
    mode: 'zombie', stage: v.stage, elapsed: fmtClock(v.elapsedMs), left: v.left, meId,
    players: v.players.filter((p) => p.connected || p.kills).map((p) => ({
      id: p.id, name: p.name, ttl: p.ttl || '', team: 'owner', kills: p.kills, deaths: p.downs, head: p.heads, boss: p.bossKills, damage: p.damage,
      cards: p.cards.length, alive: p.alive, me: p.id === meId, ping: extra.ping ? extra.ping(p.id) : null
    })),
    ...extra.meta
  };
}
