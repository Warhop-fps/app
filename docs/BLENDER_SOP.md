<!--
  Date: 06NOV2026
  Author: Minkyu Jung
  Purpose: 무기 모형 작업에서 소유자가 직접 하는 일의 절차서. Blender 설치·확인, 모형 다시 만들기, 눈으로 보기,
           콘셉트 그림을 만들어 넘기는 방법, 휴대폰 확인, 실패했을 때 할 일을 단계별로 적는다.
-->
# 무기 모형 작업 절차 (SOP)

## 0. 용어

| 말 | 뜻 |
|---|---|
| Blender | 무료 3D 프로그램. 여기서는 창을 띄우지 않고(화면 없이) 스크립트로만 돌린다 |
| glb | 3D 모형 파일 한 개(모양 + 텍스처). 게임이 이 파일을 내려받아 그린다 |
| 굽기(bake) | 닳은 모서리·홈 그늘 같은 계산 결과를 그림(텍스처)으로 저장하는 일. 게임에서는 계산 없이 그림만 붙여서 빠르다 |
| 콘셉트 그림 | 3D로 만들기 전에 모양을 정하는 옆모습 그림. 참고만 하고 저장소에 넣지 않는다 |
| 해시 | 파일 내용에서 뽑은 8글자. 모형이 바뀌면 파일 이름도 바뀌어 사용자 브라우저가 새 파일을 받는다 |

## 1. 값 지도

| 무엇 | 어디 |
|---|---|
| Blender | 이 PC: scoop으로 설치됨(`blender` 명령, 5.3.0). 다른 PC는 2절 |
| 무기 실행 스크립트 | `tools/models/weapons/<무기 id>.py`(계열 생성기를 부르는 몇 줄) |
| 만든 모형 | `assets/models/weapons/<무기 id>-<해시>.glb` |
| 상점 카드 그림 | `assets/models/weapons/<무기 id>-<해시>.webp`(모형과 함께 자동으로 만들어짐) |
| 계열 생성기(모양·색을 고치는 곳) | `tools/models/weapons/rifle.py`·`sniper.py`·`smg.py`·`handgun.py`·`shotgun.py`·`heavy.py`·`special.py`·`launcher.py`·`blade.py`·`thrown.py` |
| 게임이 읽는 목록 | `js/weapons/weapon-art-manifest.js`(자동으로 써짐) |
| 1인칭 팔(장갑·소매) | 스크립트 `tools/models/weapons/arms.py`, 만든 모형 `assets/models/arms/arms-<해시>.glb`, 목록 `js/weapons/arms-art-manifest.js`. 무기마다가 아니라 하나다 |
| 아트 방향·이유 | `docs/art/WEAPON_ART.md` |
| 무기 id와 화면 이름 | `docs/art/WEAPON_ART.md` 3절 표 |
| 그림이 쓰이는 화면 | 상점 카드, 무기 선택 화면(카드·부활 대기 패널·빠른 교체 줄), 마이페이지 장비 칸. 그림이 없으면 선 아이콘 |

## 2. Blender 설치 (다른 PC에서만, 10분)

1. PowerShell을 연다.
2. `scoop bucket add extras` 그다음 `scoop install extras/blender`
   - scoop이 없으면: https://www.blender.org/download/ 에서 Windows **Portable(.zip)**을 받아 풀고, 그 폴더를 PATH에 넣는다.
3. 확인: `blender -b --version` → `Blender 5.3.0`이 나오면 된다.

## 3. 모형 다시 만들기 (무기 하나 1~2분, 전부 40분쯤)

```powershell
cd E:\jobFolder\skala-data\team-project\fps
node tools/models/weapons/build.mjs            # 전부
node tools/models/weapons/build.mjs ar_std     # 하나만
node tools/models/weapons/build-arms.mjs       # 팔(장갑·소매)만
npm test                                       # 끝에 fail 0
```

성공하면 `ar_std: ar_std-xxxxxxxx.glb 630 KB, 삼각형 8180개, 그림 10 KB, 47초` 같은 줄이 나온다. 상점 카드 그림도 함께 새로 만들어진다.

## 4. 눈으로 보기

**옆모습 그림**(창을 띄우지 않음, 30초):
```powershell
blender -b --factory-startup -P tools/models/weapons/preview.py -- assets/models/weapons/ar_std-xxxxxxxx.glb $env:TEMP\preview
explorer $env:TEMP\preview
```

**Blender 창으로 돌려 보기**(선택):
1. Blender를 연다 → 파일 → 가져오기 → glTF 2.0 → glb 파일.
2. 화면 위 오른쪽의 동그란 단추 넷 중 셋째(재질 미리보기)를 누르면 텍스처가 보인다.
3. 고치고 싶은 곳은 **Blender에서 직접 고치지 말고** 화면을 캡처해 보내 준다. 모양은 스크립트가 정본이라, 창에서 고친 것은 다음 빌드에서 사라진다.

**게임 화면**: 그래픽 카드 문제(블루스크린) 때문에 이 PC에서 게임을 브라우저로 띄우지 않는다. 화면 확인은 헤드리스 QA 사진으로 한다: `npm run qa:hidden -- --only weapon-art`를 돌리면 끝에 사진 폴더가 찍힌다(`shop-art-*.png` = 상점 카드, `vm-<무기 id>.png` = 1인칭, `-ads` = 조준, `-reload` = 재장전 중, `-draw30`·`-draw70` = 긴 칼을 꺼내는 중, `-code…` = 같은 칼을 코드 도형으로 그린 비교 사진). 무기 선택·마이페이지의 그림은 `npm run qa:hidden -- --only menus`의 `menus-quick-start-loadout.png`·`menus-mypage-gear.png`. 팔은 `npm run qa:hidden -- --only weapon-art --filter arms`의 `arms-<무기 id>.png`(HUD를 숨기고 찍는다).

## 5. 콘셉트 그림 만들어 넘기기 (선택, 계열당 5분)

1. 받은 프롬프트 모음에서 계열 하나를 골라 이미지 생성 도구에 붙여 넣는다.
2. 결과 중 **윤곽이 가장 또렷한 것** 한 장을 고른다(세부보다 윤곽).
3. 그대로 대화에 첨부하고 "이 계열은 이걸로"라고 적는다. 여러 장이면 마음에 드는 부분을 한 줄씩 적는다(예: "개머리는 2번, 총열덮개는 1번").
4. 고르지 말아야 할 것: 실제 총과 똑같아 보이는 것, 글자·로고가 박힌 것, 배경이 복잡한 것.
5. 받은 그림은 저장소에 넣지 않는다(권리 규칙: `docs/art/WEAPON_ART.md` 4절).

## 6. 휴대폰 확인 (배포 뒤 5분)

1. 휴대폰으로 게임을 열고 연습 모드에 들어간다.
2. RX-4 소총과 P-9 권총을 번갈아 든다. 첫 교체 때 0.5초 넘게 멈추면 알려 준다(텍스처 첫 업로드 시간).
3. 총이 하얗거나 회색 덩어리면 알려 준다(텍스처를 못 읽어 코드 도형으로 그린 것일 수 있음).

## 7. 실패 표

| 증상 | 원인 | 할 일 |
|---|---|---|
| `blender`를 찾을 수 없음 | PATH에 없음 | 새 PowerShell 창을 열거나 `$env:BLENDER="C:\...\blender.exe"`를 주고 다시 |
| `Blender가 모형을 만들지 못했어요` | 스크립트 오류 | 출력 마지막 30줄을 그대로 보내 준다 |
| `npm test`에서 weapon-art 실패 | 목록과 파일이 어긋남(손으로 지우거나 고침) | `node tools/models/weapons/build.mjs`를 다시 돌린다 |
| 게임에서 흰 총 | 텍스처를 못 읽음 | 브라우저 콘솔의 `[weapons]` 줄을 캡처해 보낸다. 게임은 코드 도형으로 계속 돈다 |
| 배포했는데 옛 모양 | 파일 이름이 안 바뀜 | 손으로 glb를 덮어쓴 경우. `build.mjs`로 다시 만들면 이름이 바뀐다 |
