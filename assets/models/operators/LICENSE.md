<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 대원 모델(operators.glb)의 원본 주소·받은 날짜·라이선스·해시와 만드는 방법을 기록한다.
-->
# 대원 모델 출처와 라이선스

`operators.glb`(406,568바이트)는 실제 사람 비율의 남녀 몸(MakeHuman 자산, CC0)을 Quaternius **Ultimate Modular Men Pack**(2022-02)의 SWAT 뼈대·동작(CC0)에 입힌 파일이다.
몸 원본 받은 날짜: **2026-12-04**. 뼈대·동작·모자 원본 받은 날짜: **2026-11-21**.

| 쓴 부분 | 원본 | 받은 주소 | 라이선스 표시 | sha256 |
|---|---|---|---|---|
| 뼈대 62관절(이름·순서·부모·바인드 회전, 다리 관절 자리), 동작 7개 | SWAT | https://static.poly.pizza/713f6535-f4f3-4367-a4c6-ced126ae0936.glb (https://poly.pizza/m/Btfn3G5Xv4) | Public Domain (CC0) | `a835107bac833eb916c494e10997ae1709e85957ea6f6c59ace3c9a66f6d1fec` |
| 안전모 | Worker | https://static.poly.pizza/3a5f3056-ffe6-42eb-bd52-122afcbd22b2.glb (https://poly.pizza/m/Yg2bQZO6Hj) | Public Domain (CC0) | `9c28614f465b7dc105f908c20c22fc045f4b07caf8c5ef0e9f8049eceb6dd38d` |
| 챙 넓은 모자·띠 | Farmer | https://static.poly.pizza/81f2f0cf-6f53-4b57-92ea-dba0928620f2.glb (https://poly.pizza/m/7pn3R6hPvE) | Public Domain (CC0) | `f7ae6e2596c6521d296fa5948783f1dac717807456ce5355e48719e81d15e9a6` |
| 사람 기본 메시·모양 조절값(성별·나이·근육·체중·키·비율·인종 섞기)·기본 리그(163뼈)와 가중치 | MPFB 2.0.18(MakeHuman의 Blender 플러그인) `add-on-mpfb-v2.0.18.zip` | https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip (https://extensions.blender.org/add-ons/mpfb/) | 자산 CC0 1.0, 프로그램 GPL-3.0-or-later | `c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad` |
| 몸 대리 메시 `proxymeshes/male1591`·`female1605`, 옷 `clothes/male_casualsuit01`(셔츠·바지), 신발 `clothes/shoes03`, 눈 `eyes/low-poly`, 눈썹 `eyebrows/eyebrow001` | MakeHuman system assets `makehuman_system_assets_cc0.zip` | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip | CC0 1.0 | `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107` |

## 라이선스 근거

- Quaternius: 제작자 페이지 https://quaternius.com/packs/ultimatemodularcharacters.html 의 License 칸 **CC0**(https://creativecommons.org/publicdomain/zero/1.0/). 같은 페이지의 버전 기록: https://github.com/Quaternius/quaternius.github.io/blob/c219437bd230a5e66e1b523dbd8ee2bcf0dfb90b/packs/ultimatemodularcharacters.html (197행, 2026-10-16 커밋).
  poly.pizza 묶음 https://poly.pizza/bundle/Ultimate-Modular-Men-Pack-ZiH8muWqwQ : "Licence: Public Domain (CC0)", 위 세 모델 페이지도 모두 CC0.
  같은 팩의 여성 인물(Soldier)은 poly.pizza가 CC-BY로 표시해 쓰지 않았다. Quaternius가 2026-08-28에 낸 새 라이선스는 소급하지 않는다(그 문서 7절).
  팩 안의 `License.txt`(Google Drive)는 받는 날 Drive 할당량 초과로 받지 못했다. 페이지 표시와 위 기록으로 대신한다.
- MPFB: 압축 안의 `LICENSE.md`가 둘로 나눈다. C절 "The assets ... base mesh and proxies, targets and modifiers, clothes, rigs ... have been released under CC0 1.0 Universal",
  D절 "no output from MPFB contains any trace of program logic ... As the assets have been released under CC0, there is no limitation on what you can do with this combined output"(내보낸 파일·스크립트로 만든 그래픽 데이터 포함).
  프로그램(GPL-3.0-or-later)은 빌드할 때 Blender 안에서 실행만 하고 저장소·게임에 넣지 않는다. 게임에 들어가는 것은 자산과 우리 조절값으로 만든 메시뿐이다.
- MakeHuman system assets: 위 여섯 파일(`.proxy`·`.mhclo`)의 머리말이 모두 "This asset was explicitly released as CC0 in september 2020"(그때의 저작권자 Data Collection AB, Joel Palmius)이다.
  압축 이름도 `_cc0`이고, 같은 사이트의 CC-BY 묶음은 쓰지 않았다.
- 실제 인물·특정 게임 캐릭터를 본뜨지 않았다. 얼굴은 MakeHuman 조절값(성별·나이·인종 섞기)으로만 만든 평균 얼굴이다. Mixamo·CC-BY-NC·게임에서 뽑은 자산은 쓰지 않았다.
- CC0 법률 문구 원문은 옆의 `CC0-1.0.txt`(creativecommons.org legalcode.txt)다. 저작자 표시는 필요 없다.

## 바꾼 것

- 몸(`tools/models/operators/build_humans.py`, Blender 5.3 화면 없이): MPFB로 남성(성별 1, 나이 0.5, 근육 0.62, 체중 0.5, 키 0.5, 비율 0.6)과 여성(성별 0, 나이 0.42, 근육 0.45, 체중 0.45, 키 0.6, 비율 0.8)을 만들고
  대리 메시·옷·신발·눈·눈썹을 입힌 뒤 SWAT의 T자세로 팔·다리를 돌렸다. 키는 골반 관절 높이가 원본과 같게(남 ×1.038, 여 ×1.10) 맞추고,
  어깨는 남녀 평균 쪽으로 반만, 팔꿈치·손목은 남녀 평균 자리로, 손은 같은 길이로, 다리 관절(골반·무릎·발목)은 원본 자리로 옮겼다(동작의 다리 IK가 그 길이로 구워져 있다).
  남녀 머리는 같은 자리에 두고(목이 따라 기운다) 여성 머리는 0.94배로 줄였다. 그래서 모자·머리 장비 하나가 둘 다에 맞는다.
- 옷에 가려진 살을 지웠다(머리·목·셔츠 앞섶·손만 남김). 발 살은 신발 부품에 합쳤다. 짧게 깎은 머리 자리(눈 높이 기준 머리선 위)는 `_Scalp` 부품, 눈은 눈동자(`_Eye`)·흰자(`_Sclera`)로 나눴다.
  부품마다 삼각형을 줄였다(가장자리 접기, 좌우 대칭): 남 5,620개, 여 5,613개(전투복 2,900 · 신발 700 · 손 640 · 머리 약 1,380).
- 가중치: MakeHuman 기본 리그 163뼈의 가중치를 게임 뼈 62개로 합쳤다(척추 5마디 → 배·몸통·가슴, 목 3마디 → 목, 얼굴 뼈 → 머리, 손바닥뼈 → 손가락 1마디, 정점마다 4개).
- 뼈대(`tools/models/operators/build-operators.mjs`): 뼈 이름·순서·부모·바인드 회전은 SWAT 그대로 두고, 위쪽 관절(배·몸통·가슴·목·머리·어깨·팔·손가락) 자리만 새 몸에 맞게 옮겼다.
  역바인드 행렬·노드 위치·Shoulder 위치 트랙을 함께 고쳤다. Root·Body·Hips·다리·발 관절은 원본 값이다.
- 모자: Worker 안전모·Farmer 챙 모자를 원본 머리 상자(눈 높이·정수리·너비·앞뒤)에서 새 남성 머리 상자로 축마다 줄이고(좌우·앞뒤 5% 여유) 머리뼈에 붙였다.
- 동작은 Idle·Walk·Run·Run_Back·Run_Left·Run_Right·Death만 남겼다. UV·무늬가 없는 단색 모델이고, 색·팀 색·장비는 게임이 불러올 때 입힌다(`js/engine/operator-look.js`, `operator-gear.js`).
- 법선·가중치만 KHR_mesh_quantization으로 줄였다(위치는 float). three.js GLTFLoader가 따로 디코더 없이 읽는다.

## 다시 만들기

1. 위 다섯 원본을 받는다. Quaternius GLB 셋은 한 폴더에 `SWAT.glb`·`Worker.glb`·`Farmer.glb` 이름으로 둔다.
2. MPFB를 평소 Blender 설정과 따로 둔 사용자 폴더에 설치한다(한 번만).
   ```
   BLENDER_USER_RESOURCES=<MPFB 폴더> blender -b --python-expr "import bpy; bpy.ops.extensions.package_install_files(filepath=r'<add-on-mpfb-v2.0.18.zip>', repo='user_default', enable_on_install=True); bpy.ops.wm.save_userpref()"
   ```
3. `makehuman_system_assets_cc0.zip`을 빈 폴더(<mhdata>)에 푼다(`clothes/`, `proxymeshes/`, `eyes/`, `eyebrows/` …).
4. 몸을 만든다(약 15초). `<작업 폴더>/humans.json`이 생긴다. `--blend`를 붙이면 확인용 `humans.blend`도 남는다.
   ```
   BLENDER_USER_RESOURCES=<MPFB 폴더> blender -b --python tools/models/operators/build_humans.py -- <mhdata> <GLB 폴더>/SWAT.glb <작업 폴더>
   ```
5. GLB를 만든다. `--packs`를 주면 두 압축의 해시도 확인한다.
   ```
   cd tools/models
   npm install
   node operators/build-operators.mjs <GLB 폴더> <작업 폴더>/humans.json --packs <두 압축이 든 폴더>
   ```

해시가 위 표와 다르면 도구가 멈춘다.
