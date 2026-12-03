/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 데이터로 그린 미니맵 약도(위에서 본 평면도)와 크게 보기 내용. 벽·낮은 엄폐물·2층·경사로·물·움직이는 장치를 층으로 나눠 칠하고,
 *          출발 지점·폭탄 구역·길목·좀비 출입구·점프 패드·순간이동 문·점프 코스를 표시한다. 크게 보기에는 요소마다 설명과 주요 위치 목록을 붙인다.
 */
import { h, svg } from './dom.js';
import { t, loc } from '../core/i18n.js';

/** 지형 층(그리는 순서). deck = 바닥보다 높은 바닥(2층 통로·지붕·발판) */
const LAYERS = ['water', 'deck', 'ramp', 'cover', 'wall'];
/** 이 높이(m) 이하로 끝나는 것은 바닥 무늬로 보고 그리지 않는다 */
const FLAT_TOP = 0.15;
/** 이 높이(m) 이하로 끝나는 땅 위 물체는 낮은 엄폐물 */
const COVER_TOP = 1.5;
/** 이 높이(m) 이상에 떠 있고 이 두께(m) 이하인 판은 2층 바닥·지붕 */
const DECK_Y = 1, DECK_H = 0.6;
/** 움직이는 장치 id → 종류(maps.mover.*) */
const MOVER_KINDS = [['lift', /lift/], ['shutter', /shutter/], ['cart', /cart/], ['door', /door/], ['sled', /sled/]];

const r2 = (v) => Math.round(v * 100) / 100;
const finite = (...vs) => vs.every((v) => Number.isFinite(v));

function sizeOf(data) {
  const sx = Number(data && data.size && data.size.x), sz = Number(data && data.size && data.size.z);
  return sx > 0 && sz > 0 && finite(sx, sz) ? { sx, sz } : null;
}

/** 맵 id → 원본 맵 데이터(ctx.mapData 같은 { id: data } 표). 없거나 물려받은 항목('__proto__')이면 null */
export function mapDataOf(table, id) {
  return table && typeof id === 'string' && Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null;
}

/** 약도를 그릴 수 있는 맵 데이터인가(대체 맵은 테스트 맵 복제본이라 그리지 않는다) */
export function canSketch(data) {
  return !!(data && typeof data === 'object' && !data.fallback && Array.isArray(data.solids) && data.solids.length && sizeOf(data));
}

function classify(s, jump) {
  if (!s || s.mat === 'clip') return null;
  if (s.mat === 'water') return 'water';
  const y = Number(s.y) || 0, hh = Number(s.h) || 0, top = y + hh;
  if (top <= FLAT_TOP) return null;
  if (jump) return 'deck';                       // 점프 코스는 모두 디딤 발판
  if (s.type === 'ramp') return 'ramp';
  if (y >= DECK_Y && hh <= DECK_H) return 'deck';
  if (y < DECK_Y && top <= COVER_TOP) return 'cover';
  return 'wall';
}

/** 맵 경계로 자른 상자 → path 조각. 경계 밖이면 '' */
function rectPath(cx, cz, w, d, hx, hz) {
  if (!finite(cx, cz, w, d)) return '';
  const x0 = Math.max(cx - w / 2, -hx), x1 = Math.min(cx + w / 2, hx);
  const z0 = Math.max(cz - d / 2, -hz), z1 = Math.min(cz + d / 2, hz);
  if (x1 <= x0 || z1 <= z0) return '';
  return `M${r2(x0)} ${r2(z0)}H${r2(x1)}V${r2(z1)}H${r2(x0)}Z`;
}

function circlePath(cx, cz, r, hx, hz) {
  if (!finite(cx, cz, r) || r <= 0 || Math.abs(cx) > hx + r || Math.abs(cz) > hz + r) return '';
  return `M${r2(cx - r)} ${r2(cz)}a${r2(r)} ${r2(r)} 0 1 0 ${r2(2 * r)} 0a${r2(r)} ${r2(r)} 0 1 0 ${r2(-2 * r)} 0Z`;
}

const pointOk = (p) => p && finite(Number(p.x), Number(p.z));
const list = (v) => (Array.isArray(v) ? v : []);

/** 맵 데이터 → 그릴 것(지형 path·장치·표식·이름 붙은 위치). 같은 데이터는 한 번만 계산한다 */
const plans = new WeakMap();
function planOf(data) {
  let p = plans.get(data);
  if (p) return p;
  const { sx, sz } = sizeOf(data);
  const hx = sx / 2, hz = sz / 2;
  const jump = !!(data.jump && typeof data.jump === 'object');
  const parts = Object.fromEntries(LAYERS.map((k) => [k, []]));
  for (const s of data.solids) {
    const k = classify(s, jump);
    if (!k) continue;
    const d = s.type === 'cyl' ? circlePath(s.x, s.z, s.r, hx, hz) : rectPath(s.x, s.z, s.w, s.d, hx, hz);
    if (d) parts[k].push(d);
  }
  const movers = list(data.movers).filter((m) => m && finite(m.x, m.z, m.w, m.d));
  const kinds = [];
  for (const m of movers) {
    const kind = (MOVER_KINDS.find(([, re]) => re.test(String(m.id || ''))) || ['other'])[0];
    if (!kinds.includes(kind)) kinds.push(kind);
  }
  const mission = data.mission && typeof data.mission === 'object' ? data.mission : null;
  const horde = data.horde && typeof data.horde === 'object' ? data.horde : null;
  const course = jump ? data.jump : null;
  const spawns = data.spawns && typeof data.spawns === 'object' ? data.spawns : {};
  // 이름 붙은 위치: 폭탄 구역은 글자(A·B), 나머지는 1부터 번호
  const points = [];
  let no = 0;
  for (const s of list(mission && mission.sites)) if (pointOk(s)) points.push({ kind: 'site', label: String(s.id || '?'), src: s, x: s.x, z: s.z, w: s.w, d: s.d });
  for (const l of list(data.lanes)) if (l && pointOk(l.choke)) points.push({ kind: 'lane', label: String(++no), src: l, x: l.choke.x, z: l.choke.z });
  for (const g of list(horde && horde.gates)) if (pointOk(g)) points.push({ kind: 'gate', label: String(++no), src: g, x: g.x, z: g.z });
  for (const c of list(course && course.checkpoints)) if (pointOk(c)) points.push({ kind: 'check', label: String(++no), src: c, x: c.x, z: c.z, w: c.w, d: c.d });
  p = {
    sx, sz, hx, hz, jump,
    paths: Object.fromEntries(LAYERS.map((k) => [k, parts[k].join('')])),
    movers, kinds,
    // 출발 지점: 점프 코스는 출발 표시로 대신하고, 좀비 맵은 함께 버티는 사람 쪽(owner)만 쓴다
    owner: jump ? [] : list(spawns.owner).filter(pointOk),
    charterer: jump || horde ? [] : list(spawns.charterer).filter(pointOk),
    horde: !!horde,
    pads: list(data.pads).filter((q) => pointOk(q) && finite(q.w, q.d)),
    portals: list(data.portals).filter((q) => pointOk(q) && finite(q.w, q.d)),
    start: course && pointOk(course.start) ? course.start : null,
    finish: course && pointOk(course.finish) ? course.finish : null,
    route: course ? list(course.route).filter((q) => Array.isArray(q) && finite(Number(q[0]), Number(q[2]))) : [],
    points,
  };
  plans.set(data, p);
  return p;
}

const sq = (x, z, w, d, cls) => svg('rect', { x: r2(x - w / 2), y: r2(z - d / 2), width: r2(w), height: r2(d), class: cls });
const dot = (x, z, r, cls) => svg('circle', { cx: r2(x), cy: r2(z), r: r2(r), class: cls });
const label = (x, z, size, text, cls) => svg('text', { x: r2(x), y: r2(z), 'font-size': r2(size), 'text-anchor': 'middle', 'dominant-baseline': 'central', class: cls, text });

/**
 * 미니맵 약도 SVG. 위에서 본 맵(+x 오른쪽, +z 아래). detail이면 크게 보기용으로 번호 표식을 붙이고 점을 작게 그린다.
 * canSketch(data)가 참일 때만 부른다.
 */
export function mapSketch(data, { detail = false, cls = '', title = '' } = {}) {
  const p = planOf(data);
  const span = Math.max(p.sx, p.sz);
  const pad = span * 0.03;
  const kids = [svg('rect', { x: r2(-p.hx), y: r2(-p.hz), width: r2(p.sx), height: r2(p.sz), class: 'sk-ms-ground' })];
  for (const k of LAYERS) if (p.paths[k]) kids.push(svg('path', { d: p.paths[k], class: 'sk-ms-' + k }));
  for (const m of p.movers) kids.push(sq(m.x, m.z, m.w, m.d, 'sk-ms-mover'));
  for (const q of p.pads) kids.push(sq(q.x, q.z, q.w, q.d, 'sk-ms-pad'));
  for (const q of p.portals) kids.push(sq(q.x, q.z, Math.max(q.w, span * 0.012), Math.max(q.d, span * 0.012), 'sk-ms-portal'));
  if (p.route.length > 1) kids.push(svg('polyline', { points: p.route.map((q) => `${r2(q[0])},${r2(q[2])}`).join(' '), class: 'sk-ms-route' }));
  if (p.finish) kids.push(sq(p.finish.x, p.finish.z, Number(p.finish.w) || span * 0.05, Number(p.finish.d) || span * 0.05, 'sk-ms-finish'));
  const siteFont = span * (detail ? 0.045 : 0.08);
  for (const pt of p.points) {
    if (pt.kind === 'site') {
      kids.push(sq(pt.x, pt.z, Number(pt.w) || span * 0.1, Number(pt.d) || span * 0.1, 'sk-ms-site'));
      kids.push(label(pt.x, pt.z, siteFont, pt.label, 'sk-ms-site-label'));
    } else if (pt.kind === 'check' && finite(pt.w, pt.d)) kids.push(sq(pt.x, pt.z, pt.w, pt.d, 'sk-ms-check'));
    else if (pt.kind === 'gate') kids.push(dot(pt.x, pt.z, span * (detail ? 0.012 : 0.02), 'sk-ms-gate'));
  }
  const spawnR = span * (detail ? 0.009 : 0.016);
  for (const s of p.owner) kids.push(dot(s.x, s.z, spawnR, 'sk-ms-owner'));
  for (const s of p.charterer) kids.push(dot(s.x, s.z, spawnR, 'sk-ms-charterer'));
  if (p.start) kids.push(dot(p.start.x, p.start.z, span * (detail ? 0.014 : 0.024), 'sk-ms-start'));
  if (detail) {
    // 번호 표식: 크게 보기의 '주요 위치' 목록과 같은 번호
    const br = span * 0.02;
    for (const pt of p.points) {
      if (pt.kind === 'site') continue;
      kids.push(dot(pt.x, pt.z, br, 'sk-ms-badge'), label(pt.x, pt.z, br * 1.15, pt.label, 'sk-ms-badge-label'));
    }
    const tagSize = span * 0.026;
    const tag = (x, z, text) => { const el = label(x, z, tagSize, text, 'sk-ms-tag'); el.setAttribute('stroke-width', String(r2(tagSize * 0.25))); return el; };
    if (p.start) kids.push(tag(p.start.x, p.start.z - span * 0.035, t('maps.el.start')));
    if (p.finish) kids.push(tag(p.finish.x, p.finish.z, t('maps.el.finish')));
  }
  return svg('svg', {
    viewBox: `${r2(-p.hx - pad)} ${r2(-p.hz - pad)} ${r2(p.sx + pad * 2)} ${r2(p.sz + pad * 2)}`,
    class: 'sk-mapsketch' + (detail ? ' is-detail' : '') + (cls ? ' ' + cls : ''),
    role: title ? 'img' : null, 'aria-label': title || null, 'aria-hidden': title ? null : 'true', focusable: 'false',
  }, kids);
}

/** 범례 한 줄: 색 견본 · 이름(· 수) · 설명 */
function legendRow(sw, name, desc, count) {
  return h('li', { class: 'sk-mapzoom-item' },
    h('span', { class: 'sk-ms-sw sk-ms-sw--' + sw, 'aria-hidden': 'true' }),
    h('span', { class: 'sk-mapzoom-item-text' },
      h('b', { text: count ? `${name} · ${t('maps.count', { n: count })}` : name }),
      h('span', { text: desc })));
}

/** 크게 보기 내용: 큰 약도 · 전체 설명 · 크기 · 요소별 설명 · 주요 위치 목록 */
export function mapDetail(m, data) {
  const p = planOf(data);
  const name = loc(m, 'name') || loc(data, 'name') || String(m.id || '');
  const desc = loc(m, 'desc') || loc(data, 'desc') || '';
  const tag = loc(m, 'tag') || '';
  const legend = [];
  const terrain = p.jump ? [['deck', 'platform']] : [['wall', 'wall'], ['cover', 'cover'], ['deck', 'deck'], ['ramp', 'ramp']];
  for (const [layer, key] of terrain) if (p.paths[layer]) legend.push(legendRow(layer, t('maps.el.' + key), t('maps.el.' + key + 'Desc')));
  if (p.paths.water) legend.push(legendRow('water', t('maps.el.water'), t(p.jump ? 'maps.el.waterJumpDesc' : 'maps.el.waterDesc')));
  if (p.movers.length) {
    const kinds = p.kinds.map((k) => t('maps.mover.' + k)).join(' · ');
    legend.push(legendRow('mover', t('maps.el.mover'), t('maps.el.moverDesc', { kinds }), p.movers.length));
  }
  if (p.horde) {
    if (p.owner.length) legend.push(legendRow('owner', t('maps.el.coopSpawn'), t('maps.el.coopSpawnDesc'), p.owner.length));
  } else {
    if (p.owner.length) legend.push(legendRow('owner', t('maps.el.ownerSpawn'), t('maps.el.ownerSpawnDesc'), p.owner.length));
    if (p.charterer.length) legend.push(legendRow('charterer', t('maps.el.chartererSpawn'), t('maps.el.chartererSpawnDesc'), p.charterer.length));
  }
  const countOf = (kind) => p.points.filter((q) => q.kind === kind).length;
  if (countOf('site')) legend.push(legendRow('site', t('maps.el.site'), t('maps.el.siteDesc'), countOf('site')));
  if (countOf('lane')) legend.push(legendRow('badge', t('maps.el.lane'), t('maps.el.laneDesc'), countOf('lane')));
  if (countOf('gate')) legend.push(legendRow('gate', t('maps.el.gate'), t('maps.el.gateDesc'), countOf('gate')));
  if (p.pads.length) legend.push(legendRow('pad', t('maps.el.pad'), t('maps.el.padDesc'), p.pads.length));
  if (p.portals.length) legend.push(legendRow('portal', t('maps.el.portal'), t('maps.el.portalDesc'), p.portals.length));
  if (p.start) legend.push(legendRow('start', t('maps.el.start'), t('maps.el.startDesc')));
  if (countOf('check')) legend.push(legendRow('check', t('maps.el.check'), t('maps.el.checkDesc'), countOf('check')));
  if (p.finish) legend.push(legendRow('finish', t('maps.el.finish'), t('maps.el.finishDesc')));
  if (p.route.length > 1) legend.push(legendRow('route', t('maps.el.route'), t('maps.el.routeDesc')));

  const KIND_NAME = { site: 'maps.el.site', lane: 'maps.el.lane', gate: 'maps.el.gate', check: 'maps.el.check' };
  const points = p.points.map((q) => h('li', { class: 'sk-mapzoom-point' },
    h('span', { class: 'sk-mapzoom-no' + (q.kind === 'site' ? ' is-site' : ''), text: q.label, 'aria-hidden': 'true' }),
    h('span', { class: 'sk-mapzoom-item-text' },
      h('b', { text: loc(q.src, 'name') || String(q.src.id || q.label) }),
      h('span', { text: t(KIND_NAME[q.kind]) }))));

  return h('div', { class: 'sk-mapzoom' },
    h('div', { class: 'sk-mapzoom-art' }, mapSketch(data, { detail: true, title: t('maps.sketchAria', { name }) })),
    h('div', { class: 'sk-mapzoom-info' },
      desc ? h('p', { class: 'sk-mapzoom-desc', text: desc }) : null,
      h('p', { class: 'sk-mapzoom-meta' },
        h('span', { text: t('maps.size', { x: r2(p.sx), z: r2(p.sz) }) }),
        tag ? h('span', { class: 'sk-mapcard-tag', text: tag }) : null),
      h('p', { class: 'sk-mapzoom-hint', text: t('maps.orient') }),
      legend.length ? h('section', { class: 'sk-mapzoom-sec' },
        h('h3', { class: 'sk-mapzoom-h', text: t('maps.legendTitle') }),
        h('ul', { class: 'sk-mapzoom-list' }, legend)) : null,
      points.length ? h('section', { class: 'sk-mapzoom-sec' },
        h('h3', { class: 'sk-mapzoom-h', text: t('maps.pointsTitle') }),
        h('ol', { class: 'sk-mapzoom-list' }, points)) : null));
}
