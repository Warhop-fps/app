# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 실제 사람 비율의 대원 몸(남성·여성)을 MPFB(MakeHuman, CC0 자산)로 만들어 게임 뼈대(SWAT 62관절)의 T자세에 맞추고,
#          옷 속에 가려진 살을 지우고 줄인 뒤, 부품별 정점·법선·뼈 가중치와 새 관절 위치를 humans.json 하나로 쓴다.
#          GLB는 build-operators.mjs가 이 파일과 원본 뼈대·동작으로 만든다(순서: assets/models/operators/LICENSE.md '다시 만들기').
#
#   BLENDER_USER_RESOURCES=<MPFB를 설치한 폴더> blender -b --python tools/models/operators/build_humans.py -- <mhdata 폴더> <SWAT.glb> <작업 폴더> [--blend]
#   <mhdata 폴더> = makehuman_system_assets_cc0.zip을 푼 곳(clothes/, proxymeshes/, eyes/, eyebrows/ ...)
#   --blend면 마지막 장면을 <작업 폴더>/humans.blend로도 남긴다(미리보기·확인용)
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
    raise SystemExit('사용법: blender -b --python build_humans.py -- <mhdata 폴더> <SWAT.glb> <작업 폴더> [--blend]')
MH_DIR, SWAT_GLB, WORK = ARGV[0], ARGV[1], ARGV[2]
SAVE_BLEND = '--blend' in ARGV

from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402

# ---------------- 사람 두 명 ----------------
# macro = MakeHuman 큰 손잡이(0..1). 나이 0.5 = 25세. race는 섞은 얼굴(특정 인물이 아니다).
# 옷: male_casualsuit01(긴소매 셔츠 + 바지, 전투복 색으로 칠한다), shoes03(검은 목 긴 신발). 여성도 같은 옷을 몸에 맞춰 입힌다.
PEOPLE = {
    'Male': {
        'macro': {'gender': 1.0, 'age': 0.5, 'muscle': 0.62, 'weight': 0.5, 'height': 0.5, 'proportions': 0.6},
        'race': {'asian': 0.6, 'caucasian': 0.3, 'african': 0.1},
        'proxy': 'proxymeshes/male1591/male1591.proxy',
        'brows': 'eyebrows/eyebrow001/eyebrow001.mhclo',
        # 머리선(눈 높이 기준 m): 앞이마·옆(귀 위)·뒤통수 아래 끝. 짧게 깎은 머리 자리를 'hair' 칸으로 칠한다
        'hairline': {'front': 0.085, 'side': 0.03, 'back': -0.055},
        # 눈썹 띠(무늬 없이 단색으로 그리는 MakeHuman 눈썹 판)의 세로 두께 배율
        'brow_thick': 0.75,
        'head_scale': 1.0,
    },
    'Female': {
        'macro': {'gender': 0.0, 'age': 0.42, 'muscle': 0.45, 'weight': 0.45, 'height': 0.6, 'proportions': 0.8},
        'race': {'asian': 0.5, 'caucasian': 0.45, 'african': 0.05},
        'proxy': 'proxymeshes/female1605/female1605.proxy',
        'brows': 'eyebrows/eyebrow001/eyebrow001.mhclo',
        'hairline': {'front': 0.08, 'side': 0.035, 'back': -0.05},
        'brow_thick': 0.5,
        'head_scale': 0.94,   # 키를 원본 다리에 맞추며 10% 키운 만큼 머리는 조금 되돌린다(남성보다 약간 작게)
    },
}
EYES = 'eyes/low-poly/low-poly.mhclo'
CLOTHES = 'clothes/male_casualsuit01/male_casualsuit01.mhclo'
BOOTS = 'clothes/shoes03/shoes03.mhclo'

# 부품별 삼각형 목표(대원 한 명의 몸 + 머리 ≈ 5.7천. 장비·머리카락을 붙여도 1만 아래)
BUDGET = {'uniform': 2900, 'boot': 700, 'glove': 640, 'brow': 120}
# 남길 살: 머리·목(목 관절 6 cm 아래부터), 셔츠 앞섶(그 아래 25 cm까지, 가운데 10 cm 폭), 손(팔꿈치와 손목 사이 밖), 발(발목 13 cm 아래, 신발 색으로)
FOOT_Z, BOOT_TOP = 0.13, 0.16
# 바짓단 높이(m)와 그 위 신발 목을 발목 축 쪽으로 모으는 비율(맨 위에서 15%)
HEM_Z, BOOT_PINCH = 0.09, 0.15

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


def make_person(name, cfg):
    macro = TargetService.get_default_macro_info_dict()
    macro.update(cfg['macro'])
    macro['race'] = dict(cfg['race'])
    base = HumanService.create_human(macro_detail_dict=macro, feet_on_ground=True, scale=0.1)
    rig = HumanService.add_builtin_rig(base, 'default', import_weights=True)

    def add(path, kind='Clothes'):
        return HumanService.add_mhclo_asset(os.path.join(MH_DIR, path), base, asset_type=kind, subdiv_levels=0, material_type='NONE')
    objs = {'eyes': add(EYES, 'Eyes'), 'brows': add(cfg['brows'], 'Eyebrows'), 'uniform': add(CLOTHES), 'boot': add(BOOTS)}
    objs['skin'] = add(cfg['proxy'], 'Proxymeshes')   # 몸 대리 메시는 마지막에(먼저 넣으면 옷 맞추기가 실패한다)
    for k, o in objs.items():
        o.name = '%s_%s' % (name, k)
    return base, rig, objs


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


# ---------------- 만들기 ----------------

for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)

people = {}
for name, cfg in PEOPLE.items():
    base, rig, objs = make_person(name, cfg)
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
    people[name] = {'cfg': cfg, 'base': base, 'rig': rig, 'objs': objs, 'joints': joints, 'scale': s}
    print('PERSON %s scale %.4f' % (name, s))
RIG_BONES = set(b.name for b in people['Male']['rig'].data.bones)


def mirror_avg(vals, side):
    """두 사람·좌우를 평균한 관절(반대쪽 값은 거울로 옮겨 더한다)"""
    acc = Vector()
    for v, sd in vals:
        acc += v if sd == side else Vector((-v.x, v.y, v.z))
    return acc / len(vals)


def shared(bone):
    """공용 관절 = 남녀·좌우 평균(좌우 대칭)"""
    if bone.endswith('.L') or bone.endswith('.R'):
        side, stem = bone[-1], bone[:-2]
        vals = [(P['joints'][stem + '.' + sd], sd) for P in people.values() for sd in 'LR']
        return mirror_avg(vals, side)
    v = sum((P['joints'][bone] for P in people.values()), Vector()) / len(people)
    return Vector((0.0, v.y, v.z))


def hand_len(P, sd):
    return (P['joints']['finger3-1.' + sd] - P['joints']['wrist.' + sd]).length


HAND_LEN = sum(hand_len(P, sd) for P in people.values() for sd in 'LR') / 4
# 공용 팔 관절은 맞추기 전에 정한다(한 사람을 맞춘 뒤에 평균을 다시 내면 두 번째 사람의 목표가 달라진다)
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


# 남녀 머리를 같은 자리에 둔다(머리 장비·모자·머리카락 하나로 둘 다 맞게). 목은 위로 갈수록 많이 따라간다
HEAD_ANCHOR = {name: head_anchor(P) for name, P in people.items()}
HEAD_TARGET = sum(HEAD_ANCHOR.values(), Vector()) / len(HEAD_ANCHOR)
NECK_FOLLOW = {'neck01': 0.25, 'neck02': 0.5, 'neck03': 0.75}

# 팔·다리 맞추기: 어깨는 공용 자리 쪽으로 반만(남녀 어깨 폭 차이를 남긴다), 팔꿈치·손목은 공용 자리로, 손은 같은 크기로.
# 다리는 원본 관절(골반·무릎)과 원본 정강이 선 위의 발목으로.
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
        print('FIT %s.%s shoulder %.4f elbow %.4f wrist %.4f hand x%.3f | hip %.4f knee %.4f ankle %.4f' % (
            name, sd, (S2 - S).length, (E2 - E).length, (W2 - W).length, HAND_LEN / hand_len(P, sd), (H2 - H).length, (K2 - K).length, (A2 - A).length))
    c = HEAD_ANCHOR[name]
    head = scale_map(c, HEAD_TARGET, P['cfg']['head_scale'])
    for bn in RIG_BONES:
        if our_bone(bn) == 'Head':
            maps[bn] = head
    for bn, f in NECK_FOLLOW.items():
        maps[bn] = move_map((HEAD_TARGET - c) * f)
    print('FIT %s head move %s scale %.3f' % (name, tuple(round(x, 4) for x in HEAD_TARGET - c), P['cfg']['head_scale']))
    warp(P['objs'].values(), maps)
    # 관절도 같은 지도로 옮긴다(관절 = 그 뼈 머리 → 그 뼈와 부모의 지도를 반씩 섞지 않고 '그 뼈'의 지도를 쓴다)
    P['joints'] = {k: (maps[k][0] @ v + maps[k][1]) if k in maps else v.copy() for k, v in J.items()}

# 공용 뼈대(아바타 공간): 다리 쪽은 원본, 위쪽은 두 사람 평균
NEW = {k: list(v) for k, v in OLD.items()}
for ours, mh in JOINT_FROM.items():
    NEW[ours] = bl2av(shared(mh))

# ---------------- 부품 나누기·지우기·줄이기 ----------------


parts = []
heads = {}
for name, P in people.items():
    objs, cfg = P['objs'], P['cfg']
    skin = objs['skin']
    wr = abs(P['joints']['wrist.L'].x)
    el = abs(P['joints']['lowerarm01.L'].x)
    hand_x = (el + wr) / 2
    neck_z = P['joints']['neck01'].z
    cov = covered_skin(skin, [objs['uniform'], objs['boot']])
    keep = []
    for v, c in zip(skin.data.vertices, cov):
        x, z = abs(v.co.x), v.co.z
        if z < FOOT_Z:
            keep.append(True)            # 발: 신발 입구·발목을 메운다(신발 색 부품으로 옮긴다)
        elif x > hand_x or (z > neck_z - 0.06 and x < 0.13) or (z > neck_z - 0.31 and x < 0.05):
            keep.append(not c)           # 손·머리·목·셔츠 앞섶: 옷에 가리지 않은 곳만
        else:
            keep.append(False)           # 몸통·팔·다리: 옷을 뚫고 나온 살도 지운다
    keep_faces(skin, keep)
    hand = split_object(skin, lambda c, f: abs(c.x) > hand_x, name + '_glove')
    feet = split_object(skin, lambda c, f: c.z < 0.6, name + '_feet')
    # 신발 윗부분은 바지 속이다(바지를 뚫고 나온 곳이 보이지 않게 지운다). 발 살을 신발에 합친다
    bm = bmesh.new()
    bm.from_mesh(objs['boot'].data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > BOOT_TOP], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(objs['boot'].data)
    bm.free()
    with bpy.context.temp_override(active_object=objs['boot'], object=objs['boot'], selected_objects=[objs['boot'], feet],
                                   selected_editable_objects=[objs['boot'], feet]):
        bpy.ops.object.join()
    # 신발 목·발목 살이 바짓단 위로 뚫고 나오지 않게, 바짓단 높이부터 위쪽을 발목 축 쪽으로 조금 모은다
    boot = objs['boot']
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
    # 눈썹 띠를 가늘게(띠의 세로 가운데 선 쪽으로)
    brows = objs['brows']
    bins = {}
    for v in brows.data.vertices:
        bins.setdefault((v.co.x > 0, round(v.co.x / 0.004)), []).append(v)
    for vs in bins.values():
        mid = sum(v.co.z for v in vs) / len(vs)
        midy = sum(v.co.y for v in vs) / len(vs)
        for v in vs:
            v.co.z = mid + (v.co.z - mid) * cfg['brow_thick']
            v.co.y = midy + (v.co.y - midy) * cfg['brow_thick']
    brows.data.update()
    # 짧게 깎은 머리 자리: 눈 높이 기준 머리선보다 위(앞이마는 높고 뒤통수는 낮다). 귀는 머리선 아래라 빠진다
    eye = eye_line(P)
    hl = cfg['hairline']
    hc = Vector((0, eye.y + 0.075, 0))   # 머리 가운데(앞뒤)

    def is_scalp(c, f, eye=eye, hl=hl, hc=hc):
        if c.z < eye.z - 0.1:
            return False
        d = Vector((c.x, c.y - hc.y, 0))
        if d.length < 1e-6:
            return True
        ang = math.atan2(abs(d.x), -d.y)   # 0 = 앞, π/2 = 옆, π = 뒤. 앞쪽은 코사인으로 부드럽게
        if ang < math.pi / 2:
            h = hl['side'] + (hl['front'] - hl['side']) * math.cos(ang)
        else:
            # 뒤통수는 귀 뒤에서 빨리 내려와 목덜미에서 거의 수평(가운데만 뾰족하게 내려오지 않게)
            t = min(1.0, (ang - math.pi / 2) / (math.pi / 4))
            h = hl['side'] + (hl['back'] - hl['side']) * t * t * (3 - 2 * t)
        return c.z > eye.z + h
    scalp = split_object(skin, is_scalp, name + '_scalp')
    # 눈: 앞쪽 둥근 자리(홍채·동공)와 흰자
    eyes = objs['eyes']
    centers = {}
    for sd in (1, -1):
        vs = [v.co for v in eyes.data.vertices if v.co.x * sd > 0]
        centers[sd] = sum(vs, Vector()) / len(vs)

    def is_iris(c, f, centers=centers):
        e = centers[1 if c.x > 0 else -1]
        d = (c - e).normalized()
        return d.dot(Vector((0, -1, 0))) > math.cos(math.radians(32))
    iris = split_object(eyes, is_iris, name + '_iris')
    decimate(objs['uniform'], BUDGET['uniform'])
    decimate(objs['boot'], BUDGET['boot'])
    decimate(hand, BUDGET['glove'])
    decimate(objs['brows'], BUDGET['brow'])
    groups = [
        ('%s_Body' % name, '%s_Uniform' % name, 'uniform', objs['uniform']),
        ('%s_Body' % name, '%s_Boot' % name, 'boot', objs['boot']),
        ('%s_Body' % name, '%s_Hand' % name, 'glove', hand),
        ('%s_Head' % name, '%s_Skin' % name, 'skin', skin),
        ('%s_Head' % name, '%s_Scalp' % name, 'hair', scalp),
        ('%s_Head' % name, '%s_Brow' % name, 'brow', objs['brows']),
        ('%s_Head' % name, '%s_Eye' % name, 'eye', iris),
        ('%s_Head' % name, '%s_Sclera' % name, 'sclera', eyes),
    ]
    for mesh, mat, slot, o in groups:
        triangulate(o)
        parts.append((mesh, mat, slot, o))
    # 머리 치수(아바타 공간): 모자·머리카락·장비를 맞출 때 쓴다
    hv = [v.co for o in (skin, scalp) for v in o.data.vertices if v.co.z > eye.z - 0.16]
    top = max(v.z for v in hv)
    chin = min(v.z for v in hv if abs(v.x) < 0.02 and v.y < eye.y + 0.02)
    cranium = [v for v in hv if v.z > eye.z]
    heads[name] = {
        'eye': bl2av(eye), 'crown': top, 'chin': chin, 'center': bl2av(Vector((0, (min(v.y for v in cranium) + max(v.y for v in cranium)) / 2, (top + chin) / 2))),
        'width': max(v.x for v in cranium) - min(v.x for v in cranium),
        'front': -max(-v.y for v in hv), 'back': max(v.y for v in cranium),
    }
    print('HEAD %s %s' % (name, json.dumps({k: (round(v, 4) if isinstance(v, float) else [round(x, 4) for x in v]) for k, v in heads[name].items()})))

# ---------------- 쓰기 ----------------


def export(mesh, mat, slot, o):
    me = o.data
    names = {g.index: g.name for g in o.vertex_groups}
    pos, nor, jn, wt = [], [], [], []
    for v in me.vertices:
        pos += bl2av(v.co)
        n = v.normal
        nor += [-n.x, n.z, n.y]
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
        jn += [b for b, _ in top]
        wt += [round(x / tot, 5) for _, x in top]
    idx = [i for p in me.polygons for i in p.vertices]
    return {'mesh': mesh, 'material': mat, 'slot': slot, 'position': [round(x, 6) for x in pos], 'normal': [round(x, 4) for x in nor],
            'joints': jn, 'weights': wt, 'indices': idx}


out = {'joints': NEW, 'heads': heads, 'parts': [export(*p) for p in parts]}
for p in out['parts']:
    print('PART %-12s %-16s %-8s verts %5d tris %5d' % (p['mesh'], p['material'], p['slot'], len(p['position']) // 3, len(p['indices']) // 3))
for name in people:
    print('TOTAL %s %d tris' % (name, sum(len(p['indices']) // 3 for p in out['parts'] if p['mesh'].startswith(name + '_'))))
os.makedirs(WORK, exist_ok=True)
with open(os.path.join(WORK, 'humans.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, separators=(',', ':'))
if SAVE_BLEND:
    for P in people.values():
        for ob in (P['base'], P['rig']):
            ob.hide_render = True
            ob.hide_set(True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'humans.blend'))
print('WROTE', os.path.join(WORK, 'humans.json'))
