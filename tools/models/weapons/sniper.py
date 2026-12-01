# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 저격총 계열 공용 생성기(sr_bolt·sr_twin·sr_swift·sr_heavy). 콘셉트 그림의 윤곽·부품 배치·포인트 색을 따르고(sr_twin은 그림이 없어 같은 언어로 설계),
#          손잡이·탄창·노리쇠·조준경 자리는 js/weapons/viewmodel.js buildSniper(P)의 식과 맞춘다. 움직이는 부품: mag, bolt(+ sr_twin의 배율 드럼 stage).
#          조준경은 닫힌 통이다(확대하면 모형이 숨고 화면 덧그림이 뜬다).

import kit
import gunparts as gp
from kit import box, cut, cutter_box, cyl, empty, finish, lathe, plain, profile, section

# 빌더와 같은 값: k(굵기 배율), w(몸통 폭), fore(앞덮개), barrel, R(총열 반지름), sy(조준경 높이), mag(폭, 높이, 깊이)
SPECS = {
    'sr_bolt': dict(k=1.0, w=0.046, fore=0.27, barrel=0.5, R=0.0105, brake=('brake', 0.058, 3), stock='chassis', sy=0.072, mag=(0.034, 0.05, 0.075), magStyle='waffle',
                    scope=dict(r=0.017, length=0.26, bell=0.027, eye=0.022), ext=0.12, cols=5, bipod='folded',
                    action='darkgrey', chassis='navy', guard='darkgrey', ring='gold'),
    'sr_twin': dict(k=1.0, w=0.046, fore=0.3, barrel=0.52, R=0.011, brake=('brake', 0.058, 2), stock='chassis', sy=0.074, mag=(0.034, 0.056, 0.08), magStyle='rib',
                    scope=dict(r=0.0185, length=0.25, bell=0.03, eye=0.023), ext=0.1, cols=5, bipod='folded', twin=True,
                    action='cerakote', chassis='grey', guard='cerakote', ring=None, accent=(0.75, 0.36, 0.04)),
    'sr_swift': dict(k=0.84, w=0.034, fore=0.25, barrel=0.46, R=0.0072, brake=('brake', 0.038, 2), stock='thumb', sy=0.056, mag=(0.024, 0.05, 0.062), magStyle='plain',
                     scope=dict(r=0.0122, length=0.2, bell=0.0185, bell_len=0.05, eye=0.0155, eye_len=0.036, knob=0.008), ext=0.1, cols=6, bipod=None,
                     action='darkgrey', chassis='stone', guard='darkgrey', ring=None, accent=(0.60, 0.62, 0.62)),
    'sr_heavy': dict(k=1.32, w=0.062, fore=0.36, barrel=0.54, R=0.0165, brake=('brake', 0.17, 3), stock='heavy', sy=0.098, mag=(0.05, 0.092, 0.112), magStyle='rib',
                     scope=dict(r=0.0235, length=0.33, bell=0.042, bell_len=0.1, eye=0.029, eye_len=0.06, knob=0.014), ext=0.07, cols=5, bipod='open',
                     action='darkgrey', chassis='darkgrey', guard='darkgrey', ring=None, accent=(0.50, 0.04, 0.03)),
}


def build(wid, out):
    P = SPECS[wid]
    kit.reset()
    k, w = P['k'], P['w']
    ACT = finish(P['action'])
    CH = finish(P['chassis'])
    GUARD = finish(P['guard'])
    PO = finish('polymer')
    GR = finish('grip')
    ST = finish('steel')
    RU = finish('rubber')
    AC = finish('accent', P['accent']) if P.get('accent') else None
    RING = finish(P['ring']) if P.get('ring') else None
    LENS = plain('lens', (0.10, 0.22, 0.42), metal=0.6, rough=0.08)
    LENS_B = plain('lens_dark', (0.012, 0.02, 0.034), metal=0.3, rough=0.2)
    gripTop = -0.022 * k
    top = 0.03 * k
    BY = 0.008 * k
    feb = -0.19 - P['fore']                 # 빌더의 앞덮개 앞 끝(왼손 자리 계산에 쓴다)
    fe = feb - P['ext']                     # 이 모형의 총열덮개 앞 끝(그림처럼 덮개를 더 길게)
    mw, mh, md = P['mag']

    # ── 노리쇠 집(윗몸통)과 섀시(아랫몸통) ───────────────────────
    act = profile('action', [(-0.19, top), (0.066, top), (0.085, top - 0.016 * k), (0.085, 0.002), (-0.19, 0.002)], w, ACT, bev=0.0024)
    cut(act, [cutter_box((0.014, 0.012 * k, 0.07), (w / 2, top - 0.012 * k, -0.06)),                              # 배출구(오른쪽)
              cutter_box((0.0024, 0.009 * k, 0.15), (-w / 2, top - 0.014 * k, -0.07))])                          # 옆 홈(왼쪽)
    cyl('bolt_body', 0.0085 * k, 0.066, (w / 2 - 0.0075, top - 0.012 * k, -0.06), ST, 'z', 12, bev=0)
    cyl('bolt_shroud', 0.0115 * k, 0.03, (0, top - 0.014 * k, 0.094), ACT, 'z', 12, bev=0.0008)
    wz0, wz1 = -0.09 - md / 2 - 0.014, -0.09 + md / 2 + 0.012
    profile('chassis', [(-0.19, 0.004), (0.085, 0.004), (0.085, gripTop + 0.004), (0.07, gripTop - 0.004), (wz1, gripTop - 0.004), (wz1 - 0.004, gripTop - 0.02 * k),
                        (wz0 + 0.01, gripTop - 0.014 * k), (wz0, gripTop), (-0.19, gripTop + 0.004)], w + 0.002, CH, bev=0.002)
    gp.studs('pins', [(sx * (w / 2 + 0.0016), gripTop + 0.012, z, 0.0034, 0.0024) for z in (-0.17, 0.06) for sx in (1, -1)], ST, 'x', 6)
    gp.trigger_group('tguard', gripTop - 0.004, wz1 - 0.002, 0.03, CH, ST)

    # ── 총열덮개(홈 뚫린 팔각)·윗레일 ────────────────────────────
    gh = 0.058 * k
    gcy = top - gh / 2
    gp.slot_guard('guard', fe, -0.186, gcy, w + 0.004, gh, 0.013 * k, GUARD, cols=P['cols'], slot=0.034, rows=('up', 'side', 'dn'))
    gp.studs('guard_scr', [(sx * (w / 2 + 0.0024), gcy + dy, -0.2, 0.003, 0.0024) for sx in (1, -1) for dy in (-0.012 * k, 0.012 * k)], ST, 'x', 6)
    gp.rail('rail', fe + 0.004, 0.058, top, GUARD, w=0.0212)
    rail_top = top + 0.0064

    # ── 총열·제동기 ──────────────────────────────────────────
    R = P['R']
    zs = feb - P['barrel']
    gp.barrel('barrel', R, BY, zs - 0.004, -0.17, ST, seg=16, taper=1.25)
    kind, bl, ports = P['brake']
    mz = gp.muzzle_device(kind, BY, zs, ST, R * (0.86 if wid == 'sr_heavy' else 0.95), accent=AC if wid == 'sr_heavy' else None, L=bl, ports=ports)

    # ── 개머리·손잡이 ─────────────────────────────────────────
    st = P['stock']
    if st == 'thumb':
        # 엄지 구멍 개머리(한 덩어리): 앞은 몸통 밑을 받치고, 손잡이 기둥 뒤로 엄지 구멍, 끝은 고무 받침
        profile('stock', [(-0.17, gripTop + 0.002), (0.03, gripTop + 0.002), (0.058, -0.112), (0.092, -0.112), (0.18, -0.06), (0.262, -0.068), (0.288, -0.064), (0.288, 0.02),
                          (0.12, 0.03), (0.086, 0.014), (-0.17, 0.006)], w * 0.9, CH, bev=0.004, seg=2,
                holes=[[(0.082, 0.004), (0.136, 0.006), (0.14, -0.048), (0.106, -0.076)]])
        if AC is not None:      # 뺨받침 옆의 밝은 쐐기(그림의 포인트)
            for sx in (1, -1):
                profile('cheek_mark', [(0.15, 0.027), (0.25, 0.021), (0.236, 0.008), (0.168, 0.008)], 0.0014, AC, x=sx * (w * 0.45 + 0.0004), bev=0)
        box('butt', (w * 0.9 + 0.004, 0.09, 0.014), (0, -0.022, 0.294), RU, bev=0.004, seg=2)
    else:
        gp.grip('grip', gripTop + 0.004, 0.044, GR, cap=PO, w=0.03 * max(1.0, k * 0.9), length=0.098)
        if st == 'heavy':
            gp.stock_precision(0.085, 0.352, CH, RU, w=0.052, top=0.026, cheek=PO, k=k)
        else:
            gp.stock_chassis(0.085, 0.308, CH, RU, w=0.032, top=0.022)

    # ── 탄창(부품 'mag') ─────────────────────────────────────
    gp.box_mag('mag', -0.09, gripTop, mh, PO, PO, curve=0.0, depth=md, w=mw, style=P['magStyle'])

    # ── 조준경과 받침 ─────────────────────────────────────────
    sy = P['sy']
    gp.scope_closed(sy, -0.07, PO, ST, LENS, ring_mat=RING, mount_y=rail_top, rings=(-0.135, -0.005), lens_back=LENS_B, **P['scope'])
    if wid == 'sr_heavy':
        s = P['scope']
        gp.pipe('scope_hood', s['bell'] + 0.002, s['bell'] - 0.002, 0.05, (0, sy, -0.07 - s['length'] / 2 - s['bell_len'] - 0.02), PO, 'z', 20)
    parts = ['mag', 'bolt']
    if P.get('twin'):
        # 2단 조준경: 큰 통 위에 작은 통(호박색 렌즈)을 얹고 앞뒤 고리로 묶는다. 왼쪽 드럼(stage)이 배율을 바꾼다
        AMB = plain('amber', (1.0, 0.55, 0.12), metal=0.5, rough=0.1, emit=0.6)
        uy, uz = sy + 0.037, -0.058
        lathe('scope_up', [(0, -0.12), (0.0145, -0.12), (0.0165, -0.116), (0.0165, -0.094), (0.0108, -0.08), (0.0108, 0.08), (0.0135, 0.09), (0.0135, 0.108), (0, 0.108)], PO, 'z', 16, (0, uy, uz))
        cyl('scope_up_lens', 0.0128, 0.0012, (0, uy, uz - 0.1202), AMB, 'z', 16, bev=0)
        for zz in (-0.12, 0.0):
            box('scope_bridge', (0.022, 0.026, 0.018), (0, sy + 0.022, zz), PO, bev=0.002)
        d = cyl('stage', 0.016, 0.018, (-0.0275, sy + 0.014, -0.06), AC, 'x', 16, bev=0.0012)
        cap = cyl('stage_cap', 0.0125, 0.004, (-0.0375, sy + 0.014, -0.06), PO, 'x', 16, bev=0.0006)
        mark = box('stage_mark', (0.003, 0.004, 0.012), (-0.039, sy + 0.014, -0.0565), ST, bev=0)
        kit.group('stage', [d, cap, mark])
        parts.append('stage')

    # ── 노리쇠 손잡이(부품 'bolt': 빌더의 묶음 자리가 돌리는 중심) ───
    bx, by, bz = w / 2 + 0.001, 0.014 * k, 0.035
    sh = cyl('bolt', 0.0048 * k, 0.05, (bx + 0.025, by, bz), ST, 'x', 10, bev=0)
    knob = lathe('bolt_knob', [(0, -0.0095), (0.006, -0.0078), (0.0092, -0.003), (0.0092, 0.003), (0.006, 0.0078), (0, 0.0095)], PO, 'x', 12, (bx + 0.052, by, bz))
    kit.group('bolt', [sh, knob])
    kit.rot(sh, 'z', -24, (bx, by, bz))

    # ── 양각대 ───────────────────────────────────────────────
    if P['bipod'] == 'open':
        gp.bipod(fe + 0.07, gcy - gh / 2, PO, ST, state='open', length=0.2 * k * 0.86)
    elif P['bipod'] == 'folded':
        gp.bipod(fe + 0.045, gcy - gh / 2, PO, ST, state='folded', length=0.19)

    empty('muzzle', (0, BY, mz - 0.004))
    kit.bake_and_export(wid, out, size=1024, parts=tuple(parts))
