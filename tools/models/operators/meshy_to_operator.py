# Date: 05DEC2026
# Author: Minkyu Jung
# Purpose: 이미지→3D 서비스로 만든 사람 모형(뼈대 없는 고해상도 GLB 한 덩어리)을 대원 한 명의 게임 몸으로 바꾼다.
#          operators.glb와 같은 62관절 뼈대(이름·쉬는 자세 그대로)에 붙여 engine/gait.js가 손대지 않고 움직이게 한다.
#
#   blender -b -P tools/models/operators/meshy_to_operator.py -- <원본.glb> <operators.glb> <출력.glb> [옵션]
#     예: blender -b -P tools/models/operators/meshy_to_operator.py -- E:/ai-folder/_cache/meshy/aria_v3.glb
#             assets/models/operators/operators.glb assets/models/operators/meshy/av_idol_f.glb --work E:/ai-folder/_tmp/meshy-work
#   옵션: --body Female|Male(무게를 받을 MakeHuman 몸, 기본 Female) --face FI(얼굴 부품) --tris 26000(목표 삼각형)
#         --tex 2048(색 무늬 한 변) --ntex 1024(법선 무늬 한 변, 0이면 굽지 않음) --top 1.84(정수리·머리카락 꼭대기 높이, m)
#         --quality 92(webp 품질) --work <폴더>(중간 그림·확인용 .blend) --preview(--work에 쉬는 자세 앞·옆·뒤 그림)
#         --arm-x 0.23(이보다 바깥 정점을 팔로 본다, m) --arm-r 0.065(팔 굵기 반지름, m) --face-uv 2.2(얼굴 UV 확대 배율)
#         --hair-gap 0.025(몸 겉면에서 이만큼 뜬 머리·어깨 높이 정점을 머리카락으로 본다, m)
#   원본: 뼈대 없는 사람 한 명(정면 -Y로 불러와지는 A자·T자 자세, 텍스처 있는 GLB). 출력은 같은 뼈대 GLB(무늬 webp, 2~3 MB)
#   2~4분 걸린다(CPU만 쓴다: 색·법선 굽기는 Cycles CPU).
#
# 순서
#   1. 원본을 MakeHuman 몸과 같은 크기·방향으로 맞춘다(정면 -Y, 발바닥 = 몸 발바닥 높이, 키 = --top, 골반 깊이를 몸에 맞춘다).
#   2. 뼈대 자세를 원본에 맞춘다: 몸통 밖 팔 정점의 위팔·아래팔 축(주성분)으로 어깨 자리와 두 마디 방향을 정한다(A자·T자 모두).
#   3. 원본을 고르게 줄인다(얼굴 선명도는 무늬로 낸다).
#   4. 맞춘 자세의 MakeHuman 몸에서 가장 가까운 면의 뼈 무게를 옮긴다. 머리카락(어둡고 머리·등 쪽)은 머리·목·가슴 뼈만 받는다.
#      무게를 고르게 하고 정점마다 큰 넷만 남긴다. 그 무게로 부위를 갈라 새 UV를 펴고(얼굴 조각은 크게) 원본 무늬에서 색·법선을 굽는다(흐리지 않게).
#   5. 맞춘 자세를 되돌려(정점마다 섞은 뼈 행렬의 역) T자 쉬는 자세의 몸을 얻고, 뼈대와 함께 GLB로 쓴다(무늬는 webp).
# 좌표: Blender = 앞 -Y, 위 +Z, 왼쪽 +X(m). operators.glb를 불러온 그대로의 월드 좌표다(게임은 operator-model.js가 같은 M을 곱한다).
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc

ARGV = sys.argv[sys.argv.index('--') + 1:]
if len(ARGV) < 3:
    raise SystemExit('사용법: blender -b -P meshy_to_operator.py -- <원본.glb> <operators.glb> <출력.glb> [옵션]')
SRC_GLB, OPS_GLB, OUT_GLB = (os.path.abspath(p) for p in ARGV[:3])


def opt(name, default, kind=str):
    return kind(ARGV[ARGV.index(name) + 1]) if name in ARGV else default


BODY = opt('--body', 'Female')
FACE = opt('--face', 'FI')
TRIS = opt('--tris', 26000, int)
TEX = opt('--tex', 2048, int)
NTEX = opt('--ntex', 1024, int)
TOP = opt('--top', 1.84, float)
QUALITY = opt("--quality", 92, int)
WORK = opt('--work', os.path.join(os.path.dirname(OUT_GLB), '_work'))
os.makedirs(WORK, exist_ok=True)
T0 = time.time()


def log(*a):
    print('[meshy %5.1fs]' % (time.time() - T0), *a, flush=True)


SIDES = ('L', 'R')
FINGERS = [f + str(i) for f in ('Index', 'Middle', 'Ring', 'Pinky') for i in (1, 2, 3, 4)] + ['Thumb1', 'Thumb2', 'Thumb3']
HAIR_BONES = ('Head', 'Neck', 'Chest', 'Torso')

# ---------------- 1. 불러오기 ----------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=OPS_GLB)
ARM = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
# 불러온 동작(Idle 등)이 자세를 덮어쓰지 않게 지운다. 뼈대는 쉬는 T자 자세에서 시작한다
ARM.animation_data_clear()
for act in list(bpy.data.actions):
    bpy.data.actions.remove(act)
for pb in ARM.pose.bones:
    pb.matrix_basis = Matrix()
SRC_NAMES = (BODY + '_Body', FACE + '_Head')
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name not in SRC_NAMES:
        bpy.data.objects.remove(o, do_unlink=True)
SRC = [bpy.data.objects[n] for n in SRC_NAMES]
A = ARM.matrix_world.copy()
BONES = ARM.data.bones


def joint(name):
    return A @ BONES[name].head_local


# 무게 원본(MakeHuman 몸·얼굴): 월드 정점, 면, 정점마다 {뼈: 무게}
src_v, src_w, src_f = [], [], []
for o in SRC:
    names = [g.name for g in o.vertex_groups]
    base = len(src_v)
    for v in o.data.vertices:
        src_v.append(o.matrix_world @ v.co)
        w = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-4 and names[g.group] in BONES}
        s = sum(w.values()) or 1
        src_w.append({k: x / s for k, x in w.items()})
    for p in o.data.polygons:
        src_f.append([base + i for i in p.vertices])
floor = min(v.z for v in src_v)
log('무게 원본 정점', len(src_v), '면', len(src_f), '바닥', round(floor, 3))

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)
new = [o for o in bpy.data.objects if o not in before]
meshes = [o for o in new if o.type == 'MESH']
for o in new:
    if o.type != 'MESH':
        bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
HIGH = bpy.context.view_layer.objects.active
HIGH.name = 'High'
HIGH.parent = None
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = HIGH.data
# 원본은 UV 조각 경계마다 정점이 갈라져 수천 덩어리다. 같은 자리 정점을 붙여야 고르게 줄고 새 UV 조각도 커진다(UV는 면 모서리마다 남는다)
bm = bmesh.new()
bm.from_mesh(me)
n0 = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
log('같은 자리 정점 붙이기', n0, '→', len(bm.verts))
bm.to_mesh(me)
bm.free()
nv = len(me.vertices)
co = np.empty(nv * 3, np.float32)
me.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)
log('원본 정점', nv, '면', len(me.polygons))

# 크기·자리: 키를 맞추고 발바닥을 몸 바닥에, 두 발 좌우 폭의 가운데를 x 0에(안테나·권총집 같은 한쪽 장비에 끌리지 않게), 골반 높이 띠(몸 가운데 기둥)의 앞뒤 가운데를 몸과 같게
zmin, zmax = co[:, 2].min(), co[:, 2].max()
s = (TOP - floor) / (zmax - zmin)
co = (co - np.array([0, 0, zmin])) * s + np.array([0, 0, floor])
feet = co[:, 2] < floor + 0.12
fx = co[feet, 0]
dx = -float((np.percentile(fx, 2) + np.percentile(fx, 98)) / 2)
band = (co[:, 2] > 0.85) & (co[:, 2] < 1.0) & (np.abs(co[:, 0] + dx) < 0.15)
src_band = np.array([v.y for v in src_v if 0.85 < v.z < 1.0 and abs(v.x) < 0.15])


def mid(y):
    # 앞뒤 폭(5~95%)의 가운데: 정점이 몰린 벨트·주머니에 끌리지 않는다
    lo, hi = np.percentile(y, [5, 95])
    return float(lo + hi) / 2


dy = mid(src_band) - mid(co[band, 1])
co += np.array([dx, dy, 0])
me.vertices.foreach_set('co', co.ravel())
me.update()
log('크기 %.4f배, 옮김 x %.3f y %.3f' % (s, dx, dy))

# ---------------- 2. 팔 자세 맞추기 ----------------
# 몸통 바깥(|x| > ARM_X)에 있는 원본 정점을 팔로 보고, 위팔·아래팔 구간마다 주성분 축을 잰다.
# 위팔 뼈는 어깨 관절을 위팔 축 위 가장 가까운 점으로 옮기고 축 방향으로 돌린다. 아래팔은 팔꿈치에서 아래팔 축 방향으로 돌린다.
ARM_X = opt('--arm-x', 0.23, float)


def axis_of(P, c=None, d=None, r=0.065):
    """점 무리의 주성분 축(가운데, 방향). 축이 주어지면 그 축에서 r(팔이 굵으면 축까지 거리 중앙값의 1.4배, 13 cm까지) 안의 점만 쓰며
    세 번 다시 잰다(몸통 겉면·어깨 살을 빼려고). 점이 모자라면 주어진 축을 그대로 돌려준다"""
    if len(P) < 50:
        if c is None:
            raise SystemExit('팔 정점을 찾지 못했다: --arm-x를 줄이거나 원본이 A자·T자 자세인지 본다')
        return c, d
    for _ in range(3 if c is not None else 1):
        Q = P
        if c is not None:
            off = P - np.array(c)
            along = off @ np.array(d)
            dist = np.linalg.norm(off - np.outer(along, np.array(d)), axis=1)
            Q = P[dist < min(0.13, max(r, 1.4 * float(np.median(dist))))]
            if len(Q) < 50:
                Q = P
        m = Q.mean(axis=0)
        _u, _s, vt = np.linalg.svd(Q - m, full_matrices=False)
        nd = Vector(vt[0]).normalized()
        if d is not None and nd.dot(d) < 0:
            nd = -nd
        c, d = Vector(m), nd
    return c, d


def near_on_line(p, c, d):
    return c + d * (p - c).dot(d)


def clamp_dir(d, ref, max_deg):
    """d가 ref에서 max_deg보다 많이 벗어나면 ref 쪽으로 당긴다(헐렁한 소매·완장에 끌린 축이 팔을 엉뚱하게 꺾지 않게)"""
    ang = math.degrees(d.angle(ref))
    if ang <= max_deg:
        return d
    return ref.slerp(d, max_deg / ang).normalized()


def turn(a, b, pivot):
    """a 방향을 b 방향으로 가장 짧게 돌리는 pivot 기준 4×4"""
    R = a.normalized().rotation_difference(b.normalized()).to_matrix().to_4x4()
    return Matrix.Translation(pivot) @ R @ Matrix.Translation(-pivot)


ARM_AXIS = {}   # 팔 쪽 → (맞춘 어깨, 맞춘 팔꿈치)
POSE = {}   # 뼈 이름 → 월드 4×4(쉬는 자세 → 맞춘 자세)
for sd in SIDES:
    sg = 1 if sd == 'L' else -1   # 왼팔 = +X
    up, lo_, wr = 'UpperArm.' + sd, 'LowerArm.' + sd, 'Wrist.' + sd
    J, E, Wj = joint(up), joint(lo_), joint(wr)
    Lu, Lf = (E - J).length, (Wj - E).length
    P = co[(co[:, 0] * sg > ARM_X) & (co[:, 2] > 0.5) & (co[:, 2] < J.z + 0.1)]
    c0, d0 = axis_of(P)
    if d0.dot(Vector((sg, 0, -1))) < 0:
        d0 = -d0
    c0, d0 = axis_of(P, c0, d0, 0.08)
    J1 = near_on_line(J, c0, d0)
    S = (P - np.array(J1)) @ np.array(d0)
    cu, du = axis_of(P[(S > 0.06) & (S < Lu - 0.03)], c0, d0)
    du = clamp_dir(du, d0, 25)
    J1 = near_on_line(J, cu, du)
    T1 = turn(E - J, du, J1) @ Matrix.Translation(J1 - J)
    E1 = T1 @ E
    S = (P - np.array(E1)) @ np.array(du)
    cl, dl = axis_of(P[(S > 0.03) & (S < Lf - 0.03)], E1 + du * (Lf / 2), du)
    dl = clamp_dir(dl, du, 35)
    T2 = turn(T1.to_3x3() @ (Wj - E), dl, E1) @ T1
    POSE[up], POSE[lo_] = T1, T2
    ARM_AXIS[sd] = (J1, E1)
    deg = lambda d: math.degrees(math.asin(max(-1, min(1, -d.z))))
    log('팔 %s: 어깨 %s→%s, 위팔 아래로 %.1f° 앞으로 %.1f°, 아래팔 아래로 %.1f° 앞으로 %.1f° (정점 %d)'
        % (sd, tuple(round(x, 3) for x in J), tuple(round(x, 3) for x in J1), deg(du), math.degrees(math.asin(-du.y)),
           deg(dl), math.degrees(math.asin(-dl.y)), len(P)))

# 자세를 뼈대에 넣는다(부모 먼저). 위팔에 넣은 월드 변환은 아래팔·손으로 이어지므로 아래팔은 자기 몫 전체(T2 T1)를 넣는다
bpy.context.view_layer.objects.active = ARM
for pb in ARM.pose.bones:
    pb.matrix_basis = Matrix()
bpy.context.view_layer.update()
for sd in SIDES:
    for n in ('UpperArm.' + sd, 'LowerArm.' + sd):
        pb = ARM.pose.bones[n]
        pb.matrix = A.inverted() @ POSE[n] @ A @ pb.bone.matrix_local
        bpy.context.view_layer.update()


def skin_mats():
    """뼈마다 월드 스키닝 행렬(쉬는 자세 → 지금 자세)"""
    Ai = A.inverted()
    return {pb.name: A @ pb.matrix @ pb.bone.matrix_local.inverted() @ Ai for pb in ARM.pose.bones}


SK = skin_mats()


def blend(w):
    M = Matrix(((0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0)))
    for b, x in w.items():
        M = M + SK[b] * x
    return M


posed_src = [blend(w) @ v for v, w in zip(src_v, src_w)]
POSED_BVH = BVHTree.FromPolygons(posed_src, src_f)

# ---------------- 3. 줄이기·머리카락 찾기 ----------------
NECK_Z = joint('Neck').z
LOW = HIGH.copy()
LOW.data = HIGH.data.copy()
LOW.name = 'WholeBody'  # 뼈 이름(Body)과 겹치면 three가 뼈 이름에 _1을 붙인다
LOW.data.name = 'WholeBody'
bpy.context.collection.objects.link(LOW)
dec = LOW.modifiers.new('dec', 'DECIMATE')
dec.ratio = TRIS / len(HIGH.data.polygons)
dec.use_collapse_triangulate = True
bpy.ops.object.select_all(action='DESELECT')
LOW.select_set(True)
bpy.context.view_layer.objects.active = LOW
bpy.ops.object.modifier_apply(modifier='dec')
lme = LOW.data
log('줄인 삼각형', len(lme.polygons))

# 머리카락 찾기: 머리·어깨 높이의 몸 기둥 안쪽에서 원본 무늬가 아주 어둡거나(검은 머리) 맞춘 몸 겉면에서 HAIR_GAP 넘게 뜬 곳(밝은 머리).
# 조끼·깃처럼 뜬 옷도 함께 잡히지만 그것도 팔이 아니라 등뼈·머리를 따라야 하므로 같다
old_uv = lme.uv_layers.active
OLD_UV = old_uv.name
color_img = None
for n in HIGH.data.materials[0].node_tree.nodes:
    if n.type == 'TEX_IMAGE' and n.outputs[0].links and n.outputs[0].links[0].to_socket.name == 'Base Color':
        color_img = n.image
W, H = color_img.size
px = np.empty(W * H * 4, np.float32)
color_img.pixels.foreach_get(px)
px = px.reshape(H, W, 4)
dark = np.zeros(len(lme.vertices))
cnt = np.zeros(len(lme.vertices))
for poly in lme.polygons:
    for li in poly.loop_indices:
        u, v = old_uv.data[li].uv
        c = px[min(H - 1, max(0, int(v * H))), int(u * W) % W]
        vi = lme.loops[li].vertex_index
        dark[vi] += max(c[0], c[1], c[2])
        cnt[vi] += 1
dark /= np.maximum(cnt, 1)
SHOULDER_Z = joint('UpperArm.L').z
HAIR_GAP = opt('--hair-gap', 0.025, float)
FACE_Y = joint('Head').y - 0.04   # 이보다 앞(-Y)·목 위는 얼굴(코·입술이 뜬 것을 머리카락으로 보지 않게)


def hairy(i, v):
    if v.co.z < SHOULDER_Z - 0.35 or abs(v.co.x) > 0.2:
        return False
    if dark[i] < 0.075:
        return True
    return not (v.co.z > NECK_Z and v.co.y < FACE_Y) and POSED_BVH.find_nearest(v.co)[3] > HAIR_GAP


hair = [hairy(i, v) for i, v in enumerate(lme.vertices)]
# 이웃 다수결로 얼룩을 지운다
nbr = [[] for _ in lme.vertices]
for e in lme.edges:
    a, b = e.vertices
    nbr[a].append(b)
    nbr[b].append(a)
for _ in range(3):
    hair = [(sum(hair[j] for j in nbr[i]) + hair[i]) * 2 > len(nbr[i]) + 1 for i in range(len(hair))]
log('머리카락 정점', sum(hair), '/', len(hair))

# ---------------- 4. 뼈 무게 옮기기 → 새 UV·굽기 ----------------
wts = []
for i, v in enumerate(lme.vertices):
    loc, _n, fi, _d = POSED_BVH.find_nearest(v.co)
    vs = src_f[fi]
    bw = poly_3d_calc([posed_src[k] for k in vs], loc)
    acc = {}
    for k, b in zip(vs, bw):
        for bone, x in src_w[k].items():
            acc[bone] = acc.get(bone, 0) + x * b
    wts.append(acc)

# 팔과 몸통 가르기: 맞춘 위팔 축(어깨→팔꿈치)에서 ARM_R 안이면 팔 정점이라 팔 사슬·어깨 뼈만 받는다.
# 팔이 아니면서 어깨 관절보다 안쪽·겨드랑이 아래(몸통 기둥)면 팔 사슬 무게를 버린다(팔을 들 때 옆구리 살이 날개처럼 끌려 나오지 않게)
ARM_CHAIN = {'UpperArm', 'LowerArm', 'Wrist', 'Index', 'Middle', 'Ring', 'Pinky', 'Thumb'}
ARM_R = opt('--arm-r', 0.065, float)
JX = joint('UpperArm.L').x


def kind(b):
    return b.split('.')[0].rstrip('0123456789')


for i, v in enumerate(lme.vertices):
    p = v.co
    sd = 'L' if p.x > 0 else 'R'
    J1, E1 = ARM_AXIS[sd]
    ax = E1 - J1
    t = (p - J1).dot(ax) / ax.length_squared
    on_arm = 0.08 < t and (p - (J1 + ax * min(t, 1.0))).length < ARM_R
    w = wts[i]
    if on_arm and not hair[i]:
        w2 = {b: x for b, x in w.items() if kind(b) in ARM_CHAIN or kind(b) == 'Shoulder'}
        wts[i] = w2 if sum(w2.values()) > 0.2 else {'UpperArm.' + sd: 1.0}
    elif abs(p.x) < JX and p.z < SHOULDER_Z - 0.04:
        w2 = {b: x for b, x in w.items() if kind(b) not in ARM_CHAIN}
        wts[i] = w2 if sum(w2.values()) > 1e-3 else {'Chest': 1.0}

# 머리카락: 머리·목·가슴 뼈만(팔·어깨 무게를 버린다). 남는 무게가 거의 없으면 높이로 나눈다
HEAD_Z = joint('Head').z
for i, v in enumerate(lme.vertices):
    if not hair[i]:
        continue
    w = {b: x for b, x in wts[i].items() if b.split('.')[0] in HAIR_BONES}
    if sum(w.values()) < 0.3:
        z = v.co.z
        t = min(1, max(0, (z - (NECK_Z - 0.06)) / (HEAD_Z - NECK_Z + 0.06)))
        w = {'Head': t, 'Chest': 1 - t} if t > 0 else {'Chest': 1.0}
    wts[i] = w


def normalize(w, n=4):
    top = sorted(w.items(), key=lambda kv: -kv[1])[:n]
    s = sum(x for _, x in top) or 1
    return {b: x / s for b, x in top if x / s > 1e-3}


# 고르게: 이웃 평균 쪽으로(머리카락은 더 많이, 머리카락 ↔ 몸 사이 경계는 섞지 않는다)
wts = [normalize(w, 6) for w in wts]
for it in range(8):
    nxt = []
    for i, w in enumerate(wts):
        if not hair[i] and it >= 2:
            nxt.append(w)
            continue
        acc = dict((b, x * 0.5) for b, x in w.items())
        ns = [j for j in nbr[i] if hair[j] == hair[i]]
        for j in ns:
            for b, x in wts[j].items():
                acc[b] = acc.get(b, 0) + 0.5 * x / len(ns)
        if not ns:
            acc = w
        nxt.append(normalize(acc, 6))
    wts = nxt
wts = [normalize(w, 4) for w in wts]

# 새 UV: 몸 부위(가장 큰 뼈 무게: 머리·머리카락·몸통·위팔·아래팔·손·넓적다리·정강이·발, 좌우) × 법선이 향한 쪽(±x·±y·±z)으로
# 조각을 나눠 솔기를 긋고, 조각마다 등각(LSCM)으로 편다. 조각이 거의 높이 지도 꼴이라 겹치지 않고, 조각 수가 적어 무늬 칸을 덜 버린다.
# 얼굴(머리 앞쪽) 조각은 같은 넓이에 FACE_UV배 칸을 받게 키운 뒤 한 장에 담는다
FACE_UV = opt('--face-uv', 2.2, float)
PART = {'Head': 'head', 'Neck': 'head', 'UpperArm': 'uarm', 'LowerArm': 'farm', 'Wrist': 'hand', 'Index': 'hand', 'Middle': 'hand',
        'Ring': 'hand', 'Pinky': 'hand', 'Thumb': 'hand', 'UpperLeg': 'thigh', 'LowerLeg': 'shin', 'Foot': 'foot'}


def vpart(i):
    if hair[i]:
        return 'hair'
    b = max(wts[i], key=wts[i].get) if wts[i] else 'Chest'
    return PART.get(kind(b), 'torso') + ('.' + b.split('.')[1] if '.' in b and PART.get(kind(b)) else '')


vp = [vpart(i) for i in range(len(lme.vertices))]
AXES = ('+x', '-x', '+y', '-y', '+z', '-z')


def facing(n):
    a = max(range(3), key=lambda k: abs(n[k]))
    return AXES[a * 2 + (0 if n[a] > 0 else 1)]


fparts = []
for f in lme.polygons:
    ps = [vp[v] for v in f.vertices]
    fparts.append(max(set(ps), key=ps.count))
lab = [fparts[f.index] + facing(f.normal) for f in lme.polygons]
fnbr = [[] for _ in lme.polygons]
edge_faces = {}
for f in lme.polygons:
    for ek in f.edge_keys:
        edge_faces.setdefault(ek, []).append(f.index)
for fs in edge_faces.values():
    if len(fs) == 2:
        fnbr[fs[0]].append(fs[1])
        fnbr[fs[1]].append(fs[0])
# 같은 부위 안에서 향한 쪽 꼬리표를 이웃 다수결로 고른다(들쭉날쭉한 솔기·작은 조각을 줄인다)
for _ in range(6):
    nxt = []
    for i, l in enumerate(lab):
        votes = {l: 1.5}
        for j in fnbr[i]:
            if fparts[j] == fparts[i]:
                votes[lab[j]] = votes.get(lab[j], 0) + 1
        nxt.append(max(votes, key=votes.get))
    lab = nxt
for e in lme.edges:
    fs = edge_faces.get(tuple(sorted(e.vertices)), [])
    e.use_seam = len(fs) != 2 or lab[fs[0]] != lab[fs[1]]
uvl = lme.uv_layers.new(name='bake')
lme.uv_layers.active = uvl
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.unwrap(method='CONFORMAL', margin=0.002)
bpy.ops.uv.average_islands_scale()
bm = bmesh.from_edit_mesh(lme)
bm.faces.ensure_lookup_table()
uvb = bm.loops.layers.uv['bake']
# 얼굴 조각: 머리 부위의 앞쪽(-y) 꼬리표. 이어진 덩어리마다 가운데 기준으로 키운다
seen = set()
nface = 0
for f0 in range(len(lab)):
    if f0 in seen or lab[f0] != 'head-y':
        continue
    comp, stack = [], [f0]
    seen.add(f0)
    while stack:
        i = stack.pop()
        comp.append(i)
        for j in fnbr[i]:
            if j not in seen and lab[j] == 'head-y':
                seen.add(j)
                stack.append(j)
    loops = [l for i in comp for l in bm.faces[i].loops]
    c = sum((l[uvb].uv for l in loops), Vector((0, 0))) / len(loops)
    for l in loops:
        l[uvb].uv = c + (l[uvb].uv - c) * FACE_UV
    nface += 1
bmesh.update_edit_mesh(lme)
try:
    bpy.ops.uv.pack_islands(rotate=True, margin=0.002, scale=True)
except TypeError:
    bpy.ops.uv.pack_islands(rotate=True, margin=0.002)
bpy.ops.object.mode_set(mode='OBJECT')
lme.uv_layers.remove(lme.uv_layers[OLD_UV])
lme.uv_layers.active = lme.uv_layers['bake']
for e in lme.edges:
    e.use_seam = False
log('UV 꼬리표 %d가지, 얼굴 조각 %d개 펴기 끝' % (len(set(lab)), nface))

for p in lme.polygons:
    p.use_smooth = True

# 굽기(Cycles CPU, 원본 → 줄인 몸)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 1
sc.render.bake.use_selected_to_active = True
sc.render.bake.cage_extrusion = 0.012
sc.render.bake.max_ray_distance = 0.04
sc.render.bake.margin = 12
mat = bpy.data.materials.new('WholeBody')
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes['Principled BSDF']
bsdf.inputs['Roughness'].default_value = 0.62
bsdf.inputs['Metallic'].default_value = 0.0
lme.materials.clear()
lme.materials.append(mat)


def bake(bake_type, size, name, non_color):
    img = bpy.data.images.new(name, size, size, alpha=False)
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    node = nt.nodes.new('ShaderNodeTexImage')
    node.image = img
    nt.nodes.active = node
    bpy.ops.object.select_all(action='DESELECT')
    HIGH.select_set(True)
    LOW.select_set(True)
    bpy.context.view_layer.objects.active = LOW
    if bake_type == 'DIFFUSE':
        sc.render.bake.use_pass_direct = False
        sc.render.bake.use_pass_indirect = False
        sc.render.bake.use_pass_color = True
    bpy.ops.object.bake(type=bake_type)
    img.filepath_raw = os.path.join(WORK, name + '.png')
    img.file_format = 'PNG'
    img.save()
    log("굽기", bake_type, size, '→', img.filepath_raw)
    return node


col_node = bake('DIFFUSE', TEX, 'body_color', False)
nt.links.new(col_node.outputs['Color'], bsdf.inputs['Base Color'])
if NTEX > 0:
    nrm_node = bake('NORMAL', NTEX, 'body_normal', True)
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(nrm_node.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
bpy.data.objects.remove(HIGH, do_unlink=True)

# ---------------- 5. 자세 되돌리기 → T자 쉬는 자세 ----------------
for i, v in enumerate(lme.vertices):
    v.co = blend(wts[i]).inverted_safe() @ v.co
lme.update()
for g in list(LOW.vertex_groups):
    LOW.vertex_groups.remove(g)
groups = {}
for i, w in enumerate(wts):
    for b, x in w.items():
        if b not in groups:
            groups[b] = LOW.vertex_groups.new(name=b)
        groups[b].add([i], x, 'REPLACE')
for pb in ARM.pose.bones:
    pb.matrix_basis = Matrix()
bpy.context.view_layer.update()
for o in SRC:
    bpy.data.objects.remove(o, do_unlink=True)
mw = LOW.matrix_world.copy()
LOW.parent = ARM
LOW.matrix_parent_inverse = ARM.matrix_world.inverted()
LOW.matrix_world = mw
mod = LOW.modifiers.new('Armature', 'ARMATURE')
mod.object = ARM
bpy.context.view_layer.update()
zs = [v.co.z for v in lme.vertices]
log('쉬는 자세 몸: 높이 %.3f..%.3f, 정점 %d, 삼각형 %d' % (min(zs), max(zs), len(lme.vertices), len(lme.polygons)))

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'meshy_operator.blend'))
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
LOW.select_set(True)
ARM.select_set(True)
kw = dict(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
          export_morph=False, export_yup=True, export_apply=False, export_image_format='WEBP',
          export_image_quality=QUALITY, export_all_influences=False, export_extras=False, export_cameras=False, export_lights=False)
try:
    bpy.ops.export_scene.gltf(**kw)
except TypeError as err:
    log('내보내기 옵션 다시:', err)
    kw.pop('export_image_quality', None)
    bpy.ops.export_scene.gltf(**kw)
log('씀', OUT_GLB, '%.2f MB' % (os.path.getsize(OUT_GLB) / 1e6))

# ---------------- 확인 그림(--work 폴더, 쉬는 T자 자세 앞·옆) ----------------
if '--preview' in ARGV:
    sc.cycles.samples = 12
    sc.render.resolution_x, sc.render.resolution_y = 900, 700
    world = bpy.data.worlds.new('w')
    sc.world = world
    world.color = (0.5, 0.5, 0.52)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 2.1
    sc.collection.objects.link(cam)
    sc.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    sc.collection.objects.link(sun)
    for tag, d in (('front', Vector((0, -1, 0))), ('side', Vector((1, 0, 0))), ('back', Vector((0, 1, 0)))):
        cam.location = Vector((0, 0, 0.92)) + d * 4
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(WORK, 'rest_' + tag + '.png')
        bpy.ops.render.render(write_still=True)
    log('확인 그림', WORK)
