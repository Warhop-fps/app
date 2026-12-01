# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 근접 무기 생성기(ml_knife 호크빌, ml_tanto 탄토, ml_gurkha 구르카, ml_case 서류 가방, ml_saw 전기톱, ml_katana 카타나). 콘셉트 그림이 없어
#          총과 같은 언어(무광 건메탈·검정 + 작은 포인트 색 하나, 깨끗한 모따기, 글자 없음)로 설계했다.
#          손 자리·칼끝(휘두르기 궤적이 시작하는 점)은 js/weapons/viewmodel.js의 같은 무기 빌더와 맞춘다. 움직이는 부품: 칼 = blade / 전기톱 = chainTop·chainBot.
#          ml_katana는 상점 그림만 만든다(shop_only): 1인칭은 날 빛·칼집 뽑기 동작이 도형에 묶여 있어 코드 도형을 그대로 쓴다.

import math

import bpy

import kit
import gunparts as gp
from kit import box, boxes, cut, cutter_box, cyl, empty, finish, lathe, plain, profile, section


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


def _katana(out):
    ST, DK, PO, GR, BL = finish('steel'), finish('cerakote'), finish('polymer'), finish('grip'), finish('blued')
    AC = finish('accent', (0.45, 0.05, 0.05))
    L, sag = 0.72, 0.045                               # 상점 그림용(1인칭 도형보다 짧게 그려 손잡이가 보이게 한다)
    n = 14
    yb = lambda t: sag * t * t                          # 칼끝으로 갈수록 등 쪽으로 휜다
    spine = [(-0.02 - L * i / n, 0.014 + yb(i / n) - (0.004 * i / n)) for i in range(n + 1)]
    spine[-1] = (-0.02 - L, 0.004 + yb(1.0))
    edge = [spine[-1]] + [(-0.02 - L * i / n, -0.016 + yb(i / n) + 0.006 * i / n) for i in range(n - 1, -1, -1)]
    _blade('blade', spine, edge, ST, finish('bright'), t=0.006, inset=0.009, straight=True)
    box('habaki', (0.0085, 0.034, 0.026), (0, -0.001, -0.03), finish('gold'), bev=0.0016)
    lathe('tsuba', [(0, -0.003), (0.036, -0.003), (0.038, -0.001), (0.038, 0.001), (0.036, 0.003), (0, 0.003)], BL, 'z', 8, (0, -0.001, -0.014))
    section('handle', kit.octagon(0.026, 0.036, -0.001, 0.009), -0.01, 0.23, DK, bev=0.002)
    for i in range(9):                                  # 끈 감기: 엇갈린 마름모
        section('wrap', kit.octagon(0.0282, 0.0382, -0.001, 0.0096), 0.0 + i * 0.025, 0.014 + i * 0.025, PO, bev=0.0008)
    box('menuki', (0.0292, 0.008, 0.022), (0, -0.001, 0.11), AC, bev=0.002)               # 포인트: 짙은 붉은 장식
    section('kashira', kit.octagon(0.028, 0.038, -0.001, 0.0096), 0.228, 0.244, BL, bev=0.002)
    for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
        kit.rot(o, 'x', -17, (0, 0, -0.25))
    kit.bake_and_export('ml_katana', out, size=512, parts=(), shop_only=True)


def build(wid, out):
    kit.reset()
    {'ml_knife': _knife, 'ml_tanto': _tanto, 'ml_gurkha': _gurkha, 'ml_case': _case, 'ml_saw': _saw, 'ml_katana': _katana}[wid](out)
