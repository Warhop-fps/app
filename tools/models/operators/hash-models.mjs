/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 모형 파일(assets/models/operators/operators.glb, meshy/*.glb)의 내용 해시 목록(js/engine/operator-model-hashes.js)을 만든다.
 *          모형 자산은 1년 immutable 캐시라 같은 이름으로 덮으면 이미 받은 브라우저가 옛 파일을 계속 쓴다. 주소에 ?v=<해시>를 붙여 내용이 바뀌면 새로 받게 한다.
 *          사용법: node tools/models/operators/hash-models.mjs   (모형을 다시 만든 뒤 한 번. 목록이 낡으면 tests/operator-model-hashes.test.mjs가 떨어진다)
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const DIR = ROOT + 'assets/models/operators/';
const OUT = ROOT + 'js/engine/operator-model-hashes.js';

/** 모형 경로(operators/ 기준) → 해시 8자리 */
export function modelHashes() {
  const files = ['operators.glb', ...readdirSync(DIR + 'meshy').filter((f) => f.endsWith('.glb')).sort().map((f) => 'meshy/' + f)];
  return Object.fromEntries(files.map((f) => [f, createHash('md5').update(readFileSync(DIR + f)).digest('hex').slice(0, 8)]));
}

export function renderHashes(h) {
  const rows = Object.entries(h).map(([k, v]) => `  '${k}': '${v}'`).join(',\n');
  return `/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 대원 모형 파일의 내용 해시(tools/models/operators/hash-models.mjs가 만든다, 손으로 고치지 말 것). 주소에 ?v=<해시>를 붙여 캐시를 깬다.
 */
/** 모형 경로(assets/models/operators/ 기준) → 해시 8자리. 다시 만들기: node tools/models/operators/hash-models.mjs */
export const OPERATOR_MODEL_HASHES = Object.freeze({
${rows}
});
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(OUT, renderHashes(modelHashes()));
  console.log('wrote', OUT);
}
