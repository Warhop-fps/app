# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 무기 1인칭 모형을 Blender에서 코드로 만드는 공용 도구. 옆모습 윤곽 밀어내기, 원통·구멍 뚫기, 모서리 깎기,
#          마감(도장·폴리머·강철·고무) 재질, 닳은 모서리·홈 그늘·미세 질감 굽기, glb 내보내기를 담는다.
#          무기 하나의 스크립트(예: ar_std.py)가 이 파일을 불러 모양만 적는다. 실행 방법은 tools/models/weapons/README.md.
#
# 좌표: 게임(three.js)의 모형 좌표로 적는다. 원점 = 손잡이 근처, -z = 총구, +y = 위, +x = 오른쪽, 단위 m.
#       Blender 안에서는 (x, -z, y)로 바뀌고, glb로 내보낼 때 다시 게임 좌표로 돌아온다.
#       그래서 js/weapons/viewmodel.js의 같은 무기 빌더가 쓰는 손 위치·조준 높이·반동 값을 그대로 쓸 수 있다.

import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector


def T(x, y, z):
    """게임 좌표 → Blender 좌표"""
    return Vector((x, -z, y))


# ── 장면 ─────────────────────────────────────────────────────────

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = False
    world = bpy.data.worlds.new('w')
    sc.world = world
    return sc


def _link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj


def mesh_obj(name, bm, mat):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    _link(ob)
    if mat is not None:
        ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def bevel(ob, width=0.0012, segments=3, angle=35, harden=True):
    """모서리를 둥글게 깎고 면이 평평하게 보이도록 법선을 고친다(실제 가공품의 모따기)"""
    if width > 0:
        m = ob.modifiers.new('bevel', 'BEVEL')
        m.width = width
        m.segments = segments
        m.limit_method = 'ANGLE'
        m.angle_limit = math.radians(angle)
        m.harden_normals = harden
        m.miter_outer = 'MITER_ARC'
    w = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
    w.keep_sharp = True
    w.weight = 100
    return ob


def apply_mods(ob):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


# ── 기본 도형 ────────────────────────────────────────────────────

def profile(name, pts, width, mat, x=0.0, bev=0.0012, holes=(), seg=2, angle=35):
    """옆모습 윤곽 [(z, y), ...]을 x 방향으로 width만큼 밀어낸 판. holes는 같은 형식의 구멍 윤곽(관통)"""
    bm = bmesh.new()
    vs = [bm.verts.new(T(x - width / 2, y, z)) for (z, y) in pts]
    f = bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=[f])
    if f.normal.x > 0:
        f.normal_flip()
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [g for g in ext['geom'] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=Vector((width, 0, 0)), verts=nv)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ob = mesh_obj(name, bm, mat)
    for i, h in enumerate(holes):
        cutter = profile(f'{name}_h{i}', h, width * 3, None, x=x, bev=0)
        boolean(ob, cutter)
    return bevel(ob, bev, seg, angle)


def box(name, size, center, mat, bev=0.001, seg=2):
    """size = (x, y, z) 게임 좌표 크기, center = 게임 좌표 중심"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    bmesh.ops.scale(bm, vec=Vector((sx, sz, sy)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=T(*center), verts=bm.verts)
    return bevel(mesh_obj(name, bm, mat), bev, seg)


def cyl(name, r, length, center, mat, axis='z', seg=16, r2=None, bev=0.0008, caps=True):
    """원통. axis = 게임 좌표의 축('x'|'y'|'z'). r2를 주면 끝이 좁아지는 원뿔대(r = 뒤쪽/+축 반지름)"""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r2 if r2 is not None else r, radius2=r, depth=length)
    # create_cone은 Blender z축. 게임 축으로 돌린다
    if axis == 'z':      # 게임 z = Blender -y
        rot = Matrix.Rotation(math.radians(90), 4, 'X')
    elif axis == 'x':
        rot = Matrix.Rotation(math.radians(90), 4, 'Y')
    else:                # 게임 y = Blender z
        rot = Matrix.Identity(4)
    bmesh.ops.transform(bm, matrix=rot, verts=bm.verts)
    bmesh.ops.translate(bm, vec=T(*center), verts=bm.verts)
    return bevel(mesh_obj(name, bm, mat), bev, 1, 40)


def tube(name, r_out, r_in, length, center, mat, axis='z', seg=28):
    """속이 빈 관(총구 장치·조준경 통)"""
    ob = cyl(name, r_out, length, center, mat, axis, seg)
    cut = cyl(name + '_in', r_in, length * 1.2, center, None, axis, seg, bev=0)
    boolean(ob, cut)
    return ob


def boolean(ob, cutter, op='DIFFERENCE'):
    """cutter로 ob를 깎고 cutter는 지운다. 깎기는 bevel보다 먼저 적용되도록 맨 앞에 둔다"""
    for m in list(cutter.modifiers):
        cutter.modifiers.remove(m)
    m = ob.modifiers.new('bool', 'BOOLEAN')
    m.operation = op
    m.object = cutter
    m.solver = 'EXACT'
    m.material_mode = 'INDEX'     # 깎은 벽면도 본체 재질(0번 칸)을 쓴다
    bpy.context.view_layer.objects.active = ob
    while ob.modifiers.find('bool') > 0:
        bpy.ops.object.modifier_move_up(modifier='bool')
    apply_first(ob)
    bpy.data.objects.remove(cutter, do_unlink=True)
    clean_slots(ob)
    return ob


def clean_slots(ob):
    """빈 재질 칸(불리언이 붙인다)을 지우고, 그 칸을 쓰던 면은 0번 재질로 돌린다"""
    me = ob.data
    if not me.materials or all(m is not None for m in me.materials):
        return
    keep = [i for i, m in enumerate(me.materials) if m is not None]
    if not keep:
        return
    remap = {old: new for new, old in enumerate(keep)}
    for p in me.polygons:
        p.material_index = remap.get(p.material_index, 0)
    mats = [me.materials[i] for i in keep]
    me.materials.clear()
    for m in mats:
        me.materials.append(m)


def apply_first(ob):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.modifier_apply(modifier=ob.modifiers[0].name)


def cut_box(ob, size, center):
    """ob에서 상자 모양을 파낸다(배출구·홈·구멍)"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    bmesh.ops.scale(bm, vec=Vector((sx, sz, sy)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=T(*center), verts=bm.verts)
    c = mesh_obj('_cut', bm, None)
    return boolean(ob, c)


def cutter_box(size, center):
    """깎기용 상자(아직 깎지 않음). cut()에 여러 개를 모아 한 번에 깎는다"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    bmesh.ops.scale(bm, vec=Vector((sx, sz, sy)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=T(*center), verts=bm.verts)
    return mesh_obj('_cut', bm, None)


def cutter_slot(length, width, depth, center, axis='z', side='x'):
    """깎기용 둥근 끝 홈(한 덩어리 각기둥). 긴 방향 = axis, 파는 방향 = side.
    겹친 도형을 합친 깎기 도형은 정확 불리언이 망가뜨리므로, 경기장 모양 윤곽 하나를 밀어낸다"""
    r = width / 2
    off = max(0.0, (length - width) / 2)
    ia, isd = 'xyz'.index(axis), 'xyz'.index(side)
    io = 3 - ia - isd                   # 남은 축(홈의 폭 방향)
    outline = []
    for end, a0 in ((off, -90), (-off, 90)):
        for k in range(9):
            a = math.radians(a0 + k * 22.5)
            outline.append((end + r * math.cos(a), r * math.sin(a)))
    bm = bmesh.new()
    verts = []
    for (u, v) in outline:
        p = [0.0, 0.0, 0.0]
        p[ia] = center[ia] + u
        p[io] = center[io] + v
        p[isd] = center[isd] - depth / 2
        verts.append(bm.verts.new(T(*p)))
    f = bm.faces.new(verts)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [g for g in ext['geom'] if isinstance(g, bmesh.types.BMVert)]
    d = [0.0, 0.0, 0.0]
    d[isd] = depth
    bmesh.ops.translate(bm, vec=T(*d) - T(0, 0, 0), verts=nv)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return mesh_obj('_slot', bm, None)


def cut(ob, cutters):
    """cutters를 하나로 합쳐 ob에서 한 번에 깎는다"""
    if not cutters:
        return ob
    for c in cutters:
        for m in list(c.modifiers):
            c.modifiers.remove(m)
    c0 = join_into(cutters[0], cutters[1:]) if len(cutters) > 1 else cutters[0]
    return boolean(ob, c0)


def section(name, pts, z0, z1, mat, bev=0.001, seg=2, angle=35, holes=()):
    """단면 [(x, y), ...]을 z0에서 z1까지 밀어낸 막대(레일·총열덮개). holes는 같은 단면 형식의 구멍(관통)"""
    bm = bmesh.new()
    vs = [bm.verts.new(T(x, y, z0)) for (x, y) in pts]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [g for g in ext['geom'] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=T(0, 0, z1) - T(0, 0, z0), verts=nv)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ob = mesh_obj(name, bm, mat)
    for h in holes:
        dz = (z1 - z0) * 0.05
        hole = section('_h', h, z0 - dz, z1 + dz, None, bev=0)
        boolean(ob, hole)
    return bevel(ob, bev, seg, angle)


def octagon(w, h, cy, chamfer):
    """폭 w, 높이 h, 중심 높이 cy, 모서리를 chamfer만큼 자른 팔각 단면"""
    x, y, c = w / 2, h / 2, chamfer
    return [(-x + c, cy - y), (x - c, cy - y), (x, cy - y + c), (x, cy + y - c), (x - c, cy + y), (-x + c, cy + y), (-x, cy + y - c), (-x, cy - y + c)]


def join_into(target, others):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in others:
        o.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()
    return target


def empty(name, pos, parent=None):
    """손 위치·조준점·총구 같은 표시점(메시 없음, glb에 노드로 남는다)"""
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.01
    e.location = T(*pos)
    _link(e)
    if parent is not None:
        e.parent = parent
        e.matrix_parent_inverse = parent.matrix_world.inverted()
    return e


# ── 마감 재질 ────────────────────────────────────────────────────
# 굽기용 재질. 각 마감은 색·금속성·거칠기를 따로 계산해 두고, 굽는 채널에 따라 Emission에 이어 붙인다.
# 닳은 모서리 = 1 - dot(둥근 법선(Bevel 노드), 실제 법선). 볼록한 모서리에서만 커진다.
# 홈 그늘 = Ambient Occlusion 노드(가까운 면만).

FINISH = {
    # 이름: (밑색, 금속성, 거칠기, 닳은 곳 색, 닳은 곳 금속성, 닳은 곳 거칠기, 닳음 세기, 미세 요철 세기, 요철 크기)
    'cerakote':  ((0.040, 0.042, 0.045), 0.15, 0.58, (0.42, 0.43, 0.44), 0.9, 0.32, 1.0, 0.15, 900),
    'lightgrey': ((0.300, 0.310, 0.320), 0.55, 0.42, (0.62, 0.63, 0.64), 0.9, 0.30, 0.7, 0.12, 900),
    'plum':      ((0.075, 0.062, 0.088), 0.15, 0.55, (0.40, 0.39, 0.42), 0.85, 0.32, 0.9, 0.15, 900),
    'tan':       ((0.300, 0.255, 0.190), 0.05, 0.66, (0.46, 0.44, 0.40), 0.85, 0.35, 0.9, 0.15, 900),
    'od':        ((0.120, 0.135, 0.090), 0.05, 0.64, (0.42, 0.43, 0.40), 0.85, 0.35, 0.9, 0.15, 900),
    'polymer':   ((0.030, 0.031, 0.033), 0.0, 0.72, (0.09, 0.09, 0.095), 0.0, 0.55, 0.6, 0.35, 1800),
    'grip':      ((0.028, 0.029, 0.031), 0.0, 0.82, (0.08, 0.08, 0.085), 0.0, 0.7, 0.4, 1.0, 650),
    'steel':     ((0.075, 0.077, 0.080), 0.85, 0.42, (0.55, 0.56, 0.57), 1.0, 0.25, 0.3, 0.08, 1200),
    'bright':    ((0.560, 0.570, 0.580), 1.0, 0.28, (0.75, 0.76, 0.77), 1.0, 0.18, 0.3, 0.05, 1200),
    'rubber':    ((0.018, 0.018, 0.019), 0.0, 0.9, (0.05, 0.05, 0.05), 0.0, 0.85, 0.2, 0.5, 1400),
    'brass':     ((0.560, 0.420, 0.180), 1.0, 0.33, (0.80, 0.65, 0.35), 1.0, 0.22, 0.5, 0.05, 1200),
    'accent':    ((0.420, 0.065, 0.040), 0.05, 0.55, (0.50, 0.48, 0.46), 0.8, 0.35, 1.0, 0.12, 900),
}


def finish(name, accent=None):
    """굽기용 마감 재질. accent=(r,g,b)면 'accent' 마감의 밑색을 바꾼다(무기별 포인트 색)"""
    key = name if accent is None else f'{name}_{accent}'
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    base, metal, rough, wcol, wmetal, wrough, wear, bump, bscale = FINISH[name]
    if accent is not None:
        base = accent
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    nt = m.node_tree
    N, L = nt.nodes, nt.links
    for n in list(N):
        N.remove(n)
    out = N.new('ShaderNodeOutputMaterial')
    geo = N.new('ShaderNodeNewGeometry')
    bev = N.new('ShaderNodeBevel'); bev.samples = 8; bev.inputs['Radius'].default_value = 0.001
    dot = N.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'
    L.new(bev.outputs['Normal'], dot.inputs[0]); L.new(geo.outputs['Normal'], dot.inputs[1])
    edge = N.new('ShaderNodeMath'); edge.operation = 'SUBTRACT'; edge.inputs[0].default_value = 1.0
    L.new(dot.outputs['Value'], edge.inputs[1])
    edge2 = N.new('ShaderNodeMath'); edge2.operation = 'MULTIPLY'; edge2.inputs[1].default_value = 14.0 * wear; edge2.use_clamp = True
    L.new(edge.outputs[0], edge2.inputs[0])
    # 닳음을 고르지 않게: 잡음으로 깨뜨린다
    tc = N.new('ShaderNodeTexCoord')
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 220.0; nz.inputs['Detail'].default_value = 6.0
    L.new(tc.outputs['Object'], nz.inputs['Vector'])
    chip = N.new('ShaderNodeMath'); chip.operation = 'MULTIPLY'; chip.inputs[1].default_value = 1.6
    L.new(nz.outputs['Fac'], chip.inputs[0])
    wmask = N.new('ShaderNodeMath'); wmask.operation = 'MULTIPLY'; wmask.use_clamp = True
    L.new(edge2.outputs[0], wmask.inputs[0]); L.new(chip.outputs[0], wmask.inputs[1])
    ramp = N.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = 0.45
    ramp.color_ramp.elements[1].position = 0.7
    L.new(wmask.outputs[0], ramp.inputs['Fac'])
    W = ramp.outputs['Color']
    # 홈 그늘
    ao = N.new('ShaderNodeAmbientOcclusion'); ao.only_local = True; ao.samples = 16; ao.inputs['Distance'].default_value = 0.012
    # 큰 얼룩(손때·먼지)
    nz2 = N.new('ShaderNodeTexNoise'); nz2.inputs['Scale'].default_value = 18.0; nz2.inputs['Detail'].default_value = 4.0
    L.new(tc.outputs['Object'], nz2.inputs['Vector'])
    grime = N.new('ShaderNodeMapRange'); grime.inputs['From Min'].default_value = 0.35; grime.inputs['From Max'].default_value = 0.7
    grime.inputs['To Min'].default_value = 0.9; grime.inputs['To Max'].default_value = 1.08
    L.new(nz2.outputs['Fac'], grime.inputs['Value'])

    def rgb(c):
        n = N.new('ShaderNodeRGB'); n.outputs[0].default_value = (*c, 1.0); return n.outputs[0]

    def val(v):
        n = N.new('ShaderNodeValue'); n.outputs[0].default_value = v; return n.outputs[0]

    # 색 = mix(밑색, 닳은 색, W) × (0.55 + 0.45·AO) × 얼룩
    mixc = N.new('ShaderNodeMix'); mixc.data_type = 'RGBA'
    L.new(W, mixc.inputs['Factor']); L.new(rgb(base), mixc.inputs[6]); L.new(rgb(wcol), mixc.inputs[7])
    aom = N.new('ShaderNodeMapRange'); aom.inputs['To Min'].default_value = 0.55; aom.inputs['To Max'].default_value = 1.0
    L.new(ao.outputs['AO'], aom.inputs['Value'])
    shade = N.new('ShaderNodeMath'); shade.operation = 'MULTIPLY'
    L.new(aom.outputs[0], shade.inputs[0]); L.new(grime.outputs[0], shade.inputs[1])
    col = N.new('ShaderNodeMix'); col.data_type = 'RGBA'; col.blend_type = 'MULTIPLY'; col.inputs['Factor'].default_value = 1.0
    L.new(mixc.outputs[2], col.inputs[6]); L.new(shade.outputs[0], col.inputs[7])
    # 금속성·거칠기 = mix(밑, 닳은, W)  (거칠기에는 얼룩을 조금 섞는다)
    mixm = N.new('ShaderNodeMix'); mixm.data_type = 'FLOAT'
    L.new(W, mixm.inputs['Factor']); L.new(val(metal), mixm.inputs[2]); L.new(val(wmetal), mixm.inputs[3])
    mixr = N.new('ShaderNodeMix'); mixr.data_type = 'FLOAT'
    L.new(W, mixr.inputs['Factor']); L.new(val(rough), mixr.inputs[2]); L.new(val(wrough), mixr.inputs[3])
    rg = N.new('ShaderNodeMath'); rg.operation = 'MULTIPLY'
    L.new(mixr.outputs[0], rg.inputs[0]); L.new(grime.outputs[0], rg.inputs[1])
    # 법선 = 둥근 모서리 + 미세 요철
    nz3 = N.new('ShaderNodeTexNoise'); nz3.inputs['Scale'].default_value = float(bscale); nz3.inputs['Detail'].default_value = 2.0
    L.new(tc.outputs['Object'], nz3.inputs['Vector'])
    bump_n = N.new('ShaderNodeBump'); bump_n.inputs['Strength'].default_value = 0.12 * bump; bump_n.inputs['Distance'].default_value = 0.0004
    L.new(nz3.outputs['Fac'], bump_n.inputs['Height']); L.new(bev.outputs['Normal'], bump_n.inputs['Normal'])
    bsdf = N.new('ShaderNodeBsdfPrincipled')
    L.new(col.outputs[2], bsdf.inputs['Base Color']); L.new(mixm.outputs[0], bsdf.inputs['Metallic'])
    L.new(rg.outputs[0], bsdf.inputs['Roughness']); L.new(bump_n.outputs['Normal'], bsdf.inputs['Normal'])
    em = N.new('ShaderNodeEmission')
    L.new(bsdf.outputs[0], out.inputs['Surface'])
    m['ch'] = 'bsdf'
    _CH[key] = {'color': col.outputs[2], 'metal': mixm.outputs[0], 'rough': rg.outputs[0], 'emit': em, 'bsdf': bsdf, 'out': out}
    return m


_CH = {}


def plain(name, color, metal=0.0, rough=0.5, emit=0.0, alpha=1.0):
    """굽지 않는 재질(렌즈 유리·빛나는 점). glb에 그대로 나간다"""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1.0)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit > 0:
        b.inputs['Emission Color'].default_value = (*color, 1.0)
        b.inputs['Emission Strength'].default_value = emit
    if alpha < 1.0:
        b.inputs['Alpha'].default_value = alpha
        try:
            m.surface_render_method = 'BLENDED'
        except AttributeError:
            m.blend_method = 'BLEND'
    m['plain'] = True
    return m


# ── 굽기와 내보내기 ──────────────────────────────────────────────

def _is_plain(ob):
    return all(s.material is not None and s.material.get('plain') for s in ob.material_slots)


def bake_and_export(wid, out_dir, size=1024, parts=(), image_format='WEBP'):
    """
    모든 메시를 굽고 glb로 내보낸다.
    parts: 따로 움직이는 부품 이름(탄창·노리쇠 등). 그 밖의 굽는 메시는 'body' 하나로 합친다.
    결과 텍스처: 밑색, 금속성·거칠기(glTF 규칙: G=거칠기, B=금속성), 법선, 홈 그늘(R).
    """
    sc = bpy.context.scene
    meshes = [o for o in sc.objects if o.type == 'MESH']
    for o in meshes:
        apply_mods(o)
        far = [v.co for v in o.data.vertices if max(abs(v.co.x), abs(v.co.y), abs(v.co.z)) > 2.0]
        if far:
            raise RuntimeError(f"{o.name}: 정점 {len(far)}개가 2 m 밖으로 튀었다(깎기·모따기 실패). 예: {tuple(round(c, 3) for c in far[0])}")
    bakeable = [o for o in meshes if not _is_plain(o)]
    # 굽는 것 중 부품이 아닌 것은 몸통 하나로
    body_parts = [o for o in bakeable if o.name not in parts]
    if body_parts:
        body = body_parts[0]
        if len(body_parts) > 1:
            join_into(body, body_parts[1:])
        body.name = 'body'
        body.data.name = 'body'
    bakeable = [o for o in sc.objects if o.type == 'MESH' and not _is_plain(o)]
    # 굽지 않는 메시(렌즈 등)는 가장 가까운 부품 또는 몸통 밑으로 묶이도록 이름만 유지

    # UV: 굽는 메시 전부를 한 장에 펼친다
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in bakeable:
        o.select_set(True)
        if not o.data.uv_layers:
            o.data.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = bakeable[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.006)
    bpy.ops.object.mode_set(mode='OBJECT')

    imgs = {}
    for ch, cs in (('color', 'sRGB'), ('orm', 'Non-Color'), ('normal', 'Non-Color'), ('ao', 'Non-Color'), ('metal', 'Non-Color'), ('rough', 'Non-Color')):
        im = bpy.data.images.new(f'{wid}_{ch}', size, size, alpha=False, float_buffer=False)
        im.colorspace_settings.name = cs
        imgs[ch] = im

    mats = {s.material for o in bakeable for s in o.material_slots if s.material}
    for o in bakeable:
        print('[slots]', o.name, [s.material.name if s.material else None for s in o.material_slots], flush=True)

    def set_target(img):
        for m in mats:
            N = m.node_tree.nodes
            n = N.get('_bake') or N.new('ShaderNodeTexImage')
            n.name = '_bake'
            n.image = img
            N.active = n

    def route(ch):
        for m in mats:
            c = _CH[m.name]
            L = m.node_tree.links
            for l in list(c['out'].inputs['Surface'].links):
                L.remove(l)
            if ch == 'bsdf':
                L.new(c['bsdf'].outputs[0], c['out'].inputs['Surface'])
            else:
                for l in list(c['emit'].inputs['Color'].links):
                    L.remove(l)
                L.new(c[ch], c['emit'].inputs['Color'])
                L.new(c['emit'].outputs[0], c['out'].inputs['Surface'])

    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in bakeable:
        o.select_set(True)
    bpy.context.view_layer.objects.active = bakeable[0]
    sc.render.bake.margin = 6
    sc.cycles.samples = 24
    for ch in ('color', 'metal', 'rough'):
        route(ch)
        set_target(imgs[ch])
        bpy.ops.object.bake(type='EMIT')
        print(f'[bake] {wid} {ch}', flush=True)
    route('bsdf')
    set_target(imgs['normal'])
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT')
    print(f'[bake] {wid} normal', flush=True)
    set_target(imgs['ao'])
    sc.world.light_settings.distance = 0.03
    bpy.ops.object.bake(type='AO')
    print(f'[bake] {wid} ao', flush=True)

    # ORM 한 장: R = 홈 그늘, G = 거칠기, B = 금속성
    import numpy as np
    px = lambda im: np.array(im.pixels[:], dtype=np.float32).reshape(-1, 4)
    a, r, mt = px(imgs['ao']), px(imgs['rough']), px(imgs['metal'])
    orm = np.ones_like(a)
    orm[:, 0] = 0.35 + 0.65 * a[:, 0]
    orm[:, 1] = r[:, 0]
    orm[:, 2] = mt[:, 0]
    imgs['orm'].pixels[:] = orm.ravel()

    # 최종 재질 하나
    fin = bpy.data.materials.new(f'{wid}_mat')
    fin.use_nodes = True
    fin.use_backface_culling = True      # 한쪽 면만 그린다(glTF doubleSided: false)
    N, L = fin.node_tree.nodes, fin.node_tree.links
    b = N.get('Principled BSDF')
    tc = N.new('ShaderNodeTexImage'); tc.image = imgs['color']
    L.new(tc.outputs['Color'], b.inputs['Base Color'])
    to = N.new('ShaderNodeTexImage'); to.image = imgs['orm']
    sep = N.new('ShaderNodeSeparateColor')
    L.new(to.outputs['Color'], sep.inputs['Color'])
    L.new(sep.outputs['Green'], b.inputs['Roughness']); L.new(sep.outputs['Blue'], b.inputs['Metallic'])
    tn = N.new('ShaderNodeTexImage'); tn.image = imgs['normal']
    nm = N.new('ShaderNodeNormalMap')
    L.new(tn.outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], b.inputs['Normal'])
    # 홈 그늘(occlusion): glTF 내보내기의 'glTF Material Output' 묶음 노드로 넘긴다
    grp = bpy.data.node_groups.get('glTF Material Output')
    if grp is None:
        grp = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        grp.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    gn = N.new('ShaderNodeGroup'); gn.node_tree = grp
    L.new(sep.outputs['Red'], gn.inputs['Occlusion'])
    for o in bakeable:
        o.data.materials.clear()
        o.data.materials.append(fin)

    for ch in ('color', 'orm', 'normal'):
        im = imgs[ch]
        im.filepath_raw = os.path.join(out_dir, f'_{wid}_{ch}.png')
        im.file_format = 'PNG'
        im.save()

    path = os.path.join(out_dir, f'{wid}.glb')
    for o in bpy.context.selected_objects:
        o.select_set(False)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=False, export_apply=True, export_yup=True,
        export_image_format=image_format, export_image_quality=65, export_texcoords=True, export_normals=True, export_tangents=False,
        export_materials='EXPORT', export_animations=False, export_extras=False, export_cameras=False, export_lights=False,
    )
    keep = os.environ.get('KIT_KEEP')      # 굽은 텍스처를 확인하고 싶을 때 남길 폴더
    for ch in ('color', 'orm', 'normal'):
        src = os.path.join(out_dir, f'_{wid}_{ch}.png')
        try:
            if keep:
                os.makedirs(keep, exist_ok=True)
                import shutil
                shutil.move(src, os.path.join(keep, f'{wid}_{ch}.png'))
            else:
                os.remove(src)
        except OSError:
            pass
    tris = 0
    for o in sc.objects:
        if o.type == 'MESH':
            n = sum(len(p.vertices) - 2 for p in o.data.polygons)
            tris += n
            print(f'[tris] {o.name} {n}', flush=True)
    import json
    print('[parts] ' + json.dumps(list(parts)), flush=True)
    print(f'[done] {wid} {path} {os.path.getsize(path)} bytes, {tris} tris', flush=True)
    return path


def parent_keep(child, parent):
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
