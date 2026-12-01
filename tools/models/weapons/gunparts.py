# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 총 계열이 함께 쓰는 부품 생성기. 톱니 레일, 홈 뚫린 팔각 총열덮개, 손잡이, 방아쇠 뭉치, 탄창, 개머리, 총구 장치,
#          조준기(홀로·점·속이 빈 배율경·닫힌 저격 조준경), 양각대, 나사 머리. 무기별 생성기(rifle.py, sniper.py …)가 자리와 크기만 준다.
#          좌표는 kit.py와 같다(게임 모형 좌표: -z = 총구, +y = 위, +x = 오른쪽, 단위 m).
#          권리 규칙(docs/art/WEAPON_ART.md 4절): 탄창 삽입구·손잡이·슬라이드 홈은 실제 총의 고유 모양을 따르지 않고 이 파일의 모양을 쓴다.

import math

import bmesh
from mathutils import Matrix, Vector

import kit
from kit import T, box, boxes, cut, cutter_box, cutter_slot, cyl, hull, lathe, octagon, pipe, profile, section


# ── 작은 부품 ────────────────────────────────────────────────────

def studs(name, items, mat, axis='x', seg=6):
    """나사·핀 머리 여러 개를 한 메시로. items = [(x, y, z, 반지름, 높이), ...]. 육각(seg=6) 또는 둥근 머리"""
    bm = bmesh.new()
    rotm = Matrix.Rotation(math.radians(90), 4, 'Y') if axis == 'x' else Matrix.Rotation(math.radians(90), 4, 'X') if axis == 'z' else Matrix.Identity(4)
    for (x, y, z, r, h) in items:
        g = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=h)
        bmesh.ops.transform(bm, matrix=Matrix.Translation(T(x, y, z)) @ rotm, verts=g['verts'])
    return kit.bevel(kit.mesh_obj(name, bm, mat), 0)


def path_tube(name, pts, r, mat, seg=8):
    """점들을 차례로 잇는 굽은 관(호스·급탄 관). pts = [(x, y, z), ...]. 마디마다 곧은 원통을 놓아 한 메시로 만든다"""
    bm = bmesh.new()
    up = Vector((0, 0, 1))
    for a, b in zip(pts[:-1], pts[1:]):
        A, B = T(*a), T(*b)
        d = B - A
        g = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=d.length + r * 0.9)
        m = Matrix.Translation((A + B) / 2) @ up.rotation_difference(d.normalized()).to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=m, verts=g['verts'])
    return kit.bevel(kit.mesh_obj(name, bm, mat), 0)


def rail(name, z0, z1, y, mat, w=0.0212, h=0.0064, pitch=0.01):
    """톱니 레일. y = 밑면 높이, 윗면 = y + h. z0..z1 구간에 pitch 간격으로 톱니를 세운다"""
    lo, hi = min(z0, z1), max(z0, z1)
    w2, n = w / 2, w / 2 - 0.0022
    base = section(name, [(-n, y), (n, y), (n, y + h * 0.3), (w2, y + h * 0.5), (w2, y + h * 0.6), (-w2, y + h * 0.6), (-w2, y + h * 0.5), (-n, y + h * 0.3)], lo, hi, mat, bev=0)
    cnt = max(1, int((hi - lo - 0.003) / pitch))
    start = lo + ((hi - lo) - (cnt - 1) * pitch) / 2
    teeth = boxes(name + '_t', [((w, h * 0.42, pitch * 0.5), (0, y + h * 0.79, start + i * pitch)) for i in range(cnt)], mat)
    return kit.join_into(base, [teeth])


def slot_guard(name, z0, z1, cy, w, h, ch, mat, wall=0.0042, cols=4, slot=0.034, sw=0.0078, rows=('up', 'side', 'dn'), fm=0.022, rm=0.03, bev=0.0):
    """
    홈 뚫린 팔각 총열덮개(속이 빔). z0 = 앞 끝, z1 = 뒤 끝, cy = 중심 높이, ch = 모서리 깎은 양.
    rows: 'side'(옆면), 'up'(위쪽 빗면), 'dn'(아래쪽 빗면), 'bot'(밑면). cols = 줄마다 홈 수
    """
    g = section(name, octagon(w, h, cy, ch), z0, z1, mat, bev=bev, holes=[octagon(w - 2 * wall, h - 2 * wall, cy, max(0.002, ch - wall * 0.59))])
    L = z1 - z0
    span = L - fm - rm - slot
    zs = [z0 + fm + slot / 2 + (span * i / (cols - 1) if cols > 1 else span / 2) for i in range(cols)]
    cutters = []
    depth = wall * 2 + 0.008
    fx, fy = w / 2 - ch / 2, h / 2 - ch / 2          # 빗면 한가운데(축에서 본 자리)
    diag = math.degrees(math.atan2(fy, fx))
    dist = math.hypot(fx, fy)
    for z in zs:
        if 'side' in rows:
            for sx in (1, -1):
                cutters.append(cutter_slot(slot, sw, depth, (sx * w / 2, cy, z), axis='z', side='x', steps=5))
        for key, sign in (('up', 1), ('dn', -1)):
            if key in rows:
                for a in (sign * diag, 180 - sign * diag):
                    c = cutter_slot(slot, sw, depth, (dist, cy, z), axis='z', side='x', steps=5)
                    cutters.append(kit.rot(c, 'z', a, (0, cy, 0)))
        if 'bot' in rows:
            cutters.append(cutter_slot(slot, sw, depth, (0, cy - h / 2, z), axis='z', side='y', steps=5))
    return cut(g, cutters)


def grip(name, top, z, mat, cap=None, w=0.031, length=0.098):
    """권총 손잡이. top = 윗면 높이, z = 손잡이 중심(빌더 pistolGrip과 같은 기준). 앞면은 곧고 뒷면에 손바닥 받침이 불룩하다"""
    L = length
    pts = [(z - 0.024, top), (z + 0.026, top), (z + 0.03, top - 0.014), (z + 0.033, top - 0.034), (z + 0.043, top - L * 0.62), (z + 0.049, top - L * 0.9),
           (z + 0.046, top - L), (z + 0.012, top - L - 0.006), (z + 0.007, top - L + 0.004), (z - 0.006, top - L * 0.52), (z - 0.017, top - L * 0.17)]
    g = profile(name, pts, w, mat, bev=0.0052, seg=3, angle=25)
    if cap is not None:
        c = profile(name + '_cap', [(z + 0.05, top - L + 0.004), (z + 0.052, top - L - 0.003), (z + 0.012, top - L - 0.009), (z + 0.008, top - L - 0.002)], w * 0.86, cap, bev=0.001)
        kit.join_into(g, [c])
    return g


def trigger_group(name, top, z0, z1, guard_mat, trig_mat, drop=0.024, w=0.011, tz=None):
    """방아쇠울(z0 = 앞, z1 = 뒤, top = 몸통 밑면)과 방아쇠. tz = 방아쇠 자리(기본: 가운데 조금 뒤)"""
    t = 0.0028
    b = top - drop
    g = profile(name, [(z0, top + 0.002), (z1, top + 0.002), (z1, b + 0.004), (z1 - 0.006, b), (z0 + 0.012, b), (z0, b + 0.01)], w, guard_mat, bev=0.0008, seg=1,
                holes=[[(z0 + t, top + 0.0005), (z1 - t, top + 0.0005), (z1 - t, b + 0.005), (z1 - 0.007, b + t), (z0 + 0.012, b + t), (z0 + t, b + 0.011)]])
    tz = (z0 + z1) / 2 + 0.006 if tz is None else tz
    profile(name + '_blade', [(tz - 0.003, top + 0.002), (tz + 0.004, top + 0.002), (tz + 0.0025, top - 0.007), (tz + 0.0005, top - 0.013), (tz - 0.0035, top - 0.0175),
                              (tz - 0.0062, top - 0.0165), (tz - 0.003, top - 0.011), (tz - 0.0015, top - 0.005)], 0.0052, trig_mat, bev=0.0006, seg=1)
    return g


def box_mag(name, z, y, mh, mat, base_mat, curve=0.05, depth=0.056, w=0.027, style='rib', accent=None):
    """
    상자 탄창. (z, y) = 탄창 묶음 원점(빌더의 mag 그룹 자리), mh = 높이, curve = 아래가 앞으로 굽는 양.
    style: 'rib'(세로 줄), 'waffle'(네모 칸), 'plain'. accent = 바닥 가까이 두르는 색 띠의 마감
    돌려주는 값 = 탄창 메시(부품 이름 name)
    """
    hd, c = depth / 2, curve
    f = lambda t: -hd - 0.003 * t - c * t * t * 0.95          # 앞 가장자리 z(위 0 → 아래 1)
    bk = lambda t: hd - 0.003 * t - c * t * t                   # 뒤 가장자리 z
    N = 5
    front = [(z + f(i / N), y + 0.006 - (mh + 0.006) * i / N) for i in range(N + 1)]
    back = [(z + bk(i / N), y + 0.006 - (mh + 0.006) * i / N) for i in range(N + 1)]
    mag = profile(name, back + front[::-1], w, mat, bev=0.0018, seg=2)
    extra = []
    at = lambda t, u: (z + f(t) + (bk(t) - f(t)) * u, y + 0.006 - (mh + 0.006) * t)     # t = 아래로, u = 앞 → 뒤
    if style == 'rib':
        for u0, u1 in ((0.16, 0.3), (0.43, 0.57), (0.7, 0.84)):
            pts = [at(t / 4 * 0.74 + 0.16, u0) for t in range(5)] + [at(t / 4 * 0.74 + 0.16, u1) for t in range(4, -1, -1)]
            extra.append(profile(name + '_rib', pts, w + 0.0016, mat, bev=0.0005, seg=1))
    elif style == 'waffle':
        rows = 3
        for r in range(rows):
            t0, t1 = 0.2 + r * 0.24, 0.2 + r * 0.24 + 0.19
            for u0, u1 in ((0.1, 0.47), (0.53, 0.9)):
                extra.append(profile(name + '_pad', [at(t0, u0), at(t0, u1), at(t1, u1), at(t1, u0)], w + 0.0016, mat, bev=0.0005, seg=1))
    base = profile(name + '_base', [(z + bk(1) + 0.003, y - mh + 0.002), (z + f(1) - 0.003, y - mh + 0.002), (z + f(1) - 0.004, y - mh - 0.006), (z + bk(1) + 0.004, y - mh - 0.008)],
                   w + 0.0045, base_mat, bev=0.0016)
    extra.append(base)
    if accent is not None:
        extra.append(profile(name + '_band', [at(0.86, -0.012), at(0.86, 1.012), at(0.915, 1.012), at(0.915, -0.012)], w + 0.0012, accent, bev=0.0004, seg=1))
    kit.join_into(mag, extra)
    return mag


# ── 총열과 총구 장치 ─────────────────────────────────────────────

def muzzle_device(kind, y, zs, mat, r=0.0095, accent=None, L=0.068, ports=3):
    """뒤 끝이 z = zs인 총구 장치. 돌려주는 값 = 앞 끝 z. kind: 'cage'(새장 소염기), 'brake'(옆 구멍 셋 제동기), 'ring'(고리 소염기), 'can'(짧은 통), 'slim'"""
    if kind == 'brake':
        R = r * 1.75
        b = lathe('mz_brake', [(R, 0), (R, -L + 0.004), (R - 0.003, -L), (r * 0.62, -L), (r * 0.62, 0)], mat, 'z', 16, (0, y, zs))
        pitch = (L - 0.014) / ports
        cut(b, [cutter_slot(pitch * 0.72, min(0.0085 * L / 0.068, R * 0.95), R * 2.6, (0, y, zs - 0.008 - pitch * (i + 0.5)), axis='z', side='x', steps=5) for i in range(ports)])
        lathe('mz_collar', [(R + 0.0012, 0.008), (R + 0.0012, 0.0), (r * 0.9, 0.0), (r * 0.9, 0.008)], mat, 'z', 16, (0, y, zs))
        if accent is not None:
            lathe('mz_tip', [(R + 0.0006, -L + 0.0045), (R + 0.0006, -L - 0.0005), (r * 0.62, -L - 0.0005), (r * 0.62, -L + 0.0045)], accent, 'z', 16, (0, y, zs))
        return zs - L
    if kind == 'ring':
        L = 0.06
        lathe('mz_core', [(r * 1.12, 0), (r * 1.12, -L), (r * 0.6, -L), (r * 0.6, 0)], mat, 'z', 14, (0, y, zs))
        for i in range(4):
            lathe(f'mz_ring{i}', [(r * 1.7, -0.006 - i * 0.0085), (r * 1.7, -0.0105 - i * 0.0085), (r * 1.1, -0.0105 - i * 0.0085), (r * 1.1, -0.006 - i * 0.0085)], mat, 'z', 14, (0, y, zs))
        t = lathe('mz_tines', [(r * 1.55, -0.04), (r * 1.55, -L - 0.004), (r * 0.75, -L - 0.004), (r * 0.75, -0.04)], mat, 'z', 14, (0, y, zs))
        cut(t, [cutter_box((0.0034, 0.05, 0.02), (0, y, zs - L + 0.004)), cutter_box((0.05, 0.0034, 0.02), (0, y, zs - L + 0.004))])
        return zs - L - 0.004
    if kind == 'can':
        L, R = 0.045, r * 1.5
        lathe('mz_can', [(R, 0), (R, -L + 0.003), (R - 0.002, -L), (r * 0.62, -L), (r * 0.62, 0)], mat, 'z', 16, (0, y, zs))
        lathe('mz_can_ring', [(R + 0.0012, -0.004), (R + 0.0012, -0.011), (R - 0.0005, -0.011), (R - 0.0005, -0.004)], mat, 'z', 16, (0, y, zs))
        return zs - L
    if kind == 'slim':
        L = 0.04
        lathe('mz_slim', [(r * 1.4, 0), (r * 1.3, -L), (r * 0.62, -L), (r * 0.62, 0)], mat, 'z', 14, (0, y, zs))
        return zs - L
    # 'cage': 긴 홈 여섯 줄 소염기 + 뒤쪽 고리 둘
    L, R = 0.05, r * 1.5
    h = lathe('mz_cage', [(R, 0), (R, -L + 0.003), (R - 0.0025, -L), (r * 0.66, -L), (r * 0.66, 0)], mat, 'z', 18, (0, y, zs))
    cs = []
    for k in range(3):
        c = cutter_slot(0.022, 0.0036, R * 2.6, (0, y, zs - L / 2 - 0.006), axis='z', side='x', steps=3)
        cs.append(kit.rot(c, 'z', k * 60, (0, y, 0)))
    for c in cs:                                     # 한가운데에서 서로 겹치므로 한 번에 하나씩 깎는다
        cut(h, [c])
    for i in range(2):
        lathe(f'mz_cage_r{i}', [(R + 0.0008, 0.002 + i * 0.006), (R + 0.0008, -0.001 + i * 0.006), (r, -0.001 + i * 0.006), (r, 0.002 + i * 0.006)], mat, 'z', 18, (0, y, zs))
    return zs - L


def barrel(name, r, y, z_front, z_back, mat, seg=16, taper=1.0):
    """총열(앞 끝 z_front, 뒤 끝 z_back). taper = 뒤쪽 굵기 배율"""
    L = z_back - z_front
    return lathe(name, [(0, 0), (r * taper, 0), (r * taper, -L * 0.25), (r, -L * 0.3), (r, -L), (0, -L)], mat, 'z', seg, (0, y, z_back))


# ── 개머리 ───────────────────────────────────────────────────────

def buffer(z0, z1, y, mat, nut_mat, r=0.0142):
    """몸통 뒤 완충 관과 고정 너트"""
    cyl('buffer', r, z1 - z0, (0, y, (z0 + z1) / 2), mat, 'z', 18)
    cyl('castle_nut', r + 0.0032, 0.008, (0, y, z0 + 0.006), nut_mat, 'z', 10, bev=0.0005)
    box('end_plate', (0.03, 0.036, 0.004), (0, y - 0.003, z0 + 0.0005), nut_mat, bev=0.001)


def stock_fixed(z0, z1, mat, pad_mat, w=0.04, top=0.034):
    """고정 개머리: 윗면이 곧고 아래가 비스듬히 내려가며 삼각 구멍이 있다(z0 = 앞, z1 = 뒤 끝)"""
    a = z0
    s = profile('stock', [(a, top), (z1 - 0.012, top), (z1 - 0.012, -0.074), (z1 - 0.042, -0.078), (a + 0.04, -0.016), (a, -0.012)], w, mat, bev=0.0032, seg=2,
                holes=[[(a + 0.078, -0.008), (z1 - 0.032, -0.008), (z1 - 0.032, -0.05), (z1 - 0.046, -0.053)]])
    box('stock_comb', (w * 0.8, 0.006, (z1 - a) * 0.62), (0, top + 0.002, a + (z1 - a) * 0.42), mat, bev=0.002)
    box('stock_slot', (w + 0.0012, 0.005, 0.026), (0, -0.058, z1 - 0.062), pad_mat, bev=0.0015)
    box('butt', (w + 0.004, top + 0.08, 0.014), (0, (top - 0.078) / 2 + 0.001, z1 - 0.006), pad_mat, bev=0.004, seg=2)
    return s


def stock_tele(z0, z1, mat, pad_mat, w=0.038, top=0.031, strut=True):
    """신축식 개머리: 관을 감싼 윗몸통 + 아래로 내려가는 빗 버팀대"""
    a = z0
    profile('stock', [(a, top), (z1 - 0.012, top + 0.002), (z1 - 0.012, -0.07), (z1 - 0.036, -0.073), (z1 - 0.062, -0.04), (a + 0.035, -0.008), (a, -0.006)], w, mat, bev=0.003, seg=2,
            holes=[[(a + 0.06, -0.012), (z1 - 0.07, -0.012), (z1 - 0.07, -0.034)]] if strut else [])
    box('stock_rib', (w + 0.002, 0.008, (z1 - a) * 0.5), (0, top - 0.012, a + (z1 - a) * 0.36), mat, bev=0.002)
    studs('stock_pin', [(sx * (w / 2 + 0.0004), -0.03, z1 - 0.045, 0.0042, 0.003) for sx in (1, -1)], pad_mat, 'x', 10)
    box('stock_lever', (0.012, 0.006, 0.03), (0, -0.012, a + 0.03), pad_mat, bev=0.002)
    box('butt', (w + 0.003, top + 0.075, 0.013), (0, (top - 0.071) / 2 + 0.001, z1 - 0.006), pad_mat, bev=0.004, seg=2)


def stock_precision(z0, z1, mat, pad_mat, w=0.044, top=0.03, cheek=None, k=1.0):
    """정밀 개머리: 두꺼운 몸통, 높이를 맞추는 뺨받침, 아래 손 걸이 구멍"""
    a = z0
    profile('stock', [(a, top * k), (z1 - 0.016, top * k), (z1 - 0.016, -0.078 * k), (z1 - 0.07, -0.082 * k), (z1 - 0.1, -0.05 * k), (a + 0.03, -0.03 * k), (a, -0.022 * k)], w, mat, bev=0.0035, seg=2,
            holes=[[(a + 0.06, -0.022 * k), (z1 - 0.1, -0.022 * k), (z1 - 0.085, -0.056 * k), (z1 - 0.095, -0.036 * k)]])
    cz = a + (z1 - a) * 0.46
    profile('cheek', [(cz - 0.062, top * k), (cz - 0.05, top * k + 0.02), (cz + 0.05, top * k + 0.02), (cz + 0.062, top * k)], w * 0.86, cheek or mat, bev=0.004, seg=2)
    studs('stock_knob', [(sx * (w / 2 + 0.001), -0.008 * k, cz + 0.02, 0.0065, 0.005) for sx in (1, -1)], pad_mat, 'x', 10)
    box('butt', (w + 0.004, (top + 0.08) * k, 0.02), (0, (top - 0.078) * k / 2, z1 - 0.008), pad_mat, bev=0.005, seg=2)


def stock_chassis(z0, z1, mat, pad_mat, w=0.03, top=0.022):
    """뼈대형 개머리: 네모 구멍 둘, 기둥 위 뺨받침, 고무 받침"""
    a = z0
    profile('stock', [(a, top), (z1 - 0.02, top), (z1 - 0.02, -0.07), (z1 - 0.07, -0.074), (z1 - 0.078, -0.05), (z1 - 0.13, -0.046), (a + 0.02, -0.018), (a, -0.016)], w, mat, bev=0.0022, seg=2,
            holes=[[(a + 0.04, 0.01), (a + 0.105, 0.01), (a + 0.105, -0.026), (a + 0.06, -0.016)],
                   [(a + 0.122, 0.01), (z1 - 0.04, 0.01), (z1 - 0.04, -0.036), (a + 0.122, -0.036)]])
    cz = a + (z1 - a) * 0.5
    box('cheek', (w * 1.05, 0.013, 0.11), (0, top + 0.03, cz), pad_mat, bev=0.004, seg=2)
    for dz in (-0.03, 0.03):
        cyl('cheek_post', 0.0032, 0.026, (0, top + 0.012, cz + dz), pad_mat, 'y', 8, bev=0)
    box('butt', (w + 0.01, top + 0.082, 0.024), (0, (top - 0.076) / 2, z1 - 0.01), pad_mat, bev=0.005, seg=2)


def stock_wire(z0, z1, y, mat, pad_mat):
    """옆으로 접는 철사 개머리: 윗대 + 비스듬한 아랫대 + 고무 받침(펼친 상태)"""
    r = 0.0045
    box('stock_hinge', (0.03, 0.04, 0.02), (0, y - 0.012, z0 + 0.008), mat, bev=0.003)
    cyl('stock_top', r, z1 - z0 - 0.02, (0.006, y, (z0 + z1) / 2 + 0.006), mat, 'z', 10, bev=0)
    L = math.hypot(z1 - z0 - 0.03, 0.085)
    lo = cyl('stock_low', r, L, (0.006, y - 0.05, (z0 + z1) / 2 + 0.006), mat, 'z', 10, bev=0)
    kit.rot(lo, 'x', -math.degrees(math.atan2(0.085, z1 - z0 - 0.03)), (0.006, y - 0.05, (z0 + z1) / 2 + 0.006))
    box('butt', (0.03, 0.118, 0.022), (0.004, y - 0.046, z1), pad_mat, bev=0.005, seg=2)


# ── 조준기 ───────────────────────────────────────────────────────

def optic_holo(y, z, mat, steel, glass, dot):
    """덮개 달린 홀로 조준기. y = 레일 윗면, z = 창 자리. 돌려주는 값 = 조준점 높이"""
    box('sight_base', (0.03, 0.01, 0.086), (0, y + 0.005, z + 0.018), mat, bev=0.0016)
    box('sight_body', (0.038, 0.016, 0.052), (0, y + 0.017, z + 0.032), mat, bev=0.003)
    sy = y + 0.037
    section('sight_hood', [(-0.021, y + 0.01), (0.021, y + 0.01), (0.021, y + 0.052), (0.014, y + 0.061), (-0.014, y + 0.061), (-0.021, y + 0.052)], z - 0.024, z + 0.02, mat, bev=0.0018,
            holes=[[(-0.0165, y + 0.019), (0.0165, y + 0.019), (0.0165, y + 0.05), (0.011, y + 0.056), (-0.011, y + 0.056), (-0.0165, y + 0.05)]])
    cyl('sight_batt', 0.009, 0.04, (0, y + 0.022, z + 0.05), mat, 'x', 12, bev=0.0008)
    studs('sight_btn', [(-0.0195, y + 0.017, z + 0.022 + i * 0.011, 0.0034, 0.002) for i in range(2)], steel, 'x', 10)
    box('sight_glass', (0.0325, 0.035, 0.001), (0, sy, z - 0.004), glass, bev=0)
    cyl('sight_dot', 0.00075, 0.0004, (0, sy, z - 0.0048), dot, 'z', 10, bev=0)
    return sy


def optic_dot(y, z, mat, steel, glass, dot, accent=None, r=0.0155, length=0.056, rise=0.014):
    """짧은 원통 점 조준기(받침 위). 통은 속이 비어 있다. 돌려주는 값 = 조준점 높이"""
    sy = y + rise + r + 0.004
    box('sight_base', (0.028, 0.008, 0.044), (0, y + 0.004, z), mat, bev=0.0014)
    box('sight_riser', (0.018, rise + 0.004, 0.03), (0, y + 0.006 + rise / 2, z), mat, bev=0.0014)
    lathe('sight_tube', [(r, -length / 2), (r, length / 2), (r - 0.0026, length / 2), (r - 0.0026, -length / 2)], mat, 'z', 20, (0, sy, z))
    lathe('sight_lip', [(r + 0.0014, -length / 2), (r + 0.0014, -length / 2 + 0.008), (r - 0.0004, -length / 2 + 0.008), (r - 0.0004, -length / 2)], accent or mat, 'z', 20, (0, sy, z))
    cyl('sight_knob', 0.006, 0.008, (0, sy + r + 0.003, z + 0.004), steel, 'y', 12, bev=0.0006)
    cyl('sight_knob2', 0.006, 0.007, (r + 0.003, sy, z + 0.004), mat, 'x', 12, bev=0.0006)
    cyl('sight_glass', r - 0.003, 0.001, (0, sy, z - length / 2 + 0.012), glass, 'z', 18, bev=0)
    cyl('sight_dot', 0.0007, 0.0004, (0, sy, z - length / 2 + 0.0112), dot, 'z', 10, bev=0)
    return sy


def optic_reflex(y, z, mat, glass, dot):
    """작은 열린 반사식 조준기(기관단총). 돌려주는 값 = 조준점 높이"""
    box('sight_base', (0.03, 0.012, 0.05), (0, y + 0.006, z + 0.012), mat, bev=0.002)
    sy = y + 0.03
    section('sight_hood', [(-0.016, y + 0.01), (0.016, y + 0.01), (0.016, y + 0.04), (0.011, y + 0.046), (-0.011, y + 0.046), (-0.016, y + 0.04)], z - 0.012, z - 0.002, mat, bev=0.0012,
            holes=[[(-0.0128, y + 0.0145), (0.0128, y + 0.0145), (0.0128, y + 0.039), (0.0092, y + 0.0428), (-0.0092, y + 0.0428), (-0.0128, y + 0.039)]])
    box('sight_glass', (0.0252, 0.028, 0.001), (0, sy - 0.001, z - 0.007), glass, bev=0)
    cyl('sight_dot', 0.0007, 0.0004, (0, sy, z - 0.0078), dot, 'z', 10, bev=0)
    return sy


def optic_tube(y, z, mat, steel, glass, dot, r=0.0152, length=0.19, bell=0.021, eye=0.0185, accent=None, accent_at='eye', shade=False, mount_y=None, rings=None):
    """
    속이 빈 배율 조준경(조준하면 통 안을 들여다본다). y = 조준점 높이, z = 통 가운데. 통·앞뒤 나팔·고리 모두 속이 빈 회전체다.
    accent_at: 'eye'(접안부 고리) | 'ring'(받침 고리). shade = 앞 햇빛 가리개. mount_y = 레일 윗면(받침 다리를 그 높이까지 내린다)
    """
    f, b, wl = z - length / 2, z + length / 2, 0.0022
    prof_out = [(bell, f), (bell, f + 0.046), (r, f + 0.056), (r, b - 0.05), (eye, b - 0.04), (eye, b)]
    prof_in = [(eye - wl, b), (eye - wl, b - 0.04), (r - wl, b - 0.05), (r - wl, f + 0.056), (bell - wl, f + 0.046), (bell - wl, f)]
    lathe('scope_body', [(rr, a - z) for rr, a in prof_out + prof_in], mat, 'z', 20, (0, y, z))
    if shade:
        lathe('scope_shade', [(bell + 0.0012, f - 0.03), (bell + 0.0012, f + 0.004), (bell - wl, f + 0.004), (bell - wl, f - 0.03)], mat, 'z', 20, (0, y, 0))
    lathe('scope_eyecup', [(eye + 0.0016, b - 0.012), (eye + 0.0016, b + 0.006), (eye - wl, b + 0.006), (eye - wl, b - 0.012)], mat, 'z', 20, (0, y, 0))
    if accent is not None and accent_at == 'eye':
        for dz in (0.018, 0.034):
            lathe('scope_band', [(eye + 0.0009, b - dz), (eye + 0.0009, b - dz + 0.003), (eye - 0.0004, b - dz + 0.003), (eye - 0.0004, b - dz)], accent, 'z', 20, (0, y, 0))
    cyl('scope_turret_t', 0.0085, 0.014, (0, y + r + 0.006, z - 0.004), mat, 'y', 12, bev=0.0006)
    cyl('scope_turret_s', 0.0085, 0.014, (-(r + 0.006), y, z - 0.004), mat, 'x', 12, bev=0.0006)
    cyl('scope_turret_r', 0.0075, 0.01, (r + 0.004, y, z - 0.004), mat, 'x', 12, bev=0.0006)
    ring_mat = accent if (accent is not None and accent_at == 'ring') else mat
    my = (y - r - 0.012) if mount_y is None else mount_y
    for zz in (rings or (z - 0.036, z + 0.036)):
        lathe('scope_ring', [(r + 0.0034, -0.007), (r + 0.0034, 0.007), (r - 0.0002, 0.007), (r - 0.0002, -0.007)], ring_mat, 'z', 20, (0, y, zz))
        box('scope_leg', (0.016, max(0.004, y - r - my + 0.002), 0.014), (0, (y - r + my) / 2, zz), ring_mat, bev=0.001)
        studs('scope_ring_scr', [(sx * 0.009, y + r + 0.0035, zz, 0.0022, 0.002) for sx in (1, -1)], steel, 'y', 6)
    rr = rings or (z - 0.036, z + 0.036)
    box('scope_mount', (0.022, 0.006, abs(rr[-1] - rr[0]) + 0.03), (0, my + 0.003, (rr[0] + rr[-1]) / 2), ring_mat, bev=0.0012)
    cyl('sight_glass', bell - 0.0026, 0.001, (0, y, f + 0.008), glass, 'z', 18, bev=0)
    cyl('sight_dot', 0.00085, 0.0004, (0, y, f + 0.0086), dot, 'z', 10, bev=0)
    return y


def scope_closed(y, z, mat, steel, lens, r=0.017, length=0.26, bell=0.027, bell_len=0.075, eye=0.022, eye_len=0.05, ring_mat=None, mount_y=0.0, rings=None, knob=0.011,
                 lens_back=None):
    """닫힌 저격 조준경(확대하면 모형이 숨으므로 뚫지 않는다). y = 통 중심 높이, z = 통 가운데, mount_y = 레일 윗면"""
    f, b = z - length / 2, z + length / 2
    pts = [(0, f - bell_len), (bell - 0.002, f - bell_len), (bell, f - bell_len + 0.004), (bell, f - bell_len * 0.45), (r, f), (r, b), (eye, b + eye_len * 0.3), (eye, b + eye_len - 0.004),
           (eye - 0.002, b + eye_len), (0, b + eye_len)]
    lathe('scope_body', [(rr, a - z) for rr, a in pts], mat, 'z', 20, (0, y, z))
    lathe('scope_zoom', [(eye + 0.0012, b + eye_len * 0.34), (eye + 0.0012, b + eye_len * 0.6), (eye - 0.0005, b + eye_len * 0.6), (eye - 0.0005, b + eye_len * 0.34)], steel, 'z', 20, (0, y, 0))
    cyl('scope_lens_f', bell - 0.0035, 0.0012, (0, y, f - bell_len - 0.0002), lens, 'z', 18, bev=0)
    cyl('scope_lens_b', eye - 0.0035, 0.0012, (0, y, b + eye_len + 0.0002), lens_back or lens, 'z', 18, bev=0)   # 접안 렌즈는 어둡게(눈앞에서 크게 보인다)
    cyl('scope_turret_t', knob, 0.02, (0, y + r + 0.009, z - 0.006), mat, 'y', 14, bev=0.0008)
    cyl('scope_turret_s', knob, 0.02, (-(r + 0.009), y, z - 0.006), mat, 'x', 14, bev=0.0008)
    cyl('scope_turret_r', knob * 0.85, 0.014, (r + 0.006, y, z - 0.006), mat, 'x', 14, bev=0.0008)
    rm = ring_mat or mat
    rr = rings or (z - length * 0.3, z + length * 0.3)
    for zz in rr:
        lathe('scope_ring', [(r + 0.004, -0.009), (r + 0.004, 0.009), (r - 0.0003, 0.009), (r - 0.0003, -0.009)], rm, 'z', 20, (0, y, zz))
        box('scope_leg', (0.018, max(0.004, y - r - mount_y + 0.002), 0.018), (0, (y - r + mount_y) / 2, zz), rm, bev=0.0012)
        studs('scope_ring_scr', [(sx * (r + 0.0035), y + 0.004 * s2, zz, 0.0022, 0.0022) for sx in (1, -1) for s2 in (1, -1)], steel, 'x', 6)
    return f - bell_len, b + eye_len


# ── 양각대 ───────────────────────────────────────────────────────

def bipod(z, y, mat, steel, state='folded', length=0.2, spread=0.0, back=False):
    """양각대. (z, y) = 다는 자리(총열덮개 밑면). 'folded' = 앞(또는 back이면 뒤)으로 눕힘, 'open' = 아래로 벌려 세움"""
    box('bipod_mount', (0.03, 0.014, 0.03), (0, y - 0.007, z), mat, bev=0.002)
    for sx in (1, -1):
        px = sx * 0.016
        if state == 'open':
            leg = cyl(f'bipod_leg{sx}', 0.0062, length * 0.55, (px, y - 0.012 - length * 0.275, z), steel, 'y', 10, bev=0)
            low = cyl(f'bipod_low{sx}', 0.0048, length * 0.5, (px, y - 0.012 - length * 0.78, z), steel, 'y', 10, bev=0)
            foot = box(f'bipod_foot{sx}', (0.016, 0.012, 0.022), (px, y - 0.014 - length * 1.02, z), mat, bev=0.003)
            for o in (leg, low, foot):
                kit.rot(o, 'z', sx * (14 + spread), (px, y - 0.012, z))
                kit.rot(o, 'x', -10, (px, y - 0.012, z))
        else:
            d = 1 if back else -1
            cyl(f'bipod_leg{sx}', 0.0058, length * 0.55, (px, y - 0.014, z + d * (0.012 + length * 0.275)), steel, 'z', 10, bev=0)
            cyl(f'bipod_low{sx}', 0.0045, length * 0.45, (px, y - 0.014, z + d * (0.012 + length * 0.76)), steel, 'z', 10, bev=0)
            box(f'bipod_foot{sx}', (0.014, 0.014, 0.022), (px, y - 0.014, z + d * (0.012 + length)), mat, bev=0.003)
