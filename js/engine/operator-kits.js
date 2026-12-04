/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 정예·특수·코인 전용 대원 10명의 직접 만든 장비 묶음(의무병·저격수·파일럿·스펙터·기계병·노바·백호, 키가 다른 돌풍, 벡터, 타이탄).
 *          기본 대원 7명의 묶음은 engine/operator-gear.js에 있고, 이 파일은 그 묶음 표에 합쳐진다.
 */
/*
 *   makeEliteKits(도우미) → { 묶음 이름: (c, look, H) => [[뼈 이름, 지오메트리(, 옮기는 법)], …] }
 *   c = { accent, uniform, strobe, gear, gearDark } (accent·uniform·strobe는 팀 색 자리표시. 대원 모델이 팀마다 바꿔 칠한다)
 *   H = 머리 도우미(engine/operator-hair.js headOf): 머리띠·고글을 맨머리 겉면과 머리카락 위에 앉힌다.
 *
 * 좌표는 기준 몸의 바인드 자세(T자)다. 남녀 어느 대원의 장비도 여기서는 기준 몸에 맞춰 만들고, 붙일 때 실제 몸(남·여)을 잰 단면 표로 옮겨진다
 * (engine/operator-gear.js gearOf → engine/operator-fit.js). 몸 자리는 engine/operator-gear.js BODY 표(가슴 앞면·등 뒷면·어깨 위·목 단면)에서 잡는다.
 * 가슴 뼈에 붙어도 목을 따라야 하는 깃·목 고리는 세 번째 칸에 'neck'을 적는다.
 * 설계 원칙(docs/art/CHARACTER_ART.md): 얼굴은 모두 드러낸다(헬멧·후드·복면·모자·가리개 없음) / 머리 실루엣은 머리 모양으로 구별한다 /
 *   팀 색(팀 색을 섞은 전투복 + 밝은 표식)은 어느 대원이든 남기고, 망토·숄·배낭이 표식을 가리면 그 위나 아래에 따로 둔다 /
 *   실존 부대·상표·남의 캐릭터를 닮게 만들지 않는다 /
 *   빛나는 부분은 팀 강조색(strobe)의 작은 표시등 정도로 줄인다(적·아군이 색으로 갈린다) / 비싼 대원일수록 장비가 촘촘하다.
 */
import { TAU, FX, paint, glow, gloss, metal, weave, box, slab, merge, place, rbox, cyl, cylX, cylZ, shell, ball, flipped, rod, mix, tube, lathe, sheet, mottled, wrapX, wrapY } from './operator-prims.js';

const PI = Math.PI;
const WHITE = 0xe6e9eb, STEEL = metal(0x9aa3ad), BRASS = metal(0xb08a3c), BRONZE = metal(0x8c6a3f);
const INK = 0x17181b;

export function makeEliteKits({ BODY, teamMarks, shinGuards, kneePads, KNEE_PAD_Z, straps, carrier, pouches, headset, neckWrap, neckHeadset }) {
  /** 앞이 트인 세운 깃(높은 깃 재킷·방탄 깃). 안감을 함께 만든다 */
  const collar = (hex, inner, { r0 = 0.125, r1 = 0.102, y0 = 1.43, y1 = 1.5, open = 0.85, sz = 0.92 } = {}) => [
    lathe([[r0, y0], [(r0 + r1) / 2 + 0.003, (y0 + y1) / 2], [r1, y1]], 16, 0, 0, -0.035, hex, 1, sz, PI + open, TAU - 2 * open),
    flipped(lathe([[r0 - 0.006, y0], [(r0 + r1) / 2 - 0.003, (y0 + y1) / 2], [r1 - 0.006, y1]], 16, 0, 0, -0.035, inner, 1, sz, PI + open, TAU - 2 * open))
  ];
  /** 매개 곡면: f(s, t) → 점(s 가로 0..1, t 세로 0..1, t = 0이 위). 양면 판 */
  const surface = (cols, rows, f, hex) => sheet(1, 1, cols, rows, (u, v) => { const p = f(u + 0.5, 0.5 - v); return [p[0] - u, p[1] - v, p[2]]; }, hex);
  /** 표 [[열쇠, 값…], …](열쇠 오름차순)에서 열쇠 k의 값들(사이는 곧게 잇는다) */
  const lookup = (tab, k) => {
    if (k <= tab[0][0]) return tab[0].slice(1);
    for (let i = 1; i < tab.length; i++) if (k <= tab[i][0]) { const a = tab[i - 1], b = tab[i], t = (k - a[0]) / (b[0] - a[0]); return a.slice(1).map((v, j) => v + (b[j + 1] - v) * t); }
    return tab[tab.length - 1].slice(1);
  };

  /*
   * 스펙터 망토: 새 남성 몸을 잰 좌표로 바로 만든다(옮기지 않는다). 왼 어깨에 걸쳐 왼쪽 옆으로는 엉덩이까지, 등으로는 허벅지 가운데까지 내려온다.
   * 가로는 몸통 둘레 각 θ(0 = 앞, π/2 = 왼쪽, π = 뒤), 세로는 목 둘레 → 어깨 너머 → 아래. 가운데 z -0.06에서 옆 W·앞 F·뒤 B만큼 떨어진 타원 위의 점이다.
   * 옆은 팔(차렷 자세의 위팔) 바깥에 오도록 넓다. 오른쪽 끝은 목 뒤에서 오른쪽 날개뼈로 비스듬히 내려가 앞에서는 오른팔 뒤로 숨는다.
   */
  const CAPE_TOP = [[0, 1.505, 0.085, 0.075, 0.075], [1, 1.487, 0.135, 0.092, 0.095], [2, 1.476, 0.2, 0.112, 0.112], [3, 1.46, 0.245, 0.135, 0.13], [4, 1.43, 0.265, 0.155, 0.148], [5, 1.385, 0.272, 0.17, 0.158]];
  const CAPE_HEM = [[0.36, 0.98], [0.5, 1.0], [0.6, 0.95], [0.75, 0.85], [0.95, 0.72], [1.1, 0.76], [1.25, 0.9], [1.42, 1.12]];
  const CAPE_BACK = [[0.72, 0.2], [1.0, 0.172], [1.32, 0.162], [1.385, 0.158]];
  /** 늘어진 자락의 점: 둘레 각 th, 높이 y(어깨 끝 1.385 ~ 아래 끝), 겉으로 off만큼 띄운다 */
  const capeAt = (th, y, off = 0) => {
    const q = (1.385 - y) / (1.385 - lookup(CAPE_HEM, th / PI)[0]), c = Math.cos(th);
    const W = 0.272 + 0.013 * q + off, F = 0.17 + 0.02 * q + off, B = lookup(CAPE_BACK, y)[0] + off;
    return [-W * Math.sin(th), y, -0.06 - (c >= 0 ? F : B) * c];
  };
  /** 행 k(0 = 목, 12 = 아래 끝)의 가로 s(0..1) 자리 각 */
  const capeTh = (s, k) => (0.36 + s * (0.69 + 0.15 * Math.min(1, k / 8))) * PI;
  const specterCape = (hex) => surface(16, 12, (s, t) => {
    const k = t * 12, th = capeTh(s, k);
    if (k > 5) { const hem = lookup(CAPE_HEM, th / PI)[0]; return capeAt(th, 1.385 + (hem - 1.385) * (k - 5) / 7); }
    const [y, W, F, B] = lookup(CAPE_TOP, k), c = Math.cos(th);
    return [-W * Math.sin(th), y, -0.06 - (c >= 0 ? F : B) * c];
  }, hex);
  /**
   * 망토 겉의 팀 색(망토가 등 표식과 왼팔 완장을 덮어 팀 색 면적이 모자라지 않게): 아래 끝 테(4 cm), 등 가운데 표식,
   * 왼팔 위 망토에 두른 완장. 모두 망토 겉면을 따라 3 mm 띄운 휜 판이다
   */
  const capeMarks = (hex) => merge([
    surface(16, 1, (s, t) => { const th = capeTh(s, 12), hem = lookup(CAPE_HEM, th / PI)[0]; return capeAt(th, hem + 0.04 * (1 - t), 0.003); }, hex),
    surface(6, 2, (s, t) => capeAt((0.9 + 0.2 * s) * PI, 1.33 - 0.12 * t, 0.003), hex),
    surface(8, 1, (s, t) => capeAt((0.37 + 0.38 * s) * PI, 1.36 - 0.06 * t, 0.003), hex)
  ]);

  /*
   * 돌풍 스카프 자락: 새 여성 몸을 잰 좌표로 바로 만든다(옮기지 않는다). 목 왼쪽 뒤에서 나와 왼쪽(조금 뒤)으로 바람에 날린다.
   * 자락 폭은 거의 위아래로 서고 길이를 따라 조금씩 비틀린다. T자 자세의 왼팔보다 8 cm 넘게 뒤라 팔과 겹치지 않는다
   */
  const scarfTail = (len, dy, dz, w, hex) => surface(10, 1, (s, t) => {
    const x = -0.066 - len * 0.92 * s, y = 1.475 + dy - 0.05 * s - 0.06 * s * s + 0.012 * Math.sin(7 * s), z = 0.012 + dz + 0.12 * s + 0.015 * Math.sin(5 * s);
    const ph = 0.45 * Math.sin(6 * s + dz * 40), half = w * (1 - 0.35 * s) * (0.5 - t);
    return [x, y + half * Math.cos(ph), z + half * Math.sin(ph)];
  }, hex);

  /*
   * 저격수 위장 숄(잎 뭉치 천): 새 여성 몸을 잰 좌표로 바로 만든다(옮기지 않는다). 목 둘레에서 두 어깨를 덮고, 앞은 가슴 위(1.29)까지 두 자락,
   * 옆은 어깨 끝 아래(1.35), 등은 허리 위(1.11)까지 내려온다. 가로는 몸통 둘레 각 θ(0 = 앞, π/2 = 왼쪽, π = 뒤, 앞 가운데 ±0.12π는 트임),
   * 세로는 목 → 어깨 → 아래 자락(행 0~5는 어깨를 넘는 고리, 6~10은 늘어진 자락). 가운데 z -0.04에서 옆 W·앞 F·뒤 B만큼 떨어진 타원 위의 점이다.
   * 등 가운데는 꽁지머리(operator-hair.js ponytail)보다 1 cm 안쪽이라 머리채가 숄 위로 내려온다.
   * 아래 끝은 한 칸씩 들쭉날쭉하고, 겉으로만 부풀린 잔털(1 cm 이내)과 얼룩 색으로 잎 뭉치처럼 보인다.
   */
  const SHAWL_TOP = [[0, 1.505, 0.085, 0.08, 0.085], [1, 1.497, 0.13, 0.1, 0.095], [2, 1.488, 0.18, 0.125, 0.103], [3, 1.48, 0.22, 0.145, 0.108], [4, 1.455, 0.252, 0.16, 0.115], [5, 1.42, 0.268, 0.168, 0.13]];
  const SHAWL_HEM = [[0.12, 1.29], [0.3, 1.31], [0.45, 1.35], [0.55, 1.35], [0.7, 1.27], [0.85, 1.16], [1, 1.11]];
  const SHAWL_BACK = [[1.1, 0.115], [1.2, 0.12], [1.26, 0.132], [1.32, 0.144], [1.36, 0.148], [1.42, 0.13]];
  const rnd = (a, b = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  const ghillie = (hexes) => mottled(surface(28, 10, (s, t) => {
    const i = Math.round(s * 28), k = Math.round(t * 10), th = (0.12 + 1.76 * s) * PI, fold = Math.min(th, TAU - th) / PI;   // fold: 0 앞 ~ 1 뒤
    let y, W, F, B;
    if (k <= 5) [y, W, F, B] = lookup(SHAWL_TOP, k);
    else {
      const q = (k - 5) / 5, hem = lookup(SHAWL_HEM, fold)[0] + (i % 2 ? -1 : 1) * (0.01 + 0.02 * rnd(i)) * q;   // 들쭉날쭉한 아래 끝
      y = 1.42 + (hem - 1.42) * q; W = 0.268 + 0.012 * q; F = 0.168 + 0.01 * q; B = lookup(SHAWL_BACK, y)[0];
    }
    if (k === 0) y -= 0.02 * Math.max(0, Math.cos(th));                                               // 목 앞은 턱 밑을 피해 조금 낮게
    const pony = Math.min(1, Math.abs(th - PI) / (0.12 * PI)), puff = 0.01 * rnd(i, k) * pony;           // 겉으로만 부풀린 잔털(꽁지머리 자리는 빼고)
    y += (k <= 5 ? 0.008 : 0.004) * rnd(k, i) * pony;
    const c = Math.cos(th);
    return [-(W + puff) * Math.sin(th), y, -0.04 - ((c >= 0 ? F : B) + puff) * c];
  }, weave(hexes[0])), hexes);

  return {
    /* 의무병: 판 없는 세이지 가슴 장비(겹 주머니 두 쌍과 가운데 주머니·펜), 가슴 끈, 등 구급 배낭(가운데 흰 띠·벨크로 패치·앞주머니), 오른 허벅지 구급 주머니 */
    medic: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), rz = BODY.front - 0.018, bz = BODY.back + 0.055;
      return [
        ['Chest', merge([
          box(0.26, 0.11, 0.026, 0, 1.15, rz, cloth),                                                   // 가슴 장비 판
          ...[1, -1].flatMap((s) => pouches([s * 0.055, s * 0.105], 1.145, rz - 0.013, cloth, dark, { w: 0.046, h: 0.085, d: 0.032 })),   // 겹 주머니 두 쌍
          box(0.04, 0.07, 0.025, 0, 1.14, rz - 0.025, dark), box(0.006, 0.03, 0.006, 0.01, 1.185, rz - 0.036, WHITE, 0),   // 가운데 주머니와 펜
          ...straps(dark, { front: rz, back: bz - 0.05, y0: 1.2, w: 0.036 }),
          box(0.2, 0.018, 0.012, 0, 1.3, rz - 0.004, dark, 0),                                          // 가슴 끈
          slab(0.25, 0.3, 0.1, 0, 1.225, bz, cloth),                                                    // 구급 배낭(높이로 나눈 판: 흰 띠·패치가 묻히지 않게)
          box(0.19, 0.09, 0.03, 0, 1.16, bz + 0.062, dark),                                             // 앞주머니
          box(0.256, 0.05, 0.104, 0, 1.25, bz, WHITE),                                                  // 가운데 흰 띠
          box(0.07, 0.045, 0.006, 0, 1.335, bz + 0.052, dark, 0),                                       // 벨크로 패치
          box(0.256, 0.045, 0.104, 0, 1.095, bz, c.accent)                                              // 배낭 아래 팀 색 띠(등 표식 대신)
        ])],
        ['UpperLegR', merge([
          box(0.05, 0.13, 0.1, 0.181, 0.835, -0.05, cloth), box(0.054, 0.03, 0.104, 0.181, 0.872, -0.05, dark, 0),   // 허벅지 구급 주머니
          wrapY(0.105, 0.79, -0.048, 0.067, 0.106, 0.022, dark)
        ])],
        ...teamMarks(c, { back: false, chest: false })
      ];
    },

    /* 저격수: 두 어깨와 등을 덮는 잎 뭉치 위장 숄(앞은 가슴 위, 등은 허리 위까지)과 그 위로 내려온 긴 꽁지머리, 가슴 아래 장비(오른쪽 주머니와 왼쪽 탄 꽂이) */
    marksman: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark);
      return [
        ['Chest', merge([ghillie([0x363e23, 0x4d572c, 0x626c37, 0x747c44])]), null],                    // 위장 숄(새 여성 몸 좌표 그대로)
        ['Chest', merge([
          box(0.22, 0.06, 0.02, 0, 1.18, BODY.front - 0.014, cloth),                                    // 가슴 아래 장비 띠
          box(0.07, 0.07, 0.05, 0.065, 1.18, -0.21, dark), box(0.074, 0.016, 0.054, 0.065, 1.212, -0.21, cloth, 0),   // 오른쪽 주머니와 덮개
          ...[0, 1, 2, 3].map((i) => cyl(0.009, 0.009, 0.05, 6, -0.03 - i * 0.022, 1.18, -0.2, BRASS)),   // 왼쪽 탄 꽂이
          box(0.1, 0.022, 0.012, -0.063, 1.165, -0.199, dark, 0)
        ])],
        ['Chest', merge([box(0.18, 0.07, 0.008, 0, 1.035, 0.062, c.accent)])],                           // 숄 아래 허리 위 팀 색 표식(등 표식은 숄이 덮는다)
        ...teamMarks(c, { back: false, chestY: 1.245 })
      ];
    },

    /* 파일럿: 크림색 털 깃의 비행 재킷, 목에 건 올리브 헤드셋, 낙하산 하네스(세로 끈·버클 단 가슴 끈·어깨 고리·다리 고리), 오른 허벅지 무릎판, 작은 등 팩. 맨손 */
    pilot: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), FUR = weave(0xd8ccb2);
      const loop = (s) => wrapY(s * 0.0917, 0.8, -0.0547, 0.092, 0.098, 0.022, dark);                  // 다리 고리(허벅지 단면보다 1.2 cm 크게)
      return [
        ['Chest', merge([
          ...collar(FUR, 0xb9ad93, { r0: 0.135, r1: 0.105, y0: 1.465, y1: 1.52, open: 0.85, sz: 0.85 }),  // 털 깃
          ...neckHeadset(0x4a5040, 0x2a2d31, { x: 0.085, y: 1.43, z: -0.155 })                            // 목에 건 헤드셋
        ]), 'neck'],
        ['Chest', merge([
          ...straps(dark, { front: -0.186, back: BODY.back + 0.03, y0: 0.98, w: 0.036 }),                // 하네스 세로 끈
          box(0.2, 0.024, 0.012, 0, 1.33, -0.198, dark, 0), box(0.04, 0.035, 0.016, 0, 1.33, -0.206, STEEL, 0),   // 버클 단 가슴 끈
          ...[1, -1].map((s) => box(0.036, 0.026, 0.03, s * BODY.strapX, 1.43, -0.165, STEEL)),         // 어깨 고리
          slab(0.2, 0.22, 0.06, 0, 1.24, BODY.back + 0.04, cloth),                                      // 작은 등 팩
          box(0.03, 0.22, 0.01, 0, 1.24, BODY.back + 0.074, dark, 0),                                   // 팩 세로 끈
          box(0.206, 0.045, 0.064, 0, 1.15, BODY.back + 0.04, c.accent)                                 // 팩의 팀 색 띠(등 표식 대신)
        ])],
        ['UpperLegR', merge([
          box(0.09, 0.13, 0.012, 0.105, 0.86, -0.149, dark), box(0.074, 0.1, 0.004, 0.105, 0.865, -0.157, 0xe8e8e2, 0),   // 무릎판과 종이
          loop(1)
        ])],
        ['UpperLegL', merge([loop(-1)])],
        ...teamMarks(c, { back: false, chestY: 1.25 })
      ];
    },

    /* 스펙터: 깃을 세운 흑연색 매끈한 옷, 가슴 위쪽의 짧은 검은 판 조끼(겉 끈 줄)와 배 판, 왼 어깨에 걸쳐 등으로 늘어진 어두운 망토 */
    specter: (c, look, H) => {
      const suit = weave(c.gear), dark = weave(c.gearDark), CAPE = weave(0x383c3e);
      const pc = carrier({ hex: dark, dark, w: 0.25, h: 0.24, d: 0.034, y: 1.29, back: false });
      return [
        ['Chest', merge(collar(suit, 0x0c0e11, { r0: 0.118, r1: 0.098, y0: 1.44, y1: 1.505, open: 0.95 })), 'neck'],   // 세운 깃(얼굴은 드러난다)
        ['Chest', merge([
          ...pc.parts,
          ...[1.3, 1.33, 1.36].map((y) => box(0.23, 0.01, 0.006, 0, y, pc.frontZ - 0.003, 0x101215, 0)),   // 겉 끈 줄
          rbox(0.2, 0.1, 0.02, 0, 1.08, -0.184, 0.1, 0, 0, dark)                                        // 배 판
        ])],
        ['Chest', merge([specterCape(CAPE), capeMarks(c.accent)]), null],                               // 왼 어깨 망토와 그 위 팀 색(새 몸 좌표 그대로)
        ...teamMarks(c, { back: false, chestY: 1.21, chestZ: pc.frontZ - 0.004 })
      ];
    },

    /* 기계병: 몸에 두른 은색 외골격(등의 작은 동력 팩에서 어깨로 넘어가는 틀, 척추 틀, 엉덩이 구동기, 허벅지·정강이 지지대와 검은 다리 끈, 위팔·아래팔 지지대), 어두운 가슴·배 판, 세운 전투복 깃 */
    mech: (c, look, H) => {
      const ARM = metal(c.gearDark), DK = metal(mix(c.gear, '#000000', 0.55)), FRAME = metal(mix(c.gear, '#ffffff', 0.25)), LIGHT = glow(c.strobe), STRAP = weave(mix(c.gear, '#000000', 0.62));
      const bz = BODY.back + 0.04;
      return [
        ['Chest', merge(collar(c.uniform, 0x23272c, { r0: 0.112, r1: 0.096, y0: 1.445, y1: 1.505, open: 0.95 })), 'neck'],   // 세운 전투복 깃
        ['Chest', merge([
          box(0.29, 0.2, 0.06, 0, 1.28, BODY.front - 0.03, ARM, 0.02),                                  // 가슴 장갑판
          box(0.2, 0.09, 0.04, 0, 1.13, BODY.front - 0.02, ARM),                                        // 배 판
          box(0.22, 0.05, 0.012, 0, 1.33, BODY.front - 0.064, c.accent, 0),                              // 가슴 팀 색 띠
          ...straps(FRAME, { front: BODY.front - 0.03, back: bz, y0: 1.36, w: 0.036 }),
          slab(0.16, 0.24, 0.07, 0, 1.27, bz, 0x2b2f33),                                                 // 등의 작은 동력 팩(무광 검회색)
          box(0.03, 0.15, 0.008, 0, 1.27, bz + 0.039, c.accent, 0),                                      // 팩 겉의 I자 돋을새김(팀 색)
          box(0.09, 0.024, 0.008, 0, 1.333, bz + 0.039, c.accent, 0), box(0.09, 0.024, 0.008, 0, 1.207, bz + 0.039, c.accent, 0),
          box(0.016, 0.016, 0.008, 0.062, 1.37, bz + 0.038, LIGHT, 0),                                   // 상태등(작은 팀 색)
          box(0.166, 0.045, 0.076, 0, 1.1725, bz, c.accent),                                             // 팩 아래 팀 색 띠(등 표식 대신)
          box(0.166, 0.035, 0.076, 0, 1.3725, bz, c.accent),                                             // 팩 윗단 팀 색 띠
          ...[1, -1].map((s) => tube([[s * 0.06, 1.38, bz + 0.025], [s * 0.1, 1.44, bz + 0.002], [s * 0.135, 1.465, -0.01]], 0.009, 6, FRAME)),   // 팩에서 어깨로 넘어가는 틀
          box(0.04, 0.2, 0.03, 0, 1.03, BODY.back + 0.03, FRAME),                                        // 척추 틀(허리까지)
          ...[1, -1].map((s) => cylX(0.03, 0.03, 10, s * 0.14, 1.44, -0.05, FRAME))                      // 어깨 축
        ])],
        ['Hips', merge([
          box(0.3, 0.05, 0.05, 0, 0.98, BODY.back + 0.02, FRAME),                                        // 허리 틀
          ...[1, -1].flatMap((s) => [cylX(0.042, 0.05, 12, s * 0.175, 0.91, -0.05, DK), cylX(0.032, 0.006, 12, s * 0.203, 0.91, -0.05, c.accent)])   // 엉덩이 구동기와 바깥 팀 색 덮개
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperLegR' : 'UpperLegL', merge([
          box(0.026, 0.32, 0.04, s * 0.17, 0.7, -0.05, FRAME),                                           // 허벅지 지지대
          wrapY(s * 0.0917, 0.8, -0.0547, 0.092, 0.098, 0.03, STRAP)                                     // 허벅지 끈
        ])]),
        ...[1, -1].map((s) => [s > 0 ? 'LowerLegR' : 'LowerLegL', merge([
          cylX(0.034, 0.03, 12, s * 0.17, 0.51, -0.075, DK), cylX(0.025, 0.006, 10, s * 0.188, 0.51, -0.075, c.accent),   // 무릎 축과 바깥 팀 색 덮개
          box(0.024, 0.3, 0.034, s * 0.165, 0.3, -0.07, FRAME),                                          // 정강이 지지대
          wrapY(s * 0.1186, 0.33, -0.0503, 0.074, 0.081, 0.03, STRAP)                                    // 종아리 끈
        ])]),
        ...[1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([box(0.15, 0.024, 0.03, s * 0.245, 1.452, -0.05, FRAME), cylZ(0.028, 0.05, 10, s * 0.33, 1.44, -0.05, DK)])]),   // 위팔 지지대·팔꿈치 축
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([box(0.18, 0.022, 0.028, s * 0.43, 1.437, -0.069, FRAME)])]),   // 아래팔 지지대
        ...teamMarks(c, { chest: false, back: false })
      ];
    },

    /* 노바: 흰 매끈한 옷과 높은 깃, 왼 눈의 투명한 HUD 외알 안경, 몸에 맞는 흰 가슴판과 등판, 마디진 둥근 어깨 덮개, 팔·무릎 보호대, 비스듬한 흰 허리띠와 오른 허벅지 권총집 */
    nova: (c, look, H) => {
      const W = metal(c.gear), SOFT = weave(mix(c.gear, '#ffffff', 0.25));
      const pc = carrier({ hex: W, dark: SOFT, w: 0.24, h: 0.24, d: 0.03, y: 1.27, back: false });
      // 외알 안경(여성 맨머리 왼 눈 앞, 아바타 공간): 둥근 테, 테 위 HUD 조각, 관자놀이 쪽 본체로 가는 다리
      const rim = tube(Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * TAU; return [-0.031 + 0.018 * Math.cos(a), 1.642 + 0.016 * Math.sin(a), -0.19]; }), 0.0022, 4, W);
      return [
        ['Head', merge([
          rim, box(0.012, 0.007, 0.003, -0.043, 1.656, -0.191, gloss(0x6fb8d0), 0),                      // 테와 HUD 조각
          box(0.034, 0.005, 0.005, -0.065, 1.645, -0.186, W, 0), box(0.014, 0.03, 0.045, -0.082, 1.646, -0.16, W, 0.004)   // 다리와 본체
        ])],
        ['Chest', merge(collar(W, 0x9aa0a6, { r0: 0.112, r1: 0.094, y0: 1.445, y1: 1.505, open: 0.9 })), 'neck'],   // 높은 깃
        ['Chest', merge([
          ...pc.parts,
          slab(0.2, 0.2, 0.022, 0, 1.3, BODY.back + 0.014, W),                                           // 등판
          box(0.204, 0.05, 0.026, 0, 1.18, BODY.back + 0.014, c.accent)                                  // 등판 아래 팀 색 띠(등 표식 대신)
        ])],
        ['Hips', merge([place(wrapY(0, 0, 0, 0.158, 0.126, 0.035, W), 0, 0.915, -0.052, 0, 0, -0.12)])],   // 비스듬한 흰 허리띠
        ['UpperLegR', merge([
          box(0.05, 0.13, 0.085, 0.172, 0.775, -0.06, W, 0.006), box(0.054, 0.03, 0.06, 0.172, 0.83, -0.08, SOFT),   // 오른 허벅지 권총집
          wrapY(0.0917, 0.76, -0.0547, 0.092, 0.098, 0.02, SOFT)
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
          ball(0.07, 0.048, 0.07, s * 0.186, 1.436, -0.05, W, 10, 6),                                    // 둥근 어깨 덮개
          shell(1, 10, 2, 0, TAU, PI * 0.3, PI * 0.15, 0.0725, 0.0497, 0.0725, s * 0.186, 1.436, -0.05, c.accent)   // 덮개 허리의 팀 색 테
        ])]),
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([
          wrapX(s * 0.43, 1.374, -0.069, 0.064, 0.063, 0.11, W),                                         // 팔 보호대
          wrapX(s * 0.385, 1.374, -0.069, 0.0655, 0.0645, 0.022, c.accent)                               // 보호대 팔꿈치 쪽 팀 색 테
        ])]),
        ...shinGuards(W, c.accent),
        ...teamMarks(c, { chest: false, back: false })
      ];
    },

    /* 백호: 흰 판 갑옷에 그린 검은 호랑이 줄무늬와 청동 테, 줄무늬를 넣은 겹친 어깨 갑옷과 팔 보호대, 목에 두른 흰 줄무늬 스카프 */
    baekho: (c, look, H) => {
      const W = metal(c.gear), CLOTH = weave(mix(c.gear, '#ffffff', 0.3));
      const pc = carrier({ hex: W, dark: weave(c.gearDark), w: 0.3, h: 0.3, d: 0.05, lift: 0.002 });
      const stripes = (z, side) => [1.31, 1.255, 1.2].flatMap((y, i) => [1, -1].map((s) => rbox(0.075 - i * 0.01, 0.014, 0.006, s * (0.094 + i * 0.004), y, z, 0, 0, s * (side ? 0.5 : -0.5), INK, 0)));
      return [
        ['Neck', merge([
          neckWrap(CLOTH, { r: 0.076, lump: 0.008 }),                                                    // 목에 두른 흰 스카프
          wrapY(0, 1.485, BODY.neckZ - 0.006, 0.084, 0.083, 0.008, INK), wrapY(0, 1.502, BODY.neckZ - 0.006, 0.08, 0.079, 0.006, INK)   // 스카프 줄무늬
        ])],
        ['Chest', merge([
          ...pc.parts,
          box(0.306, 0.012, 0.054, 0, 1.385, pc.frontZ + 0.025, BRONZE, 0),                              // 판 윗단 청동 테
          ...stripes(pc.frontZ - 0.002, false),                                                          // 앞판 호랑이 줄무늬
          ...stripes(pc.backZ + 0.002, true),                                                            // 뒤판 호랑이 줄무늬
          box(0.27, 0.036, 0.008, 0, 1.112, pc.frontZ - 0.002, c.accent, 0),                             // 앞판 아래 팀 색 띠
          box(0.27, 0.036, 0.008, 0, 1.112, pc.backZ + 0.002, c.accent, 0)                               // 뒤판 아래 팀 색 띠(등 표식 대신)
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
          rbox(0.16, 0.055, 0.16, s * 0.205, 1.467, -0.05, 0, 0, -s * 0.14, W),                          // 어깨 갑옷 윗겹
          rbox(0.164, 0.01, 0.164, s * 0.205, 1.437, -0.05, 0, 0, -s * 0.14, BRONZE, 0),
          rbox(0.12, 0.042, 0.14, s * 0.29, 1.44, -0.05, 0, 0, -s * 0.32, c.accent),                     // 아랫겹은 팀 색(완장 대신: 어깨 갑옷이 위팔을 다 덮는다)
          rbox(0.014, 0.008, 0.15, s * 0.205, 1.497, -0.05, 0, 0, -s * 0.14, INK, 0), rbox(0.012, 0.008, 0.13, s * 0.29, 1.464, -0.05, 0, 0, -s * 0.32, INK, 0)   // 줄무늬
        ])]),
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([
          wrapX(s * 0.43, 1.374, -0.069, 0.066, 0.065, 0.13, W),                                         // 팔 보호대
          wrapX(s * 0.38, 1.374, -0.069, 0.0685, 0.0675, 0.026, c.accent),                               // 보호대 팔꿈치 쪽 팀 색 테
          rbox(0.012, 0.008, 0.07, s * 0.41, 1.442, -0.069, 0, 0.5, 0, INK, 0), rbox(0.012, 0.008, 0.07, s * 0.45, 1.442, -0.069, 0, 0.5, 0, INK, 0)
        ])]),
        ['Hips', merge([box(0.07, 0.045, 0.03, 0, 0.965, -0.172, BRONZE)])],                             // 허리띠 버클
        ...shinGuards(W, c.accent),
        ...teamMarks(c, { chest: false, back: false, arm: false })
      ];
    },

    /* 돌풍(작은 키): 팀 색 머리띠와 이마에 올린 고글, 목에 감아 왼쪽으로 날리는 연회색 긴 스카프, 가슴 장비(탄창 주머니 셋·양옆 주머니)와 H자 멜빵, 오른 허벅지 권총집 */
    gust: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), SCARF = weave(0xc9c6bf), rz = BODY.front - 0.016;
      // 머리띠: 머리카락 위로 이마(pitch 28)에서 뒤통수(pitch 12)로 기울어 한 바퀴 두른다. 폭은 위아래 2.4 cm
      const band = tube(Array.from({ length: 25 }, (_, i) => { const yaw = -180 + i * 15; return H.over(yaw, 28 - 16 * Math.abs(yaw) / 180, 0.004).p; }), 0.012, 6, c.accent, 0.25, [0, 1, 0]);
      // 고글 알 둘: 머리띠 위 이마(yaw ±20, pitch 30)에서 바깥을 본다(+Z를 안쪽 -n으로)
      const goggle = (s) => {
        const { p, n } = H.over(s * 20, 30, 0.014);
        return place(merge([cylZ(0.021, 0.016, 12, 0, 0, 0, 0x2a2d31), cylZ(0.017, 0.004, 12, 0, 0, -0.009, gloss(0x5d8fa8))]), p[0], p[1], p[2], Math.atan2(n[1], -n[2]), Math.asin(-n[0]), 0);
      };
      return [
        ['Head', merge([band, goggle(1), goggle(-1)])],
        ['Neck', merge([neckWrap(SCARF, { r: 0.073, lump: 0.01 })])],                                  // 목에 감은 스카프
        ['Chest', merge([scarfTail(0.42, 0, 0, 0.08, SCARF), scarfTail(0.34, -0.03, 0.025, 0.07, SCARF)]), null],   // 왼쪽으로 날리는 두 자락(새 몸 좌표 그대로)
        ['Chest', merge([
          box(0.22, 0.11, 0.026, 0, 1.17, rz, cloth),                                                   // 가슴 장비 판
          ...pouches([-0.065, 0, 0.065], 1.165, rz - 0.013, dark, cloth, { w: 0.05, h: 0.075, d: 0.028 }),
          ...pouches([-0.122, 0.122], 1.16, rz - 0.008, dark, cloth, { w: 0.036, h: 0.06, d: 0.026 }),  // 양옆 주머니
          ...straps(dark, { front: rz, back: BODY.back + 0.012, y0: 1.22, w: 0.032 }),
          box(0.15, 0.03, 0.01, 0, 1.2, BODY.back + 0.016, dark, 0)                                     // 등 H자 멜빵 가로 띠
        ])],
        ['UpperLegR', merge([
          box(0.05, 0.13, 0.085, 0.172, 0.775, -0.06, dark), box(0.054, 0.03, 0.06, 0.172, 0.83, -0.08, cloth),   // 허벅지 권총집
          wrapY(0.0917, 0.76, -0.0547, 0.092, 0.098, 0.02, dark)
        ])],
        ...teamMarks(c, { chestY: 1.29 })
      ];
    },

    /* 벡터(보통 키): 짧게 친 머리 위의 헤드셋(팀 색 원판)과 오른쪽 마이크, 얇은 판 조끼, 등을 가로질러 멘 허리 가방, 왼 손목 단말기 */
    vector: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), HS = 0x1b1e22, SCREEN = gloss(0x7f98a8);
      const pc = carrier({ hex: cloth, dark, w: 0.26, h: 0.26, d: 0.03 });
      return [
        ['Head', merge(headset(H, { cup: HS, band: HS, r: 0.036, d: 0.027, mic: 1, mark: c.accent }))],
        ['Chest', merge([
          ...pc.parts,
          ...pouches([-0.07, 0, 0.07], 1.14, pc.frontZ, dark, cloth, { w: 0.058, h: 0.07, d: 0.024 }),   // 납작한 탄창 주머니
          rbox(0.032, 0.56, 0.008, -0.01, 1.17, pc.backZ + 0.006, 0, 0, 0.6, dark, 0)                     // 등을 가로지르는 가방 끈(오른 어깨에서 왼 허리로)
        ])],
        ['Hips', merge([
          rbox(0.15, 0.1, 0.07, -0.17, 0.955, -0.08, 0, 0.5, 0, cloth),                                  // 왼 허리에 멘 가방
          rbox(0.154, 0.03, 0.074, -0.17, 0.995, -0.08, 0, 0.5, 0, dark),                                // 가방 덮개
          rbox(0.04, 0.012, 0.01, -0.21, 0.96, -0.115, 0, 0.5, 0, c.accent, 0)                           // 지퍼 손잡이(팀 색)
        ])],
        ['LowerArmL', merge([box(0.05, 0.018, 0.046, -0.47, 1.437, -0.069, HS), box(0.036, 0.006, 0.03, -0.47, 1.447, -0.069, SCREEN, 0)])],   // 손목 단말기
        ...teamMarks(c, { chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.012 })
      ];
    },

    /* 에이스·아리아(무대 차림): 몸에 붙는 전투복 위 얇은 판 조끼(가슴 가운데 팀 색 줄), 왼쪽 귀의 작은 이어피스, 오른 허벅지 납작한 권총집 */
    idol: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), EAR = gloss(0x1b1e22);
      const pc = carrier({ hex: cloth, dark, w: 0.24, h: 0.22, d: 0.022 });
      const e = H.ear(-1);
      return [
        ['Head', merge([
          ball(0.011, 0.013, 0.011, e.p[0] + 0.004, e.p[1] - 0.002, e.p[2] - 0.004, EAR, 8, 6),            // 이어피스(귓바퀴 바깥)
          tube([[e.p[0] + 0.004, e.p[1] - 0.012, e.p[2] - 0.004], [e.p[0] + 0.006, e.p[1] - 0.05, e.p[2] + 0.006]], 0.0018, 4, EAR)   // 목으로 내려가는 선
        ])],
        ['Chest', merge([
          ...pc.parts,
          box(0.03, 0.16, 0.006, 0, 1.28, pc.frontZ - 0.002, c.accent, 0),                               // 가슴 가운데 팀 색 줄
          ...pouches([-0.075, 0.075], 1.17, pc.frontZ, dark, cloth, { w: 0.05, h: 0.06, d: 0.018 })
        ])],
        ['UpperLegR', merge([box(0.045, 0.12, 0.075, 0.17, 0.78, -0.06, dark, 0.006)])],                   // 납작한 권총집
        ...teamMarks(c, { chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.012 })
      ];
    },

    /* 타이탄(큰 키):두꺼운 판 조끼와 세운 방탄 깃(얼굴은 드러난다), 둥글게 겹친 어깨 갑옷, 팔 보호대, 배 겹판과 허벅지 판, 등의 탄약 상자 */
    titan: (c, look, H) => {
      const plate = metal(c.gear), dark = metal(c.gearDark), light = metal(mix(c.gear, '#ffffff', 0.14)), pad = weave(c.gearDark);
      const pc = carrier({ hex: plate, dark: pad, w: 0.34, h: 0.32, d: 0.06, lift: 0.006 });
      return [
        ['Chest', merge([
          ...collar(dark, 0x1c1e21, { r0: 0.15, r1: 0.122, y0: 1.405, y1: 1.495, open: 0.8, sz: 0.95 }), // 세운 방탄 깃(목을 따라 옮긴다)
          lathe([[0.153, 1.4], [0.153, 1.412]], 16, 0, 0, -0.035, light, 1, 0.95, PI + 0.8, TAU - 1.6)
        ]), 'neck'],
        ['Chest', merge([
          ...pc.parts,
          box(0.28, 0.05, 0.012, 0, 1.33, pc.frontZ - 0.006, c.accent, 0),                               // 가슴판 팀 색 띠
          box(0.12, 0.08, 0.02, 0, 1.15, pc.frontZ - 0.01, dark),                                       // 가슴판 아래 덧판
          box(0.22, 0.15, 0.08, 0, 1.13, pc.backZ + 0.04, dark, 0.016),                                  // 등의 탄약 상자(등 표식 아래)
          box(0.226, 0.014, 0.084, 0, 1.17, pc.backZ + 0.04, c.accent, 0)                                // 상자 팀 색 띠
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
          place(shell(1, 10, 4, 0, TAU, 0, PI * 0.5, 0.12, 0.085, 0.118, 0, 0, 0, plate), s * 0.2, 1.43, -0.05, 0, 0, -s * 0.14),               // 어깨 갑옷 윗겹(둥근 판)
          place(lathe([[0, 0], [1, 0]], 10, 0, 0, 0, 0x1c1e21, 0.118, 0.116), s * 0.2, 1.43, -0.05, 0, 0, -s * 0.14),                          // 윗겹 밑을 막는 안판(팔을 내려도 속이 비어 보이지 않게)
          place(shell(1, 10, 2, 0, TAU, PI * 0.3, PI * 0.2, 0.123, 0.087, 0.121, 0, 0, 0, c.accent), s * 0.2, 1.43, -0.05, 0, 0, -s * 0.14),   // 윗겹 가장자리 팀 색 테(두 줄: 한 줄이면 가운데가 갑옷 속으로 들어간다)
          place(shell(1, 10, 3, 0, TAU, 0, PI * 0.5, 0.085, 0.06, 0.1, 0, 0, 0, c.accent), s * 0.3, 1.41, -0.05, 0, 0, -s * 0.32),              // 아랫겹은 팀 색(완장 대신: 어깨 갑옷이 위팔을 다 덮는다)
          place(lathe([[0, 0], [1, 0]], 10, 0, 0, 0, 0x1c1e21, 0.083, 0.098), s * 0.3, 1.41, -0.05, 0, 0, -s * 0.32)                            // 아랫겹 안판
        ])]),
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([wrapX(s * 0.43, 1.374, -0.069, 0.071, 0.07, 0.12, plate)])]),   // 팔 보호대
        ['Hips', merge([
          box(0.26, 0.05, 0.035, 0, 1.03, -0.19, plate), box(0.24, 0.045, 0.035, 0, 0.995, -0.2, dark),   // 배를 덮는 겹판
          box(0.06, 0.1, 0.09, 0.178, 0.93, -0.06, pad), box(0.06, 0.1, 0.09, -0.178, 0.93, -0.06, pad)    // 허리 옆 주머니
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperLegR' : 'UpperLegL', merge([
          rbox(0.035, 0.18, 0.13, s * 0.178, 0.78, -0.05, 0, 0, s * 0.06, plate),                         // 허벅지 바깥 판
          rbox(0.006, 0.032, 0.116, s * 0.1949, 0.8411, -0.05, 0, 0, s * 0.06, c.accent, 0)               // 판 윗단 팀 색 줄(가려진 허벅지 띠 대신)
        ])]),
        ...shinGuards(plate, c.accent),
        ...teamMarks(c, { chest: false, arm: false, backZ: pc.backZ + 0.004 })
      ];
    }
  };
}
