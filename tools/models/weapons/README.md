<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 무기 1인칭 모형 제작 도구 설명. 파일 구성, 명령, 좌표·이름 규칙, 새 무기를 더하는 순서, 자주 나는 문제.
-->
# 무기 모형 제작 도구

Blender를 화면 없이 돌려 무기 1인칭 모형(glb)을 코드로 만든다. 아트 방향은 `docs/art/WEAPON_ART.md`, 처음 설치는 `docs/BLENDER_SOP.md`.

## 파일

| 파일 | 하는 일 |
|---|---|
| `kit.py` | 공용 도구: 윤곽 밀어내기(`profile`), 단면 밀어내기(`section`), 상자·원통·관, 깎기(`cut`, `cutter_box`, `cutter_slot`), 마감 재질(`finish`), 굽기·내보내기(`bake_and_export`) |
| `<id>.py` | 무기 하나의 모양. 예: `ar_std.py`, `pt_std.py` |
| `build.mjs` | 스크립트를 돌려 `assets/models/weapons/<id>-<해시>.glb`와 `js/weapons/weapon-art-manifest.js`를 만든다 |
| `preview.py` | 만든 glb의 옆모습·3/4 확인 그림(CPU 렌더) |

## 명령

```sh
node tools/models/weapons/build.mjs                  # 모든 무기
node tools/models/weapons/build.mjs pt_std           # 하나만
KIT_KEEP=/tmp/bake blender -b --factory-startup -P tools/models/weapons/ar_std.py -- /tmp/out   # 구운 텍스처를 남겨 보기
blender -b --factory-startup -P tools/models/weapons/preview.py -- assets/models/weapons/<파일>.glb /tmp/preview
npm test                                             # tests/weapon-art.test.mjs가 목록·파일·예산을 본다
```

무기 하나에 1~2분 걸린다(굽기가 대부분, CPU만 씀).

## 규칙

- **좌표**: 게임 모형 좌표로 적는다. 원점 = 손잡이 근처, -z = 총구, +y = 위, +x = 오른쪽, 단위 m. `js/weapons/viewmodel.js`의 같은 무기 빌더와 같은 자리에 같은 크기로 만든다. 손 위치·조준 높이·반동은 빌더 값을 그대로 쓴다. 조준점이 다르면 조준할 때 가늠쇠가 화면 가운데에서 벗어난다.
- **이름**: 움직이는 부품은 빌더의 `parts` 이름과 같게(`mag`, `slide`, `bolt`, `pump` …) 하고 `bake_and_export(parts=(...))`에 적는다. 나머지 굽는 메시는 `body` 하나로 합쳐진다. 표시점 `muzzle`, `sight`는 빈 객체로.
- **굽지 않는 재질**(`plain`): 유리, 빛나는 점. 부품에 붙어 움직여야 하면 `parent_keep(점, 부품)`.
- **재질 마감**: `kit.FINISH` 표의 이름만 쓴다. 새 마감은 표에 한 줄 더한다.
- **손으로 고치지 않는 파일**: `assets/models/weapons/*.glb`, `js/weapons/weapon-art-manifest.js`. 항상 `build.mjs`로 다시 만든다(해시가 바뀌어야 캐시가 갱신된다).

## 새 무기 더하기

1. viewmodel.js의 그 무기 빌더에서 크기·부품 위치·`parts` 이름을 읽는다.
2. `tools/models/weapons/<id>.py`를 만든다(비슷한 무기 스크립트를 복사해 시작).
3. `node tools/models/weapons/build.mjs <id>` → `preview.py`로 확인 → `npm test`.
4. 1인칭 화면을 헤드리스로 확인한다(기본·점검·조준). 조준할 때 조준기 창 가운데가 화면 가운데에 오는지 본다.

## 자주 나는 문제

| 증상 | 원인 | 할 일 |
|---|---|---|
| 깎은 뒤 부품이 사라지거나 조각만 남음 | 겹친 도형을 합친 깎기 도형 | 깎기 도형은 겹치지 않게, 둥근 홈은 `cutter_slot`(한 덩어리)로 |
| 굽기에서 "No active image found" | 불리언이 빈 재질 칸을 붙임 | `boolean()`이 `clean_slots()`로 지운다. 직접 만든 메시에 빈 칸을 두지 않는다 |
| 게임에서 흰 총 | 텍스처가 읽히지 않음(CSP `connect-src`에 `blob:` 없음 등) | `models.js`가 실패로 보고 코드 도형으로 그린다. 콘솔의 `[weapons]` 줄을 본다 |
| 모서리가 전부 밝음 | 닳음 세기가 너무 큼(작은 부품은 표면 전체가 모서리 근처) | `FINISH`의 닳음 세기를 낮춘다 |
