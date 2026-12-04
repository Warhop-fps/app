# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 권총 계열 생성기(pt_std 자동 권총, pt_magnum 회전식, pt_inf 무한의 매그넘). 콘셉트 그림의 윤곽·비율·색을 따르되 권리 규칙에 따라 슬라이드 홈(넓은 곧은 홈 + 옆 창)과
#          손잡이 모양은 고유하게 바꿨다. 손·슬라이드·약실 뭉치·공이치기 자리는 js/weapons/viewmodel.js의 buildPtStd·buildPtMagnum과 같다.
#          움직이는 부품: pt_std = slide, mag / pt_magnum·pt_inf = cylinder(z축 회전), hammer(x축 회전).
#          pt_inf(좀비 전설 증강 전용)는 pt_magnum과 같은 모양에 금빛 뼈대·검은 손잡이·금빛 탄 밑동이다.

import math

import kit
import gunparts as gp
from kit import box, boxes, cut, cutter_box, cutter_slot, cyl, empty, finish, lathe, pipe, plain, profile, section


def _auto(out):
    SL, FR, GR, ST, BR = finish('darkgrey'), finish('polymer'), finish('grip'), finish('steel'), finish('bright')
    TRI = plain('tritium', (0.45, 1.0, 0.30), emit=4.0)
    SX, SY, SZ = 0.0, 0.032, -0.07                      # 빌더의 slide 묶음 자리
    # ── 슬라이드(부품 'slide'): 넓은 곧은 홈 넷(뒤)·셋(앞), 옆 창, 배출구 ──
    slide = section('slide', [(-0.015, SY - 0.016), (0.015, SY - 0.016), (0.015, SY + 0.008), (0.0108, SY + 0.016), (-0.0108, SY + 0.016), (-0.015, SY + 0.008)],
                    SZ - 0.095, SZ + 0.095, SL, bev=0.0012)
    cs = []
    for i in range(4):
        for sx in (1, -1):
            cs.append(cutter_box((0.0028, 0.019, 0.0048), (sx * 0.015, SY - 0.004, SZ + 0.05 + i * 0.0105)))
    for i in range(3):
        for sx in (1, -1):
            cs.append(cutter_box((0.0028, 0.019, 0.0048), (sx * 0.015, SY - 0.004, SZ - 0.086 + i * 0.0105)))
    for sx in (1, -1):                                  # 옆 창(안의 밝은 총열이 보인다)
        cs.append(cutter_slot(0.04, 0.0075, 0.008, (sx * 0.015, SY + 0.001, SZ - 0.03), axis='z', side='x', steps=5))
    cs.append(cutter_box((0.012, 0.012, 0.04), (0.009, SY + 0.012, SZ + 0.012)))      # 배출구(오른쪽 위)
    cut(slide, cs)
    cut(slide, [cutter_box((0.04, 0.03, 0.02), (0, SY + 0.016 + 0.0095, SZ - 0.095 - 0.004))])   # 앞 끝 윗모서리
    rear = box('rear_sight', (0.022, 0.0085, 0.009), (0, SY + 0.02, SZ + 0.084), SL, bev=0.0012)
    cut(rear, [cutter_box((0.0046, 0.006, 0.012), (0, SY + 0.0238, SZ + 0.084))])
    front = box('front_sight', (0.0048, 0.008, 0.008), (0, SY + 0.0198, SZ - 0.084), SL, bev=0.0008)
    inner = cyl('slide_barrel', 0.0068, 0.172, (0, SY + 0.001, SZ - 0.004), BR, 'z', 14, bev=0)
    tip = pipe('barrel_tip', 0.0068, 0.0046, 0.012, (0, SY + 0.001, SZ - 0.094), ST, 'z', 14)
    kit.group('slide', [slide, rear, front, inner, tip])
    for n, p in (('dot_f', (0, SY + 0.0215, SZ - 0.0884)), ('dot_l', (-0.0066, SY + 0.0216, SZ + 0.0888)), ('dot_r', (0.0066, SY + 0.0216, SZ + 0.0888))):
        d = box(n, (0.0024, 0.0024, 0.0012), p, TRI, bev=0)
        kit.parent_keep(d, slide)

    # ── 프레임: 아래 레일, 각진 방아쇠울, 손잡이(앞 손가락 턱 하나·뒤 손바닥 턱) ──
    frame = profile('frame', [(-0.146, 0.0165), (0.028, 0.0165), (0.036, 0.004), (0.034, -0.014), (-0.03, -0.016), (-0.07, -0.012), (-0.146, -0.01)], 0.0285, FR, bev=0.0018)
    cut(frame, [cutter_box((0.0034, 0.0046, 0.11), (sx * 0.0142, 0.004, -0.085)) for sx in (1, -1)])
    boxes('rail_teeth', [((0.0285, 0.0034, 0.006), (0, -0.0118, -0.134 + i * 0.0125)) for i in range(4)], FR)
    gp.trigger_group('tguard', -0.014, -0.066, -0.016, FR, FR, drop=0.027, w=0.012, tz=-0.036)
    gp_pts = [(-0.024, -0.012), (0.028, -0.012), (0.036, -0.02), (0.039, -0.038), (0.05, -0.066), (0.057, -0.094), (0.054, -0.103), (0.014, -0.109), (0.01, -0.098),
              (0.002, -0.07), (-0.004, -0.052), (-0.002, -0.044), (-0.014, -0.03)]
    profile('grip', gp_pts, 0.031, FR, bev=0.0048, seg=3, angle=25)
    for sx in (1, -1):                                  # 결이 있는 옆 판(둥근 모서리 사각 + 나사 둘)
        profile('grip_panel', [(0.006, -0.032), (0.03, -0.03), (0.046, -0.086), (0.018, -0.092)], 0.0022, GR, x=sx * 0.0155, bev=0.0008, seg=1)
    gp.studs('grip_scr', [(sx * 0.0168, y, z, 0.0026, 0.0016) for (z, y) in ((0.014, -0.04), (0.034, -0.082)) for sx in (1, -1)], ST, 'x', 6)
    profile('slide_stop', [(-0.03, 0.0), (-0.006, -0.001), (-0.004, -0.006), (-0.03, -0.006)], 0.003, ST, x=-0.0156, bev=0.0008)
    box('takedown', (0.003, 0.0045, 0.012), (0.0153, 0.003, -0.05), ST, bev=0.0008)
    box('mag_btn', (0.003, 0.008, 0.008), (-0.0158, -0.024, -0.014), ST, bev=0.001)

    # ── 탄창(부품 'mag'): 손잡이 속 몸통은 숨고 바닥판만 보인다 ──
    mag = profile('mag', [(-0.006, -0.05), (0.03, -0.05), (0.056, -0.104), (0.02, -0.11)], 0.021, ST, bev=0.001)
    base = profile('mag_base', [(0.01, -0.105), (0.058, -0.098), (0.064, -0.106), (0.06, -0.116), (0.014, -0.122)], 0.0295, FR, bev=0.0022)
    kit.group('mag', [mag, base])
    empty('muzzle', (0, 0.034, -0.172))
    kit.bake_and_export('pt_std', out, size=1024, parts=('slide', 'mag'))


def _revolver(out, wid='pt_magnum'):
    inf = wid == 'pt_inf'
    FRM, CYL, GR, ST, BRS = finish('gold' if inf else 'olive'), finish('blued'), finish('lacquer' if inf else 'grip'), finish('steel'), finish('gold' if inf else 'brass')
    TRI = plain('tritium', (0.45, 1.0, 0.30), emit=4.0)
    BY = 0.018
    # ── 총열 덮개(위아래 레일이 달린 각진 통)와 총구 ──
    sh = section('shroud', [(-0.0118, -0.014), (0.0118, -0.014), (0.0136, -0.008), (0.0136, 0.03), (0.0096, 0.0375), (-0.0096, 0.0375), (-0.0136, 0.03), (-0.0136, -0.008)],
                 -0.25, -0.064, FRM, bev=0.0012)
    cut(sh, [cutter_box((0.0022, 0.0024, 0.15), (sx * 0.0136, 0.0055, -0.165)) for sx in (1, -1)] +
        [cutter_slot(0.028, 0.006, 0.004, (sx * 0.0136, -0.004, -0.1), axis='z', side='x', steps=5) for sx in (1, -1)])
    gp.rail('top_rail', -0.24, -0.078, 0.0375, FRM, w=0.016, h=0.0052, pitch=0.0115)
    boxes('low_rail', [((0.0236, 0.0036, 0.0062), (0, -0.0152, -0.238 + i * 0.0125)) for i in range(9)], FRM)
    pipe('muzzle_ring', 0.0088, 0.0056, 0.008, (0, BY, -0.251), ST, 'z', 16)
    pipe('lug_ring', 0.0058, 0.0032, 0.006, (0, -0.002, -0.251), ST, 'z', 12)
    profile('front_sight', [(-0.246, 0.0375), (-0.226, 0.0375), (-0.23, 0.05), (-0.243, 0.05)], 0.005, ST, bev=0.0006)
    d = box('dot_f', (0.0026, 0.0026, 0.0012), (0, 0.0478, -0.2306), TRI, bev=0)
    kit.rot(d, 'x', -18, (0, 0.0478, -0.2306))
    gp.studs('shroud_scr', [(sx * 0.0142, -0.002, z, 0.0034, 0.002) for z in (-0.082, -0.128) for sx in (1, -1)], ST, 'x', 6)
    # ── 뼈대(약실 창) ──
    profile('frame', [(-0.066, 0.041), (0.03, 0.041), (0.05, 0.03), (0.057, 0.01), (0.052, -0.012), (0.012, -0.018), (-0.018, -0.018), (-0.03, -0.008), (-0.066, -0.01)], 0.024, FRM, bev=0.0016,
            holes=[[(-0.06, 0.036), (0.0, 0.036), (0.0, -0.0085), (-0.06, -0.0085)]])
    box('rear_sight', (0.016, 0.007, 0.014), (0, 0.0445, 0.026), ST, bev=0.001)
    profile('latch', [(0.012, 0.012), (0.03, 0.012), (0.03, 0.002), (0.016, 0.002)], 0.004, ST, x=-0.0128, bev=0.001)
    cyl('crane', 0.0052, 0.03, (0, -0.012, -0.05), FRM, 'x', 10, bev=0.0006)
    # ── 약실 뭉치(부품 'cylinder'): 중심 = 빌더의 묶음 자리. 홈 여섯, 뒤쪽 황동 탄 밑동 ──
    cx, cy, cz = 0.0, 0.0135, -0.03
    c = lathe('cylinder', [(0, -0.028), (0.0205, -0.028), (0.0225, -0.025), (0.0225, 0.025), (0.0205, 0.028), (0, 0.028)], CYL, 'z', 24, (cx, cy, cz))
    cs = []
    for i in range(6):
        a = math.radians(i * 60 + 30)
        cs.append(kit.cyl('_fl', 0.0062, 0.04, (cx + math.cos(a) * 0.0248, cy + math.sin(a) * 0.0248, cz - 0.012), None, 'z', 10, bev=0))
    cut(c, cs)
    rims = gp.studs('rims', [(cx + math.cos(math.radians(i * 60)) * 0.0135, cy + math.sin(math.radians(i * 60)) * 0.0135, cz + 0.0285, 0.0052, 0.0016) for i in range(6)], BRS, 'z', 12)
    kit.group('cylinder', [c, rims])
    # ── 공이치기(부품 'hammer') ──
    hz, hy = 0.044, 0.024
    profile('hammer', [(hz - 0.006, hy), (hz + 0.008, hy), (hz + 0.016, hy + 0.018), (hz + 0.027, hy + 0.027), (hz + 0.024, hy + 0.033), (hz + 0.012, hy + 0.031), (hz + 0.002, hy + 0.018)],
            0.007, ST, bev=0.001)
    # ── 고무 손잡이(손가락 턱 셋)·방아쇠울 ──
    profile('grip', [(0.004, -0.012), (0.05, -0.004), (0.062, -0.018), (0.09, -0.088), (0.087, -0.106), (0.05, -0.113), (0.042, -0.098), (0.045, -0.088), (0.035, -0.072),
                     (0.038, -0.062), (0.027, -0.046), (0.029, -0.036), (0.016, -0.022)], 0.033, GR, bev=0.0062, seg=3, angle=25)
    profile('tguard', [(-0.028, -0.014), (0.016, -0.014), (0.018, -0.03), (0.01, -0.047), (-0.01, -0.052), (-0.026, -0.042)], 0.01, FRM, bev=0.0012, seg=1,
            holes=[[(-0.0235, -0.017), (0.0115, -0.017), (0.0132, -0.03), (0.007, -0.0422), (-0.009, -0.0465), (-0.022, -0.039)]])
    profile('trigger', [(-0.009, -0.016), (-0.002, -0.016), (-0.003, -0.026), (-0.006, -0.034), (-0.0105, -0.038), (-0.013, -0.036), (-0.0095, -0.03)], 0.0048, ST, bev=0.0006, seg=1)
    empty('muzzle', (0, BY, -0.258))
    kit.bake_and_export(wid, out, size=1024, parts=('cylinder', 'hammer'))


def build(wid, out):
    kit.reset()
    if wid == 'pt_std':
        _auto(out)
    else:
        _revolver(out, wid)
