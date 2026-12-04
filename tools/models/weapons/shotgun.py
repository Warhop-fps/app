# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 산탄총 계열 생성기(sg_bx12·sg_pump 펌프, sg_double·sg_shorty 꺾는 쌍발, sg_auto 드럼 자동). sg_shorty만 콘셉트 그림이 있고(위아래 두 총열, 홈 뚫린 앞덮개,
#          나무 손잡이) 나머지는 같은 언어로 설계했다. 손·펌프·총열 묶음·탄창 자리는 js/weapons/viewmodel.js의 buildSgBx12·buildSgDouble·buildSgAuto와 같다.
#          움직이는 부품: 펌프 = pump, shell(평소 숨김) / 쌍발 = barrels(경첩 z -0.05), shell / 자동 = mag.

import math

import kit
import gunparts as gp
from kit import box, boxes, cut, cutter_box, cutter_slot, cyl, empty, finish, lathe, pipe, plain, profile, section

SPECS = {
    'sg_bx12': dict(kind='pump', ext=0.0, furn='polymer', teeth=True, shell=(0.52, 0.07, 0.04), body='darkgrey'),
    'sg_pump': dict(kind='pump', ext=0.08, furn='darkwood', teeth=False, shell=(0.10, 0.34, 0.12), body='blued'),
    'sg_double': dict(kind='double', len=0.5, fore=-0.2, stock=True, furn='darkwood', cols=3, shell=(0.10, 0.22, 0.50), body='darkgrey'),
    'sg_shorty': dict(kind='double', len=0.2, fore=-0.15, stock=False, furn='wood', cols=3, slot=0.022, margin=0.014, shell=(0.10, 0.22, 0.50), body='darkgrey'),
    'sg_auto': dict(kind='auto'),
    'sg_random': dict(kind='auto'),
}


def _shell(color):
    """재장전 때 왼손이 넣는 탄(부품 'shell', 원점 둘레에 짓는다)"""
    BRS = finish('brass')
    hull_ = cyl('shell', 0.0078, 0.05, (0, 0, 0), finish('accent', color), 'z', 12, bev=0.0006)
    base = cyl('shell_base', 0.0083, 0.011, (0, 0, 0.0255), BRS, 'z', 12, bev=0.0004)
    return kit.group('shell', [hull_, base])


def _wood_grip(top, z, mat, w=0.032):
    """손가락 턱이 있는 손잡이(쌍발·펌프). top·z = 빌더 pistolGrip의 기준"""
    return profile('grip', [(z - 0.026, top + 0.008), (z + 0.024, top + 0.016), (z + 0.032, top - 0.002), (z + 0.052, top - 0.08), (z + 0.046, top - 0.094), (z + 0.01, top - 0.098),
                            (z + 0.004, top - 0.082), (z + 0.007, top - 0.072), (z - 0.002, top - 0.058), (z + 0.001, top - 0.048), (z - 0.009, top - 0.032), (z - 0.007, top - 0.022),
                            (z - 0.02, top - 0.006)], w, mat, bev=0.006, seg=3, angle=25)


def _stock(mat, pad, w=0.038):
    profile('stock', [(0.056, 0.024), (0.1, 0.024), (0.226, 0.01), (0.232, -0.07), (0.2, -0.076), (0.098, -0.03), (0.056, -0.026)], w, mat, bev=0.0045, seg=2)
    box('butt', (w + 0.004, 0.09, 0.016), (0, -0.031, 0.238), pad, bev=0.004, seg=2)


def _pump(wid, P, out):
    BODY, FURN, PO, ST, RU = finish(P['body']), finish(P['furn']), finish('polymer'), finish('steel'), finish('rubber')
    TRI = plain('tritium', (0.45, 1.0, 0.30), emit=4.0)
    ext = P['ext']
    w = 0.046
    recv = profile('recv', [(-0.145, 0.034), (0.046, 0.034), (0.066, 0.014), (0.066, -0.016), (0.052, -0.03), (-0.145, -0.03)], w, BODY, bev=0.0024)
    cut(recv, [cutter_box((0.012, 0.016, 0.07), (w / 2, 0.012, -0.06)),                       # 탄피 배출구
               cutter_box((0.03, 0.01, 0.07), (0, -0.03, -0.085))])                           # 밑의 탄 넣는 구멍
    box('bolt', (0.0016, 0.014, 0.066), (w / 2 - 0.0014, 0.012, -0.06), ST, bev=0.0004)
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0032, 0.0022) for (z, y) in ((-0.02, -0.012), (0.03, -0.004)) for sx in (1, -1)], ST, 'x', 10)
    box('safety', (0.008, 0.004, 0.012), (0, 0.035, 0.03), ST, bev=0.001)
    # 굵은 총열과 아래 관형 탄창, 둘을 묶는 고리
    zb = -0.56 - ext
    lathe('barrel', [(0.0135, 0), (0.0135, -0.03), (0.0128, -0.04), (0.0126, zb + 0.14), (0.0098, zb + 0.14), (0.0098, 0)], ST, 'z', 16, (0, 0.018, -0.14))
    lathe('tube', [(0, 0), (0.0134, 0), (0.0134, -0.32 - ext), (0.0142, -0.322 - ext), (0.0142, -0.34 - ext), (0.011, -0.345 - ext), (0, -0.345 - ext)], BODY, 'z', 16, (0, -0.012, -0.14))
    profile('clamp', [(-0.467 - ext, 0.033), (-0.452 - ext, 0.033), (-0.452 - ext, -0.027), (-0.467 - ext, -0.027)], 0.012, ST, bev=0.002)
    # 총구: 브리처는 톱니 왕관, 펌프는 평범한 고리
    if P['teeth']:
        crown = lathe('crown', [(0.0185, 0.012), (0.0185, -0.03), (0.0162, -0.036), (0.0105, -0.036), (0.0105, 0.012)], ST, 'z', 12, (0, 0.018, zb))
        cs = []
        for i in range(6):
            c = kit.cutter_box((0.009, 0.05, 0.016), (0, 0.018, zb - 0.032))
            cs.append(kit.rot(c, 'z', i * 30, (0, 0.018, 0)))
        for c in cs:
            cut(crown, [c])
        mz = zb - 0.036
    else:
        lathe('crown', [(0.0152, 0.004), (0.0152, -0.016), (0.014, -0.02), (0.0098, -0.02), (0.0098, 0.004)], ST, 'z', 16, (0, 0.018, zb))
        mz = zb - 0.02
    # 가늠쇠(빛나는 점)·둥근 가늠자
    profile('front_sight', [(zb + 0.012, 0.03), (zb + 0.03, 0.03), (zb + 0.027, 0.05), (zb + 0.017, 0.05)], 0.0045, ST, bev=0.0006)
    box('dot_f', (0.0026, 0.0026, 0.0012), (0, 0.047, zb + 0.0315), TRI, bev=0)
    box('rear_base', (0.022, 0.012, 0.012), (0, 0.04, -0.02), BODY, bev=0.002)
    lathe('rear_ring', [(0.0108, -0.0018), (0.0108, 0.0018), (0.0072, 0.0018), (0.0072, -0.0018)], ST, 'z', 14, (0, 0.055, -0.02))
    # 왼쪽 면 여분 탄 넷(이 무기의 포인트 색)
    AC = finish('accent', P['shell'])
    box('saddle', (0.005, 0.03, 0.084), (-(w / 2 + 0.0025), 0.002, -0.09), PO, bev=0.0015)
    for i in range(4):
        cyl(f'spare{i}', 0.0078, 0.04, (-(w / 2 + 0.0105), 0.004, -0.118 + i * 0.0188), AC, 'y', 12, bev=0.0006)
        cyl(f'spare_b{i}', 0.0082, 0.009, (-(w / 2 + 0.0105), -0.018, -0.118 + i * 0.0188), finish('brass'), 'y', 12, bev=0.0004)
    # 손잡이·방아쇠·개머리
    if P['furn'] == 'polymer':
        gp.grip('grip', -0.026, 0.034, finish('grip'), cap=PO, w=0.03)
        gp.stock_fixed(0.062, 0.246, FURN, RU, w=0.038, top=0.026)
    else:
        _wood_grip(-0.026, 0.034, FURN)
        _stock(FURN, RU)
    gp.trigger_group('tguard', -0.03, -0.026, 0.014, BODY, ST)
    # 펌프 앞 손잡이(부품 'pump'): 가로 홈이 파인 둥근 손잡이
    pz = -0.325
    pump = section('pump', kit.octagon(0.05, 0.036, -0.012, 0.01), pz - 0.068, pz + 0.068, FURN, bev=0.0022)
    cut(pump, [cutter_box((0.003, 0.02, 0.0052), (sx * 0.025, -0.012, pz - 0.05 + i * 0.0166)) for i in range(7) for sx in (1, -1)])
    arm = box('pump_arm', (0.004, 0.006, 0.12), (0.016, -0.004, pz + 0.12), ST, bev=0.0008)
    kit.group('pump', [pump, arm])
    _shell(P['shell'])
    empty('muzzle', (0, 0.018, mz - 0.004))
    kit.bake_and_export(wid, out, size=1024, parts=('pump', 'shell'), hidden=('shell',))


def _double(wid, P, out):
    BODY, FURN, PO, ST, RU = finish(P['body']), finish(P['furn']), finish('polymer'), finish('steel'), finish('rubber')
    TRI = plain('tritium', (0.45, 1.0, 0.30), emit=4.0)
    L = P['len']
    w = 0.044
    # ── 몸통(경첩 덩어리): 옆 판, 육각 경첩 나사, 위 여는 레버 ──
    profile('recv', [(-0.05, 0.044), (0.024, 0.044), (0.064, 0.016), (0.064, -0.016), (0.05, -0.03), (-0.05, -0.03)], w, BODY, bev=0.0024)
    profile('side_plate', [(-0.04, 0.012), (0.03, 0.012), (0.05, -0.004), (0.044, -0.022), (-0.04, -0.022)], w + 0.003, BODY, bev=0.0012, seg=1)
    gp.studs('hinge', [(sx * (w / 2 + 0.002), -0.012, -0.034, 0.0068, 0.004) for sx in (1, -1)], ST, 'x', 6)
    gp.studs('pins', [(sx * (w / 2 + 0.0018), y, z, 0.003, 0.002) for (z, y) in ((0.018, 0.0), (0.036, -0.012)) for sx in (1, -1)], ST, 'x', 10)
    profile('top_lever', [(0.0, 0.044), (0.03, 0.046), (0.05, 0.056), (0.058, 0.052), (0.04, 0.04), (0.0, 0.04)], 0.012, ST, bev=0.0016)
    profile('lever_l', [(0.004, 0.02), (0.03, 0.018), (0.05, 0.004), (0.046, -0.002), (0.028, 0.01), (0.004, 0.012)], 0.005, ST, x=-(w / 2 + 0.003), bev=0.001)
    # ── 총열 묶음(부품 'barrels'): 위아래 두 총열, 뒤쪽 굵은 밑동, 짧은 윗레일, 홈 뚫린 앞덮개 ──
    zr, zf = -0.05, -0.05 - L
    objs = []
    for y in (0.03, 0.0045):
        objs.append(lathe('barrel', [(0.0128, 0), (0.0128, zf - zr), (0.0098, zf - zr), (0.0098, 0)], ST, 'z', 16, (0, y, zr)))
    objs.append(profile('breech', [(zr, 0.044), (zr - 0.07, 0.044), (zr - 0.076, 0.04), (zr - 0.076, -0.006), (zr, -0.01)], 0.03, BODY, bev=0.002))
    objs.append(box('web', (0.006, 0.016, L - 0.08), (0, 0.0172, (zr - 0.076 + zf) / 2 - 0.002), ST, bev=0))
    objs.append(gp.rail('top_rail', zr - 0.074, zr - 0.002, 0.044, BODY, w=0.018, h=0.0056))
    f0 = zr + P['fore']
    objs.append(gp.slot_guard('fore', f0, zr - 0.036, -0.003, w, 0.05, 0.012, BODY, cols=P['cols'], slot=P.get('slot', 0.028), rows=('side', 'dn'), fm=P.get('margin', 0.02), rm=P.get('margin', 0.02)))
    objs.append(profile('front_sight', [(zf + 0.006, 0.0425), (zf + 0.022, 0.0425), (zf + 0.019, 0.0535), (zf + 0.01, 0.0535)], 0.0042, ST, bev=0.0006))
    barrels = kit.group('barrels', objs)
    kit.parent_keep(box('dot_f', (0.0026, 0.0026, 0.0012), (0, 0.051, zf + 0.0225), TRI, bev=0), barrels)
    # ── 손잡이·방아쇠·개머리 ──
    _wood_grip(-0.028, 0.034, FURN)
    profile('tguard', [(-0.03, -0.028), (0.014, -0.028), (0.016, -0.044), (0.008, -0.06), (-0.012, -0.064), (-0.028, -0.054)], 0.01, BODY, bev=0.0012, seg=1,
            holes=[[(-0.0255, -0.031), (0.0095, -0.031), (0.0112, -0.044), (0.005, -0.0562), (-0.011, -0.0605), (-0.024, -0.053)]])
    for tz in (-0.012, 0.0):                            # 방아쇠 둘(총열마다 하나)
        profile('trigger', [(tz - 0.003, -0.03), (tz + 0.003, -0.03), (tz + 0.002, -0.04), (tz - 0.001, -0.048), (tz - 0.0055, -0.052), (tz - 0.008, -0.05), (tz - 0.0045, -0.044)],
                0.0044, ST, bev=0.0006, seg=1)
    if P['stock']:
        _stock(FURN, RU)
    else:
        profile('tail', [(0.056, 0.024), (0.076, 0.016), (0.078, -0.012), (0.056, -0.026)], 0.04, BODY, bev=0.002)
    _shell(P['shell'])
    empty('muzzle', (0, 0.0172, zf - 0.02))
    empty('hand_l', (0, -0.008, zr + P['fore'] * 0.52 - 0.03))
    kit.bake_and_export(wid, out, size=1024, parts=('barrels', 'shell'), hidden=('shell',))


def _auto(wid, out):
    endless = wid == 'sg_random'
    BODY, DARK, PO, GR, ST, RU = finish('darkgrey'), finish('cerakote'), finish('polymer'), finish('grip'), finish('steel'), finish('rubber')
    AC = finish('accent', (0.94, 0.63, 0.10) if endless else (0.62, 0.20, 0.05))
    TRI = plain('tritium', (0.45, 1.0, 0.30), emit=4.0)
    w = 0.05
    recv = profile('recv', [(-0.16, 0.034), (0.076, 0.034), (0.094, 0.016), (0.094, -0.014), (0.078, -0.03), (-0.16, -0.03)], w, BODY, bev=0.0026)
    cut(recv, [cutter_box((0.014, 0.016, 0.07), (w / 2, 0.012, -0.05)), cutter_box((0.0024, 0.012, 0.16), (-w / 2, 0.01, -0.05))])
    box('bolt', (0.0016, 0.014, 0.066), (w / 2 - 0.0014, 0.012, -0.05), ST, bev=0.0004)
    box('charge', (0.012, 0.01, 0.022), (w / 2 + 0.005, 0.014, -0.085), ST, bev=0.002)
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0034, 0.0022) for (z, y) in ((-0.14, -0.014), (0.07, -0.006)) for sx in (1, -1)], ST, 'x', 10)
    profile('selector', [(0.02, -0.002), (0.046, -0.004), (0.046, -0.009), (0.02, -0.0105)], 0.004, ST, x=-(w / 2 + 0.0006), bev=0.001)
    gp.rail('rail', -0.452, 0.06, 0.034, DARK, w=0.0212)
    # 홈 뚫린 팔각 총열덮개, 굵은 총열, 옆 구멍 제동기
    gp.slot_guard('guard', -0.456, -0.156, 0.008, 0.048, 0.052, 0.012, BODY, cols=5, slot=0.034, rows=('up', 'side', 'dn'))
    gp.studs('guard_scr', [(sx * 0.0244, 0.008 + dy, -0.17, 0.003, 0.0024) for sx in (1, -1) for dy in (-0.012, 0.012)], ST, 'x', 6)
    gp.barrel('barrel', 0.0125, 0.012, -0.574, -0.14, ST)
    mz = gp.muzzle_device('brake', 0.012, -0.57, ST, 0.0118, L=0.062, ports=3)
    profile('front_sight', [(-0.452, 0.0404), (-0.432, 0.0404), (-0.435, 0.054), (-0.447, 0.054)], 0.0046, ST, bev=0.0006)
    box('dot_f', (0.0026, 0.0026, 0.0012), (0, 0.051, -0.4335), TRI, bev=0)
    box('rear_sight', (0.02, 0.01, 0.012), (0, 0.0454, 0.04), ST, bev=0.0016)
    # 개머리·손잡이·방아쇠
    gp.stock_fixed(0.09, 0.28, PO, RU, w=0.036, top=0.028)
    gp.grip('grip', -0.03, 0.034, GR, cap=PO, w=0.03)
    gp.trigger_group('tguard', -0.03, -0.024, 0.014, BODY, ST)
    # ── 드럼 탄창(부품 'mag'): 삽입구 기둥 + 옆에서 보면 둥근 드럼. 앞뒤 판·테·가운데 축, 포인트 색 고리 ──
    mx, my, mzc = 0.0, -0.03, -0.07
    dy_ = my - 0.064
    tower = box('mag', (0.03, 0.05, 0.04), (0, my - 0.012, mzc), PO, bev=0.002)
    drum = lathe('drum', [(0, -0.026), (0.04, -0.026), (0.048, -0.02), (0.048, 0.02), (0.04, 0.026), (0, 0.026)], PO, 'x', 24, (mx, dy_, mzc))
    rim = lathe('drum_rim', [(0.0495, -0.006), (0.0495, 0.006), (0.047, 0.006), (0.047, -0.006)], ST, 'x', 24, (mx, dy_, mzc))
    parts = [tower, drum, rim]
    if endless:
        for sx in (-1, 1):
            parts.append(cyl('endless_drum', 0.046, 0.023, (sx * 0.033, dy_, mzc), DARK, 'x', 24, bev=0.003))
            parts.append(cyl('endless_hub', 0.019, 0.003, (sx * 0.046, dy_, mzc), AC, 'x', 12, bev=0.0006))
    for sx in (1, -1):
        parts.append(lathe('drum_ring', [(0.03, sx * 0.0255), (0.03, sx * 0.0272), (0.026, sx * 0.0272), (0.026, sx * 0.0255)], AC, 'x', 24, (mx, dy_, mzc)))
        parts.append(cyl('drum_hub', 0.011, 0.004, (sx * 0.027, dy_, mzc), ST, 'x', 6, bev=0.0006))
    kit.group('mag', parts)
    empty('muzzle', (0, 0.012, mz - 0.004))
    kit.bake_and_export(wid, out, size=1024, parts=('mag',))


def build(wid, out):
    P = SPECS[wid]
    kit.reset()
    if P['kind'] == 'pump':
        _pump(wid, P, out)
    elif P['kind'] == 'double':
        _double(wid, P, out)
    else:
        _auto(wid, out)
