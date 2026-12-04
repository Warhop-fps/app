/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 정예·특수·코인 전용 대원 10명의 직접 만든 장비 묶음(의무병·저격수·파일럿·스펙터·기계병·노바·백호, 키가 다른 돌풍, 벡터, 타이탄).
 *          기본 대원 7명의 묶음은 engine/operator-gear.js에 있고, 이 파일은 그 묶음 표에 합쳐진다.
 */
/*
 *   makeEliteKits(도우미) → { 묶음 이름: (c, look, H) => [[뼈 이름, 지오메트리], …] }
 *   c = { accent, uniform, strobe, gear, gearDark } (accent·uniform·strobe는 팀 색 자리표시. 대원 모델이 팀마다 바꿔 칠한다)
 *   H = 머리 도우미(engine/operator-hair.js headOf): 헤드셋 띠·귀덮개·귓속 무전기를 맨머리 겉면과 머리카락 위에 앉힌다.
 *
 * 좌표는 원본 체형의 바인드 자세(T자)다. 여성 체형 대원의 장비도 여기서는 원본 몸에 맞춰 만들고, 붙일 때 몸과 같은 체형 보정을 거친다.
 * 몸 자리는 engine/operator-gear.js BODY 표(가슴 앞면·등 뒷면·어깨 위·목 단면)에서 잡는다.
 * 설계 원칙(docs/art/CHARACTER_ART.md): 얼굴은 모두 드러낸다(헬멧·후드·복면·모자·가리개 없음) / 머리 실루엣은 머리 모양으로 구별한다 /
 *   팀 색(전투복 + 밝은 표식)은 어느 대원이든 남긴다 / 실존 부대·상표·남의 캐릭터를 닮게 만들지 않는다 /
 *   빛나는 부분은 팀 강조색(strobe)의 작은 표시등 정도로 줄인다(적·아군이 색으로 갈린다) / 비싼 대원일수록 장비가 촘촘하다.
 */
import { TAU, FX, paint, glow, gloss, metal, weave, box, merge, place, rbox, cyl, cylX, cylZ, shell, ball, flipped, rod, mix, tube, lathe, sheet, wrapX, wrapY } from './operator-prims.js';

const PI = Math.PI;
const WHITE = 0xe6e9eb, LENS = gloss(0x1c2933), STEEL = metal(0x9aa3ad), BRASS = metal(0xb08a3c), BRONZE = metal(0x8c6a3f);
const INK = 0x17181b, RED = 0xa8382f, SHEAR = 0x2a2d31;

export function makeEliteKits({ BODY, teamMarks, shinGuards, straps, carrier, pouches, headset, earpiece, neckWrap }) {
  /** 앞이 트인 세운 깃(높은 깃 재킷·방탄 깃). 안감을 함께 만든다 */
  const collar = (hex, inner, { r0 = 0.125, r1 = 0.102, y0 = 1.43, y1 = 1.5, open = 0.85, sz = 0.92 } = {}) => [
    lathe([[r0, y0], [(r0 + r1) / 2 + 0.003, (y0 + y1) / 2], [r1, y1]], 16, 0, 0, -0.035, hex, 1, sz, PI + open, TAU - 2 * open),
    flipped(lathe([[r0 - 0.006, y0], [(r0 + r1) / 2 - 0.003, (y0 + y1) / 2], [r1 - 0.006, y1]], 16, 0, 0, -0.035, inner, 1, sz, PI + open, TAU - 2 * open))
  ];

  return {
    /* 의무병: 세이지 판 조끼(흰 띠 구급 주머니 둘·어깨끈 지혈대·가위), 등 구급 배낭(흰 띠와 맥박선 표식), 허벅지 구급 주머니, 왼쪽 귓속 무전기 */
    medic: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark);
      const pc = carrier({ hex: cloth, dark, w: 0.25, h: 0.28, d: 0.04, back: false });
      const pulse = (x, y, z) => [
        box(0.04, 0.01, 0.006, x - 0.068, y, z, WHITE, 0), rbox(0.046, 0.01, 0.006, x - 0.034, y + 0.016, z, 0, 0, 1.0, WHITE, 0),
        rbox(0.074, 0.01, 0.006, x - 0.002, y, z, 0, 0, -1.12, WHITE, 0), rbox(0.046, 0.01, 0.006, x + 0.032, y - 0.016, z, 0, 0, 1.0, WHITE, 0),
        box(0.04, 0.01, 0.006, x + 0.066, y, z, WHITE, 0)
      ];
      const bz = BODY.back + 0.055;
      return [
        ['Head', merge(earpiece(H, -1))],
        ['Chest', merge([
          ...pc.parts,
          ...pouches([-0.062, 0.062], 1.135, pc.frontZ, cloth, dark, { w: 0.09, h: 0.1, d: 0.036 }),      // 구급 주머니
          box(0.094, 0.018, 0.04, -0.062, 1.12, pc.frontZ - 0.018, WHITE, 0), box(0.094, 0.018, 0.04, 0.062, 1.12, pc.frontZ - 0.018, WHITE, 0),
          ...[1, -1].map((s) => cyl(0.014, 0.014, 0.075, 8, s * BODY.strapX, 1.395, pc.frontZ + 0.03, s > 0 ? RED : INK)),   // 어깨끈 지혈대
          box(0.012, 0.075, 0.012, 0.118, 1.27, pc.frontZ - 0.006, STEEL, 0), box(0.014, 0.03, 0.014, 0.118, 1.315, pc.frontZ - 0.006, SHEAR, 0),   // 가위
          box(0.25, 0.3, 0.1, 0, 1.225, bz, cloth),                                                     // 구급 배낭
          box(0.19, 0.13, 0.03, 0, 1.165, bz + 0.062, dark),                                            // 앞주머니
          box(0.256, 0.05, 0.104, 0, 1.325, bz, WHITE),                                                 // 흰 띠
          box(0.256, 0.045, 0.104, 0, 1.095, bz, c.accent),                                             // 배낭 아래 팀 색 띠(등 표식 대신)
          ...pulse(0, 1.165, bz + 0.079)                                                                // 맥박선(직접 만든 표식)
        ])],
        ['UpperLegR', merge([
          box(0.05, 0.13, 0.1, 0.181, 0.835, -0.05, cloth), box(0.054, 0.03, 0.104, 0.181, 0.872, -0.05, WHITE, 0),   // 허벅지 구급 주머니
          wrapY(0.105, 0.79, -0.048, 0.067, 0.106, 0.022, dark)
        ])],
        ...teamMarks(c, { back: false, chestY: 1.29, chestZ: pc.frontZ - 0.004 })
      ];
    },

    /* 저격수: 어깨를 덮는 짧은 위장 망토(머리는 덮지 않는다), 오른쪽 귓속 무전기, 가슴의 거리 측정기와 탄 꽂이, 받치는 팔 소매 덧감, 허리 가방 */
    marksman: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), net = weave(mix(c.gear, '#8a8f6a', 0.35));
      return [
        ['Head', merge(earpiece(H, 1))],
        ['Chest', merge([
          lathe([[0.215, 1.3], [0.2, 1.37], [0.16, 1.43], [0.13, 1.458]], 14, 0, 0, -0.06, net, 1, 0.82),          // 어깨 망토
          flipped(lathe([[0.21, 1.302], [0.195, 1.37], [0.155, 1.428]], 14, 0, 0, -0.06, dark, 1, 0.82)),          // 망토 안감
          place(sheet(0.36, 0.24, 5, 4, (u, v) => [0, (Math.abs(u) > 0.3 ? 0.025 : 0) + 0.018 * Math.sin(u * 19), -0.14 * u * u * 2 + 0.04 * (0.5 - v)], net), 0, 1.2, 0.12, 0.1, 0, 0),   // 등으로 내려온 자락
          place(sheet(0.34, 0.03, 4, 1, (u) => [0, 0, -0.14 * u * u * 2], c.accent), 0, 1.28, 0.132, 0.1, 0, 0),  // 자락의 팀 색 띠(등 표식 대신)
          box(0.095, 0.055, 0.07, -0.055, 1.185, -0.212, dark),                                         // 거리 측정기
          cylZ(0.017, 0.012, 8, -0.078, 1.188, -0.252, LENS), cylZ(0.017, 0.012, 8, -0.034, 1.188, -0.252, LENS),
          ...[0, 1, 2, 3].map((i) => cyl(0.009, 0.009, 0.05, 6, 0.045 + i * 0.024, 1.18, -0.196, BRASS)),   // 탄 꽂이
          box(0.11, 0.022, 0.014, 0.08, 1.165, -0.195, dark, 0)
        ])],
        ['LowerArmL', merge([wrapX(-0.42, 1.374, -0.069, 0.064, 0.063, 0.13, net)])],                   // 받치는 팔 소매 덧감
        ['Hips', merge([box(0.1, 0.12, 0.07, -0.165, 0.93, -0.01, dark), box(0.104, 0.014, 0.074, -0.165, 0.985, -0.01, cloth, 0)])],
        ...teamMarks(c, { back: false, chestY: 1.29 })
      ];
    },

    /* 파일럿: 목에 건 비행 헤드셋, X자 하네스와 구명 조끼 주머니, 등 낙하산 팩, 허벅지 무릎판 */
    pilot: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), CUP = 0x2a2d31, PAD = 0x17191c;
      const cups = [1, -1].flatMap((s) => [
        place(cylX(0.038, 0.03, 14, 0, 0, 0, CUP), s * 0.078, 1.425, -0.14, 0, s * 0.85, 0),          // 목에 건 귀덮개(쇄골 위, 앞을 본다)
        place(cylX(0.026, 0.006, 12, 0, 0, 0, c.accent), s * 0.09, 1.425, -0.153, 0, s * 0.85, 0)     // 귀덮개 팀 색 원판
      ]);
      const band = tube([[0.072, 1.45, -0.125], [0.085, 1.49, -0.07], [0.07, 1.505, 0.0], [0, 1.51, 0.048], [-0.07, 1.505, 0.0], [-0.085, 1.49, -0.07], [-0.072, 1.45, -0.125]], 0.011, 6, PAD, 0.3, [0, 1, 0]);
      return [
        ['Chest', merge([
          ...cups, band,
          rbox(0.036, 0.36, 0.012, 0.062, 1.25, -0.192, 0, 0, 0.36, dark, 0), rbox(0.036, 0.36, 0.012, -0.062, 1.25, -0.192, 0, 0, -0.36, dark, 0),   // X자 하네스
          cylZ(0.03, 0.02, 10, 0, 1.25, -0.2, STEEL),                                                   // 버클
          ...pouches([-0.088, 0.088], 1.115, -0.18, cloth, dark, { w: 0.085, h: 0.075, d: 0.036 }),   // 구명 조끼 주머니
          box(0.24, 0.26, 0.065, 0, 1.24, BODY.back + 0.04, cloth),                                      // 낙하산 팩
          box(0.246, 0.045, 0.069, 0, 1.3, BODY.back + 0.04, c.accent),                                  // 팩의 팀 색 띠(등 표식 대신)
          box(0.05, 0.03, 0.02, 0.07, 1.16, BODY.back + 0.076, RED, 0),                                  // 당김 손잡이
          ...straps(dark, { front: -0.19, back: BODY.back + 0.03, y0: 1.32, w: 0.034 })
        ])],
        ['UpperLegR', merge([
          box(0.09, 0.13, 0.012, 0.105, 0.8, -0.149, dark), box(0.074, 0.1, 0.004, 0.105, 0.805, -0.157, 0xe8e8e2, 0),   // 무릎판과 종이
          wrapY(0.105, 0.845, -0.048, 0.066, 0.105, 0.018, dark), wrapY(0.105, 0.755, -0.048, 0.066, 0.105, 0.018, dark)
        ])],
        ...teamMarks(c, { back: false, chestY: 1.33 })
      ];
    },

    /* 스펙터: 깃을 세운 몸에 붙는 전술 재킷과 등 뒤로 갈라진 긴 자락, 얇은 판 조끼와 가슴 칼, 왼쪽 귓속 무전기, 팔·정강이 보호대 */
    specter: (c, look, H) => {
      const suit = weave(c.gear), dark = weave(c.gearDark);
      const pc = carrier({ hex: dark, dark, w: 0.25, h: 0.27, d: 0.034 });
      const tail = (x, len, lean) => place(sheet(0.16, len, 2, 4, (u, v) => [0, 0, 0.026 * Math.cos(u * PI) + 0.05 * (0.5 - v) * (0.5 - v)], suit), x, 0.985 - len / 2, 0.075, 0.06, 0, lean);
      return [
        ['Head', merge(earpiece(H, -1))],
        ['Chest', merge([
          ...pc.parts,
          ...collar(suit, 0x0c0e11, { r0: 0.118, r1: 0.098, y0: 1.44, y1: 1.505, open: 0.95 }),         // 세운 재킷 깃(얼굴은 드러난다)
          ...pouches([-0.06, 0.06], 1.13, pc.frontZ, suit, dark, { w: 0.07, h: 0.075, d: 0.022 }),       // 납작한 탄창 주머니
          rbox(0.024, 0.15, 0.016, -0.085, 1.27, pc.frontZ - 0.01, 0, 0, 0.22, 0x101215, 0), rbox(0.02, 0.05, 0.02, -0.096, 1.37, pc.frontZ - 0.01, 0, 0, 0.22, STEEL, 0)   // 가슴 칼
        ])],
        ['Hips', merge([
          tail(-0.075, 0.44, 0.04), tail(0.075, 0.4, -0.04),                                            // 등 뒤로 갈라진 재킷 자락
          box(0.3, 0.014, 0.02, 0, 0.98, 0.07, c.accent, 0)                                             // 자락 위 팀 색 단
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([wrapX(s * 0.43, 1.374, -0.069, 0.064, 0.063, 0.13, dark)])]),   // 팔 보호대
        ...shinGuards(c.gearDark),
        ...teamMarks(c, { chestZ: pc.frontZ - 0.004, backZ: pc.backZ + 0.004 })
      ];
    },

    /* 기계병: 몸에 두른 외골격(등 동력 팩과 척추 틀, 엉덩이 구동기, 허벅지·정강이 지지대와 무릎 축, 위팔·아래팔 지지대), 가슴 장갑판, 목 아래 고리 */
    mech: (c, look, H) => {
      const ARM = metal(c.gear), DK = metal(c.gearDark), FRAME = metal(mix(c.gear, '#000000', 0.55)), LIGHT = glow(c.strobe);
      const bz = BODY.back + 0.045;
      return [
        ['Chest', merge([
          box(0.29, 0.2, 0.06, 0, 1.28, BODY.front - 0.03, ARM, 0.02),                                  // 가슴 장갑판
          box(0.2, 0.09, 0.04, 0, 1.13, BODY.front - 0.02, DK),                                         // 배 판
          box(0.13, 0.03, 0.012, 0, 1.33, BODY.front - 0.064, c.accent, 0),                              // 가슴 팀 색 띠
          ...straps(FRAME, { front: BODY.front - 0.03, back: bz, y0: 1.36, w: 0.036 }),
          box(0.24, 0.28, 0.085, 0, 1.25, bz, DK, 0.02),                                                 // 등 동력 팩
          ...[1.3, 1.27, 1.24].map((y) => box(0.15, 0.012, 0.012, 0, y, bz + 0.048, FRAME, 0)),          // 방열 홈
          box(0.016, 0.016, 0.008, 0.09, 1.35, bz + 0.046, LIGHT, 0),                                    // 상태등(작은 팀 색)
          box(0.246, 0.04, 0.09, 0, 1.13, bz, c.accent),                                                 // 팩 아래 팀 색 띠(등 표식 대신)
          box(0.04, 0.2, 0.03, 0, 1.03, BODY.back + 0.03, FRAME),                                        // 척추 틀(허리까지)
          cyl(0.112, 0.122, 0.03, 14, 0, 1.445, -0.04, ARM, true),                                       // 목 아래 고리(어깨 위)
          ...[1, -1].map((s) => cylX(0.03, 0.03, 10, s * 0.14, 1.44, -0.05, FRAME))                      // 어깨 축
        ])],
        ['Hips', merge([
          box(0.3, 0.05, 0.05, 0, 0.98, BODY.back + 0.02, FRAME),                                        // 허리 틀
          ...[1, -1].map((s) => cylX(0.042, 0.05, 12, s * 0.175, 0.91, -0.05, DK))                       // 엉덩이 구동기
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperLegR' : 'UpperLegL', merge([box(0.026, 0.32, 0.04, s * 0.17, 0.7, -0.05, FRAME)])]),   // 허벅지 지지대
        ...[1, -1].map((s) => [s > 0 ? 'LowerLegR' : 'LowerLegL', merge([
          cylX(0.034, 0.03, 12, s * 0.17, 0.51, -0.075, DK),                                             // 무릎 축
          box(0.024, 0.3, 0.034, s * 0.165, 0.3, -0.07, FRAME), box(0.1, 0.15, 0.03, s * 0.112, 0.33, -0.148, ARM)   // 정강이 지지대와 판
        ])]),
        ...[1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([box(0.15, 0.024, 0.03, s * 0.245, 1.452, -0.05, FRAME), cylZ(0.028, 0.05, 10, s * 0.33, 1.44, -0.05, DK)])]),   // 위팔 지지대·팔꿈치 축
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([box(0.18, 0.022, 0.028, s * 0.43, 1.437, -0.069, FRAME)])]),   // 아래팔 지지대
        ...teamMarks(c, { chest: false, back: false })
      ];
    },

    /* 노바: 흰 매끈한 전투복과 높은 깃, 오른쪽 귀의 통신 모듈, 팀 색 V자를 넣은 얇은 판 조끼, 둥근 어깨 덮개, 얇은 등 팩(작은 표시등), 왼쪽 허리 자락 */
    nova: (c, look, H) => {
      const W = metal(c.gear), SOFT = weave(mix(c.gear, '#ffffff', 0.25)), DK = c.gearDark, LIGHT = glow(c.strobe);
      const pc = carrier({ hex: W, dark: SOFT, w: 0.24, h: 0.26, d: 0.034, back: false });
      const e = H.ear(1);
      return [
        ['Head', merge([
          rbox(0.016, 0.05, 0.034, e.p[0] + 0.008, e.p[1] + 0.004, e.p[2] + 0.004, 0, 0, 0, W), box(0.006, 0.03, 0.006, e.p[0] + 0.017, e.p[1] + 0.004, e.p[2] - 0.006, c.accent, 0),   // 통신 모듈
          ball(0.008, 0.008, 0.008, e.p[0] - 0.004, e.p[1] + 0.004, e.p[2] - 0.004, DK, 6, 5)
        ])],
        ['Chest', merge([
          ...pc.parts,
          ...collar(W, 0x9aa0a6, { r0: 0.112, r1: 0.094, y0: 1.445, y1: 1.505, open: 0.9 }),            // 높은 깃
          rbox(0.014, 0.15, 0.006, 0.046, 1.27, pc.frontZ - 0.003, 0, 0, 0.42, c.accent, 0), rbox(0.014, 0.15, 0.006, -0.046, 1.27, pc.frontZ - 0.003, 0, 0, -0.42, c.accent, 0),   // 팀 색 V자
          box(0.17, 0.22, 0.04, 0, 1.25, BODY.back + 0.024, W, 0.012),                                   // 얇은 등 팩
          box(0.176, 0.04, 0.044, 0, 1.16, BODY.back + 0.024, c.accent),                                 // 팩 아래 팀 색 띠(등 표식 대신)
          box(0.014, 0.014, 0.006, 0.06, 1.33, BODY.back + 0.046, LIGHT, 0)                              // 작은 표시등
        ])],
        ['Hips', merge([
          place(sheet(0.2, 0.34, 3, 4, (u, v) => [0, 0, 0.04 * Math.cos(u * PI) + 0.05 * (0.5 - v) * (0.5 - v)], SOFT), -0.105, 0.8, 0.07, 0.1, -0.5, 0.06),   // 왼쪽 허리 자락
          place(box(0.2, 0.014, 0.012, 0, 0, 0, c.accent, 0), -0.1, 0.645, 0.09, 0.1, -0.5, 0.06)         // 자락 끝 팀 색 단
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([ball(0.07, 0.048, 0.07, s * 0.186, 1.436, -0.05, W, 10, 6)])]),   // 둥근 어깨 덮개
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([wrapX(s * 0.43, 1.374, -0.069, 0.064, 0.063, 0.11, W)])]),     // 팔 보호대
        ...shinGuards(W),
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
          box(0.2, 0.024, 0.008, 0, 1.115, pc.frontZ - 0.002, c.accent, 0)                               // 판 아래 팀 색 띠
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
          rbox(0.16, 0.055, 0.16, s * 0.205, 1.467, -0.05, 0, 0, -s * 0.14, W),                          // 어깨 갑옷 윗겹
          rbox(0.164, 0.01, 0.164, s * 0.205, 1.437, -0.05, 0, 0, -s * 0.14, BRONZE, 0),
          rbox(0.12, 0.042, 0.14, s * 0.29, 1.44, -0.05, 0, 0, -s * 0.32, W),                            // 아랫겹
          rbox(0.014, 0.008, 0.15, s * 0.205, 1.497, -0.05, 0, 0, -s * 0.14, INK, 0), rbox(0.012, 0.008, 0.13, s * 0.29, 1.464, -0.05, 0, 0, -s * 0.32, INK, 0)   // 줄무늬
        ])]),
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([
          wrapX(s * 0.43, 1.374, -0.069, 0.066, 0.065, 0.13, W),                                         // 팔 보호대
          rbox(0.012, 0.008, 0.07, s * 0.41, 1.442, -0.069, 0, 0.5, 0, INK, 0), rbox(0.012, 0.008, 0.07, s * 0.45, 1.442, -0.069, 0, 0.5, 0, INK, 0)
        ])]),
        ['Hips', merge([box(0.07, 0.045, 0.03, 0, 0.965, -0.172, BRONZE)])],                             // 허리띠 버클
        ...shinGuards(W),
        ...teamMarks(c, { chest: false, back: false })
      ];
    },

    /* 돌풍(작은 키): 뒤로 날린 두 자락 목 스카프(팀 색 줄), 낮게 맨 가벼운 가슴 조끼, 왼쪽 귓속 무전기, 허벅지 권총집 */
    gust: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), SCARF = weave(0x474c52);
      const tail = (x, len, lean) => place(sheet(0.05, len, 1, 5, (u, v) => [0.012 * Math.sin(v * 9), 0, 0.03 * Math.sin((0.5 - v) * 5)], SCARF), x, 1.4 - len * 0.32, 0.12, -0.95, 0, lean);
      const rz = BODY.front - 0.016;
      return [
        ['Head', merge(earpiece(H, -1))],
        ['Neck', merge([neckWrap(SCARF, { r: 0.072, lump: 0.007 }), wrapY(0, 1.49, BODY.neckZ - 0.006, 0.08, 0.079, 0.01, c.accent)])],   // 목 스카프와 팀 색 줄
        ['Chest', merge([
          tail(0.08, 0.26, 0.12), tail(-0.08, 0.2, -0.18),                                              // 뒤로 날린 스카프 두 자락
          box(0.22, 0.11, 0.026, 0, 1.17, rz, cloth),                                                   // 가벼운 가슴 조끼(낮게)
          ...pouches([-0.065, 0, 0.065], 1.165, rz - 0.013, dark, cloth, { w: 0.05, h: 0.075, d: 0.028 }),
          ...straps(dark, { front: rz, back: BODY.back + 0.012, y0: 1.22, w: 0.032 })
        ])],
        ['UpperLegR', merge([
          box(0.05, 0.13, 0.085, 0.172, 0.775, -0.06, dark), box(0.054, 0.03, 0.06, 0.172, 0.83, -0.08, cloth),   // 허벅지 권총집
          wrapY(0.105, 0.745, -0.048, 0.066, 0.104, 0.02, dark)
        ])],
        ...teamMarks(c, { chestY: 1.29 })
      ];
    },

    /* 벡터(보통 키): 짧게 친 머리 위의 헤드셋(팀 색 원판)과 오른쪽 마이크, 얇은 판 조끼, 등을 가로질러 멘 허리 가방, 왼 손목 단말기 */
    vector: (c, look, H) => {
      const cloth = weave(c.gear), dark = weave(c.gearDark), HS = 0x1b1e22, SCREEN = gloss(0x7f98a8);
      const pc = carrier({ hex: cloth, dark, w: 0.26, h: 0.26, d: 0.03 });
      return [
        ['Head', merge(headset(H, { cup: HS, band: HS, r: 0.042, d: 0.03, mic: 1, mark: c.accent }))],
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

    /* 타이탄(큰 키): 두꺼운 판 조끼와 세운 방탄 깃(얼굴은 드러난다), 둥글게 겹친 어깨 갑옷, 팔 보호대, 배 겹판과 허벅지 판, 등의 탄약 상자 */
    titan: (c, look, H) => {
      const plate = metal(c.gear), dark = metal(c.gearDark), light = metal(mix(c.gear, '#ffffff', 0.14)), pad = weave(c.gearDark);
      const pc = carrier({ hex: plate, dark: pad, w: 0.34, h: 0.32, d: 0.06, lift: 0.006 });
      return [
        ['Chest', merge([
          ...pc.parts,
          box(0.26, 0.035, 0.012, 0, 1.33, pc.frontZ - 0.006, c.accent, 0),                              // 가슴판 팀 색 띠
          box(0.12, 0.08, 0.02, 0, 1.15, pc.frontZ - 0.01, dark),                                       // 가슴판 아래 덧판
          ...collar(dark, 0x1c1e21, { r0: 0.15, r1: 0.122, y0: 1.405, y1: 1.495, open: 0.8, sz: 0.95 }), // 세운 방탄 깃
          lathe([[0.153, 1.4], [0.153, 1.412]], 16, 0, 0, -0.035, light, 1, 0.95, PI + 0.8, TAU - 1.6),
          box(0.22, 0.15, 0.08, 0, 1.13, pc.backZ + 0.04, dark, 0.016),                                  // 등의 탄약 상자(등 표식 아래)
          box(0.226, 0.014, 0.084, 0, 1.17, pc.backZ + 0.04, c.accent, 0)                                // 상자 팀 색 띠
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperArmR' : 'UpperArmL', merge([
          place(shell(1, 12, 4, 0, TAU, 0, PI * 0.5, 0.12, 0.085, 0.118, 0, 0, 0, plate), s * 0.2, 1.43, -0.05, 0, 0, -s * 0.14),               // 어깨 갑옷 윗겹(둥근 판)
          place(flipped(shell(1, 12, 2, 0, TAU, PI * 0.36, PI * 0.14, 0.116, 0.081, 0.114, 0, 0, 0, 0x1c1e21)), s * 0.2, 1.43, -0.05, 0, 0, -s * 0.14),
          place(shell(1, 12, 1, 0, TAU, PI * 0.4, PI * 0.1, 0.123, 0.087, 0.121, 0, 0, 0, c.accent), s * 0.2, 1.43, -0.05, 0, 0, -s * 0.14),   // 윗겹 가장자리 팀 색 테
          place(shell(1, 10, 3, 0, TAU, 0, PI * 0.5, 0.085, 0.06, 0.1, 0, 0, 0, dark), s * 0.3, 1.41, -0.05, 0, 0, -s * 0.32)                   // 아랫겹
        ])]),
        ...[1, -1].map((s) => [s > 0 ? 'LowerArmR' : 'LowerArmL', merge([wrapX(s * 0.43, 1.374, -0.069, 0.071, 0.07, 0.12, plate)])]),   // 팔 보호대
        ['Hips', merge([
          box(0.26, 0.05, 0.035, 0, 1.03, -0.19, plate), box(0.24, 0.045, 0.035, 0, 0.995, -0.2, dark),   // 배를 덮는 겹판
          box(0.06, 0.1, 0.09, 0.178, 0.93, -0.06, pad), box(0.06, 0.1, 0.09, -0.178, 0.93, -0.06, pad)    // 허리 옆 주머니
        ])],
        ...[1, -1].map((s) => [s > 0 ? 'UpperLegR' : 'UpperLegL', merge([rbox(0.035, 0.18, 0.13, s * 0.178, 0.78, -0.05, 0, 0, s * 0.06, plate)])]),   // 허벅지 바깥 판
        ...shinGuards(plate),
        ...teamMarks(c, { chest: false, backZ: pc.backZ + 0.004 })
      ];
    }
  };
}
