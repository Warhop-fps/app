# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 기관단총 계열 생성기(sm_vx3, sm_uzi_dual). 콘셉트 그림의 윤곽·부품 배치·포인트 색(연두 장전 손잡이, 청록 조작 부품)을 따르고
#          손·탄창·조준점 자리는 js/weapons/viewmodel.js의 buildSmVx3·uziGun과 맞춘다.
#          sm_uzi_dual은 한 자루를 지은 뒤 복사해 왼손 총을 만든다(부품 right·left·mag·magL, 탄창 = 손잡이 묶음).

import bpy

import kit
import gunparts as gp
from kit import box, cut, cutter_box, cyl, empty, finish, lathe, plain, profile, section

UZI_DX = -0.26          # viewmodel.js의 같은 값(왼손 총이 놓이는 x)


def _vx3(out):
    BODY, DARK = finish('grey'), finish('darkgrey')
    PO, GR, ST, RU = finish('polymer'), finish('grip'), finish('steel'), finish('rubber')
    AC = finish('accent', (0.30, 0.56, 0.06))
    GLASS = plain('glass', (0.55, 0.75, 0.95), metal=0.2, rough=0.05, alpha=0.18)
    DOT = plain('reticle', (1.0, 0.18, 0.12), emit=6.0)
    w = 0.042
    upper = profile('upper', [(-0.125, 0.034), (0.058, 0.034), (0.074, 0.02), (0.074, -0.002), (-0.125, -0.002)], w, BODY, bev=0.002)
    cut(upper, [cutter_box((0.012, 0.012, 0.044), (w / 2, 0.016, -0.05)),                      # 배출구(오른쪽)
                cutter_box((0.0036, 0.007, 0.1), (-w / 2, 0.022, -0.04))])                    # 장전 손잡이 홈(왼쪽)
    box('ejector_door', (0.0016, 0.011, 0.042), (w / 2 - 0.0012, 0.016, -0.05), ST, bev=0.0004)
    profile('charge', [(-0.088, 0.0262), (-0.012, 0.0262), (-0.008, 0.022), (-0.012, 0.0178), (-0.088, 0.0178)], 0.006, AC, x=-(w / 2 + 0.001), bev=0.001)   # 포인트: 연두 장전 손잡이
    profile('lower', [(-0.1, -0.002), (0.07, -0.002), (0.07, -0.01), (0.056, -0.024), (-0.022, -0.024), (-0.026, -0.052), (-0.074, -0.044), (-0.082, -0.024), (-0.1, -0.02)], w - 0.004, BODY, bev=0.0018)
    gp.studs('pins', [(sx * (w / 2 - 0.0014), y, z, 0.0034, 0.0024) for (z, y) in ((-0.09, -0.01), (0.052, -0.01), (0.06, 0.014)) for sx in (1, -1)], ST, 'x', 10)
    profile('selector', [(0.016, -0.009), (0.04, -0.0105), (0.04, -0.0155), (0.016, -0.017)], 0.004, ST, x=-(w / 2 - 0.0005), bev=0.001)
    gp.trigger_group('tguard', -0.024, -0.024, 0.014, BODY, ST)
    gp.grip('grip', -0.018, 0.034, GR, cap=PO, w=0.029)
    # 짧은 팔각 총열덮개와 총열·소염기
    gp.slot_guard('guard', -0.226, -0.122, 0.006, w, 0.052, 0.012, BODY, cols=2, slot=0.03, fm=0.016, rm=0.02)
    gp.rail('rail', -0.222, 0.05, 0.034, DARK, w=0.02)
    gp.barrel('barrel', 0.0085, 0.006, -0.25, -0.12, ST)
    mz = gp.muzzle_device('cage', 0.006, -0.246, ST, 0.0085)
    # 세운 앞 손잡이(왼손이 쥔다)
    profile('foregrip', [(-0.19, -0.016), (-0.146, -0.016), (-0.143, -0.03), (-0.14, -0.09), (-0.146, -0.098), (-0.176, -0.1), (-0.182, -0.092), (-0.186, -0.03)], 0.027, GR, bev=0.005, seg=3, angle=25)
    # 옆으로 접는 철사 개머리(펼친 상태)
    gp.stock_wire(0.074, 0.268, 0.014, DARK, RU)
    gp.box_mag('mag', -0.05, -0.022, 0.166, PO, PO, curve=0.014, depth=0.04, w=0.024, style='waffle')
    sy = gp.optic_reflex(0.0404, -0.06, PO, GLASS, DOT)
    empty('muzzle', (0, 0.006, mz - 0.002))
    empty('sight', (0, sy, -0.06))
    kit.bake_and_export('sm_vx3', out, size=1024, parts=('mag',))


def _uzi(out):
    BODY, DARK = finish('grey'), finish('darkgrey')
    PO, GR, ST = finish('polymer'), finish('grip'), finish('steel')
    AC = finish('accent', (0.04, 0.40, 0.44))
    w = 0.04
    before = set(bpy.context.scene.objects)
    body = profile('recv', [(-0.13, 0.034), (0.064, 0.034), (0.078, 0.02), (0.078, -0.004), (0.066, -0.02), (-0.13, -0.02)], w, BODY, bev=0.002)
    cut(body, [cutter_box((0.012, 0.011, 0.04), (w / 2, 0.018, -0.03)),
               cutter_box((0.003, 0.0045, 0.11), (-w / 2, 0.026, -0.03))])
    box('ejector_door', (0.0016, 0.01, 0.038), (w / 2 - 0.0012, 0.018, -0.03), ST, bev=0.0004)
    box('charge', (0.007, 0.008, 0.014), (-(w / 2 + 0.002), 0.027, -0.075), AC, bev=0.002)               # 포인트: 청록 장전 손잡이
    profile('selector', [(0.012, 0.0005), (0.04, -0.001), (0.04, -0.006), (0.012, -0.0075)], 0.0045, AC, x=-(w / 2 + 0.0008), bev=0.001)
    profile('mag_catch', [(-0.05, -0.002), (-0.028, -0.002), (-0.028, -0.012), (-0.046, -0.012)], 0.004, ST, x=-(w / 2 + 0.0006), bev=0.001)
    gp.studs('pins', [(sx * (w / 2 + 0.0004), y, z, 0.0032, 0.0022) for (z, y) in ((-0.112, -0.008), (0.062, 0.006)) for sx in (1, -1)], ST, 'x', 10)
    profile('front_block', [(-0.094, -0.018), (-0.046, -0.018), (-0.05, -0.044), (-0.086, -0.04)], w - 0.008, BODY, bev=0.002)
    gp.trigger_group('tguard', -0.02, -0.048, 0.012, BODY, ST)
    gp.slot_guard('guard', -0.216, -0.126, 0.008, w, 0.05, 0.012, BODY, cols=2, slot=0.026, rows=('up', 'side'), fm=0.016, rm=0.016)
    gp.rail('rail', -0.212, 0.06, 0.034, DARK, w=0.02)
    profile('rear_sight', [(0.05, 0.0404), (0.07, 0.0404), (0.07, 0.049), (0.05, 0.049)], 0.022, DARK, bev=0.0016)
    gp.barrel('barrel', 0.008, 0.01, -0.222, -0.12, ST)
    gp.muzzle_device('can', 0.01, -0.214, ST, 0.0085)
    section('sling_loop', [(-0.004, -0.002), (0.004, -0.002), (0.004, 0.026), (-0.004, 0.026)], 0.076, 0.088, DARK, bev=0.001,
            holes=[[(-0.01, 0.003), (0.01, 0.003), (0.01, 0.021), (-0.01, 0.021)]])
    gun = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o not in before]
    right = kit.group('right', gun)
    grip = gp.grip('mag', -0.018, 0.034, GR, cap=None, w=0.03)
    base = profile('mag_base', [(0.04, -0.112), (0.086, -0.106), (0.09, -0.118), (0.086, -0.126), (0.042, -0.132)], 0.027, PO, bev=0.002)
    mag = kit.group('mag', [grip, base])
    kit.clone(right, 'left', (UZI_DX, 0, 0))
    kit.clone(mag, 'magL', (UZI_DX, 0, 0))
    empty('muzzle', (0, 0.01, -0.262))
    kit.bake_and_export('sm_uzi_dual', out, size=1024, parts=('right', 'left', 'mag', 'magL'), thumb_dir=(-0.8, 0.5, 0.42), thumb_ortho=False)


def build(wid, out):
    kit.reset()
    (_vx3 if wid == 'sm_vx3' else _uzi)(out)
