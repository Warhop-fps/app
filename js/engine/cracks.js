/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 유리 금 무늬 텍스처(세 단계). 맵의 부술 수 있는 유리(maps/builder.js setCracks)와 지하철 스크린 도어 문짝(game/horde/view.js)이 같이 쓴다.
 *          three.js는 부르는 쪽이 넘긴다(좀비 화면은 THREE를 주입받는다).
 */

/** 유리 금 무늬 한 장이 덮는 크기(m). 판이 크면 되풀이한다 */
export const CRACK_TILE = 2.4;
/**
 * 유리 금 무늬 세 단계(투명 바탕에 흰 금): 단계마다 깨진 자리(가운데에서 사방으로 뻗는 금 + 둘레를 잇는 둥근 금)가 늘어난다. 앞 단계의 금은 그대로 남는다.
 * 캔버스가 없는 곳(node 도구)에서는 null. THREE = three.js 모듈
 */
export function crackTextures(THREE) {
  if (typeof document === 'undefined') return null;
  let s = 0x2f6e2b1;
  const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
  const n = 256;
  // 단계마다 새로 깨지는 자리 [x, y, 금 수, 길이 배율](0~1 좌표)
  const hits = [[[0.5, 0.45, 11, 1]], [[0.2, 0.7, 8, 0.8], [0.78, 0.25, 8, 0.8]], [[0.3, 0.2, 7, 0.7], [0.75, 0.75, 9, 0.9], [0.55, 0.9, 6, 0.6], [0.1, 0.35, 6, 0.6]]];
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.lineCap = 'round';
  const out = [null];
  for (const level of hits) {
    for (const [hx, hy, rays, k] of level) {
      const cx = hx * n, cy = hy * n;
      const ends = [];
      for (let r = 0; r < rays; r++) {
        let a = (r / rays) * Math.PI * 2 + rnd() * 0.5, x = cx, y = cy;
        const len = (40 + rnd() * 90) * k;
        const pts = [[x, y]];
        for (let d = 0; d < len; d += 8 + rnd() * 10) { a += (rnd() - 0.5) * 0.5; x += Math.cos(a) * 12; y += Math.sin(a) * 12; pts.push([x, y]); }
        ends.push(pts);
        for (const [w, col] of [[2.6, 'rgba(40,60,70,0.35)'], [1.2, 'rgba(255,255,255,0.9)']]) {
          g.lineWidth = w; g.strokeStyle = col; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
          for (const p of pts) g.lineTo(p[0], p[1]);
          g.stroke();
        }
      }
      // 둥근 금: 뻗은 금의 같은 마디를 둘레로 잇는다(두 바퀴)
      for (const ring of [2, 4]) {
        g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.beginPath();
        ends.forEach((pts, i) => { const p = pts[Math.min(ring, pts.length - 1)]; if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
        g.closePath(); g.stroke();
      }
      // 깨진 자리의 하얀 가루
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(cx, cy, 5 * k + 2, 0, Math.PI * 2); g.fill();
    }
    const copy = document.createElement('canvas');
    copy.width = copy.height = n;
    copy.getContext('2d').drawImage(c, 0, 0);
    const tex = new THREE.CanvasTexture(copy);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    out.push(tex);
  }
  return out;
}
