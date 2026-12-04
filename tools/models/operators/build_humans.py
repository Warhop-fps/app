# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 실제 사람 대원 몸·얼굴·머리카락을 MPFB(MakeHuman, CC0 자산)로 만들어 게임 뼈대(SWAT 62관절)의 T자세에 맞추고,
#          옷 속에 가려진 살을 지우고 줄인 뒤, 부품별 정점·법선·UV·뼈 가중치와 새 관절 위치를 humans.json 하나로 쓴다.
#          부품마다 원본 무늬(살·옷·머리카락·눈·눈썹·속눈썹 그림) 경로도 함께 적는다. build_textures.py가 그 그림을 무늬 세 장으로 모으고
#          UV를 그 무늬 자리로 옮긴 humans.json을 다시 쓰며, GLB는 build-operators.mjs가 만든다(순서: assets/models/operators/LICENSE.md '다시 만들기').
#
#   BLENDER_USER_RESOURCES=<MPFB를 설치한 폴더> blender -b --python tools/models/operators/build_humans.py -- <mhdata 폴더> <SWAT.glb> <작업 폴더> [--blend] [--preview <폴더>]
#   <mhdata 폴더> = makehuman_system_assets_cc0.zip과 pants01·shoes01·gloves01 묶음(_cc0.zip)을 함께 푼 곳(clothes/, skins/, hair/, eyes/ ...)
#   --blend면 마지막 장면을 <작업 폴더>/humans.blend로도 남긴다(확인용)
#   --preview면 얼굴마다 원본 무늬를 입혀 Eevee로 앞·3/4 얼굴 사진을 그 폴더에 찍는다(얼굴 조절값을 고를 때 본다)
#
# 좌표: Blender(MakeHuman) 좌표 = 앞 -Y, 위 +Z, 왼쪽 +X(m). 게임 아바타 공간(앞 -Z, 오른쪽 +X, 위 +Y)으로는 (x, y, z) → (-x, z, y).
#       아바타 공간은 operator-model.js의 '모델 공간'(MODEL_SHIFT_Z로 밀기 전)이다.
import json
import math
import os
import re
import struct
import sys

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

ARGV = sys.argv[sys.argv.index('--') + 1:]
if len(ARGV) < 3:
    raise SystemExit('사용법: blender -b --python build_humans.py -- <mhdata 폴더> <SWAT.glb> <작업 폴더> [--blend] [--preview <폴더>]')
MH_DIR, SWAT_GLB, WORK = ARGV[0], ARGV[1], ARGV[2]
SAVE_BLEND = '--blend' in ARGV
PREVIEW = ARGV[ARGV.index('--preview') + 1] if '--preview' in ARGV else None

from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402

from bl_ext.user_default.mpfb.services.locationservice import LocationService  # noqa: E402

TARGET_DIR = LocationService.get_mpfb_data('targets')

# ---------------- 몸 두 벌 ----------------
# macro = MakeHuman 큰 손잡이(0..1). 나이 0.5 = 25세. 몸(옷·신발·장갑·손·머리카락)은 남녀 한 벌씩이고, 얼굴은 아래 FACES마다 따로 만든다.
# 옷: male_casualsuit05의 윗옷(야전 상의 + 셔츠, 청바지 조각은 지운다), cortu_cargo_pants(건빵 바지), culturalibre_male_boots(군화),
#     culturalibre_hero-heroine_gloves_2(장갑). 여성도 같은 옷을 몸에 맞춰 입힌다. 옷 색은 게임이 대원·팀 색으로 칠하고 무늬는 주름·솔기·주머니를 준다.
BODIES = {
    'Male': {
        'macro': {'gender': 1.0, 'age': 0.5, 'muscle': 0.62, 'weight': 0.5, 'height': 0.5, 'proportions': 0.65},
        'race': {'asian': 0.8, 'caucasian': 0.2, 'african': 0.0},
        'skin': 'skins/young_asian_male/young_asian_male.mhmat',
        'head_scale': 1.0,
    },
    'Female': {
        'macro': {'gender': 0.0, 'age': 0.42, 'muscle': 0.45, 'weight': 0.45, 'height': 0.6, 'proportions': 0.8},
        'race': {'asian': 0.8, 'caucasian': 0.2, 'african': 0.0},
        'skin': 'skins/young_asian_female/young_asian_female.mhmat',
        'head_scale': 0.94,   # 키를 원본 다리에 맞추며 10% 키운 만큼 머리는 조금 되돌린다(남성보다 약간 작게)
    },
}
TOP = 'clothes/male_casualsuit05/male_casualsuit05.mhclo'
PANTS = 'clothes/cortu_cargo_pants/cortu_cargo_pants.mhclo'
BOOTS = 'clothes/culturalibre_male_boots/culturalibre_male_boots.mhclo'
GLOVES = 'clothes/culturalibre_hero-heroine_gloves_2/culturalibre_hero-heroine_gloves_2.mhclo'
EYES = 'eyes/high-poly/high-poly.mhclo'
EYE_TEX = 'eyes/materials/brown_eye.png'
LASHES = 'eyelashes/eyelashes01/eyelashes01.mhclo'
# 윗옷 무늬에서 청바지 조각이 있는 UV 자리(왼쪽 아래 두 조각). 이 자리의 면은 지우고 건빵 바지를 입힌다
TOP_JEANS_UV = (0.0, 0.0, 0.62, 0.45)

# 머리카락 메시(몸마다 그 몸 머리에 맞춰 입힌다). 이름 = hair/<이름>/<이름>.mhclo
HAIRS = {
    'Male': ['short01', 'short02', 'short04'],
    'Female': ['ponytail01', 'bob02', 'long01', 'short03'],
}

# ---------------- 얼굴 ----------------
# 얼굴마다 몸 macro에 나이·인종 섞기와 얼굴 조절값(MPFB targets)을 더한 사람을 하나 더 만들고 머리·목만 가져온다.
# 이름 앞 '*'는 왼쪽·오른쪽(l-/r-) 조절값 둘을 같은 값으로 건다. 실제 인물을 본뜨지 않은 조절값 조합이다.
# 머리 너비를 넓히는 조절값은 쓰지 않는다(머리카락은 몸 머리에 맞춰 입히므로 머리가 넓어지면 머리카락을 뚫는다).
FACES = {
    # 남자 얼굴: 턱(chin-width·bones)과 눈썹뼈(eyebrows-trans-forward)를 세우고 코를 넓히고 코~입(가운데 얼굴)을 줄인다(설정화 얼굴 비율).
    # 볼 살을 빼거나 눈을 키우는 조절값은 여성스럽고 마른 얼굴이 되어 쓰지 않는다
    'M1': {'body': 'Male', 'age': 0.5, 'race': {'asian': 0.8, 'caucasian': 0.2}, 'brows': 'eyebrow004',
           'targets': {'head/head-square': 0.35, 'chin/chin-width-incr': 0.3, 'chin/chin-bones-incr': 0.35, 'chin/chin-prominent-incr': 0.15,
                       '*cheek/cheek-bones-incr': 0.15, '*cheek/cheek-volume-incr': 0.1, 'eyebrows/eyebrows-trans-forward': 0.35, 'eyebrows/eyebrows-trans-down': 0.15,
                       'nose/nose-scale-horiz-incr': 0.25, 'nose/nose-flaring-incr': 0.2, 'nose/nose-scale-vert-decr': 0.25, 'mouth/mouth-trans-up': 0.25,
                       'mouth/mouth-scale-horiz-incr': 0.1, '*eyes/eye-height2-decr': 0.1}},
    'M2': {'body': 'Male', 'age': 0.47, 'race': {'asian': 0.75, 'caucasian': 0.25}, 'brows': 'eyebrow008',
           'targets': {'head/head-rectangular': 0.25, 'chin/chin-width-incr': 0.2, 'chin/chin-bones-incr': 0.3, 'chin/chin-prominent-incr': 0.2,
                       '*cheek/cheek-bones-incr': 0.2, 'eyebrows/eyebrows-trans-forward': 0.3, 'nose/nose-scale-horiz-incr': 0.15, 'nose/nose-scale-vert-decr': 0.2,
                       'nose/nose-hump-decr': 0.1, 'mouth/mouth-trans-up': 0.25, '*eyes/eye-height2-decr': 0.1}},
    'M3': {'body': 'Male', 'age': 0.56, 'race': {'asian': 0.7, 'caucasian': 0.25, 'african': 0.05}, 'brows': 'eyebrow009',
           'targets': {'head/head-rectangular': 0.35, 'chin/chin-width-incr': 0.35, 'chin/chin-bones-incr': 0.45, 'chin/chin-prominent-incr': 0.25,
                       '*cheek/cheek-bones-incr': 0.3, 'eyebrows/eyebrows-trans-forward': 0.45, 'eyebrows/eyebrows-trans-down': 0.2, 'nose/nose-scale-horiz-incr': 0.3,
                       'nose/nose-flaring-incr': 0.25, 'nose/nose-scale-vert-decr': 0.2, 'mouth/mouth-trans-up': 0.25, 'mouth/mouth-scale-horiz-incr': 0.1,
                       '*eyes/eye-height2-decr': 0.15}},
    # 무대 차림 남자(에이스): 젊고 깔끔한 얼굴. 갸름한 턱선에 턱끝·광대를 살려 남자답게, 콧대는 곧게
    'MI': {'body': 'Male', 'age': 0.42, 'race': {'asian': 0.85, 'caucasian': 0.15}, 'brows': 'eyebrow012',
           'targets': {'head/head-oval': 0.3, 'chin/chin-width-decr': 0.15, 'chin/chin-bones-incr': 0.2, 'chin/chin-prominent-incr': 0.2,
                       '*cheek/cheek-volume-decr': 0.2, '*cheek/cheek-bones-incr': 0.15, 'eyebrows/eyebrows-trans-forward': 0.2, 'eyebrows/eyebrows-trans-down': 0.1,
                       '*eyes/eye-scale-incr': 0.1, 'nose/nose-scale-horiz-decr': 0.1, 'nose/nose-point-width-decr': 0.2, 'nose/nose-hump-decr': 0.3,
                       'nose/nose-trans-forward': 0.15, 'nose/nose-scale-vert-decr': 0.1, 'mouth/mouth-trans-up': 0.15, 'mouth/mouth-cupidsbow-incr': 0.25,
                       'mouth/mouth-upperlip-volume-incr': 0.05}},
    'F1': {'body': 'Female', 'age': 0.42, 'race': {'asian': 0.8, 'caucasian': 0.2}, 'brows': 'eyebrow007',
           'targets': {'head/head-oval': 0.35, 'chin/chin-width-decr': 0.35, '*cheek/cheek-volume-decr': 0.25, '*eyes/eye-scale-incr': 0.3,
                       '*eyes/eye-height2-incr': 0.25, 'nose/nose-scale-horiz-decr': 0.25, 'nose/nose-point-width-decr': 0.3, 'nose/nose-flaring-decr': 0.3,
                       'mouth/mouth-upperlip-volume-incr': 0.2, 'mouth/mouth-lowerlip-volume-incr': 0.2, 'mouth/mouth-cupidsbow-incr': 0.3}},
    'F2': {'body': 'Female', 'age': 0.45, 'race': {'asian': 0.7, 'caucasian': 0.3}, 'brows': 'eyebrow005',
           'targets': {'head/head-oval': 0.2, 'head/head-scale-horiz-decr': 0.1, 'chin/chin-width-decr': 0.3, 'chin/chin-prominent-incr': 0.2,
                       '*cheek/cheek-bones-incr': 0.3, '*cheek/cheek-volume-decr': 0.35, '*eyes/eye-scale-incr': 0.2, '*eyes/eye-corner2-up': 0.3,
                       '*eyes/eye-height2-incr': 0.15, 'nose/nose-scale-horiz-decr': 0.3, 'nose/nose-point-width-decr': 0.35, 'nose/nose-scale-vert-incr': 0.1,
                       'mouth/mouth-upperlip-volume-incr': 0.15, 'mouth/mouth-lowerlip-volume-incr': 0.25}},
    'F3': {'body': 'Female', 'age': 0.44, 'race': {'asian': 0.85, 'caucasian': 0.1, 'african': 0.05}, 'brows': 'eyebrow010',
           'targets': {'chin/chin-width-decr': 0.25, '*cheek/cheek-volume-decr': 0.2, '*eyes/eye-scale-incr': 0.25, '*eyes/eye-height2-incr': 0.2,
                       'nose/nose-scale-horiz-decr': 0.3, 'nose/nose-point-width-decr': 0.35, 'nose/nose-flaring-decr': 0.35, 'nose/nose-point-up': 0.15,
                       'mouth/mouth-upperlip-volume-incr': 0.2, 'mouth/mouth-lowerlip-volume-incr': 0.2, 'mouth/mouth-scale-horiz-decr': 0.1}},
    'FI': {'body': 'Female', 'age': 0.4, 'race': {'asian': 0.85, 'caucasian': 0.15}, 'brows': 'eyebrow010',
           'targets': {'head/head-oval': 0.5, 'head/head-scale-horiz-decr': 0.14, 'chin/chin-width-decr': 0.5, 'chin/chin-prominent-incr': 0.15,
                       '*cheek/cheek-volume-decr': 0.35, '*eyes/eye-scale-incr': 0.4, '*eyes/eye-height2-incr': 0.35, 'nose/nose-scale-horiz-decr': 0.35,
                       'nose/nose-point-width-decr': 0.45, 'nose/nose-flaring-decr': 0.45, 'nose/nose-hump-decr': 0.3, 'nose/nose-point-up': 0.2,
                       'mouth/mouth-upperlip-volume-incr': 0.3, 'mouth/mouth-lowerlip-volume-incr': 0.3, 'mouth/mouth-scale-horiz-decr': 0.15,
                       'mouth/mouth-cupidsbow-incr': 0.4}},
}

# 부품별 삼각형 목표(몸 ≈ 4.3천, 얼굴 ≈ 3.2천, 머리카락 ≤ 2천. 장비를 붙여도 대원 한 명 1.25만 아래)
BUDGET = {'top': 1450, 'pants': 700, 'boot': 600, 'glove': 600, 'hand': 640, 'skin': 2300, 'eye': 360, 'brow': 200, 'lash': 380, 'hairmesh': 1750}
# 남길 살: 머리·목(목 관절 6 cm 아래부터), 손(팔꿈치와 손목 사이 밖)
# 신발 윗부분은 바지 속이다(바지를 뚫고 나오지 않게 지운다). 바짓단 높이(m)와 그 위 신발 목을 발목 축 쪽으로 모으는 비율(맨 위에서 15%)
BOOT_TOP = 0.2
HEM_Z, BOOT_PINCH = 0.1, 0.12

# ---------------- 원본 뼈대(SWAT.glb)의 바인드 관절 ----------------

M_AVATAR_SCALE = 0.96   # operator-model.js MODEL_SCALE


def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    n = struct.unpack_from('<I', data, 12)[0]
    j = json.loads(data[20:20 + n].decode('utf-8'))
    return j, data[20 + n + 8:]


def mat_from_trs(node):
    if 'matrix' in node:
        m = node['matrix']
        return Matrix([m[0:4], m[4:8], m[8:12], m[12:16]]).transposed()
    t = Vector(node.get('translation', [0, 0, 0]))
    r = node.get('rotation', [0, 0, 0, 1])
    s = node.get('scale', [1, 1, 1])
    return Matrix.Translation(t) @ Quaternion((r[3], r[0], r[1], r[2])).to_matrix().to_4x4() @ Matrix.Diagonal((s[0], s[1], s[2], 1))


def old_joints(path):
    """SWAT.glb 관절의 바인드 위치(아바타 공간). operator-model.js buildTemplate과 같은 계산: 모델 행렬 × 뼈대 노드 × 역(IBM)"""
    j, binary = read_glb(path)
    parent = {}
    for i, nd in enumerate(j['nodes']):
        for c in nd.get('children', []):
            parent[c] = i
    skin = j['skins'][0]

    def world(i):
        m = mat_from_trs(j['nodes'][i])
        while i in parent:
            i = parent[i]
            m = mat_from_trs(j['nodes'][i]) @ m
        return m
    arm = world(parent[skin['joints'][0]])
    acc = j['accessors'][skin['inverseBindMatrices']]
    bv = j['bufferViews'][acc['bufferView']]
    off = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    model = Matrix.Rotation(math.pi, 4, 'Y') @ Matrix.Diagonal((M_AVATAR_SCALE,) * 3 + (1,))
    out = {}
    for k, ji in enumerate(skin['joints']):
        v = struct.unpack_from('<16f', binary, off + 64 * k)
        ibm = Matrix([v[0:4], v[4:8], v[8:12], v[12:16]]).transposed()
        p = (model @ arm @ ibm.inverted()).translation
        out[j['nodes'][ji]['name']] = [p.x, p.y, p.z]
    return out


def av2bl(p):
    return Vector((-p[0], p[2], p[1]))


def bl2av(v):
    return [-v[0], v[2], v[1]]


OLD = old_joints(SWAT_GLB)

# ---------------- MakeHuman 뼈 → 게임 뼈 ----------------

FINGERS = ['Index', 'Middle', 'Ring', 'Pinky']


def our_bone(mh):
    """MPFB 기본 리그(163뼈)의 뼈 이름 → 게임 뼈 이름(GLB 이름, '.L'·'.R' 그대로)"""
    side, base = '', mh
    if mh.endswith('.L') or mh.endswith('.R'):
        side, base = mh[-1], mh[:-2]

    def sd(n):
        return n + '.' + side
    if base in ('root', 'pelvis'):
        return 'Hips'
    if base in ('spine05', 'spine04'):
        return 'Abdomen'
    if base in ('spine03', 'spine02'):
        return 'Torso'
    if base in ('spine01', 'breast'):
        return 'Chest'
    if base.startswith('neck'):
        return 'Neck'
    if base in ('clavicle', 'shoulder01'):
        return sd('Shoulder')
    if base.startswith('upperarm'):
        return sd('UpperArm')
    if base.startswith('lowerarm'):
        return sd('LowerArm')
    if base == 'wrist':
        return sd('Wrist')
    m = re.fullmatch(r'metacarpal(\d)', base)
    if m:
        return sd(FINGERS[int(m[1]) - 1] + '1')
    m = re.fullmatch(r'finger(\d)-(\d)', base)
    if m:
        f, k = int(m[1]), int(m[2])
        return sd('Thumb%d' % k) if f == 1 else sd(FINGERS[f - 2] + str(k + 1))
    if base.startswith('upperleg'):
        return sd('UpperLeg')
    if base.startswith('lowerleg'):
        return sd('LowerLeg')
    if base == 'foot' or base.startswith('toe'):
        return sd('Foot')
    return 'Head'   # head, jaw, eye, 혀, 얼굴 뼈


# 게임 뼈 ← 관절 위치를 가져올 MakeHuman 뼈(머리 끝 = 관절). 다리·Root·Body·Hips·PT는 원본 그대로 둔다(동작의 다리 IK가 그 길이로 구워져 있다)
JOINT_FROM = {'Abdomen': 'spine05', 'Torso': 'spine03', 'Chest': 'spine01', 'Neck': 'neck01', 'Head': 'head'}
for s in 'LR':
    JOINT_FROM.update({'Shoulder.' + s: 'clavicle.' + s, 'UpperArm.' + s: 'upperarm01.' + s,
                       'LowerArm.' + s: 'lowerarm01.' + s, 'Wrist.' + s: 'wrist.' + s})
    for i, f in enumerate(FINGERS):
        JOINT_FROM[f + '1.' + s] = 'metacarpal%d.%s' % (i + 1, s)
        for k in (1, 2, 3):
            JOINT_FROM['%s%d.%s' % (f, k + 1, s)] = 'finger%d-%d.%s' % (i + 2, k, s)
    for k in (1, 2, 3):
        JOINT_FROM['Thumb%d.%s' % (k, s)] = 'finger1-%d.%s' % (k, s)

# ---------------- 사람 만들기와 T자세 ----------------


def upd():
    bpy.context.view_layer.update()

def pose_t(rig):
    """MakeHuman 쉬는 자세 → 게임 뼈대의 T자세: 팔은 수평(팔꿈치 접히는 쪽이 앞), 손바닥은 아래, 손가락은 곧게, 다리는 원본 다리 방향"""
    PB = rig.pose.bones

    def M(n):
        return PB[n].matrix.copy()

    def head(n):
        return M(n).translation.copy()

    def ydir(n):
        return (M(n).to_3x3() @ Vector((0, 1, 0))).normalized()

    def rot(n, R3):
        m = M(n)
        h = m.translation.copy()
        PB[n].matrix = Matrix.Translation(h) @ R3.to_4x4() @ Matrix.Translation(-h) @ m
        upd()

    def aim(n, d):
        rot(n, ydir(n).rotation_difference(Vector(d).normalized()).to_matrix())

    def twist(n, axis, cur, want):
        a = (cur - axis * cur.dot(axis)).normalized()
        b = (want - axis * want.dot(axis)).normalized()
        rot(n, Matrix.Rotation(math.atan2(axis.dot(a.cross(b)), a.dot(b)), 3, axis))

    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    for side, sg in (('L', 1), ('R', -1)):
        X = Vector((sg, 0, 0))
        b = lambda n: n + '.' + side  # noqa: E731
        # 어깨를 조금 들고(팔을 올리면 쇄골도 따라 오른다), 위팔을 수평으로
        q = (head(b('lowerarm01')) - head(b('upperarm01'))).normalized().rotation_difference(X)
        rot(b('shoulder01'), Quaternion().slerp(q, 0.18).to_matrix())
        rot(b('upperarm01'), (head(b('lowerarm01')) - head(b('upperarm01'))).normalized().rotation_difference(X).to_matrix())
        # 팔꿈치 경첩을 수직으로(접히는 쪽이 앞)
        fore = (head(b('wrist')) - head(b('lowerarm01'))).normalized()
        twist(b('upperarm01'), X, X.cross(fore), Vector((0, 0, -sg)))
        rot(b('lowerarm01'), (head(b('wrist')) - head(b('lowerarm01'))).normalized().rotation_difference(X).to_matrix())
        rot(b('wrist'), (head(b('finger3-1')) - head(b('wrist'))).normalized().rotation_difference(X).to_matrix())
        # 손바닥을 아래로: 검지 쪽이 앞(-Y). 아래팔 두 뼈가 반씩 돈다
        sv = head(b('finger2-1')) - head(b('finger5-1'))
        a = (sv - X * sv.dot(X)).normalized()
        ang = math.atan2(X.dot(a.cross(Vector((0, -1, 0)))), a.dot(Vector((0, -1, 0))))
        rot(b('lowerarm01'), Matrix.Rotation(ang * 0.5, 3, X))
        rot(b('lowerarm02'), Matrix.Rotation(ang * 0.5, 3, X))
        for f in (2, 3, 4, 5):
            md = ydir(b('metacarpal%d' % (f - 1)))
            for k in (1, 2, 3):
                aim(b('finger%d-%d' % (f, k)), md)
        # 다리: 원본 넓적다리·정강이 방향(길이는 나중에 맞춘다). 발은 원래 놓인 그대로
        hip, knee, foot = (av2bl(OLD[n + '.' + side]) for n in ('UpperLeg', 'LowerLeg', 'Foot'))
        ank = knee.lerp(foot, (knee.z - 0.07) / (knee.z - foot.z))
        foot_rest = M(b('foot')).to_3x3()
        rot(b('upperleg01'), (head(b('lowerleg01')) - head(b('upperleg01'))).normalized().rotation_difference((knee - hip).normalized()).to_matrix())
        rot(b('lowerleg01'), (head(b('foot')) - head(b('lowerleg01'))).normalized().rotation_difference((ank - knee).normalized()).to_matrix())
        PB[b('foot')].matrix = Matrix.Translation(M(b('foot')).translation) @ foot_rest.to_4x4()
        upd()
    bpy.ops.object.mode_set(mode='OBJECT')
    upd()
    return {pb.name: (rig.matrix_world @ pb.head).copy() for pb in PB}


def bake(o):
    """뼈대 변형(자세)을 메시에 굳히고 다른 수정자·부모·모양 키를 없앤다(정점 그룹 = 뼈 가중치는 남는다)"""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    mw = o.matrix_world.copy()
    o.modifiers.clear()
    if o.data.shape_keys:
        o.shape_key_clear()
    o.data = me
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
    me.transform(mw)
    me.update()


def weights_of(o):
    """정점마다 {MakeHuman 뼈: 무게}(뼈 이름이 아닌 그룹은 뺀다)"""
    names = {g.index: g.name for g in o.vertex_groups}
    return [{names[g.group]: g.weight for g in v.groups if g.weight > 0 and names[g.group] in RIG_BONES} for v in o.data.vertices]


# ---------------- 몸 맞추기(팔·다리 길이와 관절 자리) ----------------


def seg_map(a, b, a2, b2):
    """선분 a→b를 a2→b2로 옮기는 아핀(회전 + 선분 방향 늘이기). (3×3, 이동)"""
    d, d2 = (b - a), (b2 - a2)
    u = d.normalized()
    k = d2.length / d.length
    S = Matrix.Identity(3) + (k - 1) * Matrix([[u.x * u.x, u.x * u.y, u.x * u.z], [u.y * u.x, u.y * u.y, u.y * u.z], [u.z * u.x, u.z * u.y, u.z * u.z]])
    R = u.rotation_difference(d2.normalized()).to_matrix()
    L = R @ S
    return L, a2 - L @ a


def move_map(t):
    return Matrix.Identity(3), Vector(t)


def scale_map(c, c2, k):
    return Matrix.Identity(3) * k, c2 - k * c


def warp(objs, maps):
    """정점 = Σ 무게 × (뼈마다 아핀) — 맞추는 뼈가 없는 무게는 그대로. 관절 사이는 MakeHuman 가중치로 부드럽게 이어진다"""
    for o in objs:
        W = weights_of(o)
        for v, w in zip(o.data.vertices, W):
            tot = sum(w.values())
            if tot <= 0:
                continue
            p = v.co.copy()
            acc = Vector()
            rest = 1.0
            for bn, x in w.items():
                f = maps.get(bn)
                if f is None:
                    continue
                L, t = f
                acc += (x / tot) * (L @ p + t)
                rest -= x / tot
            v.co = acc + rest * p
        o.data.update()


def apply_maps(p, w, maps):
    acc, rest = Vector(), 1.0
    for bn, x in w.items():
        f = maps.get(bn)
        if f:
            acc += x * (f[0] @ p + f[1])
            rest -= x
    return acc + rest * p


# ---------------- 옷 속 살 지우기·부품 나누기 ----------------


def covered_skin(skin, cloth_objs):
    """살 정점에서 바깥(법선)으로 쏜 광선이 6 cm 안에서 옷·신발에 맞으면 가려진 정점"""
    bm = bmesh.new()
    for o in cloth_objs:
        bm.from_mesh(o.data)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    out = []
    for v in skin.data.vertices:
        n = v.normal
        hit = bvh.ray_cast(v.co + n * 0.002, n, 0.06)[0] is not None
        out.append(hit)
    return out


def keep_faces(o, keep_vert, rings=1, reach=0.035):
    """보일 정점에 닿은 면을 남긴다. 짧은 모서리(reach 안)로 이어진 정점까지 rings겹 넓혀 옷 가장자리 속까지 살을 남긴다
    (큰 면이 많은 몸통·다리에서는 넓히지 않는다)"""
    keep = list(keep_vert)
    co = [v.co for v in o.data.vertices]
    edges = [tuple(e.vertices) for e in o.data.edges if (co[e.vertices[0]] - co[e.vertices[1]]).length < reach]
    for _ in range(rings):
        nxt = keep[:]
        for a, b in edges:
            if keep[a] or keep[b]:
                nxt[a] = nxt[b] = True
        keep = nxt
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    dead = [f for f in bm.faces if not any(keep[v.index] for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def split_object(o, pick, name):
    """o의 면 가운데 pick(면 중심, 면)이 참인 면을 새 물체로 떼어 낸다(정점 그룹은 함께 간다)"""
    c = o.copy()
    c.data = o.data.copy()
    c.name = name
    bpy.context.scene.collection.objects.link(c)
    for ob, take in ((c, True), (o, False)):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        dead = [f for f in bm.faces if bool(pick(f.calc_center_median(), f)) != take]
        bmesh.ops.delete(bm, geom=dead, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.to_mesh(ob.data)
        bm.free()
        ob.data.update()
    return c


def decimate(o, tris, sym=True):
    """삼각형 수를 tris 근처로 줄인다(가장자리 접기, 좌우 대칭 유지). 뼈 가중치는 섞여 남는다"""
    now = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if now <= tris:
        return
    m = o.modifiers.new('dec', 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.ratio = tris / now
    m.use_symmetry = sym
    m.symmetry_axis = 'X'
    m.use_collapse_triangulate = True
    bake(o)


def triangulate(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


# ---------------- 원본 무늬 경로 ----------------


def mhmat_of(path):
    """mhclo가 가리키는 mhmat(같은 폴더 기준). mhmat을 주면 그대로"""
    full = os.path.join(MH_DIR, path)
    if full.endswith('.mhmat'):
        return full
    with open(full, encoding='utf-8', errors='replace') as f:
        for line in f:
            m = re.match(r'material\s+(\S+)', line)
            if m:
                return os.path.normpath(os.path.join(os.path.dirname(full), m[1]))
    for n in os.listdir(os.path.dirname(full)):
        if n.endswith('.mhmat'):
            return os.path.join(os.path.dirname(full), n)
    raise RuntimeError('mhmat이 없어요: ' + path)


def tex_of(path, group, **extra):
    """부품의 원본 무늬: 무늬 묶음(skin·cloth·hair), 색 그림, (있으면) 법선 그림. 경로는 mhdata 기준 상대 경로"""
    mat = mhmat_of(path)
    out = {'group': group}
    with open(mat, encoding='utf-8', errors='replace') as f:
        for line in f:
            m = re.match(r'(diffuseTexture|normalmapTexture)\s+(\S+)', line)
            if m:
                p = os.path.normpath(os.path.join(os.path.dirname(mat), m[2]))
                out['src' if m[1] == 'diffuseTexture' else 'normal'] = os.path.relpath(p, MH_DIR).replace('\\', '/')
    out.update(extra)
    return out


def target_path(name):
    return os.path.join(TARGET_DIR, name + '.target.gz')


# ---------------- 사람 만들기 ----------------


def make_person(name, face, full):
    """얼굴 하나의 사람. full이면 몸 쪽(옷·신발·장갑·머리카락)도 입힌다(몸마다 한 사람)"""
    body = BODIES[face['body']]
    macro = TargetService.get_default_macro_info_dict()
    macro.update(body['macro'])
    macro['age'] = face['age']
    macro['race'] = {k: face['race'].get(k, 0.0) for k in ('african', 'asian', 'caucasian')}
    base = HumanService.create_human(macro_detail_dict=macro, feet_on_ground=True, scale=0.1)
    for t, v in face['targets'].items():
        if t.startswith('*'):
            g, n = t[1:].split('/')
            for s in 'lr':
                TargetService.load_target(base, target_path('%s/%s-%s' % (g, s, n)), weight=v)
        else:
            TargetService.load_target(base, target_path(t), weight=v)
    rig = HumanService.add_builtin_rig(base, 'default', import_weights=True)

    def add(path, kind='Clothes', subdiv=0):
        return HumanService.add_mhclo_asset(os.path.join(MH_DIR, path), base, asset_type=kind, subdiv_levels=subdiv, material_type='NONE')
    brows = 'eyebrows/%s/%s.mhclo' % (face['brows'], face['brows'])
    objs = {'eyes': add(EYES, 'Eyes'), 'brows': add(brows, 'Eyebrows'), 'lash': add(LASHES, 'Eyelashes')}
    tex = {'eyes': {'group': 'hair', 'src': EYE_TEX}, 'brows': tex_of(brows, 'hair'), 'lash': tex_of(LASHES, 'hair')}
    if full:
        for k, path, sub in (('top', TOP, 0), ('pants', PANTS, 1), ('boot', BOOTS, 0), ('glove', GLOVES, 0)):
            objs[k] = add(path, subdiv=sub)
            tex[k] = tex_of(path, 'cloth')
        for h in HAIRS[face['body']]:
            hp = 'hair/%s/%s.mhclo' % (h, h)
            objs['hair:' + h] = add(hp, 'Hair')
            tex['hair:' + h] = tex_of(hp, 'hair')
    # 옷·장갑이 기본 몸에 건 '가린 살 지우기' 가림막을 뗀다(손 살을 맨손 대원에게 쓴다. 가려진 살은 아래에서 직접 지운다)
    for m in list(base.modifiers):
        if m.type == 'MASK' and m.vertex_group != 'body':
            base.modifiers.remove(m)
    objs['skin'] = base
    tex['skin'] = tex_of(body['skin'], 'skin')
    for k, o in objs.items():
        if o is not base:
            o.name = '%s_%s' % (name, k.replace(':', '_'))
    return base, rig, objs, tex


# ---------------- 만들기 ----------------

for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)

# 몸 쪽(옷·머리카락)은 남녀마다 이 얼굴의 사람이 입는다(몸 macro와 나이·인종이 같다)
BODY_FACE = {'Male': 'M1', 'Female': 'F1'}
people = {}
for name, face in FACES.items():
    full = BODY_FACE[face['body']] == name
    base, rig, objs, tex = make_person(name, face, full)
    joints = pose_t(rig)
    RIG_BONES = set(b.name for b in rig.data.bones)
    for o in objs.values():
        bake(o)
    # 키 맞춤: 골반 관절 높이를 원본 다리와 같게(그러면 머리 중심이 히트박스 머리 구 가운데쯤 온다), 앞뒤는 골반 관절 자리를 원본과 맞춘다
    hip_mh = (joints['upperleg01.L'] + joints['upperleg01.R']) / 2
    hip_old = (av2bl(OLD['UpperLeg.L']) + av2bl(OLD['UpperLeg.R'])) / 2
    s = hip_old.z / hip_mh.z
    T = Matrix.Translation(Vector((0, hip_old.y - s * hip_mh.y, 0))) @ Matrix.Diagonal((s, s, s, 1))
    for o in objs.values():
        o.data.transform(T)
        o.data.update()
    joints = {k: T @ v for k, v in joints.items()}
    people[name] = {'face': face, 'cfg': BODIES[face['body']], 'full': full, 'base': base, 'rig': rig, 'objs': objs, 'tex': tex, 'joints': joints, 'scale': s}
    print('PERSON %s scale %.4f' % (name, s))
RIG_BONES = set(b.name for b in people['M1']['rig'].data.bones)
BODY_PEOPLE = [people[n] for n in BODY_FACE.values()]


def mirror_avg(vals, side):
    """두 사람·좌우를 평균한 관절(반대쪽 값은 거울로 옮겨 더한다)"""
    acc = Vector()
    for v, sd in vals:
        acc += v if sd == side else Vector((-v.x, v.y, v.z))
    return acc / len(vals)


def shared(bone):
    """공용 관절 = 남녀 몸·좌우 평균(좌우 대칭)"""
    if bone.endswith('.L') or bone.endswith('.R'):
        side, stem = bone[-1], bone[:-2]
        vals = [(P['joints'][stem + '.' + sd], sd) for P in BODY_PEOPLE for sd in 'LR']
        return mirror_avg(vals, side)
    v = sum((P['joints'][bone] for P in BODY_PEOPLE), Vector()) / len(BODY_PEOPLE)
    return Vector((0.0, v.y, v.z))


def hand_len(P, sd):
    return (P['joints']['finger3-1.' + sd] - P['joints']['wrist.' + sd]).length


HAND_LEN = sum(hand_len(P, sd) for P in BODY_PEOPLE for sd in 'LR') / 4
ARM_TARGET = {b + '.' + sd: shared(b + '.' + sd) for b in ('upperarm01', 'lowerarm01', 'wrist') for sd in 'LR'}


def eye_line(P):
    ev = [v.co for v in P['objs']['eyes'].data.vertices]
    return sum(ev, Vector()) / len(ev)


def head_anchor(P):
    """머리 기준점 = (가운데, 눈 위 머리뼈의 앞뒤 가운데, 눈 높이)"""
    eye = eye_line(P)
    skin = P['objs']['skin']
    ys = [v.co.y for v, w in zip(skin.data.vertices, weights_of(skin)) if v.co.z > eye.z and w and our_bone(max(w, key=w.get)) == 'Head']
    return Vector((0.0, (min(ys) + max(ys)) / 2, eye.z))


# 모든 얼굴을 같은 자리에 둔다(머리카락·머리 장비 하나로 모두 맞게). 목은 위로 갈수록 많이 따라간다
HEAD_ANCHOR = {name: head_anchor(P) for name, P in people.items()}
HEAD_TARGET = sum((HEAD_ANCHOR[n] for n in BODY_FACE.values()), Vector()) / len(BODY_FACE)
NECK_FOLLOW = {'neck01': 0.25, 'neck02': 0.5, 'neck03': 0.75}

for name, P in people.items():
    J = P['joints']
    maps = {}
    for sd in 'LR':
        S, E, W = J['upperarm01.' + sd], J['lowerarm01.' + sd], J['wrist.' + sd]
        S2 = S.lerp(ARM_TARGET['upperarm01.' + sd], 0.5)
        E2, W2 = ARM_TARGET['lowerarm01.' + sd], ARM_TARGET['wrist.' + sd]
        maps['clavicle.' + sd] = move_map((S2 - S) * 0.5)
        maps['shoulder01.' + sd] = move_map(S2 - S)
        for b in ('upperarm01', 'upperarm02'):
            maps[b + '.' + sd] = seg_map(S, E, S2, E2)
        for b in ('lowerarm01', 'lowerarm02'):
            maps[b + '.' + sd] = seg_map(E, W, E2, W2)
        hand = scale_map(W, W2, HAND_LEN / hand_len(P, sd))
        for bn in RIG_BONES:
            if bn.endswith('.' + sd) and re.match(r'(wrist|metacarpal\d|finger\d-\d)\.', bn):
                maps[bn] = hand
        H, K, A = J['upperleg01.' + sd], J['lowerleg01.' + sd], J['foot.' + sd]
        H2, K2, F2 = av2bl(OLD['UpperLeg.' + sd]), av2bl(OLD['LowerLeg.' + sd]), av2bl(OLD['Foot.' + sd])
        A2 = K2.lerp(F2, (K2.z - A.z) / (K2.z - F2.z))
        maps['pelvis.' + sd] = move_map((H2 - H) * 0.5)
        for b in ('upperleg01', 'upperleg02'):
            maps[b + '.' + sd] = seg_map(H, K, H2, K2)
        for b in ('lowerleg01', 'lowerleg02'):
            maps[b + '.' + sd] = seg_map(K, A, K2, A2)
        for bn in RIG_BONES:
            if bn.endswith('.' + sd) and re.match(r'(foot|toe\d-\d)\.', bn):
                maps[bn] = move_map(A2 - A)
    c = HEAD_ANCHOR[name]
    head = scale_map(c, HEAD_TARGET, P['cfg']['head_scale'])
    for bn in RIG_BONES:
        if our_bone(bn) == 'Head':
            maps[bn] = head
    for bn, f in NECK_FOLLOW.items():
        maps[bn] = move_map((HEAD_TARGET - c) * f)
    print('FIT %s head move %s scale %.3f' % (name, tuple(round(x, 4) for x in HEAD_TARGET - c), P['cfg']['head_scale']))
    warp(P['objs'].values(), maps)
    P['joints'] = {k: (maps[k][0] @ v + maps[k][1]) if k in maps else v.copy() for k, v in J.items()}

# 공용 뼈대(아바타 공간): 다리 쪽은 원본, 위쪽은 두 몸 평균
NEW = {k: list(v) for k, v in OLD.items()}
for ours, mh in JOINT_FROM.items():
    NEW[ours] = bl2av(shared(mh))

# ---------------- 부품 나누기·지우기·줄이기 ----------------


def delete_faces(o, pick):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    uv = bm.loops.layers.uv.active
    dead = [f for f in bm.faces if pick(f, uv)]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def smooth01(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# 머리선(눈 높이 기준 m): 앞이마·옆(귀 위)·뒤통수 아래 끝. 두피 무늬(머리카락 밑 짧은 머리 색)를 칠할 자리
HAIRLINE = {'Male': {'front': 0.085, 'side': 0.03, 'back': -0.055}, 'Female': {'front': 0.08, 'side': 0.035, 'back': -0.05}}


def skin_masks(o, eye, gender):
    """살 정점마다 [두피, 수염] 무게(0..1). build_textures.py가 이 값으로 살 무늬에 짧은 머리·수염 자국을 칠한 판을 만든다"""
    hl = HAIRLINE[gender]
    hc = eye.y + 0.075
    out = []
    for v in o.data.vertices:
        c = v.co
        dx, dy, dz = abs(c.x), c.y - hc, c.z - eye.z
        ang = math.atan2(dx, -dy)
        if ang < math.pi / 2:
            h = hl['side'] + (hl['front'] - hl['side']) * math.cos(ang)
        else:
            t = min(1.0, (ang - math.pi / 2) / (math.pi / 4))
            h = hl['side'] + (hl['back'] - hl['side']) * t * t * (3 - 2 * t)
        scalp = smooth01(-0.012, 0.01, dz - h) if dz > -0.12 else 0.0
        beard = 0.0
        if gender == 'Male':
            # 앞쪽 아래 얼굴: 코 밑 ~ 턱 밑. 위 경계는 가운데(코 밑)가 낮고 옆(구레나룻)으로 갈수록 올라간다. 입술은 뺀다
            side = min(1.0, ang / 1.35)
            top = -0.048 + 0.05 * side * side
            beard = smooth01(0.006, -0.006, dz - top) * smooth01(-0.175, -0.13, dz) * smooth01(1.62, 1.35, ang)
            lips = smooth01(0.03, 0.022, dx) * smooth01(-0.094, -0.088, dz) * smooth01(-0.058, -0.064, dz)
            beard *= 1.0 - lips
        out.append([round(scalp, 3), round(beard, 3)])
    return out


parts = []
heads = {}
for name, P in people.items():
    objs, tex = P['objs'], P['tex']
    gender = P['face']['body']
    body = people[BODY_FACE[gender]]
    skin = objs['skin']
    wr = abs(P['joints']['wrist.L'].x)
    el = abs(P['joints']['lowerarm01.L'].x)
    hand_x = (el + wr) / 2
    neck_z = P['joints']['neck01'].z
    eye = eye_line(P)
    hide = [body['objs']['top']]
    cov = covered_skin(skin, hide)
    keep = []
    for v, c in zip(skin.data.vertices, cov):
        x, z = abs(v.co.x), v.co.z
        if P['full'] and x > hand_x:
            keep.append(not c)           # 손(몸 사람만): 소매에 가리지 않은 곳
        elif z > neck_z - 0.06 and x < 0.13:
            keep.append(not c)           # 머리·목: 옷깃에 가리지 않은 곳
        else:
            keep.append(False)
    keep_faces(skin, keep)
    if P['full']:
        hand = split_object(skin, lambda c, f: abs(c.x) > hand_x, name + '_hand')
        # 윗옷의 청바지 조각을 지운다(UV 자리로 고른다)
        u0, v0, u1, v1 = TOP_JEANS_UV

        def jeans(f, uv):
            c = sum((l[uv].uv for l in f.loops), Vector((0, 0))) / len(f.loops)
            return u0 <= c.x <= u1 and v0 <= c.y <= v1
        delete_faces(objs['top'], jeans)
        boot = objs['boot']
        delete_faces(boot, lambda f, uv: f.calc_center_median().z > BOOT_TOP)
        # 신발 목이 바짓단 위로 뚫고 나오지 않게, 바짓단 높이부터 위쪽을 발목 축 쪽으로 조금 모은다
        for sd in (1, -1):
            shaft = [v.co for v in boot.data.vertices if v.co.x * sd > 0 and v.co.z > HEM_Z]
            if not shaft:
                continue
            cx, cy = sum(c.x for c in shaft) / len(shaft), sum(c.y for c in shaft) / len(shaft)
            for v in boot.data.vertices:
                if v.co.x * sd > 0 and v.co.z > HEM_Z:
                    t = min(1.0, (v.co.z - HEM_Z) / (BOOT_TOP - HEM_Z))
                    k = 1 - BOOT_PINCH * t * t * (3 - 2 * t)
                    v.co.x, v.co.y = cx + (v.co.x - cx) * k, cy + (v.co.y - cy) * k
        boot.data.update()
        for k in ('top', 'pants', 'boot', 'glove'):
            decimate(objs[k], BUDGET[k])
        decimate(hand, BUDGET['hand'])
        skin_tex = dict(tex['skin'], island=gender + ':hand')
        parts.append(('%s_Body' % gender, '%s_Top' % gender, 'uniform', objs['top'], tex['top'], None))
        parts.append(('%s_Body' % gender, '%s_Pants' % gender, 'uniform', objs['pants'], tex['pants'], None))
        parts.append(('%s_Body' % gender, '%s_Boot' % gender, 'boot', objs['boot'], tex['boot'], None))
        parts.append(('%s_Body' % gender, '%s_Glove' % gender, 'glove', objs['glove'], tex['glove'], None))
        parts.append(('%s_Body' % gender, '%s_Hand' % gender, 'hand', hand, skin_tex, None))
        for h in HAIRS[gender]:
            o = objs['hair:' + h]
            decimate(o, BUDGET['hairmesh'], sym=False)
            parts.append(('%s_Hair' % gender, '%s_Hair_%s' % (gender, h), 'hairmesh', o, tex['hair:' + h], None))
    decimate(skin, BUDGET['skin'])
    # 눈은 안쪽 눈알(무늬)과 바깥 각막(투명해야 하는 껍질) 두 겹이다. 불투명하게 그리면 각막이 눈동자를 가리므로 바깥 겹을 지운다.
    # 각막 겹은 눈 무늬의 오른쪽 아래 구석(UV u > 0.85, v < 0.15)만 쓴다
    delete_faces(objs['eyes'], lambda f, uv: (lambda c: c.x > 0.85 and c.y < 0.15)(sum((l[uv].uv for l in f.loops), Vector((0, 0))) / len(f.loops)))
    decimate(objs['eyes'], BUDGET['eye'])
    decimate(objs['brows'], BUDGET['brow'])
    decimate(objs['lash'], BUDGET['lash'])
    parts.append(('%s_Head' % name, '%s_Skin' % name, 'skin', skin, dict(tex['skin'], island=gender + ':head'), skin_masks(skin, eye, gender)))
    parts.append(('%s_Head' % name, '%s_Eye' % name, 'eye', objs['eyes'], tex['eyes'], None))
    parts.append(('%s_Head' % name, '%s_Brow' % name, 'brow', objs['brows'], tex['brows'], None))
    parts.append(('%s_Head' % name, '%s_Lash' % name, 'lash', objs['lash'], tex['lash'], None))
    # 머리 치수(아바타 공간): 머리 장비를 맞출 때 쓴다
    hv = [v.co for v in skin.data.vertices if v.co.z > eye.z - 0.16]
    top = max(v.z for v in hv)
    chin = min(v.z for v in hv if abs(v.x) < 0.02 and v.y < eye.y + 0.02)
    cranium = [v for v in hv if v.z > eye.z]
    heads[name] = {
        'eye': bl2av(eye), 'crown': top, 'chin': chin, 'center': bl2av(Vector((0, (min(v.y for v in cranium) + max(v.y for v in cranium)) / 2, (top + chin) / 2))),
        'width': max(v.x for v in cranium) - min(v.x for v in cranium),
        'front': -max(-v.y for v in hv), 'back': max(v.y for v in cranium),
    }
    print('HEAD %s %s' % (name, json.dumps({k: (round(v, 4) if isinstance(v, float) else [round(x, 4) for x in v]) for k, v in heads[name].items()})))

for p in parts:
    triangulate(p[3])

# ---------------- 쓰기 ----------------


def export(mesh, mat, slot, o, tex, masks):
    """정점은 (위치, UV) 짝마다 하나(UV 이음매에서 나뉜다). UV는 원본 무늬 좌표(아래 왼쪽 원점)"""
    me = o.data
    names = {g.index: g.name for g in o.vertex_groups}
    uvl = me.uv_layers.active.data if me.uv_layers.active else None
    if uvl is None:
        raise RuntimeError('%s/%s: UV가 없어요' % (mesh, mat))
    vw = []
    for v in me.vertices:
        acc = {}
        for g in v.groups:
            bn = names.get(g.group)
            if bn in RIG_BONES and g.weight > 0:
                ob = our_bone(bn)
                acc[ob] = acc.get(ob, 0.0) + g.weight
        top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(x for _, x in top)
        if tot <= 0:
            raise RuntimeError('%s/%s: 뼈 가중치가 없는 정점 %d' % (mesh, mat, v.index))
        top += [('Hips', 0.0)] * (4 - len(top))
        vw.append(([b for b, _ in top], [round(x / tot, 5) for _, x in top]))
    remap = {}
    pos, nor, uv, jn, wt, msk, idx = [], [], [], [], [], [], []
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            u = uvl[li].uv
            key = (vi, round(u.x, 5), round(u.y, 5))
            k = remap.get(key)
            if k is None:
                k = remap[key] = len(remap)
                v = me.vertices[vi]
                pos += bl2av(v.co)
                n = v.normal
                nor += [-n.x, n.z, n.y]
                uv += [round(u.x, 5), round(u.y, 5)]
                jn += vw[vi][0]
                wt += vw[vi][1]
                if masks:
                    msk += masks[vi]
            idx.append(k)
    out = {'mesh': mesh, 'material': mat, 'slot': slot, 'tex': tex, 'position': [round(x, 6) for x in pos], 'normal': [round(x, 4) for x in nor],
           'uv': uv, 'joints': jn, 'weights': wt, 'indices': idx}
    if masks:
        out['mask'] = msk
    return out


out = {'joints': NEW, 'heads': heads, 'parts': [export(*p) for p in parts]}
for p in out['parts']:
    print('PART %-12s %-22s %-8s verts %5d tris %5d' % (p['mesh'], p['material'], p['slot'], len(p['position']) // 3, len(p['indices']) // 3))
os.makedirs(WORK, exist_ok=True)
with open(os.path.join(WORK, 'humans.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, separators=(',', ':'))
if SAVE_BLEND:
    for P in people.values():
        P['rig'].hide_render = True
        P['rig'].hide_set(True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'humans.blend'))
print('WROTE', os.path.join(WORK, 'humans.json'))
