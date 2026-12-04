/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 꾸밈(보기만 하는 것, 충돌 없음). 충돌 도형을 읽어 벽과 바닥이 만나는 그늘, 얼룩·균열 데칼, 상자 테두리와 담 갓돌,
 *          벽에 붙는 설비, 맵 밖 건물·나무, 먼 경치 띠, 구름을 저절로 만든다. 맵마다 메시 다섯 안팎(그리기 호출 다섯 안팎)이다.
 */
/**
 * Warhop — 맵 꾸밈
 *
 *   const dress = createDress(cfg, col, { group, batch, decor, low });   // cfg = maps/dress/index.js dressFor(data), null이면 아무것도 하지 않는다
 *   dress.tag(batch, v0, collider)   builder가 도형 하나를 배치에 넣을 때마다 부른다(그 도형의 정점 범위를 적어 둔다)
 *   dress.attach(batch, geometry)    배치를 메시로 만들 때 부른다(정점 속성 aDress를 단다: engine/surface.js)
 *   dress.fadeBorder(material)       맵 끝 표시 벽을 가까이 갔을 때만 보이게 한다
 *   dress.skin(mat)                  그 재질의 벽면에 대신 입힐 꾸밈 재질 이름 또는 null(윗면은 원래 재질 그대로)
 *   const built = dress.build()      → { update(dt, t), dispose(), stats: { drawCalls, triangles, decals, props } }
 *
 * 규칙: 여기서 만드는 것은 모두 충돌이 없다. 그래서 사람이 다니는 자리에는 몸을 가릴 만한 것을 두지 않는다
 *   (바닥 데칼, 높이 2.4 m 위의 벽 설비, 벽에 납작하게 붙는 것, 맵 밖 경치만 만든다). 충돌 도형은 건드리지 않는다.
 * 무작위 배치는 맵 id로 씨앗을 정해 누구 화면에서나 같은 자리에 나온다.
 */
import * as THREE from 'three';
import { GeoBatch } from './geom.js';
import { rampHeight } from './physics.js';
import { getDecalAtlas, makeBackdropTexture, makeCloudTexture } from './dress-atlas.js';
import { createPropKit, WALL_PROPS } from './dress-props.js';

const TAU = Math.PI * 2;
const HIDDEN_MATS = new Set(['invisible', 'water', 'glass', 'neon_cyan', 'neon_pink']);
/** 그려지지 않는 충돌체: 숨은 재질이거나 열차 객실(좀비 모드 지하철, 열차가 서 있을 때만 있다) */
const hiddenSolid = (c) => HIDDEN_MATS.has(c.mat) || !!c.train;
const WALL_MATS = new Set(['brick', 'plaster', 'concrete', 'stone', 'white', 'steel', 'container_red', 'tank', 'metal_dark', 'rust', 'yellow', 'sand']);
const COPING_MATS = new Set(['brick', 'plaster', 'concrete', 'stone', 'white']);
const HARD_FLOORS = new Set(['asphalt', 'concrete', 'stone', 'tile', 'deck', 'steel', 'white', 'brick', 'plaster']);
const SOFT_FLOORS = new Set(['sand', 'wood', 'wood_dark', 'grass', 'moss']);
const LIMIT = { skirtQuads: 5200, groundDecals: 170, wallDecals: 230, fixtures: 46, debris: 26, frames: 90, copings: 160, blocks: 46, scatter: 90 };
const BODY_CLEAR = 2.45;     // 벽 설비의 가장 낮은 자리(바닥에서, m). 뛰어도 머리가 닿지 않는다

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (R, list) => list[Math.floor(R() * list.length) % list.length];

/** 데칼 한 묶음: 사각형마다 아틀라스 칸과 RGBA 정점색 */
class DecalBatch {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; this.n = 0; this.quads = 0; }
  /** p0→p1→p2→p3는 앞에서 봤을 때 반시계. uv는 (u0,v0) (u1,v0) (u1,v1) (u0,v1) */
  quad(p0, p1, p2, p3, n, cell, rgba) {
    const i = this.n;
    for (const p of [p0, p1, p2, p3]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(rgba[0], rgba[1], rgba[2], rgba[3]); }
    this.uv.push(cell[0], cell[1], cell[2], cell[1], cell[2], cell[3], cell[0], cell[3]);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    this.n += 4; this.quads++;
  }
  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4));
    geo.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    geo.computeBoundingSphere();
    return geo;
  }
}

const NONE = Object.freeze({
  on: false, theme() {}, tag() {}, attach() {}, fadeBorder() {}, skin: () => null,
  build: () => ({ update() {}, dispose() {}, stats: { drawCalls: 0, triangles: 0, decals: 0, props: 0 } })
});

/**
 * @param {object|null} cfg 꾸밈 설정(maps/dress/index.js). null이나 off면 아무것도 하지 않는다
 * @param {object} col buildCollision 결과
 * @param {{group:THREE.Object3D, batch:(mat:string)=>GeoBatch, decor?:object[], low?:boolean, id?:string}} env
 */
export function createDress(cfg, col, env) {
  if (!cfg || cfg.off || typeof document === 'undefined') return NONE;
  const { world, bounds, solidColliders } = col;
  const theme = col.theme;
  const low = !!env.low;
  const R = rng(hashStr(String(env.id || 'map')) ^ 0x5bd1e995);
  const visible = solidColliders.filter((c) => !hiddenSolid(c));
  const disposables = [];
  const marks = new Map();     // GeoBatch → [[v0, v1, collider]]
  const info = new Map();      // collider → { base, top, grounded, exposed }
  const qbuf = [];

  /* ---------------- 충돌 도형 읽기(보이는 것만) ---------------- */

  const covers = (c, x, z) => {
    if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) return false;
    if (c.kind === 'cyl') { const dx = x - c.x, dz = z - c.z; return dx * dx + dz * dz <= c.r * c.r; }
    return true;
  };
  const topAt = (c, x, z) => (c.kind === 'ramp' ? rampHeight(c, x, z) : c.maxY);
  const shown = (c) => !hiddenSolid(c) && !c.dynamic;
  /** (x,z)에서 limit 이하인 가장 높은 보이는 윗면과 그 도형. 없으면 { y: -Infinity } */
  function floorUnder(x, z, limit) {
    let y = -Infinity, hit = null;
    for (const c of world.query(x, z, x, z, qbuf)) {
      if (!shown(c) || !covers(c, x, z)) continue;
      const t = topAt(c, x, z);
      if (t <= limit && t > y) { y = t; hit = c; }
    }
    return { y, hit };
  }
  /** (x,z)의 y0~y1 사이를 보이는 도형이 차지하는가 */
  function blockedAt(x, z, y0, y1, self) {
    for (const c of world.query(x, z, x, z, qbuf)) {
      if (c === self || !shown(c) || !covers(c, x, z)) continue;
      if (c.minY < y1 && topAt(c, x, z) > y0) return true;
    }
    return false;
  }
  const inPlay = (x, z, pad = 0) => x >= bounds.minX - pad && x <= bounds.maxX + pad && z >= bounds.minZ - pad && z <= bounds.maxZ + pad;

  /** 도형마다: 서 있는 바닥 높이(base), 밑이 바닥에 닿았는가(grounded), 위가 하늘로 열렸는가(exposed) */
  function analyse(c) {
    let it = info.get(c);
    if (it) return it;
    const h = c.maxY - c.minY;
    const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
    const pts = [[c.minX - 0.2, cz], [c.maxX + 0.2, cz], [cx, c.minZ - 0.2], [cx, c.maxZ + 0.2]];
    let grounded = false, base = c.minY;
    for (const [x, z] of pts) {
      const f = floorUnder(x, z, c.maxY - 0.15).y;
      if (f >= c.minY - 0.05 && f <= c.minY + Math.min(1.2, h * 0.5)) { grounded = true; base = Math.max(base, f); break; }
    }
    let open = 0;
    const along = c.maxX - c.minX >= c.maxZ - c.minZ;
    for (const f of [0.25, 0.5, 0.75]) {
      const x = along ? c.minX + (c.maxX - c.minX) * f : cx, z = along ? cz : c.minZ + (c.maxZ - c.minZ) * f;
      if (!blockedAt(x, z, c.maxY - 0.02, c.maxY + 3.5, c)) open++;
    }
    it = { base, grounded, exposed: open >= 2, h };
    info.set(c, it);
    return it;
  }

  /* ---------------- 정점 속성(벽 밑동의 때·빗물 자국) ---------------- */

  function tag(batch, v0, c) {
    if (batch.vcount <= v0 || HIDDEN_MATS.has(c.mat)) return;
    let list = marks.get(batch);
    if (!list) { list = []; marks.set(batch, list); }
    list.push([v0, batch.vcount, c]);
  }
  function attach(batch, geo) {
    const list = marks.get(batch);
    if (!list || !geo || !geo.attributes.position) return;
    const pos = geo.attributes.position, arr = new Float32Array(pos.count * 3);
    for (const [v0, v1, c] of list) {
      const a = analyse(c);
      const flag = (a.grounded && a.h >= 0.5 ? 1 : 0) + (a.h >= 1.4 ? (a.exposed ? 2 : 4) : 0);
      if (!flag) continue;
      for (let i = v0; i < v1 && i < pos.count; i++) {
        const y = pos.getY(i);
        arr[i * 3] = y - a.base; arr[i * 3 + 1] = c.maxY - y; arr[i * 3 + 2] = flag;
      }
    }
    geo.setAttribute('aDress', new THREE.BufferAttribute(arr, 3));
  }

  /* ---------------- 맵 끝 표시 벽: 가까이 갔을 때만 ---------------- */

  function fadeBorder(material) {
    if (cfg.borderFade === false || !material) return;
    const near = cfg.borderNear ?? 2, far = cfg.borderFar ?? 7;
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
        `#include <map_fragment>\n#ifdef USE_FOG\n  diffuseColor.a *= 1.0 - smoothstep(${near.toFixed(1)}, ${far.toFixed(1)}, vFogDepth);\n#endif`);
    };
    material.customProgramCacheKey = () => `dress-border-${near}-${far}`;
    material.needsUpdate = true;
  }

  /* ---------------- 분위기(색만 바꾼다. 안개 거리는 봇 시야와 묶여 있어 그대로 둔다) ---------------- */

  function applyTheme(t) {
    const o = cfg.theme;
    if (!o || !t) return;
    for (const k of ['sky', 'skyTop', 'sunColor']) if (typeof o[k] === 'string') t[k] = o[k];
    for (const k of ['ambient', 'sunIntensity']) if (Number.isFinite(o[k])) t[k] = o[k];
    if (Array.isArray(o.sunDir) && o.sunDir.length === 3) { const l = Math.hypot(...o.sunDir) || 1; t.sunDir = o.sunDir.map((v) => v / l); }
    if (Number.isFinite(o.fogNear)) t.fog = [Math.min(o.fogNear, t.fog[1] - 5), t.fog[1]];
  }

  /* ---------------- 만들기 ---------------- */

  function build() {
    const atlas = getDecalAtlas(low);
    const cell = atlas.cells;
    const decals = new DecalBatch();
    const propBatch = new GeoBatch({ colors: true });
    const kit = createPropKit(propBatch);
    const stats = { drawCalls: 0, triangles: 0, decals: 0, props: 0, skirts: 0, frames: 0, copings: 0, blocks: 0 };
    const updaters = [];
    // 표지판·현수막·환기구 자리는 데칼과 설비가 덮지 않게 비워 둔다
    const keepOut = (env.decor || []).filter((d) => d && ['sign', 'banner', 'vent', 'lantern', 'light'].includes(d.type) && Number.isFinite(+d.x))
      .map((d) => [+d.x, Number.isFinite(+d.y) ? +d.y : 2, +d.z || 0, Math.max(0.9, (+d.w || 1.2) * 0.6 + 0.4)]);
    for (const p of cfg.props || []) if (WALL_PROPS.includes(p.type)) keepOut.push([+p.x || 0, +p.y || 0, +p.z || 0, 1]);
    const nearKeepOut = (x, y, z, pad = 0) => keepOut.some((k) => Math.abs(k[1] - y) < 1.4 + pad && Math.hypot(k[0] - x, k[2] - z) < k[3] + pad);

    /* --- 1. 벽과 바닥이 만나는 그늘 --- */
    const contact = cfg.contact ?? 1;
    if (contact > 0) {
      const BLACK = (a) => [0, 0, 0, a];
      for (const c of visible) {
        if (decals.quads >= LIMIT.skirtQuads) break;
        if (c.kind === 'ramp' || c.maxY - c.minY < 0.2) continue;
        if (!inPlay((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2, Math.max(c.maxX - c.minX, c.maxZ - c.minZ) / 2 + 1)) continue;
        /** 바깥 점에서 이 도형이 딛고 선 바닥 높이. 그늘을 깔 수 없으면 null */
        const footing = (x, z) => {
          const f = floorUnder(x, z, c.maxY - 0.2).y;
          if (!(f >= c.minY - 0.03) || blockedAt(x, z, f + 0.03, f + 0.3, c)) return null;
          return f;
        };
        const widthFor = (rise) => clamp(0.26 + rise * 0.16, 0.32, 0.95);
        const alphaFor = (rise) => clamp(0.62 + rise * 0.1, 0.7, 1) * contact;
        if (c.kind === 'cyl') {
          const seg = Math.max(8, Math.min(20, Math.round(c.r * 8)));
          for (let i = 0; i < seg; i++) {
            const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU, am = (a0 + a1) / 2;
            const f = footing(c.x + Math.cos(am) * (c.r + 0.2), c.z + Math.sin(am) * (c.r + 0.2));
            if (f === null) continue;
            const rise = c.maxY - f, W = widthFor(rise), y = f + 0.012;
            const P = (a, r) => [c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r];
            decals.quad(P(a0, c.r), P(a1, c.r), P(a1, c.r + W), P(a0, c.r + W), [0, 1, 0], cell.skirt, BLACK(alphaFor(rise)));
            stats.skirts++;
          }
          continue;
        }
        // 상자: 네 변을 0.4 m쯤마다 살펴 바닥에 닿은 구간만 깐다
        const edges = [
          { ax: 'z', fixed: c.minX, o: [-1, 0], a0: c.minZ, a1: c.maxZ },
          { ax: 'z', fixed: c.maxX, o: [1, 0], a0: c.minZ, a1: c.maxZ },
          { ax: 'x', fixed: c.minZ, o: [0, -1], a0: c.minX, a1: c.maxX },
          { ax: 'x', fixed: c.maxZ, o: [0, 1], a0: c.minX, a1: c.maxX }
        ];
        const ends = {};   // 'x0z0' 같은 꼭짓점 이름 → [바깥 방향, 바닥 높이]
        for (const e of edges) {
          const len = e.a1 - e.a0, n = clamp(Math.ceil(len / 0.4), 1, 36), step = len / n;
          let run = null;
          const flush = (endT) => {
            if (!run) return;
            const rise = c.maxY - run.f, W = widthFor(rise), y = run.f + 0.012, al = BLACK(alphaFor(rise));
            const at = (t, out) => (e.ax === 'z' ? [e.fixed + e.o[0] * out, y, t] : [t, y, e.fixed + e.o[1] * out]);
            const A = run.t0, B = endT;
            // 위에서 봤을 때 반시계가 되게 변의 방향을 고른다
            const flip = e.ax === 'z' ? e.o[0] < 0 : e.o[1] > 0;
            if (flip) decals.quad(at(B, 0), at(A, 0), at(A, W), at(B, W), [0, 1, 0], cell.skirt, al);
            else decals.quad(at(A, 0), at(B, 0), at(B, W), at(A, W), [0, 1, 0], cell.skirt, al);
            stats.skirts++;
            if (Math.abs(A - e.a0) < 1e-6) (ends[`${e.ax}${e.fixed}:${e.a0}`] = [e.o, run.f]);
            if (Math.abs(B - e.a1) < 1e-6) (ends[`${e.ax}${e.fixed}:${e.a1}`] = [e.o, run.f]);
            run = null;
          };
          for (let i = 0; i < n; i++) {
            const t = e.a0 + step * (i + 0.5);
            const x = e.ax === 'z' ? e.fixed + e.o[0] * 0.2 : t, z = e.ax === 'z' ? t : e.fixed + e.o[1] * 0.2;
            const f = inPlay(x, z, 0.5) ? footing(x, z) : null;
            if (f === null) { flush(e.a0 + step * i); continue; }
            if (run && Math.abs(run.f - f) > 0.02) flush(e.a0 + step * i);
            if (!run) run = { t0: e.a0 + step * i, f };
          }
          flush(e.a1);
        }
        // 볼록한 모서리: 두 변의 그늘이 모두 꼭짓점까지 왔으면 둥근 그늘로 잇는다
        for (const [x, z] of [[c.minX, c.minZ], [c.maxX, c.minZ], [c.maxX, c.maxZ], [c.minX, c.maxZ]]) {
          const ez = ends[`z${x}:${z}`], ex = ends[`x${z}:${x}`];
          if (!ez || !ex || Math.abs(ez[1] - ex[1]) > 0.02) continue;
          const rise = c.maxY - ez[1], W = widthFor(rise), y = ez[1] + 0.012;
          const ox = ez[0][0], oz = ex[0][1];
          const p0 = [x, y, z], px = [x + ox * W, y, z], pz = [x, y, z + oz * W], pd = [x + ox * W, y, z + oz * W];
          if (ox * oz < 0) decals.quad(p0, px, pd, pz, [0, 1, 0], cell.corner, BLACK(alphaFor(rise)));
          else decals.quad(p0, pz, pd, px, [0, 1, 0], cell.corner, BLACK(alphaFor(rise)));
        }
      }
    }

    /* --- 2. 바닥 데칼 --- */
    const G = cfg.ground || {};
    const area = (bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ);
    const groundKinds = [];
    const push = (name, weight) => { for (let i = 0; i < Math.round(weight * 10); i++) groundKinds.push(name); };
    push('stain1', G.stains ?? 1); push('stain2', G.stains ?? 1); push('crack1', G.cracks ?? 0.7); push('crack2', (G.cracks ?? 0.7) * 0.6);
    push('puddle', G.puddles ?? 0.4); push('litter', G.litter ?? 0.5); push('manhole', G.manholes ?? 0.12); push('tire', G.tires ?? 0); push('moss', G.moss ?? 0);
    const wantGround = Math.min(LIMIT.groundDecals * (low ? 0.5 : 1), Math.round((area / 100) * (G.density ?? 5)));
    // 사람이 다니는 바닥에만 깐다: 바닥 슬래브이거나, 스폰·폭파 구역과 같은 높이의 넓은 판(건물 지붕에는 깔지 않는다)
    const levels = new Set();
    for (const list of Object.values(col.spawns || {})) for (const p of Array.isArray(list) ? list : []) if (Number.isFinite(p.y)) levels.add(Math.round(p.y * 2) / 2);
    const walkLevel = (y) => { for (const l of levels) if (Math.abs(l - y) <= 0.6) return true; return false; };
    const groundSpot = (x, z, half) => {
      const f = floorUnder(x, z, 200);
      if (!f.hit || hiddenSolid(f.hit) || f.hit.kind !== 'box') return null;
      const big = f.hit.tag === 'ground' || ((f.hit.maxX - f.hit.minX) * (f.hit.maxZ - f.hit.minZ) >= 18 && walkLevel(f.y));
      if (!big) return null;
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
        const g = floorUnder(x + dx * half, z + dz * half, 200);
        if (Math.abs(g.y - f.y) > 0.011) return null;
      }
      return f;
    };
    const groundDecal = (kind, x, z, size, ang, alpha, long = 1) => {
      const f = groundSpot(x, z, (size * Math.max(1, long)) / 2 * 0.8);
      if (!f) return false;
      const y = f.y + 0.014, c = Math.cos(ang), s = Math.sin(ang), hw = size / 2, hd = (size * long) / 2;
      const P = (lx, lz) => [x + lx * c + lz * s, y, z - lx * s + lz * c];
      decals.quad(P(-hw, hd), P(hw, hd), P(hw, -hd), P(-hw, -hd), [0, 1, 0], cell[kind], [1, 1, 1, alpha]);
      stats.decals++;
      return true;
    };
    for (let tries = 0, made = 0; made < wantGround && tries < wantGround * 6 && groundKinds.length; tries++) {
      const x = bounds.minX + 0.8 + R() * (bounds.maxX - bounds.minX - 1.6), z = bounds.minZ + 0.8 + R() * (bounds.maxZ - bounds.minZ - 1.6);
      const f = floorUnder(x, z, 200);
      if (!f.hit) continue;
      const hard = HARD_FLOORS.has(f.hit.mat), soft = SOFT_FLOORS.has(f.hit.mat);
      if (!hard && !soft) continue;
      let kind = pick(R, groundKinds);
      if (soft && !['stain2', 'litter', 'tire', 'moss'].includes(kind)) kind = f.hit.mat === 'sand' ? 'stain2' : 'litter';
      if (kind === 'manhole') { if (f.hit.tag === 'ground' && groundDecal(kind, Math.round(x), Math.round(z), 0.78, 0, 1)) made++; continue; }
      if (kind === 'tire') { if (groundDecal(kind, x, z, 0.42, Math.floor(R() * 2) * Math.PI / 2 + (R() - 0.5) * 0.3, 0.75, 6 + R() * 6)) made++; continue; }
      const size = kind.startsWith('crack') ? 1.6 + R() * 2.2 : kind === 'litter' ? 0.9 + R() * 0.7 : 1.3 + R() * 1.9;
      if (groundDecal(kind, x, z, size, R() * TAU, kind === 'puddle' ? 0.8 : kind === 'litter' ? 0.9 : 0.42 + R() * 0.36)) made++;
    }

    /* --- 3. 벽 데칼과 벽 설비 --- */
    const Wc = cfg.walls || {};
    const wallKinds = [];
    const pushW = (name, weight) => { for (let i = 0; i < Math.round(weight * 10); i++) wallKinds.push(name); };
    pushW('leak', Wc.leaks ?? 1.2); pushW('damp', Wc.damp ?? 0.7); pushW('crack', Wc.cracks ?? 0.4); pushW('poster', Wc.posters ?? 0.3);
    pushW('tag', Wc.tags ?? 0.15); pushW('peel', Wc.peel ?? 0.3); pushW('holes', Wc.holes ?? 0.15); pushW('moss', Wc.moss ?? 0.2);
    const fixtureKinds = [];
    const pushF = (name, weight) => { for (let i = 0; i < Math.round(weight * 10); i++) fixtureKinds.push(name); };
    const Fx = cfg.fixtures || {};
    pushF('acUnit', Fx.ac ?? 0.5); pushF('junction', Fx.junction ?? 0.5); pushF('lamp', Fx.lamp ?? 0.3); pushF('camera', Fx.camera ?? 0.12); pushF('meter', Fx.meter ?? 0.2);
    const faces = [];
    for (const c of visible) {
      if (c.kind !== 'box' || !WALL_MATS.has(c.mat)) continue;
      const a = analyse(c);
      if (c.maxY - a.base < 2.3) continue;
      const add = (n, fixed, a0, a1) => { if (a1 - a0 >= 2.2) faces.push({ c, n, fixed, a0, a1, y0: a.base, y1: c.maxY, exposed: a.exposed, grounded: a.grounded }); };
      add([-1, 0], c.minX, c.minZ, c.maxZ); add([1, 0], c.maxX, c.minZ, c.maxZ);
      add([0, -1], c.minZ, c.minX, c.maxX); add([0, 1], c.maxZ, c.minX, c.maxX);
    }
    /** 벽면 위의 점: t = 벽 방향 좌표, out = 벽에서 띄운 거리 */
    const onFace = (f, t, y, out) => (f.n[0] ? [f.fixed + f.n[0] * out, y, t] : [t, y, f.fixed + f.n[1] * out]);
    /** 벽면의 사각형(중심 t·y, 폭 w, 높이 h)이 온전히 드러나 있는가 */
    const faceFree = (f, t, y, w, h, depth = 0.3) => {
      if (t - w / 2 < f.a0 + 0.08 || t + w / 2 > f.a1 - 0.08 || y - h / 2 < f.y0 + 0.02 || y + h / 2 > f.y1 - 0.04) return false;
      for (const [dt, dy] of [[0, 0], [-0.45, -0.45], [0.45, -0.45], [0.45, 0.45], [-0.45, 0.45]]) {
        const yy = y + dy * h;
        for (const out of [0.04, depth]) {
          const p = onFace(f, t + dt * w, yy, out);
          if (blockedAt(p[0], p[2], yy - 0.04, yy + 0.04, f.c)) return false;
        }
      }
      const q = onFace(f, t, y, 0.6);
      return inPlay(q[0], q[2], 1.5);
    };
    const wallDecal = (f, kind, t, y, w, h, alpha) => {
      const right = [f.n[1], 0, -f.n[0]];
      const c0 = onFace(f, t, y, 0.014);
      const P = (sx, sy) => [c0[0] + right[0] * sx * w / 2, y + sy * h / 2, c0[2] + right[2] * sx * w / 2];
      decals.quad(P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), [f.n[0], 0, f.n[1]], cell[kind], [1, 1, 1, alpha]);
      stats.decals++;
    };
    const faceArea = faces.reduce((s, f) => s + (f.a1 - f.a0) * Math.min(6, f.y1 - f.y0), 0);
    const wantWall = Math.min(LIMIT.wallDecals * (low ? 0.5 : 1), Math.round((faceArea / 100) * (Wc.density ?? 9)));
    const wantFix = low ? 0 : Math.min(LIMIT.fixtures, Math.round((faceArea / 100) * (Fx.density ?? 1.6)));
    // 넓은 벽일수록 자주 뽑히게 넓이로 가중한다
    const cum = [];
    let acc = 0;
    for (const f of faces) { acc += (f.a1 - f.a0) * Math.min(6, f.y1 - f.y0); cum.push(acc); }
    const pickFace = () => {
      const r = R() * acc;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
      return faces[lo];
    };
    for (let tries = 0, made = 0; faces.length && wallKinds.length && made < wantWall && tries < wantWall * 7; tries++) {
      const f = pickFace(), fh = f.y1 - f.y0, t = f.a0 + R() * (f.a1 - f.a0);
      const kind = pick(R, wallKinds), mat = f.c.mat;
      const metal = mat === 'steel' || mat === 'container_red' || mat === 'tank' || mat === 'metal_dark' || mat === 'yellow' || mat === 'rust';
      let name, w, h, y, alpha = 0.6 + R() * 0.35;
      if (kind === 'leak') {
        name = metal ? 'rustleak' : (R() < 0.5 ? 'leak1' : 'leak2');
        w = 0.5 + R() * 0.6; h = Math.min(fh * 0.85, 1.2 + R() * 2); y = f.y1 - h / 2 - 0.05;
      } else if (kind === 'damp' || kind === 'moss') {
        if (!f.grounded || (kind === 'moss' && metal)) continue;
        name = kind === 'moss' ? 'moss' : 'stain2';
        w = 1 + R() * 1.4; h = Math.min(fh * 0.5, 0.7 + R() * 0.8); y = f.y0 + h * 0.42; alpha *= 0.85;
      } else if (kind === 'crack') {
        if (metal) continue;
        name = R() < 0.6 ? 'crack1' : 'crack2'; w = h = Math.min(fh * 0.8, 1.2 + R() * 1.2); y = f.y0 + h / 2 + 0.2 + R() * Math.max(0, fh - h - 0.4);
      } else if (kind === 'poster') {
        if (mat === 'tank' || mat === 'container_red') continue;
        name = pick(R, ['poster1', 'poster2', 'poster3']); w = 0.5; h = 1; y = f.y0 + 1.25 + R() * 0.6; alpha = 0.92;
      } else if (kind === 'tag') {
        name = R() < 0.6 ? 'tag1' : 'tag2'; w = 1.5 + R() * 0.5; h = w / 2; y = f.y0 + 0.9 + R() * 0.7; alpha = 0.8;
      } else if (kind === 'peel') {
        if (mat !== 'plaster' && mat !== 'white') continue;
        name = 'peel'; w = h = 0.8 + R() * 0.8; y = f.y0 + h / 2 + 0.15 + R() * Math.max(0, Math.min(3.2, fh) - h - 0.3); alpha = 0.95;
      } else {
        name = 'holes'; w = h = 0.45 + R() * 0.25; y = f.y0 + 0.9 + R() * 1.1; alpha = 0.9;
      }
      if (h < 0.3 || !faceFree(f, t, y, w, h)) continue;
      const p = onFace(f, t, y, 0);
      if (nearKeepOut(p[0], y, p[2], kind === 'leak' ? -0.2 : 0)) continue;
      wallDecal(f, name, t, y, w, h, alpha);
      made++;
    }
    const rotOf = (n) => Math.atan2(n[0], n[1]);
    for (let tries = 0, made = 0; faces.length && fixtureKinds.length && made < wantFix && tries < wantFix * 8; tries++) {
      const f = pickFace(), fh = f.y1 - f.y0, t = f.a0 + R() * (f.a1 - f.a0);
      const type = pick(R, fixtureKinds);
      if (f.c.mat === 'tank' || f.c.mat === 'container_red') continue;
      const lowOk = type === 'junction' || type === 'meter';
      const y = lowOk ? f.y0 + (type === 'meter' ? 0.5 : 1.1) : f.y0 + BODY_CLEAR + R() * Math.max(0, Math.min(2.2, fh - BODY_CLEAR - 0.9));
      const w = type === 'acUnit' ? 0.95 : 0.5, h = type === 'acUnit' ? 0.75 : 0.7;
      if (!lowOk && fh < BODY_CLEAR + 0.9) continue;
      if (!faceFree(f, t, y + h / 2, w, h, type === 'acUnit' ? 0.45 : 0.25)) continue;
      const p = onFace(f, t, y, 0);
      if (nearKeepOut(p[0], y, p[2], 0.3)) continue;
      keepOut.push([p[0], y, p[2], 1.3]);
      kit.add({ type, x: p[0], y, z: p[2], rotY: rotOf(f.n), drop: Math.max(0.3, y - f.y0 - 0.1), up: Math.max(0.2, Math.min(2.5, f.y1 - y - 0.7)), down: 0.5 });
      made++;
    }
    // 벽 밑 잡동사니: 자루·종이 상자·팰릿·타이어. 낮아서 몸을 가리지 못하고, 스폰 둘레는 비운다
    const Db = cfg.debris || {};
    const wantDebris = low ? 0 : Math.min(LIMIT.debris, Math.round((area / 100) * (Db.density ?? 1.1)));
    const debrisKinds = Db.kinds || ['bags', 'bags', 'cardboard', 'cardboard', 'pallet', 'tire'];
    const spawnPts = [];
    for (const list of Object.values(col.spawns || {})) for (const p of Array.isArray(list) ? list : []) spawnPts.push([p.x, p.z]);
    for (let tries = 0, made = 0; faces.length && made < wantDebris && tries < wantDebris * 10; tries++) {
      const f = pickFace();
      if (!f.grounded || f.a1 - f.a0 < 2.6) continue;
      const t = f.a0 + 0.6 + R() * (f.a1 - f.a0 - 1.2);
      const p = onFace(f, t, f.y0, 0.5 + R() * 0.2);
      const g = floorUnder(p[0], p[2], f.y0 + 0.2);
      if (!g.hit || Math.abs(g.y - f.y0) > 0.03 || !(g.hit.tag === 'ground' || walkLevel(g.y))) continue;
      if (!inPlay(p[0], p[2], -0.6) || blockedAt(p[0], p[2], f.y0 + 0.05, f.y0 + 0.9, null)) continue;
      const q2 = onFace(f, t, f.y0, 1.1);
      if (blockedAt(q2[0], q2[2], f.y0 + 0.05, f.y0 + 0.9, null)) continue;      // 좁은 틈에는 두지 않는다
      if (spawnPts.some((sp) => Math.hypot(sp[0] - p[0], sp[1] - p[2]) < 1.8) || nearKeepOut(p[0], f.y0, p[2], 0.2)) continue;
      keepOut.push([p[0], f.y0, p[2], 1.6]);
      kit.add({ type: pick(R, debrisKinds), x: p[0], y: f.y0, z: p[2], rotY: R() * TAU, n: 2 + Math.floor(R() * 3) });
      made++;
    }
    // 손으로 놓은 데칼: { kind, x, y, z, face: '+x'|'-x'|'+z'|'-z'|'up', w, h, rotY, alpha }
    for (const d of cfg.decals || []) {
      if (!cell[d.kind]) continue;
      const w = d.w ?? 1, h = d.h ?? w, alpha = d.alpha ?? 0.9;
      if (!d.face || d.face === 'up') {
        const y = (d.y ?? 0) + 0.016, a = d.rotY || 0, c = Math.cos(a), s = Math.sin(a);
        const P = (lx, lz) => [d.x + lx * c + lz * s, y, d.z - lx * s + lz * c];
        decals.quad(P(-w / 2, h / 2), P(w / 2, h / 2), P(w / 2, -h / 2), P(-w / 2, -h / 2), [0, 1, 0], cell[d.kind], [1, 1, 1, alpha]);
      } else {
        const n = d.face === '+x' ? [1, 0] : d.face === '-x' ? [-1, 0] : d.face === '+z' ? [0, 1] : [0, -1];
        const right = [n[1], 0, -n[0]], cx = d.x + n[0] * 0.016, cz = d.z + n[1] * 0.016;
        const P = (sx, sy) => [cx + right[0] * sx * w / 2, d.y + sy * h / 2, cz + right[2] * sx * w / 2];
        decals.quad(P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), [n[0], 0, n[1]], cell[d.kind], [1, 1, 1, alpha]);
      }
      stats.decals++;
    }

    /* --- 4. 상자 테두리와 담 갓돌(있던 재질 배치에 합친다) --- */
    const T = cfg.trim || {};
    if (T.crates !== false && !low) {
      const fb = env.batch('wood_dark'), fs = fb.scale || 2;
      let n = 0;
      for (const c of visible) {
        if (n >= LIMIT.frames) break;
        if (c.kind !== 'box' || c.mat !== 'wood') continue;
        const w = c.maxX - c.minX, h = c.maxY - c.minY, d = c.maxZ - c.minZ, mn = Math.min(w, h, d), mx = Math.max(w, h, d);
        if (mn < 0.45 || mx > 2.7 || mn / mx < 0.3) continue;
        const bw = clamp(mn * 0.1, 0.06, 0.12), p = 0.014;
        const { minX: x0, maxX: x1, minY: y0, maxY: y1, minZ: z0, maxZ: z1 } = c;
        for (const [px, pz] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
          const ax = px === x0 ? [x0 - p, x0 + bw] : [x1 - bw, x1 + p], az = pz === z0 ? [z0 - p, z0 + bw] : [z1 - bw, z1 + p];
          fb.addBox(ax[0], y0, az[0], ax[1], y1 + p, az[1], fs, { skipBottom: true });
        }
        for (const [ya, yb] of [[y1 - bw, y1 + p], [y0, y0 + bw]]) {
          fb.addBox(x0 + bw, ya, z0 - p, x1 - bw, yb, z0 + bw, fs, { skip: { px: 1, nx: 1 } });
          fb.addBox(x0 + bw, ya, z1 - bw, x1 - bw, yb, z1 + p, fs, { skip: { px: 1, nx: 1 } });
          fb.addBox(x0 - p, ya, z0 + bw, x0 + bw, yb, z1 - bw, fs, { skip: { pz: 1, nz: 1 } });
          fb.addBox(x1 - bw, ya, z0 + bw, x1 + p, yb, z1 - bw, fs, { skip: { pz: 1, nz: 1 } });
        }
        n++;
      }
      stats.frames = n;
    }
    if (T.coping !== false) {
      let n = 0;
      for (const c of visible) {
        if (n >= LIMIT.copings) break;
        if (c.kind !== 'box' || !COPING_MATS.has(c.mat)) continue;
        const w = c.maxX - c.minX, d = c.maxZ - c.minZ, thin = Math.min(w, d), long = Math.max(w, d);
        const a = analyse(c);
        if (thin < 0.18 || thin > 0.85 || long < 1.5 || c.maxY - a.base < 0.9 || !a.exposed) continue;
        if (!inPlay((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2, 2)) continue;
        const mat = c.mat === 'stone' ? 'stone' : 'concrete';
        const b = env.batch(mat), o = 0.045, t = 0.075;
        // 갓돌은 충돌 높이 안에 둔다(윗선이 달라지면 낮은 담 너머 시야가 바뀐다)
        b.addBox(c.minX - o, c.maxY - t, c.minZ - o, c.maxX + o, c.maxY + 0.004, c.maxZ + o, b.scale || 4);
        n++;
      }
      stats.copings = n;
    }

    /* --- 5. 맵 밖 경치: 건물, 나무, 야적장, 주차장 --- */
    const O = cfg.outskirts;
    if (O && O.sides) {
      const gap = O.gap ?? 5, depth = O.depth ?? 46;
      const scatterMax = low ? 14 : LIMIT.scatter + LIMIT.fixtures;   // 저사양은 맵 밖 나무·차를 몇 개만 둔다
      const night = !!cfg.night;
      const footprintFree = (x0, z0, x1, z1) => {
        if (x0 < bounds.maxX + 1 && x1 > bounds.minX - 1 && z0 < bounds.maxZ + 1 && z1 > bounds.minZ - 1) return false;
        for (const c of world.query(x0, z0, x1, z1, qbuf)) if (shown(c) && c.tag !== 'ground' && c.maxY > 0.3) return false;
        return true;
      };
      const windows = (x0, z0, x1, z1, h, face) => {
        // face: 맵 쪽을 보는 면에 창 격자
        const along = face[0] ? [z0, z1] : [x0, x1], fixed = face[0] ? (face[0] > 0 ? x1 : x0) : (face[1] > 0 ? z1 : z0);
        const cols = Math.max(1, Math.floor((along[1] - along[0] - 1.2) / 2.6)), rows = Math.max(1, Math.floor((h - 2.2) / 3));
        const step = (along[1] - along[0]) / cols;
        for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
          const lit = night ? R() < 0.34 : false;
          propBatch.setColor(lit ? (R() < 0.75 ? '#ffd98c' : '#cfe8ff') : (night ? '#141a24' : '#2b3a4a'));
          const t0 = along[0] + step * k + step * 0.24, t1 = along[0] + step * (k + 1) - step * 0.24, y0 = 2 + r * 3, y1 = y0 + 1.5;
          if (face[0]) propBatch.addBox(fixed - 0.02 + face[0] * 0.03, y0, t0, fixed + 0.02 + face[0] * 0.03, y1, t1, 1);
          else propBatch.addBox(t0, y0, fixed - 0.02 + face[1] * 0.03, t1, y1, fixed + 0.02 + face[1] * 0.03, 1);
        }
      };
      const sideDefs = {
        w: { face: [1, 0], along: [bounds.minZ, bounds.maxZ], at: (t, out) => [bounds.minX - out, t] },
        e: { face: [-1, 0], along: [bounds.minZ, bounds.maxZ], at: (t, out) => [bounds.maxX + out, t] },
        n: { face: [0, 1], along: [bounds.minX, bounds.maxX], at: (t, out) => [t, bounds.minZ - out] },
        s: { face: [0, -1], along: [bounds.minX, bounds.maxX], at: (t, out) => [t, bounds.maxZ + out] }
      };
      const blockMats = O.mats || ['brick', 'plaster', 'concrete', 'white'];
      for (const [side, kind] of Object.entries(O.sides)) {
        const S = sideDefs[side];
        if (!S || !kind || kind === 'none' || kind === 'sea') continue;
        const a0 = S.along[0] - depth * 0.7, a1 = S.along[1] + depth * 0.7;
        const rotIn = Math.atan2(S.face[0], S.face[1]);
        if (kind === 'city') {
          for (let row = 0; row < 2; row++) {
            let t = a0 + R() * 4;
            while (t < a1 && stats.blocks < LIMIT.blocks) {
              const w = 8 + R() * 12, dp = 8 + R() * 6, h = (row ? 12 : 6) + R() * (row ? 16 : 9) + (O.tall || 0);
              const out0 = gap + row * (16 + R() * 3) + R() * 2;
              const [xa, za] = S.at(t, out0), [xb, zb] = S.at(t + w, out0 + dp);
              const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb), z0 = Math.min(za, zb), z1 = Math.max(za, zb);
              if (footprintFree(x0, z0, x1, z1)) {
                const mat = pick(R, blockMats), b = env.batch(mat);
                b.addBox(x0, 0, z0, x1, h, z1, b.scale || 4, { skipBottom: true });
                const cap = env.batch('concrete');
                cap.addBox(x0 - 0.15, h, z0 - 0.15, x1 + 0.15, h + 0.3, z1 + 0.15, cap.scale || 4, { skipBottom: true });
                if (!low) windows(x0, z0, x1, z1, h, S.face);
                if (!low && R() < 0.5) kit.add({ type: pick(R, ['tank', 'antenna', 'stack', 'dish']), x: x0 + (x1 - x0) * (0.3 + R() * 0.4), y: h + 0.3, z: z0 + (z1 - z0) * (0.3 + R() * 0.4), rotY: R() * TAU, h: 2 + R() * 2 });
                stats.blocks++;
              }
              t += w + 2.5 + R() * 4;
            }
          }
          for (let t = a0 + 3; t < a1 && kit.count < scatterMax; t += 14 + R() * 8) {
            const [x, z] = S.at(t, gap - 2.2);
            if (footprintFree(x - 0.4, z - 0.4, x + 0.4, z + 0.4)) kit.add({ type: R() < 0.6 ? 'pole' : 'streetlight', x, y: 0, z, rotY: rotIn });
          }
        } else if (kind === 'trees' || kind === 'park') {
          for (let i = 0, n = Math.round((a1 - a0) / 3.2); i < n && kit.count < scatterMax; i++) {
            const [x, z] = S.at(a0 + R() * (a1 - a0), gap - 1 + R() * depth * 0.8);
            if (footprintFree(x - 1, z - 1, x + 1, z + 1)) kit.add({ type: R() < 0.8 ? 'tree' : 'bush', x, y: 0, z, h: 5 + R() * 5, r: 0.6 + R() * 0.6, color: O.treeColor });
          }
        } else if (kind === 'yard') {
          const tones = ['#9b3a2e', '#2f5f8a', '#3f7a4a', '#b8892e', '#6b7078', '#7a4a2a'];
          let t = a0;
          while (t < a1 && kit.count < scatterMax) {
            const out = gap + 1 + R() * 14, alongSide = R() < 0.6;
            const [x, z] = S.at(t + 6, out + 2);
            const rot = alongSide ? (S.face[0] ? 0 : Math.PI / 2) : (S.face[0] ? Math.PI / 2 : 0);
            const ex = alongSide === !!S.face[0] ? 1.3 : 6.2, ez = alongSide === !!S.face[0] ? 6.2 : 1.3;
            if (footprintFree(x - ex, z - ez, x + ex, z + ez)) {
              const levels = 1 + Math.floor(R() * 3);
              for (let l = 0; l < levels; l++) kit.add({ type: 'container', x, y: l * 2.6, z, rotY: rot, color: pick(R, tones) });
            }
            t += 8 + R() * 10;
          }
        } else if (kind === 'lot') {
          const tones = ['#7c8894', '#b9b6ae', '#2c3138', '#8a2f2a', '#3b5a7a', '#d7d4cc'];
          for (let t = a0 + 2; t < a1 && kit.count < scatterMax; t += 3.1) {
            if (R() < 0.45) continue;
            const [x, z] = S.at(t, gap + 3.4);
            if (footprintFree(x - 2.3, z - 2.3, x + 2.3, z + 2.3)) kit.add({ type: R() < 0.85 ? 'car' : 'truck', x, y: 0, z, rotY: rotIn + (R() < 0.5 ? Math.PI : 0), color: pick(R, tones), box: R() < 0.5 });
          }
          for (let t = a0 + 6; t < a1; t += 18) { const [x, z] = S.at(t, gap + 7.5); if (footprintFree(x - 0.4, z - 0.4, x + 0.4, z + 0.4)) kit.add({ type: 'streetlight', x, y: 0, z, rotY: rotIn }); }
        }
      }
    }
    // 손으로 놓은 소품
    for (const p of cfg.props || []) if (!kit.add(p) && env.warn) env.warn('unknown dress prop: ' + (p && p.type));
    stats.props = kit.count;

    /* --- 메시: 데칼 한 장, 소품 한 장 --- */
    if (decals.n) {
      const geo = decals.build();
      const mat = new THREE.MeshLambertMaterial({
        map: atlas.texture, vertexColors: true, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'dress:decals';
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      mesh.matrixAutoUpdate = false;
      env.group.add(mesh);
      disposables.push(geo, mat);
      stats.drawCalls++; stats.triangles += decals.quads * 2;
    }
    if (!propBatch.empty) {
      const geo = propBatch.build();
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'dress:props';
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      env.group.add(mesh);
      disposables.push(geo, mat);
      stats.drawCalls++; stats.triangles += geo.index.count / 3;
    }

    /* --- 6. 먼 경치 띠 --- */
    const B = cfg.backdrop;
    if (B && B.kind && B.kind !== 'none') {
      const tex = makeBackdropTexture(B.kind, { sky: theme.sky, dark: B.dark, night: !!cfg.night, low });
      const radius = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + (B.dist ?? 170);
      const rep = B.repeat ?? 3, height = (TAU * radius) / (rep * 8) * (B.scale ?? 1);
      const geo = new THREE.CylinderGeometry(radius, radius, height, 48, 1, true);
      geo.translate(0, height / 2 - (B.sink ?? 1.5), 0);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep);
      const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.BackSide, fog: false, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'dress:backdrop';
      mesh.rotation.y = B.turn ?? 0;
      mesh.renderOrder = -500;
      env.group.add(mesh);
      disposables.push(geo, mat, tex);
      stats.drawCalls++; stats.triangles += 96;
    }

    /* --- 7. 구름과 별 --- */
    const C = cfg.clouds;
    if (C && !low) {
      const sun = new THREE.Color(theme.sunColor), top = new THREE.Color(theme.skyTop), hor = new THREE.Color(theme.sky);
      const light = C.light || '#' + sun.clone().lerp(new THREE.Color('#ffffff'), 0.35).lerp(hor, 0.25).getHexString();
      const shade = C.shade || '#' + top.clone().lerp(hor, 0.45).getHexString();
      const tex = makeCloudTexture({ cover: C.cover ?? 0.45, light, shade, stars: !!C.stars, low });
      const tile = C.tile ?? 1100, H = C.height ?? 230;
      const rings = [[0, 1], [260, 1], [620, 0.85], [1000, 0.4], [1380, 0]], seg = 20;
      const pos = [], uv = [], colr = [], idx = [];
      rings.forEach(([r, a]) => {
        for (let i = 0; i <= seg; i++) {
          const ang = (i / seg) * TAU, x = Math.cos(ang) * r, z = Math.sin(ang) * r;
          pos.push(x, 0, z); uv.push(x / tile, z / tile); colr.push(1, 1, 1, a * (C.opacity ?? 0.9));
        }
      });
      for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < seg; i++) {
        const a = r * (seg + 1) + i, b = a + seg + 1;
        idx.push(a, a + 1, b + 1, a, b + 1, b);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 4));
      geo.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'dress:clouds';
      mesh.frustumCulled = false;
      mesh.renderOrder = -400;
      mesh.matrixAutoUpdate = false;
      // 하늘처럼 카메라를 따라다닌다(구름까지 걸어갈 수 없다)
      mesh.onBeforeRender = (renderer, scene, camera) => {
        mesh.matrixWorld.makeTranslation(camera.matrixWorld.elements[12], camera.matrixWorld.elements[13] + H, camera.matrixWorld.elements[14]);
      };
      env.group.add(mesh);
      disposables.push(geo, mat, tex);
      const speed = C.speed ?? 0.0016;
      updaters.push((dt) => { tex.offset.x = (tex.offset.x + dt * speed) % 1; tex.offset.y = (tex.offset.y + dt * speed * 0.35) % 1; });
      stats.drawCalls++; stats.triangles += idx.length / 3;
    }

    stats.triangles = Math.round(stats.triangles);
    return {
      stats,
      animated: updaters.length > 0,
      update(dt, t) { for (const fn of updaters) fn(dt, t); },
      dispose() { for (const d of disposables) d.dispose(); disposables.length = 0; }
    };
  }

  /** 이 재질의 벽면에 대신 입힐 꾸밈 재질(cfg.skin). 없으면 null */
  const skin = (mat) => (cfg.skin && typeof cfg.skin[mat] === 'string' ? cfg.skin[mat] : null);

  return { on: true, theme: applyTheme, tag, attach, fadeBorder, skin, build };
}
