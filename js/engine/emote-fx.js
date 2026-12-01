/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 이모트 효과 입자(하트·반짝임·색종이·음표·먼지). 모든 대원의 효과를 점 구름 하나(그리기 호출 1번)로 그린다.
 *          모양은 무늬(텍스처) 없이 셰이더가 점 안에서 직접 그린다.
 */
/*
 *   const fx = createEmoteFx(scene);
 *   fx.burst(kind, [x, y, z], n)    // kind: 'heart' | 'spark' | 'confetti' | 'note' | 'dust'. 모르는 종류는 무시한다
 *   fx.update(dt)                    // 매 프레임
 *   fx.count / fx.dispose()
 *
 * 어디서 터질지는 동작 정의(engine/emoteanim.js의 fx)가 정하고, 대원 몸(operator-model.js OperatorBody.fxOut)이 월드 위치를 붙여 내놓는다.
 * 입자는 최대 MAX개. 꽉 차면 가장 오래된 것부터 덮어쓴다. 게임 판정과는 상관없는 장식이다(같은 방 사람마다 흩어지는 모양이 달라도 된다).
 */
import * as THREE from 'three';

export const MAX_PARTICLES = 160;

/** 종류별: 번호(셰이더), 수명(초), 크기(m), 퍼지는 속도, 위로 뜨는 속도, 중력, 색 후보 */
export const FX_KINDS = Object.freeze({
  heart: Object.freeze({ k: 0, life: 1.5, size: 0.17, spread: 0.35, up: 0.65, gravity: 0.15, colors: [0xff4f86, 0xff86aa, 0xff3d6e, 0xffb3c8] }),
  spark: Object.freeze({ k: 1, life: 0.65, size: 0.13, spread: 1.5, up: 0.5, gravity: -1.2, colors: [0xfff1b8, 0xffffff, 0xffd166] }),
  confetti: Object.freeze({ k: 2, life: 1.7, size: 0.085, spread: 1.1, up: 2.3, gravity: -4.2, colors: [0xff5a5f, 0x3f8cff, 0xffd166, 0x6ef08a, 0xf08ad9, 0xffffff] }),
  note: Object.freeze({ k: 3, life: 1.3, size: 0.17, spread: 0.45, up: 0.75, gravity: 0.1, colors: [0xffffff, 0x9be7ff, 0xffe08a] }),
  dust: Object.freeze({ k: 4, life: 0.6, size: 0.3, spread: 0.9, up: 0.15, gravity: 0.2, colors: [0xb8ab95, 0xa39a8a] })
});

const VERT = [
  'attribute vec3 aColor;',
  'attribute vec4 aData;',          // 크기(m), 종류, 나이(0..1), 회전
  'uniform float uScale;',
  'varying vec3 vColor;',
  'varying vec3 vData;',
  'void main() {',
  '  vColor = aColor;',
  '  vData = aData.yzw;',
  '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
  '  float age = aData.z;',
  '  float grow = aData.y > 3.5 ? 0.5 + age : min(1.0, age * 8.0);',     // 먼지는 퍼지며 커지고, 나머지는 톡 튀어나온다
  '  gl_PointSize = aData.x * grow * uScale / max(0.1, -mv.z);',
  '  gl_Position = projectionMatrix * mv;',
  '  if (age >= 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',           // 끝난 입자는 화면 밖으로
  '}'
].join('\n');
const FRAG = [
  'varying vec3 vColor;',
  'varying vec3 vData;',
  'float sdHeart(vec2 p) {',
  '  p.x = abs(p.x); p.y += 0.55;',
  '  if (p.y + p.x > 1.0) return sqrt(dot(p - vec2(0.25, 0.75), p - vec2(0.25, 0.75))) - 0.35355;',
  '  return sqrt(min(dot(p - vec2(0.0, 1.0), p - vec2(0.0, 1.0)), dot(p - 0.5 * max(p.x + p.y, 0.0), p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);',
  '}',
  'void main() {',
  '  vec2 p = (gl_PointCoord - 0.5) * 2.0;',
  '  p.y = -p.y;',
  '  float c = cos(vData.z), s = sin(vData.z);',
  '  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);',
  '  float kind = vData.x, age = vData.y, a = 0.0;',
  '  if (kind < 0.5) a = smoothstep(0.06, -0.02, sdHeart(q * 1.25));',
  '  else if (kind < 1.5) a = smoothstep(0.2, 0.0, abs(q.x) * abs(q.y) * 9.0 + dot(q, q) * 0.45 - 0.18);',      // 네 갈래 반짝임
  '  else if (kind < 2.5) a = step(abs(q.x), 0.8) * step(abs(q.y), 0.32 + 0.3 * abs(sin(age * 21.0 + vData.z)));',   // 팔랑이는 색종이
  '  else if (kind < 3.5) a = max(smoothstep(0.34, 0.28, length(q - vec2(-0.25, -0.5))), step(abs(q.x - 0.03), 0.07) * step(-0.5, q.y) * step(q.y, 0.75)) + step(0.0, q.x) * step(q.x, 0.5) * step(0.5, q.y) * step(q.y, 0.75);',   // 음표
  '  else a = smoothstep(1.0, 0.2, length(p)) * 0.45;',
  '  a = clamp(a, 0.0, 1.0) * smoothstep(1.0, 0.72, age);',
  '  if (a < 0.02) discard;',
  '  gl_FragColor = vec4(vColor, a);',
  '  #include <tonemapping_fragment>',
  '  #include <colorspace_fragment>',
  '}'
].join('\n');

export function createEmoteFx(scene, { max = MAX_PARTICLES } = {}) {
  const pos = new Float32Array(max * 3), color = new Float32Array(max * 3), data = new Float32Array(max * 4);
  const vel = new Float32Array(max * 3), life = new Float32Array(max), age = new Float32Array(max), grav = new Float32Array(max), spin = new Float32Array(max);
  for (let i = 0; i < max; i++) { age[i] = 1; data[i * 4 + 2] = 1; life[i] = 1; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aData', new THREE.BufferAttribute(data, 4).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 600 } }, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, toneMapped: false
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'emote-fx';
  points.frustumCulled = false;
  points.renderOrder = 9;
  points.visible = false;
  // 화면 높이에 맞춘 점 크기(원근): 세로 시야각과 그리는 버퍼 높이로 계산한다
  points.onBeforeRender = (renderer, sc, camera) => {
    const target = renderer.getRenderTarget();   // 그림 대상(상점 미리 보기)에 그릴 때는 그 대상의 높이
    const h = target ? target.height : renderer.getDrawingBufferSize(size).y;
    mat.uniforms.uScale.value = h * 0.5 * (camera.projectionMatrix ? camera.projectionMatrix.elements[5] : 1.3);
  };
  if (scene) scene.add(points);
  const tmp = new THREE.Color(), size = new THREE.Vector2();
  let next = 0, live = 0;

  function burst(kind, at, n = 4) {
    const K = FX_KINDS[kind];
    if (!K || !at) return 0;
    const count = Math.min(24, Math.max(1, n | 0));
    for (let j = 0; j < count; j++) {
      const i = next;
      next = (next + 1) % max;
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
      pos[i * 3] = at[0] + Math.cos(a) * 0.06 * r; pos[i * 3 + 1] = at[1] + (Math.random() - 0.3) * 0.08; pos[i * 3 + 2] = at[2] + Math.sin(a) * 0.06 * r;
      vel[i * 3] = Math.cos(a) * K.spread * r; vel[i * 3 + 1] = K.up * (0.6 + 0.6 * Math.random()); vel[i * 3 + 2] = Math.sin(a) * K.spread * r;
      tmp.setHex(K.colors[(Math.random() * K.colors.length) | 0]);
      color[i * 3] = tmp.r; color[i * 3 + 1] = tmp.g; color[i * 3 + 2] = tmp.b;
      data[i * 4] = K.size * (0.75 + 0.5 * Math.random()); data[i * 4 + 1] = K.k; data[i * 4 + 2] = 0;
      data[i * 4 + 3] = K.k === 0 || K.k === 3 ? (Math.random() - 0.5) * 0.6 : Math.random() * 6.28;
      spin[i] = K.k === 2 ? (Math.random() - 0.5) * 9 : K.k === 1 ? 2 : 0;
      life[i] = K.life * (0.8 + 0.4 * Math.random()); age[i] = 0; grav[i] = K.gravity;
    }
    points.visible = true;
    return count;
  }

  function update(dt) {
    if (!points.visible || !(dt > 0)) return;
    live = 0;
    const drag = Math.max(0, 1 - 2.2 * dt);
    for (let i = 0; i < max; i++) {
      if (age[i] >= 1) continue;
      age[i] = Math.min(1, age[i] + dt / life[i]);
      vel[i * 3] *= drag; vel[i * 3 + 2] *= drag;
      vel[i * 3 + 1] += grav[i] * dt;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      data[i * 4 + 2] = age[i];
      data[i * 4 + 3] += spin[i] * dt;
      if (age[i] < 1) live++;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aData.needsUpdate = true;
    geo.attributes.aColor.needsUpdate = true;
    if (!live) points.visible = false;
  }

  return {
    burst, update, points,
    get count() { return live; },
    dispose() { points.removeFromParent(); geo.dispose(); mat.dispose(); }
  };
}
