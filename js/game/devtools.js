/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 로컬 개발 도구 창(F10, localhost·127.0.0.1에서만 main.js가 불러온다). 좀비 모드 연습장(혼자 하기)에서 보스·좀비를 내 앞에 소환하고,
 *          보스가 고른 스킬만 쓰게 하거나 지금 쓰게 하고, 무적·모두 처치를 켠다. F3·F4·F6 디버그 도구도 단추로 켜고 끈다.
 *          멀티 좀비 방은 서버가 판정하므로 여기서 건드리지 않는다. 배포 주소에서는 불러오지 않는다.
 */
/**
 *   const tools = createDevtools(ctx, { debug });   // debug = engine/debug.js createDebug 결과(toggle·isOn)
 *   tools.dispose();
 */
import { BOSSES, SKILL_NAMES } from './horde/bosses.js';
import { ZOMBIE_TYPES } from './horde/rules.js';
import { isTextEntry } from '../engine/debug.js';

/** 혼자 소환하면 노릴 대상이 없어 움직이지 못하는 좀비(자폭 새·해골 유도탄·화염 박쥐는 나올 때 대상을 정한다) */
const NO_SUMMON = new Set(['bird', 'skull', 'firebat']);

const el = (tag, style, text) => {
  const e = document.createElement(tag);
  if (style) Object.assign(e.style, style);
  if (text != null) e.textContent = text;
  return e;
};
const BTN = { font: 'inherit', padding: '3px 8px', border: '1px solid #3a4756', borderRadius: '3px', background: '#18202a', color: '#d8e1ea', cursor: 'pointer' };
const FIELD = { font: 'inherit', padding: '2px 4px', border: '1px solid #3a4756', borderRadius: '3px', background: '#0b0f14', color: '#d8e1ea' };
const ROW = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', margin: '4px 0' };

export function createDevtools(ctx, { debug = null } = {}) {
  let win = null;
  let god = false;
  let disposed = false;

  /** 지금 돌고 있는 좀비 모드 연습장의 시뮬레이션(혼자 하기). 없으면 null */
  function horde() {
    const run = ctx.practice && ctx.practice.run;
    const D = run && run.director;
    return D && D.mode === 'zombie' && D.internals ? D.internals : null;
  }
  /** 내 앞 dist m(바닥 높이는 내 발) */
  function ahead(dist) {
    const st = ctx.player && ctx.player.state;
    if (!st || !st.pos) return null;
    const yaw = st.yaw || 0;
    return [st.pos[0] - Math.sin(yaw) * dist, st.pos[1], st.pos[2] - Math.cos(yaw) * dist];
  }

  // 무적: 틱마다 체력을 채우고 무적 시간을 늘린다(꺼지면 무적 시간을 지운다)
  const offTick = typeof ctx.onTick === 'function' ? ctx.onTick(() => {
    if (!god) return;
    const I = horde();
    if (!I) return;
    for (const P of I.players.values()) { P.invulnUntil = Infinity; if (P.alive !== false) P.hp = P.maxHp; }
  }, 50) : null;

  function build() {
    const root = el('div', {
      position: 'fixed', right: '12px', top: '12px', zIndex: '2147483001', width: '340px', maxHeight: 'calc(100vh - 24px)', overflowY: 'auto',
      padding: '10px 12px', borderRadius: '6px', background: 'rgba(8, 12, 18, 0.94)', boxShadow: '0 0 0 1px #3a4756, 0 8px 24px rgba(0,0,0,.5)',
      color: '#d8e1ea', font: "13px/1.4 'Pretendard Variable', system-ui, sans-serif", pointerEvents: 'auto', userSelect: 'none'
    });
    root.className = 'skala-devtools';
    const status = el('div', { fontSize: '12px', color: '#8494a6', margin: '2px 0 6px' });
    const say = (text, ok = true) => { status.textContent = text; status.style.color = ok ? '#8fd18f' : '#ff9d97'; };
    const head = el('div', { display: 'flex', justifyContent: 'space-between', alignItems: 'center' });
    head.append(el('b', { fontSize: '14px' }, '개발 도구 (F10)'), button('닫기', close));
    root.append(head, status);

    // ---------- 디버그 표시 ----------
    if (debug && typeof debug.toggle === 'function') {
      const row = el('div', ROW);
      for (const [name, label] of [['panel', 'F3 상태'], ['hit', 'F4 판정 부위'], ['wire', 'F6 충돌체']]) {
        const b = button(label, () => { debug.toggle(name); paint(); });
        const paint = () => { b.style.borderColor = debug.isOn(name) ? '#e8a33d' : '#3a4756'; };
        paint();
        row.append(b);
      }
      root.append(section('디버그 표시'), row);
    }

    // ---------- 좀비 모드 ----------
    root.append(section('좀비 모드 (혼자 하기 연습장)'));
    const dist = Object.assign(el('input', { ...FIELD, width: '52px' }), { type: 'number', min: '2', max: '60', value: '12' });
    const distRow = el('div', ROW);
    distRow.append(el('span', null, '내 앞 거리(m)'), dist);
    root.append(distRow);

    const bossSel = select(BOSSES.map((b) => [b.id, `${b.icon} ${b.name}`]));
    const skillSel = select([]);
    const fillSkills = () => {
      const b = BOSSES.find((x) => x.id === bossSel.value);
      skillSel.replaceChildren(...[['', '스킬: 원래대로'], ...((b && b.skills) || []).map((s) => [s.kind, `이 스킬만: ${SKILL_NAMES[s.kind] || s.kind}`])]
        .map(([v, text]) => Object.assign(el('option', null, text), { value: v })));
    };
    bossSel.addEventListener('change', fillSkills);
    fillSkills();
    const bossRow = el('div', ROW);
    bossRow.append(bossSel, skillSel, button('보스 소환', () => {
      const I = horde();
      if (!I) return say('좀비 모드 연습장에서만 쓸 수 있어요', false);
      const at = ahead(Number(dist.value) || 12);
      if (!at) return say('내 위치를 몰라요', false);
      const Z = I.spawn({ boss: bossSel.value }, at);
      onlySkill(I, Z, skillSel.value);
      say(`${Z.boss.name} 소환`);
    }), button('스킬 지금 쓰기', () => {
      const I = horde();
      if (!I) return say('좀비 모드 연습장에서만 쓸 수 있어요', false);
      let n = 0;
      for (const Z of I.zombies.values()) {
        if (!Z.boss || Z.state === 'dead') continue;
        const kind = skillSel.value;
        Z.boss.skills.forEach((s, i) => { if (!kind || s.kind === kind) { Z.skillReady[i] = 0; n++; } });
        if (Z.state === 'rise') Z.until = I.S.clock;
      }
      say(n ? `보스 스킬 ${n}개를 지금 쓰게 했어요(거리가 맞아야 씀)` : '살아 있는 보스가 없어요', !!n);
    }));
    root.append(bossRow);

    const types = Object.values(ZOMBIE_TYPES).filter((z) => !NO_SUMMON.has(z.id));
    const zSel = select(types.map((z) => [z.id, z.name]));
    const zCount = Object.assign(el('input', { ...FIELD, width: '44px' }), { type: 'number', min: '1', max: '40', value: '5' });
    const zRow = el('div', ROW);
    zRow.append(zSel, zCount, button('좀비 소환', () => {
      const I = horde();
      if (!I) return say('좀비 모드 연습장에서만 쓸 수 있어요', false);
      const n = Math.max(1, Math.min(40, Number(zCount.value) | 0));
      const base = Number(dist.value) || 12;
      for (let i = 0; i < n; i++) {
        const at = ahead(base + (i % 5) * 1.2);
        if (!at) return say('내 위치를 몰라요', false);
        at[0] += (Math.floor(i / 5) - 1) * 1.5;
        I.spawn({ type: zSel.value }, at);
      }
      say(`${ZOMBIE_TYPES[zSel.value].name} ${n}마리 소환`);
    }));
    root.append(zRow);

    const godBox = Object.assign(el('input'), { type: 'checkbox', checked: god });
    godBox.addEventListener('change', () => {
      god = godBox.checked;
      const I = horde();
      if (!god && I) for (const P of I.players.values()) P.invulnUntil = 0;
      say(god ? '무적 켬' : '무적 끔');
    });
    const godLabel = el('label', { display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' });
    godLabel.append(godBox, document.createTextNode('무적(체력 고정)'));
    const miscRow = el('div', ROW);
    miscRow.append(godLabel, button('모두 처치', () => {
      const I = horde();
      if (!I) return say('좀비 모드 연습장에서만 쓸 수 있어요', false);
      let n = 0;
      for (const Z of [...I.zombies.values()]) if (Z.state !== 'dead') { I.kill(Z); n++; }
      say(`${n}마리 처치`);
    }));
    root.append(miscRow);
    root.append(el('div', { fontSize: '11px', color: '#7d8da0', marginTop: '6px' },
      '좀비 모드 연습장: ?sandbox=restarea&mode=zombie (전체 화면은 설정에서). 창이 열려 있으면 마우스 잠금이 풀린다.'));
    say(horde() ? '좀비 모드 연습장이 돌고 있어요' : '좀비 모드 연습장에 들어가면 소환할 수 있어요', !!horde());
    return root;
  }

  /** 보스가 kind 스킬만 쓰게 한다(나머지는 막는다). kind가 비어 있으면 그대로. 막 나와 일어나는 중이면 바로 움직이게 한다 */
  function onlySkill(I, Z, kind) {
    if (!Z || !Z.boss) return;
    if (Z.state === 'rise') Z.until = I.S.clock;
    if (!kind) return;
    Z.skillReady = Z.boss.skills.map((s) => (s.kind === kind ? 0 : Infinity));
  }

  function section(text) { return el('div', { marginTop: '8px', fontWeight: '800', fontSize: '12px', color: '#e8a33d' }, text); }
  function button(text, fn) {
    const b = el('button', BTN, text);
    b.type = 'button';
    b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
    return b;
  }
  function select(items) {
    const s = el('select', FIELD);
    for (const [v, text] of items) s.append(Object.assign(el('option', null, text), { value: v }));
    return s;
  }

  function open() {
    if (win) return;
    win = build();
    ((ctx.ui && ctx.ui.app) || document.body).append(win);
    if (ctx.input && typeof ctx.input.exitLock === 'function') ctx.input.exitLock();   // 창을 누를 수 있게 마우스 잠금을 푼다
    ctx.bus.emit('devtools:visibility');
  }
  function close() {
    if (!win) return;
    win.remove();
    win = null;
    ctx.bus.emit('devtools:visibility');
  }
  function onKeyDown(e) {
    if (e.code !== 'F10' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (isTextEntry(e.target) && !(win && win.contains(e.target))) return;
    e.preventDefault();   // 브라우저 메뉴 대신 개발 도구 창
    e.stopPropagation();
    if (!e.repeat) { if (win) close(); else open(); }
  }
  window.addEventListener('keydown', onKeyDown, { capture: true });

  return {
    open, close,
    get isOpen() { return !!win; },
    dispose() {
      if (disposed) return;
      disposed = true;
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      if (offTick) offTick();
      close();
    }
  };
}
