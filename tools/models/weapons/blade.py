# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 근접 무기 생성기(ml_knife 호크빌, ml_tanto 탄토, ml_gurkha 구르카, ml_case 서류 가방, ml_saw 전기톱, ml_katana 카타나, ml_yasuo 질풍검). 콘셉트 그림이 없어
#          총과 같은 언어(무광 건메탈·검정 + 작은 포인트 색 하나, 깨끗한 모따기, 글자 없음)로 설계했다.
#          손 자리·칼끝(휘두르기 궤적이 시작하는 점)은 js/weapons/viewmodel.js의 같은 무기 빌더와 맞춘다.
#          움직이는 부품: 칼 = blade / 전기톱 = chainTop·chainBot / 긴 칼(카타나·질풍검) = blade(게임이 날 빛 무늬를 입히는 칼날), saya(꺼낼 때 미끄러져 빠지는 칼집).
#          긴 칼의 날 빛·스치는 빛줄기·날끝 빛 띠·칼집 뽑기 동작은 게임 코드가 그대로 맡는다(viewmodel.js buildMlKatana의 bladeFx).

import math

import bmesh
import bpy

import kit
import gunparts as gp
from kit import T, box, boxes, cut, cutter_box, cyl, empty, finish, lathe, plain, profile, section


def _blade(name, spine, edge, mat, edge_mat, t=0.0046, inset=0.0034, straight=False):
    """
    칼날. spine = 등 쪽 윤곽 [(z, y), ...](밑동 → 칼끝), edge = 날 쪽 윤곽(칼끝 → 밑동). 두꺼운 몸판 위에 얇고 밝은 날 판을 겹쳐
    날을 간 면처럼 보이게 한다(몸판의 날 쪽 가장자리를 inset만큼 안으로 들인다)
    """
    cz = sum(p[0] for p in spine) / len(spine)
    cy = sum(p[1] for p in spine) / len(spine)
    body_edge = []
    for (z, y) in edge[1:]:
        dz, dy = (0.0, 1.0) if straight else (cz - z, cy - y)      # straight: 긴 칼은 날 폭 방향(등 쪽)으로만 들인다
        d = math.hypot(dz, dy) or 1.0
        body_edge.append((z + dz / d * inset, y + dy / d * inset))
    main = profile(name, spine + body_edge, t, mat, bev=0.0011, seg=1)
    thin = profile(name + '_edge', spine + edge[1:], t * 0.34, edge_mat, bev=0)
    return kit.group(name, [main, thin])


def _knife(out):
    ST, DK, PO, GR = finish('steel'), finish('darkgrey'), finish('polymer'), finish('grip')
    AC = finish('accent', (0.62, 0.22, 0.04))
    z0 = -0.03
    # 갈고리 날: 등은 곧다가 끝에서 아래로 굽고, 날 쪽은 안으로 휜다. 밑동에 톱니 다섯
    spine = [(z0, 0.011), (z0 - 0.07, 0.012), (z0 - 0.115, 0.011), (z0 - 0.142, 0.006), (z0 - 0.16, -0.006), (z0 - 0.168, -0.019)]
    edge = [(z0 - 0.168, -0.019), (z0 - 0.156, -0.016), (z0 - 0.14, -0.006), (z0 - 0.118, -0.0035), (z0 - 0.09, -0.006)]
    for i in range(5):
        u = 0.09 - i * 0.013
        edge += [(z0 - u + 0.0065, -0.0125), (z0 - u + 0.013, -0.0065)]
    edge += [(z0, -0.012)]
    b = _blade('blade', spine, edge, DK, finish('bright'))
    cut(b, [kit.cutter_slot(0.05, 0.0034, 0.004, (sx * 0.0023, 0.0045, z0 - 0.07), axis='z', side='x', steps=3) for sx in (1, -1)])
    # 날밑·손잡이(판 둘 + 육각 나사)·끝 고리
    profile('guard', [(-0.021, 0.02), (-0.03, 0.02), (-0.033, 0.012), (-0.033, -0.022), (-0.027, -0.031), (-0.021, -0.022)], 0.014, ST, bev=0.0016)
    profile('tang', [(-0.022, 0.012), (0.094, 0.011), (0.104, 0.002), (0.098, -0.013), (-0.022, -0.013)], 0.005, ST, bev=0.0008)
    profile('scale', [(-0.02, 0.014), (0.03, 0.016), (0.09, 0.0135), (0.098, 0.006), (0.096, -0.012), (0.07, -0.0165), (0.04, -0.0135), (0.01, -0.0165), (-0.02, -0.014)], 0.031, GR,
            bev=0.0058, seg=3, angle=25)
    gp.studs('scale_scr', [(sx * 0.0156, 0.0, z, 0.0034, 0.0016) for z in (-0.006, 0.038, 0.08) for sx in (1, -1)], ST, 'x', 6)
    lathe('ring', [(0.0105, -0.0022), (0.0105, 0.0022), (0.0064, 0.0022), (0.0064, -0.0022)], AC, 'x', 14, (0, -0.004, 0.107))      # 포인트: 주황 끈 고리
    empty('muzzle', (0, -0.018, -0.198))
    kit.bake_and_export('ml_knife', out, size=512, parts=('blade',), thumb_dir=(-1.0, 0.0, 0.12))


def _tanto(out):
    ST, DK, PO, GR, BL = finish('steel'), finish('cerakote'), finish('polymer'), finish('grip'), finish('blued')
    AC = finish('accent', (0.62, 0.22, 0.04))
    z0 = -0.028
    spine = [(z0, 0.0142), (z0 - 0.142, 0.0142), (z0 - 0.178, 0.008)]
    edge = [(z0 - 0.178, 0.008), (z0 - 0.15, -0.0142), (z0, -0.0158)]
    b = _blade('blade', spine, edge, DK, finish('bright'), t=0.0052, inset=0.0052)
    cut(b, [kit.cutter_slot(0.085, 0.003, 0.004, (sx * 0.0026, 0.007, z0 - 0.066), axis='z', side='x', steps=3) for sx in (1, -1)])
    box('mark', (0.0054, 0.0026, 0.016), (0, 0.0015, z0 - 0.018), AC, bev=0)                  # 포인트: 밑동의 작은 주황 표식
    profile('guard', [(-0.032, 0.021), (-0.0235, 0.021), (-0.0235, -0.03), (-0.032, -0.03)], 0.014, BL, bev=0.0012)
    # 손잡이: 타원 단면, 마름모 끈 무늬(돋은 띠 넷)·쇠 끝
    section('handle', kit.octagon(0.025, 0.033, -0.003, 0.008), -0.024, 0.086, GR, bev=0.002)
    for i in range(4):
        section('wrap', kit.octagon(0.0272, 0.0352, -0.003, 0.0086), -0.012 + i * 0.026, -0.004 + i * 0.026, PO, bev=0.0008)
    section('pommel', kit.octagon(0.0268, 0.0348, -0.003, 0.0086), 0.084, 0.098, BL, bev=0.0016)
    box('pommel_tip', (0.012, 0.016, 0.006), (0, -0.003, 0.1), BL, bev=0.002)
    empty('muzzle', (0, 0.008, -0.206))
    kit.bake_and_export('ml_tanto', out, size=512, parts=('blade',), thumb_dir=(-1.0, 0.0, 0.12))


def _gurkha(out):
    ST, WOOD, BRS = finish('steel'), finish('darkwood'), finish('brass')
    z0 = -0.038
    spine = [(z0, 0.012), (z0 - 0.07, 0.014), (z0 - 0.115, 0.0105), (z0 - 0.16, -0.002), (z0 - 0.2, -0.022), (z0 - 0.245, -0.049), (z0 - 0.275, -0.07)]
    edge = [(z0 - 0.275, -0.07), (z0 - 0.245, -0.079), (z0 - 0.21, -0.077), (z0 - 0.17, -0.064), (z0 - 0.125, -0.047), (z0 - 0.08, -0.028), (z0 - 0.04, -0.018), (z0 - 0.02, -0.016),
            (z0 - 0.014, -0.009), (z0 - 0.008, -0.016), (z0, -0.015)]
    b = _blade('blade', spine, edge, ST, finish('bright'), t=0.0052, inset=0.006)
    cut(b, [kit.cutter_slot(0.07, 0.003, 0.004, (sx * 0.0026, 0.007, z0 - 0.05), axis='z', side='x', steps=3) for sx in (1, -1)])
    profile('handle', [(-0.03, 0.015), (0.0, 0.017), (0.05, 0.013), (0.092, 0.003), (0.11, -0.012), (0.1, -0.026), (0.055, -0.021), (0.0, -0.021), (-0.03, -0.017)], 0.027, WOOD,
            bev=0.0052, seg=3, angle=25)
    box('guard', (0.03, 0.05, 0.011), (0, -0.002, -0.034), BRS, bev=0.002)             # 포인트: 황동 날밑·띠·끝
    box('band', (0.0288, 0.041, 0.005), (0, -0.003, 0.03), BRS, bev=0.001)
    profile('pommel', [(0.096, 0.004), (0.112, -0.01), (0.116, -0.024), (0.1, -0.03), (0.094, -0.022)], 0.03, BRS, bev=0.002)
    empty('muzzle', (0, -0.07, -0.313))
    kit.bake_and_export('ml_gurkha', out, size=512, parts=('blade',), thumb_dir=(-1.0, 0.0, 0.12))


def _case(out):
    SH, DK, ST, GR, BRS = finish('darkgrey'), finish('cerakote'), finish('steel'), finish('grip'), finish('gold')
    W, H, Tk, top = 0.23, 0.15, 0.052, -0.028
    cy = top - H / 2
    # 손잡이(원점, z축)와 받침
    section('handle', kit.octagon(0.021, 0.021, 0.0, 0.006), -0.036, 0.036, GR, bev=0.002)
    for sz in (1, -1):
        profile('post', [(sz * 0.036, 0.008), (sz * 0.05, 0.008), (sz * 0.05, top + 0.004), (sz * 0.036, top + 0.004)], 0.012, ST, bev=0.002)
        box('post_base', (0.022, 0.006, 0.03), (0, top + 0.002, sz * 0.043), ST, bev=0.0016)
    # 몸통: 세로 골이 진 단단한 껍데기, 가운데 이음매 띠, 쇠 모서리 여덟
    shell = box('shell', (Tk, H, W), (0, cy, 0), SH, bev=0.006, seg=2)
    cut(shell, [cutter_box((0.003, H - 0.036, 0.012), (sx * Tk / 2, cy - 0.004, -0.075 + i * 0.03)) for i in range(6) for sx in (1, -1)])
    box('seam', (0.0075, H + 0.003, W + 0.003), (0, cy, 0), DK, bev=0.001)
    for sy in (1, -1):
        for sz in (1, -1):
            box('corner', (Tk + 0.004, 0.02, 0.02), (0, cy + sy * (H / 2 - 0.008), sz * (W / 2 - 0.008)), ST, bev=0.003)
    for sx in (1, -1):                                  # 잠금쇠 둘(포인트: 금빛)
        for sz in (1, -1):
            box('latch', (0.004, 0.022, 0.028), (sx * (Tk / 2 + 0.0015), top - 0.016, sz * 0.072), BRS, bev=0.0012)
            box('latch_tab', (0.0032, 0.007, 0.012), (sx * (Tk / 2 + 0.0038), top - 0.012, sz * 0.072), DK, bev=0.001)
    empty('muzzle', (0, top - H, -W / 2))
    kit.bake_and_export('ml_case', out, size=512, parts=(), thumb_dir=(-0.82, 0.5, 0.28), thumb_ortho=False)


def _saw(out):
    BODY, DK, PO, GR, ST, BR, RU = finish('darkgrey'), finish('cerakote'), finish('polymer'), finish('grip'), finish('steel'), finish('bright'), finish('rubber')
    AC = finish('accent', (0.66, 0.26, 0.03))
    # 뒤 손잡이(오른손, 원점·z축)와 아래 보호대·방아쇠
    section('rear_grip', kit.octagon(0.029, 0.029, 0.0, 0.008), -0.03, 0.1, GR, bev=0.002)
    profile('rear_loop', [(-0.03, -0.054), (0.112, -0.054), (0.112, 0.014), (0.096, 0.014), (0.096, -0.04), (-0.03, -0.04)], 0.024, DK, bev=0.003)
    box('trigger', (0.007, 0.016, 0.014), (0, -0.019, -0.012), ST, bev=0.002)
    box('lockout', (0.009, 0.007, 0.026), (0, 0.0165, 0.0), AC, bev=0.002)
    # 엔진 몸통(각진 통)·위 덮개(포인트: 주황)·냉각 핀·시동 손잡이·연료 마개·머플러
    profile('engine', [(-0.03, 0.045), (-0.17, 0.05), (-0.215, 0.025), (-0.225, -0.035), (-0.205, -0.085), (-0.03, -0.085), (-0.02, -0.02)], 0.092, BODY, bev=0.005, seg=2)
    profile('top_cover', [(-0.035, 0.056), (-0.16, 0.06), (-0.192, 0.044), (-0.035, 0.038)], 0.072, AC, bev=0.003)
    boxes('fins', [((0.005, 0.052, 0.006), (0.0468, -0.022, -0.06 - i * 0.02)) for i in range(6)], DK)
    box('starter', (0.012, 0.016, 0.05), (0.052, 0.02, -0.1), PO, bev=0.003)
    cyl('fuel_cap', 0.0125, 0.01, (-0.049, -0.05, -0.06), PO, 'x', 12, bev=0.0012)
    cyl('oil_cap', 0.009, 0.008, (-0.048, -0.05, -0.14), AC, 'x', 12, bev=0.001)
    box('muffler', (0.07, 0.03, 0.022), (0.01, -0.03, -0.228), ST, bev=0.003)
    gp.studs('engine_scr', [(sx * 0.0465, y, z, 0.0036, 0.0024) for (z, y) in ((-0.045, 0.03), (-0.19, 0.02), (-0.19, -0.07), (-0.045, -0.07)) for sx in (1, -1)], ST, 'x', 6)
    # 위 손잡이(왼손): 왼쪽 면을 타고 올라와 몸통 위를 가로지른다. 그 앞에 손 보호대
    box('front_post', (0.016, 0.13, 0.016), (-0.056, 0.0, -0.15), DK, bev=0.004)
    cyl('front_bar', 0.0125, 0.078, (-0.019, 0.072, -0.15), GR, 'x', 12, bev=0.001)
    box('front_post_r', (0.016, 0.034, 0.016), (0.014, 0.058, -0.15), DK, bev=0.004)
    profile('hand_guard', [(-0.196, 0.034), (-0.204, 0.034), (-0.214, 0.1), (-0.204, 0.108), (-0.198, 0.1)], 0.1, PO, x=-0.005, bev=0.002)
    # 안내판(둥근 코)·가운데 홈·가장자리 궤도
    barY, barZ0, barLen, barH = -0.05, -0.2, 0.38, 0.052
    nose = barZ0 - barLen
    r = barH / 2
    arc = [(nose - r * math.sin(math.radians(a)), barY - r * math.cos(math.radians(a))) for a in range(0, 181, 20)]
    profile('bar', [(barZ0 + 0.02, barY - r), *arc, (barZ0 + 0.02, barY + r)], 0.006, BR, bev=0.0008, seg=1)
    arc2 = [(nose - (r - 0.012) * math.sin(math.radians(a)), barY - (r - 0.012) * math.cos(math.radians(a))) for a in range(0, 181, 30)]
    profile('bar_groove', [(barZ0 - 0.03, barY - r + 0.012), *arc2, (barZ0 - 0.03, barY + r - 0.012)], 0.0068, DK, bev=0)
    arc3 = [(nose - (r + 0.003) * math.sin(math.radians(a)), barY - (r + 0.003) * math.cos(math.radians(a))) for a in range(0, 181, 20)]
    profile('bar_track', [(barZ0 + 0.01, barY - r - 0.003), *arc3, (barZ0 + 0.01, barY + r + 0.003)], 0.0036, DK, bev=0)
    box('bar_clamp', (0.05, 0.06, 0.07), (0.014, barY, barZ0 + 0.03), DK, bev=0.004)
    gp.studs('bar_nuts', [(0.0398, barY, barZ0 + 0.012 + i * 0.03, 0.006, 0.004) for i in range(2)], ST, 'x', 6)
    # 톱날 줄(부품 chainTop·chainBot): 한 칸(0.024)마다 날 하나. 묶음 자리 = 빌더와 같다
    gap = 0.024
    for name, sy, sx in (('chainTop', 1, 1), ('chainBot', -1, -1)):
        y = barY + sy * (r + 0.004)
        items = []
        z = barZ0 - 0.02
        while z > nose + gap + 0.005:
            items.append(((0.0092, 0.007, 0.012), (0, y, z)))
            items.append(((0.0034, 0.0055, 0.005), (sx * 0.003, y + sy * 0.0052, z - sy * 0.004)))
            z -= gap
        boxes(name, items, ST)
    empty('muzzle', (0, barY, nose - r))
    kit.bake_and_export('ml_saw', out, size=1024, parts=('chainTop', 'chainBot'))


# ── 긴 칼(카타나·질풍검): 1인칭 코드 도형(viewmodel.js buildMlKatana)과 같은 치수로 짓는다 ──────────────
# 칼날 UV는 스스로 펼친다: u = 길이(0 밑동 .. 1 칼끝), v = 텍스처 맨 위 띠(BLADE_V1에서 아래로 BLADE_VH) 안의 폭(0 날 .. 1 등). 양면이 같은 자리를 쓴다.
# 게임(viewmodel.js BLADE_UV)이 이 띠에 맞춰 날 빛 무늬·스치는 빛줄기를 입히므로, 값을 바꾸면 그쪽도 함께 바꾼다.
BLADE_V1, BLADE_VH, BLADE_BAND = 0.995, 0.10, 0.12
GRIP_Z = -0.13                                      # 칼 묶음 자리(빌더의 sword.position.z): 코등이 ~ 두 손 가운데
SWORDS = {
    # L·W0·W1·T0·T1·sag·tip·tipPow·rings·tipRings = 빌더의 bladeLoft 값과 같다(같은 윤곽이어야 날 빛 띠·칼집 미끄러짐·휘두르기 궤적이 맞는다)
    'ml_katana': dict(L=1.12, W0=0.042, W1=0.03, T0=0.0092, T1=0.0056, sag=0.064, tip=0.092, tipPow=2.25, rings=34, tipRings=10, gale=False),
    'ml_yasuo': dict(L=1.24, W0=0.046, W1=0.032, T0=0.0092, T1=0.0056, sag=0.026, tip=0.13, tipPow=2.25, rings=38, tipRings=12, gale=True),
}
RIDGE = 0.7


def _arc(L, sag, k=1.0):
    """호 좌표: frame(s) = (y, z, ny, nz). s = 밑동에서 호를 따라 간 거리(칼끝 쪽 +), n 방향 = 등 쪽. k = 반지름 배율(손잡이는 더 완만하다)"""
    rc = ((L * L) / (8 * sag) + sag / 2) * k

    def frame(s):
        th = s / rc
        c, sn = math.cos(th), math.sin(th)
        return rc * (1 - c), -rc * sn, c, sn
    return rc, frame


def _sec(P, s):
    """칼날 단면: (두께, 등, 등마루 턱, 능선, 날)의 n 좌표. 칼끝 구간에서는 모두 등 쪽으로 모인다"""
    sk = P['L'] - P['tip']
    u = min(max(s / sk, 0.0), 1.0)
    W, T = P['W0'] + (P['W1'] - P['W0']) * u, P['T0'] + (P['T1'] - P['T0']) * u
    a, e = 0.38 * W, -0.62 * W
    r, m = e + RIDGE * W, 0.33 * W
    if s <= sk:
        return T, a, m, r, e
    q = (s - sk) / P['tip']
    return T * (1 - q ** 1.7), a, m + (a - m) * q, r + (a - r) * q ** 1.15, e + (a - e) * q ** P['tipPow']


def _loft(name, P, frame, mat, sub=4, niku=0.14):
    """등·능선·날이 있는 곡선 칼날(빌더의 bladeLoft와 같은 꼴). 면 묶음(등마루·능선 위·날 면)마다 정점을 따로 두어 능선과 칼끝 경계가 각지게 보인다"""
    L, sk = P['L'], P['L'] - P['tip']
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')

    def mune_a(sec, sd):
        t, a, m, r, e = sec
        return [(0.0, a), (sd * 0.3 * t, m)]

    def mune_b(sec, sd):
        t, a, m, r, e = sec
        return [(sd * 0.3 * t, m), (sd * 0.5 * t, r)]

    def flat(sec, sd):
        t, a, m, r, e = sec
        return [(sd * 0.5 * t * ((1 - k / sub) + niku * math.sin(math.pi * k / sub)), r + (e - r) * k / sub) for k in range(sub + 1)]

    def strip(S, sd, build):
        cache, grid = {}, []
        for s in S:
            fy, fz, ny, nz = frame(s)
            sec = _sec(P, s)
            row = []
            for (x, n) in build(sec, sd):
                p = (round(x, 7), round(fy + n * ny, 7), round(fz + n * nz + GRIP_Z, 7))
                if p not in cache:
                    cache[p] = bm.verts.new(T(*p))
                fv = min(max((n - sec[4]) / max(1e-6, sec[1] - sec[4]), 0.0), 1.0)
                row.append((cache[p], (s / L, BLADE_V1 - BLADE_VH * fv)))
            grid.append(row)
        for i in range(len(grid) - 1):
            for j in range(len(grid[0]) - 1):
                A, B, C, D = grid[i][j], grid[i + 1][j], grid[i][j + 1], grid[i + 1][j + 1]
                quad, seen = [], set()
                for c in ((A, C, D, B) if sd > 0 else (A, B, D, C)):
                    if c[0] not in seen:
                        seen.add(c[0])
                        quad.append(c)
                if len(quad) < 3:
                    continue
                f = bm.faces.new([c[0] for c in quad])
                for lp, c in zip(f.loops, quad):
                    lp[uvl].uv = c[1]

    main = [sk * i / P['rings'] for i in range(P['rings'] + 1)]
    tip = [sk + P['tip'] * i / P['tipRings'] for i in range(P['tipRings'] + 1)]
    for S in (main, tip):
        for sd in (1, -1):
            for b in (mune_a, mune_b, flat):
                strip(S, sd, b)
    ob = kit.mesh_obj(name, bm, mat)
    ob['uv_fixed'] = 1
    return ob


def _arc_tube(name, frame, stations, mat, seg=16):
    """호를 따라가는 타원 통(손잡이·칼집·고리). stations = [(s, ex, ey, n), ...]: ex·ey = 반지름(두께·폭 방향), n = 호에서 등 쪽으로 민 거리"""
    bm = bmesh.new()
    rings = []
    for (s, ex, ey, n) in stations:
        fy, fz, ny, nz = frame(s)
        ring = []
        for j in range(seg):
            ph = -math.pi / 2 + 2 * math.pi * j / seg
            nn = n + ey * math.sin(ph)
            ring.append(bm.verts.new(T(ex * math.cos(ph), fy + nn * ny, fz + nn * nz + GRIP_Z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for j in range(seg):
            k = (j + 1) % seg
            bm.faces.new([rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return kit.bevel(kit.mesh_obj(name, bm, mat), 0)


def _hamon(P, w=1024, h=96):
    """
    칼날 재질: 담금질 경계(하몬)가 파도치고 날 쪽은 서리처럼 희며 능선 위는 어둡게 닦였다. 빌더의 katanaTextures와 같은 무늬를 그려
    칼날 UV 띠에 입힌 뒤 다른 부품과 함께 굽는다. 돌려주는 값 = 굽기용 재질(kit의 채널 표에 등록)
    """
    import numpy as np
    ki = 1 - P['tip'] / P['L']
    fract = lambda x: x - np.floor(x)
    hash2 = lambda x, y: fract(np.sin(x * 127.1 + y * 311.7) * 43758.5453)

    def vnoise(x, y):
        xi, yi = np.floor(x), np.floor(y)
        xf, yf = x - xi, y - yi
        u, v = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf)
        a, b, c, d = hash2(xi, yi), hash2(xi + 1, yi), hash2(xi, yi + 1), hash2(xi + 1, yi + 1)
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v

    def smooth(a, b, x):
        t = np.clip((x - a) / (b - a), 0, 1)
        return t * t * (3 - 2 * t)

    lerp = lambda a, b, t: a + (b - a) * t
    one = np.ones((h, w), dtype=np.float64)
    U, V = np.linspace(0, 1, w)[None, :] * one, np.linspace(0, 1, h)[:, None] * one       # 줄 0 = 날(v 0)
    X, Y = np.arange(w)[None, :] * one, np.arange(h)[:, None] * one
    tau = 2 * math.pi
    ham = (0.235 + np.abs(np.sin(U * tau * 7.5 + 0.6)) ** 0.7 * 0.085 + 0.03 * np.sin(U * tau * 3.1 + 1.7) + 0.022 * np.sin(U * tau * 17.3)
           + (vnoise(U * 60, 3.3 * one) - 0.5) * 0.05)
    ham = lerp(0.13, ham, smooth(0.02, 0.1, U))                                           # 밑동은 낮게 시작
    ham = np.where(U > ki, lerp(ham, 0.66, smooth(ki, 1, U)), ham)                        # 칼끝에서 등 쪽으로 돈다
    grain = vnoise(U * 150, V * 7) * 0.6 + vnoise(U * 460, V * 22) * 0.4
    hi = V > RIDGE
    groove = (U > 0.035) & (U < 0.72) & (V > RIDGE + 0.075) & (V < RIDGE + 0.2)           # 긴 홈
    v_hi = 66 + grain * 16 - np.where(groove, 26 * smooth(0.035, 0.05, U) * (1 - smooth(0.68, 0.72, U)), 0)
    t = smooth(ham - 0.012, ham + 0.022, V)
    v_lo = lerp(226 + (vnoise(U * 70, V * 12) - 0.5) * 20, 112 + (grain - 0.5) * 42, t)
    v_lo = v_lo + np.exp(-((V - ham) / 0.014) ** 2) * 22                                  # 경계의 밝은 안개
    v_lo = v_lo + np.where((np.abs(V - ham - 0.018) < 0.05) & (hash2(np.floor(X / 2), Y) > 0.965), 46, 0)   # 경계의 작은 반짝임
    streak = np.sin(U * 900 + vnoise(U * 40, one) * 6) > 0.93                             # 경계에서 날 쪽으로 내려오는 옅은 줄
    v_lo = v_lo - np.where((V < ham) & (V > ham - 0.11) & streak, 14, 0)
    v_lo = lerp(v_lo, 250, np.exp(-(V / 0.03) ** 2))                                      # 날끝
    val = np.where(hi, v_hi, v_lo)
    val = val + np.where(np.abs(V - RIDGE) < 0.007, 58, 0) + np.where(U > ki, 10, 0)      # 능선, 칼끝 면
    val = val + np.where((np.abs(U - ki) < 0.0015) & (V < RIDGE + 0.02), 70, 0)           # 칼끝 경계선
    tint = np.where(hi, 1.1, 1.05)
    col = np.clip(np.stack([val / tint, val * 0.985, val * tint, 255 * one], -1) / 255.0, 0, 1).astype(np.float32)
    t2 = smooth(ham - 0.02, ham + 0.03, V)
    rough = np.where(hi, 0.14, lerp(0.5, 0.17, t2))                                       # 날 쪽은 서리처럼 거칠고, 지와 능선 위는 거울에 가깝다
    rough = np.where(V < 0.03, 0.2, rough)
    orm = np.stack([one, rough, lerp(0.72, 1.0, t2), one], -1).astype(np.float32)

    def image(nm, px, cs):
        im = bpy.data.images.new(nm, w, h, alpha=False)
        im.colorspace_settings.name = cs
        im.pixels[:] = px.ravel()
        return im

    m = bpy.data.materials.new('hamon')
    m.use_nodes = True
    N, Lk = m.node_tree.nodes, m.node_tree.links
    for n in list(N):
        N.remove(n)
    out = N.new('ShaderNodeOutputMaterial')
    tc = N.new('ShaderNodeTexCoord')
    mp = N.new('ShaderNodeMapping')                     # 텍스처 띠 → (u, v): v = (BLADE_V1 - V) / BLADE_VH
    mp.inputs['Scale'].default_value = (1.0, -1.0 / BLADE_VH, 1.0)
    mp.inputs['Location'].default_value = (0.0, BLADE_V1 / BLADE_VH, 0.0)
    Lk.new(tc.outputs['UV'], mp.inputs['Vector'])
    tex = []
    for nm, px, cs in (('hamon_color', col, 'sRGB'), ('hamon_orm', orm, 'Non-Color')):
        n = N.new('ShaderNodeTexImage')
        n.image = image(nm, px, cs)
        n.extension = 'EXTEND'
        Lk.new(mp.outputs['Vector'], n.inputs['Vector'])
        tex.append(n)
    sep = N.new('ShaderNodeSeparateColor')
    Lk.new(tex[1].outputs['Color'], sep.inputs['Color'])
    bsdf = N.new('ShaderNodeBsdfPrincipled')
    Lk.new(tex[0].outputs['Color'], bsdf.inputs['Base Color'])
    Lk.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    Lk.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    em = N.new('ShaderNodeEmission')
    Lk.new(bsdf.outputs[0], out.inputs['Surface'])
    kit._CH['hamon'] = {'color': tex[0].outputs['Color'], 'metal': sep.outputs['Blue'], 'rough': sep.outputs['Green'], 'emit': em, 'bsdf': bsdf, 'out': out}
    return m


def _superellipse(a, b, n, cy, steps=48):
    out = []
    for i in range(steps):
        t = 2 * math.pi * i / steps
        ct, st = math.cos(t), math.sin(t)
        out.append((a * math.copysign(abs(ct) ** (2 / n), ct), cy + b * math.copysign(abs(st) ** (2 / n), st)))
    return out


def _crescent(sign, cy):
    """코등이의 초승달 구멍(오리지널 문양). 빌더와 같은 치수"""
    cx, R, cx2, R2, A, n = sign * 0.0148, 0.0145, sign * 0.009, 0.0136, 1.02, 12
    pts = [(cx + sign * R * math.cos(-A + 2 * A * i / n), cy + R * math.sin(-A + 2 * A * i / n)) for i in range(n + 1)]
    pts += [(cx2 + sign * R2 * math.cos(-A + 2 * A * i / n) * 1.06, cy + R * 0.86 * math.sin(-A + 2 * A * i / n)) for i in range(n, -1, -1)]
    return pts


def _quad_path(p0, segs, steps=6):
    """2차 곡선을 이은 윤곽. segs = [(조절점, 끝점), ...]"""
    out, a = [p0], p0
    for (c, b) in segs:
        for i in range(1, steps + 1):
            t = i / steps
            out.append(((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]))
        a = b
    return out[:-1] if out[-1] == p0 else out


def _sword(wid, out):
    P = SWORDS[wid]
    gale = P['gale']
    ST, DK, PO, BL, GOLD, LQ = finish('steel'), finish('cerakote'), finish('polymer'), finish('blued'), finish('gold'), finish('lacquer')
    # 포인트 색: 카타나 = 짙은 붉은 손잡이 장식·칼집 끈 / 질풍검 = 청록 날개 코등이·칼집 끈
    AC = finish('accent', (0.10, 0.50, 0.46) if gale else (0.45, 0.05, 0.05))
    rc, frame = _arc(P['L'], P['sag'])
    rh, hframe = _arc(P['L'], P['sag'], 1.7)            # 손잡이는 칼날 곡선을 이어 받되 더 완만하다
    Z = lambda z: z + GRIP_Z
    # ── 칼날(부품 'blade'): 게임이 이 노드에 날 빛 무늬를 입힌다 ──
    _loft('blade', P, frame, _hamon(P))
    t0, a0, m0, r0, e0 = _sec(P, 0.0)
    cy = (a0 + e0) / 2                                  # 칼날 단면 가운데(손잡이 축과 맞춘다)
    # ── 칼날 옷(금색 고리)·와셔 둘·코등이(둥근 사각 철판에 초승달 구멍 둘 + 밝은 테) ──
    hw, ht = (a0 - e0) * 0.54, t0 * 0.68
    _arc_tube('habaki', frame, [(0.036, ht * 0.92, hw * 0.95, cy), (0.034, ht, hw, cy), (0.004, ht * 1.04, hw * 1.04, cy), (0.0, ht * 1.04, hw * 1.04, cy)], GOLD, 12)
    oval = [(0.0122 * math.cos(2 * math.pi * i / 18), cy + 0.024 * math.sin(2 * math.pi * i / 18)) for i in range(18)]
    for z in (0.004, 0.013):
        section('seppa', oval, Z(z - 0.001), Z(z + 0.001), GOLD, bev=0)
    section('tsuba', _superellipse(0.0395, 0.0465, 2.7, cy), Z(0.0064), Z(0.0106), BL, bev=0.0008, seg=1, holes=[_crescent(1, cy), _crescent(-1, cy)])
    section('tsuba_rim', _superellipse(0.0404, 0.0474, 2.7, cy), Z(0.0056), Z(0.0114), ST, bev=0.0004, seg=1, holes=[_superellipse(0.0382, 0.0452, 2.7, cy)])
    if gale:
        # 바람을 닮은 양쪽 날개형 코등이(포인트 색)와 가운데 빛나는 보석
        wing = _quad_path((0.027, -0.018), [((0.057, -0.045), (0.084, 0.002)), ((0.067, 0.01), (0.049, 0.008)), ((0.067, 0.035), (0.055, 0.041)), ((0.039, 0.025), (0.027, 0.018))])
        for sx in (1, -1):
            section('wing', [(sx * x, cy + y) for (x, y) in wing], Z(0.0085), Z(0.0125), AC, bev=0.0008, seg=1)
        jz = Z(0.017)
        kit.hull('jewel', [(0.0084, cy, jz), (-0.0084, cy, jz), (0, cy + 0.0168, jz), (0, cy - 0.0168, jz), (0, cy, jz + 0.0054), (0, cy, jz - 0.0054)],
                 plain('jewel', (0.25, 0.97, 0.78), rough=0.15, emit=2.4), bev=0)
    # ── 손잡이: 타원 통 + 돋은 끈 띠 + 쇠 고리(후치)·끝 마개(카시라) + 장식(메누키) ──
    HL, ex, ey = 0.268, 0.0138, 0.0178
    st = []
    for i in range(15):
        t = i / 14
        waist = 1 - 0.08 * math.sin(math.pi * t)
        st.append((-(0.03 + t * (HL - 0.03)), ex * waist * (1 + 0.05 * t), ey * waist * (1.02 + 0.01 * t), cy))
    core = finish('accent', (0.012, 0.055, 0.075)) if gale else DK
    _arc_tube('tsuka', hframe, st, core, 18)
    wraps = [(-0.047 - i * 0.031, 0.006) for i in range(7)] if gale else [(-0.046 - i * 0.0245, 0.014) for i in range(9)]
    for (s, wd) in wraps:
        _arc_tube('wrap', hframe, [(s + 0.0006, ex * 0.98, ey * 0.98, cy), (s, ex * 1.07, ey * 1.06, cy), (s - wd, ex * 1.07, ey * 1.06, cy), (s - wd - 0.0006, ex * 0.98, ey * 0.98, cy)],
                  finish('lightgrey') if gale else PO, 18)
    _arc_tube('fuchi', hframe, [(-0.0145, ex * 1.1, ey * 1.1, cy), (-0.016, ex * 1.14, ey * 1.14, cy), (-0.03, ex * 1.12, ey * 1.12, cy), (-0.0315, ex * 1.02, ey * 1.02, cy)], BL, 18)
    _arc_tube('kashira', hframe, [(-HL + 0.004, ex * 1.03, ey * 1.03, cy), (-HL, ex * 1.1, ey * 1.1, cy), (-HL - 0.018, ex * 1.12, ey * 1.12, cy), (-HL - 0.024, ex * 0.86, ey * 0.88, cy),
                                  (-HL - 0.027, ex * 0.32, ey * 0.34, cy), (-HL - 0.0275, 0.0003, 0.0003, cy)], BL, 18)
    _arc_tube('kashira_ring', hframe, [(-HL - 0.0012, ex * 1.05, ey * 1.05, cy), (-HL - 0.0015, ex * 1.14, ey * 1.14, cy), (-HL - 0.006, ex * 1.14, ey * 1.14, cy),
                                       (-HL - 0.0063, ex * 1.05, ey * 1.05, cy)], ST, 18)
    fy, fz, ny, nz = hframe(-0.145)
    for sx in (1, -1):
        mx, my, mz = sx * ex * 1.04, fy + cy * ny, Z(fz)
        kit.hull('menuki', [(mx + 0.0034, my, mz), (mx - 0.0034, my, mz), (mx, my + 0.0085, mz), (mx, my - 0.0085, mz), (mx, my, mz + 0.0135), (mx, my, mz - 0.0135)],
                 AC if not gale else GOLD, bev=0.0004)
    # ── 칼집(부품 'saya'): 꺼낼 때만 보인다. 빌더가 호의 중심을 축으로 돌려 칼날과 같은 곡선으로 미끄러뜨린다 ──
    sw, stk = 0.039, 0.0125
    body = []
    for i in range(23):
        t = i / 22
        body.append((P['L'] + 0.022 + (0.03 - P['L'] - 0.022) * t, stk * (0.82 + 0.18 * t), sw * (0.8 + 0.2 * t), -0.0015 + (cy + 0.0015) * t))
    L = P['L']
    saya = [
        _arc_tube('saya', frame, body, LQ, 16),
        _arc_tube('saya_end', frame, [(L + 0.046, 0.0004, 0.0004, -0.0015), (L + 0.045, stk * 0.5, sw * 0.52, -0.0015), (L + 0.038, stk * 0.84, sw * 0.82, -0.0015),
                                      (L + 0.018, stk * 0.88, sw * 0.84, -0.0015)], BL, 16),
        _arc_tube('saya_mouth', frame, [(0.032, stk * 1.04, sw * 1.03, cy), (0.008, stk * 1.1, sw * 1.08, cy), (0.006, stk * 0.5, sw * 0.6, cy)], ST, 16),
        _arc_tube('saya_cord', frame, [(0.1006, stk * 0.99, sw * 0.99, cy), (0.1, stk * 1.08, sw * 1.05, cy), (0.072, stk * 1.08, sw * 1.05, cy), (0.0714, stk * 0.99, sw * 0.99, cy)], AC, 16),
    ]
    kit.group('saya', saya)
    fy, fz, ny, nz = frame(L)
    empty('muzzle', (0, fy + _sec(P, L)[1] * ny, Z(fz + _sec(P, L)[1] * nz)))
    # 굽는 동안 칼집을 위로 치운다(칼날을 감싸고 있어 칼날에 그늘이 진다). 상점 그림: 칼집은 빼고, 칼끝을 왼쪽 아래로 비스듬히 놓는다
    kit.bake_and_export(wid, out, size=1024, parts=('blade', 'saya'), hidden=('saya',), thumb_roll=-17.0, uv_band=BLADE_BAND, apart={'saya': (0.0, 0.4, 0.0)})


def build(wid, out):
    kit.reset()
    if wid in SWORDS:
        return _sword(wid, out)
    {'ml_knife': _knife, 'ml_tanto': _tanto, 'ml_gurkha': _gurkha, 'ml_case': _case, 'ml_saw': _saw}[wid](out)
