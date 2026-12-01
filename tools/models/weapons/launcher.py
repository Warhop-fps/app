# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 좀비 모드 폭발 보조무기 생성기(gl_m32 여섯 발 유탄 발사기, rl_b9 한 발 로켓 발사관). 콘셉트 그림이 없어 총과 같은 언어
#          (무광 건메탈 + 국방색·카키 한 덩어리 + 작은 포인트 색 하나, 깨끗한 모따기, 글자 없음)로 설계했다.
#          실제 발사기의 고유 모양은 따르지 않는다: 회전 약실·굵은 총열·어깨에 메는 관 같은 장르 일반 구조만 쓰고 손잡이·방아쇠울은 gunparts.py의 고유 모양이다.
#          손·약실 축·로켓 자리는 js/weapons/viewmodel.js의 buildGlM32·buildRlB9와 같다.
#          움직이는 부품: gl_m32 = cylinder(z축 회전, 쏠 때마다 60°) / rl_b9 = rocket(총구에 꽂힌 로켓. 쏘면 사라지고 재장전 때 앞에서 들어온다).

import math

import kit
import gunparts as gp
from kit import box, boxes, cut, cyl, empty, finish, lathe, plain, profile, section


def _ring(name, r_out, r_in, z0, z1, y, mat, seg=20):
    """z0..z1 구간의 고리(속이 빈 회전체). 띠·테·죔쇠에 쓴다"""
    return lathe(name, [(r_out, z0), (r_out, z1), (r_in, z1), (r_in, z0)], mat, 'z', seg, (0, y, 0))


def _gl(out):
    BODY, DARK, OD, PO, GR, ST, RU, BRS = (finish('darkgrey'), finish('cerakote'), finish('olive'), finish('polymer'), finish('grip'), finish('steel'),
                                           finish('rubber'), finish('brass'))
    AC = finish('accent', (0.60, 0.42, 0.05))           # 포인트: 약실 앞으로 보이는 유탄 머리(노란 탄두)
    GLASS = plain('glass', (0.55, 0.75, 0.95), metal=0.2, rough=0.05, alpha=0.18)
    DOT = plain('reticle', (1.0, 0.18, 0.12), emit=6.0)
    w = 0.032
    CY, CZ, CR, RC, RCH = 0.015, -0.05, 0.056, 0.036, 0.016      # 약실 축 높이·가운데 z(빌더의 cylinder 묶음 자리), 바깥 반지름, 칸 원 반지름, 칸 반지름
    BY = CY + RC                                                 # 총열 축 = 맨 위 칸
    # ── 틀: 약실이 들어앉는 창이 뚫린 판. 앞 덩어리에 총열이 꽂히고 뒤 덩어리에 손잡이·개머리가 달린다 ──
    profile('frame', [(-0.14, 0.088), (0.058, 0.088), (0.08, 0.064), (0.08, -0.03), (0.054, -0.052), (-0.14, -0.052)], w, BODY, bev=0.0024,
            holes=[[(-0.107, 0.077), (0.007, 0.077), (0.007, -0.045), (-0.107, -0.045)]])
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0036, 0.0024) for (z, y) in ((-0.124, 0.07), (-0.124, -0.034), (0.03, 0.07), (0.05, -0.02)) for sx in (1, -1)], ST, 'x', 6)
    profile('latch', [(0.016, 0.03), (0.04, 0.03), (0.04, 0.018), (0.02, 0.018)], 0.004, ST, x=-(w / 2 + 0.0008), bev=0.001)      # 약실 풀림쇠
    cyl('axle', 0.0065, 0.13, (0, CY, CZ), ST, 'z', 10, bev=0)
    # ── 약실 뭉치(부품 'cylinder'): 칸 여섯·바깥 홈 여섯. 앞에는 유탄 머리, 뒤에는 황동 밑동이 보인다 ──
    c = lathe('cylinder', [(0, -0.05), (CR - 0.003, -0.05), (CR, -0.046), (CR, 0.046), (CR - 0.003, 0.05), (0, 0.05)], OD, 'z', 30, (0, CY, CZ))
    cs = []
    for i in range(6):
        a = math.radians(90 + i * 60)
        cs.append(kit.cyl('_ch', RCH, 0.05, (math.cos(a) * RC, CY + math.sin(a) * RC, CZ - 0.05), None, 'z', 16, bev=0))                  # 칸(앞에서 0.025 깊이)
        b = math.radians(120 + i * 60)
        cs.append(kit.cyl('_fl', 0.012, 0.066, (math.cos(b) * (CR + 0.0055), CY + math.sin(b) * (CR + 0.0055), CZ - 0.022), None, 'z', 12, bev=0))   # 바깥 홈
    cut(c, cs)
    objs = [c]
    for i in range(6):
        a = math.radians(90 + i * 60)
        px, py = math.cos(a) * RC, CY + math.sin(a) * RC
        objs.append(lathe('nose', [(0, -0.0125), (0.0075, -0.0105), (0.0128, -0.005), (0.015, 0.004), (0.015, 0.012), (0, 0.012)], AC, 'z', 14, (px, py, CZ - 0.036)))
    objs.append(gp.studs('rims', [(math.cos(math.radians(90 + i * 60)) * RC, CY + math.sin(math.radians(90 + i * 60)) * RC, CZ + 0.0508, 0.0128, 0.0018) for i in range(6)], BRS, 'z', 16))
    objs.append(gp.studs('primers', [(math.cos(math.radians(90 + i * 60)) * RC, CY + math.sin(math.radians(90 + i * 60)) * RC, CZ + 0.052, 0.0036, 0.0012) for i in range(6)], ST, 'z', 8))
    kit.group('cylinder', objs)
    # ── 굵은 총열(속이 비었다)·총구 테·죔쇠 둘·앞 가늠쇠 ──
    lathe('barrel', [(0.0232, -0.105), (0.0232, -0.296), (0.0212, -0.3), (0.0168, -0.3), (0.0168, -0.105)], BODY, 'z', 24, (0, BY, 0))
    _ring('muzzle_ring', 0.0262, 0.0228, -0.298, -0.284, BY, DARK, 24)
    for z in (-0.178, -0.222):
        _ring('clamp', 0.0256, 0.0228, z - 0.006, z + 0.006, BY, ST, 24)
    profile('front_sight', [(-0.292, BY + 0.024), (-0.276, BY + 0.024), (-0.279, BY + 0.04), (-0.289, BY + 0.04)], 0.005, ST, bev=0.0006)
    # ── 세운 앞 손잡이(총열 밑 죔쇠 덩어리에 달린다) ──
    y0 = BY - 0.036
    box('fg_block', (0.03, 0.02, 0.062), (0, y0 + 0.006, -0.2), DARK, bev=0.003)
    profile('foregrip', [(-0.219, y0), (-0.181, y0), (-0.183, y0 - 0.064), (-0.189, y0 - 0.082), (-0.211, y0 - 0.082), (-0.217, y0 - 0.064)], 0.029, GR, bev=0.0052, seg=3, angle=25)
    # ── 위 레일과 작은 반사식 조준기(틀의 윗대 위) ──
    gp.rail('rail', -0.134, 0.05, 0.088, DARK, w=0.0212)
    gp.optic_reflex(0.0944, -0.03, PO, GLASS, DOT)
    # ── 손잡이·방아쇠·뼈대 개머리(관 둘 + 고무 받침) ──
    gp.grip('grip', -0.052, 0.054, GR, cap=PO)
    gp.trigger_group('tguard', -0.052, -0.032, 0.03, BODY, ST)
    for y in (0.05, -0.012):
        cyl('stock_tube', 0.0095, 0.14, (0, y, 0.146), DARK, 'z', 12, bev=0.0008)
    box('stock_plate', (0.026, 0.096, 0.012), (0, 0.019, 0.083), BODY, bev=0.003)
    box('butt', (0.034, 0.108, 0.022), (0, 0.019, 0.225), RU, bev=0.005, seg=2)
    empty('muzzle', (0, BY, -0.302))
    kit.bake_and_export('gl_m32', out, size=1024, parts=('cylinder',))


def _bz(out):
    TUBE, BODY, DARK, OD, PO, GR, ST, RU = (finish('tan'), finish('darkgrey'), finish('cerakote'), finish('od'), finish('polymer'), finish('grip'), finish('steel'),
                                           finish('rubber'))
    AC = finish('accent', (0.55, 0.07, 0.04))           # 포인트: 로켓 탄두의 붉은 띠
    TY, R, RI = 0.07, 0.036, 0.0315                     # 발사관 축 높이, 바깥·안 반지름
    # ── 발사관(속이 비었다)·총구 테·뒤 나팔·보강 띠·뺨 닿는 고무 덮개 ──
    lathe('tube', [(R, -0.52), (R, 0.3), (RI, 0.3), (RI, -0.52)], TUBE, 'z', 28, (0, TY, 0))
    _ring('muzzle_collar', 0.0408, RI + 0.001, -0.527, -0.49, TY, DARK, 28)
    lathe('venturi', [(R + 0.0012, 0.282), (R + 0.0012, 0.296), (0.0505, 0.356), (0.0505, 0.366), (0.0462, 0.366), (0.0335, 0.3), (0.0335, 0.282)], DARK, 'z', 28, (0, TY, 0))
    for z in (-0.38, -0.14):
        _ring('band', R + 0.0022, R - 0.0004, z - 0.008, z + 0.008, TY, DARK, 28)
    _ring('cheek_pad', R + 0.0026, R - 0.0004, 0.05, 0.2, TY, RU, 28)
    boxes('pad_ribs', [((0.012, 0.006, 0.004), (0, TY + R + 0.0024, 0.066 + i * 0.02)) for i in range(7)], RU)
    # ── 방아쇠 집과 손잡이 ──
    w = 0.04
    profile('housing', [(-0.088, 0.042), (0.088, 0.042), (0.088, -0.004), (0.068, -0.024), (-0.07, -0.024), (-0.088, -0.006)], w, BODY, bev=0.0026)
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0036, 0.0024) for (z, y) in ((-0.07, 0.016), (0.07, 0.016), (0.0, 0.024)) for sx in (1, -1)], ST, 'x', 6)
    profile('safety', [(0.03, 0.012), (0.056, 0.01), (0.056, 0.004), (0.03, 0.0025)], 0.004, ST, x=-(w / 2 + 0.0006), bev=0.001)
    gp.grip('grip', -0.024, 0.032, GR, cap=PO)
    gp.trigger_group('tguard', -0.024, -0.05, 0.008, BODY, ST)
    # ── 세운 앞 손잡이 ──
    box('fg_block', (0.034, 0.022, 0.056), (0, 0.03, -0.22), BODY, bev=0.003)
    profile('foregrip', [(-0.239, 0.02), (-0.201, 0.02), (-0.203, -0.046), (-0.209, -0.064), (-0.231, -0.064), (-0.237, -0.046)], 0.029, GR, bev=0.0052, seg=3, angle=25)
    # ── 어깨 받침·점화선·왼쪽 접이식 조준 틀과 앞 가늠쇠 ──
    profile('rest', [(0.15, 0.04), (0.262, 0.04), (0.252, 0.004), (0.2, -0.006), (0.162, 0.012)], 0.036, RU, bev=0.005, seg=2)
    gp.path_tube('wire', [(0.0205, 0.03, 0.086), (0.03, 0.045, 0.1), (0.0378, 0.062, 0.2), (0.0388, 0.07, 0.272), (0.0372, 0.074, 0.29)], 0.0034, RU, 6)
    box('sight_base', (0.022, 0.014, 0.036), (-0.044, TY + 0.012, -0.12), DARK, bev=0.002)
    section('sight_frame', [(-0.064, TY + 0.016), (-0.034, TY + 0.016), (-0.034, TY + 0.07), (-0.064, TY + 0.07)], -0.1235, -0.1165, DARK, bev=0.0012,
            holes=[[(-0.0595, TY + 0.024), (-0.0385, TY + 0.024), (-0.0385, TY + 0.0655), (-0.0595, TY + 0.0655)]])
    box('sight_bar', (0.021, 0.0016, 0.0016), (-0.049, TY + 0.045, -0.12), ST, bev=0)
    box('front_base', (0.02, 0.012, 0.02), (-0.044, TY + 0.012, -0.46), DARK, bev=0.002)
    box('front_post', (0.0036, 0.036, 0.0036), (-0.049, TY + 0.034, -0.46), ST, bev=0.0006)
    # ── 로켓(부품 'rocket'): 총구 밖으로 탄두가 나온다. 묶음 자리 = 빌더와 같다(0, TY, -0.5) ──
    rz = -0.5
    body = lathe('rocket', [(0, 0.11), (0.0295, 0.11), (0.0295, -0.03), (0.026, -0.052), (0.0118, -0.1), (0, -0.1)], OD, 'z', 20, (0, TY, rz))
    band = lathe('rocket_band', [(0.0246, -0.058), (0.0205, -0.072), (0.0192, -0.072), (0.0233, -0.058)], AC, 'z', 20, (0, TY, rz))      # 총구 밖으로 나온 탄두 빗면에 두른다
    fuze = lathe('rocket_fuze', [(0, -0.099), (0.0106, -0.099), (0.0106, -0.105), (0.0046, -0.119), (0, -0.1212)], ST, 'z', 14, (0, TY, rz))
    kit.group('rocket', [body, band, fuze])
    empty('muzzle', (0, TY, -0.622))
    kit.bake_and_export('rl_b9', out, size=1024, parts=('rocket',))


def build(wid, out):
    kit.reset()
    {'gl_m32': _gl, 'rl_b9': _bz}[wid](out)
