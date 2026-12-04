/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 모델(assets/models/operators/operators.glb)을 만든다. 원본 SWAT 뼈대·동작(Quaternius CC0)에 build_humans.py가 만든
 *          실제 비율의 남녀 몸(MPFB·MakeHuman CC0, humans.json)을 입힌다. 위쪽 관절(척추·목·머리·어깨·팔·손)은 새 몸 자리로 옮기고
 *          (뼈 이름·순서·부모·바인드 회전은 그대로), 같은 팩 인물의 안전모·챙 모자를 새 머리 크기에 맞춰 붙인다.
 *          사용법: cd tools/models && npm install && node operators/build-operators.mjs <원본 GLB 폴더> <humans.json> [--packs <MakeHuman 압축 파일·폴더>...]
 */
/*
 * 원본(assets/models/operators/LICENSE.md에 주소·받은 날짜·해시가 있다):
 *   SWAT.glb(뼈대 62관절·동작), Worker.glb(안전모), Farmer.glb(챙 모자·띠) — Quaternius Ultimate Modular Men, CC0
 *   add-on-mpfb-v2.0.18.zip(MPFB: 기본 몸·모양 조절·뼈대·가중치는 CC0 자산), makehuman_system_assets_cc0.zip(몸 대리 메시·옷·신발·눈·눈썹, CC0)
 *     → build_humans.py가 Blender에서 써서 humans.json을 만든다. --packs를 주면 두 압축의 해시도 확인한다.
 * 결과:
 *   - 메시: Male_Body·Male_Head, Female_Body·Female_Head(부품 = 재질 이름, 색 칸은 js/engine/operator-look.js), Hardhat, Brim_Hat
 *   - 동작: Idle, Walk, Run, Run_Back, Run_Left, Run_Right, Death (이름 앞의 'CharacterArmature|'는 뗀다)
 *   - 위치는 float 그대로(뼈대 하나·바인드 행렬 하나를 모든 메시가 함께 쓴다). 법선·가중치만 KHR_mesh_quantization으로 줄인다
 * 좌표: humans.json은 아바타 공간(operator-model.js '모델 공간', 앞 -Z, m). GLB 메시·뼈대 공간(원본과 같은 노드 변환: X축 -90°, 100배)으로는
 *   (x, y, z) → (-x, z, y) / 96 (96 = 100 × MODEL_SCALE 0.96).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const OUT = join(ROOT, 'assets/models/operators/operators.glb');

/** 받은 원본의 sha256(LICENSE.md와 같다). 다르면 원본이 바뀐 것이니 멈춘다 */
export const SOURCES = Object.freeze({
  'SWAT.glb': 'a835107bac833eb916c494e10997ae1709e85957ea6f6c59ace3c9a66f6d1fec',
  'Worker.glb': '9c28614f465b7dc105f908c20c22fc045f4b07caf8c5ef0e9f8049eceb6dd38d',
  'Farmer.glb': 'f7ae6e2596c6521d296fa5948783f1dac717807456ce5355e48719e81d15e9a6'
});
/** build_humans.py가 쓰는 MakeHuman 원본(--packs로 확인) */
export const PACKS = Object.freeze({
  'add-on-mpfb-v2.0.18.zip': 'c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad',
  'makehuman_system_assets_cc0.zip': 'b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107'
});
export const KEEP_CLIPS = Object.freeze(['Idle', 'Walk', 'Run', 'Run_Back', 'Run_Left', 'Run_Right', 'Death']);
/** 같은 팩 인물에서 가져올 모자: 원본 노드 → 새 메시 이름, 가져올 재질 이름(새 재질 이름 = 메시_재질) */
export const HATS = Object.freeze([
  { file: 'Worker.glb', node: 'Worker_Head', name: 'Hardhat', prims: ['Worker_Yellow'] },
  { file: 'Farmer.glb', node: 'Farmer_Head', name: 'Brim_Hat', prims: ['Beige', 'Red'] }
]);
/**
 * 모자를 준 인물의 머리 상자를 잴 재질: 'Skin'은 모자 아래가 잘려 앞쪽 띠만 남고, 'Eyebrows' 재질에 짧은 머리·정수리가 들어 있다.
 * 둘을 합치면 맨머리(Business Man)와 같은 상자가 된다(너비 ±0.102, 꼭대기 1.7527, 앞뒤 -0.164~0.060)
 */
const DONOR_HEAD = Object.freeze(['Skin', 'Eyebrows']);
/** 모자 좌우·앞뒤 여유 배율 */
const HAT_ROOM = 1.05;
/** 미리보기용 재질 색(게임은 색 칸별 정점색으로 칠한다) */
const SLOT_COLOR = Object.freeze({
  uniform: [0.07, 0.09, 0.12, 1], boot: [0.02, 0.02, 0.02, 1], glove: [0.03, 0.03, 0.035, 1], skin: [0.49, 0.33, 0.19, 1],
  hair: [0.02, 0.015, 0.012, 1], brow: [0.04, 0.027, 0.018, 1], eye: [0.02, 0.015, 0.01, 1], sclera: [0.7, 0.68, 0.64, 1]
});

async function libs() {
  try {
    const core = await import('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
    const fn = await import('@gltf-transform/functions');
    return { ...core, ALL_EXTENSIONS, ...fn };
  } catch (err) {
    throw new Error('glTF-Transform가 없어요. tools/models에서 npm install을 먼저 하세요. (' + err.message + ')');
  }
}

function sha256(path) { return createHash('sha256').update(readFileSync(path)).digest('hex'); }

function checkSource(dir, file, table = SOURCES) {
  return checkFile(join(dir, file), file, table);
}

function checkFile(path, file, table) {
  const sum = sha256(path);
  if (sum !== table[file]) throw new Error(`${file}의 해시가 기록과 달라요: ${sum}`);
  return path;
}

/** --packs 뒤의 파일·폴더들에서 MakeHuman 압축을 찾아 해시를 확인한다 */
function checkPacks(paths) {
  for (const file of Object.keys(PACKS)) {
    const hit = paths.map((p) => (basename(p) === file ? p : join(p, file))).find((p) => existsSync(p) && statSync(p).isFile());
    if (!hit) throw new Error(`${file}을 찾지 못했어요(--packs 뒤에 그 파일이나 그 파일이 든 폴더를 주세요)`);
    checkFile(hit, file, PACKS);
  }
}

/* ---------------- 4×4 행렬(열 우선, glTF와 같다) ---------------- */

function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

function invert(m) {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) throw new Error('역행렬이 없어요');
  const d = 1 / det;
  return [
    (a11 * b11 - a12 * b10 + a13 * b09) * d, (a02 * b10 - a01 * b11 - a03 * b09) * d, (a31 * b05 - a32 * b04 + a33 * b03) * d, (a22 * b04 - a21 * b05 - a23 * b03) * d,
    (a12 * b08 - a10 * b11 - a13 * b07) * d, (a00 * b11 - a02 * b08 + a03 * b07) * d, (a32 * b02 - a30 * b05 - a33 * b01) * d, (a20 * b05 - a22 * b02 + a23 * b01) * d,
    (a10 * b10 - a11 * b08 + a13 * b06) * d, (a01 * b08 - a00 * b10 - a03 * b06) * d, (a30 * b04 - a31 * b02 + a33 * b00) * d, (a21 * b02 - a20 * b04 - a23 * b00) * d,
    (a11 * b07 - a10 * b09 - a12 * b06) * d, (a00 * b09 - a01 * b07 + a02 * b06) * d, (a31 * b01 - a30 * b03 - a32 * b00) * d, (a20 * b03 - a21 * b01 + a22 * b00) * d
  ];
}

/** 아바타 공간 ↔ GLB 메시·뼈대 공간 */
const toLocal = (p) => [-p[0] / 96, p[2] / 96, p[1] / 96];
const toAvatar = (l) => [-l[0] * 96, l[2] * 96, l[1] * 96];

/* ---------------- 만들기 ---------------- */

async function main(argv) {
  const [srcDir, humansPath] = argv;
  if (!srcDir || !humansPath) throw new Error('사용법: node operators/build-operators.mjs <원본 GLB 폴더> <humans.json> [--packs <압축 파일·폴더>...]');
  const pi = argv.indexOf('--packs');
  if (pi >= 0) checkPacks(argv.slice(pi + 1));
  const H = JSON.parse(readFileSync(humansPath, 'utf8'));
  const L = await libs();
  const io = new L.NodeIO().registerExtensions(L.ALL_EXTENSIONS);
  const doc = await io.read(checkSource(srcDir, 'SWAT.glb'));
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  const skin = root.listSkins()[0];
  const joints = skin.listJoints();
  const names = joints.map((j) => j.getName());
  const index = new Map(names.map((n, i) => [n, i]));

  // 1) 관절: 새 위치(회전은 원본 바인드 그대로) → 역바인드 행렬·노드 위치·위치 트랙을 함께 고친다
  const ibmAcc = skin.getInverseBindMatrices();
  const ibm = ibmAcc.getArray();
  const bindOld = names.map((_, i) => invert(Array.from(ibm.subarray(i * 16, i * 16 + 16))));
  const bindNew = bindOld.map((m, i) => {
    const p = H.joints[names[i]];
    if (!p) throw new Error('humans.json에 관절이 없어요: ' + names[i]);
    const o = m.slice();
    [o[12], o[13], o[14]] = toLocal(p);
    return o;
  });
  // 다리 쪽 관절은 바꾸지 않는다(동작의 다리 IK가 이 길이로 구워져 있다). humans.json도 원본 값이어야 한다
  for (const n of ['Root', 'Body', 'Hips', 'UpperLeg.L', 'LowerLeg.L', 'Foot.L', 'UpperLeg.R', 'LowerLeg.R', 'Foot.R']) {
    const i = index.get(n), a = toAvatar(bindOld[i].slice(12, 15)), b = H.joints[n];
    if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 1e-4) throw new Error(`${n}: humans.json의 다리 관절이 원본과 달라요`);
  }
  const newIbm = new Float32Array(ibm.length);
  bindNew.forEach((m, i) => newIbm.set(invert(m), i * 16));
  ibmAcc.setArray(newIbm);
  const localOf = (bind, i) => {
    const parent = joints[i].getParentNode();
    const pi2 = parent ? index.get(parent.getName()) : undefined;
    return pi2 === undefined ? bind[i] : mul(invert(bind[pi2]), bind[i]);
  };
  const moved = new Map();
  joints.forEach((node, i) => {
    const a = localOf(bindOld, i), b = localOf(bindNew, i);
    const d = [b[12] - a[12], b[13] - a[13], b[14] - a[14]];
    if (Math.hypot(...d) < 1e-9) return;
    const t = node.getTranslation();
    node.setTranslation([t[0] + d[0], t[1] + d[1], t[2] + d[2]]);
    moved.set(node, d);
  });
  for (const a of root.listAnimations()) {
    for (const c of a.listChannels()) {
      const d = moved.get(c.getTargetNode());
      if (!d || c.getTargetPath() !== 'translation') continue;
      const out = c.getSampler().getOutput();
      const arr = out.getArray().slice();
      for (let k = 0; k < arr.length; k += 3) { arr[k] += d[0]; arr[k + 1] += d[1]; arr[k + 2] += d[2]; }
      out.setArray(arr);
    }
  }

  // 2) 원본 몸 메시를 빼고 새 몸을 넣는다
  const rootNode = root.listScenes()[0].listChildren()[0];
  const meshNode = root.listNodes().find((n) => n.getMesh() && n.getSkin());
  const nodeRot = meshNode.getRotation(), nodeScale = meshNode.getScale();
  for (const n of root.listNodes()) if (n.getMesh()) n.dispose();
  const meshes = new Map();
  const materials = new Map();
  const material = (name, color) => {
    if (!materials.has(name)) materials.set(name, doc.createMaterial(name).setBaseColorFactor(color).setRoughnessFactor(1).setMetallicFactor(0));
    return materials.get(name);
  };
  const addNode = (name, mesh) => rootNode.addChild(doc.createNode(name).setMesh(mesh).setSkin(skin).setRotation(nodeRot).setScale(nodeScale));
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  for (const p of H.parts) {
    if (!meshes.has(p.mesh)) {
      const m = doc.createMesh(p.mesh);
      meshes.set(p.mesh, m);
      addNode(p.mesh, m);
    }
    const n = p.position.length / 3;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), jn = new Uint8Array(n * 4), wt = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      pos.set(toLocal(p.position.slice(i * 3, i * 3 + 3)), i * 3);
      const q = [-p.normal[i * 3], p.normal[i * 3 + 2], p.normal[i * 3 + 1]];
      const l = Math.hypot(...q) || 1;
      nor.set([q[0] / l, q[1] / l, q[2] / l], i * 3);
      for (let k = 0; k < 4; k++) {
        const j = index.get(p.joints[i * 4 + k]);
        if (j === undefined) throw new Error('모르는 뼈: ' + p.joints[i * 4 + k]);
        jn[i * 4 + k] = j;
        wt[i * 4 + k] = p.weights[i * 4 + k];
      }
    }
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', nor))
      .setAttribute('JOINTS_0', acc('VEC4', jn)).setAttribute('WEIGHTS_0', acc('VEC4', wt))
      .setIndices(acc('SCALAR', n < 65536 ? Uint16Array.from(p.indices) : Uint32Array.from(p.indices)))
      .setMaterial(material(p.material, SLOT_COLOR[p.slot] || [0.5, 0.5, 0.5, 1]));
    meshes.get(p.mesh).addPrimitive(prim);
  }

  // 3) 모자: 원본 머리(모자를 준 인물)의 머리뼈 상자를 새 남성 머리 상자에 맞춘다(눈 높이·앞뒤 가운데 기준, 축마다 배율)
  const headBox = (verts, eyeY) => {
    const up = verts.filter((v) => v[1] > eyeY);
    const xs = up.map((v) => v[0]), zs = up.map((v) => v[2]);
    return { eyeY, crown: Math.max(...up.map((v) => v[1])), w: Math.max(...xs) - Math.min(...xs), zMid: (Math.max(...zs) + Math.min(...zs)) / 2, d: Math.max(...zs) - Math.min(...zs) };
  };
  const partVerts = (mat) => {
    const p = H.parts.find((q) => q.material === mat);
    const out = [];
    for (let i = 0; i < p.position.length; i += 3) out.push(p.position.slice(i, i + 3));
    return out;
  };
  const meanY = (vs) => vs.reduce((s, v) => s + v[1], 0) / vs.length;
  const newHead = headBox([...partVerts('Male_Skin'), ...partVerts('Male_Scalp')], meanY([...partVerts('Male_Eye'), ...partVerts('Male_Sclera')]));
  const headJ = index.get('Head');
  for (const hat of HATS) {
    const src = await io.read(checkSource(srcDir, hat.file));
    const snode = src.getRoot().listNodes().find((n) => n.getName() === hat.node);
    const prims = snode.getMesh().listPrimitives();
    const verts = (mat) => {
      const p = prims.find((q) => q.getMaterial().getName() === mat);
      const a = p.getAttribute('POSITION').getArray(), out = [];
      for (let i = 0; i < a.length; i += 3) out.push(toAvatar([a[i], a[i + 1], a[i + 2]]));
      return out;
    };
    const oldHead = headBox(DONOR_HEAD.flatMap(verts), meanY(verts('Eye')));
    // 새 머리는 원본보다 앞뒤로 길고 이마가 나와 있어 상자만 맞추면 이마가 모자 안쪽 면을 뚫는다 → 좌우·앞뒤로 HAT_ROOM만큼 여유
    const k = [HAT_ROOM * newHead.w / oldHead.w, (newHead.crown - newHead.eyeY) / (oldHead.crown - oldHead.eyeY), HAT_ROOM * newHead.d / oldHead.d];
    const fit = (v) => [v[0] * k[0], newHead.eyeY + (v[1] - oldHead.eyeY) * k[1], newHead.zMid + (v[2] - oldHead.zMid) * k[2]];
    const mesh = doc.createMesh(hat.name);
    for (const p of prims) {
      const sm = p.getMaterial();
      if (!hat.prims.includes(sm.getName())) continue;
      const a = p.getAttribute('POSITION').getArray(), na = p.getAttribute('NORMAL').getArray();
      const n = a.length / 3;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), jn = new Uint8Array(n * 4), wt = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        pos.set(toLocal(fit(toAvatar([a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]))), i * 3);
        // 축마다 다른 배율 → 법선은 역배율로(메시 공간 x·y·z = 아바타 -x·z·y)
        const q = [na[i * 3] / k[0], na[i * 3 + 1] / k[2], na[i * 3 + 2] / k[1]];
        const l = Math.hypot(...q) || 1;
        nor.set([q[0] / l, q[1] / l, q[2] / l], i * 3);
        jn[i * 4] = headJ; wt[i * 4] = 1;
      }
      const prim = doc.createPrimitive()
        .setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', nor))
        .setAttribute('JOINTS_0', acc('VEC4', jn)).setAttribute('WEIGHTS_0', acc('VEC4', wt))
        .setIndices(acc('SCALAR', Uint16Array.from(p.getIndices().getArray())))
        .setMaterial(material(`${hat.name}_${sm.getName()}`, sm.getBaseColorFactor()));
      mesh.addPrimitive(prim);
    }
    if (mesh.listPrimitives().length !== hat.prims.length) throw new Error(`${hat.file}: 필요한 재질(${hat.prims.join(',')})을 다 찾지 못했어요`);
    addNode(hat.name, mesh);
    console.log(`${hat.name}: 배율 ${k.map((x) => x.toFixed(3)).join(' × ')}`);
  }

  // 4) 안 쓰는 동작은 채널·샘플러까지 지운다(애니메이션만 지우면 그 데이터가 파일에 남는다)
  for (const a of root.listAnimations()) {
    const name = a.getName().split('|').pop();
    if (KEEP_CLIPS.includes(name)) { a.setName(name); continue; }
    for (const c of a.listChannels()) c.dispose();
    for (const s of a.listSamplers()) s.dispose();
    a.dispose();
  }
  await doc.transform(
    L.resample({ tolerance: 1e-4 }),
    L.dedup({ keepUniqueNames: true }),   // 남녀 재질은 색이 같아도 이름대로 둔다(게임은 '메시/재질' 이름으로 부품을 찾는다)
    L.prune({ keepLeaves: false }),
    L.quantize({ pattern: /^(NORMAL|WEIGHTS_0)$/, quantizeNormal: 8, quantizeWeight: 8, cleanup: true }),
    L.prune({ keepLeaves: false })
  );
  const got = root.listAnimations().map((a) => a.getName()).sort();
  if (got.join() !== [...KEEP_CLIPS].sort().join()) throw new Error('동작 목록이 달라요: ' + got.join());
  if (root.listSkins().length !== 1 || root.listSkins()[0].listJoints().length !== 62) throw new Error('뼈대가 하나(62관절)가 아니에요');
  writeFileSync(OUT, await io.writeBinary(doc));
  const tris = {};
  for (const p of H.parts) tris[p.mesh.split('_')[0]] = (tris[p.mesh.split('_')[0]] || 0) + p.indices.length / 3;
  console.log(`${OUT}: ${statSync(OUT).size} bytes, clips ${got.join(', ')}, 몸 삼각형 ${JSON.stringify(tris)}, 원본 ${basename(srcDir)}`);
}

main(process.argv.slice(2)).catch((err) => { console.error(err.message || err); process.exitCode = 1; });
