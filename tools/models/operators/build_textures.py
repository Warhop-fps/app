# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: build_humans.py가 쓴 humans.json의 부품별 원본 무늬(MakeHuman CC0 그림)를 무늬 세 장(살·옷·머리카락)으로 모으고,
#          부품 UV를 그 무늬 자리로 옮긴 humans.tex.json을 쓴다. GLB는 build-operators.mjs가 이 파일로 만든다.
#
#   python tools/models/operators/build_textures.py <mhdata 폴더> <작업 폴더>/humans.json <무늬 폴더(assets/models/operators/tex)>
#
# 무늬 세 장(2048×2048 webp, UV 원점은 왼쪽 위 = glTF 약속):
#   skin.webp  (sRGB 색)  남녀 머리 섬(짧은 머리 자국을 칠한 판, 남성은 수염 자국을 더한 판도 하나)과 손 섬. 남녀 살색은 같은 평균색(SKIN_REF)으로 맞춘다
#                         → 게임은 대원 살색 ÷ SKIN_REF를 곱해 살색을 바꾼다.
#   cloth.webp (선형 값)  RGB = 법선(접선 공간, OpenGL +Y), A = 밝기 결(평균 0.5). 게임은 전투복·군화·장갑 색 × 결 × 2로 칠한다(팀 색 규칙은 그대로)
#   hair.webp  (선형 값)  머리카락·눈썹·속눈썹: RGB = 밝기 결(평균 0.5), A = 가림(0.5 아래는 버린다). 눈: sRGB 색 그대로(게임이 직접 푼다)
# 각 원본 그림은 칸 크기에 맞춰 줄인다(살 섬 ≤ 원본 크기, 나머지 칸 ≤ 1024).
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

if len(sys.argv) < 4:
    raise SystemExit('사용법: python build_textures.py <mhdata 폴더> <humans.json> <무늬 폴더>')
MH, HUMANS, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
SIZE = 2048
SKIN_REF = (0.79, 0.62, 0.53)   # 살 섬 평균색(sRGB 0..1). js/engine/operator-model.js SKIN_REF와 같아야 한다
STUBBLE = np.array([0.11, 0.085, 0.07])   # 짧은 머리·수염 자국 색(sRGB)
WEBP_Q = {'skin': 86, 'cloth': 82, 'hair': 88}

H = json.load(open(HUMANS, encoding='utf-8'))
parts = H['parts']


def load(rel, mode='RGBA'):
    return np.asarray(Image.open(os.path.join(MH, rel)).convert(mode), dtype=np.float32) / 255.0


def resize(a, w, h):
    """float 배열 그림 크기 바꾸기(채널마다 Lanczos)"""
    chans = [np.asarray(Image.fromarray(a[..., c]).resize((w, h), Image.LANCZOS)) for c in range(a.shape[2])]
    return np.clip(np.stack(chans, -1), 0, 1)


def tris_uv(p):
    uv = np.array(p['uv'], dtype=np.float64).reshape(-1, 2)
    idx = np.array(p['indices']).reshape(-1, 3)
    return uv, idx


def raster(shape, uv, idx, values=None, rect=(0, 0, 1, 1)):
    """UV 삼각형을 그림 칸(rect = 원본 UV 범위 u0, v0, u1, v1)에 칠한다. values가 있으면 정점 값을 무게중심으로 섞는다. 돌려줌: (덮임, 값)"""
    h, w = shape
    u0, v0, u1, v1 = rect
    px = (uv[:, 0] - u0) / (u1 - u0) * w
    py = (1 - (uv[:, 1] - v0) / (v1 - v0)) * h
    cover = np.zeros((h, w), np.float32)
    acc = None if values is None else np.zeros((h, w, values.shape[1]), np.float32)
    for a, b, c in idx:
        xs, ys = px[[a, b, c]], py[[a, b, c]]
        x0, x1 = max(0, int(np.floor(xs.min()))), min(w - 1, int(np.ceil(xs.max())))
        y0, y1 = max(0, int(np.floor(ys.min()))), min(h - 1, int(np.ceil(ys.max())))
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2])
        if abs(d) < 1e-9:
            continue
        l0 = ((ys[1] - ys[2]) * (gx - xs[2]) + (xs[2] - xs[1]) * (gy - ys[2])) / d
        l1 = ((ys[2] - ys[0]) * (gx - xs[2]) + (xs[0] - xs[2]) * (gy - ys[2])) / d
        l2 = 1 - l0 - l1
        inside = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        cover[y0:y1 + 1, x0:x1 + 1] = np.maximum(cover[y0:y1 + 1, x0:x1 + 1], inside)
        if acc is not None:
            v = l0[..., None] * values[a] + l1[..., None] * values[b] + l2[..., None] * values[c]
            blk = acc[y0:y1 + 1, x0:x1 + 1]
            blk[inside] = np.maximum(blk[inside], v[inside])
    return cover, acc


def bleed(rgb, mask, n=24):
    """덮이지 않은 곳을 가장 가까운 덮인 색으로 채운다(밉맵이 바탕색을 섞지 않게)"""
    if mask.all():
        return rgb
    idx = ndimage.distance_transform_edt(mask < 0.5, return_distances=False, return_indices=True)
    return rgb[idx[0], idx[1]]


atlas_rgb = {g: np.zeros((SIZE, SIZE, 4), np.float32) for g in ('skin', 'cloth', 'hair')}
layout = {}


def put(group, img, x, y):
    h, w = img.shape[:2]
    atlas_rgb[group][y:y + h, x:x + w, :img.shape[2]] = img
    if img.shape[2] == 3:
        atlas_rgb[group][y:y + h, x:x + w, 3] = 1


def remap(p, rect, cell):
    """부품 UV: 원본 UV 범위 rect(u0, v0, u1, v1) → 무늬 칸 cell(x, y, w, h px). 범위 밖은 범위 안으로 자른다"""
    uv = np.array(p['uv'], dtype=np.float64).reshape(-1, 2)
    u0, v0, u1, v1 = rect
    x, y, w, h = cell
    s = np.clip((uv[:, 0] - u0) / (u1 - u0), 0, 1)
    t = np.clip((uv[:, 1] - v0) / (v1 - v0), 0, 1)
    out = np.stack([(x + s * w) / SIZE, (y + (1 - t) * h) / SIZE], -1)
    p['uv'] = [round(float(v), 6) for v in out.reshape(-1)]


def detail(rgb, cover, sat_flatten=False):
    """밝기 결: 덮인 곳 평균이 0.5가 되게. 채도가 높은 무늬(줄무늬)는 둘레 밝기와 섞어 무늬를 지운다"""
    lum = rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722
    if sat_flatten:
        mx, mn = rgb.max(-1), rgb.min(-1)
        sat = (mx - mn) / np.maximum(mx, 1e-3)
        blur = ndimage.uniform_filter(lum, 9)
        k = np.clip((sat - 0.25) / 0.2, 0, 1)
        lum = lum * (1 - k) + blur * k
    m = lum[cover > 0.5].mean() if (cover > 0.5).any() else lum.mean()
    if m < 0.03:
        # 거의 검은 무늬(장갑): 결이 없으니 고운 가죽 잡음을 준다
        g = ndimage.gaussian_filter(np.random.default_rng(3).random(lum.shape).astype(np.float32), 1.2)
        return np.clip(0.5 + (g - g.mean()) * 2.5, 0, 1)
    return np.clip(lum / m * 0.5, 0.2, 1)


def hair_detail(lum, sel):
    """머리카락 결: 큰 밝기 변화(뿌리·끝 색, 원본 머리 색)는 빼고 가닥 무늬만 남긴다(평균 0.5)"""
    m = lum[sel].mean() if sel.any() else lum.mean()
    if m < 0.02:
        return np.full_like(lum, 0.5)
    low = ndimage.gaussian_filter(lum, 14)
    return np.clip(0.5 + (lum - low) / m * 0.9 + (low - m) / m * 0.12, 0.1, 1)


# ---------------- 살 ----------------
skin_parts = [p for p in parts if p['tex']['group'] == 'skin']
islands = {}   # 'Male:head' → (원본 그림, UV 범위)
for p in skin_parts:
    uv, idx = tris_uv(p)
    cen = uv[idx].mean(1)
    sel = np.ones(len(idx), bool)
    if p['tex']['island'].endswith(':head'):
        # 머리 섬(원본 오른쪽)만. 몸통 섬으로 넘어간 몇 조각(옷깃 아래)과 입 안 섬(아래쪽 붉은 조각)은 범위를 정할 때 빼고 범위 가장자리로 자른다
        sel = (cen[:, 0] > 0.6) & (cen[:, 1] > 0.14)
    key = p['tex']['island']
    vs = uv[idx[sel]].reshape(-1, 2)
    lo, hi = vs.min(0), vs.max(0)
    a = islands.setdefault(key, {'src': p['tex']['src'], 'lo': lo, 'hi': hi})
    a['lo'], a['hi'] = np.minimum(a['lo'], lo), np.maximum(a['hi'], hi)
for a in islands.values():
    pad = 0.012
    a['rect'] = (max(0, a['lo'][0] - pad), max(0, a['lo'][1] - pad), min(1, a['hi'][0] + pad), min(1, a['hi'][1] + pad))

# 머리 섬 셋(남 두피, 남 두피+수염, 여 두피)을 한 줄로, 그 아래 손 섬 둘
HEAD_VARIANTS = [('Male:head', 'scalp'), ('Male:head', 'beard'), ('Female:head', 'scalp')]
srcs = {}


def src_img(rel):
    if rel not in srcs:
        srcs[rel] = load(rel, 'RGB')
    return srcs[rel]


def island_px(key):
    r = islands[key]['rect']
    S = src_img(islands[key]['src']).shape[0]
    return (r[2] - r[0]) * S, (r[3] - r[1]) * S


hw = max(island_px(k)[0] for k, _ in HEAD_VARIANTS)
hh = max(island_px(k)[1] for k, _ in HEAD_VARIANTS)
handw = sum(island_px(k)[0] for k in ('Male:hand', 'Female:hand'))
handh = max(island_px(k)[1] for k in ('Male:hand', 'Female:hand'))
k = min((SIZE - 24) / (3 * hw + 6), (SIZE - 16) / (hh + handh + 4), (SIZE - 16) / (handw + 4), 1.0)
print('살 섬 배율 %.3f (머리 섬 %d×%d px)' % (k, hw * k, hh * k))


def crop(key):
    r = islands[key]['rect']
    img = src_img(islands[key]['src'])
    S = img.shape[0]
    x0, x1 = int(r[0] * S), int(np.ceil(r[2] * S))
    y0, y1 = int((1 - r[3]) * S), int(np.ceil((1 - r[1]) * S))
    return img[y0:y1, x0:x1], (x0 / S, 1 - y1 / S, x1 / S, 1 - y0 / S)


def normalize_skin(img, cover):
    """살 섬 평균색을 SKIN_REF로. 평균은 밝은 살(얼굴·목·손)에서만 잰다(원본 두피 자리의 갈색 머리 그림자를 빼려고 밝기 위쪽 절반만)"""
    lum = img[..., 0] * 0.2126 + img[..., 1] * 0.7152 + img[..., 2] * 0.0722
    sel = cover > 0.5
    sel &= lum >= np.median(lum[sel])
    m = img[sel].mean(0)
    return np.clip(img * (np.array(SKIN_REF) / m), 0, 1)


rng = np.random.default_rng(7)
cells = {}
variants = {}
x = 0
masks_of = {}
for key, var in HEAD_VARIANTS:
    img, rect = crop(key)
    h0, w0 = img.shape[:2]
    w, h = int(w0 * k), int(h0 * k)
    small = resize(img, w, h)
    gender = key.split(':')[0]
    if gender not in masks_of:
        base = next(p for p in skin_parts if p['tex']['island'] == key and p['material'] in ('M1_Skin', 'F1_Skin'))
        uv, idx = tris_uv(base)
        cover, m = raster((h, w), uv, idx, np.array(base['mask'], np.float32).reshape(-1, 2), rect)
        m = ndimage.gaussian_filter(m, (1.5, 1.5, 0))
        masks_of[gender] = (cover, m)
    cover, m = masks_of[gender]
    small = normalize_skin(small, cover)
    # 짧은 머리·수염 자국: 가는 점 잡음으로 모근을 흉내 내고 섞는 양은 가장자리로 갈수록 준다
    grain = ndimage.gaussian_filter(rng.random((h, w)).astype(np.float32), 0.6)
    grain = np.clip((grain - 0.5) * 3 + 0.5, 0, 1)[..., None]
    col = STUBBLE * (0.75 + 0.5 * grain)
    amt = m[..., 0:1] * 0.78 * (0.6 + 0.4 * grain)
    if var == 'beard':
        amt = np.maximum(amt, m[..., 1:2] * 0.62 * (0.55 + 0.45 * grain))
    small = small * (1 - amt) + col * amt
    small = bleed(small, cover)
    put('skin', small, x, 0)
    cells[(key, var)] = (rect, (x, 0, w, h))
    variants.setdefault(gender, {})[var] = [x / SIZE, 0.0]
    x += w + 4
hx = 0
for key in ('Male:hand', 'Female:hand'):
    img, rect = crop(key)
    w, h = int(img.shape[1] * k), int(img.shape[0] * k)
    small = resize(img, w, h)
    p = next(q for q in skin_parts if q['tex']['island'] == key)
    uv, idx = tris_uv(p)
    cover, _ = raster((h, w), uv, idx, None, rect)
    small = bleed(normalize_skin(small, cover), cover)
    put('skin', small, hx, SIZE - h)
    cells[(key, 'hand')] = (rect, (hx, SIZE - h, w, h))
    hx += w + 4
for p in skin_parts:
    key = p['tex']['island']
    if key.endswith(':head'):
        # 머리 섬 밖(목 아래 몸통 섬·입 안 섬)에 있는 정점은 3D로 가장 가까운 머리 섬 정점의 UV를 빌린다(범위 가장자리로 자르면 목이 한 색 띠가 된다)
        uv, idx = tris_uv(p)
        cen = uv[idx].mean(1)
        sel = (cen[:, 0] > 0.6) & (cen[:, 1] > 0.14)
        inside = np.zeros(len(uv), bool)
        inside[idx[sel].reshape(-1)] = True
        out_v = np.nonzero(~inside)[0]
        if len(out_v):
            pos = np.array(p['position'], dtype=np.float64).reshape(-1, 3)
            from scipy.spatial import cKDTree
            ins = np.nonzero(inside)[0]
            _, j = cKDTree(pos[ins]).query(pos[out_v])
            uv[out_v] = uv[ins[j]]
            p['uv'] = [round(float(v), 6) for v in uv.reshape(-1)]
    rect, cell = cells[(key, 'scalp' if key.endswith(':head') else 'hand')]
    remap(p, rect, cell)
# 남성 수염 판까지의 거리(게임이 수염 대원의 살 UV에 더한다)
offsets = {g: {v: [round(xy[0] - vs['scalp'][0], 6), round(xy[1] - vs['scalp'][1], 6)] for v, xy in vs.items()} for g, vs in variants.items()}

# ---------------- 옷 ----------------
CLOTH_CELLS = {'Top': (0, 0, 1024, 1024), 'Pants': (1024, 0, 1024, 1024), 'Boot': (0, 1024, 1024, 1024), 'Glove': (1024, 1024, 1024, 1024)}
done = {}
for p in [q for q in parts if q['tex']['group'] == 'cloth']:
    kind = p['material'].split('_', 1)[1]
    cell = CLOTH_CELLS[kind]
    if kind not in done:
        cx, cy, w, h = cell
        same = [q for q in parts if q['tex']['group'] == 'cloth' and q['material'].endswith('_' + kind)]
        allv = np.concatenate([np.array(q['uv']).reshape(-1, 2) for q in same])
        lo, hi = np.clip(allv.min(0) - 0.01, 0, 1), np.clip(allv.max(0) + 0.01, 0, 1)
        rect = (lo[0], lo[1], hi[0], hi[1])
        cover = np.zeros((h, w), np.float32)
        for q in same:
            uv, idx = tris_uv(q)
            cover = np.maximum(cover, raster((h, w), uv, idx, None, rect)[0])

        def cut(rel):
            a = load(rel, 'RGB')
            S = a.shape[0]
            return resize(a[int((1 - rect[3]) * S):int(np.ceil((1 - rect[1]) * S)), int(rect[0] * S):int(np.ceil(rect[2] * S))], w, h)
        col = cut(p['tex']['src'])
        det = detail(col, cover, sat_flatten=(kind == 'Top'))
        if 'normal' in p['tex']:
            nrm = cut(p['tex']['normal'])
        else:
            nrm = np.zeros((h, w, 3), np.float32) + np.array([0.5, 0.5, 1.0])
        img = np.concatenate([nrm, det[..., None]], -1)
        img = bleed(img, cover)
        atlas_rgb['cloth'][cy:cy + h, cx:cx + w] = img
        done[kind] = rect
    remap(p, done[kind], cell)

# ---------------- 머리카락·눈·눈썹·속눈썹 ----------------
hair_srcs = []
for p in parts:
    if p['tex']['group'] == 'hair' and p['slot'] == 'hairmesh' and p['tex']['src'] not in hair_srcs:
        hair_srcs.append(p['tex']['src'])
brow_srcs = []
for p in parts:
    if p['slot'] == 'brow' and p['tex']['src'] not in brow_srcs:
        brow_srcs.append(p['tex']['src'])
C = SIZE // 3   # 682
hair_cells = {s: ((i % 3) * C, (i // 3) * C, C, C) for i, s in enumerate(hair_srcs)}
if len(hair_srcs) > 8:
    raise SystemExit('머리카락 무늬가 8장을 넘어요')
mx, my = (8 % 3) * C, (8 // 3) * C   # 마지막 칸: 눈·속눈썹·눈썹
small_cells = {'eye': (mx, my, 256, 256), 'lash': (mx + 256, my, 256, 256)}
for i, s in enumerate(brow_srcs):
    small_cells[s] = (mx + (i % 4) * 170, my + 256 + (i // 4) * 170, 170, 170)


def hair_cell(img, cover, cell, tinted=True):
    cx, cy, w, h = cell
    a = img[..., 3]
    if tinted:
        lum = img[..., 0] * 0.2126 + img[..., 1] * 0.7152 + img[..., 2] * 0.0722
        det = hair_detail(lum, a > 0.5)
        rgb = np.repeat(det[..., None], 3, -1)
    else:
        rgb = img[..., :3]
    rgb = bleed(rgb, (a > 0.3).astype(np.float32))
    atlas_rgb['hair'][cy:cy + h, cx:cx + w] = np.concatenate([rgb, a[..., None]], -1)


for s, cell in hair_cells.items():
    hair_cell(resize(load(s), cell[2], cell[3]), None, cell)
for p in parts:
    if p['tex']['group'] != 'hair':
        continue
    if p['slot'] == 'hairmesh':
        remap(p, (0, 0, 1, 1), hair_cells[p['tex']['src']])
    elif p['slot'] == 'eye':
        remap(p, (0, 0, 1, 1), small_cells['eye'])
    elif p['slot'] == 'lash':
        remap(p, (0, 0, 1, 1), small_cells['lash'])
    elif p['slot'] == 'brow':
        remap(p, (0, 0, 1, 1), small_cells[p['tex']['src']])
eye = load('eyes/materials/brown_eye.png')
eye[..., :3] *= 0.78   # 원본 갈색 눈은 붉게 밝다. 조금 어둡게(한국인 흔한 짙은 갈색)
eye[..., 3] = 1
hair_cell(resize(eye, 256, 256), None, small_cells['eye'], tinted=False)
lash = resize(load('eyelashes/eyelashes01/eyelashes01.png'), 256, 256)
lash[..., :3] = 0.5
cx, cy, w, h = small_cells['lash']
atlas_rgb['hair'][cy:cy + h, cx:cx + w] = lash
for s in brow_srcs:
    hair_cell(resize(load(s), 170, 170), None, small_cells[s])

# ---------------- 쓰기 ----------------
os.makedirs(OUT, exist_ok=True)
sizes = {}
for g, a in atlas_rgb.items():
    img = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    path = os.path.join(OUT, g + '.webp')
    if g == 'skin':
        Image.fromarray(img[..., :3], 'RGB').save(path, 'WEBP', quality=WEBP_Q[g], method=6)
    else:
        Image.fromarray(img, 'RGBA').save(path, 'WEBP', quality=WEBP_Q[g], method=6, alpha_quality=90, exact=True)
    sizes[g] = os.path.getsize(path)
    print('%s: %d bytes' % (path, sizes[g]))
for p in parts:
    p.pop('mask', None)
H['atlas'] = {'size': SIZE, 'skinRef': list(SKIN_REF), 'skinVariants': offsets}
out = os.path.join(os.path.dirname(HUMANS), 'humans.tex.json')
with open(out, 'w', encoding='utf-8') as f:
    json.dump(H, f, separators=(',', ':'))
print('WROTE', out, json.dumps(H['atlas']))
