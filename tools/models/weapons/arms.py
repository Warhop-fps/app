# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 1인칭 팔(장갑 낀 손 + 아래팔 소매)의 모형. 무기와 같은 언어(무광 회색 장갑·검정 보호대·중성 색 전투복 천, 깨끗한 모따기, 글자 없음)로 설계했다.
#          무기마다 따로 만들지 않는다: 손 하나와 아래팔 하나를 한 번 만들고, 게임(js/weapons/viewmodel.js)이 무기 빌더의 손 자리(makeArm, 모형의 hand_r·hand_l 표시점)에 붙인다.
#          왼손은 게임이 좌우를 뒤집어 쓴다. 팀 색은 소맷부리 띠(team_band, 굽지 않는 재질)에 게임이 입힌다.
#
#   node tools/models/weapons/build-arms.mjs
#
# 좌표
#   손(부품 'hand'): 빌더의 손 좌표와 같다. z = 손가락이 감싸는 축(-z 검지 → +z 새끼손가락), +x = 손등(오른손), +y = 엄지가 넘어가는 쪽. 원점 = 잡는 막대의 중심.
#   아래팔(부품 'forearm')·띠: 손목이 원점, +z = 팔꿈치 쪽. 게임이 매 프레임 팔꿈치를 향해 돌린다.
# 잡는 굵기
#   무기마다 손이 감싸는 반지름이 다르다(0.012 ~ 0.033 m). 손은 GRIP_MIN 굵기로 짓고, 같은 순서로 지은 GRIP_MAX 굵기 모양을 변형(morph target 'wide')으로 단다.
#   손가락·손등의 자리가 굵기에 비례해 움직이므로, 게임이 변형 값 = (굵기 - GRIP_MIN) / (GRIP_MAX - GRIP_MIN)을 주면 어느 굵기에나 맞는다.

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import gunparts as gp  # noqa: E402
from kit import T, box, finish, lathe, plain, section  # noqa: E402

GRIP_MIN, GRIP_MAX = 0.012, 0.0335
# 손가락: (z 가운데, 굵기 배율). 빌더의 handGeos와 같은 자리
FINGERS = ((-0.0285, 1.0), (-0.0095, 1.04), (0.0095, 0.98), (0.0275, 0.86))
FINGER_T = 0.0086                     # 손가락 반 두께
TIP_DEG, KNUCKLE_DEG = 146.0, 367.0   # 손가락이 감기는 각(손끝 → 손허리 마디). 손등은 +x 쪽


def _ellipsoid(name, radii, center, mat, u=12, v=7):
    """낮은 면 수의 타원체(손등·엄지 뿌리). 면 수가 고정이라 굵기가 달라도 정점 순서가 같다"""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1.0)
    rx, ry, rz = radii
    bmesh.ops.scale(bm, vec=Vector((rx, rz, ry)), verts=bm.verts)        # 게임 (x, y, z) → Blender (x, -z, y)
    bmesh.ops.translate(bm, vec=T(*center), verts=bm.verts)
    return kit.bevel(kit.mesh_obj(name, bm, mat), 0)


def _hand(r, name):
    """잡는 반지름 r에 맞춘 오른손. 같은 도형을 같은 순서로 지어 r만 달라도 정점 순서가 같다"""
    GL, PO, RU = finish('glove'), finish('polymer'), finish('rubber')
    objs = []
    n = 10
    for i, (zc, k) in enumerate(FINGERS):
        t = FINGER_T * k
        ri = r - 0.0006                                 # 손가락 안쪽 면(막대에 살짝 묻힌다)
        outer, inner = [], []
        for j in range(n + 1):
            u = j / n
            a = math.radians(TIP_DEG + (KNUCKLE_DEG - TIP_DEG) * u)
            joint = 0.0011 * (math.exp(-((u - 0.34) / 0.07) ** 2) + math.exp(-((u - 0.68) / 0.07) ** 2))      # 마디 둘이 살짝 솟는다
            ro = ri + t * (1.5 + 0.42 * u) + joint       # 손끝이 가늘고 손허리 쪽이 굵다
            outer.append((ro * math.cos(a), ro * math.sin(a)))
            inner.append((ri * math.cos(a), ri * math.sin(a)))
        objs.append(section(f'finger{i}', outer + inner[::-1], zc - t * 0.95, zc + t * 0.95, GL, bev=0.003, seg=2, angle=40))
        # 손가락 등 보호대(첫 마디 위, 손등 쪽에서 보인다)
        pad_o, pad_i = [], []
        for j in range(4):
            a = math.radians(318 + j * 12)
            ro = ri + t * 1.9
            pad_o.append(((ro + 0.0016) * math.cos(a), (ro + 0.0016) * math.sin(a)))
            pad_i.append(((ro - 0.001) * math.cos(a), (ro - 0.001) * math.sin(a)))
        objs.append(section(f'finger_pad{i}', pad_o + pad_i[::-1], zc - t * 0.66, zc + t * 0.66, RU, bev=0.0008, seg=1, angle=50))
    # 손등: 낮은 면 수의 둥근 덩어리 + 단단한 보호판 + 손허리 마디 보호대 넷
    objs.append(_ellipsoid('back', (0.0175, 0.034, 0.047), (r + 0.0145, 0.004, 0.0), GL))
    objs.append(box('plate', (0.0046, 0.03, 0.056), (r + 0.0306, 0.008, 0.0), PO, bev=0.0018, seg=2))
    objs.append(box('plate_rib', (0.0022, 0.004, 0.044), (r + 0.0336, 0.008, 0.0), RU, bev=0.0008))
    for i, (zc, k) in enumerate(FINGERS):
        objs.append(box(f'knuckle{i}', (0.0078, 0.0108, 0.0142 * k), (r + 0.0242, -0.0212, zc), PO, bev=0.0024, seg=2))
    # 엄지: 손등 쪽 뿌리에서 막대 위를 넘어 검지 쪽으로
    t0 = (r * 0.62 + 0.012, r * 0.92 + 0.012, 0.02)
    t1 = (-r * 0.1, r + 0.012, -0.01)
    t2 = (-r * 0.72, r * 0.62 + 0.006, -0.034)
    objs.append(gp.path_tube('thumb', [t0, t1, t2], 0.0096, GL, 8))
    objs.append(_ellipsoid('thumb_root', (0.0118, 0.0118, 0.0118), t0, GL, 10, 6))
    objs.append(_ellipsoid('thumb_tip', (0.0094, 0.0094, 0.0094), t2, GL, 10, 6))
    return kit.group(name, objs)


def _forearm():
    """아래팔: 장갑 목(고무) + 조임 끈·버클 + 전투복 소매(손목 쪽 16 cm는 천이 뭉쳐 주름진다). 빌더의 소매 단면과 같은 굵기·길이"""
    CL, RU, PO, ST = finish('cloth'), finish('rubber'), finish('polymer'), finish('steel')
    cuff = lathe('forearm', [(0.0296, -0.004), (0.0312, 0.002), (0.0306, 0.03), (0.029, 0.048), (0.026, 0.048), (0.026, -0.004)], RU, 'z', 16)
    strap = lathe('strap', [(0.0322, 0.012), (0.0322, 0.026), (0.03, 0.026), (0.03, 0.012)], PO, 'z', 16)
    buckle = box('buckle', (0.013, 0.0042, 0.017), (0.0, 0.0332, 0.019), ST, bev=0.0012)
    pts = [(0.0, 0.03), (0.0312, 0.034)]
    zs = [0.004 + 0.0076 * i for i in range(23)] + [0.26, 0.4, 0.53, 0.66]
    for z in zs:
        base = 0.0322 + (0.0372 - 0.0322) * (z / 0.66)
        fold = 0.0021 * math.sin((z / 0.036) * math.pi * 2 + 0.6) * (1 - z / 0.17) if z < 0.17 else 0.0
        pts.append((base + fold, 0.034 + z))
    pts.append((0.0, 0.694))
    sleeve = lathe('sleeve', pts, CL, 'z', 14)
    return kit.group('forearm', [cuff, strap, buckle, sleeve])


def build(out):
    kit.reset()
    draft = os.environ.get('KIT_DRAFT')
    r0 = float(os.environ.get('ARMS_DRAFT_R', GRIP_MIN)) if draft else GRIP_MIN       # 확인 그림은 ARMS_DRAFT_R=0.03처럼 굵기를 바꿔 볼 수 있다
    wide = _hand(GRIP_MAX, 'hand_wide')
    coords = [v.co.copy() for v in wide.data.vertices]
    bpy.data.objects.remove(wide, do_unlink=True)
    _hand(r0, 'hand')
    fore = _forearm()
    # 소맷부리 띠: 팀 색을 게임이 입힌다(굽지 않는 재질, 이름 team_band)
    band = lathe('team_band', [(0.0348, 0.03), (0.0348, 0.039), (0.0332, 0.039), (0.0332, 0.03)], plain('team_band', (0.05, 0.11, 0.22), rough=0.7), 'z', 16)
    if draft:                                           # 확인 그림에서만: 아래팔을 손목 자리(손등 가운데)에서 손등 쪽으로 뻗게 놓는다(게임에서는 팔꿈치를 향해 돈다)
        for ob in (fore, band):
            kit.apply_mods(ob)
            kit.rot(ob, 'y', 90)
            kit.move(ob, (r0 + 0.014, -0.002, 0.016))
    print(f'[grip] {GRIP_MIN} {GRIP_MAX}', flush=True)
    kit.bake_and_export('arms', out, size=1024, parts=('hand', 'forearm'), morph={'hand': ('wide', coords)}, thumb=False)


build(kit.out_dir())
