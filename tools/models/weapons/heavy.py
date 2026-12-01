# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 중화기 생성기(mg_m249 탄띠 기관총, mg_minigun 여섯 총열 회전포). 콘셉트 그림의 윤곽·부품 배치·포인트 색(황동 탄띠·국방색 탄 주머니, 경고 줄무늬 탄 상자)을 따르고
#          손·덮개 경첩·총열 묶음 축·탄 상자 자리는 js/weapons/viewmodel.js의 buildMgM249·buildMgMinigun과 같다.
#          움직이는 부품: mg_m249 = mag(탄 주머니), cover(뒤 경첩으로 열리는 급탄 덮개, 조준기가 함께 움직인다) / mg_minigun = spin(z축 회전), mag.
#          권리 규칙: 기관총의 몸통·급탄부는 윤곽과 배치만 따르고 탄 주머니 걸이·손잡이는 gunparts.py의 고유 모양을 쓴다.

import math

import bpy

import kit
import gunparts as gp
from kit import box, boxes, cut, cutter_box, cyl, empty, finish, lathe, pipe, plain, profile, section


def _m249(out):
    BODY, DARK, FURN, OD, CAN = finish('darkgrey'), finish('cerakote'), finish('tan'), finish('olive'), finish('canvas')
    PO, ST, RU, BRS = finish('polymer'), finish('steel'), finish('rubber'), finish('brass')
    AC = finish('accent', (0.55, 0.05, 0.04))
    GLASS = plain('glass', (0.55, 0.75, 0.95), metal=0.2, rough=0.05, alpha=0.18)
    DOT = plain('reticle', (1.0, 0.18, 0.12), emit=6.0)
    w = 0.054
    # ── 몸통과 방아쇠 집 ──
    recv = profile('recv', [(-0.15, 0.034), (0.086, 0.034), (0.086, -0.022), (0.078, -0.03), (-0.15, -0.03)], w, BODY, bev=0.0026)
    cut(recv, [cutter_box((0.014, 0.014, 0.05), (w / 2, 0.012, 0.0)), cutter_box((0.0026, 0.014, 0.19), (-w / 2, -0.012, -0.03))])
    box('charge', (0.012, 0.01, 0.026), (w / 2 + 0.005, 0.014, -0.05), ST, bev=0.002)
    for z in (-0.12, -0.02, 0.06):
        box('recv_rib', (w + 0.003, 0.05, 0.007), (0, 0.004, z), BODY, bev=0.001)
    profile('trig_house', [(-0.04, -0.028), (0.072, -0.028), (0.066, -0.054), (-0.03, -0.054)], 0.042, BODY, bev=0.002)
    gp.studs('pins', [(sx * (w / 2 + 0.0018), y, z, 0.0036, 0.0024) for (z, y) in ((-0.135, 0.02), (-0.135, -0.018), (0.074, -0.01), (0.03, -0.04)) for sx in (1, -1)], ST, 'x', 10)
    profile('selector', [(0.01, -0.034), (0.032, -0.036), (0.032, -0.041), (0.01, -0.0425)], 0.004, ST, x=-0.0222, bev=0.001)
    # 급탄 틀에 누운 탄(덮개를 열면 보인다)과 왼쪽으로 내려가는 탄띠
    for i in range(5):
        cyl(f'tray_round{i}', 0.0045, 0.036, (0, 0.034, -0.1 + i * 0.026), BRS, 'x', 8, bev=0)
    for i in range(6):
        y = 0.026 - i * 0.0108
        cyl(f'belt_round{i}', 0.0046, 0.04, (-(w / 2 + 0.0062), y, -0.092), BRS, 'z', 8, bev=0)
        box(f'belt_link{i}', (0.0116, 0.0072, 0.012), (-(w / 2 + 0.0062), y, -0.088), DARK, bev=0.001)
    # ── 급탄 덮개(부품 'cover'): 경첩 = 빌더의 묶음 자리(0, 0.034, 0.07). 위 레일과 점 조준기가 함께 열린다 ──
    before = set(bpy.context.scene.objects)
    profile('cover', [(-0.13, 0.034), (-0.12, 0.052), (0.058, 0.054), (0.07, 0.04), (0.07, 0.034)], 0.05, BODY, bev=0.0024)
    boxes('cover_grooves', [((0.052, 0.012, 0.004), (0, 0.044, -0.105 + i * 0.03)) for i in range(2)], DARK)
    gp.rail('cover_rail', -0.112, 0.05, 0.0535, DARK, w=0.0212)
    box('latch', (0.03, 0.01, 0.014), (0, 0.04, 0.074), ST, bev=0.002)
    sy = gp.optic_dot(0.0599, -0.005, PO, ST, GLASS, DOT, accent=None, r=0.0165, length=0.06, rise=0.012)
    made = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o not in before]
    plainm = [o for o in made if kit._is_plain(o)]
    cover = kit.group('cover', [o for o in made if not kit._is_plain(o)])
    for o in plainm:
        kit.parent_keep(o, cover)
    # ── 총열덮개: 아래는 홈 뚫린 팔각 덮개(카키), 위는 방열판 ──
    gp.slot_guard('guard', -0.375, -0.15, 0.0, 0.056, 0.054, 0.013, FURN, cols=3, slot=0.036, rows=('side', 'dn'), fm=0.03, rm=0.03)
    hs = profile('heatshield', [(-0.37, 0.022), (-0.16, 0.022), (-0.156, 0.03), (-0.164, 0.038), (-0.362, 0.038), (-0.37, 0.03)], 0.044, BODY, bev=0.0016)
    cut(hs, [kit.cutter_slot(0.014, 0.006, 0.02, (sx * 0.022, 0.0305, -0.34 + i * 0.026), axis='z', side='x', steps=3) for i in range(7) for sx in (1, -1)])
    gp.studs('guard_scr', [(sx * 0.0284, 0.0, z, 0.0034, 0.0024) for z in (-0.165, -0.36) for sx in (1, -1)], ST, 'x', 6)
    gp.rail('guard_rail', -0.36, -0.2, -0.0334, PO, w=0.02, h=0.0064)
    # ── 총열·가스 블록·앞 가늠쇠 틀·소염기 ──
    gp.barrel('barrel', 0.0105, 0.004, -0.57, -0.14, ST)
    cyl('gas_tube', 0.006, 0.09, (0, -0.016, -0.415), ST, 'z', 10, bev=0)
    box('gas_block', (0.024, 0.036, 0.04), (0, 0.0, -0.43), ST, bev=0.003)
    profile('front_tower', [(-0.446, 0.016), (-0.414, 0.016), (-0.424, 0.064), (-0.436, 0.064)], 0.014, ST, bev=0.0014,
            holes=[[(-0.4385, 0.028), (-0.4215, 0.028), (-0.4275, 0.056), (-0.4325, 0.056)]])
    mz = gp.muzzle_device('cage', 0.004, -0.566, ST, 0.0098)
    # 운반 손잡이(왼쪽으로 눕힌 상태)
    profile('carry_post', [(-0.215, 0.03), (-0.2, 0.03), (-0.2, 0.062), (-0.215, 0.062)], 0.008, ST, x=-0.02, bev=0.0016)
    cyl('carry_bar', 0.0085, 0.11, (-0.03, 0.066, -0.245), RU, 'z', 10, bev=0.001)
    cyl('carry_arm', 0.004, 0.022, (-0.024, 0.064, -0.2075), ST, 'x', 8, bev=0)
    # 접은 양각대(앞으로 눕힘)
    gp.bipod(-0.35, -0.0398, PO, ST, state='folded', length=0.19)
    # ── 개머리·손잡이·방아쇠 ──
    gp.buffer(0.086, 0.262, 0.012, BODY, ST)
    gp.stock_tele(0.15, 0.3, FURN, RU, top=0.033)
    gp.grip('grip', -0.05, 0.036, FURN, cap=None)
    gp.trigger_group('tguard', -0.054, -0.036, 0.016, BODY, ST)
    # ── 탄 주머니(부품 'mag'): 걸이 틀 + 천 주머니(덮개·끈) ──
    mz0, my = -0.095, -0.03
    frame = box('mag', (0.072, 0.012, 0.1), (0, my - 0.005, mz0), PO, bev=0.002)
    bag = box('pouch', (0.07, 0.092, 0.094), (0, my - 0.056, mz0), CAN, bev=0.009, seg=3)
    flap = profile('pouch_flap', [(mz0 - 0.049, my - 0.014), (mz0 + 0.049, my - 0.014), (mz0 + 0.049, my - 0.04), (mz0 + 0.04, my - 0.046), (mz0 - 0.04, my - 0.046), (mz0 - 0.049, my - 0.04)],
                   0.074, CAN, bev=0.002)
    straps = boxes('pouch_straps', [((0.0752, 0.07, 0.012), (0, my - 0.062, mz0 + dz)) for dz in (-0.014, 0.014)] + [((0.0752, 0.01, 0.07), (0, my - 0.084, mz0))], OD)
    kit.group('mag', [frame, bag, flap, straps])
    empty('muzzle', (0, 0.004, mz - 0.004))
    empty('sight', (0, sy, -0.005))
    kit.bake_and_export('mg_m249', out, size=1024, parts=('mag', 'cover'))


def _minigun(out):
    BODY, DARK, PO, GR, ST, RU = finish('darkgrey'), finish('cerakote'), finish('polymer'), finish('grip'), finish('steel'), finish('rubber')
    HAZ = finish('accent', (0.70, 0.42, 0.03))
    # ── 총열 묶음(부품 'spin'): 축 = 빌더의 묶음 자리(0, 0, -0.12)에서 -z로 ──
    objs = []
    for i in range(6):
        a = math.radians(i * 60)
        objs.append(lathe('spin', [(0.0082, 0), (0.0082, -0.345), (0.0096, -0.345), (0.0096, -0.365), (0.0052, -0.365), (0.0052, 0)], ST, 'z', 10,
                          (math.cos(a) * 0.027, math.sin(a) * 0.027, -0.12)))
    objs.append(cyl('spin_shaft', 0.012, 0.36, (0, 0, -0.3), DARK, 'z', 10, bev=0))
    for z, t, r in ((-0.215, 0.012, 0.041), (-0.33, 0.012, 0.041), (-0.452, 0.034, 0.045)):
        objs.append(lathe('spin_clamp', [(0, -t / 2), (r - 0.003, -t / 2), (r, -t / 2 + 0.003), (r, t / 2 - 0.003), (r - 0.003, t / 2), (0, t / 2)], BODY, 'z', 18, (0, 0, z)))
    kit.group('spin', objs)
    # ── 총열 둘레 덮개(홈 뚫린 팔각)·윗레일·세운 앞 손잡이 ──
    gp.slot_guard('shroud', -0.3, -0.118, 0.0, 0.104, 0.104, 0.026, BODY, wall=0.005, cols=2, slot=0.05, sw=0.011, rows=('up', 'side', 'dn'), fm=0.024, rm=0.024)
    for sx in (1, -1):
        for z in (-0.255, -0.165):
            box('shroud_pad', (0.004, 0.03, 0.062), (sx * 0.0525, 0.0, z), DARK, bev=0.002)
    gp.rail('rail', -0.296, -0.124, 0.052, DARK, w=0.0212)
    profile('foregrip', [(-0.192, -0.05), (-0.15, -0.05), (-0.146, -0.064), (-0.154, -0.138), (-0.162, -0.146), (-0.184, -0.146), (-0.19, -0.136), (-0.196, -0.064)], 0.028, GR,
            bev=0.005, seg=3, angle=25)
    profile('foregrip_mount', [(-0.21, -0.048), (-0.13, -0.048), (-0.136, -0.06), (-0.204, -0.06)], 0.034, DARK, bev=0.002)
    # ── 모터 집(각진 통)과 앞 판 ──
    section('housing', kit.octagon(0.092, 0.092, 0.0, 0.02), -0.086, 0.124, BODY, bev=0.002)
    lathe('front_plate', [(0, -0.02), (0.05, -0.02), (0.054, -0.016), (0.054, 0.016), (0.05, 0.02), (0, 0.02)], DARK, 'z', 20, (0, 0, -0.1))
    for sx in (1, -1):
        box('house_panel', (0.004, 0.044, 0.12), (sx * 0.046, 0.0, 0.03), DARK, bev=0.002)
    gp.studs('house_scr', [(sx * 0.0484, y, z, 0.0036, 0.0024) for z in (-0.02, 0.08) for y in (-0.014, 0.014) for sx in (1, -1)], ST, 'x', 6)
    cyl('motor', 0.03, 0.05, (0, 0.004, 0.146), DARK, 'z', 16, bev=0.002)
    # ── 운반 손잡이(위 틀) ──
    profile('carry', [(-0.16, 0.046), (0.026, 0.046), (0.012, 0.1), (-0.146, 0.1)], 0.016, DARK, bev=0.0024,
            holes=[[(-0.136, 0.054), (0.004, 0.054), (-0.004, 0.086), (-0.128, 0.086)]])
    cyl('carry_grip', 0.0105, 0.1, (0, 0.093, -0.067), RU, 'z', 12, bev=0.0012)
    # ── 뒤 손잡이 틀·권총 손잡이·방아쇠 ──
    gp.grip('grip', -0.04, 0.06, GR, cap=PO, w=0.03)
    gp.trigger_group('tguard', -0.044, 0.004, 0.04, BODY, ST)
    profile('rear_frame', [(0.1, 0.03), (0.17, 0.02), (0.182, -0.04), (0.156, -0.142), (0.1, -0.15), (0.098, -0.136), (0.142, -0.13), (0.166, -0.04), (0.158, 0.006), (0.1, 0.014)], 0.016, BODY, bev=0.0024)
    # ── 탄 상자(부품 'mag'): 경고 줄무늬, 뒤에서 몸통 왼쪽으로 올라가는 급탄 관 ──
    bx = box('mag', (0.086, 0.09, 0.1), (0, -0.085, 0.002), BODY, bev=0.003)
    lid = box('mag_lid', (0.09, 0.008, 0.104), (0, -0.044, 0.002), DARK, bev=0.002)
    objs = [bx, lid]
    for sx in (1, -1):
        for yb in (-0.064, -0.112):
            for i in range(5):
                z0 = -0.044 + i * 0.02
                objs.append(profile('haz', [(z0, yb - 0.006), (z0 + 0.009, yb - 0.006), (z0 + 0.017, yb + 0.006), (z0 + 0.008, yb + 0.006)], 0.0012, HAZ, x=sx * 0.0434, bev=0))
    # 급탄 관: 마디마디 굽은 사각 관(상자 앞 → 몸통 왼쪽 옆). 손잡이 쪽을 피해 앞으로 돌린다
    cx, R = -0.052, 0.06
    for i in range(9):
        a = math.radians(-90 + i * 20)
        cy_, cz_ = -0.03 + R * math.sin(a) + 0.02, -0.062 - R * math.cos(a) * 0.7
        seg_ = box('chute', (0.03, 0.012, 0.024), (cx, cy_, cz_), ST, bev=0.0016)
        kit.rot(seg_, 'x', math.degrees(a) + 90, (cx, cy_, cz_))
        objs.append(seg_)
    kit.group('mag', objs)
    empty('muzzle', (0, 0, -0.5))
    kit.bake_and_export('mg_minigun', out, size=1024, parts=('spin', 'mag'))


def build(wid, out):
    kit.reset()
    (_m249 if wid == 'mg_m249' else _minigun)(out)
