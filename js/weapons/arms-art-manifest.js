/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 1인칭 팔(장갑 낀 손 + 아래팔 소매) 모형 파일. tools/models/weapons/build-arms.mjs가 쓴다(손으로 고치지 않는다).
 *          file = assets/models/arms/ 안의 모형 파일 이름(해시 포함), parts = glb의 부품 노드(hand = 손, forearm = 아래팔), band = 팀 색을 입히는 소맷부리 띠 노드,
 *          morph = 손의 모양 변형 이름, grip = [변형 0일 때, 1일 때]의 잡는 반지름(m). 게임이 무기마다의 잡는 굵기에 맞춰 변형 값을 정한다.
 */
export const ARMS_ART = Object.freeze(JSON.parse(JSON.stringify(/* DATA */{
  "file": "arms-679d9958.glb",
  "parts": [
    "hand",
    "forearm"
  ],
  "band": "team_band",
  "morph": "wide",
  "grip": [
    0.012,
    0.0335
  ],
  "bytes": 296828,
  "tris": 3988
}/* END */)));
