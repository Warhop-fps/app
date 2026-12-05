<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 대원 모델(operators.glb)과 몸 무늬(tex/*.webp)의 원본 주소·받은 날짜·라이선스·해시와 만드는 방법을 기록한다.
           덧칠 무늬(paint/*.webp)는 소유자가 만든 대원 설정화로 굽는다(아래 '덧칠 무늬' 절).
-->
# 대원 모델 출처와 라이선스

`operators.glb`(약 1.24 MB)는 실제 사람 비율의 남녀 몸과 얼굴 여덟·머리카락 일곱(MakeHuman 자산, CC0)을 Quaternius **Ultimate Modular Men Pack**(2022-02)의 SWAT 뼈대·동작(CC0)에 입힌 파일이다.
`tex/skin.webp`·`tex/cloth.webp`·`tex/hair.webp`(몸 무늬 세 장)는 아래 MakeHuman CC0 그림을 모아 다시 그린 것이다.
몸·무늬 원본 받은 날짜: **2026-12-04**. 뼈대·동작 원본 받은 날짜: **2026-11-21**.

| 쓴 부분 | 원본 | 받은 주소 | 라이선스 표시 | sha256 |
|---|---|---|---|---|
| 뼈대 62관절(이름·순서·부모·바인드 회전, 다리 관절 자리), 동작 7개 | SWAT | https://static.poly.pizza/713f6535-f4f3-4367-a4c6-ced126ae0936.glb (https://poly.pizza/m/Btfn3G5Xv4) | Public Domain (CC0) | `a835107bac833eb916c494e10997ae1709e85957ea6f6c59ace3c9a66f6d1fec` |
| 사람 기본 메시·모양 조절값(성별·나이·근육·체중·키·비율·인종 섞기·얼굴 조절값)·기본 리그(163뼈)와 가중치 | MPFB 2.0.18(MakeHuman의 Blender 플러그인) `add-on-mpfb-v2.0.18.zip` | https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip (https://extensions.blender.org/add-ons/mpfb/) | 자산 CC0 1.0, 프로그램 GPL-3.0-or-later | `c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad` |
| 살 무늬 `skins/young_asian_male`·`young_asian_female`, 윗옷 `clothes/male_casualsuit05`(야전 상의·셔츠와 그 무늬·법선), 눈 `eyes/high-poly`와 `eyes/materials/brown_eye.png`, 속눈썹 `eyelashes/eyelashes01`, 눈썹 `eyebrows/eyebrow004`·`005`·`007`·`008`·`009`·`010`·`012`, 머리카락 `hair/short01`·`short02`·`short04`·`ponytail01`·`bob02`·`long01`·`short03`(메시·무늬) | MakeHuman system assets `makehuman_system_assets_cc0.zip` | https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip | CC0 1.0 | `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107` |
| 건빵 바지 `clothes/cortu_cargo_pants`(메시·무늬·법선, 만든이 Cortu Johnstone) | MakeHuman community asset pack `pants01_cc0.zip` (http://www.makehumancommunity.org/node/2798) | https://files.makehumancommunity.org/asset_packs/pants01/pants01_cc0.zip | CC0 1.0 | `e4e0ec60db34f279be291a83cfd7b342a7c5cf09bb7676682a5f39f4f6ac4ad9` |
| 군화 `clothes/culturalibre_male_boots`(메시·무늬, 만든이 culturalibre) | MakeHuman community asset pack `shoes01_cc0.zip` (http://www.makehumancommunity.org/node/2548) | https://files.makehumancommunity.org/asset_packs/shoes01/shoes01_cc0.zip | CC0 1.0 | `ded3f70428505eabbf1f6d7b5f61196a7366ef20757103d276ad0ed336c35ada` |
| 장갑 `clothes/culturalibre_hero-heroine_gloves_2`(메시, 만든이 culturalibre) | MakeHuman community asset pack `gloves01_cc0.zip` | https://files.makehumancommunity.org/asset_packs/gloves01/gloves01_cc0.zip | CC0 1.0 | `ecdaee1d02749d17352791d415cb622a883350cc8a4b90eda3725aef35d9afb2` |

## 라이선스 근거

- Quaternius: 제작자 페이지 https://quaternius.com/packs/ultimatemodularcharacters.html 의 License 칸 **CC0**(https://creativecommons.org/publicdomain/zero/1.0/). 같은 페이지의 버전 기록: https://github.com/Quaternius/quaternius.github.io/blob/c219437bd230a5e66e1b523dbd8ee2bcf0dfb90b/packs/ultimatemodularcharacters.html (197행, 2026-10-16 커밋).
  poly.pizza 묶음 https://poly.pizza/bundle/Ultimate-Modular-Men-Pack-ZiH8muWqwQ : "Licence: Public Domain (CC0)". 같은 팩의 모자(Worker·Farmer)는 대원이 모두 맨머리가 되어 더 쓰지 않는다.
  같은 팩의 여성 인물(Soldier)은 poly.pizza가 CC-BY로 표시해 쓰지 않았다. Quaternius가 2026-08-28에 낸 새 라이선스는 소급하지 않는다(그 문서 7절).
- MPFB: 압축 안의 `LICENSE.md`가 둘로 나눈다. C절 "The assets ... base mesh and proxies, targets and modifiers, clothes, rigs ... have been released under CC0 1.0 Universal",
  D절 "no output from MPFB contains any trace of program logic ... As the assets have been released under CC0, there is no limitation on what you can do with this combined output"(내보낸 파일·스크립트로 만든 그래픽 데이터 포함).
  프로그램(GPL-3.0-or-later)은 빌드할 때 Blender 안에서 실행만 하고 저장소·게임에 넣지 않는다. 게임에 들어가는 것은 자산과 우리 조절값으로 만든 메시·무늬뿐이다.
- MakeHuman system assets: 위 파일(`.mhclo`·`.mhmat`)의 머리말이 모두 "This asset was explicitly released as CC0 in september 2020"(그때의 저작권자 Data Collection AB, Joel Palmius)이다.
- 커뮤니티 묶음: `cortu_cargo_pants.mhclo` 머리말 "Cortu Johnstone - CC0", `culturalibre_male_boots.mhclo`·`culturalibre_hero-heroine_gloves_2.mhclo` 머리말 "license CC-0".
  같은 장갑 묶음의 `culturalibre_hero-heroine_gloves_1`은 머리말이 "license AGPL3"이라 쓰지 않는다. 압축 이름은 모두 `_cc0`이고, 같은 사이트의 CC-BY 묶음은 쓰지 않았다.
- 실제 인물·특정 게임 캐릭터를 본뜨지 않았다. 얼굴 여덟(남 M1·M2·M3·MI, 여 F1·F2·F3·FI)은 MakeHuman 조절값(성별·나이·인종 섞기와 얼굴 부위 조절값)으로만 만든 얼굴이다. Mixamo·CC-BY-NC·게임에서 뽑은 자산은 쓰지 않았다.
- CC0 법률 문구 원문은 옆의 `CC0-1.0.txt`(creativecommons.org legalcode.txt)다. 저작자 표시는 필요 없다.

## 바꾼 것

- 몸(`tools/models/operators/build_humans.py`, Blender 5.3 화면 없이): MPFB로 남성(성별 1, 나이 0.5, 근육 0.62, 체중 0.5, 키 0.5, 비율 0.65)과 여성(성별 0, 나이 0.42, 근육 0.45, 체중 0.45, 키 0.6, 비율 0.8)을 만들고
  윗옷(청바지 조각은 지움)·건빵 바지·군화·장갑·머리카락을 입힌 뒤 SWAT의 T자세로 팔·다리를 돌렸다. 키·관절 자리 맞춤은 전과 같다(골반 관절 높이를 원본과 같게, 다리 관절은 원본 자리).
- 얼굴: 남녀 몸의 기본 메시 머리(살 무늬·UV를 그대로 쓰려고 대리 메시가 아닌 기본 메시)에 얼굴 조절값을 얹어 여덟 벌을 만들고, 눈·속눈썹·눈썹을 얼굴마다 입혔다. 눈의 각막 겹은 지웠다.
- 옷에 가려진 살을 지웠다(머리·목·맨손만 남김). 부품마다 삼각형을 줄였다(가장자리 접기): 남녀 몸 약 3,680개(윗옷 1,450 · 바지 약 400 · 군화 약 600 · 장갑 약 600 · 맨손 640),
  얼굴 하나 약 3,220개(살 2,300 · 눈 360 · 눈썹 200 · 속눈썹 380), 머리카락 하나 약 1,000~1,750개.
- 무늬(`tools/models/operators/build_textures.py`): 살 무늬의 머리 섬(남 두피, 남 두피+수염 자국, 여 두피)과 손 섬을 한 장(skin)에, 옷 넷의 법선과 밝기 결을 한 장(cloth)에,
  머리카락 일곱·눈썹·속눈썹의 밝기 결과 가림, 눈 색을 한 장(hair)에 모았다(각 2048², webp). 살색은 대원마다 곱하는 평균색(SKIN_REF)으로 맞추고, 짧은 머리·수염 자국은 점 잡음으로 그렸다.
- 가중치: MakeHuman 기본 리그 163뼈의 가중치를 게임 뼈 62개로 합쳤다(척추 5마디 → 배·몸통·가슴, 목 3마디 → 목, 얼굴 뼈 → 머리, 손바닥뼈 → 손가락 1마디, 정점마다 4개).
- 뼈대(`tools/models/operators/build-operators.mjs`): 뼈 이름·순서·부모·바인드 회전은 SWAT 그대로 두고, 위쪽 관절 자리만 새 몸에 맞게 옮겼다. Root·Body·Hips·다리·발 관절은 원본 값이다.
- 동작은 Idle·Walk·Run·Run_Back·Run_Left·Run_Right·Death만 남겼다. GLB 안에는 그림이 없다(UV만). 색·팀 색·장비는 게임이 불러올 때 입힌다(`js/engine/operator-look.js`, `operator-gear.js`, `operator-tex.js`).
- 법선·가중치·UV를 KHR_mesh_quantization으로 줄였다(위치는 float). three.js GLTFLoader가 따로 디코더 없이 읽는다.

## 덧칠 무늬(paint/*.webp)

대원 설정화(소유자가 만든 앞·뒤 한 장 그림, 대원 id마다 하나)를 `tools/paint/bake_concept.py`로 옷·장비 무늬로 굽는다. 위 CC0 자산과 관계없는 프로젝트 자체 그림이다.
게임은 이 무늬를 옷과 장비에만 쓰고, 살·머리카락·눈은 위 몸 무늬로 그린다(`js/engine/operator-paint.js`).

## 다시 만들기

1. 위 여섯 원본을 받는다. `SWAT.glb`는 한 폴더(<GLB 폴더>)에, 압축 다섯은 한 폴더(<압축 폴더>)에 둔다.
2. MPFB를 평소 Blender 설정과 따로 둔 사용자 폴더에 설치한다(한 번만).
   ```
   BLENDER_USER_RESOURCES=<MPFB 폴더> blender -b --python-expr "import bpy; bpy.ops.extensions.package_install_files(filepath=r'<add-on-mpfb-v2.0.18.zip>', repo='user_default', enable_on_install=True); bpy.ops.wm.save_userpref()"
   ```
3. `makehuman_system_assets_cc0.zip`·`pants01_cc0.zip`·`shoes01_cc0.zip`·`gloves01_cc0.zip`을 같은 빈 폴더(<mhdata>)에 푼다(`clothes/`, `skins/`, `hair/`, `eyes/`, `eyebrows/`, `eyelashes/` …).
4. 몸을 만든다(약 5분). `<작업 폴더>/humans.json`이 생긴다. `--blend`를 붙이면 확인용 `humans.blend`도 남는다.
   ```
   BLENDER_USER_RESOURCES=<MPFB 폴더> blender -b --python tools/models/operators/build_humans.py -- <mhdata> <GLB 폴더>/SWAT.glb <작업 폴더>
   ```
5. 무늬 세 장을 만든다(Pillow·numpy·scipy). `<작업 폴더>/humans.tex.json`이 생긴다.
   ```
   python tools/models/operators/build_textures.py <mhdata> <작업 폴더>/humans.json assets/models/operators/tex
   ```
6. GLB를 만든다. `--packs` 뒤에 압축이 든 폴더(여럿)를 주면 MPFB와 네 압축의 해시도 확인한다.
   ```
   cd tools/models
   npm install
   node operators/build-operators.mjs <GLB 폴더> <작업 폴더>/humans.tex.json --packs <MPFB 압축이 든 폴더> <나머지 압축 폴더>
   ```
7. 무늬를 다시 만들어 같은 이름으로 덮었으면 `js/engine/operator-tex.js`의 `OPERATOR_TEX_REV`를 1 올린다(1년 캐시).

해시가 위 표와 다르면 도구가 멈춘다.
