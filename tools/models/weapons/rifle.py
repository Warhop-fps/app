# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 돌격소총 계열(ar_std·ar_rapid·ar_line·ar_burst) 공용 생성기. js/weapons/viewmodel.js buildRifle(P)와 같은 값(P)을 받아
#          같은 자리에 같은 크기로 짓는다(손잡이·탄창·총구·조준점 위치는 그 함수의 식을 그대로 옮김).
#          계열 공통: 팔각 총열덮개(옆 두 줄 + 아래 한 줄 홈), 일체형 위 레일, 육각 너트, 가공 홈. 무기별 차이는 P로만 준다.

import kit
from kit import box, cut, cutter_box, cutter_slot, cyl, empty, finish, octagon, plain, profile, section, tube


def build(P, out):
    """
    P: wid, guardLen, barrel, barrelR, muzzle('flash'|'comp'|'triple'|'long'), magLen, magCurve,
       stock('fixed'|'skeleton'|'tube'), optic('holo'|'dot'|'lpvo'), layout('std'|'bullpup'), guardW,
       body(마감 이름), furn(개머리·손잡이 마감), guardFin(총열덮개 마감), accent((r,g,b)), accentAt('mag'|'line'|'sight')
    """
    kit.reset()
    BODY = finish(P.get('body', 'cerakote'))
    GUARD = finish(P.get('guardFin', P.get('body', 'cerakote')))
    FURN = finish(P.get('furn', 'polymer'))
    PO = finish('polymer')
    GR = finish('grip') if P.get('furn', 'polymer') == 'polymer' else FURN
    ST = finish('steel')
    RU = finish('rubber')
    AC = finish('accent', P.get('accent', (0.46, 0.20, 0.05)))
    GLASS = plain('glass', (0.55, 0.75, 0.95), metal=0.2, rough=0.05, alpha=0.18)
    DOT = plain('reticle', (1.0, 0.18, 0.12), emit=6.0)

    bull = P.get('layout') == 'bullpup'
    gripZ = -0.092 if bull else 0.04
    magZ = 0.082 if bull else -0.095
    rearZ = 0.268 if bull else 0.08
    frontZ = -0.2
    dz = gripZ - 0.04                      # 손잡이·방아쇠 묶음을 기본(0.04) 자리에서 옮기는 양
    GF = -0.195
    GE = GF - P['guardLen']
    gw = P.get('guardW', 0.054)
    BY = 0.008

    # ── 윗몸통 ───────────────────────────────────────────────
    upper = profile('upper', [(frontZ, 0.037), (rearZ - 0.008, 0.037), (rearZ + 0.002, 0.028), (rearZ + 0.002, -0.012), (frontZ, -0.012)], 0.046, BODY, bev=0.0016)
    cut(upper, [
        cutter_box((0.012, 0.013, 0.046), (0.024, 0.016, -0.03)),
        cutter_box((0.003, 0.018, 0.13), (0.0235, 0.012, -0.12)),
        cutter_box((0.003, 0.018, 0.13), (-0.0235, 0.012, -0.12)),
    ])
    box('ejector_door', (0.0016, 0.012, 0.044), (0.0222, 0.016, -0.03), ST, bev=0.0004)
    box('deflector', (0.006, 0.014, 0.018), (0.0245, 0.026, 0.006), BODY, bev=0.002)
    rail_z0, rail_z1 = GE + 0.006, rearZ - 0.012
    rail = section('rail', [(-0.0105, 0.037), (0.0105, 0.037), (0.0105, 0.0395), (0.0118, 0.041), (0.0118, 0.0435), (-0.0118, 0.0435), (-0.0118, 0.041), (-0.0105, 0.0395)],
                   rail_z0, rail_z1, BODY, bev=0, angle=30)
    cut(rail, [cutter_box((0.03, 0.0032, 0.0052), (0, 0.0438, z / 1000)) for z in range(int(rail_z0 * 1000) + 8, int(rail_z1 * 1000) - 4, 10)])
    chz = -0.04 if bull else 0.07          # 장전 손잡이(빌더와 같은 자리)
    box('ch_bar', (0.012, 0.006, 0.03), (0, 0.04, chz + 0.008), ST, bev=0.0008)
    box('ch_latch', (0.05, 0.007, 0.012), (0, 0.04, chz + 0.024), BODY, bev=0.0016)

    # ── 아랫몸통 ─────────────────────────────────────────────
    if bull:
        lower = profile('lower', [(-0.145, -0.012), (rearZ - 0.002, -0.012), (rearZ, -0.058), (rearZ - 0.03, -0.066), (0.12, -0.058), (0.04, -0.054),
                                  (-0.05, -0.05), (-0.14, -0.04)], 0.044, BODY, bev=0.002)
        cut(lower, [cutter_box((0.03, 0.03, 0.058), (0, -0.05, magZ - 0.001))])
        box('cheek', (0.034, 0.008, 0.14), (0, 0.041, 0.19), PO, bev=0.003)
        box('butt', (0.046, 0.082, 0.018), (0, -0.016, rearZ + 0.008), RU, bev=0.004, seg=2)
        line_z = 0.14
    else:
        lower = profile('lower', [(-0.135, -0.012), (0.066, -0.012), (0.066, -0.03), (0.04, -0.05), (-0.058, -0.05), (-0.066, -0.06), (-0.128, -0.06), (-0.135, -0.05)],
                        0.042, BODY, bev=0.0016)
        cut(lower, [cutter_box((0.03, 0.03, 0.058), (0, -0.045, magZ - 0.001))])
        profile('magwell_lip', [(-0.128, -0.054), (-0.064, -0.054), (-0.066, -0.062), (-0.13, -0.062)], 0.047, BODY, bev=0.0012,
                holes=[[(-0.124, -0.05), (-0.068, -0.05), (-0.068, -0.066), (-0.124, -0.066)]])
        line_z = -0.06
    # 방아쇠울·방아쇠·작은 부품(손잡이 자리를 따라 옮긴다)
    if bull:                               # 불펍은 아랫몸통 앞쪽이 높아 방아쇠울이 떠 보인다 → 받침으로 잇는다
        box('tguard_mount', (0.012, 0.012, 0.052), (0, -0.044, dz - 0.002), BODY, bev=0.0012)
    profile('tguard', [(-0.024 + dz, -0.049), (0.024 + dz, -0.049), (0.024 + dz, -0.069), (-0.016 + dz, -0.069), (-0.024 + dz, -0.062)], 0.012, BODY, bev=0.0012,
            holes=[[(-0.018 + dz, -0.0525), (0.0205 + dz, -0.0525), (0.0205 + dz, -0.0645), (-0.0135 + dz, -0.0645), (-0.018 + dz, -0.0595)]])
    profile('trigger', [(0.006 + dz, -0.049), (0.011 + dz, -0.049), (0.009 + dz, -0.058), (0.012 + dz, -0.063), (0.008 + dz, -0.0635), (0.004 + dz, -0.057)],
            0.0045, ST, bev=0.0005)
    box('mag_release', (0.004, 0.008, 0.01), (0.0225, -0.03, magZ + 0.04), ST, bev=0.0008)
    box('selector', (0.004, 0.006, 0.016), (-0.0225, -0.028, gripZ - 0.01), ST, bev=0.0012)
    if not bull:
        box('bolt_catch', (0.003, 0.016, 0.008), (-0.0225, -0.03, -0.06), ST, bev=0.0008)
    cyl('pin_a', 0.0028, 0.0436, (0, -0.032, magZ + 0.078), ST, 'x', 12)
    cyl('pin_b', 0.0028, 0.0436, (0, -0.032, gripZ + 0.01), ST, 'x', 12)
    if P.get('accentAt') == 'line':          # 옆면 가는 색 줄(불펍 BR-3)
        box('accent_line', (0.0012, 0.0035, 0.2), (-0.0225 if bull else -0.0215, -0.03, line_z), AC, bev=0)

    # ── 손잡이 ───────────────────────────────────────────────
    profile('grip', [(0.016 + dz, -0.04), (0.062 + dz, -0.04), (0.066 + dz, -0.06), (0.088 + dz, -0.126), (0.08 + dz, -0.136), (0.046 + dz, -0.136), (0.04 + dz, -0.118),
                     (0.034 + dz, -0.1), (0.03 + dz, -0.088), (0.026 + dz, -0.074), (0.021 + dz, -0.058)], 0.032, GR, bev=0.004, seg=3, angle=25)

    # ── 총열덮개: 팔각, 옆 두 줄 + 아래 한 줄 홈 ─────────────────
    gh = 0.06
    guard = section('guard', octagon(gw, gh, 0.006, 0.012), GE, GF, GUARD, bev=0.0014, holes=[octagon(gw - 0.01, gh - 0.01, 0.006, 0.010)])
    n = max(2, int((P['guardLen'] - 0.04) / 0.05))
    pitch = (P['guardLen'] - 0.05) / n
    slots = []
    for i in range(n):
        z = GF - 0.035 - i * pitch
        for sx in (1, -1):
            for yy in (0.016, -0.006):
                slots.append(cutter_slot(min(0.032, pitch * 0.72), 0.008, 0.02, (sx * gw / 2, yy, z), axis='z', side='x'))
        slots.append(cutter_slot(min(0.032, pitch * 0.72), 0.008, 0.02, (0, -0.024, z), axis='z', side='y'))
    cut(guard, slots)
    section('guard_ring', octagon(gw + 0.003, gh + 0.003, 0.006, 0.0125), GF - 0.004, GF + 0.006, ST, bev=0.0012,
            holes=[octagon(gw - 0.01, gh - 0.01, 0.006, 0.010)])
    for sx in (1, -1):                       # 덮개를 잡는 나사(옆 뒤쪽)
        cyl(f'guard_bolt{sx}', 0.0026, 0.004, (sx * (gw / 2 + 0.0005), 0.006, GF - 0.012), ST, 'x', 6, bev=0.0004)

    # ── 총열·가스 블록·총구 장치(빌더 muzzleDevice와 같은 길이) ─────
    br = P.get('barrelR', 0.0095)
    zs = GE - P['barrel'] + 0.006
    cyl('barrel', br, (GF + 0.02) - zs, (0, BY, (GF + 0.02 + zs) / 2), ST, 'z', 16)
    box('gas_block', (0.022, 0.026, 0.022), (0, BY + 0.01, GE + 0.03), ST, bev=0.002)
    m = P.get('muzzle', 'flash')
    if m == 'comp':
        L = 0.062
        c = cyl('comp', 0.0165, L, (0, BY, zs - L / 2), ST, 'z', 8, bev=0.001)
        cut(c, [cutter_box((0.012, 0.012, 0.009), (0, BY + 0.016, zs - 0.015 - i * 0.015)) for i in range(3)] +
            [cutter_box((0.04, 0.008, 0.01), (0, BY, zs - 0.022 - i * 0.016)) for i in range(2)])
    elif m == 'triple':
        L = 0.06
        cyl('tri_core', 0.0105, L, (0, BY, zs - L / 2), ST, 'z', 16)
        for i in range(3):
            cyl(f'tri_ring{i}', 0.0165, 0.01, (0, BY, zs - 0.01 - i * 0.02), ST, 'z', 16, bev=0.001)
    elif m == 'long':
        L = 0.082
        h = cyl('long', 0.0125, L, (0, BY, zs - L / 2), ST, 'z', 16, r2=0.0105)
        cut(h, [cutter_box((0.003, 0.04, 0.05), (0, BY, zs - L / 2 - 0.01)), cutter_box((0.04, 0.003, 0.05), (0, BY, zs - L / 2 - 0.01))])
    else:
        L = 0.05
        h = tube('hider', 0.0142, 0.0085, L, (0, BY, zs - L / 2), ST, 'z', 20)
        cut(h, [cutter_box((0.003, 0.04, 0.032), (0, BY, zs - L / 2 - 0.009)), cutter_box((0.04, 0.003, 0.032), (0, BY, zs - L / 2 - 0.009))])
        h.modifiers.remove(h.modifiers['bevel'])   # 홈 깎은 얇은 관에 모따기를 하면 정점이 튄다(kit 검사에 걸림)
    cyl('muzzle_nut', 0.0128, 0.006, (0, BY, zs + 0.002), ST, 'z', 6, bev=0.0006)
    mz = zs - L

    # ── 개머리(불펍은 몸통이 개머리) ───────────────────────────
    st = P.get('stock', 'fixed')
    if not bull:
        cyl('castle_nut', 0.0172, 0.008, (0, 0.012, 0.086), ST, 'z', 8, bev=0.0006)
        if st == 'skeleton':
            cyl('buffer', 0.0145, 0.12, (0, 0.012, 0.14), BODY, 'z', 24)
            profile('stock', [(0.076, 0.03), (0.255, 0.012), (0.262, -0.056), (0.232, -0.06), (0.076, -0.016)], 0.03, FURN, bev=0.0025,
                    holes=[[(0.112, 0.014), (0.226, 0.002), (0.232, -0.038), (0.112, -0.004)]])
            box('butt', (0.036, 0.074, 0.016), (0, -0.022, 0.268), RU, bev=0.004, seg=2)
        elif st == 'tube':
            cyl('buffer', 0.0145, 0.17, (0, 0.012, 0.16), BODY, 'z', 24)
            profile('stock', [(0.15, 0.036), (0.255, 0.03), (0.262, -0.054), (0.232, -0.058), (0.17, -0.012), (0.15, -0.006)], 0.036, FURN, bev=0.003)
            box('cheek', (0.03, 0.012, 0.09), (0, 0.042, 0.205), FURN, bev=0.003)
            box('butt', (0.04, 0.07, 0.016), (0, -0.012, 0.268), RU, bev=0.004, seg=2)
        else:
            cyl('buffer', 0.0145, 0.16, (0, 0.012, 0.16), BODY, 'z', 24)
            profile('stock', [(0.118, 0.037), (0.252, 0.034), (0.262, 0.028), (0.264, -0.062), (0.244, -0.07), (0.205, -0.042), (0.16, -0.012), (0.118, -0.006)],
                    0.042, FURN, bev=0.003, holes=[[(0.17, 0.012), (0.232, 0.01), (0.236, -0.04), (0.214, -0.045), (0.17, -0.004)]])
            box('cheek', (0.03, 0.008, 0.09), (0, 0.04, 0.2), FURN, bev=0.003)
            box('butt', (0.046, 0.1, 0.016), (0, -0.016, 0.272), RU, bev=0.004, seg=2)
        box('sling_loop', (0.006, 0.012, 0.014), (-0.022, -0.03, 0.24), ST, bev=0.001)

    # ── 탄창(부품 'mag') ─────────────────────────────────────
    MY = -0.05 if bull else -0.048
    C, MH = P.get('magCurve', 0.05), 0.13 * P.get('magLen', 1.0)
    mpts = [(-0.028, 0.006), (0.028, 0.006), (0.025 - C * 0.28, -MH * 0.48), (0.026 - C, -MH), (-0.03 - C, -MH * 0.93), (-0.033 - C * 0.3, -MH * 0.44)]
    mag = profile('mag', [(magZ + z, MY + y) for z, y in mpts], 0.029, PO, bev=0.0022)
    ribs = []
    for k in range(4):
        t = 0.28 + k * 0.14
        for sx in (1, -1):
            ribs.append(cutter_box((0.0016, 0.004, 0.036), (sx * 0.0145, MY - MH * t, magZ - 0.002 - C * t * 0.8)))
    cut(mag, ribs)
    base = profile('mag_base', [(magZ + 0.03 - C, MY - MH + 0.002), (magZ - 0.034 - C, MY - MH * 0.93 + 0.002), (magZ - 0.036 - C, MY - MH * 0.93 - 0.01),
                                (magZ + 0.031 - C, MY - MH - 0.009)], 0.034, PO, bev=0.002)
    parts = [base]
    if P.get('accentAt', 'mag') == 'mag':
        parts.append(box('mag_stripe', (0.0345, 0.0025, 0.03), (0, MY - MH * 0.965 - 0.004, magZ - C), AC, bev=0.0008))
    kit.join_into(mag, parts)

    # ── 조준기(빌더 sightHolo·sightDot·sightScope와 같은 조준 높이) ──────
    o = P.get('optic', 'holo')
    if o == 'dot':
        SY, SZ = 0.074, -0.08
        box('sight_mount', (0.026, 0.01, 0.04), (0, 0.05, SZ), BODY, bev=0.0012)
        t = tube('sight_tube', 0.0145, 0.0122, 0.048, (0, SY, SZ), BODY, 'z', 24)
        box('sight_turret', (0.008, 0.008, 0.01), (0, SY + 0.017, SZ + 0.004), BODY, bev=0.0015)
        if P.get('accentAt') == 'sight':
            tube('sight_ring', 0.0152, 0.0122, 0.004, (0, SY, SZ - 0.02), AC, 'z', 24)   # 고리(속이 비어야 조준할 때 시야를 가리지 않는다)
        cyl('sight_glass', 0.0121, 0.001, (0, SY, SZ - 0.012), GLASS, 'z', 20, bev=0)
        cyl('sight_dot', 0.0007, 0.0004, (0, SY, SZ - 0.0126), DOT, 'z', 10, bev=0)
    elif o == 'lpvo':
        SY, SZ = 0.083, -0.09
        r, ln, bell, eye = 0.0148, 0.178, 0.0205, 0.018
        f, b = SZ - ln / 2, SZ + ln / 2
        w = 0.0022                          # 통 두께: 조준하면 통 안을 들여다보므로 모두 속이 빈 관으로 짓는다
        tube('scope_body', r, r - w, ln - 0.094, (0, SY, SZ), BODY, 'z', 16)   # 앞뒤 단과 2~3 mm 겹쳐 빛 새는 틈이 없게
        tube('scope_bell', bell, bell - w, 0.045, (0, SY, f + 0.022), BODY, 'z', 16)
        tube('scope_bell_step', bell, r - w, 0.004, (0, SY, f + 0.046), BODY, 'z', 16)
        tube('scope_eye', eye, eye - w, 0.04, (0, SY, b - 0.02), BODY, 'z', 16)
        tube('scope_eye_step', eye, r - w, 0.004, (0, SY, b - 0.04), BODY, 'z', 16)
        cyl('scope_turret_t', 0.0075, 0.012, (0, SY + r + 0.004, SZ - 0.008), BODY, 'y', 12)
        cyl('scope_turret_s', 0.0075, 0.012, (r + 0.004, SY, SZ - 0.008), BODY, 'x', 12)
        if P.get('accentAt') == 'sight':
            tube('scope_ring_acc', eye + 0.0006, eye - w, 0.005, (0, SY, b - 0.012), AC, 'z', 16)
        for zz in (SZ - 0.04, SZ + 0.04):
            box(f'scope_mount{zz}', (0.02, SY - 0.0435 - r + 0.006, 0.016), (0, (0.0435 + SY - r) / 2, zz), BODY, bev=0.0012)
            tube(f'scope_cap{zz}', r + 0.002, r - w, 0.012, (0, SY, zz), BODY, 'z', 16)
        cyl('sight_glass', bell - 0.002, 0.001, (0, SY, f + 0.001), GLASS, 'z', 16, bev=0)
        cyl('sight_dot', 0.00085, 0.0004, (0, SY, f + 0.0016), DOT, 'z', 10, bev=0)   # 조준점(조준하면 화면 십자선이 숨는다)
    else:
        SY, SZ = 0.075, -0.1
        box('sight_mount', (0.03, 0.006, 0.05), (0, 0.0465, SZ + 0.01), BODY, bev=0.0012)
        box('sight_body', (0.04, 0.012, 0.064), (0, 0.0555, SZ + 0.008), BODY, bev=0.0025, seg=2)
        section('sight_hood', [(-0.022, 0.06), (0.022, 0.06), (0.022, 0.086), (0.016, 0.094), (-0.016, 0.094), (-0.022, 0.086)], SZ - 0.026, SZ + 0.008, BODY,
                bev=0.0018, holes=[[(-0.0165, 0.0615), (0.0165, 0.0615), (0.0165, 0.084), (0.012, 0.089), (-0.012, 0.089), (-0.0165, 0.084)]])
        box('sight_knob', (0.006, 0.01, 0.012), (0.024, 0.056, SZ + 0.022), ST, bev=0.0015)
        box('sight_glass', (0.033, 0.028, 0.0012), (0, SY, SZ - 0.012), GLASS, bev=0)
        cyl('sight_dot', 0.0007, 0.0004, (0, SY, SZ - 0.0126), DOT, 'z', 10, bev=0)

    empty('muzzle', (0, BY, mz - 0.004))
    empty('sight', (0, SY, SZ))
    kit.bake_and_export(P['wid'], out, size=1024, parts=('mag',))
