/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 무기 1인칭 모형 파일 목록. tools/models/weapons/build.mjs가 쓴다(손으로 고치지 않는다).
 *          file = assets/models/weapons/ 안의 모형 파일 이름(해시 포함), thumb = 같은 폴더의 상점 그림, parts = glb에서 따로 움직이는 부품 이름.
 *          shopOnly = 상점 그림만 있는 무기(1인칭은 코드 도형).
 */
export const WEAPON_ART = Object.freeze(JSON.parse(JSON.stringify(/* DATA */{
  "ar_burst": {
    "file": "ar_burst-ea49f0be.glb",
    "thumb": "ar_burst-da1aea64.webp",
    "parts": [
      "mag"
    ],
    "bytes": 591492,
    "tris": 7436
  },
  "ar_line": {
    "file": "ar_line-304b7851.glb",
    "thumb": "ar_line-4de346bc.webp",
    "parts": [
      "mag"
    ],
    "bytes": 730624,
    "tris": 10234
  },
  "ar_rapid": {
    "file": "ar_rapid-8fe0cc4c.glb",
    "thumb": "ar_rapid-2a84ba34.webp",
    "parts": [
      "mag"
    ],
    "bytes": 615400,
    "tris": 7728
  },
  "ar_std": {
    "file": "ar_std-6c0cdc64.glb",
    "thumb": "ar_std-96dc8242.webp",
    "parts": [
      "mag"
    ],
    "bytes": 645260,
    "tris": 8180
  },
  "dm_mark": {
    "file": "dm_mark-552e6b71.glb",
    "thumb": "dm_mark-15dda8cd.webp",
    "parts": [
      "mag"
    ],
    "bytes": 702588,
    "tris": 9644
  },
  "fl_horde": {
    "file": "fl_horde-9f8a2920.glb",
    "thumb": "fl_horde-a959a003.webp",
    "parts": [
      "mag"
    ],
    "bytes": 590580,
    "tris": 7516
  },
  "gl_m32": {
    "file": "gl_m32-3d35df44.glb",
    "thumb": "gl_m32-3e7a6510.webp",
    "parts": [
      "cylinder"
    ],
    "bytes": 478396,
    "tris": 5868
  },
  "gr_bowling": {
    "file": "gr_bowling-459ac466.glb",
    "thumb": "gr_bowling-30a78324.webp",
    "parts": [
      "nade"
    ],
    "bytes": 44052,
    "tris": 924
  },
  "gr_flash": {
    "file": "gr_flash-8c00bd08.glb",
    "thumb": "gr_flash-294f9dad.webp",
    "parts": [
      "nade",
      "pin"
    ],
    "bytes": 131636,
    "tris": 1316
  },
  "gr_frag": {
    "file": "gr_frag-245d62ae.glb",
    "thumb": "gr_frag-59db5d51.webp",
    "parts": [
      "nade",
      "pin"
    ],
    "bytes": 122148,
    "tris": 1388
  },
  "gr_molotov": {
    "file": "gr_molotov-82c24ae9.glb",
    "thumb": "gr_molotov-37140f7e.webp",
    "parts": [
      "nade"
    ],
    "bytes": 38360,
    "tris": 384
  },
  "gr_smoke": {
    "file": "gr_smoke-00b672b5.glb",
    "thumb": "gr_smoke-ae6991bc.webp",
    "parts": [
      "nade",
      "pin"
    ],
    "bytes": 105016,
    "tris": 1108
  },
  "gv_gun": {
    "file": "gv_gun-f4d78697.glb",
    "thumb": "gv_gun-e04ae400.webp",
    "parts": [
      "mag",
      "spin"
    ],
    "bytes": 425240,
    "tris": 5420
  },
  "mg_m249": {
    "file": "mg_m249-d936b073.glb",
    "thumb": "mg_m249-af473b98.webp",
    "parts": [
      "mag",
      "cover"
    ],
    "bytes": 746336,
    "tris": 11244
  },
  "mg_minigun": {
    "file": "mg_minigun-19904b03.glb",
    "thumb": "mg_minigun-94d89e9b.webp",
    "parts": [
      "spin",
      "mag"
    ],
    "bytes": 529796,
    "tris": 6524
  },
  "ml_case": {
    "file": "ml_case-f217e926.glb",
    "thumb": "ml_case-dd1591d2.webp",
    "parts": [],
    "bytes": 205384,
    "tris": 3724
  },
  "ml_gurkha": {
    "file": "ml_gurkha-bbdc793c.glb",
    "thumb": "ml_gurkha-cf0bedaf.webp",
    "parts": [
      "blade"
    ],
    "bytes": 68404,
    "tris": 872
  },
  "ml_katana": {
    "file": "ml_katana-a23d2bac.glb",
    "thumb": "ml_katana-dd9346b0.webp",
    "parts": [
      "blade",
      "saya"
    ],
    "bytes": 288064,
    "tris": 5860
  },
  "ml_knife": {
    "file": "ml_knife-4dde6f87.glb",
    "thumb": "ml_knife-ece03359.webp",
    "parts": [
      "blade"
    ],
    "bytes": 87092,
    "tris": 1098
  },
  "ml_saw": {
    "file": "ml_saw-f690ab8c.glb",
    "thumb": "ml_saw-7c75b698.webp",
    "parts": [
      "chainTop",
      "chainBot"
    ],
    "bytes": 343676,
    "tris": 2916
  },
  "ml_tanto": {
    "file": "ml_tanto-9504b894.glb",
    "thumb": "ml_tanto-73aecf7a.webp",
    "parts": [
      "blade"
    ],
    "bytes": 116064,
    "tris": 1668
  },
  "ml_yasuo": {
    "file": "ml_yasuo-12cb8220.glb",
    "thumb": "ml_yasuo-7555448f.webp",
    "parts": [
      "blade",
      "saya"
    ],
    "bytes": 296980,
    "tris": 6236
  },
  "pn_air": {
    "file": "pn_air-a0486fe2.glb",
    "thumb": "pn_air-be90770e.webp",
    "parts": [
      "mag"
    ],
    "bytes": 291552,
    "tris": 3180
  },
  "pt_inf": {
    "file": "pt_inf-56069713.glb",
    "thumb": "pt_inf-27662372.webp",
    "parts": [
      "cylinder",
      "hammer"
    ],
    "bytes": 344532,
    "tris": 3876
  },
  "pt_magnum": {
    "file": "pt_magnum-a7e74787.glb",
    "thumb": "pt_magnum-4eb3b096.webp",
    "parts": [
      "cylinder",
      "hammer"
    ],
    "bytes": 362436,
    "tris": 3876
  },
  "pt_std": {
    "file": "pt_std-fb9f5faa.glb",
    "thumb": "pt_std-98de316c.webp",
    "parts": [
      "slide",
      "mag"
    ],
    "bytes": 346768,
    "tris": 5174
  },
  "rg_horde": {
    "file": "rg_horde-a452b124.glb",
    "thumb": "rg_horde-c232396c.webp",
    "parts": [
      "mag"
    ],
    "bytes": 460628,
    "tris": 6784
  },
  "rl_b9": {
    "file": "rl_b9-b115585d.glb",
    "thumb": "rl_b9-83dabc71.webp",
    "parts": [
      "rocket"
    ],
    "bytes": 322292,
    "tris": 4280
  },
  "sg_auto": {
    "file": "sg_auto-519229dd.glb",
    "thumb": "sg_auto-a168e383.webp",
    "parts": [
      "mag"
    ],
    "bytes": 553416,
    "tris": 6528
  },
  "sg_bx12": {
    "file": "sg_bx12-96fe7822.glb",
    "thumb": "sg_bx12-e4759eda.webp",
    "parts": [
      "pump",
      "shell"
    ],
    "bytes": 420044,
    "tris": 6388
  },
  "sg_double": {
    "file": "sg_double-8a0acbc4.glb",
    "thumb": "sg_double-a7e43933.webp",
    "parts": [
      "barrels",
      "shell"
    ],
    "bytes": 281108,
    "tris": 3184
  },
  "sg_pump": {
    "file": "sg_pump-44209848.glb",
    "thumb": "sg_pump-d2fe9c16.webp",
    "parts": [
      "pump",
      "shell"
    ],
    "bytes": 395312,
    "tris": 5976
  },
  "sg_random": {
    "file": "sg_random-222a15da.glb",
    "thumb": "sg_random-d047036d.webp",
    "parts": [
      "mag"
    ],
    "bytes": 546840,
    "tris": 7088
  },
  "sg_shorty": {
    "file": "sg_shorty-d6f74319.glb",
    "thumb": "sg_shorty-bff5a2d8.webp",
    "parts": [
      "barrels",
      "shell"
    ],
    "bytes": 295012,
    "tris": 3092
  },
  "sk_stake": {
    "file": "sk_stake-299ed3dd.glb",
    "thumb": "sk_stake-f7ea2cc3.webp",
    "parts": [
      "stake"
    ],
    "bytes": 344168,
    "tris": 5016
  },
  "sm_uzi_dual": {
    "file": "sm_uzi_dual-5b78d8e3.glb",
    "thumb": "sm_uzi_dual-60905bbc.webp",
    "parts": [
      "right",
      "left",
      "mag",
      "magL"
    ],
    "bytes": 556796,
    "tris": 6664
  },
  "sm_vx3": {
    "file": "sm_vx3-f8a921ab.glb",
    "thumb": "sm_vx3-6a779389.webp",
    "parts": [
      "mag"
    ],
    "bytes": 476936,
    "tris": 5882
  },
  "sr_bolt": {
    "file": "sr_bolt-836761cd.glb",
    "thumb": "sr_bolt-3aac8521.webp",
    "parts": [
      "mag",
      "bolt"
    ],
    "bytes": 665656,
    "tris": 8572
  },
  "sr_heavy": {
    "file": "sr_heavy-16a1558c.glb",
    "thumb": "sr_heavy-584929ac.webp",
    "parts": [
      "mag",
      "bolt"
    ],
    "bytes": 656528,
    "tris": 8756
  },
  "sr_swift": {
    "file": "sr_swift-313a596c.glb",
    "thumb": "sr_swift-faab6e71.webp",
    "parts": [
      "mag",
      "bolt"
    ],
    "bytes": 590288,
    "tris": 7052
  },
  "sr_twin": {
    "file": "sr_twin-060db028.glb",
    "thumb": "sr_twin-f68cb2e1.webp",
    "parts": [
      "mag",
      "bolt",
      "stage"
    ],
    "bytes": 686380,
    "tris": 9132
  },
  "th_axe": {
    "file": "th_axe-f38cda6f.glb",
    "thumb": "th_axe-cb69a4bb.webp",
    "parts": [
      "axe"
    ],
    "bytes": 64348,
    "tris": 716
  },
  "zs_bolt": {
    "file": "zs_bolt-78c0fde5.glb",
    "thumb": "zs_bolt-18d9ad3c.webp",
    "parts": [
      "bolt"
    ],
    "bytes": 87536,
    "tris": 1240
  }
}/* END */)));
