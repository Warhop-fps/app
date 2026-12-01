# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 좀비 모드 특수 무기 생성기(fl_horde 화염 방사기, rg_horde 레일건, pn_air 공기총, sk_stake 말뚝건, zs_bolt 번개, gv_gun 특이점포).
#          fl_horde는 콘셉트 그림(구멍 뚫린 총열 통, 위아래 연료통 둘, 꼰 호스, 파란 점화 불꽃)을 따르고 나머지는 같은 언어(무광 건메탈 + 작은 포인트 색 하나)로 설계했다.
#          손·부품 자리는 js/weapons/viewmodel.js의 같은 무기 빌더와 맞추고, 그림 때문에 자리가 달라진 곳은 표시점(hand_l, pivot_mag)으로 알려 준다.
#          움직이는 부품: fl_horde·rg_horde·pn_air = mag / sk_stake = stake / zs_bolt = bolt(손에 쥔 번개 전체) / gv_gun = mag(전지), spin(z축으로 도는 고리).
#          빛나는 면: 이름이 fx_unlit_로 시작하는 재질은 게임이 조명 없이 그 색 그대로, fx_add_로 시작하는 재질은 가산 혼합(빛 껍질)으로 그린다(viewmodel.js useGlb).

import math

import bpy

import kit
import gunparts as gp
from kit import box, boxes, cut, cutter_box, cutter_slot, cyl, empty, finish, lathe, pipe, plain, plan, profile, section


def _capsule(name, r, length, center, mat, seg=18):
    """양 끝이 둥근 통(연료통·압력통). 길이 방향 = z"""
    h = length / 2 - r
    pts = [(0, -h - r)] + [(r * math.sin(math.radians(a)), -h - r * math.cos(math.radians(a))) for a in (30, 60, 90)]
    pts += [(r * math.sin(math.radians(a)), h + r * math.cos(math.radians(a))) for a in (90, 60, 30)] + [(0, h + r)]
    return lathe(name, pts, mat, 'z', seg, center)


def _flame(out):
    BODY, DARK, PO, GR, ST, RU, BRS = finish('olive'), finish('darkgrey'), finish('polymer'), finish('grip'), finish('steel'), finish('rubber'), finish('brass')
    FLAME = plain('pilot', (0.25, 0.55, 1.0), emit=7.0)
    w = 0.05
    # ── 몸통(소총형): 윗몸통·아랫몸통·윗레일. 손잡이 자리는 빌더와 같다(top -0.055, z 0.075) ──
    up = profile('upper', [(-0.18, 0.04), (0.086, 0.04), (0.104, 0.026), (0.104, -0.01), (-0.18, -0.01)], w, BODY, bev=0.002)
    cut(up, [cutter_box((0.0024, 0.018, 0.14), (-w / 2, 0.016, -0.06)), cutter_box((0.012, 0.014, 0.05), (w / 2, 0.02, -0.03))])
    box('port_door', (0.0016, 0.012, 0.046), (w / 2 - 0.0012, 0.02, -0.03), ST, bev=0.0004)
    profile('lower', [(-0.14, -0.01), (0.098, -0.01), (0.098, -0.04), (0.086, -0.058), (-0.01, -0.058), (-0.02, -0.07), (-0.11, -0.062), (-0.14, -0.04)], w - 0.004, BODY, bev=0.002)
    gp.studs('pins', [(sx * (w / 2 - 0.0012), y, z, 0.0036, 0.0024) for (z, y) in ((-0.125, -0.024), (0.08, -0.024), (0.02, -0.03)) for sx in (1, -1)], ST, 'x', 10)
    profile('selector', [(0.03, -0.022), (0.056, -0.024), (0.056, -0.029), (0.03, -0.0305)], 0.004, ST, x=-(w / 2 - 0.0006), bev=0.001)
    gp.rail('rail', -0.176, 0.07, 0.04, DARK, w=0.0212)
    box('rear_sight', (0.02, 0.008, 0.012), (0, 0.0504, 0.07), ST, bev=0.0016)
    gp.grip('grip', -0.055, 0.075, GR, cap=PO, w=0.031)
    gp.trigger_group('tguard', -0.058, -0.012, 0.054, BODY, ST)
    gp.buffer(0.104, 0.27, 0.014, DARK, ST)
    gp.stock_tele(0.168, 0.305, PO, RU, top=0.035)
    # ── 팔각 이음 덩어리 + 구멍 뚫린 총열 통 + 점화구 ──
    section('collar', kit.octagon(0.054, 0.056, 0.012, 0.014), -0.235, -0.176, BODY, bev=0.0016)
    gp.studs('collar_scr', [(sx * 0.0274, 0.012 + dy, -0.205, 0.0038, 0.0026) for sx in (1, -1) for dy in (-0.012, 0.014)], ST, 'x', 6)
    sh = lathe('shroud', [(0.0215, 0), (0.0215, -0.265), (0.0178, -0.265), (0.0178, 0)], DARK, 'z', 18, (0, 0.012, -0.232))
    for k in range(3):                                  # 구멍 줄: 각도마다 따로 깎는다(한가운데에서 겹치므로)
        cs = [cutter_slot(0.014, 0.0072, 0.06, (0, 0.012, -0.255 - i * 0.0225 - (0.011 if k == 1 else 0)), axis='z', side='x', steps=3) for i in range(10)]
        for c in cs:
            kit.rot(c, 'z', (k - 1) * 58, (0, 0.012, 0))
        cut(sh, cs)
    cyl('inner_tube', 0.0105, 0.3, (0, 0.012, -0.36), ST, 'z', 12, bev=0)
    lathe('nozzle', [(0.0235, 0.012), (0.0235, -0.03), (0.0205, -0.036), (0.013, -0.036), (0.013, 0.012)], ST, 'z', 16, (0, 0.012, -0.508))
    lathe('nozzle_ring', [(0.0255, -0.002), (0.0255, 0.006), (0.021, 0.006), (0.021, -0.002)], DARK, 'z', 16, (0, 0.012, -0.5))
    cyl('pilot_tube', 0.0042, 0.07, (0, -0.014, -0.512), BRS, 'z', 8, bev=0)
    box('pilot_clamp', (0.01, 0.034, 0.01), (0, 0.0, -0.49), DARK, bev=0.0016)
    lathe('pilot_flame', [(0, 0.004), (0.0034, 0.0), (0.0022, -0.012), (0, -0.02)], FLAME, 'z', 8, (0, -0.014, -0.55))
    # ── 연료통 둘(부품 'mag'): 위아래로 쌓고 띠 둘로 묶는다. 뒤 마개에서 몸통 밑으로 가는 꼰 호스와 압력계 ──
    tz, ty0, ty1, tr = -0.345, -0.042, -0.104, 0.0295
    t0 = _capsule('mag', tr, 0.25, (0, ty0, tz), DARK)
    t1 = _capsule('tank_b', tr, 0.25, (0, ty1, tz), DARK)
    objs = [t0, t1]
    for z in (tz - 0.07, tz + 0.07):
        objs.append(profile('strap', [(z - 0.008, ty0 + tr + 0.002), (z + 0.008, ty0 + tr + 0.002), (z + 0.008, ty1 - tr - 0.002), (z - 0.008, ty1 - tr - 0.002)], 2 * tr + 0.005, ST, bev=0.0012, seg=1))
        objs.append(box('strap_hook', (0.012, 0.016, 0.012), (0, ty0 + tr + 0.008, z), ST, bev=0.002))
    for y in (ty0, ty1):
        objs.append(cyl('valve', 0.008, 0.02, (0, y, tz + 0.132), BRS, 'z', 10, bev=0.0008))
    objs.append(cyl('valve_join', 0.005, ty0 - ty1, (0, (ty0 + ty1) / 2, tz + 0.142), ST, 'y', 8, bev=0))
    hose = []                                           # 호스: 아래 마개에서 뒤로 나가 위로 굽어 몸통 밑으로
    for i in range(9):
        a = math.radians(-90 + i * 22.5)
        hose.append((0.0, ty1 + 0.026 + 0.026 * math.sin(a), tz + 0.142 + 0.085 * math.cos(a)))
    hose.append((0.0, -0.06, tz + 0.142 + 0.082))
    objs.append(gp.path_tube('hose', hose, 0.0062, RU))
    objs.append(cyl('hose_nut', 0.0082, 0.012, (0, ty1, tz + 0.15), BRS, 'z', 6, bev=0.0006))
    objs.append(cyl('gauge', 0.011, 0.008, (-0.014, ty0 + 0.01, tz + 0.158), ST, 'x', 14, bev=0.0008))
    kit.group('mag', objs)
    empty('muzzle', (0, 0.012, -0.548))
    empty('hand_l', (0, ty1, tz + 0.01))
    empty('pivot_mag', (0, ty0, tz))
    kit.bake_and_export('fl_horde', out, size=1024, parts=('mag',))


def _rail(out):
    BODY, DARK, PO, GR, ST, RU, COP = finish('darkgrey'), finish('cerakote'), finish('polymer'), finish('grip'), finish('steel'), finish('rubber'), finish('copper')
    GLOW = plain('core', (0.08, 0.55, 1.0), emit=2.6)
    GLASS = plain('glass', (0.55, 0.75, 0.95), metal=0.2, rough=0.05, alpha=0.18)
    DOT = plain('reticle', (0.3, 0.85, 1.0), emit=6.0)
    w = 0.058
    body = profile('recv', [(-0.12, 0.039), (0.12, 0.039), (0.15, 0.02), (0.15, -0.02), (0.11, -0.062), (-0.02, -0.062), (-0.03, -0.05), (-0.12, -0.05)], w, BODY, bev=0.0026)
    cut(body, [cutter_box((0.0026, 0.02, 0.15), (sx * w / 2, 0.012, 0.0)) for sx in (1, -1)])
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0036, 0.0024) for (z, y) in ((-0.1, -0.03), (0.12, -0.03), (0.1, 0.022)) for sx in (1, -1)], ST, 'x', 6)
    gp.grip('grip', -0.06, 0.06, GR, cap=PO, w=0.031)
    gp.trigger_group('tguard', -0.064, -0.02, 0.038, BODY, ST)
    gp.stock_precision(0.15, 0.335, PO, RU, w=0.044, top=0.024, cheek=PO, k=0.9)
    # ── 가속 레일 둘(옆 판, 긴 구멍으로 안의 빛나는 코어가 보인다)과 아래 손받이 ──
    for sx in (1, -1):
        profile('acc_rail', [(-0.52, 0.036), (-0.11, 0.042), (-0.11, -0.004), (-0.5, -0.002), (-0.52, 0.006)], 0.012, BODY, x=sx * 0.03, bev=0.0016,
                holes=[[(-0.18 - i * 0.062, 0.03), (-0.14 - i * 0.062, 0.03), (-0.14 - i * 0.062, 0.008), (-0.18 - i * 0.062, 0.008)] for i in range(6)])
        box('acc_cap', (0.014, 0.008, 0.36), (sx * 0.03, 0.046, -0.31), DARK, bev=0.002)
    cyl('core', 0.0105, 0.4, (0, 0.019, -0.31), GLOW, 'z', 12, bev=0)
    for i in range(7):
        lathe('coil', [(0.019, -0.006), (0.019, 0.006), (0.0115, 0.006), (0.0115, -0.006)], COP, 'z', 14, (0, 0.019, -0.13 - i * 0.062))
    section('fore', kit.octagon(0.056, 0.046, -0.022, 0.012), -0.42, -0.118, PO, bev=0.0018)
    box('front_yoke', (0.076, 0.056, 0.026), (0, 0.018, -0.512), DARK, bev=0.004)
    cut(bpy.data.objects['front_yoke'], [kit.cyl('_bore', 0.0125, 0.06, (0, 0.019, -0.512), None, 'z', 12, bev=0)])
    # ── 전지(부품 'mag'): 옆에 가는 빛 띠 ──
    bx = box('mag', (0.05, 0.1, 0.1), (0, -0.115, -0.05), PO, bev=0.004)
    cap = box('mag_cap', (0.054, 0.012, 0.104), (0, -0.166, -0.05), DARK, bev=0.002)
    mag = kit.group('mag', [bx, cap])
    for sx in (1, -1):
        kit.parent_keep(box(f'mag_led{sx}', (0.001, 0.05, 0.006), (sx * 0.0256, -0.11, -0.02), GLOW, bev=0), mag)
    # ── 조준기: 받침 위의 덮개형 창 ──
    box('riser', (0.03, 0.014, 0.1), (0, 0.045, 0.0), DARK, bev=0.002)
    gp.rail('rail', -0.05, 0.05, 0.051, DARK, w=0.0212)
    sy = gp.optic_holo(0.0574, -0.012, PO, ST, GLASS, DOT)
    empty('muzzle', (0, 0.019, -0.53))
    empty('sight', (0, sy, -0.012))
    kit.bake_and_export('rg_horde', out, size=1024, parts=('mag',))


def _air(out):
    BODY, DARK, PO, GR, ST, WH = finish('darkgrey'), finish('cerakote'), finish('polymer'), finish('grip'), finish('steel'), finish('white')
    AC = finish('accent', (0.10, 0.42, 0.72))
    w = 0.042
    profile('recv', [(-0.11, 0.032), (0.048, 0.032), (0.062, 0.016), (0.062, -0.008), (0.05, -0.022), (-0.11, -0.022)], w, BODY, bev=0.0024)
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0034, 0.0022) for (z, y) in ((-0.09, -0.008), (0.04, -0.004)) for sx in (1, -1)], ST, 'x', 6)
    gp.grip('grip', -0.022, 0.03, GR, cap=PO, w=0.03, length=0.09)
    gp.trigger_group('tguard', -0.024, -0.032, 0.012, BODY, ST)
    # 압력실: 흰 통에 하늘색 띠 둘(포인트), 받침 둘, 왼쪽 압력계
    _capsule('chamber', 0.024, 0.17, (0, 0.05, -0.035), finish('stone'))
    for z in (-0.085, 0.015):
        lathe('band', [(0.0252, -0.007), (0.0252, 0.007), (0.0236, 0.007), (0.0236, -0.007)], AC, 'z', 18, (0, 0.05, z))
        box('saddle', (0.03, 0.012, 0.018), (0, 0.03, z), DARK, bev=0.002)
    cyl('gauge', 0.0115, 0.009, (-0.0275, 0.05, -0.035), ST, 'x', 16, bev=0.001)
    cyl('gauge_face', 0.0095, 0.002, (-0.0326, 0.05, -0.035), WH, 'x', 16, bev=0)
    box('gauge_needle', (0.0012, 0.008, 0.0014), (-0.0338, 0.0525, -0.0335), AC, bev=0)
    # 총열과 벌어진 분사구(속이 빈 나팔), 앞 테는 고무
    gp.barrel('barrel', 0.0125, 0.01, -0.2, -0.1, ST)
    lathe('horn', [(0.046, -0.29), (0.04, -0.268), (0.026, -0.238), (0.017, -0.212), (0.015, -0.196), (0.011, -0.196), (0.013, -0.212), (0.022, -0.238), (0.036, -0.268), (0.042, -0.29)],
          DARK, 'z', 22, (0, 0.01, 0))
    lathe('horn_lip', [(0.048, -0.293), (0.048, -0.284), (0.0415, -0.284), (0.0415, -0.293)], finish('rubber'), 'z', 22, (0, 0.01, 0))
    lathe('horn_collar', [(0.0185, -0.2), (0.0185, -0.188), (0.012, -0.188), (0.012, -0.2)], ST, 'z', 16, (0, 0.01, 0))
    # 공기통(부품 'mag'): 총열 밑 앞 손잡이이자 탄창
    c = _capsule('mag', 0.021, 0.13, (0, -0.045, -0.12), ST, seg=16)
    cap = lathe('mag_cap', [(0.0222, -0.012), (0.0222, 0.012), (0.0205, 0.012), (0.0205, -0.012)], AC, 'z', 16, (0, -0.045, -0.08))
    neck = cyl('mag_neck', 0.008, 0.024, (0, -0.022, -0.09), ST, 'y', 10, bev=0.0008)
    kit.group('mag', [c, cap, neck])
    empty('muzzle', (0, 0.01, -0.292))
    kit.bake_and_export('pn_air', out, size=1024, parts=('mag',))


def _stake(out):
    BODY, DARK, PO, GR, ST, RU, OD, WOOD, BRS = (finish('darkgrey'), finish('cerakote'), finish('polymer'), finish('grip'), finish('steel'), finish('rubber'), finish('olive'),
                                               finish('wood'), finish('brass'))
    AC = finish('accent', (0.62, 0.22, 0.04))
    w = 0.048
    profile('recv', [(-0.1, 0.03), (0.08, 0.03), (0.095, 0.014), (0.095, -0.016), (0.082, -0.03), (-0.1, -0.03)], w, BODY, bev=0.0024)
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0034, 0.0022) for (z, y) in ((-0.08, -0.012), (0.06, -0.012)) for sx in (1, -1)], ST, 'x', 6)
    # 말뚝이 놓이는 홈(바닥 + 양쪽 벽)과 앞 고리
    tr = section('trough', [(-0.019, 0.022), (0.019, 0.022), (0.019, 0.052), (0.0125, 0.052), (0.0125, 0.03), (-0.0125, 0.03), (-0.0125, 0.052), (-0.019, 0.052)], -0.38, -0.1, BODY, bev=0.0012)
    cut(tr, [cutter_slot(0.036, 0.009, 0.06, (0, 0.042, -0.15 - i * 0.056), axis='z', side='x', steps=5) for i in range(4)])
    lathe('front_ring', [(0.021, -0.006), (0.021, 0.006), (0.0125, 0.006), (0.0125, -0.006)], ST, 'z', 16, (0, 0.04, -0.378))
    # 활 날개(끝이 뒤로 젖혀진다)·줄·줄걸이
    for sx in (1, -1):
        plan('limb', [(sx * 0.016, -0.318), (sx * 0.06, -0.31), (sx * 0.098, -0.286), (sx * 0.112, -0.262), (sx * 0.104, -0.258), (sx * 0.09, -0.276), (sx * 0.058, -0.294), (sx * 0.016, -0.3)],
             0.028, 0.044, OD, bev=0.0022)
        cyl('limb_tip', 0.0062, 0.02, (sx * 0.108, 0.036, -0.262), ST, 'y', 10, bev=0.0008)
        s = cyl('string', 0.0011, 0.289, (sx * 0.054, 0.04, -0.128), DARK, 'z', 6, bev=0)
        kit.rot(s, 'y', -sx * math.degrees(math.atan2(0.108, 0.268)), (sx * 0.054, 0.04, -0.128))
    box('limb_block', (0.05, 0.022, 0.03), (0, 0.036, -0.309), DARK, bev=0.003)
    cyl('piston', 0.0105, 0.05, (0, 0.04, -0.02), ST, 'z', 12, bev=0.0008)
    box('latch', (0.03, 0.016, 0.03), (0, 0.04, 0.02), AC, bev=0.003)                      # 포인트: 주황 줄걸이 덮개
    # 말뚝(부품 'stake'): 뾰족한 나무, 쇠 띠, 뒤 황동 마개
    st = lathe('stake', [(0, 0.135), (0.0085, 0.135), (0.0085, -0.135), (0.0052, -0.175), (0.0, -0.205)], WOOD, 'z', 10, (0, 0.04, -0.19))
    band = lathe('stake_band', [(0.0096, -0.114), (0.0096, -0.126), (0.0084, -0.126), (0.0084, -0.114)], ST, 'z', 10, (0, 0.04, -0.19))
    cap = cyl('stake_cap', 0.0095, 0.01, (0, 0.04, -0.06), BRS, 'z', 10, bev=0.0006)
    kit.group('stake', [st, band, cap])
    # 손잡이·방아쇠·세운 앞 손잡이·뒤 마개
    gp.grip('grip', -0.03, 0.05, GR, cap=PO, w=0.03)
    gp.trigger_group('tguard', -0.032, -0.014, 0.03, BODY, ST)
    profile('foregrip', [(-0.218, 0.022), (-0.182, 0.022), (-0.184, -0.04), (-0.19, -0.056), (-0.21, -0.056), (-0.216, -0.04)], 0.028, GR, bev=0.005, seg=3, angle=25)
    box('butt', (0.042, 0.054, 0.016), (0, 0.0, 0.102), RU, bev=0.004, seg=2)
    empty('muzzle', (0, 0.04, -0.4))
    kit.bake_and_export('sk_stake', out, size=1024, parts=('stake',), thumb_dir=(-0.9, 0.2, 0.42), thumb_ortho=False)


def _zeus(out):
    GOLD, DARK, RU, COP, ST = finish('gold'), finish('cerakote'), finish('rubber'), finish('copper'), finish('steel')
    CORE = plain('fx_unlit_core', (1.0, 0.965, 0.745), emit=4.0)                 # 흰 심(게임에서는 조명을 받지 않는 밝은 면)
    GLOW = plain('fx_add_glow', (1.0, 0.887, 0.195), emit=1.2, alpha=0.5)        # 노란 빛 껍질(게임에서는 가산 혼합)
    # 꺾인 중심선 [z, y]과 반폭: 빌더(buildZsBolt)와 같다. 손이 쥐는 원점 둘레는 곧고, 뒤끝 → 손잡이 → 끝으로 가늘어진다
    C = [(0.14, 0.012), (0.08, -0.012), (0.03, 0.006), (-0.03, -0.006), (-0.09, 0.02), (-0.15, -0.012), (-0.21, 0.018), (-0.27, -0.008), (-0.33, 0.004)]
    HW = [0.004, 0.008, 0.011, 0.011, 0.009, 0.0075, 0.0055, 0.0035, 0.0]

    def outline(k, grow):
        up = [(z, y + HW[i] * k + (grow if i < len(C) - 1 else 0.0)) for i, (z, y) in enumerate(C)]
        dn = [(z, y - HW[i] * k - grow) for i, (z, y) in enumerate(C[:-1])]
        return up + dn[::-1]

    # 도체(금빛 판): 번개 모양 그대로. 그 위에 밝은 심을 얇게 돋우고, 바깥에 빛 껍질을 씌운다
    plate = profile('bolt', outline(1.0, 0.0), 0.008, GOLD, bev=0.0012, seg=1)
    # 손잡이: 고무 소매(손이 감싼다) + 앞뒤 구리 코일 고리 + 도체를 무는 죔쇠
    sleeve = section('sleeve', kit.octagon(0.022, 0.03, 0.0, 0.007), -0.034, 0.034, RU, bev=0.0016)
    objs = [plate, sleeve]
    for z, y in ((0.042, 0.002), (-0.042, -0.001)):
        objs.append(lathe('coil', [(0.0165, -0.006), (0.0165, 0.006), (0.0105, 0.006), (0.0105, -0.006)], COP, 'z', 14, (0, y, z)))
        objs.append(box('jaw', (0.014, 0.034, 0.008), (0, y, z + (0.011 if z > 0 else -0.011)), DARK, bev=0.002))
    objs.append(gp.studs('jaw_scr', [(sx * 0.0074, y, z + (0.011 if z > 0 else -0.011), 0.0026, 0.0016) for (z, y) in ((0.042, 0.002), (-0.042, -0.001)) for sx in (1, -1)], ST, 'x', 6))
    bolt = kit.group('bolt', objs)
    core = profile('bolt_core', outline(0.4, 0.0), 0.0094, CORE, bev=0)
    glow = profile('bolt_glow', outline(1.9, 0.003), 0.02, GLOW, bev=0.002, seg=1)
    kit.parent_keep(core, bolt)
    kit.parent_keep(glow, bolt)
    for i in range(1, len(C) - 1, 2):                    # 꺾인 자리마다 작은 불꽃
        z, y = C[i]
        sp = lathe(f'spark{i}', [(0, -0.0112), (0.0062, 0.0), (0, 0.0112)], GLOW, 'y', 4, (0, y, z))
        kit.parent_keep(sp, bolt)
    empty('muzzle', (0, 0.004, -0.34))
    kit.bake_and_export('zs_bolt', out, size=512, parts=('bolt',))


def _sphere(name, r, center, mat, seg=14):
    pts = [(0, -r)] + [(r * math.sin(math.radians(a)), -r * math.cos(math.radians(a))) for a in range(20, 180, 20)] + [(0, r)]
    return lathe(name, pts, mat, 'z', seg, center)


def _gravity(out):
    BODY, DARK, PO, GR, ST, RU, COP = finish('darkgrey'), finish('cerakote'), finish('polymer'), finish('grip'), finish('steel'), finish('rubber'), finish('copper')
    GLOW = plain('core', (0.42, 0.16, 1.0), emit=3.4)                            # 포인트: 보랏빛 특이점 핵과 전지 불빛
    HALO = plain('fx_add_halo', (0.30, 0.12, 0.85), emit=1.0, alpha=0.35)        # 핵 둘레의 빛 껍질(게임에서는 가산 혼합)
    w = 0.046
    AY = 0.006                                           # 가둠 통·방출 집게의 축 높이
    # ── 몸통: 옆 홈, 위 방열 핀, 뒤 충전 눈금(쏘는 사람 쪽) ──
    body = profile('recv', [(-0.1, 0.036), (0.07, 0.036), (0.095, 0.014), (0.095, -0.018), (0.076, -0.034), (-0.1, -0.034)], w, BODY, bev=0.0026)
    cut(body, [cutter_box((0.0026, 0.018, 0.1), (sx * w / 2, 0.012, -0.03)) for sx in (1, -1)])
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0036, 0.0024) for (z, y) in ((-0.085, -0.018), (0.07, -0.014), (0.06, 0.022)) for sx in (1, -1)], ST, 'x', 6)
    boxes('fins', [((0.03, 0.01, 0.0045), (0, 0.04, -0.074 + i * 0.012)) for i in range(7)], DARK)
    box('fin_base', (0.034, 0.004, 0.09), (0, 0.037, -0.038), DARK, bev=0.001)
    box('gauge_frame', (0.03, 0.02, 0.004), (0, 0.016, 0.096), DARK, bev=0.001)
    boxes('gauge', [((0.0045, 0.012, 0.0012), (-0.009 + i * 0.006, 0.016, 0.0984)) for i in range(4)], GLOW)
    gp.grip('grip', -0.034, 0.06, GR, cap=PO)
    gp.trigger_group('tguard', -0.034, -0.014, 0.036, BODY, ST)
    # ── 가둠 통: 구리 코일 넷을 두른 통. 앞에 방출 받침 ──
    lathe('chamber', [(0, 0.0), (0.027, 0.0), (0.031, -0.006), (0.031, -0.098), (0.0, -0.098)], DARK, 'z', 22, (0, AY, -0.096))
    for i in range(4):
        z = -0.116 - i * 0.0185
        lathe('coil', [(0.0338, z + 0.0058), (0.0338, z - 0.0058), (0.0305, z - 0.0058), (0.0305, z + 0.0058)], COP, 'z', 22, (0, AY, 0))
    lathe('emit_base', [(0, 0.0), (0.0318, 0.0), (0.0318, -0.03), (0.024, -0.042), (0.0, -0.042)], BODY, 'z', 22, (0, AY, -0.192))
    # ── 도는 고리(부품 'spin'): 쏘면 돈다. 깃 여섯. 묶음 자리 = 빌더와 같다(0, AY, -0.208) ──
    ring = lathe('spin', [(0.0405, -0.007), (0.0405, 0.007), (0.0322, 0.007), (0.0322, -0.007)], ST, 'z', 24, (0, AY, -0.208))
    vanes = []
    for i in range(6):
        v = box(f'vane{i}', (0.008, 0.01, 0.018), (0, AY + 0.0445, -0.208), DARK, bev=0.0016)
        vanes.append(kit.rot(v, 'z', i * 60, (0, AY, 0)))
    kit.group('spin', [ring] + vanes)
    # ── 방출 집게 셋(120° 간격): 끝이 안으로 굽어 핵을 감싼다. 안쪽 끝에 구리 전극 ──
    for k in range(3):
        pr = profile(f'prong{k}', [(-0.228, AY + 0.015), (-0.228, AY + 0.03), (-0.292, AY + 0.041), (-0.338, AY + 0.031), (-0.354, AY + 0.012), (-0.346, AY + 0.0075),
                                   (-0.33, AY + 0.021), (-0.292, AY + 0.029), (-0.244, AY + 0.017)], 0.013, DARK, bev=0.0016)
        tip = box(f'electrode{k}', (0.008, 0.006, 0.01), (0, AY + 0.0105, -0.3475), COP, bev=0.0012)
        for o in (pr, tip):
            kit.rot(o, 'z', k * 120, (0, AY, 0))
    _sphere('orb', 0.0155, (0, AY, -0.302), GLOW)
    _sphere('fx_halo', 0.025, (0, AY, -0.302), HALO)
    # ── 앞 손받이(가둠 통 밑의 고무 통)와 걸이 둘 ──
    _capsule('handle', 0.02, 0.1, (0, -0.042, -0.145), GR, 16)
    for z in (-0.112, -0.178):
        box('hanger', (0.014, 0.024, 0.012), (0, -0.026, z), DARK, bev=0.002)
    # ── 전지(부품 'mag'): 방아쇠울 앞에 꽂힌다. 옆에 가는 빛 띠. 묶음 자리 = 빌더와 같다(0, -0.034, -0.052) ──
    bx = box('mag', (0.038, 0.062, 0.062), (0, -0.063, -0.052), PO, bev=0.004)
    cap = box('mag_cap', (0.042, 0.011, 0.066), (0, -0.0945, -0.052), DARK, bev=0.002)
    mag = kit.group('mag', [bx, cap])
    for sx in (1, -1):
        kit.parent_keep(box(f'mag_led{sx}', (0.001, 0.034, 0.005), (sx * 0.0196, -0.062, -0.034), GLOW, bev=0), mag)
    empty('muzzle', (0, AY, -0.356))
    kit.bake_and_export('gv_gun', out, size=1024, parts=('mag', 'spin'))


def build(wid, out):
    kit.reset()
    {'fl_horde': _flame, 'rg_horde': _rail, 'pn_air': _air, 'sk_stake': _stake, 'zs_bolt': _zeus, 'gv_gun': _gravity}[wid](out)
