/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 단계별 부하 측정. 떠 있는 게임 서버에 방 수를 늘려 가며(기본 1·2·4·8·12·16방 × 8명) server/tools/load.js를 차례로 돌리고,
 *          단계마다 요약(틱 p95, CPU, 메모리, 1인 송신량)을 모아 마크다운 표로 찍는다. 틱 p95가 예산(기본 15 ms)이나 CPU가 한도(기본 70%)를 넘으면 멈춘다.
 *          "이 서버 한 대가 몇 명까지 받나"와 "한 달 송신량(비용)"을 같은 명령으로 잰다. 자식 프로세스는 창 없이 돈다.
 */
/**
 *   npm run server -- --max-per-ip 1000 --max-rooms-per-ip 100 --max-rooms 100 --log-level warn   # 다른 창(또는 EC2)
 *   npm run server:ramp -- --url ws://127.0.0.1:8787
 *   npm run server:ramp -- --url wss://warhop-game.minkyulabs.com --steps 1,2,4 --seconds 90     # EC2(비율 0일 때, 사람 적은 시간)
 */
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const LOAD = fileURLToPath(new URL('./load.js', import.meta.url));
const USAGE = `사용법: node server/tools/load-ramp.js [옵션]
  --url <ws://…>        서버 주소 (기본 ws://127.0.0.1:8787)
  --steps <a,b,…>       단계별 방 수 (기본 1,2,4,8,12,16)
  --bots <n>            방마다 가짜 클라이언트 (기본 8)
  --seconds <n>         단계마다 측정 시간(초, 기본 60)
  --budget-ms <n>       틱 p95 예산. 넘으면 다음 단계로 가지 않는다 (기본 15. 30 Hz 한 틱은 33 ms)
  --cpu-max <n>         CPU 한도(한 코어 = 100, 기본 70)
  --mode <ffa|zombie>   방 종류 (기본 ffa)`;

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'ws://127.0.0.1:8787' },
    steps: { type: 'string', default: '1,2,4,8,12,16' },
    bots: { type: 'string', default: '8' },
    seconds: { type: 'string', default: '60' },
    'budget-ms': { type: 'string', default: '15' },
    'cpu-max': { type: 'string', default: '70' },
    mode: { type: 'string', default: 'ffa' },
    help: { type: 'boolean', short: 'h' }
  }
});
if (values.help) { console.log(USAGE); process.exit(0); }
const steps = values.steps.split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= 100);
const budget = Number(values['budget-ms']), cpuMax = Number(values['cpu-max']);
if (!steps.length || !(budget > 0) || !(cpuMax > 0)) { console.error(USAGE); process.exit(2); }

/** load.js 한 번 → 요약 JSON(마지막 줄) */
function runStep(rooms) {
  return new Promise((resolve) => {
    const args = [LOAD, '--url', values.url, '--rooms', String(rooms), '--seconds', values.seconds, '--mode', values.mode, '--json'];
    if (values.mode !== 'zombie') args.push('--bots', values.bots);
    const child = spawn(process.execPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; process.stdout.write(d); });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (code) => {
      const last = out.trim().split('\n').pop();
      try { resolve(code === 0 ? JSON.parse(last) : null); } catch (_) { resolve(null); }
    });
  });
}

const rows = [];
let stopped = null;
for (const rooms of steps) {
  console.log(`\n=== ${rooms}방 × ${values.mode === 'zombie' ? 4 : values.bots}명, ${values.seconds}초`);
  const s = await runStep(rooms);
  if (!s) { stopped = `${rooms}방: 측정 실패(서버 주소·IP당 제한 확인)`; break; }
  rows.push(s);
  if (s.tickP95Ms > budget) { stopped = `${rooms}방: 틱 p95 ${s.tickP95Ms} ms > 예산 ${budget} ms`; break; }
  if (s.cpuMaxPercent > cpuMax) { stopped = `${rooms}방: CPU 최대 ${s.cpuMaxPercent}% > 한도 ${cpuMax}%`; break; }
}

const kb = (b) => (b / 1024).toFixed(1);
// 한 달 송신량: 그 인원이 하루 종일 있었다면(상한). 실제는 동시 접속 곡선에 따라 이보다 훨씬 적다
const monthGb = (bps) => ((bps * 86400 * 30) / 1e9).toFixed(0);
console.log('\n| 방 × 사람 | 틱 p50 | 틱 p95 | 틱 최대 | CPU 평균 / 최대 | RSS 최대 | 송신 전체 | 1인 송신 | 30일 내내면 |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const s of rows) {
  console.log(`| ${s.rooms} × ${s.botsPerRoom} (${s.players}명) | ${s.tickP50Ms} ms | ${s.tickP95Ms} ms | ${s.tickMaxMs} ms | ${s.cpuAvgPercent}% / ${s.cpuMaxPercent}% | ${s.rssMaxMb} MB | ${kb(s.bytesOutPerSecAvg)} KB/s | ${kb(s.bytesPerPlayerPerSecAvg)} KB/s | ${monthGb(s.bytesOutPerSecAvg)} GB |`);
}
const ok = rows.filter((s) => s.tickP95Ms <= budget && s.cpuMaxPercent <= cpuMax);
const best = ok.length ? ok[ok.length - 1] : null;
console.log(best ? `\n예산 안의 최대: ${best.players}명(${best.rooms}방). 운영 상한은 이 값의 70%로 잡는다 → 약 ${Math.floor(best.players * 0.7)}명` : '\n예산 안에 든 단계가 없다');
if (stopped) console.log(`멈춘 이유: ${stopped}`);
console.log(JSON.stringify({ budgetMs: budget, cpuMax, steps: rows, maxPlayersInBudget: best ? best.players : 0, stopped }));
