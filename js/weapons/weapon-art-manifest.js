/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 1인칭 모형 파일 목록. tools/models/weapons/build.mjs가 쓴다(손으로 고치지 않는다).
 *          file = assets/models/weapons/ 안의 파일 이름(해시 포함), parts = glb에서 따로 움직이는 부품 이름.
 */
export const WEAPON_ART = Object.freeze(JSON.parse(JSON.stringify(/* DATA */{
  "ar_std": {
    "file": "ar_std-6d0d1b92.glb",
    "parts": [
      "mag"
    ],
    "bytes": 700220,
    "tris": 11905
  },
  "pt_std": {
    "file": "pt_std-c4cc2b2c.glb",
    "parts": [
      "slide",
      "mag"
    ],
    "bytes": 366768,
    "tris": 5996
  }
}/* END */)));
