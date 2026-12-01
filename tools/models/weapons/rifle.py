# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 소총 계열 공용 생성기(ar_std·ar_rapid·ar_line·ar_burst·dm_mark). 콘셉트 그림의 윤곽·비율·부품 배치·포인트 색을 따르고,
#          손잡이·탄창·조준점 자리는 js/weapons/viewmodel.js의 buildRifle·buildDmMark와 맞춘다(같은 손 위치·재장전 동작을 쓰기 위해).
#          탄창 삽입구(앞이 들린 각진 치마)·손잡이는 gunparts.py의 고유 모양이다. 무기별 차이는 SPECS 표의 값으로만 준다.

import kit
import gunparts as gp
from kit import box, boxes, cut, cutter_box, cyl, empty, finish, lathe, plain, profile, section

# 무기별 값. 적지 않은 값은 build()의 기본값(표준 소총)을 쓴다
SPECS = {
    'ar_std': dict(guardLen=0.3, cols=4, barrel=0.07, muzzle='cage', magLen=1.0, magCurve=0.05, magStyle='rib', stock='fixed', optic='holo',
                   body='grey', furn='polymer', accent=(0.50, 0.17, 0.04), accentAt='mag'),
    'ar_rapid': dict(guardLen=0.2, cols=3, barrel=0.035, muzzle='brake', magLen=1.24, magCurve=0.07, magStyle='waffle', stock='tele', optic='dot',
                     body='darkgrey', upper='grey', guardFin='tan', furn='tan', accent=(0.55, 0.05, 0.04), accentAt='sight'),
    'ar_line': dict(guardLen=0.39, cols=6, barrel=0.11, barrelR=0.0082, guardW=0.046, guardH=0.052, muzzle='cage', magLen=0.72, magCurve=0.0, magStyle='rib', stock='tele',
                    optic='lpvo', body='lightgrey', furn='polymer', accent=(0.04, 0.50, 0.52), accentAt='sight'),
    'ar_burst': dict(layout='bullpup', guardLen=0.19, cols=3, barrel=0.045, muzzle='ring', magLen=0.96, magCurve=0.035, magStyle='rib', optic='holo',
                     body='plum', furn='polymer', accent=(0.36, 0.20, 0.66), accentAt='line'),
    # 지정사수 소총: 몸통이 한 치수 크고 손잡이가 높다(빌더 buildDmMark의 자리)
    'dm_mark': dict(frontZ=-0.22, rearZ=0.085, topY=0.04, split=-0.004, lowRear=-0.03, wellBot=-0.058, wellZ=(-0.146, -0.028), gripTop=-0.02, gripZ=0.046,
                    magZ=-0.085, magY=-0.052, magDepth=0.08, magH=0.1, GF=-0.215, guardLen=0.325, cols=5, guardW=0.052, guardH=0.058, barrel=0.168, barrelR=0.0105,
                    muzzle='brake', magCurve=0.012, magStyle='waffle', stock='precision', stockEnd=0.292, optic='dmr', upperW=0.05,
                    body='grey', lower='olive', furn='polymer', accent=(0.13, 0.15, 0.09), accentAt='none'),
}


def build(wid, out):
    P = SPECS[wid]
    kit.reset()
    BODY = finish(P.get('body', 'grey'))
    UPPER = finish(P.get('upper', P.get('body', 'grey')))
    LOWER = finish(P.get('lower', P.get('body', 'grey')))
    GUARD = finish(P.get('guardFin', P.get('body', 'grey')))
    FURN = finish(P.get('furn', 'polymer'))
    PO = finish('polymer')
    GR = finish('grip') if P.get('furn', 'polymer') == 'polymer' else FURN
    ST = finish('steel')
    RU = finish('rubber')
    AC = finish('accent', P.get('accent', (0.46, 0.20, 0.05)))
    GLASS = plain('glass', (0.55, 0.75, 0.95), metal=0.2, rough=0.05, alpha=0.18)
    DOT = plain('reticle', (1.0, 0.18, 0.12), emit=6.0)

    bull = P.get('layout') == 'bullpup'
    gripZ = P.get('gripZ', -0.092 if bull else 0.04)
    gripTop = P.get('gripTop', -0.04)
    magZ = P.get('magZ', 0.082 if bull else -0.095)
    rearZ = P.get('rearZ', 0.268 if bull else 0.08)
    frontZ = P.get('frontZ', -0.2)
    topY = P.get('topY', 0.037)
    split = P.get('split', -0.012)                 # 윗몸통과 아랫몸통이 만나는 높이
    lowRear = P.get('lowRear', -0.048)             # 방아쇠 둘레 밑면
    wellBot = P.get('wellBot', -0.066)             # 탄창 삽입구 밑면
    GF = P.get('GF', -0.195)
    GE = GF - P['guardLen']
    gw, gh = P.get('guardW', 0.05), P.get('guardH', 0.056)
    BY = 0.008
    uw = P.get('upperW', 0.044)
    acc = P.get('accentAt', 'mag')

    # ── 윗몸통 ───────────────────────────────────────────────
    upper = profile('upper', [(frontZ, topY), (rearZ - 0.02, topY), (rearZ, topY - 0.014), (rearZ, split), (frontZ, split)], uw, UPPER, bev=0.0018)
    ez = -0.118 if bull else frontZ + 0.17          # 배출구(오른쪽)·옆 판 홈(왼쪽) 자리
    cut(upper, [
        cutter_box((0.012, 0.014, 0.05), (uw / 2, topY - 0.02, ez)),
        cutter_box((0.0024, (topY - split) * 0.4, 0.13), (-uw / 2, (topY + split) / 2 + 0.002, frontZ + 0.085)),
    ])
    box('ejector_door', (0.0016, 0.013, 0.048), (uw / 2 - 0.0012, topY - 0.02, ez), ST, bev=0.0004)
    profile('deflector', [(ez + 0.03, topY - 0.012), (ez + 0.046, topY - 0.012), (ez + 0.05, topY - 0.03), (ez + 0.03, topY - 0.03)], 0.008, UPPER, x=uw / 2 + 0.002, bev=0.0016)
    if not bull:
        box('ch_bar', (0.012, 0.006, 0.034), (0, topY + 0.003, rearZ - 0.006), ST, bev=0.0008)
        profile('ch_latch', [(rearZ + 0.004, topY + 0.0065), (rearZ + 0.018, topY + 0.0065), (rearZ + 0.018, topY - 0.001), (rearZ + 0.004, topY - 0.001)], 0.052, UPPER, bev=0.002)
        box('fwd_boss', (0.006, 0.012, 0.016), (uw / 2 + 0.002, topY - 0.02, rearZ - 0.03), UPPER, bev=0.002)
    gp.rail('rail', GE + 0.004, min(rearZ - 0.03, 0.06) if not bull else GF - 0.004, topY, BODY)

    # ── 아랫몸통: 탄창 삽입구는 앞이 들린 각진 치마 ─────────────────
    lw = uw - 0.004
    if bull:
        lower = profile('lower', [(-0.192, split), (rearZ - 0.002, split), (rearZ, -0.06), (rearZ - 0.03, -0.068), (0.13, -0.066), (0.118, -0.05), (0.044, -0.05), (0.036, -0.04),
                                  (-0.18, -0.04), (-0.192, -0.028)], lw, LOWER, bev=0.002)
        cut(lower, [cutter_box((0.03, 0.03, P.get('magDepth', 0.056) + 0.004), (0, -0.05, magZ))])
        box('cheek', (0.034, 0.008, 0.15), (0, topY + 0.004, 0.185), PO, bev=0.003)
        profile('butt_block', [(0.2, topY - 0.004), (rearZ - 0.004, topY - 0.004), (rearZ - 0.004, -0.058), (rearZ - 0.03, -0.064), (0.16, -0.05), (0.15, -0.03), (0.172, -0.012)], lw + 0.0048, PO, bev=0.0025)
        box('butt', (lw + 0.006, topY + 0.07, 0.016), (0, (topY - 0.066) / 2 + 0.002, rearZ + 0.006), RU, bev=0.004, seg=2)
        bridge_y = topY + 0.014
        gp.rail('bridge', -0.19, 0.03, bridge_y, PO)
        for z0, z1 in ((-0.2, -0.165), (0.012, 0.05)):
            profile('bridge_leg', [(z0, topY - 0.002), (z1, topY - 0.002), (z1 - 0.012, bridge_y + 0.002), (z0 + 0.012, bridge_y + 0.002)], 0.022, PO, bev=0.0016)
        rail_top = bridge_y + 0.0064
        if acc == 'line':                    # 몸통 옆을 따라가다 뒤에서 꺾여 올라가는 가는 색 줄
            for sx in (1, -1):
                profile('accent_line', [(-0.13, -0.0065), (0.158, -0.0065), (0.184, 0.03), (0.1885, 0.03), (0.161, -0.0095), (-0.13, -0.0095)], 0.0012, AC, x=sx * (uw / 2 + 0.0002), bev=0)
        pins = [(0.06, -0.024), (-0.02, -0.02), (0.235, -0.005), (0.235, -0.045), (-0.13, -0.022)]
    else:
        w0, w1 = P.get('wellZ', (-0.14, -0.058))
        lower = profile('lower', [(w0, split), (rearZ - 0.008, split), (rearZ - 0.008, lowRear + 0.014), (rearZ - 0.022, lowRear), (w1 + 0.004, lowRear), (w1, wellBot),
                                  (w0 + 0.008, wellBot + 0.01), (w0, wellBot + 0.03)], lw, LOWER, bev=0.0018)
        md = P.get('magDepth', 0.056)
        cut(lower, [cutter_box((0.03, 0.06, md + 0.004), (0, wellBot, magZ))])
        # 삽입구 옆 보강 판(비스듬한 뒤 모서리)
        profile('well_plate', [(w0 + 0.006, split - 0.006), (w1 - 0.004, split - 0.006), (w1 - 0.01, wellBot + 0.008), (w0 + 0.012, wellBot + 0.016)], lw + 0.0034, LOWER, bev=0.0012, seg=1)
        rail_top = topY + 0.0064
        pins = [(w0 + 0.012, split - 0.012), (rearZ - 0.03, split - 0.012)]
    gp.studs('pins', [(sx * (lw / 2 + 0.0006), y, z, 0.0034, 0.0024) for (z, y) in pins for sx in (1, -1)], ST, 'x', 10)

    # 방아쇠 뭉치·작은 조작 부품(왼쪽: 조정간·노리쇠 멈치, 오른쪽: 탄창 멈치)
    gbase = -0.04 if bull else lowRear
    gp.trigger_group('tguard', gbase, gripZ - 0.094, gripZ - 0.02, LOWER, ST)
    ctl_y = (split + gbase) / 2 + 0.002
    profile('selector', [(gripZ - 0.026, ctl_y + 0.004), (gripZ - 0.004, ctl_y + 0.0025), (gripZ - 0.004, ctl_y - 0.0025), (gripZ - 0.026, ctl_y - 0.004)], 0.004, ST, x=-(lw / 2 + 0.0015), bev=0.001)
    box('mag_release', (0.004, 0.009, 0.012), (lw / 2 + 0.0012, ctl_y, (gripZ - 0.075) if not bull else magZ - 0.045), ST, bev=0.001)
    if not bull:
        profile('bolt_catch', [(magZ + 0.05, split - 0.004), (magZ + 0.06, split - 0.004), (magZ + 0.062, split - 0.024), (magZ + 0.052, split - 0.024)], 0.004, ST, x=-(lw / 2 + 0.0012), bev=0.001)

    # ── 손잡이 ───────────────────────────────────────────────
    gp.grip('grip', gripTop, gripZ, GR, cap=PO if GR is not FURN else None)

    # ── 총열덮개 + 뒤쪽 나사 ───────────────────────────────────
    gcy = topY - gh / 2
    gp.slot_guard('guard', GE, GF, gcy, gw, gh, 0.013, GUARD, cols=P.get('cols', 4), slot=min(0.036, (P['guardLen'] - 0.06) / P.get('cols', 4) * 0.66))
    section('guard_nut', kit.octagon(gw + 0.002, gh + 0.002, gcy, 0.0134), GF - 0.002, GF + 0.006, ST, bev=0,
            holes=[kit.octagon(gw - 0.012, gh - 0.012, gcy, 0.009)])
    gp.studs('guard_scr', [(sx * (gw / 2 + 0.0004), gcy + dy, GF - 0.012, 0.003, 0.0024) for sx in (1, -1) for dy in (-0.014, 0.0, 0.014)], ST, 'x', 6)
    if bull:
        gp.rail('guard_rail_b', GE + 0.03, GF - 0.03, gcy - gh / 2 - 0.0064, PO, pitch=0.01)

    # ── 총열·가스 블록·총구 장치 ────────────────────────────────
    br = P.get('barrelR', 0.0095)
    zs = GE - P['barrel']
    gp.barrel('barrel', br, BY, zs - 0.004, GF + 0.02, ST)
    box('gas_block', (0.02, 0.024, 0.024), (0, BY + 0.006, GE + 0.05), ST, bev=0.002)
    mz = gp.muzzle_device(P.get('muzzle', 'cage'), BY, zs, ST, br)

    # ── 개머리 ───────────────────────────────────────────────
    if not bull:
        st = P.get('stock', 'fixed')
        end = P.get('stockEnd', 0.276)
        by = topY - 0.025
        gp.buffer(rearZ, end - 0.03, by, BODY, ST)
        if st == 'fixed':
            gp.stock_fixed(rearZ + 0.035, end, FURN, RU, top=by + 0.02)
        elif st == 'precision':
            gp.stock_precision(rearZ + 0.012, end, FURN, RU, top=by + 0.02)
        else:
            gp.stock_tele(rearZ + 0.07, end, FURN, RU, top=by + 0.021)

    # ── 탄창(부품 'mag') ─────────────────────────────────────
    MY = P.get('magY', -0.05 if bull else -0.048)
    MH = P.get('magH', 0.13 * P.get('magLen', 1.0))
    gp.box_mag('mag', magZ, MY, MH, PO, PO, curve=P.get('magCurve', 0.05), depth=P.get('magDepth', 0.056), style=P.get('magStyle', 'rib'),
               accent=AC if acc == 'mag' else None)

    # ── 조준기 ───────────────────────────────────────────────
    o = P.get('optic', 'holo')
    a_sight = AC if acc == 'sight' else None
    if o == 'dot':
        SZ = -0.08
        SY = gp.optic_dot(rail_top, SZ, PO, ST, GLASS, DOT, accent=a_sight)
    elif o == 'lpvo':
        SZ = -0.09
        SY = gp.optic_tube(0.083, SZ, PO, ST, GLASS, DOT, r=0.0148, length=0.178, bell=0.0205, eye=0.018, accent=a_sight, mount_y=rail_top)
    elif o == 'dmr':
        SZ = -0.105
        SY = gp.optic_tube(0.086, SZ, PO, ST, GLASS, DOT, r=0.0172, length=0.2, bell=0.0255, eye=0.021, shade=True, mount_y=rail_top)
    else:
        SZ = -0.1 if not bull else -0.1
        SY = gp.optic_holo(rail_top, SZ, PO, ST, GLASS, DOT)

    empty('muzzle', (0, BY, mz - 0.004))
    empty('sight', (0, SY, SZ))
    empty('hand_l', (0, gcy - 0.002, GE + P['guardLen'] * 0.46))
    kit.bake_and_export(wid, out, size=1024, parts=('mag',))
