# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 만든 무기 glb를 불러 옆모습·3/4 모습 확인 그림을 그린다(CPU 렌더, 그래픽 카드를 쓰지 않음).
#          디자인 검토와 docs/art 문서 그림용. 게임 화면 확인은 따로 헤드리스 QA로 한다.
#
#   blender -b --factory-startup -P tools/models/weapons/preview.py -- assets/models/weapons/ar_std.glb out_dir

import math
import os
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
GLB, OUT = args[0], args[1]
os.makedirs(OUT, exist_ok=True)
wid = os.path.splitext(os.path.basename(GLB))[0]

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 48
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 1600, 720
sc.render.film_transparent = False
sc.view_settings.view_transform = 'AgX'
bpy.ops.import_scene.gltf(filepath=GLB)

objs = [o for o in sc.objects if o.type == 'MESH']
lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
for o in objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
center = (lo + hi) / 2
size = max(hi - lo)

world = bpy.data.worlds.new('w'); sc.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.16, 0.17, 0.19, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6


def light(name, loc, energy, size_m):
    d = bpy.data.lights.new(name, 'AREA'); d.energy = energy; d.size = size_m
    o = bpy.data.objects.new(name, d); sc.collection.objects.link(o)
    o.location = center + Vector(loc)
    o.rotation_euler = (center - o.location).to_track_quat('-Z', 'Y').to_euler()


light('key', (0.6, -0.4, 0.7), 28, 0.6)
light('rim', (-0.7, 0.5, 0.3), 18, 0.5)
light('fill', (0.0, -0.9, -0.2), 6, 1.0)

cam_d = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam


def shot(tag, direction, ortho):
    cam_d.type = 'ORTHO' if ortho else 'PERSP'
    ext = hi - lo
    aspect = sc.render.resolution_x / sc.render.resolution_y
    cam_d.ortho_scale = max(ext.y, ext.z * aspect) * 1.1      # 옆에서 볼 때: 길이(y)와 높이(z) 중 더 꽉 차는 쪽
    cam_d.lens = 70
    cam.location = center + Vector(direction).normalized() * size * (1.6 if ortho else 2.0)
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(OUT, f'{wid}-{tag}.png')
    bpy.ops.render.render(write_still=True)
    print('[preview]', sc.render.filepath, flush=True)


shot('left', (-1, 0, 0), True)        # Blender -x = 게임 왼쪽 면
shot('right', (1, 0, 0), True)
shot('34', (-0.8, 0.55, 0.35), False)
