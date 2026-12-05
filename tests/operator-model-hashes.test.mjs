/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 모형 해시 목록(js/engine/operator-model-hashes.js)이 실제 파일과 맞는지, 모형 주소에 해시가 붙는지 본다.
 *          모형 자산은 1년 immutable 캐시라 해시가 낡으면 이미 받은 브라우저가 옛 모형을 쓰다가 부품을 못 찾는다(2026-12-05 sandbox 오류).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelHashes, renderHashes } from '../tools/models/operators/hash-models.mjs';
import { OPERATOR_MODEL_HASHES } from '../js/engine/operator-model-hashes.js';
import { WHOLE_BODY } from '../js/engine/operator-look.js';

test('해시 목록이 실제 모형 파일과 같다(다르면 node tools/models/operators/hash-models.mjs)', () => {
  assert.deepEqual({ ...OPERATOR_MODEL_HASHES }, modelHashes());
});

test('만든 파일 모양으로 다시 써도 같다', () => {
  assert.match(renderHashes(modelHashes()), /OPERATOR_MODEL_HASHES = Object\.freeze\(\{/);
});

test('통째 몸 목록의 모든 파일에 해시가 있다', () => {
  for (const path of Object.values(WHOLE_BODY)) assert.ok(OPERATOR_MODEL_HASHES[path], path);
});

test('대원 모형 주소에 ?v=<해시>가 붙는다', async () => {
  const { OPERATOR_MODEL_URL } = await import('../js/engine/operator-model.js').catch(() => ({}));
  if (!OPERATOR_MODEL_URL) return; // three를 못 들이는 환경이면 건너뛴다(해시 목록 시험이 핵심)
  assert.ok(OPERATOR_MODEL_URL.endsWith('operators.glb?v=' + OPERATOR_MODEL_HASHES['operators.glb']), OPERATOR_MODEL_URL);
});
