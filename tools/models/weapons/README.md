<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 무기 1인칭 모형·상점 그림 제작 도구 설명. 파일 구성, 명령, 좌표·이름 규칙, 표시점, 새 무기를 더하는 순서, 자주 나는 문제.
-->
# 무기 모형 제작 도구

Blender를 화면 없이 돌려 무기 1인칭 모형(glb)과 상점 카드 그림(webp)을 코드로 만든다. 아트 방향은 `docs/art/WEAPON_ART.md`, 처음 설치는 `docs/BLENDER_SOP.md`.

## 파일

| 파일 | 하는 일 |
|---|---|
| `kit.py` | 공용 도구: 윤곽 밀어내기(`profile`·`section`·`plan`), 회전체(`lathe`·`pipe`), 볼록 덩어리(`hull`), 상자 묶음(`boxes`), 깎기(`cut`, `cutter_box`, `cutter_slot`), 돌리기·복사·부품 묶기(`rot`, `clone`, `group`), 마감 재질(`finish`), 굽기·내보내기·상점 그림(`bake_and_export`) |
| `gunparts.py` | 총 계열 공용 부품: 톱니 레일, 홈 뚫린 팔각 총열덮개, 손잡이, 방아쇠 뭉치, 탄창, 개머리, 총구 장치, 조준기, 양각대, 나사 머리, 굽은 관 |
| `rifle.py` `sniper.py` `smg.py` `handgun.py` `shotgun.py` `heavy.py` `special.py` `launcher.py` `blade.py` `thrown.py` | 계열 생성기. 무기별 값(`SPECS` 표나 무기별 함수)만 다르다 |
| `<id>.py` | 무기 하나의 실행 스크립트(계열 생성기를 부르는 몇 줄). 이름이 무기 id 모양(`ar_std.py`)인 파일만 무기로 본다 |
| `build.mjs` | 스크립트를 돌려 `assets/models/weapons/<id>-<해시>.glb`·`<id>-<해시>.webp`와 `js/weapons/weapon-art-manifest.js`를 만든다 |
| `arms.py` · `build-arms.mjs` | 1인칭 팔(장갑 낀 손 + 아래팔 소매 + 팀 색 띠). 무기가 아니라서 따로 만든다: `assets/models/arms/arms-<해시>.glb`와 `js/weapons/arms-art-manifest.js` |
| `preview.py` | 만든 glb의 옆모습·3/4 확인 그림(CPU 렌더) |

## 명령

```sh
node tools/models/weapons/build.mjs                  # 모든 무기(하나에 40~120초, CPU만 씀)
node tools/models/weapons/build.mjs pt_std sr_bolt   # 고른 무기만
KIT_DRAFT=/tmp/draft blender -b --factory-startup -P tools/models/weapons/ar_std.py -- /tmp/out    # 굽지 않고 모양 확인 그림만(10초): <id>-left·34·rear.png
KIT_KEEP=/tmp/bake blender -b --factory-startup -P tools/models/weapons/ar_std.py -- /tmp/out      # 구운 텍스처를 남겨 보기
blender -b --factory-startup -P tools/models/weapons/preview.py -- assets/models/weapons/<파일>.glb /tmp/preview
npm test                                             # tests/weapon-art.test.mjs가 목록·파일·예산·그림을 본다
npm run check:art                                    # 무기 정의의 id마다 모형·그림이 있는지 표로 본다(빠진 무기가 있으면 실패). 마지막 줄이 팔 모형
node tools/models/weapons/build-arms.mjs             # 팔 모형(30~50초). 모양 확인만: KIT_DRAFT=/tmp/draft ARMS_DRAFT_R=0.03 blender -b --factory-startup -P tools/models/weapons/arms.py -- /tmp/out
npm run qa:hidden -- --only weapon-art               # 상점 카드 그림과 1인칭 사진(헤드리스)
```

모양을 고칠 때는 `KIT_DRAFT`로 빨리 보고, 마음에 들면 `build.mjs`로 굽는다.

## 규칙

- **좌표**: 게임 모형 좌표로 적는다. 원점 = 손잡이 근처, -z = 총구, +y = 위, +x = 오른쪽, 단위 m. `js/weapons/viewmodel.js`의 같은 무기 빌더가 정한 손 위치·부품 묶음 자리·조준 높이에 맞춘다(재장전·사격 동작이 그 자리를 기준으로 움직인다).
- **이름**: 움직이는 부품은 빌더의 `parts` 이름과 같게(`mag`, `slide`, `bolt`, `pump`, `barrels`, `cylinder`, `spin` …) 하고 `bake_and_export(parts=(...))`에 적는다. 여러 메시로 지은 부품은 `kit.group('이름', [...])`으로 하나로 묶는다. 나머지 굽는 메시는 `body` 하나로 합쳐진다. 돌거나 꺾이는 부품은 빌더 묶음의 자리(돌리는 중심)를 기준으로 짓는다.
- **표시점(빈 객체)**: `muzzle`(총구, 꼭 둔다), `sight`(조준점 높이), `hand_r`·`hand_l`(손 자리가 빌더와 다를 때), `pivot_<부품>`(부품 묶음 자리가 빌더와 다를 때. 재장전 때 손이 가는 곳이 따라온다).
- **굽지 않는 재질**(`plain`): 유리, 빛나는 점·코어. 부품에 붙어 움직여야 하면 `parent_keep(점, 부품)`. 조준기 유리·점은 이름을 `sight_glass`·`sight_dot`으로(그리는 순서).
- **빛나는 면의 재질 이름**: `fx_unlit_…`은 게임이 조명을 받지 않는 재질로(번개의 흰 심), `fx_add_…`은 가산 혼합 재질로(빛 껍질, 불투명도 = `alpha`) 바꿔 그린다. 색은 `plain`의 색 그대로다. 상점 그림에서는 반투명한 덩어리로 보이므로 가릴 것은 `hidden`에 적는다.
- **게임이 UV로 효과를 입히는 부품**(긴 칼의 칼날): 메시에 사용자 속성 `uv_fixed`를 달고 UV를 직접 펼친 뒤 `bake_and_export(uv_band=…)`로 텍스처 위쪽에 그 부품만의 띠를 비워 둔다. 띠의 값은 게임 코드와 같아야 한다(`blade.py`의 `BLADE_V1`·`BLADE_VH` = `viewmodel.js`의 `BLADE_UV`).
- **다른 부품을 감싸는 부품**(칼집): 굽는 동안 그늘을 드리우므로 `bake_and_export(apart={'saya': (0, 0.4, 0)})`로 치워 두고 굽는다.
- **모양 변형**(팔의 손): 같은 도형을 같은 순서로 두 번 짓고(`arms.py`의 `_hand(r, …)`), 두 번째 모양의 정점 좌표를 `bake_and_export(morph={'hand': ('wide', 좌표)})`로 넘긴다. 정점 수가 다르면 멈춘다: 굵기에 따라 면 수가 바뀌는 도형(`hull`, 깎기)은 쓰지 않는다.
- **팔의 좌표**: 손(`hand`)은 빌더의 손 좌표(감싸는 축 = z, 손등 = +x, 원점 = 잡는 막대의 중심), 아래팔(`forearm`)·띠(`team_band`)는 손목이 원점이고 +z가 팔꿈치다. 상점 그림은 없다(`thumb=False`).
- **속이 보이는 관**(조준경 통, 총구): `lathe`·`pipe`로 속이 빈 회전체를 만든다. 조준하면 통 안을 들여다보는 조준경(LN-3, DM-4, 점 조준기)은 꼭 속을 비운다.
- **재질 마감**: `kit.FINISH` 표의 이름만 쓴다. 새 마감은 표에 한 줄 더한다. 포인트 색은 `finish('accent', (r, g, b))`로 무기마다 작은 부품 하나에만.
- **상점 그림**: `bake_and_export`가 구운 뒤 옆모습(640×256, 투명 배경)을 그린다. 평소 숨는 부품은 `hidden=(...)`, 옆에서 보면 겹치는 무기는 `thumb_dir`로 카메라 방향을 바꾸고, 가로로 긴 칼은 `thumb_roll`(도)로 비스듬히 놓는다. `shop_only=True`는 그림만 만든다(지금은 쓰는 무기가 없다: 모든 무기에 1인칭 모형이 있다).
- **손으로 고치지 않는 파일**: `assets/models/weapons/*`, `js/weapons/weapon-art-manifest.js`. 항상 `build.mjs`로 다시 만든다(해시가 바뀌어야 캐시가 갱신된다).

## 새 무기 더하기

1. viewmodel.js의 그 무기 빌더에서 손 위치(`makeArm`)·부품 묶음 자리·`parts` 이름·조준 높이를 읽는다.
2. 맞는 계열 생성기에 값을 더하고(`SPECS` 한 줄 또는 함수 하나) `tools/models/weapons/<id>.py` 실행 스크립트를 만든다(다른 무기 것을 복사).
3. `KIT_DRAFT`로 모양 확인 → `node tools/models/weapons/build.mjs <id>` → `npm test`. 무기 정의에 새 id가 생기면 모형·그림·빌더가 없는 동안 `npm test`가 실패한다(빠짐 검사).
4. `npm run qa:hidden -- --only weapon-art --filter <id>`로 1인칭 화면을 확인한다(기본·조준). 조준할 때 조준기 창 가운데가 화면 가운데에 오는지 본다.

## 자주 나는 문제

| 증상 | 원인 | 할 일 |
|---|---|---|
| 깎은 뒤 부품이 사라지거나 조각만 남음 | 겹친 도형을 합친 깎기 도형 | 깎기 도형은 겹치지 않게, 한가운데에서 만나는 홈은 하나씩 따로 `cut`(예: 소염기 홈) |
| 부품을 묶은 뒤 모따기가 이상하게 커지거나 아주 느림 | 합치면 첫 메시의 모따기만 남아 전체에 걸림 | `kit.join_into` 대신 `kit.group`(저마다의 모따기를 먼저 적용) |
| 굽기에서 "No active image found" | 불리언이 빈 재질 칸을 붙임 | `boolean()`이 `clean_slots()`로 지운다. 직접 만든 메시에 빈 칸을 두지 않는다 |
| 상점 그림이 분홍색 | 구운 그림 파일을 지운 뒤에 그림 | `bake_and_export` 안의 순서를 바꾸지 않는다(그림을 그린 뒤 임시 파일을 지운다) |
| 게임에서 흰 총 | 텍스처가 읽히지 않음(CSP `connect-src`에 `blob:` 없음 등) | `models.js`가 실패로 보고 코드 도형으로 그린다. 콘솔의 `[weapons]` 줄을 본다 |
| 모서리가 전부 밝음 | 닳음 세기가 너무 큼(작은 부품은 표면 전체가 모서리 근처) | `FINISH`의 닳음 세기를 낮춘다 |
| 손이 손잡이에서 떠 있음 | 손잡이·총열덮개 자리가 빌더와 다름 | 모양을 빌더 자리에 맞추거나 `hand_r`·`hand_l` 표시점을 둔다 |
| 칼날 같은 부품이 어둡게 구워짐 | 굽는 동안 감싸는 부품(칼집)이 그늘을 드리움 | `apart`로 그 부품을 치워 두고 굽는다 |
| 긴 칼의 날 빛이 칼날에서 어긋남 | 칼날 UV 띠나 윤곽 값이 게임 코드와 다름 | `blade.py`의 `SWORDS`·`BLADE_V1`·`BLADE_VH`와 `viewmodel.js`의 `bladeLoft` 값·`BLADE_UV`를 맞춘다(`npm test`가 띠를 본다) |
