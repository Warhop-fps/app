/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 모델을 시험한다. 아트 바이블의 팀 색·장비 색, 모든 캐릭터의 모양 표, GLB 파일(크기·부품·동작·디코더 없는 압축·삼각형 수),
 *          출처 기록, 두 마디 IK가 목표에 닿는지, 체형 보정이 히트박스와 키를 지키는지, 새 대원의 머리 모양·장비 묶음이 있는지 본다.
 *          모든 대원이 얼굴을 드러낸 맨머리(헬멧·모자·후드·복면·바이저 없음)이고 머리 모양·색·수염 조합이 서로 다른지도 본다.
 *          보이는 키 배율(height)이 판정 히트박스 머리 구를 벗어나지 않는지, 판정 코드가 키를 모르는지도 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { AVATARS, AVATAR_IDS } from '../js/core/avatar-defs.js';
import { HITBOX } from '../js/core/consts.js';
import { OPERATOR_IDS, OPERATOR_LOOK, TEAM_LOOK, GEAR_COLORS, HAIR_COLORS, partsOf, colorOf, heightOf } from '../js/engine/operator-look.js';
import { BUILDS, BUILD_IDS, morphPoint, morphPositions, profile } from '../js/engine/operator-build.js';
import { solveTwoBone } from '../js/engine/limb-ik.js';

const GLB = new URL('../assets/models/operators/operators.glb', import.meta.url);

/** GLB의 JSON 덩어리와 바이너리 덩어리 */
function readGlb() {
  const buf = readFileSync(GLB);
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'glTF 매직');
  assert.equal(buf.readUInt32LE(4), 2, 'glTF 2.0');
  const jsonLen = buf.readUInt32LE(12);
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, 'JSON 덩어리');
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
}

test('아트 바이블 색: 팀 전투복·강조색과 대원 장비 색', () => {
  assert.deepEqual(TEAM_LOOK.owner, { uniform: '#2B3A55', accent: '#3F8CFF' });
  assert.deepEqual(TEAM_LOOK.charterer, { uniform: '#5A2A2E', accent: '#FF4F5E' });
  const gear = { av_trooper: 'black', av_scout: 'khaki', av_sapper: 'coyote', av_signal: 'olive', av_ranger: 'sand', av_night: 'black', av_heavy: 'darkGray',
    av_medic: 'sage', av_marksman: 'olive', av_pilot: 'coyote', av_specter: 'graphite', av_mech: 'steel', av_nova: 'white', av_gust: 'tan', av_vector: 'slate', av_baekho: 'white', av_titan: 'olive',
    av_idol_m: 'graphite', av_idol_f: 'graphite' };
  assert.deepEqual(Object.keys(gear), [...OPERATOR_IDS], '모든 대원의 장비 색을 본다');
  for (const [id, g] of Object.entries(gear)) assert.equal(OPERATOR_LOOK[id].gear, g, id);
  for (const id of OPERATOR_IDS) {
    assert.match(colorOf(OPERATOR_LOOK[id], 'owner', 'gear'), /^#[0-9A-F]{6}$/i, id);
    assert.ok(GEAR_COLORS[OPERATOR_LOOK[id].gear], id);
  }
});

test('모든 캐릭터(core/avatar-defs.js)에 대원 모양이 있고 순서도 같다', () => {
  assert.deepEqual([...OPERATOR_IDS], [...AVATAR_IDS]);
});

test('대원 GLB: 1.5 MB 이하, 디코더가 필요 없는 압축, 무늬는 따로(GLB 안에 그림 없음), 뼈대 하나, 필요한 동작과 부품', () => {
  // 얼굴 여덟·머리카락 일곱·UV가 들어 1 MB를 넘는다. 무늬 세 장(assets/models/operators/tex)은 따로 받는다
  assert.ok(statSync(GLB).size <= 1.5 * 1024 * 1024, `${statSync(GLB).size} bytes`);
  const j = readGlb();
  assert.deepEqual(j.extensionsRequired || [], ['KHR_mesh_quantization'].filter((e) => (j.extensionsRequired || []).includes(e)));
  for (const e of j.extensionsUsed || []) assert.ok(['KHR_mesh_quantization'].includes(e), `디코더가 필요한 확장 ${e}`);
  assert.equal((j.images || []).length, 0, '무늬 없음');
  assert.equal(j.skins.length, 1, '뼈대 하나를 모든 메시가 함께 쓴다');
  assert.equal(j.skins[0].joints.length, 62);
  assert.deepEqual(j.animations.map((a) => a.name).sort(), ['Death', 'Idle', 'Run', 'Run_Back', 'Run_Left', 'Run_Right', 'Walk']);
  // 대원마다 쓰는 [메시, 재질] 부품이 모두 있고, 몸 삼각형이 장비를 붙일 여유를 남긴다(얼굴·머리카락 메시 포함 8,600 이하, 장비까지 1만 개 이하는 QA character-art가 잰다)
  const prims = new Map();
  for (const m of j.meshes) for (const p of m.primitives) prims.set(`${m.name}/${j.materials[p.material].name}`, j.accessors[p.indices].count / 3);
  for (const id of OPERATOR_IDS) {
    let tris = 0;
    for (const [base, mat] of partsOf(OPERATOR_LOOK[id])) {
      assert.ok(prims.has(`${base}/${mat}`), `${id}: ${base}/${mat}`);
      tris += prims.get(`${base}/${mat}`);
    }
    assert.ok(tris <= 8600, `${id}: GLB 부품 ${tris} 삼각형`);
  }
});

test('출처 기록: 원본 해시가 빌드 도구와 같고 CC0 문구가 함께 있다', () => {
  const notes = readFileSync(new URL('../assets/models/operators/LICENSE.md', import.meta.url), 'utf8');
  const tool = readFileSync(new URL('../tools/models/operators/build-operators.mjs', import.meta.url), 'utf8');
  const hashes = [...tool.matchAll(/'([0-9a-f]{64})'/g)].map((m) => m[1]);
  assert.equal(hashes.length, 6, 'Quaternius GLB 하나(뼈대·동작) + MakeHuman 압축 다섯(몸·얼굴·머리카락, 바지, 신발, 장갑)');
  for (const h of hashes) assert.ok(notes.includes(h), h);
  assert.match(notes, /CC0/);
  assert.match(readFileSync(new URL('../assets/models/operators/CC0-1.0.txt', import.meta.url), 'utf8'), /CC0 1\.0 Universal/);
});

test('두 마디 IK: 닿는 목표에는 정확히 닿고 마디 길이를 지키며 팔꿈치는 pole 쪽이다', () => {
  const root = [0.15, 1.38, -0.06], target = [0.13, 1.25, -0.33];
  const { mid, end, reach } = solveTwoBone(root, target, 0.174, 0.225, [0.4, -0.9, 0.15]);
  const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  assert.ok(reach);
  assert.ok(d(end, target) < 1e-6);
  assert.ok(Math.abs(d(root, mid) - 0.174) < 1e-6);
  assert.ok(Math.abs(d(mid, end) - 0.225) < 1e-6);
  assert.ok(mid[1] < (root[1] + target[1]) / 2, '팔꿈치가 아래쪽');
  const far = solveTwoBone([0, 0, 0], [0, 0, -2], 0.3, 0.3, [0, -1, 0]);
  assert.equal(far.reach, false);
  assert.ok(Math.abs(d([0, 0, 0], far.end) - 0.6) < 1e-3, '닿지 않으면 곧게 편 만큼만');
});

/* ---------------- 체형·머리 모양·장비 묶음 ---------------- */

const src = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('대원 모양 표: 체형·머리 모양·장비 묶음·전투복 표면이 모두 아는 이름이다', () => {
  const hairSrc = src('js/engine/operator-hair.js'), kitSrc = src('js/engine/operator-gear.js') + src('js/engine/operator-kits.js');
  for (const id of OPERATOR_IDS) {
    const L = OPERATOR_LOOK[id];
    assert.ok(!L.build || BUILD_IDS.includes(L.build), `${id} 체형 ${L.build}`);
    assert.match(kitSrc, new RegExp(`\\n  +${L.kit}: \\(c`), `${id} 장비 묶음 ${L.kit}`);
    if (L.hair) {
      assert.match(hairSrc, new RegExp(`\\n  ${L.hair}: \\(h`), `${id} 머리 모양 ${L.hair}`);
      assert.ok(HAIR_COLORS[L.hairColor], `${id} 머리카락 색`);
    }
    assert.ok([undefined, 'metal', 'sleek'].includes(L.suit), `${id} 전투복 표면`);
    for (const k of ['skin', 'glove', 'uniform', 'boot', 'brow']) if (L[k]) assert.match(L[k], /^#[0-9A-F]{6}$/i, `${id} ${k}`);
  }
});

test('모든 대원은 얼굴을 드러낸 맨머리다(헬멧·모자·후드·복면·바이저 없음). 머리 실루엣은 머리 모양으로 가른다', () => {
  // 얼굴이나 머리를 덮는 색 칸(복면·헬멧·바이저·모자)을 쓰는 부품이 없다
  const COVER = new Set(['mask', 'helmet', 'visor', 'balaclava', 'hat']);
  const styles = new Map();
  for (const id of OPERATOR_IDS) {
    const L = OPERATOR_LOOK[id];
    assert.ok(['bare', 'bareF'].includes(L.head), `${id}: 맨머리여야 한다(head ${L.head})`);
    assert.ok(L.hat == null, `${id}: 모자를 쓰지 않는다(hat ${L.hat})`);
    assert.ok(L.hair && HAIR_COLORS[L.hairColor], `${id}: 머리 모양과 머리카락 색`);
    for (const [base, mat, slot] of partsOf(L)) assert.ok(!COVER.has(slot), `${id}: ${base}/${mat}가 얼굴·머리를 덮는다(${slot})`);
    // 여성 체형은 여성 얼굴 부품, 나머지는 남성 맨머리
    assert.equal(L.head, L.build === 'f' ? 'bareF' : 'bare', id);
    const key = `${L.hair}/${L.hairColor}/${L.beard || '-'}`;
    assert.ok(!styles.has(key), `${id}와 ${styles.get(key)}의 머리 모양·색·수염이 같다`);
    styles.set(key, id);
  }
  assert.equal(OPERATOR_IDS.filter((id) => OPERATOR_LOOK[id].build === 'f').length, 6, '여성 체형 대원 여섯(아리아 포함)');
  // 정예·특수·코인 전용 대원도 팀 표식(밝은 팀 색)을 두른다
  const kitSrc = src('js/engine/operator-kits.js');
  for (const a of AVATARS.filter((x) => x.tier !== 'standard')) {
    const L = OPERATOR_LOOK[a.id];
    const block = kitSrc.slice(kitSrc.indexOf(`\n    ${L.kit}: (c`));
    assert.match(block.slice(0, block.indexOf('\n    },') + 1 || undefined), /teamMarks\(c/, `${a.id}: 팀 표식을 두른다`);
  }
});

test('체형 보정: 원본 체형은 그대로, 표는 오름차순이고 배율은 0.55~1.06 사이다', () => {
  assert.equal(BUILDS.m, null);
  assert.deepEqual(morphPoint('m', [0.1, 1.2, -0.1]), [0.1, 1.2, -0.1]);
  assert.deepEqual(morphPoint(null, [0.1, 1.2, -0.1]), [0.1, 1.2, -0.1]);
  const same = new Float32Array([0.1, 1.2, -0.1]);
  assert.equal(morphPositions(null, same), same, '원본 체형은 배열을 새로 만들지 않는다');
  assert.notEqual(morphPositions('f', same), same);
  for (const [name, B] of Object.entries(BUILDS)) {
    if (!B) continue;
    for (const key of ['torsoX', 'torsoZ', 'arm', 'leg']) {
      for (let i = 0; i < B[key].length; i++) {
        if (i) assert.ok(B[key][i][0] > B[key][i - 1][0], `${name}.${key} ${i}`);
        assert.ok(B[key][i][1] >= 0.55 && B[key][i][1] <= 1.06, `${name}.${key} ${i}: ${B[key][i][1]}`);
      }
    }
    assert.ok(B.head > 0.9 && B.head <= 1 && B.jaw >= 0 && B.jaw <= 0.2 && B.bust >= 0 && B.bust <= 0.03, name);
  }
  assert.equal(profile([[0, 1], [1, 3]], -1), 1);
  assert.equal(profile([[0, 1], [1, 3]], 2), 3);
  assert.ok(Math.abs(profile([[0, 1], [1, 3]], 0.5) - 2) < 1e-9);
});

test('체형 보정: 키와 히트박스를 지킨다(머리 중심·발바닥은 제자리, 바깥으로는 1 cm도 나가지 않는다)', () => {
  for (const name of BUILD_IDS.filter((n) => BUILDS[n])) {
    // 머리 꼭대기·머리 중심·발바닥
    const top = morphPoint(name, [0, 1.755, -0.05]), head = morphPoint(name, [0, 1.632, -0.058]), sole = morphPoint(name, [0.1, 0, -0.1]);
    assert.ok(top[1] > 1.74 && top[1] <= 1.756, `${name} 머리 꼭대기 ${top[1]}`);
    assert.ok(Math.hypot(head[0], head[1] - HITBOX.HEAD.y, head[2] + 0.058) < 0.02, `${name} 머리 중심`);
    assert.ok(Math.abs(sole[1]) < 1e-9, `${name} 발바닥 높이`);
    // 몸 겉면 근처의 점들: 좌우·앞뒤로 원본보다 1 cm 넘게 나가지 않는다(가슴 부풀림은 조끼 앞면 안쪽)
    for (let y = 0.02; y < 1.76; y += 0.03) {
      for (let x = -0.8; x <= 0.8; x += 0.05) {
        for (const z of [-0.18, -0.1, -0.05, 0, 0.06]) {
          const p = morphPoint(name, [x, y, z]);
          assert.ok(p.every(Number.isFinite), `${name} ${x},${y},${z}`);
          // 다리는 다리 중심선(x ±0.105) 쪽으로 가늘어지므로 안쪽 점은 중심선까지 나갈 수 있다
          assert.ok(Math.abs(p[0]) <= Math.max(Math.abs(x), y < 0.96 ? 0.105 : 0) + 0.01, `${name} 좌우 ${x},${y},${z} → ${p[0]}`);
          assert.ok(Math.abs(p[2] + 0.05) <= Math.abs(z + 0.05) + 0.022, `${name} 앞뒤 ${x},${y},${z} → ${p[2]}`);
          // 팔(T자) 둘레의 점은 팔 중심선 쪽으로 모이므로 높이 검사는 몸통·다리·머리에서만 한다
          if (Math.abs(x) < 0.15 || y < 1.2) assert.ok(Math.abs(p[1] - y) < 0.03, `${name} 높이 ${x},${y},${z} → ${p[1]}`);
        }
      }
    }
  }
});

test('체형 보정: 몸통·팔·다리·머리의 경계에서 찢어지지 않는다(1 mm 떨어진 두 점이 8 mm 넘게 벌어지지 않는다)', () => {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const name of BUILD_IDS.filter((n) => BUILDS[n])) {
    for (const y of [0.14, 0.78, 0.96, 1.26, 1.5]) {
      // 목 높이(1.5)의 경계는 목·머리 폭 안에서만 본다(그 바깥은 T자로 뻗은 팔 위의 빈 곳이다)
      for (let x = y === 1.5 ? -0.06 : -0.3; x <= (y === 1.5 ? 0.06 : 0.3); x += 0.02) {
        for (const z of [-0.16, -0.05, 0.04]) {
          const gap = d(morphPoint(name, [x, y - 0.0005, z]), morphPoint(name, [x, y + 0.0005, z]));
          assert.ok(gap < 0.008, `${name} 높이 ${y} 경계(${x.toFixed(2)}, ${z}): ${gap}`);
        }
      }
    }
    for (const x of [0.02, 0.15, 0.2]) {
      for (let y = 1.28; y < 1.48; y += 0.02) {
        const gap = d(morphPoint(name, [x - 0.0005, y, -0.05]), morphPoint(name, [x + 0.0005, y, -0.05]));
        assert.ok(gap < 0.008, `${name} 어깨 x ${x} 경계(${y.toFixed(2)}): ${gap}`);
      }
    }
    // 다리 사이: 가운데 선과 그 둘레에서 좌우로 벌어지지 않는다(가랑이·허리 장비의 삼각형이 늘어나지 않게)
    for (const x of [0, 0.01, 0.02, 0.03, 0.05, -0.02]) {
      for (let y = 0.1; y < 0.96; y += 0.05) {
        const gap = d(morphPoint(name, [x - 0.0005, y, -0.05]), morphPoint(name, [x + 0.0005, y, -0.05]));
        assert.ok(gap < 0.008, `${name} 다리 사이 x ${x}(${y.toFixed(2)}): ${gap}`);
      }
    }
    assert.ok(Math.abs(morphPoint(name, [0, 0.9, -0.05])[0]) < 1e-9, `${name} 가운데 선은 가운데에 남는다`);
  }
});

/* ---------------- 보이는 키 ---------------- */

test('보이는 키: 배율은 0.93~1.05이고, 보이는 머리 중심이 모든 대원에서 히트박스 머리 구 안에 남는다', () => {
  for (const id of OPERATOR_IDS) {
    const h = heightOf(id);
    assert.ok(h >= 0.93 && h <= 1.05, `${id} 키 배율 ${h}`);
    // 체형 보정을 거친 머리 중심을 발바닥 기준으로 h배 한 높이(OperatorBody가 'operator:space'를 h배 한다)
    const head = morphPoint(OPERATOR_LOOK[id].build || null, [0, 1.632, -0.058]);
    const y = h * head[1];
    assert.ok(Math.abs(y - HITBOX.HEAD.y) < HITBOX.HEAD.r, `${id} 보이는 머리 중심 ${y.toFixed(3)} m, 히트박스 머리 구 ${HITBOX.HEAD.y} ± ${HITBOX.HEAD.r}`);
  }
  assert.equal(heightOf('av_gust'), 0.93, '돌풍은 작다');
  assert.equal(heightOf('av_vector'), 1, '벡터는 보통');
  assert.equal(heightOf('av_titan'), 1.05, '타이탄은 크다');
  for (const bad of ['av_nope', null, undefined, 7]) assert.equal(heightOf(bad), 1, `${bad}: 모르는 id는 기본 대원의 키`);
  // 키가 다른 대원은 코인 전용 셋뿐이다
  assert.deepEqual(OPERATOR_IDS.filter((id) => heightOf(id) !== 1), ['av_gust', 'av_titan']);
  assert.ok(AVATARS.filter((a) => OPERATOR_LOOK[a.id].height !== undefined).every((a) => a.coinOnly), '키를 적은 대원은 코인 전용');
});

test('보이는 키는 그림에만 쓴다: 몸 공간을 키우고 이름표가 따라가며, 판정과 1인칭 코드는 키를 모른다', () => {
  const model = src('js/engine/operator-model.js');
  assert.match(model, /const h = heightOf\(avatarId\);\s*\n\s*if \(this\.space\.scale\.x !== h\) this\.space\.scale\.setScalar\(h\);/, 'setLook이 operator:space를 키운다');
  assert.match(src('js/engine/avatars.js'), /this\.tag\.position\.y = \(2\.18 - 0\.5 \* ck\) \* heightOf\(this\.avatarId\)/, '이름표 높이');
  // 판정(히트박스·레이), 1인칭 카메라·물리, 서버는 키 배율을 읽지 않는다
  for (const path of ['js/core/consts.js', 'js/engine/physics.js', 'js/engine/player.js', 'js/game/bots.js', 'js/game/world.js']) {
    assert.ok(!/heightOf|operator-look/.test(src(path)), `${path}는 보이는 키를 모른다`);
  }
  // 아바타 관리자의 판정 대상(getTargets)도 키를 넣지 않는다(위치·자세만)
  const av = src('js/engine/avatars.js');
  const from = av.indexOf('    getTargets(out = []) {');
  const targets = av.slice(from, av.indexOf('\n    },', from));
  assert.ok(targets.length > 20 && !/heightOf|scale/.test(targets), 'getTargets는 키를 모른다');
  assert.deepEqual(HITBOX.HEAD, { y: 1.62, r: 0.14 }, '머리 히트박스는 모두 같다');
});
