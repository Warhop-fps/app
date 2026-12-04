<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 자산 장부. 게임에 들어가는 모든 소리·그림·음성·모델·글꼴·외부 라이브러리의 출처와 라이선스, 권리 상태를 적는다. 새 자산을 넣는 규칙, 지운 자산, 이름을 바꾼 항목과 남겨 둔 낮은 위험 항목, 내부 id를 그대로 둔 이유도 여기에 둔다.
-->
# 자산 장부

판매하려면 화면·소리·모델·이름에 남의 저작물과 상표가 없어야 하고, 모든 자산의 출처가 이 문서에 있어야 한다(docs/PRODUCT_PLAN.md 1절). 마지막 점검: 2026-11-28.

## 1. 규칙

- **새 자산은 장부에 먼저 적는다.** 파일 자산(음원, 음성, 이미지, 3D 모델, 글꼴 등)을 저장소에 넣는 커밋에는 이 문서의 3절 표에 한 줄을 함께 넣는다. 한 줄에는 다음을 모두 적는다.
  - 파일 경로(또는 묶음 경로)
  - 출처 주소(내려받은 페이지 URL. 직접 만든 것이면 만든 도구와 명령)
  - 라이선스 이름과 라이선스 원문 주소(예: CC0 1.0, MIT, 구매 계약서 위치)
  - 내려받은 날짜(또는 만든 날짜, YYYY-MM-DD)
  - 상업 이용 상태: `확인함`(라이선스가 판매를 허락함) / `미확인` / `불가`
  - 저작자 표시가 필요하면 표시 문구와 표시하는 곳
- **채울 수 없는 칸이 있으면 넣지 않는다.** 출처를 모르는 파일, 라이선스가 "개인용"이거나 적혀 있지 않은 파일은 넣지 않는다. "나중에 채움" 같은 빈 줄도 두지 않는다.
- **코드로 만든 자산**(WebAudio 합성음, three.js 도형, 캔버스 텍스처, SVG 도형)은 2절에 종류별로 한 줄씩 있다. 새 종류를 만들면 한 줄을 더한다. 직접 짓되 기존 작품(곡, 캐릭터, 로고)을 흉내 내지 않는다.
- **이름도 자산이다.** 무기·카드·좀비·맵·이모트·화면 문구에 다른 게임·영화·브랜드의 고유 이름, 실제 상표, 실제 기업을 떠올리게 하는 이름을 쓰지 않는다. 장르 일반어(산탄총, 저격, 미니건 등)는 된다. 바꾼 기록은 4절.
- **외부 라이브러리**도 3절에 적는다(버전, 주소, 라이선스). importmap에 새 CDN 모듈을 넣으면 `integrity`도 넣는다(index.html).
- 상업 이용이 `미확인`인 자산이 남아 있으면 판매를 시작하지 않는다.

## 2. 코드로 만든 자산 (파일 없음)

모두 이 저장소의 코드가 실행 중에 만든다. 외부 소스 파일을 읽지 않는다.

| 종류 | 위치 | 만드는 방법 | 권리 |
|---|---|---|---|
| 효과음(총성, 발소리, 폭발, UI 소리 등) | `js/fx/audio.js` `DEFS` | WebAudio로 잡음·음정·금속 울림을 쌓아 합성 | 직접 만듦 |
| 이모트 음악 15종 | `js/fx/audio.js` `EMOTE_DEFS` | 직접 쓴 음표·리듬 표를 합성 루프로 렌더(docs/EMOTE_BGM.md) | 직접 만듦. 기존 곡의 선율·리듬을 옮기지 않음(2026-12-01에 4종 추가) |
| 이모트 동작 15종 | `js/engine/emoteanim.js` `DEFS` | 직접 설계한 관절 키프레임(흐름 곡선·손 모양 포함)과 작은 IK | 직접 만듦(2026-11-21에 8종을 새로 설계(4절), 2026-12-01에 하트 날리기·잠깐 휴식·에어 기타·승전 스텝 4종 추가) |
| 시각 효과(총구 섬광, 입자, 탄흔, 속도 줄기 등) | `js/fx/effects.js` | three.js 도형·셰이더·캔버스 텍스처 | 직접 만듦 |
| 무기·소품 모델, 3인칭에서 손에 드는 무기 모형, 1인칭 소매·장갑의 천·가죽 결(대원 장비는 아래 줄) | `js/weapons/viewmodel.js`, `js/engine/decor.js`, `js/engine/operator-gear.js` 등 | three.js 기본 도형을 코드로 조립, 결은 캔버스에 잡음으로 그린 텍스처(`grainTexture`). Blender로 만든 무기 모형이 있으면 그것을 쓰고(3절), 없으면 이 도형으로 그린다 | 직접 만듦. 대원 몸 자체는 파일 자산(3절 `operators.glb`) |
| 대원 17명의 장비 묶음(헤드셋·완장·조끼판·배낭·망토 등), 머리카락·수염·입술, 장비를 몸에 맞춰 옮기기, 체형 보정 표(지금은 쓰지 않음), 대원 재질의 천 결·얼룩 무늬·하이라이트·발광, 이모트 소품(깃발·쌍안경), 이모트 효과 입자(하트·반짝임·색종이·음표·먼지) | `js/engine/operator-prims.js`(도형 도우미), `operator-gear.js`·`operator-kits.js`(장비 묶음·소품), `operator-hair.js`(머리 모양), `operator-fit.js`(장비 맞추기), `operator-build.js`(체형 표), `operator-model.js`(재질), `emote-fx.js`(입자) | 모서리를 깎은 정점색 도형을 코드로 조립. 그림 파일 없이 셰이더가 표면 종류별로 결·무늬·빛을 그린다. 남녀 몸은 3절 `operators.glb`에 있고, 장비는 그 몸을 광선으로 재서 코드로 옮겨 붙이므로 새 모델 파일이 없다(docs/art/CHARACTER_ART.md 5절) | 직접 만듦(2026-12-01). 실존 부대 휘장·상표·실존 위장 무늬, 다른 작품의 캐릭터를 옮기지 않음 |
| 맵 | `js/maps/*.js` | 데이터 표(상자·원통·경사로)와 캔버스 글자 표지판 | 직접 설계. 실제 시설·상용 게임 맵을 옮기지 않음 |
| 맵 꾸밈(얼룩·균열·맨홀·벽보 데칼, 먼 경치 실루엣, 구름·별, 사암 지층, 벽 설비·차·나무 같은 낮은 폴리곤 소품) | `js/engine/dress-atlas.js`, `js/engine/dress-props.js`, `js/engine/surface.js`, `js/engine/materials.js` | 캔버스에 직접 그린 텍스처와 three.js 기본 도형 조립. 내려받는 그림 파일 없음. 벽보에는 실제 글자·상표를 넣지 않고, 숨은 스텐실만 브랜드 글자 파일(`assets/brand/wordmark.png`)을 읽어 물들임 | 직접 만듦 |
| 연속 킬 그림 | `js/ui/multikill.js` | SVG 도형 | 직접 만듦 |
| 화면 아이콘(무기·이모트·버프의 그림 글자) | `js/weapons/defs.js`, `js/core/consts.js` 등의 `icon` | 유니코드 이모지 글자. 그림은 플레이어 기기의 글꼴이 그린다 | 글자 코드만 씀. 그림 파일을 배포하지 않음 |

## 3. 파일 자산과 외부 라이브러리

| 파일 | 출처 | 라이선스 | 날짜 | 상업 이용 | 비고 |
|---|---|---|---|---|---|
| `audio/voice/double.mp3`, `triple.mp3`, `legend.mp3` | `node tools/make-voice.mjs` — Windows 내장 한국어 음성 `Microsoft Heami Desktop`(System.Speech)으로 합성, ffmpeg로 음 높이·음색·크기 다듬음 | Windows 운영체제 사용권에 딸린 음성. 생성한 소리를 상품에 넣어 재배포하는 조건은 확인하지 않음 | 2026-11-10 | **미확인** | 녹음·다른 게임 소리 아님 |
| `audio/voice/quadra.mp3`, `penta.mp3`, `hexa.mp3` | 위와 같은 도구·음성. 문장을 "쿼드 킬!", "5연속 처치!", "6연속 처치!"로 바꿔 다시 만듦 | 위와 같음 | 2026-11-21 | **미확인** | 파일 이름(id)은 그대로 |
| three.js 0.170.0(`three`, `three/addons/`) | https://cdn.jsdelivr.net/npm/three@0.170.0/ (원본 https://github.com/mrdoob/three.js) | MIT (https://github.com/mrdoob/three.js/blob/dev/LICENSE) | 2026-11-07 | 확인함 | index.html importmap, `integrity` 있음. 날짜는 처음 넣은 커밋(37f4109) |
| cannon-es 0.20.0 | https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/ (원본 https://github.com/pmndrs/cannon-es) | MIT (https://github.com/pmndrs/cannon-es/blob/master/LICENSE) | 2026-11-07 | 확인함 | index.html importmap, `integrity` 있음. 날짜는 처음 넣은 커밋(37f4109) |
| `assets/models/operators/operators.glb` (대원 남녀 몸·얼굴 여덟·머리카락 일곱·뼈대·동작 7개, UV 포함·그림 없음, 1,237,380바이트, sha256 `d8ee273b26e8a0f61b82ea0e7e252a5fe4f24023ceafe454b57e67595076757a`) 과 `assets/models/operators/tex/skin.webp`·`cloth.webp`·`hair.webp` (몸 무늬 세 장, 2048², 모든 대원이 같이 씀) | 실제 비율 남녀 몸과 얼굴·머리카락: MakeHuman 자산을 MPFB 2.0.18로 만들어 `tools/models/operators/build_humans.py`(Blender 5.3, 화면 없이)로 맞추고, 무늬는 `tools/models/operators/build_textures.py`가 MakeHuman 그림(살·옷·머리카락·눈)을 모아 다시 그림. Quaternius **Ultimate Modular Men Pack**의 SWAT 뼈대·동작과 `tools/models/operators/build-operators.mjs`로 합침. 원본: https://extensions.blender.org/download/sha256:c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad/add-on-mpfb-v2.0.18.zip (MPFB), https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip (살 무늬·윗옷·눈·속눈썹·눈썹·머리카락), https://files.makehumancommunity.org/asset_packs/pants01/pants01_cc0.zip (건빵 바지 cortu_cargo_pants), https://files.makehumancommunity.org/asset_packs/shoes01/shoes01_cc0.zip (군화 culturalibre_male_boots), https://files.makehumancommunity.org/asset_packs/gloves01/gloves01_cc0.zip (장갑 culturalibre_hero-heroine_gloves_2), https://static.poly.pizza/713f6535-f4f3-4367-a4c6-ced126ae0936.glb (SWAT). 원본 여섯 파일의 sha256과 쓴 자산 목록은 `assets/models/operators/LICENSE.md`와 빌드 도구가 함께 적고, 다르면 도구가 멈춘다 | CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). 근거: MPFB `LICENSE.md` C절(기본 메시·옷·리그 등 자산 CC0)·D절(MPFB로 만든 결과물에 제한 없음), MakeHuman 자산 파일 머리말 "explicitly released as CC0 in september 2020", 커뮤니티 자산 머리말("Cortu Johnstone - CC0", "license CC-0"), Quaternius 팩 페이지 License 칸 CC0(https://quaternius.com/packs/ultimatemodularcharacters.html), poly.pizza 모델 페이지 "Public Domain (CC0)". 법률 문구 원문 `assets/models/operators/CC0-1.0.txt` | 2026-12-04(몸·무늬 원본), 2026-11-21(뼈대·동작) | 확인함 | 저작자 표시 필요 없음. MPFB 프로그램(GPL-3.0-or-later)은 빌드 때 Blender에서 실행만 하고 저장소·게임에 넣지 않음. 얼굴은 실제 인물·특정 캐릭터를 본뜨지 않은 조절값 얼굴. 같은 장갑 묶음의 `gloves_1`은 AGPL3 표시라 쓰지 않음. 같은 팩의 여성 인물은 poly.pizza가 CC-BY로 표시해 쓰지 않음 |
| `assets/models/weapons/<id>-<해시 8자>.glb` (무기 1인칭 모형)와 같은 폴더의 `<id>-<해시 8자>.webp`(같은 모형을 옆에서 그린 상점 카드 그림). 들어 있는 무기·파일 이름·크기·삼각형 수는 `js/weapons/weapon-art-manifest.js` | 직접 만듦: `node tools/models/weapons/build.mjs`가 Blender 5.3.0(화면 없이, scoop `extras/blender`)으로 `tools/models/weapons/<id>.py` 모양 스크립트를 실행하고, 같은 폴더 `kit.py`의 절차 재질(색·닳은 모서리·홈 그늘·미세 요철)을 텍스처로 구워 glb로 내보내고, 같은 장면을 CPU로 그려 상점 그림을 만듦. 외부 모델·텍스처·사진·참고 그림 파일을 하나도 읽지 않음 | 저장소 코드와 같은 권리(직접 만듦). Blender의 GPL은 프로그램에만 적용되고 만든 결과물은 만든 사람 소유(https://www.blender.org/about/license/) | 2026-11-28 | 확인함 | 실제 총기의 모델명·제조사 고유 형태·각인을 옮기지 않은 오리지널 디자인(docs/art/WEAPON_ART.md 4절). 콘셉트 그림을 참고로 쓰더라도 저장소에 넣거나 배포하지 않음 |
| `assets/models/arms/arms-<해시 8자>.glb` (1인칭 팔: 장갑 낀 손 + 아래팔 소매 + 팀 색 띠, 파일 하나). 파일 이름·크기·삼각형 수는 `js/weapons/arms-art-manifest.js` | 직접 만듦: `node tools/models/weapons/build-arms.mjs`가 Blender 5.3.0(화면 없이)으로 `tools/models/weapons/arms.py`를 실행하고, 무기 모형과 같은 `kit.py`의 절차 재질을 텍스처로 구워 glb로 내보냄. 외부 모델·텍스처·사진을 하나도 읽지 않음 | 저장소 코드와 같은 권리(직접 만듦). Blender의 GPL은 프로그램에만 적용되고 만든 결과물은 만든 사람 소유(https://www.blender.org/about/license/) | 2026-12-01 | 확인함 | 실제 장갑·전투복 제품의 상표·무늬를 옮기지 않은 오리지널 디자인. 손은 잡는 굵기에 맞추는 모양 변형 하나를 가진다 |
| `assets/models/operators/paint/<id>.webp` (대원 덧칠 무늬, 대원마다 한 장, 2048×2048, 900 KB 이하. 들어 있는 대원은 `js/engine/operator-paint.js` `PAINTED`, 검사 `npm run check:paint`) | 2026-12-05부터: 소유자가 이미지 생성 도구로 만든 대원 설정화(앞·뒤 한 장, 저장소 밖 `operator-concepts/<id>.png`)를 `python tools/paint/bake_concept.py`가 바인드 자세 투영 칸에 맞춰 구움(docs/art/CHARACTER_ART.md 11절). 옷과 장비, 그리고 얼굴 앞쪽 살(설정화 얼굴을 눈·입술선에 맞춰 다시 뜬 자리, `tools/paint/concept_faces.json`)과 머리선 위 살(설정화 머리카락 색)에 씀. 옆·뒤 머리와 눈알·머리카락 메시는 몸 무늬. 그 전 무늬(`PAINT_STALE`의 셋)는 우리 렌더를 그림 도구로 다시 칠해 `tools/paint/bake.py`로 구운 것. 외부 사진·텍스처·다른 작품 그림을 입력으로 쓰지 않음. 설정화와 그림 도구의 원본 출력은 저장소에 넣지 않음 | 생성 결과물. Google 생성형 AI 추가 약관(https://policies.google.com/terms/generative-ai)에 따라 Google은 생성한 콘텐츠의 소유권을 주장하지 않고, 결과물의 권리는 만든 소유자에게 있다 | 2026-12-05 | 확인함 | 설정화에서도 실존 휘장·상표·실존 위장 무늬·실존 인물·다른 작품 캐릭터를 쓰지 않는다(docs/art/CHARACTER_ART.md 7절). 설정화 오른쪽 아래 구석의 표시는 굽기 전에 바탕색으로 덮는다 |
| `assets/ui/operators/<id>.webp`, `<id>.face.webp` (대원 초상: 카드 480×640 60 KB 이하, 얼굴 256×256 24 KB 이하. 들어 있는 대원은 `js/engine/operator-portraits.js`, 검사 `tests/operator-portraits.test.mjs`) | 우리 원작 대원의 콘셉트 그림(앞모습과 뒷모습을 한 장에, 밝은 회색 바탕)을 Gemini 앱(Google)으로 만들고, 대원마다 다른 자세의 초상(같은 앱으로 콘셉트 그림을 바탕으로 만든 3:4 그림)이 있으면 그것을, 없으면 콘셉트 그림의 앞모습을 `python tools/portraits/cut.py`가 오려 게임 카드 바탕에 얹고 webp로 줄임(docs/art/CHARACTER_ART.md 13절). 콘셉트 그림 원본은 저장소에 넣지 않음(로컬 캐시 폴더) | 생성 결과물. Google 생성형 AI 추가 약관(https://policies.google.com/terms/generative-ai)에 따라 Google은 생성한 콘텐츠의 소유권을 주장하지 않고, 결과물의 권리는 만든 소유자에게 있다. 대원은 우리가 만든 원작 캐릭터라 남의 저작물을 입력으로 쓰지 않음 | 2026-12-05 | 확인함 | 실존 인물, 실존 휘장, 상표, 다른 작품 캐릭터를 본뜨지 않는다(docs/art/CHARACTER_ART.md 7절). 원본 오른쪽 아래의 그림 도구 표시는 뒷모습 쪽이라 쓰지 않는다 |
| `assets/models/operators/meshy/<id>.glb` (대원 통째 몸 19명, 같은 62관절 뼈대에 붙인 실사 몸, 삼각형 약 26,000, 색 무늬 2048 webp + 법선 무늬 1024, 한 파일 2~3 MB. 들어 있는 대원은 `js/engine/operator-look.js` `WHOLE_BODY`, 검사 `npm run qa:hidden -- --only character-art --filter whole`) | 2026-12-05: 대원 설정화(앞·뒤)나 같은 대원의 앞·옆·뒤 그림을 소유자의 Meshy 유료 계정(웹, Meshy 7.5, 멀티 뷰, 울트라 4K)으로 3D 모형으로 만들고, `tools/models/operators/meshy_to_operator.py`(Blender 5.3, 화면 없이)가 줄이고·무늬를 다시 굽고·MakeHuman 몸에서 뼈 무게를 옮겨 게임 몸으로 바꿈. 원본 고해상도 GLB(60~120 MB)는 저장소에 넣지 않음(로컬 캐시 폴더) | 생성 결과물. Meshy 이용 약관상 유료 구독으로 만든 결과물의 권리는 만든 사용자에게 있다(https://www.meshy.ai/terms-of-use). 입력은 우리 원작 대원 그림뿐 | 2026-12-05 | 확인함 | 실존 인물, 실존 휘장, 상표, 다른 작품 캐릭터를 본뜨지 않는다(docs/art/CHARACTER_ART.md 7절). 좀비 모드는 이 몸을 쓰지 않고 블록 대원을 그린다 |
| `fonts/pretendard/PretendardVariable.subset.0~91.woff2` (92개, 약 2.9 MB, 쓰는 글자 범위만 받는 동적 부분 집합) | npm `pretendard@1.3.9` `dist/web/variable/woff2-dynamic-subset/` (원본 https://github.com/orioncactus/pretendard). `css/fps.css`의 `@font-face`가 `unicode-range`로 나눠 부른다 | SIL Open Font License 1.1 — `fonts/pretendard/OFL.txt`(Copyright (c) 2021, Kil Hyung-jin, Reserved Font Name Pretendard), https://openfontlicense.org | 2026-11-21 | 확인함 | 파일을 고치지 않고 그대로 배포(OFL은 다른 소프트웨어와 함께 팔아도 됨. 글꼴만 따로 팔지 않음). 들여온 커밋 6b211c6·2d19fc1 |
| `fonts/jetbrains-mono/JetBrainsMono-latin-wght.woff2` (40,404바이트, sha256 `18be452724bfdc236c074ca94a249a7f41a86752c7d04ab258ce9ed5651f6a7e`) | npm `@fontsource-variable/jetbrains-mono@5.3.0` `files/jetbrains-mono-latin-wght-normal.woff2` (원본 https://github.com/JetBrains/JetBrainsMono) | SIL Open Font License 1.1 — `fonts/jetbrains-mono/OFL.txt`(Copyright 2020 The JetBrains Mono Project Authors) | 2026-11-21 | 확인함 | 라틴 범위 가변 글꼴 하나. 파일 이름만 바꿈. 들여온 커밋 6b211c6 |

안내 음성 6개는 판매 전에 바꿔야 한다. 고를 길(소유자 결정, PRODUCT_PLAN 11절 2번): 직접 녹음(성우와 저작권 양도 계약), 상업 이용이 명시된 음성 합성 서비스로 같은 도구를 다시 돌림, 또는 음성 없이 효과음만.

## 4. 바꾸거나 지운 자산 (2026-11-21, PRODUCT_PLAN 2.1절)

### 지운 파일

| 파일 | 문제 | 처리 |
|---|---|---|
| `audio/emotes/*.bin` 6개(takeL·veggie·crissCross·creamCheese·fromYou·selfie), `audio/emotes/manifest.json` | 출처·권리 기록이 없는 외부 곡을 잘라 암호화한 묶음 | 지움. 이모트 음악은 모두 합성음(2절). 묶는 도구 `tools/pack-emote-audio.mjs`와 풀이 키 `js/fx/emote-key.js`, 음원 읽기 코드도 지움 |

지운 파일은 저장소의 과거 기록에 남아 있다. 기록에서 지우는 일은 PRODUCT_PLAN 2.2절(소유자 작업)이다.

### 새로 만든 이모트 (이름·설명·동작·음악 모두 새로)

| id(그대로) | 예전 이름 | 새 이름 | 새 동작 |
|---|---|---|---|
| `takeL` | L을 가져가 | 작전 성공 | 주먹 찌르기 두 번, 가슴 치기, 두 팔 힘주기 |
| `veggie` | 야채 | 무전 확인 | 귀에 손 대고 끄덕임, 앞을 가리킴, 엄지 |
| `sideToSide` | 사이드 스텝 | 경계 이동 | 낮은 자세로 총을 겨눈 게걸음 |
| `crissCross` | 크리스 크로스 | 몸풀기 | 옆구리 늘이기, 팔다리 털기 |
| `tango` | 탱고 | 제자리 행진 | 무릎 높이 세 걸음, 발 모아 차렷 |
| `creamCheese` | 크림치즈 허니 | 수신호 | 정지·집결·전진·엎드려 수신호 |
| `fromYou` | 당신에게서 | 쌍안경 정찰 | 쌍안경으로 훑고 가리킨 뒤 엄지 |
| `selfie` | 셀카 | 깃발 흔들기 | 큰 깃발을 흔들고 꽂은 뒤 허리에 손 |

### 바꾼 이름 (화면 이름만, id는 그대로)

| 대상 | 예전 | 지금 | 이유 |
|---|---|---|---|
| 무기 `sm_uzi_dual` | UZ-2 듀얼 우지 | TW-2 쌍발 기관단총 | 상표(Uzi) |
| 근접 `ml_case` | 007 가방 | BC-7 서류 가방 | 영화 상표(007) |
| 근접·카드 `ml_yasuo` | 야스오의 검 | 어느 검사의 검 | 다른 게임 캐릭터 이름. 2026-11-21에는 기술 구성(회오리·순간이동 공중 연계)도 지면 충격파로 바꿨다가, 2026-12-02 요청으로 이름은 새 이름 그대로 두고 회오리·공중 연타 동작을 되살렸다(docs/AUGMENTS.md) |
| 무기 `sg_auto` | AS-12 스톰브레이커 | AS-12 템페스트 | 영화 소품 이름 |
| 무기 `gv_gun` | GV-1 중력건 | GV-1 특이점포 | 다른 게임 무기 이름 |
| 무기 `sr_bolt` | SK-7 볼트 | SR-7 볼트 | 실제 기업 연상 |
| 무기 `sg_shorty` | SH-2 쇼티 | SH-2 단축 산탄총 | 다른 게임의 같은 역할 무기 이름 |
| 맵 `jetty` | 울산 … SK-7 선석, 표지판 BERTH SK-7 | 가상 항만 K-7 선석, BERTH K-7 | 실제 지역·기업 시설 연상 |
| 좀비 | 블리츠(갈고리) | 사슬꾼 | 다른 게임 캐릭터 연상 |
| 좀비 | 스피터 | 산성 좀비 | 다른 게임의 같은 역할 좀비 이름 |
| 연속 킬 | 쿼드라 킬 · 펜타 킬 · 헥사 킬 | 쿼드 킬 · 5연속 처치 · 6연속 처치 | 다른 게임의 안내 용어 |
| 설계 문서 | "다른 게임처럼" 식 비교 | 동작 자체로 설명 | 문서에 남의 게임 이름을 쓰지 않음 |

## 5. 내부 id

저장된 휠·구매 기록·서버 가격표(`supabase/schema.sql`)·통신 코드가 id에 묶여 있어 화면 이름만 바꾸고 id는 그대로 둔다. 화면에는 보이지 않는다.

- 이모트: `takeL`, `veggie`, `sideToSide`, `crissCross`, `tango`, `creamCheese`, `fromYou`, `selfie`
- 무기: `sm_uzi_dual`, `ml_yasuo`, `ml_case`, `sg_shorty`, `mg_m249`, `gl_m32`
- 통신·상태: `yasuoSwing`, `yasuoSword`, 안내 음성 파일 id `quadra`·`penta`·`hexa`
- id에서 따온 코드 안 이름(화면에 안 나옴): `SM_UZI_DUAL_PATTERN`, `uziGun`·`UZI_DX`(`js/weapons/viewmodel.js`), `yasuoHits` 같은 질풍검 상태 이름
- 2026-12-01에 새로 지은 id(예전 이름에서 온 것이 아니고 화면 이름과 뜻이 같다)도 같은 것들에 묶여 있어 고정이다. 이모트 `heartPop`·`sitDown`·`airGuitar`·`shuffle`(전송 번호 12~15), 캐릭터 `av_medic`·`av_marksman`·`av_pilot`·`av_specter`·`av_mech`·`av_nova`·`av_baekho`. 캐릭터 id는 처음 7명(`av_trooper`~`av_heavy`)도 마찬가지이고, 서버가 `av_` 머리글자로 장비 칸을 검사한다

id를 바꾸려면 가격표, 저장 데이터 이전, 테스트를 한 번에 바꿔야 한다(POINTS_SOP 사고 참고). 지금은 하지 않는다.

## 6. 남겨 둔 낮은 위험 항목

장르 일반어이거나 화면에 나오지 않아서 그대로 둔 것. 다시 점검할 때 이 목록부터 본다.

| 항목 | 위치 | 판단 |
|---|---|---|
| 게임 이름 "Warhop" | 화면 곳곳, `js/core/brand.js` | 교육 과정 이름과 같음. 이름은 소유자가 정함(PRODUCT_PLAN 3절). 이 장부의 범위 밖 |
| MN-6 미니건, BZ-9 바주카포, M-44 매그넘 | `js/weapons/defs.js` | 무기 종류를 뜻하는 일반어 |
| 호크빌 나이프, 탄토, 구르카 나이프, 카게 카타나 | `js/weapons/defs.js` | 칼 모양을 뜻하는 일반어 |
| 제우스의 번개 | 무기·카드 | 신화. 특정 작품 이름이 아님 |
| 좀비 "마녀" | `js/game/horde/rules.js` | 일반어 |
| 모드 "폭파 미션", 맵 "넥서스" | `js/ui/dom.js`, `js/maps/index.js` | 일반어 |
| 경례, 손 흔들기, 환호 박수 이모트 | `js/core/consts.js` | 일반 동작 |
| 이동 코드의 "Quake" 언급(`moveQuake`, 주석의 `PM_Friction`·`PM_Accelerate`) | `js/engine/movement.js`, `js/core/consts.js` 주석 | 화면에 안 보임. 가속 공식(알고리즘)을 설명하는 이름이다. 원본 소스(GPL)를 옮긴 코드인지는 확인하지 않았다(소유자 확인 필요) |
