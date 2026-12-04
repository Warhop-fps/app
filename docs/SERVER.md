<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 권위 서버 시제품(server/)의 구조, 프로토콜, 틱·되감기 설계, 입력 검증, 운영 지표, 브라우저 클라이언트를 붙이는 계획, 배포 계획(실행 환경 고르기·systemd·Caddy·Grafana Cloud·GitHub Actions·Durable Objects),
           서버가 판정하는 개인전, 프로세스 나누기 계획, 개발 PC 부하 측정, 브라우저 접속 모듈, 게임 화면에 붙인 서버 판정 개인전과 방마다 고르기(rollout),
           경기 결과 서명·보내기.
-->
# 권위 서버 시제품

지금 멀티플레이는 방장 브라우저가 판정한다(`docs/SECURITY.md` 2절). 그래서 방장 자신의 조작, 사칭, 사지 않은 무기 사용을 막지 못한다(같은 문서 5절).
`server/`는 이 판정을 서버로 옮기는 시제품이다. **클라이언트는 입력만 보내고, 서버가 30 Hz로 이동·사격·라운드를 판정해 상태를 보낸다.**
게임 규칙은 새로 쓰지 않고 브라우저가 쓰는 순수 모듈(`js/engine/physics.js`·`movement.js`·`player.js`, `js/game/match.js`, `js/weapons/*`)을 그대로 불러 쓴다.
방 규칙(`server/core/room.js`)은 네트워크와 타이머를 모르는 모듈이고, 이번에는 그 위에 VM용 Node WebSocket 어댑터(`server/node.js`, `server/node/`)만 얹었다. Cloudflare Durable Objects는 같은 방 규칙의 다른 어댑터로 붙인다(8.6절).

11-23부터 브라우저 게임 화면이 **개인전만** 이 서버에 붙을 수 있다(16절). 게임 서버 주소(`js/config.js` `gameServer.url`)가 비어 있으면 지금처럼 모든 방이 방장 판정이다(배포 값).
켜는 법·비율·끄는 스위치는 `docs/SERVER_ROLLOUT_SOP.md`. 가짜 클라이언트(`server/tools/fake-client.js`)도 실제 소켓으로 붙어 한 판을 끝까지 돈다.

| 측정(개발 PC, Windows, Node 24) | 값 |
|---|---|
| 3:3 한 판(가짜 클라이언트 6명, 한쪽 지연 30±10 ms, 2선승 짧은 라운드) | 12.7초·3라운드에 끝, 사격 69발 중 67발 명중, 버린 메시지 0, 건너뛴 틱 0 |
| 지연 40 ms 사수 vs 1초마다 방향을 바꾸며 걷는 적(30발) | 되감기 켬 **100%** 명중(평균 되감기 243 ms) / 끔 **7%** |
| 6명 방 하나의 틱 계산 시간 | 3초 창 평균 1.1~1.7 ms, 가장 긴 틱 8.2 ms (30 Hz 한 틱은 33 ms) |
| 6명 방 하나의 메시지 | 받기 초당 180개(입력 30 × 6명), 보내기 초당 240~270개, 내려보내는 양 약 100 KB/s(받는 사람당 약 17 KB/s) |

## 1. 실행

```bash
npm --prefix server ci
```

```bash
npm run server -- --port 8787
```

```bash
npm run server:bots -- --bots 6 --latency 30
```

`npm --prefix server ci`는 처음 한 번만 한다(의존성은 `ws` 하나). 방 주소는 `ws://127.0.0.1:8787/room/<방 id>`이고 방 id는 소문자·숫자 1~16자다.
`server:bots`는 떠 있는 서버에 가짜 클라이언트를 붙여 한 판을 끝까지 돌리고 점수·킬·명중률·평균 되감기를 출력한다. 데모에서는 라운드를 짧게 하면 빨리 끝난다.

```bash
npm run server -- --round-sec 30 --loadout-sec 1 --round-end-sec 1 --rounds-to-win 2 --stats-sec 5
```

| 옵션 | 기본 | 뜻 |
|---|---|---|
| `--port`, `PORT` | 8787 | 0이면 빈 포트 |
| `--host`, `HOST` | 0.0.0.0 | Caddy 뒤에서는 127.0.0.1 |
| `--hz` | 30 | 서버 틱 |
| `--room-size` | 6 | 방 정원 |
| `--max-rewind-ms` | 300 | 되감기 상한. 0이면 지연 보정 끔 |
| `--map`, `--mode`, `--ruleset` | arena, team, classic | 새 방의 기본값(방을 만드는 사람이 join의 opts로 바꿀 수 있다) |
| `--origins`, `ALLOWED_ORIGINS` | 없음 | 허용할 Origin 목록. 비우면 보지 않는다(개발) |
| `--trust-proxy` | 끔 | X-Forwarded-For를 접속 IP로 본다. 프록시 뒤에서만 |
| `--log-level`, `LOG_LEVEL` | info | trace~error, silent |
| `--stats-sec` | 60 | 통계 로그 간격(5절) |
| `--server-ratio`, `SERVER_ROOM_RATIO` | 0 | 새 방 중 서버 판정 비율 0~1. 0이면 브라우저가 서버 판정 방을 만들지 않는다(16절) |
| `--rollout-file`, `ROLLOUT_FILE` | 없음 | `{ "ratio": 0.1, "accepting": true }` 파일. 5초마다 다시 읽어 위 값 대신 쓴다(다시 띄우지 않고 비율·끄는 스위치를 바꾼다) |
| `GAME_RESULT_URL` | 없음 | 경기 결과를 보낼 주소(`…/v1/match-result`). 없으면 결과를 보내지 않는다(17절) |
| `GAME_RESULT_SECRET` | 없음 | 결과 서명 비밀 값(32글자 이상). 명령줄로는 받지 않는다 |
| `GAME_SERVER_ID` | `local` | 결과의 `serverId`(예: `ec2-a:1`) |

| HTTP | 내용 |
|---|---|
| `GET /room/<id>` (업그레이드) | 게임 WebSocket. 그 밖의 경로는 404 |
| `GET /healthz` | `{ ok, version, protocol, uptimeSec, hz, ticks, rooms, players, connections, window }`. window = 지난 통계 창(틱 시간·초당 메시지) |
| `GET /metrics` | Prometheus 텍스트(접속·방·사람 수, 틱 시간 히스토그램, 초당 메시지, 받은·버린·보낸 메시지, 끊은 이유) |
| `GET /rollout` | `{ ok, protocol, accepting, ratio, why }`. 브라우저가 방을 만들 때 읽는다(CORS `*`, 비밀 없음). why = `off`(끄는 스위치·비율 0) · `full`(방·접속이 상한의 90%) · `closing` |

**시험**은 두 갈래다. 방 규칙을 소켓 없이 직접 돌리는 시험(`tests/room.test.mjs`·`lagcomp.test.mjs`·`room-protocol.test.mjs`, 37개)은 `ws`가 필요 없어 기존 `npm test`(`npm run check`)에 들어 있다.
WebSocket으로 붙는 시험과 Node 어댑터 부품 시험(`server/test/*.test.mjs`, 25개, 약 25초)은 `npm run test:server`로 따로 돌린다.

## 2. 구조

```
server/
  core/                 플랫폼을 모르는 공통 방 로직. VM의 Node 어댑터와 Durable Objects가 같은 파일을 쓴다
    room.js             createRoom({ send }): join(playerId) · leave · input · tick · size. 틱 순서·판정·스냅샷
    actor.js            사람 하나: 입력 줄 → createLocalPlayer(이동) + createArsenal(무기), ack
    combat.js           펠릿 판정(traceShot)과 칼 판정(meleeTrace), 겨누기 도우미 aimAt
    lagcomp.js          위치 기록 링 버퍼 + 되감기 상한
    maps.js             js/maps + buildCollision으로 월드를 만들어 맵마다 한 번만 만든다. 서버 시험장 arena
    protocol.js         메시지 검사, 방 주소(/room/<id>), 스냅샷 줄 형식
    limits.js           토큰 버킷, 위반 점수
  node.js               VM용 실행 진입점(npm run server). 설정 → 어댑터, SIGINT·SIGTERM에 정리하고 종료
  node/                 VM용 Node 어댑터
    server.js           HTTP(/healthz·/metrics) + WebSocket, 신원(playerId)과 접속별 제한, 모든 방을 도는 고정 틱 루프, 통계
    config.js           기본값 표 + 명령줄·환경 변수 검사
    loop.js             밀려도 평균 빈도를 지키는 고정 간격 루프
    log.js              pino와 같은 형식의 JSON 줄 로그
    metrics.js          Prometheus 텍스트 지표
  tools/fake-client.js  가짜 클라이언트(지연 흉내, 보간, 조준 봇)
  tools/bots.js         떠 있는 서버에 가짜 클라이언트를 붙여 한 판 돌리기
  test/                 WebSocket 시험과 어댑터 부품 시험
  package.json          의존성 ws 8.23.1(정확히 고정, ws 자체는 런타임 의존성 없음). 사이트에는 여전히 npm 패키지가 없다
```

```
브라우저(나중) / 가짜 클라이언트
   │  WebSocket /room/<id>, 텍스트 JSON: join · input · pick · team · start
   ▼
node/server.js ── 업그레이드 검사(경로·Origin·접속 수·IP당) → 신원(playerId) → 메시지 검사(크기·속도·형식) → room.input
   │
   ▼  30 Hz 고정 틱(모든 방), 방마다 room.tick()
core/room.js ── actor.step(입력 하나) ──▶ createLocalPlayer.tick ×2 (1/60초)   ← js/engine/player.js, movement.js, physics.js
   │                                   └▶ arsenal.update ×2 → fire·melee·throw  ← js/weapons/logic.js
   │         fire → lagcomp(쏜 사람이 본 틱으로 되감기) → combat.resolveShot(traceShot) → match.claimHit
   │         수류탄 → grenade.js가 굴리고 터지면 explosionDamage → match.claimExplosion
   │         match.tick → 라운드 이벤트 → 스폰·얼림·로드아웃 적용                ← js/game/match.js, modes.js
   │         기록 → send(playerId, text): 스냅샷(틱마다) · 이벤트 · 점수판
   ▼
클라이언트: 스냅샷을 보간해 그린다(js/engine/interp.js SnapshotBuffer)
```

방 규칙의 모양(어댑터가 아는 전부):

```js
const room = createRoom({ send: (playerId, text) => socketOf(playerId).send(text), id, map, mode, ruleset });
room.join(playerId, { name, team });   // 신원은 어댑터가 정한다 → { ok, team } | { ok:false, code }
room.input(playerId, msg);             // protocol.decodeClient로 검사한 메시지
room.tick();                           // 1/hz초마다(틱 길이는 만들 때 고정)
room.leave(playerId);
room.size;
```

`send`가 받는 글자는 이미 JSON이다. 모두에게 같은 스냅샷 앞부분을 틱마다 한 번만 직렬화하려고 방이 직접 만든다.

### 그대로 불러 쓰는 브라우저 모듈

| 모듈 | 서버에서 하는 일 |
|---|---|
| `js/engine/player.js` `createLocalPlayer` | 이동 전부: 키 → moveQuake, 앉기·일어서기, 점프 버퍼, 발판·포털, 맵 밖 낙하. 카메라 없이 돈다 |
| `js/engine/movement.js`, `physics.js` | Quake식 가속·버니합, 충돌, `traceShot`·`raycastPlayers`·`lineOfSight` |
| `js/weapons/logic.js` `createArsenal` | 무기 상태 머신: 연사·점사·볼트·탄퍼짐·반동·재장전·교체·칼 선딜·수류탄 핀 |
| `js/weapons/grenade.js` | 수류탄 궤적(1/120초 고정 적분)과 폭발 피해(엄폐 확인) |
| `js/game/match.js`, `modes.js` | 라운드·점수·피해 계산·연사 검사·개인전 부활, 규칙별 허용 무기, 아군 통과 |
| `js/maps/index.js`, `collision.js` | 브라우저와 같은 맵 데이터·충돌체·스폰 |
| `js/engine/interp.js`, `js/game/protocol.js`의 `FLAG` | 각도 보간, 상태 비트(브라우저 상태 메시지와 같은 값) |

옮겨 적은 것은 칼 판정 `meleeTrace` 하나다. `js/game/world.js`가 three.js를 불러 node에서 import할 수 없어서다(7절에서 공용 모듈로 뺀다).
서버 이동이 브라우저와 같다는 것은 시험이 직접 확인한다: 같은 키를 1/60초 두 번씩 돌린 `createLocalPlayer`와 위치·속도가 1e-9까지 같다(걷기·점프·버니합·앉기).

## 3. 프로토콜 (버전 2)

접속은 WebSocket `/room/<방 id>`. 방 id를 주소가 정하므로 Durable Objects에서도 주소만으로 방 객체를 찾는다. 텍스트 프레임 하나에 JSON 객체 하나이고 `t`가 형식이다. 코드는 `server/core/protocol.js`.

### 클라이언트 → 서버

| t | 필드 | 뜻 |
|---|---|---|
| `join` | `v` 프로토콜, `name`(24자), `team?`, `opts?: { map, mode, ruleset, killTarget }`, `tokenHash?`, `ttl?` | 접속 뒤 한 번. ttl = 장착한 칭호 id(`js/account/titles.js`, 모르는 id는 칭호 없음). 서버는 'match' 메시지의 `ttl: { playerId: 칭호 id }` 칸(칭호를 단 사람이 없으면 칸 없음)과 좀비 방의 판 시뮬레이션(좀비 피해 보너스)·`zlobby` 명단에 싣는다. opts는 방을 처음 만들 때만 쓴다. killTarget은 개인전 목표 킬(5~20으로 자른다, 없으면 20). tokenHash = 기기 토큰의 SHA-256(소문자 hex 64자, 17절). 다른 사람에게 보내지 않는다 |
| `input` | `seq` 입력 번호, `keys` 누르고 있는 키, `press?` 새로 누른 키, `yaw`, `pitch`, `slot?` 무기 칸, `viewTick?` 그린 틱 | **입력 하나 = 서버 틱 하나(1/30초)** |
| `pick` | `weapon` 무기 id | 라운드 전 무기 선택(match.setLoadout이 규칙을 본다) |
| `team` | `team` | 대기실에서만 |
| `start` | | 방장(가장 먼저 들어온 사람)만. 경기가 끝난 뒤에는 새 판 |
| `respawn` | | 개인전 즉시 부활(죽어서 기다리는 동안 E). 서버가 `match.respawnNow`로 판정하고 횟수를 센다(12절) |

- `keys`(누르고 있는 키): 앞 1, 뒤 2, 왼쪽 4, 오른쪽 8, 점프 16, 앉기 32, 천천히 걷기 64, 사격 128, 조준 256.
  조준은 "지금 조준하고 싶다"는 뜻이다. 토글 설정은 클라이언트가 풀어서 보낸다.
- `press`(이번 입력 사이에 새로 누른 키): 점프 1, 사격 2, 조준 4, 재장전 8, 다음 무기 16, 이전 무기 32.
  한 입력(33 ms) 안에서 눌렀다 뗀 클릭도 놓치지 않으려고 누르고 있는 키와 따로 싣는다.
- `slot`: 이번에 숫자 키로 고른 칸(1~4), 없으면 0.
- `yaw`·`pitch`: 라디안. 서버가 yaw를 감고 pitch를 ±89°로 자른다.
- `viewTick`: 이 입력을 만들 때 다른 사람을 그린 서버 틱(소수). 되감기 기준이다(6절).

### 서버 → 클라이언트

| t | 필드 | 언제 |
|---|---|---|
| `welcome` | `playerId`(서버가 정한 신원), `team`, `room`, `hz`, `tick`, `map`, `mode`, `ruleset`, `killTarget`(개인전, 팀전은 null), `leader`, `maxRewindMs`, `row`(줄 칸 이름), `paid`(이 사람의 경기 포인트를 서버가 넣는가, 17절) | join 직후 |
| `snap` | `tick`, `players` 줄 배열, `me` 받는 사람만의 상태 | 틱마다 |
| `events` | `tick`, `events` 이벤트 배열 | 이벤트가 있던 틱 끝 |
| `match` | `tick`, `match`(match.snapshot()), `leader`, `ping`(사람별 왕복 ms) | 이벤트가 있을 때와 0.5초마다 |
| `error` | `code`, `message`, 버전이 다르면 `reload: true`·`server`·`client` | 끊기 직전 |

- 스냅샷 줄: `[id, x, y, z, yaw, pitch, flags, hp, weapon, ack]`. 위치 cm 정수, 각도 0.001 rad 정수,
  flags는 `js/game/protocol.js`의 `FLAG`(땅 1, 줌 2, 걷기 4, 생존 8, 재장전 16, 앉음 32). **ack = 서버가 그 사람의 입력 중 마지막으로 처리한 번호**.
- `me`: `ack`, `v` 속도(cm/s), `g` 땅, `mm` 이동 기억(착지 후·A/D 교체 후 시간, 마지막 A/D), `ws` 무기 상태, `am` [탄창, 예비(무제한 −1)], `rk` 반동(mrad), `sp` 이동 배율.
  다음 단계의 예측·보정이 쓴다.
- 이벤트: match.js 이벤트(join, leave, team, loadout, roundStart, phase, damage, kill, roundEnd, matchEnd, spawn) +
  서버 연출 이벤트 `fire {id, w, o 눈, h 탄착, hk 맞은 것, rw 되감은 틱}`, `swing`, `nade {gid, pos, vel, fuse}`, `boom {gid, pos}`, `leader {id}`.
  `reject`는 요청한 사람에게만 간다. 경기가 끝나면 사람마다 자기 보상 `reward {id, summary, reward, quick, cost}`가 그 사람에게만 간다(12절).
- 닫기 코드: 1001 서버 종료, 1008 위반 누적, 1009 프레임 너무 큼, 4001 방이 가득 참, 4002 프로토콜 버전, 4003 join 시간 초과, 4004 방 수 상한, 4005 입장 거절, 4006 받는 쪽이 못 따라옴, 4007 방 오류.

형식이 호환되지 않게 바뀌면 `PROTOCOL`을 올린다. 11-23에 `respawn`·`killTarget`·`reward`를 더하면서 2로 올렸다.

**버전 맞추기(접속할 때)**: 클라이언트는 join의 `v`에 자기 판을 싣는다. 서버 판과 다르면 서버는 방에 넣지 않고 아래 오류를 보낸 뒤 4002로 끊는다.

```json
{ "t": "error", "code": "bad_version", "message": "새로고침 필요", "reload": true, "server": 2, "client": 1 }
```

클라이언트는 `reload: true`를 보면 다시 붙지 말고 "새로고침 필요" 안내를 띄운다(배포 직후 옛 탭이 남아 있을 때). 모르는 `t`는 버린다(새 클라이언트가 옛 서버에 붙어도 바로 끊기지 않게).

## 4. 틱 설계

- **30 Hz, 입력 하나 = 틱 하나.** 이동은 그 입력으로 1/60초씩 두 번 돈다(`substeps` 2). 이동 수치(`MOVE`)는 브라우저 60 Hz 고정 틱에 맞춰 튜닝돼 있어서 점프 높이·버니합·마찰이 그대로 나온다. 무기 상태 머신도 같은 간격으로 두 번 돈다.
- **방 하나 = 한 줄로 도는 actor.** pick·team·start·respawn은 받는 즉시 처리하지 않고 방의 받은 줄(inbox)에 도착 순서대로 쌓았다가 다음 틱 처음에 그 순서로 꺼낸다. 이동 입력은 그 사람의 입력 줄로 바로 들어가 틱마다 하나씩 꺼낸다. 방끼리는 아무것도 나눠 쓰지 않고(맵 충돌체만 읽기 전용), 그래서 방을 CPU 코어마다 프로세스 하나씩 나눠도 규칙이 같다(13절). 받은 줄은 512개에서 오래된 것부터 버린다(`inboxDropped`).
- **틱 순서**: ⓪ 받은 줄 ① 사람마다 입력 하나(이동 → 무기, 사격은 그 자리에서 되감아 판정) ② 수류탄 ③ `match.tick` → 라운드 이벤트 적용 ④ 위치 기록 ⑤ 스냅샷·이벤트·점수판. 입장·퇴장·무기 선택처럼 틱 밖에서 생긴 일도 다음 틱 끝에 함께 나간다.
- **사람 처리 순서는 틱마다 한 칸씩 돈다.** 같은 틱에 서로 쏜 두 사람 중 늘 같은 사람이 먼저 맞히지 않게 한다(먼저 처리된 사람의 킬로 상대는 그 틱에 쏘지 못한다).
- **입력 줄**(`core/actor.js`)
  - 틱마다 정확히 한 걸음. 밀린 입력을 한 틱에 여러 개 처리하지 않으므로 시간을 당겨 빨리 달리는 조작(speed hack)이 통하지 않는다.
  - 줄이 비면(입력이 늦으면) 마지막 입력의 누르고 있는 키를 한 틱 더 쓴다. 새로 누름과 무기 칸은 되풀이하지 않고 시점도 그대로 둔다. ack는 늘지 않는다.
  - 줄이 4개(약 133 ms)를 넘으면 가장 오래된 입력의 이동은 버리고 새로 누름·무기 칸만 다음 입력에 합친다.
  - 번호가 이미 받은 것보다 크지 않으면 버린다(중복·순서 조작).
- **판정은 match.js가 확정한다.** 서버는 펠릿을 `traceShot`으로 따라가 잰 부위·거리·펠릿 수로 `match.claimHit`을 부르고, match가 피해 계산·연사 검사·규칙 검사를 한 번 더 한다. 브라우저 방장 판정과 같은 함수다.
- **루프**(`node/loop.js`): 다음 틱 시각을 1/30초씩 늘려 가며 잠든다. 늦게 깨면 밀린 틱을 최대 5개까지 몰아서 돌고, 그보다 밀리면 건너뛰고 경고 로그와 `skala_ticks_skipped_total`을 남긴다. 방 하나가 틱 중에 던지면 그 방만 4007로 닫고 다른 방은 계속 돈다.
- **보내는 양**: 앞부분(모두의 줄)은 틱마다 한 번만 직렬화하고 받는 사람마다 `me`만 덧붙인다. 측정값은 받는 사람 한 명당 틱마다 약 560 B(약 17 KB/s), 올리는 입력은 약 100 B × 30/s(3 KB/s).
  6명 방 하나는 약 0.8 Mbit/s, 한 시간에 약 360 MB, 한 달 내내 돌리면 약 260 GB다.

## 5. 운영: 로그와 지표

- **로그**: 표준 출력에 JSON 한 줄씩, pino와 같은 필드(`level`·`time`·`pid`·`hostname`·`msg`)에 사건의 필드를 붙인다.
  입장·퇴장 줄에는 `room`(방 id)·`player`(playerId)·`team`·`players`, 방 생성·종료 줄에는 맵·모드·규칙과 그 방의 사격·명중·평균 되감기가 있다. IP는 해시 앞자리(`by`)만 남긴다.
- **통계 창**(`--stats-sec`, 기본 60초)마다 두 종류의 줄을 낸다.
  - `server stats`: 방·사람·접속 수, 틱 시간 평균·최대(`tickMsAvg`·`tickMsMax`, 모든 방을 한 번 돈 시간), 초당 받은·보낸 메시지와 KB.
  - `room stats`: 방마다 `room`·`players`·`phase`·`tick`, 그 방의 틱 시간 평균·최대, 초당 받은·보낸 메시지와 KB, 평균 되감기.
  - 같은 값의 마지막 창이 `/healthz`의 `window`와 `/metrics`의 `skala_messages_in_per_second`·`skala_messages_out_per_second`·`skala_tick_max_ms`에도 실린다.
- **최근 값**(`/healthz`의 `live`, `/metrics` 게이지): 틱 하나(모든 방)의 계산 시간 최근 30초 p50·p95·최대(`skala_tick_ms{q="0.5"|"0.95"|"max"}`),
  최근 10초 초당 보낸 바이트와 한 사람당 값(`skala_bytes_out_per_second`·`skala_bytes_out_per_player_per_second`), 프로세스 CPU 최근 10초 평균(한 코어 = 100, `skala_process_cpu_percent`), 메모리(`skala_process_rss_bytes`·`skala_process_heap_used_bytes`).
  `server/node/rolling.js`가 계산한다. 부하 측정 명령(`npm run server:load`, 14절)이 이 값을 읽는다.
- **지표**(`/metrics`, Prometheus): 게이지 `skala_connections`·`skala_rooms`·`skala_players`, 히스토그램 `skala_tick_duration_ms`, 카운터 받은 메시지(형식별)·버린 메시지(이유별)·보낸 메시지·바이트·거절한 업그레이드(이유별)·끊은 접속(이유별)·방 오류·건너뛴 틱.
  초당 값은 카운터에 `rate()`를 쓰는 것이 정확하고, 게이지는 수집기 없이 보는 용도다.
- 방·사람 id는 지표 라벨로 달지 않는다(시계열이 사람 수만큼 늘어난다). 방별 값은 로그로 보고 Grafana에서 JSON 필드로 거른다.

## 6. 지연 보정(되감기)

쏜 사람은 다른 사람을 **과거의 자리**에서 본다. 스냅샷이 오는 데 한쪽 지연만큼 걸리고, 끊김 없이 그리려고 받은 스냅샷 사이를 100 ms 늦게 보간하기 때문이다.
그 화면에서 정확히 겨눴는데 서버가 지금 자리로 판정하면 빗나간다(시험: 걷는 적을 7%만 맞힌다).

```
서버 틱:   … k-8 … k-2  k-1  k   ← 지금 처리 중(입력이 도착한 틱)
기록:      틱이 끝날 때마다 사람 자리(발 위치·yaw·앉음·생존)를 남긴다. 기록 k = 스냅샷 k
클라이언트: 받은 최신 스냅샷 k' + 받은 뒤 흐른 시간 − 100 ms 를 그린다 → 그 값을 viewTick(소수 틱)으로 입력에 싣는다
서버:      viewTick을 [지금 − 상한, 가장 최근 기록] 안으로 자르고, 그 틱 앞뒤 두 기록을 같은 비율로 섞어 그 화면을 다시 만든다
```

- **되감는 것은 맞는 사람뿐이다.** 쏜 사람의 눈은 지금 서버 자리다(그 사람 자신의 입력은 이미 반영돼 있다).
- 섞을 때 한 틱 사이에 4 m 넘게 옮겼으면(스폰·포털) 섞지 않고 가까운 쪽을 쓴다. 두 기록 모두에서 살아 있어야 하고, **지금도 살아 있어야** 맞는다(되감은 화면에서는 살아 있어도 그 사이에 다른 사람에게 죽었으면 끝).
- 팀전은 되감은 목록에서 아군을 뺀다(총알이 아군 몸을 통과한다, `modes.shotTargets`). 칼도 같은 방법으로 되감는다. 수류탄은 서버가 굴리는 물체라 지금 자리로 계산한다.
- **상한 300 ms(9틱)**: 왕복 지연 150 ms까지는 끝까지 보정한다(150 + 보간 100 + 입력 줄 약 50). 그보다 지연이 큰 사람이나 지난 화면을 우기는 조작은 상한까지만 되감는다. 상한이 클수록 맞는 사람은 엄폐한 뒤에 맞는다("벽 뒤에서 맞았다"). 시험 기준 평균 되감기는 지연 30~40 ms에서 약 220~240 ms다.
- 시험(`tests/lagcomp.test.mjs`): 6틱 전 화면을 겨누고 viewTick을 실으면 맞고 되감은 양이 정확히 7틱이다. 같은 조준에 viewTick이 없으면, 상한 너머(15틱 전)를 우기면, 되감기를 끄면 빗나간다.
  끝에서 끝까지(`server/test/match.test.mjs`): 지연 40 ms 사수가 걷는 적을 쏘면 켬 100% / 끔 7%.

## 7. 입력 검증과 남용 막이

| 막는 것 | 방법 | 어기면 |
|---|---|---|
| 큰 프레임 | `maxPayload` 4 KB(ws가 읽기 전에 막는다) | 1009로 끊김 |
| 큰 메시지 | 512 B 초과 | 버림 + 위반 2점 |
| 과속 | 토큰 버킷 초당 60개, 순간 90개 | 버림 + 1점 |
| 깨진 JSON·잘못된 필드·바이너리·join 전 메시지 | `decodeClient` 형식별 검사(숫자 범위, 각도, 비트, 이름) | 버림 + 1점 |
| 모르는 형식 | `t`가 표에 없음(`toString` 같은 이름도) | 버림 + 0.25점 |
| 위반 누적 | 점수는 초당 1점씩 준다 | 20점이면 1008로 끊김 |
| 사칭 | 신원(playerId)은 어댑터가 정하고, 메시지의 주인은 그 소켓이다. 클라이언트가 보낸 id는 쓰지 않는다 | — |
| 정원 | 방 6명, 방 50개, 접속 300개, IP당 접속 32개(한 공인 IP 뒤의 교실·사무실을 생각해 넉넉히) | 4001·4004·503·429 |
| 방 채우기 | 한 IP가 만든 열린 방 4개까지(1인 방으로 방 수 상한을 채우지 못하게) | 4004 `too_many_rooms` |
| 깨진 요청 대상 | `http://[` 같은 대상은 URL로 읽지 못해도 던지지 않는다 | 400 |
| 말 없는 접속 | join 5초. ping 5초마다, ping 뒤 4초 안에 pong이 없으면 | 4003, 끊김 |
| 느린 받는 쪽 | 보낼 데이터가 256 KB 넘게 쌓임 | 4006 |
| 다른 사이트 | Origin 허용 목록(운영). Origin이 없는 요청(봇·부하 시험 같은 브라우저 밖 프로그램)은 통과한다. 그런 프로그램은 어차피 값을 꾸밀 수 있어 Origin은 인증이 아니다 | 403 |

이름은 제어 문자와 글자 방향을 뒤집는 문자를 지우고 코드 포인트 단위로 24자에서 자른다. 로그에는 IP 원문 대신 프로세스마다 다른 소금을 친 해시 앞 12자만 남긴다(`docs/SECURITY.md` 1절과 같은 원칙).

**`docs/SECURITY.md` 5절의 한계와 이 서버**

1. 방장 자신의 조작 → **해결**. 판정하는 브라우저가 없다.
2. 사칭 → **해결**(신원은 서버가 정한다). 끊긴 뒤 다시 들어오는 사람을 같은 사람으로 알아보는 일은 계정 인증이 필요하다(8절).
3. 정보 치트(벽 투시) → **아직**. 모두의 자리를 모두에게 보낸다. 받는 사람마다 `me`를 따로 붙이는 구조라, 보이지 않는 사람을 줄에서 빼는 시야 걸러내기를 같은 자리에 넣을 수 있다.
4. 사지 않은 무기 → **절반**. 규칙이 허용하는 무기만 고를 수 있고 무기 상태 머신이 서버에 있다. 계정이 그 무기를 가졌는지는 서버가 계정 DB를 읽어야 안다(8절).
5. 한도 안의 농사 → **다음 단계**. 경기 결과를 서버가 알므로 서버가 포인트·전적을 기록하면 클라이언트 계산을 믿지 않아도 된다.

## 8. 브라우저 클라이언트를 붙이는 계획 (다음 단계)

1. **전송**: 접속 모듈은 `js/net/gameserver.js`로 만들었다(15절). 주소에 `?server=1`이 있거나 `transport: 'server'`일 때만 쓴다. 서버 주소는 `js/config.js`에 두고, `index.html` CSP의 `connect-src`와 `tests/web-security.test.mjs`도 함께 고친다. 기존 Supabase 경로는 남겨 두 방식을 같은 조건으로 비교한다.
2. **입력**: 60 Hz 고정 틱 두 번마다 입력 하나를 보낸다(서버 substeps 2와 같다). 누르고 있는 키, 새로 누른 키, 시점, 입력 번호, 그린 틱(viewTick)을 싣는다.
3. **예측(prediction)**: 내 플레이어는 지금처럼 `createLocalPlayer`로 바로 움직인다. 보낸 입력은 번호와 함께 보관한다.
4. **보정(reconciliation)**: 스냅샷이 오면 내 줄의 서버 상태(위치, `me`의 속도·땅·이동 기억)로 되돌리고 ack보다 뒤의 입력을 다시 돌린다. 차이가 작으면 화면 위치만 몇 프레임에 걸쳐 따라가고, 크면(포털·밀침) 바로 옮긴다.
   정확히 맞추려면 `player.js` 안쪽 변수(점프 버퍼, 앉은 채 점프 뒤 유지, 발판 대기 시간)를 꺼내고 넣는 함수가 필요하다. 그 값을 `me`에 더한다.
5. **원격 플레이어**: 지금의 100 ms 보간(`js/game/interp.js`, `SnapshotBuffer`)을 서버 틱 시각으로 그대로 쓰고, 그린 틱을 viewTick으로 보낸다.
6. **사격**: 총구 불꽃·탄 자국·반동은 바로 보여 주되(예측), 히트마커와 피해는 서버의 `damage`·`kill` 이벤트로만 표시한다. 탄퍼짐 난수는 서버 것이 정답이므로 화면의 탄 자국은 연출이다. 탄약·재장전은 `me.am`·`me.ws`로 맞춘다.
7. **방장 경로 끄기**: 서버 모드에서는 `session.js`의 방장 판정(createMatch·anticheat·강퇴)을 쓰지 않고 서버 이벤트를 화면에 그대로 쓴다.
8. **공용화**: `meleeTrace`를 `js/game/melee.js` 같은 순수 모듈로 빼 브라우저와 서버가 한 파일을 쓴다.
9. **계정 연결**: join에 기기 토큰을 실어(WSS 안에서만) 서버가 Supabase에서 계정을 확인하고 가진 무기를 읽는다. 경기가 끝나면 서버가 결과를 기록한다(경기 id로 한 번만). Supabase 비밀 키는 서버에만 둔다.

## 9. 배포 계획

### 9.1 어디에 띄우나

이 서버는 상시 떠 있는 Node 프로세스 하나다(`ws`는 순수 JS라 x86·ARM 어디서나 빌드할 것이 없다). 아래 9.2~9.5는 어느 리눅스 VM에서나 같다.
가격과 한도는 2026-11 조사 기준이라 가입할 때 다시 확인한다.

| 길 | 비용 | 메모 |
|---|---|---|
| Cloudflare Durable Objects | 무료(요청 하루 10만) | 무료로 시작하기 가장 좋다. 같은 `core/room.js`에 DO 어댑터를 얹는다(9.6) |
| 네이버클라우드 Micro | 결제 정보 등록일부터 1년 무료, 그 뒤 자동 과금 | 1인 1대, 한국 거주자, 성능 보장 없음. 공인 IP는 계속 과금(월 약 6천 원), 아웃바운드 월 20 GB 무료 |
| AWS 무료 플랜 | 크레딧 최대 $200, 6개월 | 6개월 뒤 계정이 닫힌다. 이어서 쓰려면 아래 Lightsail |
| AWS Lightsail 서울 | 월 $5 | 고정 IP·방화벽이 붙어 가장 단순하다. RAM 0.5 GB라 스왑을 잡는다 |

- **나가는 양**: 6명 방 하나가 한 시간 경기하면 약 360 MB를 내려보낸다(4절). 하루 한 시간씩 한 달이면 약 11 GB라 무료 아웃바운드가 작은 VM에서도 데모는 충분하다. 하루 종일 여는 서버라면 아웃바운드 요금을 먼저 본다.
- **OS**: Ubuntu 24.04. Node는 24 LTS(Node 20은 2026-04에 지원이 끝났다).
- **방화벽**: 클라우드 방화벽(네이버클라우드 ACG, AWS 보안 그룹·Lightsail 방화벽)에서 80·443만 열고 22는 내 IP로 좁힌다. 인스턴스 안의 방화벽 규칙도 함께 본다. 서버는 `--host 127.0.0.1`로 띄워 8787을 밖에 열지 않는다.
- **배치**: `/opt/skala/releases/<커밋>`에 `js/`와 `server/`만 둔다(서버가 `../js/`를 불러 쓴다). `npm --prefix server ci --omit=dev` 뒤 `/opt/skala/current`를 그 릴리스로 가리키게 한다. 로그인할 수 없는 `skala` 사용자로 돈다. Docker로 묶을 때도 빌드 기준은 저장소 루트다(`js/`가 함께 들어가야 한다).

### 9.2 systemd

`/etc/systemd/system/skala-server.service`

```ini
[Unit]
Description=Warhop 권위 서버
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=skala
Group=skala
WorkingDirectory=/opt/skala/current
ExecStart=/usr/bin/node server/node.js --host 127.0.0.1 --port 8787 --trust-proxy --origins https://jungmk0720.github.io
Environment=NODE_ENV=production
Environment=LOG_LEVEL=info
Restart=on-failure
RestartSec=2
TimeoutStopSec=10
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
LockPersonality=true
MemoryMax=512M
LimitNOFILE=4096

[Install]
WantedBy=multi-user.target
```

- SIGTERM을 받으면 모든 접속에 `server_shutdown`(1001)을 보내고 닫는다. 처리하지 못한 예외는 fatal 로그를 남기고 끝내고, systemd가 2초 뒤 다시 띄운다.
- 로그는 표준 출력 → journald. 보기: `journalctl -u skala-server -o cat | jq`.

### 9.3 Caddy로 WSS

브라우저는 HTTPS 페이지(GitHub Pages)에서 `ws://`에 붙지 못하므로 TLS가 필요하다. Caddy는 인증서를 자동으로 받고 갱신하며 WebSocket 업그레이드를 그대로 넘긴다.
도메인이 없으면 DuckDNS 같은 무료 하위 도메인을 VM 공인 IP에 연결한다.

`/etc/caddy/Caddyfile`

```
game.example.com {
	@room path /room/*
	reverse_proxy @room 127.0.0.1:8787
	handle /healthz {
		reverse_proxy 127.0.0.1:8787
	}
	respond 404
}
```

- `/metrics`는 밖에 내보내지 않는다(같은 VM의 수집기만 127.0.0.1로 읽는다).
- Caddy가 X-Forwarded-For를 붙이므로 서버는 `--trust-proxy`로 IP당 제한을 진짜 접속 IP에 건다. 프록시 없이 직접 받을 때는 켜지 않는다(누구나 헤더를 꾸밀 수 있다).
- 운영 Origin은 `https://jungmk0720.github.io`만 허용한다. 쿠키를 쓰지 않아 교차 사이트 WebSocket 탈취 위험은 작지만, 다른 사이트의 페이지가 이 서버를 끌어다 쓰는 것을 막는다.

### 9.4 로그와 지표: Grafana Cloud 무료

- 로그는 이미 pino와 같은 JSON 한 줄이다. VM에 Grafana Alloy를 두고 journald에서 읽어 Grafana Cloud Logs(Loki)로 보낸다. 무료 등급은 월 50 GB · 14일 보관이고, 이 서버의 info 로그는 입장·퇴장·방 생성·종료와 1분마다의 통계 줄이라 하루 몇 MB 수준이다.
- 지표는 Alloy가 `127.0.0.1:8787/metrics`를 긁어 Grafana Cloud Metrics로 보낸다. 시계열은 50개 안팎이다.
- 라벨은 서비스·수준 정도만 단다. 방·사람 id는 JSON 필드로 두고 검색한다.
- 대시보드: 틱 시간 99퍼센타일(`histogram_quantile(0.99, rate(skala_tick_duration_ms_bucket[5m]))`), 방·사람 수, 초당 메시지, 이유별 버린 메시지·끊은 접속, 건너뛴 틱. 경보: 틱 99퍼센타일 > 20 ms, 건너뛴 틱 > 0, `/healthz` 실패.

```
loki.source.journal "skala" {
  matches    = "_SYSTEMD_UNIT=skala-server.service"
  forward_to = [loki.process.skala.receiver]
}
loki.process "skala" {
  stage.json {
    expressions = { level = "level" }
  }
  stage.labels {
    values = { level = "" }
  }
  forward_to = [loki.write.cloud.receiver]
}
loki.write "cloud" {
  endpoint {
    url = sys.env("LOKI_URL")
    basic_auth {
      username = sys.env("LOKI_USER")
      password = sys.env("GRAFANA_TOKEN")
    }
  }
}
prometheus.scrape "skala" {
  targets    = [{ "__address__" = "127.0.0.1:8787" }]
  forward_to = [prometheus.remote_write.cloud.receiver]
}
prometheus.remote_write "cloud" {
  endpoint {
    url = sys.env("PROM_URL")
    basic_auth {
      username = sys.env("PROM_USER")
      password = sys.env("GRAFANA_TOKEN")
    }
  }
}
```

### 9.5 GitHub Actions 배포

1. **CI**(모든 푸시·PR): Node 24 → `npm run check`(방 규칙 시험이 여기 들어 있다) → `npm --prefix server ci` → `npm run test:server`.
2. **배포**(`main`에 `server/**` 또는 `js/**`가 바뀌어 CI가 통과했을 때): SSH로 VM에 붙어 새 릴리스 폴더에 올리고 `npm ci --omit=dev` → `current` 링크를 바꾸고 `systemctl restart` → `/healthz`가 200이 아니면 이전 릴리스로 되돌린다.
3. **비밀**: `DEPLOY_HOST`, `DEPLOY_USER`(배포 전용 사용자), `DEPLOY_KEY`(ed25519, 이 VM 전용), `DEPLOY_KNOWN_HOSTS`(서버 키를 고정해 중간자 공격을 막는다). 배포 사용자의 sudo는 `systemctl restart skala-server` 하나만 허락한다. 외부 액션은 커밋 SHA로 고정한다.
4. **진행 중인 경기**: 재시작하면 판이 끊긴다. 처음에는 `/healthz`의 `players`가 0일 때만 재시작하고, 다음 단계에서 새 방을 받지 않고 진행 중인 판이 끝나기를 기다리는 배수(drain)를 더한다.

```yaml
name: server
on:
  push:
    branches: [main]
  pull_request:
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm run check
      - run: npm --prefix server ci
      - run: npm run test:server
  deploy:
    needs: test
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    runs-on: ubuntu-latest
    concurrency: deploy-server
    steps:
      - uses: actions/checkout@v4
      - name: 올리고 재시작
        env:
          KEY: ${{ secrets.DEPLOY_KEY }}
          HOSTS: ${{ secrets.DEPLOY_KNOWN_HOSTS }}
          TARGET: ${{ secrets.DEPLOY_USER }}@${{ secrets.DEPLOY_HOST }}
        run: |
          install -m 600 /dev/null ~/.ssh_key && printf '%s\n' "$KEY" > ~/.ssh_key
          printf '%s\n' "$HOSTS" > ~/known_hosts
          SSH="ssh -i ~/.ssh_key -o UserKnownHostsFile=~/known_hosts"
          REL=/opt/skala/releases/${GITHUB_SHA}
          tar czf - --exclude=server/node_modules js server | $SSH "$TARGET" "mkdir -p $REL && tar xzf - -C $REL"
          $SSH "$TARGET" "cd $REL && npm --prefix server ci --omit=dev && /opt/skala/bin/switch.sh $REL"
```

`switch.sh`(VM에 둔다)는 `current`를 새 릴리스로 바꾸고 재시작한 뒤 `/healthz`를 몇 번 확인하고, 실패하면 이전 릴리스로 되돌려 다시 시작한다.
워크플로 파일을 저장소에 넣을 때는 `.yml`에도 `# Date: 06NOV2026` 머리말이 필요하다(`tools/check-headers.mjs`).

### 9.6 Durable Objects로 옮길 때 달라지는 점

DO 어댑터는 `server-do/`처럼 따로 두고(Worker 템플릿의 `src/index.js`가 Node 어댑터와 섞이지 않게), `core/room.js`는 그대로 불러 쓴다.

| | VM의 Node 어댑터(지금) | Durable Objects |
|---|---|---|
| 방 | 프로세스 하나에 방 여러 개 | 방 하나 = 객체 하나. Worker가 `/room/<id>`의 id로 객체를 찾는다 |
| 틱 | `node/loop.js`가 모든 방을 30 Hz로 돈다 | 객체 안의 루프. 타이머가 도는 동안 객체가 깨어 있어 실행 시간이 과금되므로 방이 비면 멈춘다 |
| 요청 한도 | 없음 | 무료 하루 10만 요청. 들어오는 WebSocket 메시지 20개 = 요청 1개, 서버가 보내는 메시지는 무료. 6명 방은 입력만 초당 180개 = 요청 9개라 하루 약 3시간 돈다 |
| 실행 시간 | 없음 | 무료 하루 13,000 GB-s. 경기 중인 객체 하나를 128 MB로 계산해 하루 약 28시간분 |
| CPU | 6명 방 틱 평균 1.1~1.7 ms, 가장 긴 틱 8.2 ms(이 PC) | 무료 플랜은 호출당 10 ms일 가능성이 높다. 가장 긴 틱이 한도에 가까우므로 실제 객체에서 먼저 재고, 넘으면 Workers Paid로 올린다 |
| 로그 | journald → Alloy → Grafana Cloud(14일) | Workers Logs 무료는 하루 20만 건·3일 보관(2026-12부터 하루 0.5 GB·7일로 바뀐다는 공지). 오래 남길 통계는 객체가 1분마다 묶어 바깥(Grafana Cloud 등)으로 `fetch`해 보낸다 |
| 지표 | Alloy가 `/metrics`를 긁는다 | 긁을 곳이 없다. 같은 통계 창 값을 로그 줄로 밀어 보낸다 |
| 연결 관리 | `node/server.js`(제한·ping·Origin) | Worker가 경로·Origin을 보고, 객체가 `limits.js`·`protocol.js`를 그대로 써서 같은 검사를 한다 |

## 10. 설계 결정

| 결정 | 이유 | 대가 |
|---|---|---|
| WebSocket(TCP) | 모든 브라우저가 지원하고 Caddy·Grafana로 운영하기 쉽다 | 패킷 하나가 늦으면 뒤가 줄줄이 늦는다. 입력 줄(4개)과 되풀이로 흡수하고, 나중에 WebTransport(UDP 계열)를 볼 수 있다 |
| JSON 텍스트 | 사람이 읽고 로그·시험으로 확인하기 쉽다 | 이진보다 크다(받는 사람당 17 KB/s). 필요하면 줄을 이진으로 바꾼다 |
| 30 Hz + 이동 두 번 | 서버 CPU·대역폭은 60 Hz의 절반, 이동 튜닝은 그대로 | 입력 반응은 33 ms 단위. 예측이 붙으면 체감하지 않는다 |
| 틱마다 입력 정확히 하나 | 시간 조작(speed hack)을 구조로 막는다 | 끊겼던 입력은 되풀이로 메운다. 예측과 조금 어긋나면 보정이 고친다 |
| viewTick을 믿되 300 ms에서 자른다 | 클라이언트가 그린 그 순간을 정확히 다시 만든다(지연 추정이 필요 없다) | 상한 안에서는 지난 화면을 우길 수 있다. 다음 단계에서 왕복 지연과 맞는지 함께 본다 |
| 방 규칙은 send만 안다 | 시험에서 직접 돌리고, 같은 방을 Durable Objects 같은 다른 실행 환경에 얹을 수 있다 | 연결 관리(제한·ping)는 어댑터마다 따로 있다 |
| 방 id는 주소에 | DO는 첫 메시지 전에 주소만 보고 객체를 골라야 한다 | 방을 바꾸려면 다시 접속한다 |
| 맵 월드를 방끼리 나눠 씀 | 충돌체는 바뀌지 않고 node는 한 스레드다 | 맵을 부수는 기능이 생기면 방마다 따로 만든다 |

## 11. 알려진 한계와 다음 단계

- 화면에는 **개인전만** 붙였다(16절). 팀전·폭파 미션·좀비는 서버 판정이 없다(방장 판정 그대로).
- 내 위치는 간단한 보정만 한다(입력을 다시 돌리지 않는다, 16절). 원격 사람의 보조무기·칼·이모트·캐릭터 장비는 서버가 모른다(서버 actor는 기본 장비 + 고른 주무기).
- 다시 들어오기가 없다. 끊기면 새 사람이고 그 사람의 기록은 match에 접속 끊김으로 남는다.
- 인증이 없다. 이름은 아무거나 쓸 수 있다(계정 연결은 8절 9).
- 시야 걸러내기가 없어 벽 투시를 막지 못한다.
- 총 버리기·줍기, 이모트, 채팅은 아직 서버에 없다(모르는 형식이라 버린다).
- 방 하나는 프로세스 하나 안에 있다. 사람이 많아지면 방을 여러 프로세스(또는 VM)에 나누고 방을 찾아 주는 로비가 필요하다.
- 부하는 개발 PC에서만 쟀다(14절). EC2 서울에서 같은 명령으로 다시 재야 VM 한 대가 받을 방 수를 정할 수 있다.
- 포인트는 서버가 서명한 결과로 넣는다(17절). 입장표(그 해시의 주인임을 증명)는 없다. 남의 해시를 적으면 그 사람이 포인트를 받을 뿐이다(MATCH_RESULT_CONTRACT 1절).
- 서버가 꺼지면 그때 하던 경기는 무효다(결과가 나가지 않는다). 다시 붙기(reconnect)도 없다.

## 12. 서버가 판정하는 개인전 (11-23)

규칙은 브라우저와 같은 모듈을 쓴다. 새로 쓴 규칙은 없다.

| 규칙 | 어디서 | 서버에서 |
|---|---|---|
| 목표 킬 5~20(기본 20), 5분, 부활 3초, 부활 무적 1.5초, 처음 무기 선택 5초 | `js/game/match.js`(mode 'ffa'), `js/game/modes.js` `FFA_KILLS` | 방을 처음 만든 사람의 `join.opts.killTarget`을 `parseKillTarget`으로 자른다. 개인전 방 정원은 16명(`--ffa-room-size`) |
| 스폰: 살아 있는 사람과 먼 곳 상위 3곳 중 무작위 | `match.js` + `getPositions` | 방이 사람들의 지금 발 위치를 넘긴다 |
| 즉시 부활(E): 부활까지 0.5초 넘게 남았을 때만, 값 = 킬 보상 한 번(10 P) | `match.respawnNow`, `account/economy.js` `quickRespawnCost` | `respawn` 메시지 → `respawnNow`. instant spawn이 나오면 그 사람의 횟수를 센다. 거절(`not_waiting`·`too_late`·`not_ffa`)은 그 사람에게만 |
| 보상: 킬 10 · 헤드샷 5 · 승리 60 × 목표 킬/20 · 완주 20, 즉시 부활 값은 뺀다 | `economy.matchReward`·`withQuickRespawns`, `js/game/rules/summary.js` `matchSummary` | 경기 끝에 사람마다 `reward { id, summary, reward, quick, cost }`를 그 사람에게만 보낸다(`server/core/rewards.js`) |

- `matchSummary`는 원래 `js/game/session.js` 안에 있었다. 화면·네트워크와 얽힌 파일이라 서버가 부를 수 없어서 순수 모듈 `js/game/rules/summary.js`로 옮겼고, `session.js`는 같은 함수를 다시 내보낸다(브라우저 동작은 그대로. `tests/room-ffa.test.mjs`가 같은 함수인지 본다).
- **포인트는 서버가 서명한 결과로 넣는다**(17절). join의 `tokenHash`로 사람을 잇고, 경기 끝에 같은 보상 값으로 결과를 만들어 API Worker로 보낸다. 그런 사람(`welcome.paid`, `reward.server`)의 브라우저는 `recordMatch(summary, { serverJudged: true })`로 전적만 쌓고 포인트는 더하지 않는다.
- 시험: 소켓 없이 `tests/room-ffa.test.mjs`(목표 킬 자르기, 즉시 부활과 거절, 보상 숫자, 받은 줄 순서), 소켓으로 `server/test/ffa.test.mjs`(가짜 클라이언트 넷이 5킬 방을 끝까지, 둘은 죽으면 바로 E).

## 13. 프로세스 나누기 (계획)

방 하나는 actor 하나이고 방끼리 나눠 쓰는 것이 없으므로, **CPU 코어마다 Node 프로세스 하나**를 띄우고 방 id로 프로세스를 고르면 된다.

- 가장 단순한 길: 프로세스마다 포트를 달리 띄우고(`--port 8801`, `8802`, …), Caddy가 `/room/<id>`의 id 해시로 포트를 고른다. 같은 방 id는 늘 같은 프로세스로 간다.
- 이번에는 하지 않았다. 14절 측정으로는 개발 PC에서 한 프로세스로 8인방 8개(64명)가 틱 예산(33 ms)의 4분의 1쯤(p95 8.7 ms)만 쓴다. EC2에서 다시 재고 모자랄 때 나눈다.

## 14. 측정 (2026-11-23, 개발 PC)

> **EC2가 아니다.** 개발 PC(Windows 11, Intel Core Ultra 5 125H 18스레드, 메모리 16 GB, Node 24.15)에서 서버 하나와 가짜 클라이언트를 **같은 PC**에서 돌렸다.
> 가짜 클라이언트도 CPU를 나눠 쓰고, 네트워크는 루프백(지연은 가짜 클라이언트가 한쪽 30±10 ms를 넣는다)이다. EC2 서울(작은 VM, vCPU 1~2)에서는 숫자가 더 나쁠 수 있다. 같은 명령으로 다시 잰다.

재는 법:

```bash
npm run server -- --port 8790 --host 127.0.0.1 --max-per-ip 1000 --max-rooms-per-ip 100 --max-rooms 100 --log-level warn
npm run server:load -- --url ws://127.0.0.1:8790 --rooms 4 --bots 8 --seconds 180 --json
```

- 방마다 개인전(arena 맵, 목표 킬 20), 가짜 클라이언트 8명이 싸우고 죽으면 바로 E(즉시 부활)를 보낸다. 경기가 끝나면 방장이 다시 시작한다.
- 5초마다 서버의 `/healthz`를 읽는다. 앞 10초는 데우기로 뺐다. 틱 p50은 표본 평균, p95·최대는 가장 나쁜 30초 창, CPU는 10초 평균(한 코어 = 100%).
- 네 번 모두 같은 서버 프로세스를 이어서 썼다(RSS가 차례로 커진 것은 그 때문일 수 있다. 오래 돌릴 때 메모리가 계속 크는지는 따로 봐야 한다).

| 방 × 사람 | 시간 | 틱 p50 | 틱 p95 | 틱 최대 | CPU 평균 / 최대 | RSS 최대 | 보낸 양(전체) | 1인당 보낸 양 | 킬 |
|---|---|---|---|---|---|---|---|---|---|
| 1 × 8 (8명) | 180초 | 0.82 ms | 2.52 ms | 5.3 ms | 5.0% / 12.1% | 105 MB | 219 KB/s | 27.4 KB/s | 430 |
| 4 × 8 (32명) | 180초 | 2.82 ms | 6.36 ms | 17.5 ms | 12.5% / 22.2% | 212 MB | 916 KB/s | 28.6 KB/s | 1792 |
| 8 × 8 (64명) | 180초 | 5.06 ms | 8.65 ms | 16.1 ms | 22.5% / 38.5% | 210 MB | 1806 KB/s | 28.2 KB/s | 3600 |

(4 × 8은 두 번 쟀다. 첫 번째는 측정 중에 시험을 함께 돌려 버렸고 p50 2.88 · p95 5.35 · 최대 14.5 ms로 비슷했다. 표는 두 번째 값.)

읽는 법:

- 세 번 모두 건너뛴 틱 0, 서버가 끊은 접속 0, 방 오류 0.
- 틱 시간은 방 수에 거의 비례한다(8인방 하나에 약 0.6~0.7 ms). 30 Hz 한 틱은 33 ms라, 이 PC의 한 코어로는 단순 계산상 8인방 40개 안팎이 상한이다. 실제로는 직렬화·전송(아래)과 GC 때문에 그보다 낮게 잡는다.
- **대역폭이 먼저 문제다.** 1인당 약 28 KB/s(약 230 kbit/s)를 내려보낸다. 8인방 하나에 약 1.8 Mbit/s, 64명이면 약 15 Mbit/s, 한 달 내내 돌리면 64명 기준 약 4.7 TB다. EC2 데이터 전송 비용을 생각하면 줄이는 일이 CPU보다 먼저다:
  스냅샷 간격 늘리기(`--snapshot-every 2`면 15 Hz. 명령줄 값은 넣었고, 클라이언트 보간이 그 간격을 견디는지는 아직 재지 않았다), 바뀐 칸만 보내기(델타), 줄을 이진으로.
- 메모리는 프로세스 하나 100~210 MB. 1 GB VM에서도 여유가 있다.
- 시험 삼아 `--snapshot-every 2`(15 Hz)로 1 × 8을 90초 쟀더니 1인당 **20.1 KB/s**(27.4에서 약 27% 줄었다, 틱 p95 2.53 ms). 반이 되지 않은 것은 스냅샷 말고도 사격 연출 이벤트(`fire`, 한 발마다 모두에게)와 0.5초마다의 점수판(`match`)이 크기 때문이다. 다음에 줄일 곳은 점수판을 바뀔 때만 보내기, `fire` 이벤트를 짧은 배열로 바꾸기다.

## 15. 브라우저 접속 모듈 (`js/net/gameserver.js`, 꺼져 있음)

- **켜는 조건**: 화면은 16절의 방마다 고르기(`js/net/rollout.js`)를 쓴다. `gameServerUrl()`(transport `'server'` 또는 `?server=1`일 때만)은 시험·진단용으로 남겼다. 지금 배포 값은 `transport: 'relay'`, `gameServer.url: ''`이라 **실제 게임은 바뀌지 않는다**(`tests/gameserver-client.test.mjs`·`server/test/session-server.test.mjs`가 확인).
- `transport: 'server'`일 때도 로비·방 목록·채팅은 중계 서버로 오간다(`js/net/index.js`가 'relay'로 다룬다). 경기 판정만 게임 서버가 한다.
- 하는 일: 접속 → join(`v` = `PROTOCOL`) → welcome까지 기다림. 입력(`sendInput`, seq는 모듈이 붙인다)·`pick`·`team`·`start`·`respawn` 보내기, `snap`·`events`·`match`·`error`·`close`를 `on`으로 나눠 줌.
- 버전이 다르면 code `'RELOAD'`(reload: true) 오류로 끝나고 메시지는 `t('net.reloadRequired')` = "새로고침 필요: …".
- 판·키 비트·줄 칸·닫기 코드는 `js/net/gameproto.js` 하나에 있고 서버(`server/core/protocol.js`)가 그대로 다시 내보낸다.
- 시험: `tests/gameserver-client.test.mjs`(켜는 조건, 오류, 같은 약속), `server/test/client.test.mjs`(실제 서버에 붙어 welcome·ack·거절·버전 오류).
- join에 `tokenHash`(account.tokenHash())를 싣고, `gs.paid`로 서버가 포인트를 넣는지 안다.
- CSP: 주소가 정해지면 `node tools/set-domain.mjs --game-server <호스트>`가 `gameServer.url`과 `index.html`·`_headers`의 `connect-src`를 함께 바꾼다(`--game-server off`로 되돌린다, `tests/gameserver-csp.test.mjs`).

## 16. 게임 화면의 서버 판정 개인전 (11-23)

```
방장 브라우저: 방 열기 → GET /rollout(1.5초) → 주사위 → 이 방 = 'server' | 'host'
            [게임 시작](개인전) → 게임 서버 방 gr에 join(tokenHash) → 'mx' prep { eng:'s', gr } → 모두 같은 gr에 join
모두: 입력 30 Hz → 게임 서버 → snap(위치)·events·match(점수판) → serverlink가 화면 id로 바꿔 세션의 방장 판정 길(onMatchData)에 넣는다
```

- **방마다 고르기**(`js/net/rollout.js` `chooseEngine`): 주소가 없으면 묻지도 않고 `host`. `?server=0`이면 `host`. `/rollout`을 못 읽으면(서버가 꺼짐·막힘) `host`. `accepting:false`거나 `ratio` 0이면 `host`(끄는 스위치). `?server=1`·transport `'server'`면 받는 서버일 때 늘 `server`(시험용). 그 밖에는 `random() < ratio`.
  방장 브라우저가 방을 열 때(또는 방장이 바뀔 때) 한 번 고르고, 그 방의 개인전 시작마다 쓴다. 팀전·폭파·좀비는 늘 `host`.
  `server`로 고른 방도 시작할 때마다 `/rollout`을 한 번 더 읽어 `accepting:false`면 방장 판정으로 바꾼다(끄는 스위치가 이미 열린 방에도 다음 경기부터 듣는다).
- **대신하기(fallback)**: 시작할 때 게임 서버에 붙지 못하면 그 방을 `host`로 바꾸고 방장 판정으로 바로 시작한다(채팅: "게임 서버에 닿지 않아 이번 경기는 방장이 판정해요."). 버전이 다르면(4002) "새로고침 필요"를 채팅에 띄우고 역시 방장 판정으로. 손님이 붙지 못하면 그 손님만 대기실에 남는다.
- **방장 판정 끄기**: 서버 판정 경기(`current.server`)에서는 `createMatch`·히트 주장·사격·수류탄·총 버리기 방송·상태 방송(sync)을 하지 않는다. 중계 방장이 나가도 이어받지 않는다(게임 서버가 계속 돌린다). 중계 방장은 3초마다 prep을 다시 알려 늦게 들어온 사람도 붙는다.
- **서버 방의 시작**: 게임 서버 방의 방장(가장 먼저 붙은 사람 = 보통 중계 방장)이, 방 사람이 다 붙었거나 둘 이상이고 8초가 지나면 `start`를 보낸다.
- **번역**(`js/game/serverlink.js`): 서버 id → 내 것은 중계 방의 내 id, 남은 `gs-p3` 같은 id. 점수판(match.snapshot)에 `mid·map·gm:'ffa'·rs`를 붙여 방장 판정 스냅샷과 같은 모양으로 만든다. 이벤트는 같은 틱 끝의 점수판과 한 묶음으로 넘긴다(결과 화면이 마지막 킬까지 센 점수판을 보게). 사격·수류탄 연출은 남의 것만 아바타에 그린다.
- **원격 사람**: 스냅샷 줄(30 Hz)을 서버 틱 시각으로 `js/game/interp.js`에 넣어 보간한다(지연 최소 80 ms). 그리는 서버 틱을 입력의 `viewTick`으로 보내 되감기 기준으로 쓴다.
- **내 위치(간단판)**: 내 움직임은 브라우저가 지금처럼 바로 그린다(예측). 입력을 보낼 때의 내 발 위치를 seq와 함께 적어 두고, 스냅샷의 내 줄(ack)과 비교한다. 오차 0.12 m 이하는 두고, 그보다 크면 35%씩 당기고(`world.correctLocal`), 3 m 넘으면 서버 자리로 옮긴다.
  **남은 차이**: 입력을 다시 돌리는 정식 보정(8절 4)은 하지 않았다. 지연이 크거나 밀려남·발판이 있으면 당기는 것이 눈에 보일 수 있다. 움직이는 지형(movers)의 시계는 중계 방장 시계라 서버와 다를 수 있다.
- **포인트**: 17절. `welcome.paid`가 true인 사람만 브라우저가 포인트를 더하지 않는다. 결과를 보내지 않는 서버(비밀 값 없음)거나 토큰 해시가 없으면 지금처럼 브라우저가 더한다(그때 서버는 넣지 않으므로 두 번이 아니다). 즉시 부활 값도 paid면 서버가 보상에서 빼고 브라우저는 내지 않는다.
- **시험**: `tests/rollout.test.mjs`(고르기), `tests/serverlink.test.mjs`(번역·보간·보정·입력), `server/test/session-server.test.mjs`(**진짜 세션 둘 + 진짜 게임 서버**로 5킬 한 판 끝까지, 결과 서명·전송, 닿지 않을 때·버전이 다를 때 방장 판정, 주소가 없을 때 지금 그대로).

## 17. 경기 결과 서명·보내기 (11-23)

- 약속은 `docs/MATCH_RESULT_CONTRACT.md`. 서버는 `server/api/src/result-sign.js`를 그대로 불러 서명한다.
- `room.join`이 `tokenHash`를 사람마다 들고 있다(스냅샷·이벤트·점수판에 싣지 않는다. `server/test/results.test.mjs`가 받은 글자 전부를 검사한다).
- 개인전 `matchEnd`에서 `rewards.matchRewards`의 값으로 `buildResult`를 만든다. 토큰 해시가 있는 사람만, 같은 해시는 한 번, `points` = 보상(즉시 부활 값을 뺀 값)을 0~2000으로 자른 값, `placement` = 순위표 등수.
  `roomId` = `<방 id>-<프로세스마다 다른 8자>-<방 번호>`라 서버를 다시 띄우거나 같은 방 id를 다시 써도 `resultId`가 겹치지 않는다.
- `server/node/results.js`가 보낸다: 보낼 때마다 `signedAt`을 새로 채워 다시 서명. 503·404·403·429·5xx·네트워크 = 1초·5초·30초·2분·10분 간격으로 최대 12번. 401 `RESULT_STALE` = 바로 한 번 더. 400·409·그 밖의 401 = 다시 보내지 않고 error 로그.
  끌 때 남은 결과는 3초 더 보내 보고, 그래도 남으면 `match result dropped on shutdown` 로그만 남긴다.
- 로그 문구: `match results disabled`(꺼짐, 시작할 때 한 줄) · `match result queued` · `match result posted` · `match result retry` · `match result rejected` · `match result gave up` · `match result dropped on shutdown`. `/healthz`의 `results`에 횟수가 있다.

## 18. 좀비 방 (11-23)

(16·17절 번호는 개인전 화면 연결·결과 보내기 쪽이 쓴다. 이 절은 그 뒤에 붙는다.)

서버에서 돌지만 브라우저 화면은 아직 붙지 않는다. 판 끝 요약은 `onHordeMatchEnd`로만 나온다.

`join.opts.mode = 'zombie'`로 처음 만든 방은 좀비 물량 막기 방(`server/core/horde-room.js`)이다. 자세한 설명은 `docs/HORDE_SERVER.md` 8절.

- 맵은 `restarea`·`subway`만(다른 맵을 고르면 `restarea`). 정원 4명(5번째는 4001). 방장(먼저 들어온 사람)의 `start`로 시작하고, 끝나면 다시 `start`.
- 서버 틱마다 화면 없는 좀비 방(`js/game/horde/sim/room.js`)을 한 칸씩 돌린다. 씨앗은 서버가 판마다 정한다.
- 손님 형식 `zs`·`zhit`·`zswing`·`zboom`·`zcard`·`zloot`·`zrev`(검사 `server/core/horde-protocol.js`), 서버 형식 `zlobby`·`zev`(이벤트, 번호 `eid`)·`zsnap`(10 Hz, 최근 3초의 꼭 닿아야 하는 이벤트를 다시 싣는다).
  판 번호(`PROTOCOL` 2)는 그대로다. 개인전·팀전 방은 좀비 형식을 버린다.
- 판 끝: `startServer({ onHordeMatchEnd(summary) })`. 결과 서명·저장은 아직 없다(개인전 결과 보내기가 들어오면 여기에 잇는다).
- 측정용 설정: `--horde-start-stage <n>`(시작 스테이지), `--horde-prep-sec <n>`(준비 시간). 손님은 고를 수 없다.
- 시험: `tests/horde-server-room.test.mjs`(소켓 없이), `server/test/horde.test.mjs`(127.0.0.1, 봇 4명이 보스 스테이지를 끝낸다, 약 30초).

## 19. 좀비 측정 (2026-11-23, 개발 PC)

> **EC2가 아니다.** 14절과 같은 개발 PC(Windows 11, Intel Core Ultra 5 125H, 메모리 16 GB, Node 24)에서 서버와 가짜 손님을 **같은 PC**에서 돌렸다. 네트워크는 루프백, 가짜 손님이 한쪽 30 ms 지연을 넣는다.
> EC2(작은 VM)에서는 숫자가 더 나쁠 수 있다. 같은 명령으로 다시 잰다.

재는 법(판마다 서버를 새로 띄웠다):

```bash
npm run server -- --port 8790 --host 127.0.0.1 --max-per-ip 1000 --max-rooms-per-ip 100 --max-rooms 100 --log-level warn
npm run server:load -- --url ws://127.0.0.1:8790 --mode zombie --map restarea --rooms 4 --seconds 200 --json
```

- 방마다 대본 봇 손님 4명(`server/tools/horde-client.js`가 `js/game/horde/sim/bots.js`를 돌린다). 1스테이지부터 실제 시간으로 200초: 준비 12초 → 6스테이지까지, 방마다 보스 2번(3·6스테이지).
- 5초마다 서버 `/healthz`. 앞 10초는 데우기로 뺐다. 틱 p50은 표본 평균, p95·최대는 가장 나쁜 30초 창, CPU는 10초 평균(한 코어 = 100%).

| 맵 · 방 × 사람 | 틱 p50 | 틱 p95 | 틱 최대 | CPU 평균 / 최대 | RSS 최대 | 보낸 양(전체) | 1인당 보낸 양 | 스냅샷 최대 |
|---|---|---|---|---|---|---|---|---|
| restarea 1 × 4 (4명) | 0.13 ms | 1.91 ms | 61.6 ms | 2.1% / 4.2% | 90 MB | 41 KB/s | 10.2 KB/s | 2.0 KB |
| restarea 4 × 4 (16명) | 1.15 ms | 5.13 ms | 85.7 ms | 5.6% / 10.9% | 123 MB | 176 KB/s | 11.0 KB/s | 2.1 KB |
| restarea 8 × 4 (32명) | 2.09 ms | 6.18 ms | 60.8 ms | 10.1% / 25.5% | 128 MB | 352 KB/s | 11.0 KB/s | 2.2 KB |
| subway 4 × 4 (16명) | 0.84 ms | 2.85 ms | 52.6 ms | 5.4% / 11.5% | 103 MB | 176 KB/s | 11.0 KB/s | 2.4 KB |

읽는 법:

- 틱 p95는 8방(32명)에서도 30 Hz 예산(33 ms)의 5분의 1쯤이다. 좀비 방 하나는 평소 약 0.15~0.3 ms다.
- **틱 최대 50~85 ms는 판 시작 때다.** 좀비 방은 판마다 충돌 월드·길찾기 격자를 새로 만든다(맵 하나 약 50 ms). 그 틱은 같은 프로세스의 다른 방도 기다린다. 방이 많아지면 대기실에서 미리 만들거나 다른 스레드로 옮긴다(`docs/HORDE_SERVER.md` 8.7절).
- 1인당 약 11 KB/s(약 90 kbit/s)로 개인전(약 28 KB/s)의 40%다. 목표 40 KB/s 아래라 줄이지 않았다. 스테이지마다의 양과 좀비가 상한(34)까지 쌓인 경우는 `docs/HORDE_SERVER.md` 8.5절(`server/tools/horde-wire.js`, 1초 최대 약 25 KB/s).
- 4방 한 달 내내(16명) 보내는 양은 약 460 GB다.
- 네 번 모두 건너뛴 틱 0, 서버 경고·오류 로그 0.
