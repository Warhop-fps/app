/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 요원 기록부의 좀비 물량 막기 도감 칸(요청 2026-12-03). 좀비·보스·특성(증강) 탭에서 만난 것만 이름과 그림이 보이고(못 만난 것은 ???),
 *          칸을 누르면 특징·스펙(체력·이동 속도·피해·공격 간격·거리·처음 나오는 스테이지·경험치·스킬)과 내가 잡은 수·고른 수를 보여 준다.
 *          기록은 account.codex(account/codex.js, 이 기기에만)를 읽고, 스펙은 게임 규칙(horde/rules.js·bosses.js·cards.js)에서 바로 계산한다.
 */
import { h, setText } from './dom.js';
import { uiIcon } from './icons.js';
import { t, fmtNum, getLang } from '../core/i18n.js';
import { ZOMBIE_TYPES, ZOMBIE_IDS, ZOMBIE_XP, HORDE, hpMul, dmgMul, bossHpMul } from '../game/horde/rules.js';
import { BOSSES } from '../game/horde/bosses.js';
import { CARDS, TIERS } from '../game/horde/cards.js';

/** 좀비 종류마다 칸에 보이는 그림(보스·증강은 정의의 icon) */
const ZOMBIE_ICON = Object.freeze({
  walker: '🧟', runner: '🏃', brute: '🦍', spitter: '🤢', bomber: '💣', crawler: '🐛', flyer: '🦇', grabber: '⛓️', witch: '🧙', bird: '🐦', skull: '💀', firebat: '🔥'
});
const TIER_ORDER = Object.freeze(['common', 'rare', 'epic', 'legend']);

const fx = (v) => String(+Number(v).toFixed(2));
const sec = (ms) => fx(ms / 1000);
const day = (at) => (at > 0 ? new Date(at).toLocaleDateString(getLang() === 'en' ? 'en-US' : 'ko-KR') : '-');

/** 도감 칸 목록: kind(z·b·c), id, keys(이 칸에 드는 기록 id들), icon, name. 특성은 같은 묶음(I~IV)을 한 칸으로 */
function zombieEntries() {
  return ZOMBIE_IDS.map((id) => ({ kind: 'z', id, keys: [id], icon: ZOMBIE_ICON[id] || '🧟', name: ZOMBIE_TYPES[id].name }));
}
function bossEntries() {
  return BOSSES.map((b) => ({ kind: 'b', id: b.id, keys: [b.id], icon: b.icon, name: b.name, boss: b }));
}
function perkEntries() {
  const groups = new Map();
  for (const c of CARDS) {
    if (c.retired) continue;
    let g = groups.get(c.family);
    if (!g) { g = { kind: 'c', id: c.family, keys: [], cards: [], icon: c.icon }; groups.set(c.family, g); }
    g.cards.push(c);
    g.keys.push(c.id);
  }
  for (const g of groups.values()) g.name = g.cards.length > 1 ? g.cards[0].name.replace(/\s+(?:I{1,3}|IV)$/, '') : g.cards[0].name;
  return [...groups.values()];
}

/** 이 칸의 기록: 만났는가, 처음 만난 시각(가장 이른), 잡은 수·고른 수 합 */
function recordOf(codex, e) {
  const m = (codex && codex[e.kind]) || {};
  let seen = false, at = 0, n = 0;
  for (const k of e.keys) {
    const r = m[k];
    if (!r) continue;
    seen = true;
    if (r.at > 0 && (!at || r.at < at)) at = r.at;
    n += r.n || 0;
  }
  return { seen, at, n };
}

const row = (label, value) => h('div', { class: 'sk-codex-row' }, h('dt', { text: label }), h('dd', { text: value }));

/** 일반 좀비: 처음 나오는 스테이지 기준 체력·피해(fixedHp·fixed는 그대로) */
function zombieDetail(e, rec) {
  const z = ZOMBIE_TYPES[e.id];
  const stage = Math.max(1, z.from || 1);
  const dmg = (v, fixed) => fmtNum(Math.round(fixed ? v : v * dmgMul(stage)));
  const traits = [];
  if (z.ranged) {
    traits.push(t('codex.trait.ranged', { dmg: dmg(z.ranged.dmg), range: fx(z.ranged.range), sec: sec(z.ranged.every) }));
    if (z.ranged.noHealMs) traits.push(t('codex.trait.curse', { sec: sec(z.ranged.noHealMs) }));
  }
  if (z.explode) traits.push(t('codex.trait.explode', { r: fx(z.explode.radius), dmg: dmg(z.explode.dmg) }));
  if (z.leap) traits.push(t('codex.trait.leap', { up: fx(z.leap.up) }));
  if (z.grab) traits.push(t('codex.trait.grab', { range: fx(z.grab.range), sec: sec(z.grab.every) }));
  if (z.stun) traits.push(t('codex.trait.stun', { sec: sec(z.stun.ms) }));
  if (z.kamikaze) traits.push(t('codex.trait.kamikaze', { r: fx(z.kamikaze.radius), dmg: dmg(z.kamikaze.dmg, z.kamikaze.fixed) }));
  if (z.gas) traits.push(t('codex.trait.gas', { r: fx(z.gas.r), sec: sec(z.gas.ms), dps: dmg(z.gas.dps) }));
  if (z.pogo) traits.push(t('codex.trait.pogo', { r: fx(z.pogo.r * z.scale) }));
  if (z.flying) traits.push(t('codex.trait.flying'));
  if (z.low) traits.push(t('codex.trait.low'));
  const hp = fmtNum(Math.round(z.fixedHp ? z.hp : z.hp * hpMul(stage)));
  return [
    h('p', { class: 'sk-codex-desc', text: t(`codex.zdesc.${e.id}`) }),
    h('dl', { class: 'sk-codex-stats' },
      row(t('codex.hpAt', { stage }), z.fixedHp ? t('codex.hpFixed', { hp }) : hp),
      row(t('codex.speed'), t('codex.speedVal', { v: fx(z.speed) })),
      row(t('codex.damageAt', { stage }), z.damage > 0 ? dmg(z.damage) : t('codex.noMelee')),
      row(t('codex.every'), t('codex.seconds', { v: sec(z.attackMs) })),
      row(t('codex.reach'), t('codex.meters', { v: fx(z.range) })),
      row(t('codex.from'), z.difficulty ? t('codex.fromValDiff', { diff: t(`horde.diff.${z.difficulty}`), stage }) : t('codex.fromVal', { stage })),
      row(t('codex.xp'), fmtNum(ZOMBIE_XP[e.id] || 1)),
      row(t('codex.kills'), fmtNum(rec.n)),
      row(t('codex.firstMet'), day(rec.at))),
    traits.length ? h('div', { class: 'sk-codex-traits' }, h('b', { text: t('codex.traits') }), h('ul', {}, traits.map((x) => h('li', { text: x })))) : null,
    h('p', { class: 'sk-set-hint', text: t('codex.statsNote') })
  ];
}

/** 보스: 처음 나오는 보스 스테이지(일반 보스 bossEvery, 사신 finalEvery, 고정 보스는 그 스테이지) 기준 체력·평타 피해 */
function bossDetail(e, rec) {
  const b = e.boss;
  const stage = b.stage || (b.final ? HORDE.finalEvery : HORDE.bossEvery);
  const hp = fmtNum(Math.round(b.hp * bossHpMul(stage)));
  const melee = fmtNum(Math.round(b.fixedDamage ? b.damage : b.damage * dmgMul(stage)));
  const traits = [];
  if (b.final) traits.push(t('codex.trait.final'));
  if (b.veil === 'dark') traits.push(t('codex.trait.veilDark'));
  if (b.poison) traits.push(t('codex.trait.veilPoison', { dmg: b.poison.dmg, secs: Math.round(b.poison.everyMs / 1000) }));
  if (b.passive) traits.push(t('codex.trait.passive'));
  if (b.pull) traits.push(t('codex.trait.pull', { r: fx(b.pull.r), v: fx(b.pull.speed) }));
  if (b.aura) traits.push(t('codex.trait.aura', { n: b.aura.n || 3, r: fx(b.aura.r), dps: fmtNum(Math.round(b.aura.dps * dmgMul(stage))) }));
  if (b.flying) traits.push(t('codex.trait.flying'));
  if (b.enrage) traits.push(t('codex.trait.enrage', { pct: Math.round(b.enrage.at * 100), speed: fx(b.enrage.speed), dmg: fx(b.enrage.dmg), cd: fx(b.enrage.cd) }));
  return [
    h('p', { class: 'sk-codex-desc', text: b.title }),
    h('dl', { class: 'sk-codex-stats' },
      row(t('codex.hpAt', { stage }), hp),
      row(t('codex.speed'), t('codex.speedVal', { v: fx(b.speed) })),
      row(t('codex.damageAt', { stage }), b.fixedDamage ? t('codex.damageFixed', { v: melee }) : melee),
      row(t('codex.every'), t('codex.seconds', { v: sec(b.attackMs) })),
      row(t('codex.reach'), t('codex.meters', { v: fx(b.range) })),
      row(t('codex.from'), b.stage ? t('codex.fromHard', { diff: t(`horde.diff.${b.difficulty}`), stage }) : b.difficulty ? t('codex.fromBossDiff', { diff: t(`horde.diff.${b.difficulty}`), every: stage }) : t('codex.fromBoss', { every: stage })),
      row(t('codex.xp'), fmtNum(HORDE.bossXp)),
      row(t('codex.kills'), fmtNum(rec.n)),
      row(t('codex.firstMet'), day(rec.at))),
    h('div', { class: 'sk-codex-traits' },
      h('b', { text: t('codex.skills') }),
      h('p', { text: b.skills.map((s) => t(`horde.skill.${s.kind}`)).join(' · ') }),
      traits.length ? h('ul', {}, traits.map((x) => h('li', { text: x }))) : null),
    h('p', { class: 'sk-set-hint', text: t('codex.statsNote') })
  ];
}

/** 특성 묶음: 등급마다 이름·효과·고른 수(못 본 등급은 가린다) */
function perkDetail(e, codex) {
  const m = (codex && codex.c) || {};
  return [
    h('ul', { class: 'sk-codex-perks' }, e.cards.map((c) => {
      const r = m[c.id];
      const tier = TIERS[c.tier];
      return h('li', { class: 'sk-codex-perk' + (r ? '' : ' is-hidden'), style: { '--cd-color': tier ? tier.color : '#c9d4e0' } },
        h('div', { class: 'sk-codex-perkhead' },
          h('span', { class: 'sk-codex-tier', text: tier ? tier.name : c.tier }),
          h('b', { text: r ? c.name : t('codex.unknown') }),
          r ? h('span', { class: 'sk-codex-count', text: t('codex.taken', { n: fmtNum(r.n) }) }) : null),
        h('p', { text: r ? c.desc : t('codex.notSeenTier') }));
    })),
    e.cards[0].max ? h('p', { class: 'sk-set-hint', text: t('codex.maxPick', { n: e.cards[0].max }) }) : null
  ];
}

/** 특성 칸의 테두리 색: 본 등급 중 가장 높은 것 */
function topTierColor(e, codex) {
  const m = (codex && codex.c) || {};
  let best = -1;
  for (const c of e.cards) if (m[c.id]) best = Math.max(best, TIER_ORDER.indexOf(c.tier));
  return best >= 0 ? TIERS[TIER_ORDER[best]].color : null;
}

/** → { el, render(codex) } */
export function createCodexPanel() {
  const TABS = [
    ['z', t('codex.tabZombies'), zombieEntries()],
    ['b', t('codex.tabBosses'), bossEntries()],
    ['c', t('codex.tabPerks'), perkEntries()]
  ];
  let tab = 'z', sel = null, codex = null;

  const progress = h('span', { class: 'sk-codex-progress' });
  const tabsEl = h('div', { class: 'sk-tabs', role: 'tablist', 'aria-label': t('codex.tabs') });
  const tabBtns = TABS.map(([id, label]) => {
    const b = h('button', { type: 'button', class: 'sk-tab', role: 'tab', onclick: () => { tab = id; sel = null; paint(); } }, label);
    tabsEl.append(b);
    return [id, b];
  });
  const list = h('div', { class: 'sk-codex-list' });
  const detail = h('div', { class: 'sk-codex-detail', 'aria-live': 'polite' });
  const el = h('section', { class: 'sk-panel sk-steel sk-codex' },
    h('div', { class: 'sk-my-panelhead' }, h('h2', { class: 'sk-panel-title' }, uiIcon('skull'), t('codex.title')), progress),
    tabsEl,
    h('div', { class: 'sk-codex-body' }, list, detail),
    h('p', { class: 'sk-set-hint', text: t('codex.note') }));

  function paint() {
    const entries = TABS.find(([id]) => id === tab)[2];
    for (const [id, b] of tabBtns) { b.classList.toggle('is-on', id === tab); b.setAttribute('aria-selected', String(id === tab)); }
    let found = 0;
    const items = entries.map((e) => {
      const rec = recordOf(codex, e);
      if (rec.seen) found++;
      const on = sel === e.id;
      const color = e.kind === 'c' && rec.seen ? topTierColor(e, codex) : null;
      return h('button', {
        type: 'button', class: 'sk-codex-item' + (rec.seen ? ' is-seen' : '') + (on ? ' is-on' : ''), 'aria-pressed': String(on),
        style: color ? { '--cd-color': color } : null, onclick: () => { sel = e.id; paint(); }
      },
      h('span', { class: 'sk-codex-ico', text: rec.seen ? e.icon : '?' }),
      h('span', { class: 'sk-codex-name', text: rec.seen ? e.name : t('codex.unknown') }),
      rec.seen && rec.n > 0 && e.kind !== 'c' ? h('span', { class: 'sk-codex-count', text: fmtNum(rec.n) }) : null);
    });
    list.replaceChildren(...items);
    setText(progress, t('codex.progress', { n: found, total: entries.length }));
    const e = entries.find((x) => x.id === sel);
    if (!e) { detail.replaceChildren(h('p', { class: 'sk-set-hint', text: t('codex.pickHint') })); return; }
    const rec = recordOf(codex, e);
    const head = h('div', { class: 'sk-codex-dhead' }, h('span', { class: 'sk-codex-ico', text: rec.seen ? e.icon : '?' }), h('b', { text: rec.seen ? e.name : t('codex.unknown') }));
    if (!rec.seen) { detail.replaceChildren(head, h('p', { class: 'sk-set-hint', text: t(e.kind === 'c' ? 'codex.unknownPerk' : 'codex.unknownZombie') })); return; }
    const body = e.kind === 'z' ? zombieDetail(e, rec) : e.kind === 'b' ? bossDetail(e, rec) : perkDetail(e, codex);
    if (e.kind === 'c') body.push(h('p', { class: 'sk-set-hint', text: `${t('codex.firstSeen')} · ${day(rec.at)}` }));
    detail.replaceChildren(head, ...body.filter(Boolean));
  }

  return {
    el,
    /** codex = account.codex(없으면 빈 도감) */
    render(c) { codex = c || null; paint(); }
  };
}
