# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 기본 권총(pt_std, 화면 이름 P-9)의 1인칭 모형. 공용 도구 kit.py로 모양을 적고 굽고 glb로 내보낸다.
#          크기·손 위치·슬라이드 위치(0, 0.032, -0.07)는 js/weapons/viewmodel.js buildPtStd()와 같다.
#          움직이는 부품: slide(사격 때 뒤로), mag(재장전 때 빠짐). 디자인 기준은 docs/art/WEAPON_ART.md 2절.
#
#   blender -b --factory-startup -P tools/models/weapons/pt_std.py -- assets/models/weapons

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from kit import box, cut, cutter_box, cyl, empty, finish, profile, section  # noqa: E402

WID = 'pt_std'
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(os.getcwd(), 'assets', 'models', 'weapons')
os.makedirs(OUT, exist_ok=True)

kit.reset()
SL = finish('steel')          # 슬라이드(질화 처리 강철, 어두운 회색)
PO = finish('polymer')        # 몸통 프레임
GR = finish('grip')           # 손잡이 결
BR = finish('bright')         # 총열 윗면(밝은 강철)
TRI = kit.plain('tritium', (0.55, 1.0, 0.35), emit=4.0)

# ── 슬라이드(부품 'slide'): 윗모서리 모따기, 앞·뒤 홈, 배출구 ──────
SX, SY, SZ = 0.0, 0.032, -0.07           # 빌더의 slide 그룹 위치
def S(z, y):
    return (SZ + z, SY + y)

slide = section('slide', [(-0.015, SY - 0.016), (0.015, SY - 0.016), (0.015, SY + 0.009), (0.0105, SY + 0.016), (-0.0105, SY + 0.016), (-0.015, SY + 0.009)],
                SZ - 0.095, SZ + 0.095, SL, bev=0.0012)
serr = []
for i in range(6):                       # 뒤쪽 홈(손가락으로 당기는 곳)
    z = SZ + 0.058 + i * 0.0068
    for sx in (1, -1):
        serr.append(cutter_box((0.003, 0.02, 0.0028), (sx * 0.015, SY - 0.001, z)))
for i in range(4):                       # 앞쪽 홈
    z = SZ - 0.084 + i * 0.0068
    for sx in (1, -1):
        serr.append(cutter_box((0.003, 0.016, 0.0028), (sx * 0.015, SY - 0.003, z)))
serr.append(cutter_box((0.012, 0.012, 0.042), (0.009, SY + 0.012, SZ - 0.012)))     # 배출구(오른쪽 위)
serr.append(cutter_box((0.014, 0.008, 0.02), (0, SY - 0.016, SZ - 0.088)))          # 앞 아래(총열 고리가 보이는 곳)
cut(slide, serr)
# 슬라이드 앞 끝을 비스듬히(앞이 좁아 보이게)
cut(slide, [cutter_box((0.04, 0.03, 0.02), (0, SY + 0.016 + 0.009, SZ - 0.095 - 0.004))])
# 가늠자·가늠쇠와 빛나는 점
box('rear_sight', (0.022, 0.008, 0.008), (0, SY + 0.02, SZ + 0.085), SL, bev=0.0012)
cut(kit.bpy.data.objects['rear_sight'], [cutter_box((0.0045, 0.006, 0.012), (0, SY + 0.0235, SZ + 0.085))])
box('front_sight', (0.005, 0.008, 0.006), (0, SY + 0.02, SZ - 0.086), SL, bev=0.0008)
box('dot_f', (0.0025, 0.0025, 0.0012), (0, SY + 0.0215, SZ - 0.0893), TRI, bev=0)
box('dot_l', (0.0025, 0.0025, 0.0012), (-0.0065, SY + 0.0215, SZ + 0.0896), TRI, bev=0)
box('dot_r', (0.0025, 0.0025, 0.0012), (0.0065, SY + 0.0215, SZ + 0.0896), TRI, bev=0)
# 배출구 안에 보이는 총열 윗면
box('hood', (0.0105, 0.004, 0.04), (0, SY + 0.0095, SZ - 0.012), BR, bev=0.0008)
kit.join_into(slide, [kit.bpy.data.objects[n] for n in ('rear_sight', 'front_sight', 'hood')])
cyl('barrel_tip', 0.0062, 0.012, (0, SY + 0.002, SZ - 0.094), BR, 'z', 16)
kit.join_into(slide, [kit.bpy.data.objects['barrel_tip']])

# ── 프레임: 먼지 덮개 레일, 방아쇠울, 손잡이(결·손바닥 받침) ─────
frame = profile('frame', [(-0.146, 0.012), (0.026, 0.016), (0.032, -0.006), (0.03, -0.014), (-0.03, -0.016), (-0.146, -0.008)], 0.028, PO, bev=0.0018)
cut(frame, [cutter_box((0.03, 0.004, 0.006), (0, -0.0095, -0.13 + k * 0.012)) for k in range(3)] +
    [cutter_box((0.0035, 0.0045, 0.11), (sx * 0.014, 0.004, -0.085)) for sx in (1, -1)])   # 레일 홈·옆 홈
profile('tguard', [(-0.062, -0.014), (-0.018, -0.014), (-0.018, -0.04), (-0.054, -0.04), (-0.062, -0.03)], 0.012, PO, bev=0.0016,
        holes=[[(-0.056, -0.017), (-0.022, -0.017), (-0.022, -0.035), (-0.051, -0.035), (-0.056, -0.028)]])
profile('trigger', [(-0.04, -0.014), (-0.035, -0.014), (-0.036, -0.024), (-0.033, -0.031), (-0.037, -0.032), (-0.041, -0.024)], 0.0055, PO, bev=0.0006)
grip = profile('grip', [(-0.022, -0.012), (0.026, -0.012), (0.034, -0.02), (0.056, -0.09), (0.054, -0.1), (0.014, -0.106), (0.01, -0.094),
                        (-0.004, -0.05), (-0.014, -0.03)], 0.031, GR, bev=0.004, seg=3, angle=25)
profile('beaver', [(0.02, -0.004), (0.046, 0.0), (0.05, -0.006), (0.034, -0.016), (0.022, -0.014)], 0.024, PO, bev=0.003)
box('slide_stop', (0.003, 0.005, 0.024), (-0.0155, -0.004, -0.018), SL, bev=0.0008)
box('mag_btn', (0.003, 0.008, 0.008), (-0.0158, -0.022, -0.012), SL, bev=0.0008)
box('takedown', (0.003, 0.004, 0.01), (0.0145, 0.004, -0.05), SL, bev=0.0008)

# ── 탄창(부품 'mag'): 손잡이 안 몸통은 숨고 바닥판만 보인다 ─────────
mag = profile('mag', [(-0.006, -0.05), (0.03, -0.05), (0.056, -0.104), (0.02, -0.11)], 0.021, SL, bev=0.001)
base = profile('mag_base', [(0.012, -0.103), (0.06, -0.095), (0.064, -0.104), (0.06, -0.112), (0.016, -0.118)], 0.029, PO, bev=0.0022)
kit.join_into(mag, [base])

for n in ('dot_f', 'dot_l', 'dot_r'):          # 빛나는 점은 굽지 않는 재질이라 따로 두고 슬라이드에 매단다
    kit.parent_keep(kit.bpy.data.objects[n], slide)
empty('muzzle', (0, 0.034, -0.172))
kit.bake_and_export(WID, OUT, size=1024, parts=('slide', 'mag'))
