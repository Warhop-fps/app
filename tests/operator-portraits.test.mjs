/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 미리 만든 대원 초상(assets/ui/operators/, tools/portraits/cut.py) 목록과 파일이 맞는지, 크기와 형식이 상한 안인지 본다.
 *          목록에 없는 대원은 게임이 실시간으로 그리므로 실패가 아니라 알림만 남긴다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OPERATOR_PORTRAITS, operatorPortraitUrl } from '../js/engine/operator-portraits.js';
import { OPERATOR_IDS } from '../js/engine/operator-look.js';

const DIR = new URL('../assets/ui/operators/', import.meta.url);
const FILES = (id) => [[`${id}.webp`, 480, 640, 60 * 1024], [`${id}.face.webp`, 256, 256, 24 * 1024]];

/** webp 그림 크기(VP8·VP8L·VP8X) → [w, h] | null */
function webpSize(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
  if (kind === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
  return null;
}

test('목록의 대원마다 카드와 얼굴 두 장이 있고 크기와 형식이 맞다', () => {
  const ids = Object.keys(OPERATOR_PORTRAITS);
  assert.ok(ids.length > 0, '목록이 비어 있지 않다');
  for (const id of ids) {
    assert.match(OPERATOR_PORTRAITS[id], /^[0-9a-f]{8}$/, `${id}: 해시 8자리`);
    for (const [name, w, h, max] of FILES(id)) {
      const url = new URL(name, DIR);
      assert.ok(existsSync(url), `${name} 파일이 있다`);
      const buf = readFileSync(url);
      assert.deepEqual(webpSize(buf), [w, h], `${name}: ${w}x${h} webp`);
      assert.ok(statSync(url).size <= max, `${name}: ${statSync(url).size} B ≤ ${max}`);
    }
  }
});

test('미리 만든 초상이 없는 대원은 알림만 남긴다(게임은 실시간 초상)', (t) => {
  const missing = OPERATOR_IDS.filter((id) => !OPERATOR_PORTRAITS[id]);
  if (missing.length) t.diagnostic(`미리 만든 초상이 없는 대원: ${missing.join(', ')} → npm run portraits -- ${missing.join(' ')}`);
  assert.ok(missing.length < OPERATOR_IDS.length, '적어도 한 대원은 초상이 있다');
});

test('operatorPortraitUrl: 종류별 주소(팀과 상관없음), 모르는 대원은 null', () => {
  const id = Object.keys(OPERATOR_PORTRAITS)[0];
  const h = OPERATOR_PORTRAITS[id];
  assert.ok(operatorPortraitUrl(id, 'owner').endsWith(`/assets/ui/operators/${id}.webp?v=${h}`));
  assert.ok(operatorPortraitUrl(id, 'charterer', 'face').endsWith(`/assets/ui/operators/${id}.face.webp?v=${h}`));
  assert.equal(operatorPortraitUrl(id, 'owner'), operatorPortraitUrl(id, 'charterer'), '팀과 상관없이 같은 그림');
  assert.equal(operatorPortraitUrl('av_nobody_here', 'owner'), null);
  assert.equal(operatorPortraitUrl('toString', 'owner'), null, '객체 기본 속성 이름은 대원이 아니다');
  assert.ok(existsSync(fileURLToPath(new URL(`${id}.webp`, DIR))));
});
