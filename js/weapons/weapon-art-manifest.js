/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 1인칭 모형 파일 목록. tools/models/weapons/build.mjs가 쓴다(손으로 고치지 않는다).
 *          file = assets/models/weapons/ 안의 파일 이름(해시 포함), parts = glb에서 따로 움직이는 부품 이름.
 */
export const WEAPON_ART = Object.freeze(JSON.parse(JSON.stringify(/* DATA */{
  "ar_burst": {
    "file": "ar_burst-1ea066d8.glb",
    "parts": [
      "mag"
    ],
    "bytes": 624096,
    "tris": 10300
  },
  "ar_line": {
    "file": "ar_line-b4e05f08.glb",
    "parts": [
      "mag"
    ],
    "bytes": 894448,
    "tris": 16118
  },
  "ar_rapid": {
    "file": "ar_rapid-571df079.glb",
    "parts": [
      "mag"
    ],
    "bytes": 663308,
    "tris": 11136
  },
  "ar_std": {
    "file": "ar_std-89570b08.glb",
    "parts": [
      "mag"
    ],
    "bytes": 712472,
    "tris": 12908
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
