/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 맵 꾸밈용 그림. 얼룩·균열·맨홀·포스터 같은 데칼을 한 장(아틀라스)에 캔버스로 그리고,
 *          먼 경치 띠(도시·항구·산·사막)와 구름·별 하늘을 그린다. 외부 이미지는 브랜드 글자(assets/brand/wordmark.png)뿐이다.
 */
/**
 * Warhop — 꾸밈 그림
 *
 *   getDecalAtlas(low)            → { texture, cells: { 이름: [u0, v0, u1, v1] } }  (모든 맵이 함께 쓴다)
 *   makeBackdropTexture(kind, o)  → 먼 경치 실루엣 띠(가로로 이어진다). kind: city | harbor | hills | mesa | forest | plant
 *   makeCloudTexture(o)           → 이음매 없는 구름(+별) 한 장
 *   disposeDressAtlas()
 */
import * as THREE from 'three';

const TAU = Math.PI * 2;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasOf(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** 아틀라스 칸(1024 기준 픽셀): [x, y, w, h] */
const CELLS = {
  stain1: [0, 0, 256, 256], stain2: [256, 0, 256, 256], puddle: [512, 0, 256, 256], manhole: [768, 0, 256, 256],
  crack1: [0, 256, 256, 256], crack2: [256, 256, 256, 256], moss: [512, 256, 256, 256], peel: [768, 256, 256, 256],
  leak1: [0, 512, 128, 256], leak2: [128, 512, 128, 256], rustleak: [256, 512, 128, 256],
  poster1: [384, 512, 128, 256], poster2: [512, 512, 128, 256], poster3: [640, 512, 128, 256], litter: [768, 512, 256, 256],
  warhop: [0, 768, 512, 128], tag1: [512, 768, 256, 128], tag2: [768, 768, 256, 128],
  skirt: [0, 896, 64, 128], corner: [64, 896, 128, 128], grate: [192, 896, 256, 128], arrow: [448, 896, 128, 128],
  stripe: [576, 896, 256, 128], holes: [832, 896, 128, 128], tire: [960, 896, 64, 128]
};

/** 흐릿한 얼룩 여러 개를 겹쳐 고르지 않은 모양을 만든다 */
function blots(g, R, cx, cy, spread, n, rMin, rMax, rgb, aMin, aMax) {
  for (let i = 0; i < n; i++) {
    const a = R() * TAU, d = Math.sqrt(R()) * spread;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, r = rMin + R() * (rMax - rMin);
    const al = aMin + R() * (aMax - aMin);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${al})`);
    gr.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** 갈라지며 뻗는 균열 */
function crackLines(g, R, x, y, ang, len, width, depth, alpha) {
  g.strokeStyle = `rgba(18,16,14,${alpha})`;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x, y);
  const steps = Math.ceil(len / 7);
  for (let i = 0; i < steps; i++) {
    ang += (R() - 0.5) * 0.9;
    x += Math.cos(ang) * 7; y += Math.sin(ang) * 7;
    g.lineTo(x, y);
    if (depth > 0 && R() < 0.16) {
      g.stroke();
      crackLines(g, R, x, y, ang + (R() < 0.5 ? 1 : -1) * (0.5 + R() * 0.6), len * 0.45, Math.max(0.6, width * 0.7), depth - 1, alpha * 0.85);
      g.strokeStyle = `rgba(18,16,14,${alpha})`;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x, y);
    }
  }
  g.stroke();
}

/** 가장자리가 흐려지게 사각형 둘레를 지운다 */
function featherEdge(g, w, h, m) {
  g.globalCompositeOperation = 'destination-out';
  const edges = [[0, 0, 0, m, 0, 0, w, m], [0, h, 0, h - m, 0, h - m, w, m], [0, 0, m, 0, 0, 0, m, h], [w, 0, w - m, 0, w - m, 0, m, h]];
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of edges) {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(rx, ry, rw, rh);
  }
  g.globalCompositeOperation = 'source-over';
}

const PAINT = {
  stain1(g, w, h, R) {   // 기름 얼룩
    blots(g, R, w / 2, h / 2, w * 0.2, 26, w * 0.08, w * 0.24, [14, 13, 12], 0.1, 0.3);
    blots(g, R, w / 2, h / 2, w * 0.12, 8, w * 0.05, w * 0.12, [6, 6, 8], 0.2, 0.42);
  },
  stain2(g, w, h, R) {   // 넓게 번진 물 자국
    blots(g, R, w / 2, h / 2, w * 0.24, 34, w * 0.07, w * 0.2, [46, 40, 32], 0.06, 0.2);
    blots(g, R, w / 2, h / 2, w * 0.3, 16, w * 0.03, w * 0.07, [24, 22, 18], 0.1, 0.25);
  },
  puddle(g, w, h, R) {   // 고인 물: 어두운 바탕에 하늘이 비친 밝은 가장자리
    g.save();
    g.beginPath();
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * TAU, r = w * (0.3 + 0.07 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 5 + 2.2) + 0.03 * R());
      const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r * 0.8;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
    g.clip();
    const gr = g.createLinearGradient(0, h * 0.15, 0, h * 0.85);
    gr.addColorStop(0, 'rgba(120,138,156,0.5)'); gr.addColorStop(0.5, 'rgba(20,24,30,0.62)'); gr.addColorStop(1, 'rgba(10,12,16,0.7)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    blots(g, R, w / 2, h * 0.36, w * 0.18, 6, w * 0.04, w * 0.1, [200, 214, 228], 0.08, 0.2);
    g.restore();
    blots(g, R, w / 2, h / 2, w * 0.34, 18, w * 0.05, w * 0.1, [20, 20, 22], 0.08, 0.2);
  },
  manhole(g, w, h, R) {
    const cx = w / 2, cy = h / 2, r = w * 0.44;
    g.fillStyle = 'rgba(20,20,22,0.55)';
    g.beginPath(); g.arc(cx, cy, r + w * 0.035, 0, TAU); g.fill();
    const gr = g.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    gr.addColorStop(0, '#6a6660'); gr.addColorStop(1, '#3d3a36');
    g.fillStyle = gr;
    g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(18,17,16,0.9)'; g.lineWidth = w * 0.02;
    g.beginPath(); g.arc(cx, cy, r * 0.93, 0, TAU); g.stroke();
    g.beginPath(); g.arc(cx, cy, r * 0.42, 0, TAU); g.stroke();
    g.lineWidth = w * 0.014;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r * 0.46, cy + Math.sin(a) * r * 0.46); g.lineTo(cx + Math.cos(a) * r * 0.88, cy + Math.sin(a) * r * 0.88); g.stroke();
    }
    g.fillStyle = 'rgba(14,13,12,0.9)';
    for (const a of [0.6, 0.6 + Math.PI]) g.fillRect(cx + Math.cos(a) * r * 0.72 - 5, cy + Math.sin(a) * r * 0.72 - 3, 10, 6);
    blots(g, R, cx, cy, r * 0.7, 12, 8, 26, [120, 78, 44], 0.08, 0.22);
  },
  crack1(g, w, h, R) {
    crackLines(g, R, w * 0.12, h * 0.2, 0.5, w * 0.95, 2.2, 2, 0.75);
  },
  crack2(g, w, h, R) {
    for (let i = 0; i < 4; i++) crackLines(g, R, w / 2, h / 2, (i / 4) * TAU + R(), w * 0.42, 1.8, 1, 0.7);
    blots(g, R, w / 2, h / 2, 10, 5, 10, 26, [16, 14, 12], 0.2, 0.4);
  },
  moss(g, w, h, R) {
    blots(g, R, w / 2, h / 2, w * 0.26, 60, w * 0.03, w * 0.1, [52, 78, 36], 0.12, 0.34);
    blots(g, R, w / 2, h / 2, w * 0.22, 40, w * 0.02, w * 0.05, [92, 118, 52], 0.12, 0.3);
    blots(g, R, w / 2, h / 2, w * 0.3, 14, w * 0.05, w * 0.12, [22, 28, 18], 0.08, 0.2);
  },
  peel(g, w, h, R) {     // 벗겨진 회벽 밑의 벽돌
    g.save();
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU, r = w * (0.26 + 0.1 * R() + 0.06 * Math.sin(a * 4 + 0.7));
      const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
    g.clip();
    g.fillStyle = '#6d6258';
    g.fillRect(0, 0, w, h);
    const bh = h / 10, bw = w / 5;
    for (let r = 0; r < 10; r++) for (let c = -1; c < 6; c++) {
      const tone = 100 + R() * 46;
      g.fillStyle = `rgb(${tone | 0},${(tone * 0.48) | 0},${(tone * 0.36) | 0})`;
      g.fillRect(c * bw + (r % 2 ? bw / 2 : 0) + 2, r * bh + 2, bw - 4, bh - 4);
    }
    g.restore();
    g.strokeStyle = 'rgba(40,34,28,0.5)'; g.lineWidth = 3;
    g.beginPath(); g.arc(w / 2, h / 2, w * 0.33, 0.4, 2.2); g.stroke();
  },
  leak1(g, w, h, R) {    // 위에서 흘러내린 물때
    for (let i = 0; i < 9; i++) {
      const x = w * (0.2 + 0.6 * R()), len = h * (0.35 + 0.6 * R()), ww = 3 + R() * 9;
      const gr = g.createLinearGradient(0, 0, 0, len);
      gr.addColorStop(0, 'rgba(34,30,26,0.5)'); gr.addColorStop(1, 'rgba(34,30,26,0)');
      g.fillStyle = gr;
      g.fillRect(x - ww / 2, 0, ww, len);
    }
    blots(g, R, w / 2, 6, w * 0.3, 10, 8, 22, [28, 26, 22], 0.12, 0.3);
  },
  leak2(g, w, h, R) {
    for (let i = 0; i < 5; i++) {
      const x = w * (0.3 + 0.4 * R()), len = h * (0.6 + 0.38 * R()), ww = 5 + R() * 14;
      const gr = g.createLinearGradient(0, 0, 0, len);
      gr.addColorStop(0, 'rgba(60,66,48,0.46)'); gr.addColorStop(0.5, 'rgba(40,40,32,0.26)'); gr.addColorStop(1, 'rgba(40,40,32,0)');
      g.fillStyle = gr;
      g.fillRect(x - ww / 2, 0, ww, len);
    }
  },
  rustleak(g, w, h, R) {
    for (let i = 0; i < 7; i++) {
      const x = w * (0.25 + 0.5 * R()), len = h * (0.3 + 0.65 * R()), ww = 3 + R() * 8;
      const gr = g.createLinearGradient(0, 0, 0, len);
      gr.addColorStop(0, 'rgba(126,64,28,0.62)'); gr.addColorStop(1, 'rgba(126,64,28,0)');
      g.fillStyle = gr;
      g.fillRect(x - ww / 2, 0, ww, len);
    }
    blots(g, R, w / 2, 8, w * 0.22, 8, 6, 16, [96, 44, 20], 0.2, 0.45);
  },
  poster1(g, w, h, R) { poster(g, w, h, R, '#c9b78f', '#7a2a22', 0); },
  poster2(g, w, h, R) { poster(g, w, h, R, '#9fb0b8', '#1f3a52', 1); },
  poster3(g, w, h, R) { poster(g, w, h, R, '#d8d2c4', '#2c2c2c', 2); },
  litter(g, w, h, R) {   // 흩어진 종이와 낙엽
    for (let i = 0; i < 26; i++) {
      const x = w * (0.1 + 0.8 * R()), y = h * (0.1 + 0.8 * R()), s = 5 + R() * 13;
      g.save();
      g.translate(x, y); g.rotate(R() * TAU);
      if (R() < 0.45) {
        g.fillStyle = `rgba(${(190 + R() * 50) | 0},${(184 + R() * 46) | 0},${(160 + R() * 40) | 0},0.9)`;
        g.fillRect(-s / 2, -s * 0.35, s, s * 0.7);
      } else {
        g.fillStyle = `rgba(${(110 + R() * 60) | 0},${(70 + R() * 40) | 0},${(26 + R() * 20) | 0},0.85)`;
        g.beginPath(); g.ellipse(0, 0, s * 0.5, s * 0.22, 0, 0, TAU); g.fill();
      }
      g.restore();
    }
  },
  tag1(g, w, h, R) { scribble(g, w, h, R, 'rgba(30,30,34,0.8)', 3); },
  tag2(g, w, h, R) { scribble(g, w, h, R, 'rgba(206,60,48,0.82)', 2); },
  skirt(g, w, h) {       // 벽과 바닥이 만나는 그늘: 아래(v=1)가 벽 쪽
    const gr = g.createLinearGradient(0, h, 0, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.95)'); gr.addColorStop(0.22, 'rgba(0,0,0,0.6)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.24)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  },
  corner(g, w, h) {      // 모서리 그늘: 왼쪽 아래 꼭짓점에서 번진다
    const gr = g.createRadialGradient(0, h, 0, 0, h, w);
    gr.addColorStop(0, 'rgba(0,0,0,0.95)'); gr.addColorStop(0.22, 'rgba(0,0,0,0.6)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.24)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  },
  grate(g, w, h) {       // 빗물받이 쇠살
    g.fillStyle = 'rgba(16,16,18,0.92)';
    g.fillRect(6, 10, w - 12, h - 20);
    g.fillStyle = '#55524c';
    for (let x = 14; x < w - 14; x += 18) g.fillRect(x, 16, 9, h - 32);
    g.strokeStyle = '#6b675f'; g.lineWidth = 5;
    g.strokeRect(8, 12, w - 16, h - 24);
  },
  arrow(g, w, h, R) {    // 바닥에 칠한 화살표(닳았다)
    g.fillStyle = 'rgba(226,220,196,0.9)';
    g.beginPath();
    g.moveTo(w / 2, h * 0.08); g.lineTo(w * 0.86, h * 0.46); g.lineTo(w * 0.62, h * 0.46); g.lineTo(w * 0.62, h * 0.92);
    g.lineTo(w * 0.38, h * 0.92); g.lineTo(w * 0.38, h * 0.46); g.lineTo(w * 0.14, h * 0.46);
    g.closePath(); g.fill();
    wear(g, w, h, R, 90);
  },
  stripe(g, w, h, R) {   // 노랑·검정 빗금 띠
    g.save();
    g.beginPath(); g.rect(4, h * 0.25, w - 8, h * 0.5); g.clip();
    g.fillStyle = 'rgba(222,178,40,0.92)';
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(24,22,20,0.92)';
    for (let x = -h; x < w + h; x += 44) {
      g.beginPath(); g.moveTo(x, h * 0.75); g.lineTo(x + 22, h * 0.75); g.lineTo(x + 22 + h * 0.5, h * 0.25); g.lineTo(x + h * 0.5, h * 0.25); g.closePath(); g.fill();
    }
    g.restore();
    wear(g, w, h, R, 120);
  },
  holes(g, w, h, R) {    // 오래된 탄흔
    for (let i = 0; i < 7; i++) {
      const x = w * (0.15 + 0.7 * R()), y = h * (0.15 + 0.7 * R()), r = 2.5 + R() * 4;
      const gr = g.createRadialGradient(x, y, 0, x, y, r * 2.6);
      gr.addColorStop(0, 'rgba(8,8,8,0.95)'); gr.addColorStop(0.4, 'rgba(30,28,26,0.6)'); gr.addColorStop(1, 'rgba(60,56,50,0)');
      g.fillStyle = gr;
      g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
    }
  },
  tire(g, w, h, R) {     // 바퀴 자국(세로로 길다)
    for (let y = 0; y < h; y += 5) {
      g.fillStyle = `rgba(14,14,14,${0.16 + R() * 0.26})`;
      g.fillRect(w * 0.18, y, w * 0.64, 3);
    }
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.2, 'rgba(0,0,0,0)'); gr.addColorStop(0.8, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
  }
};

/** 닳은 자국: 군데군데 지운다 */
function wear(g, w, h, R, n) {
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h, r = 2 + R() * 8;
    g.fillStyle = `rgba(0,0,0,${0.3 + R() * 0.6})`;
    g.beginPath(); g.ellipse(x, y, r, r * (0.4 + R() * 0.6), R() * TAU, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}

/** 찢어진 벽보: 색 바탕에 도형과 글 줄 흉내. 실제 글자는 없다 */
function poster(g, w, h, R, paper, ink, kind) {
  const m = 8;
  g.fillStyle = paper;
  g.fillRect(m, m, w - m * 2, h - m * 2);
  g.fillStyle = ink;
  if (kind === 0) {
    g.beginPath(); g.arc(w / 2, h * 0.3, w * 0.22, 0, TAU); g.fill();
    g.fillRect(m + 10, h * 0.52, w - m * 2 - 20, 12);
  } else if (kind === 1) {
    g.fillRect(m + 8, m + 10, w - m * 2 - 16, h * 0.3);
    g.fillStyle = paper;
    g.beginPath(); g.moveTo(w * 0.3, h * 0.3); g.lineTo(w * 0.5, h * 0.12); g.lineTo(w * 0.7, h * 0.3); g.closePath(); g.fill();
    g.fillStyle = ink;
  } else {
    g.fillRect(m + 8, m + 10, w - m * 2 - 16, 18);
    for (let i = 0; i < 4; i++) g.fillRect(m + 12 + i * ((w - m * 2 - 24) / 4), h * 0.74, (w - m * 2 - 24) / 4 - 4, h * 0.14);
  }
  g.globalAlpha = 0.75;
  for (let y = h * 0.6; y < h * 0.72; y += 9) g.fillRect(m + 10, y, (w - m * 2 - 20) * (0.5 + R() * 0.5), 4);
  if (kind !== 2) for (let y = h * 0.76; y < h * 0.9; y += 8) g.fillRect(m + 10, y, (w - m * 2 - 20) * (0.3 + R() * 0.7), 3);
  g.globalAlpha = 1;
  blots(g, R, w / 2, h / 2, w * 0.4, 12, 10, 34, [70, 58, 40], 0.06, 0.2);
  // 찢긴 귀퉁이와 가장자리
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0,0,0,1)';
  const corner = Math.floor(R() * 4), cx = corner % 2 ? w - m : m, cy = corner > 1 ? h - m : m;
  g.beginPath(); g.moveTo(cx, cy);
  g.lineTo(cx + (corner % 2 ? -1 : 1) * w * (0.2 + R() * 0.2), cy);
  g.lineTo(cx, cy + (corner > 1 ? -1 : 1) * h * (0.1 + R() * 0.12));
  g.closePath(); g.fill();
  for (let i = 0; i < 14; i++) {
    const side = Math.floor(R() * 4), t = R();
    const x = side < 2 ? m + t * (w - m * 2) : (side === 2 ? m : w - m), y = side < 2 ? (side === 0 ? m : h - m) : m + t * (h - m * 2);
    g.beginPath(); g.arc(x, y, 2 + R() * 5, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}

/** 스프레이 낙서: 읽히는 글자가 아니라 휘갈긴 선 */
function scribble(g, w, h, R, color, strokes) {
  g.strokeStyle = color;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let s = 0; s < strokes; s++) {
    g.lineWidth = 5 + R() * 4;
    g.beginPath();
    let x = w * (0.1 + 0.15 * R()), y = h * (0.3 + 0.4 * R());
    g.moveTo(x, y);
    const n = 5 + Math.floor(R() * 4);
    for (let i = 0; i < n; i++) {
      const nx = w * (0.12 + (0.76 * (i + 1)) / n) + (R() - 0.5) * 20, ny = h * (0.2 + 0.6 * R());
      g.quadraticCurveTo(x + (R() - 0.5) * 60, y + (R() - 0.5) * 60, nx, ny);
      x = nx; y = ny;
    }
    g.stroke();
  }
  // 흘러내린 물감
  g.lineWidth = 2;
  for (let i = 0; i < 4; i++) { const x = w * (0.2 + 0.6 * R()), y = h * (0.5 + 0.2 * R()); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 10 + R() * 22); g.stroke(); }
}

let atlas = null;

/**
 * 데칼 아틀라스. 처음 부를 때 그리고 그 뒤로는 같은 것을 돌려준다.
 * @param {boolean} [low] 저사양이면 512²로 그린다
 * @returns {{texture:THREE.Texture, cells:Record<string, number[]>}}
 */
export function getDecalAtlas(low = false) {
  if (atlas) return atlas;
  const S = low ? 512 : 1024, k = S / 1024;
  const canvas = canvasOf(S, S);
  const g = canvas.getContext('2d');
  const cells = {};
  let seed = 4100;
  for (const [name, [x, y, w, h]] of Object.entries(CELLS)) {
    const inset = 1.5 / 1024;
    cells[name] = [x / 1024 + inset, 1 - (y + h) / 1024 + inset, (x + w) / 1024 - inset, 1 - y / 1024 - inset];
    if (!PAINT[name]) continue;
    const cell = canvasOf(w, h);
    const cg = cell.getContext('2d');
    PAINT[name](cg, w, h, rng(seed++));
    if (name !== 'skirt' && name !== 'corner' && name !== 'tire') featherEdge(cg, w, h, 5);
    g.drawImage(cell, x * k, y * k, w * k, h * k);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.name = 'dress:decals';
  atlas = { texture, cells };
  // 브랜드 글자(벽 스텐실): 그림 파일이 오면 페인트 색으로 물들여 그 칸에 그린다. 못 받으면 칸은 빈 채로 둔다
  if (typeof Image !== 'undefined') {
    const img = new Image();
    img.onload = () => {
      if (!atlas) return;
      const [x, y, w, h] = CELLS.warhop;
      const cell = canvasOf(w, h);
      const cg = cell.getContext('2d');
      const scale = Math.min((w - 24) / img.width, (h - 24) / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      cg.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      cg.globalCompositeOperation = 'source-in';
      cg.fillStyle = 'rgba(236,228,206,0.92)';
      cg.fillRect(0, 0, w, h);
      cg.globalCompositeOperation = 'source-over';
      wear(cg, w, h, rng(77), 150);
      g.clearRect(x * k, y * k, w * k, h * k);
      g.drawImage(cell, x * k, y * k, w * k, h * k);
      texture.needsUpdate = true;
    };
    img.onerror = () => {};
    img.src = new URL('../../assets/brand/wordmark.png', import.meta.url).href;
  }
  return atlas;
}

/* ---------------- 먼 경치 ---------------- */

/** 창에 불 켜진 건물 줄 */
function skyline(g, W, H, R, base, o) {
  let x = 0;
  while (x < W) {
    const bw = 18 + R() * 46, bh = H * (o.minH + R() * (o.maxH - o.minH));
    g.fillStyle = o.color;
    g.fillRect(x, base - bh, bw, bh + 4);
    if (R() < 0.3) g.fillRect(x + bw * 0.3, base - bh - 6 - R() * 12, 3, 18);
    if (o.lit > 0) {
      for (let wy = base - bh + 5; wy < base - 4; wy += 7) for (let wx = x + 4; wx < x + bw - 4; wx += 6) {
        if (R() < o.lit) { g.fillStyle = R() < 0.8 ? o.window : o.window2; g.fillRect(wx, wy, 3, 3); }
      }
    }
    x += bw + (R() < 0.25 ? R() * 14 : 0);
  }
}

/** 물결치는 능선 */
function ridge(g, W, H, R, base, amp, color, rough = 1) {
  const a1 = R() * TAU, a2 = R() * TAU, a3 = R() * TAU;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W; x += 4) {
    const t = (x / W) * TAU;
    const y = base - amp * (0.5 + 0.3 * Math.sin(t * 2 + a1) + 0.14 * Math.sin(t * 5 + a2) + 0.06 * rough * Math.sin(t * 13 + a3));
    g.lineTo(x, y);
  }
  g.lineTo(W, H);
  g.closePath();
  g.fill();
}

/** 꼭대기가 평평한 사막 바위산 */
function mesas(g, W, H, R, base, color, n) {
  g.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const x = R() * W, w = 60 + R() * 150, h = H * (0.18 + R() * 0.34);
    for (const dx of [0, -W, W]) {
      g.beginPath();
      g.moveTo(x + dx - w * 0.62, base); g.lineTo(x + dx - w * 0.42, base - h * 0.55); g.lineTo(x + dx - w * 0.36, base - h);
      g.lineTo(x + dx + w * 0.34, base - h); g.lineTo(x + dx + w * 0.44, base - h * 0.5); g.lineTo(x + dx + w * 0.66, base);
      g.closePath(); g.fill();
    }
  }
}

/** 나무 줄 */
function treeline(g, W, H, R, base, color, size) {
  g.fillStyle = color;
  for (let x = -10; x < W + 10; x += size * (0.45 + R() * 0.5)) {
    const h = size * (0.8 + R() * 0.9);
    g.beginPath(); g.ellipse(x, base - h * 0.55, size * (0.4 + R() * 0.25), h * 0.6, 0, 0, TAU); g.fill();
    g.fillRect(x - 1.5, base - h * 0.2, 3, h * 0.2 + 4);
  }
  g.fillRect(0, base - 2, W, H);
}

/** 항구: 크레인과 탱크, 쌓인 컨테이너 */
function harbor(g, W, H, R, base, color) {
  g.fillStyle = color; g.strokeStyle = color;
  let x = 10;
  while (x < W) {
    const kind = R();
    if (kind < 0.3) {          // 갠트리 크레인
      const h = H * (0.42 + R() * 0.2), w = 34 + R() * 16;
      g.lineWidth = 3;
      g.strokeRect(x, base - h * 0.6, w, h * 0.6);
      g.beginPath(); g.moveTo(x - w * 0.5, base - h * 0.62); g.lineTo(x + w * 1.9, base - h * 0.62); g.stroke();
      g.beginPath(); g.moveTo(x + w * 0.5, base - h); g.lineTo(x - w * 0.5, base - h * 0.62); g.moveTo(x + w * 0.5, base - h); g.lineTo(x + w * 1.9, base - h * 0.62); g.stroke();
      g.fillRect(x + w * 0.42, base - h, 5, h * 0.4);
      x += w * 2.4;
    } else if (kind < 0.55) {  // 탱크
      const r = 14 + R() * 16, h = H * (0.1 + R() * 0.08);
      g.fillRect(x, base - h, r * 2, h + 2);
      g.beginPath(); g.ellipse(x + r, base - h, r, r * 0.22, 0, Math.PI, TAU); g.fill();
      x += r * 2 + 8;
    } else {                   // 컨테이너 더미
      const n = 2 + Math.floor(R() * 5);
      for (let i = 0; i < n; i++) { const hh = (1 + Math.floor(R() * 4)) * 7; g.fillRect(x + i * 17, base - hh, 16, hh + 2); }
      x += n * 17 + 10;
    }
  }
  g.fillRect(0, base - 1, W, H);
}

/** 공장: 굴뚝과 톱니 지붕 */
function plant(g, W, H, R, base, color) {
  g.fillStyle = color;
  let x = 0;
  while (x < W) {
    const kind = R();
    if (kind < 0.25) { const h = H * (0.34 + R() * 0.26); g.fillRect(x, base - h, 7, h); g.fillRect(x - 2, base - h, 11, 4); x += 26; }
    else if (kind < 0.7) {
      const w = 50 + R() * 70, h = H * (0.1 + R() * 0.1);
      g.fillRect(x, base - h, w, h + 2);
      for (let sx = x; sx < x + w - 10; sx += 16) { g.beginPath(); g.moveTo(sx, base - h); g.lineTo(sx + 16, base - h - 9); g.lineTo(sx + 16, base - h); g.closePath(); g.fill(); }
      x += w + 6;
    } else { const r = 12 + R() * 12, h = H * (0.14 + R() * 0.1); g.fillRect(x, base - h, r * 2, h + 2); g.beginPath(); g.ellipse(x + r, base - h, r, r * 0.3, 0, Math.PI, TAU); g.fill(); x += r * 2 + 10; }
  }
  g.fillRect(0, base - 1, W, H);
}

const mixHex = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

/**
 * 먼 경치 실루엣 띠. 먼 겹은 하늘빛에 가깝고 가까운 겹은 짙다(공기 원근).
 * @param {string} kind city | harbor | hills | mesa | forest | plant
 * @param {{sky:string, dark?:string, night?:boolean, low?:boolean}} o sky = 지평선 하늘색, dark = 가까운 겹 색
 */
export function makeBackdropTexture(kind, o) {
  const W = o.low ? 1024 : 2048, H = o.low ? 128 : 256, k = W / 2048;
  const canvas = canvasOf(W, H);
  const g = canvas.getContext('2d');
  g.scale(k, k);
  const R = rng(kind.length * 977 + 31);
  const dark = o.dark || '#20262e';
  const far = mixHex(dark, o.sky, 0.72), mid = mixHex(dark, o.sky, 0.5), near = mixHex(dark, o.sky, 0.26);
  const lit = o.night ? 0.3 : 0.05, win = o.night ? '#ffd68a' : mixHex('#ffffff', o.sky, 0.5), win2 = o.night ? '#bfe3ff' : win;
  const base = 256;
  if (kind === 'city') {
    skyline(g, 2048, 256, R, base, { minH: 0.3, maxH: 0.82, color: far, lit: lit * 0.6, window: win, window2: win2 });
    skyline(g, 2048, 256, R, base, { minH: 0.16, maxH: 0.52, color: mid, lit, window: win, window2: win2 });
    skyline(g, 2048, 256, R, base, { minH: 0.06, maxH: 0.24, color: near, lit: lit * 0.7, window: win, window2: win2 });
  } else if (kind === 'harbor') {
    ridge(g, 2048, 256, R, base, 256 * 0.36, far);
    skyline(g, 2048, 256, R, base, { minH: 0.08, maxH: 0.3, color: mid, lit: lit * 0.6, window: win, window2: win2 });
    harbor(g, 2048, 256, R, base, near);
  } else if (kind === 'mesa') {
    ridge(g, 2048, 256, R, base, 256 * 0.3, far, 0.4);
    mesas(g, 2048, 256, R, base, mid, 9);
    mesas(g, 2048, 256, R, base + 30, near, 6);
    ridge(g, 2048, 256, R, base, 256 * 0.1, near, 0.3);
  } else if (kind === 'forest') {
    ridge(g, 2048, 256, R, base, 256 * 0.6, far);
    ridge(g, 2048, 256, R, base, 256 * 0.36, mid, 2);
    treeline(g, 2048, 256, R, base, near, 22);
  } else if (kind === 'plant') {
    ridge(g, 2048, 256, R, base, 256 * 0.26, far);
    plant(g, 2048, 256, R, base, mid);
    skyline(g, 2048, 256, R, base, { minH: 0.05, maxH: 0.16, color: near, lit: lit * 0.5, window: win, window2: win2 });
  } else {
    ridge(g, 2048, 256, R, base, 256 * 0.62, far);
    ridge(g, 2048, 256, R, base, 256 * 0.4, mid, 2);
    ridge(g, 2048, 256, R, base, 256 * 0.2, near, 2);
    treeline(g, 2048, 256, R, base, near, 12);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.name = 'dress:backdrop:' + kind;
  return tex;
}

/* ---------------- 구름과 별 ---------------- */

/** 이음매 없는 값 노이즈 */
function cloudNoise(S, R, octaves) {
  const out = new Float32Array(S * S);
  let total = 0;
  for (const [cells, amp] of octaves) {
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = R();
    total += amp;
    for (let y = 0; y < S; y++) {
      const fy = (y / S) * cells, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < S; x++) {
        const fx = (x / S) * cells, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const c0 = x0 % cells, c1 = (x0 + 1) % cells;
        const a = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * sx;
        const b = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * sx;
        out[y * S + x] += (a + (b - a) * sy) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/**
 * 구름 한 장(이음매 없음). 밝은 쪽은 햇빛 색, 그늘 쪽은 하늘 꼭대기 색을 섞는다. stars면 구름 없는 곳에 별을 찍는다.
 * @param {{cover?:number, light:string, shade:string, stars?:boolean, low?:boolean}} o cover 0~1 = 구름이 덮는 비율
 */
export function makeCloudTexture(o) {
  const S = o.low ? 256 : 512;
  const canvas = canvasOf(S, S);
  const g = canvas.getContext('2d');
  const img = g.createImageData(S, S);
  const d = img.data;
  const R = rng(2718);
  const n = cloudNoise(S, R, [[4, 0.5], [8, 0.25], [16, 0.15], [32, 0.1]]);
  const light = new THREE.Color(o.light), shade = new THREE.Color(o.shade);
  const cover = Math.max(0, Math.min(1, o.cover ?? 0.45));
  const lo = 0.62 - cover * 0.3, hi = lo + 0.2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, v = n[i];
    const a = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
    // 위쪽 이웃과 견주어 아래가 어두운 덩어리처럼 보이게 한다
    const up = n[((y + S - 6) % S) * S + x];
    const lit = Math.max(0, Math.min(1, 0.6 + (v - up) * 9));
    d[i * 4] = (shade.r + (light.r - shade.r) * lit) * 255;
    d[i * 4 + 1] = (shade.g + (light.g - shade.g) * lit) * 255;
    d[i * 4 + 2] = (shade.b + (light.b - shade.b) * lit) * 255;
    d[i * 4 + 3] = a * a * (3 - 2 * a) * 235;
  }
  if (o.stars) {
    for (let s = 0; s < (o.low ? 260 : 900); s++) {
      const x = Math.floor(R() * S), y = Math.floor(R() * S), i = (y * S + x) * 4;
      if (d[i + 3] > 30) continue;
      const b = 150 + R() * 105;
      d[i] = b; d[i + 1] = b; d[i + 2] = Math.min(255, b + 20); d[i + 3] = 140 + R() * 115;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.name = 'dress:clouds';
  return tex;
}

export function disposeDressAtlas() {
  if (atlas) { atlas.texture.dispose(); atlas = null; }
}
