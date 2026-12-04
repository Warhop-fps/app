/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 증강 전체 목록(docs/AUGMENT_LIST.md)이 카드 표와 같은지 본다(다르면 node tools/build-augment-list.mjs로 다시 만든다).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { augmentListSource, LIST_PATH } from '../tools/build-augment-list.mjs';

test('증강 목록이 카드 표와 같다(다르면 node tools/build-augment-list.mjs로 다시 만든다)', async () => {
  assert.equal(readFileSync(LIST_PATH, 'utf8'), await augmentListSource());
});
