/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: tools/qa/listen.mjs 시험. listen이 EFAULT로 실패하면 같은 서버로 다시 열고, 다른 오류는 바로 던지고, 정한 횟수를 넘으면 포기한다.
 *          진짜 서버도 127.0.0.1의 빈 포트에 열린다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { listenLocal } from '../tools/qa/listen.mjs';

/** listen을 부를 때마다 codes의 다음 값으로 실패하고(null이면 연다), 부른 인자를 모은다 */
function fakeServer(codes) {
  const s = new EventEmitter();
  s.calls = [];
  s.listen = (port, host) => {
    s.calls.push([port, host]);
    const code = codes.shift() ?? null;
    process.nextTick(() => (code ? s.emit('error', Object.assign(new Error(`listen ${code}`), { code })) : s.emit('listening')));
    return s;
  };
  return s;
}

test('EFAULT면 같은 서버로 다시 열고, 열리면 그 서버를 돌려준다(남는 처리기 없음)', async () => {
  const s = fakeServer(['EFAULT', 'EFAULT', null]);
  assert.equal(await listenLocal(s, { waitMs: 1 }), s);
  assert.deepEqual(s.calls, [[0, '127.0.0.1'], [0, '127.0.0.1'], [0, '127.0.0.1']]);
  assert.equal(s.listenerCount('error'), 0);
  assert.equal(s.listenerCount('listening'), 0);
});

test('EFAULT가 아닌 오류(포트 사용 중 등)는 다시 열지 않고 바로 던진다', async () => {
  const s = fakeServer(['EADDRINUSE', null]);
  await assert.rejects(listenLocal(s, { waitMs: 1 }), { code: 'EADDRINUSE' });
  assert.equal(s.calls.length, 1);
});

test('EFAULT가 tries번 이어지면 포기하고 그 오류를 던진다', async () => {
  const s = fakeServer(['EFAULT', 'EFAULT', 'EFAULT', null]);
  await assert.rejects(listenLocal(s, { tries: 3, waitMs: 1 }), { code: 'EFAULT' });
  assert.equal(s.calls.length, 3);
});

test('진짜 http 서버를 127.0.0.1의 빈 포트에 연다', async () => {
  const s = createServer((req, res) => res.end('ok'));
  await listenLocal(s);
  try {
    const { address, port } = s.address();
    assert.equal(address, '127.0.0.1');
    assert.ok(port > 0);
    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(await res.text(), 'ok');
  } finally {
    await new Promise((r) => s.close(() => r()));
  }
});
