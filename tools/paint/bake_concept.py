# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 대원 설정화(앞모습 왼쪽 반·뒷모습 오른쪽 반, 밝은 회색 바탕, 팔을 내린 자세 한 장)를 대원 덧칠 무늬 한 장으로 굽는다.
#          기준 사진 없이 몸 치수(발바닥 0 m ~ 정수리)로 맞춘다: 윤곽 위아래로 축척을 정하고 다리 가운데로 가로를 맞춘 뒤,
#          어깨 바깥은 팔을 T자로 세워 다시 뜬다. 옆 칸은 앞·뒤 칸의 몸통 옆줄 색을 높이마다 이어 만든다.
#          설정화의 파란 완장(팀 표식 자리)은 둘레 옷 색으로 지운다(완장은 게임의 팀 색 장비가 맡는다).
#          무늬는 옷·장비에만 쓰인다(살·머리카락·눈은 몸 무늬 operator-tex.js가 그린다).
#
#   python tools/paint/bake_concept.py <설정화.png> <출력.webp> [--preview 미리보기.png] [--no-voxel]
#   블록 대원 칸(아래 오른쪽 반 크기)도 같은 그림을 성기게 줄여 굽는다(--no-voxel이면 출력 파일의 블록 칸을 그대로 둔다).
#   필요: Pillow, numpy, scipy
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import fill_background, largest_blob  # noqa: E402

# js/engine/operator-paint.js와 같은 값
ATLAS = 2048
CELLS = {'front': (0, 0, 1024, 1024), 'back': (1024, 0, 1024, 1024), 'sideNX': (0, 1024, 512, 1024), 'sidePX': (512, 1024, 512, 1024)}
VOXEL_ORIGIN, VOXEL_SCALE = (1024, 1024), 0.5
WIDE, SIDE, HEIGHT = (-0.88, 0.88), (-0.38, 0.38), (-0.02, 1.98)
# 몸 치수(아바타 공간 m, tools/models/operators/build_humans.py 몸): 정수리(머리카락 포함)와 발바닥, 어깨 관절
TOP_Y, SOLE_Y = 1.77, -0.015
SHOULDER_U, SHOULDER_V = 0.2, 1.37


def bg_field(a, keep):
    """바탕 색 곡면: keep(바탕으로 본 픽셀)에 x·y 3차 다항식을 채널마다 맞춘다(설정화 바탕은 가운데가 밝고 바닥 쪽이 어둡다)"""
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    x, y = xx / w - 0.5, yy / h - 0.5
    terms = [np.ones_like(x), x, y, x * x, x * y, y * y, x ** 3, x * x * y, x * y * y, y ** 3]
    A = np.stack([t[keep] for t in terms], 1)
    out = np.zeros(a.shape, np.float32)
    for c in range(3):
        coef, *_ = np.linalg.lstsq(A, a[..., c][keep].astype(np.float64), rcond=None)
        out[..., c] = sum(k * t for k, t in zip(coef, terms))
    return out


def bg_mask(rgb):
    """몸(참) / 바탕(거짓). 바탕 곡면(bg_field)에서 색이 멀거나 채도가 있는 픽셀이 몸이다. 곡면은 두 번 다시 맞춘다"""
    a = rgb.astype(np.float32)
    h, w = a.shape[:2]
    xs = np.arange(w)[None, :].repeat(h, 0)
    keep = (np.abs(xs - w / 2) > w * 0.36)          # 처음엔 양옆 띠만 바탕으로 본다
    sat = a.max(axis=2) - a.min(axis=2)
    for _ in range(3):
        field = bg_field(a, keep & (sat < 30))
        d = np.abs(a - field).sum(axis=2)
        body = (d > 30) | (sat > 34)
        body = ndimage.binary_closing(body, iterations=3)
        body = ndimage.binary_opening(body, iterations=2)
        body = largest_blob(fill_small_holes(body), 0.2)
        keep = ~ndimage.binary_dilation(body, iterations=6)
    # 바닥 이음매(발 높이의 가로 띠)를 뺀다: 허벅지 아래에서는 허벅지 폭 바깥을 지운다
    ys = np.nonzero(body)[0]
    yt, yb = ys.min(), ys.max()
    r0, r1 = int(yt + (yb - yt) * 0.6), int(yt + (yb - yt) * 0.72)
    mid = int(np.nonzero(body[r0:r1])[1].mean())
    half = int(0.2 * (yb - yt))                    # 허벅지 높이에서 가운데 ±0.35 m 안만 다리로 본다(손·바닥 띠는 뺀다)
    a0 = max(0, mid - half)
    cols = np.nonzero(body[r0:r1, a0:mid + half].any(0))[0] + a0
    lo, hi = cols.min() - int(0.02 * w), cols.max() + int(0.02 * w)
    body[r1:, :lo] = False
    body[r1:, hi:] = False
    body = largest_blob(body, 0.2)
    ys = np.nonzero(body)[0]
    yt, yb = ys.min(), ys.max()
    # 발밑 그림자: 신발 높이(아래 8%)에서는 바탕과 아주 다르거나 채도가 있는 픽셀만 몸으로 본다(그림자 회색이 신발에 묻지 않게.
    # 흰 신발처럼 빠지는 자리는 굽는 쪽이 가까운 몸 색으로 채운다)
    r2 = int(yt + (yb - yt) * 0.92)
    body[r2:] &= (d[r2:] > 150) | (sat[r2:] > 40)
    return largest_blob(body, 0.2), (yt, yb + 1)


def fill_small_holes(m, frac=0.004):
    """작은 구멍만 메운다(다리 사이·팔과 몸통 사이 바탕은 그대로)"""
    holes = ndimage.binary_fill_holes(m) & ~m
    lab, n = ndimage.label(holes)
    if n == 0:
        return m
    sizes = ndimage.sum(holes, lab, range(1, n + 1))
    small = np.zeros(n + 1, bool)
    small[1:] = sizes < m.size * frac
    return m | small[lab]


def armband_mask(rgb):
    """설정화의 파란 완장(진한 파랑)"""
    a = rgb.astype(np.int32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = (b > 110) & (b > r + 55) & (b > g + 25)
    return ndimage.binary_dilation(m, iterations=3)


ARM_V = 1.4      # 몸 T자 팔의 높이(어깨 관절)
ARM_LEN = 0.7    # 어깨 관절에서 손끝까지(몸 T자 손끝 ±0.9)


def arm_fit(mask, cx, yb, s, sign):
    """설정화 한쪽 팔: 어깨 관절(픽셀), 아래로 기운 각(도), 관절에서 손끝까지 길이(m). 못 찾으면 None.
    팔은 몸통 옆 바깥 덩어리(행마다 가장 바깥 줄)로 찾는다. 관절은 어깨 높이에서 몸 바깥 끝보다 6 cm 안쪽"""
    row = lambda v: int(round(yb - (v - SOLE_Y) * s))
    r = mask[row(1.42)]
    xs = np.nonzero(r)[0]
    if len(xs) == 0:
        return None
    edge = xs.max() if sign > 0 else xs.min()
    px, py = edge - sign * 0.06 * s, row(1.4)
    pts = []
    for y in range(row(1.25), row(0.72)):
        xs = np.nonzero(mask[y])[0]
        if len(xs) == 0:
            continue
        # 가장 바깥 줄(연속 구간)
        runs = np.split(xs, np.nonzero(np.diff(xs) > 1)[0] + 1)
        run = runs[-1] if sign > 0 else runs[0]
        if abs(run.mean() - cx) < 0.12 * s:   # 몸통·다리 줄뿐이면 팔이 아니다
            continue
        pts.append((run.mean(), y))
    if len(pts) < 10:
        return None
    pts = np.array(pts)
    tip = pts[-1]
    mid = pts[: max(3, len(pts) // 2)].mean(0)
    ang = np.degrees(np.arctan2(mid[1] - py, (mid[0] - px) * sign))
    length = np.hypot(tip[0] - px, tip[1] - py) / s
    if not (10 < ang < 88):
        return None
    return (px, py), ang, length


def view_cell(img, mask, name, span):
    """한쪽 설정화(앞 또는 뒤) → 무늬 칸(1024²) RGB와 그 칸의 몸 가림. span = 윤곽 위아래 행(발밑 그림자를 빼기 전: 발바닥 자리)"""
    yt, yb = span
    s = (yb - yt) / (TOP_Y - SOLE_Y)          # px/m
    a, b = int(yt + (yb - yt) * 0.55), int(yt + (yb - yt) * 0.95)
    cx = np.nonzero(mask[a:b])[1].mean()      # 다리 가운데
    band = armband_mask(np.asarray(img)) & mask
    core = ndimage.binary_erosion(mask, iterations=3) & ~band
    filled = Image.fromarray(fill_background(np.asarray(img), core).astype(np.uint8))
    to_px = lambda u, v: (cx + u * s, yb - (v - SOLE_Y) * s)
    _, _, cw, ch = CELLS[name]
    # 칸 픽셀 (X, Y) → u = WIDE0 + X/cw*(WIDE1-WIDE0), v = HEIGHT1 - Y/ch*(HEIGHT1-HEIGHT0) → 그림 픽셀
    du, dv = (WIDE[1] - WIDE[0]) / cw, (HEIGHT[1] - HEIGHT[0]) / ch
    x0, y0 = to_px(WIDE[0], HEIGHT[1])
    aff = (du * s, 0, x0, 0, dv * s, y0)
    cell = filled.transform((cw, ch), Image.AFFINE, aff, resample=Image.BICUBIC)
    mcell = Image.fromarray((mask * 255).astype(np.uint8)).transform((cw, ch), Image.AFFINE, aff, resample=Image.BILINEAR)
    cell, mcell = np.asarray(cell).copy(), np.asarray(mcell).copy()
    base = (cell.copy(), mcell > 127)
    mimg = Image.fromarray((mask * 255).astype(np.uint8))
    for sign in (-1, 1):
        fit = arm_fit(mask, cx, yb, s, sign)
        if fit is None:
            continue
        (px, py), ang, length = fit
        k = ARM_LEN / max(1e-6, length)                 # 설정화 팔 길이를 몸 팔 길이로
        tx, ty = to_px(sign * SHOULDER_U, ARM_V)
        # 출력(설정화 좌표) q → 원본 p = pivot + R(-θ)(q - target)/k. θ는 화면에서 팔을 위로 올리는 각
        th = -np.radians(ang) * sign
        c, si = np.cos(th), np.sin(th)
        A = np.array([[c, si], [-si, c]]) / k
        off = np.array([px, py]) - A @ np.array([tx, ty])
        arm_aff = (A[0, 0], A[0, 1], off[0], A[1, 0], A[1, 1], off[1])
        W0, H0 = img.size
        rot = filled.transform((W0, H0), Image.AFFINE, arm_aff, resample=Image.BICUBIC)
        rmask = mimg.transform((W0, H0), Image.AFFINE, arm_aff, resample=Image.BILINEAR)
        rc = np.asarray(rot.transform((cw, ch), Image.AFFINE, aff, resample=Image.BICUBIC))
        rm = np.asarray(rmask.transform((cw, ch), Image.AFFINE, aff, resample=Image.BILINEAR))
        cut = int(round((sign * SHOULDER_U - WIDE[0]) / (WIDE[1] - WIDE[0]) * cw))
        sl = np.s_[:, cut:] if sign > 0 else np.s_[:, :cut]
        cell[sl] = rc[sl]
        mcell[sl] = rm[sl]
        print(f'  팔 {"오른" if sign > 0 else "왼"}쪽(그림) 기울기 {ang:.1f}도, 길이 배율 {k:.2f}')
    m = mcell > 127
    # 팔을 세우며 비게 된 자리·바깥은 가장 가까운 몸 색으로(밉맵이 바탕을 섞지 않게)
    cell = fill_background(cell, ndimage.binary_erosion(m, iterations=2))
    return cell.astype(np.uint8), m, base


def edge_colors(cell, m, outward):
    """높이마다 몸통(또는 다리) 바깥 옆줄 색: 가운데 가까이에서 바깥(outward = +1 오른쪽 / -1 왼쪽)으로 몸 가림을 따라가 끝에서 1.5~4 cm 안쪽 색.
    팔을 내린 그림이라 팔과 몸통 사이 틈에서 멈춘다(팔 색을 옆구리로 가져오지 않게)"""
    W = cell.shape[1]
    px_m = W / (WIDE[1] - WIDE[0])
    col = lambda u: int(round((u - WIDE[0]) * px_m))
    out = np.zeros((cell.shape[0], 3), np.float32)
    ok = np.zeros(cell.shape[0], bool)
    for y in range(cell.shape[0]):
        row = m[y]
        start = None
        for u in (0.02, 0.06, 0.1):
            c = col(outward * u)
            if row[c]:
                start = c
                break
        if start is None:
            continue
        c = start
        lim = col(outward * 0.3)
        while c != lim and row[c + outward]:
            c += outward
        a, b = c - outward * int(0.04 * px_m), c - outward * int(0.015 * px_m)
        lo, hi = min(a, b), max(a, b) + 1
        out[y] = cell[y, lo:hi].astype(np.float32).mean(0)
        ok[y] = True
    if not ok.any():
        return np.full((cell.shape[0], 3), 118, np.float32)
    idx = ndimage.distance_transform_edt(~ok, return_distances=False, return_indices=True)[0]
    return ndimage.gaussian_filter1d(out[idx], 3, axis=0)


def side_cell(front, back, which):
    """옆 칸(512×1024): 높이마다 앞·뒤 칸의 몸 옆줄 색을 앞쪽→뒤쪽으로 잇는다. front·back = (칸, 가림) 팔을 세우기 전"""
    _, _, cw, ch = CELLS[which]
    # sideNX는 왼쪽(-X) 옆: 앞 칸에서는 u = -x > 0(오른쪽), 뒤 칸에서는 u = x < 0(왼쪽)
    fo, bo = (1, -1) if which == 'sideNX' else (-1, 1)
    fr = edge_colors(front[0], front[1], fo)
    br = edge_colors(back[0], back[1], bo)
    u = SIDE[0] + (np.arange(cw) + 0.5) / cw * (SIDE[1] - SIDE[0])   # 칸 가로 = right 축 값
    z = u if which == 'sideNX' else -u                               # sideNX right = +Z, sidePX right = -Z
    t = np.clip((z + 0.1) / 0.14, 0, 1)[None, :, None]               # 몸 가운데(z ≈ -0.05) 앞쪽은 앞 색, 뒤쪽은 뒤 색
    out = fr[:, None, :] * (1 - t) + br[:, None, :] * t
    # 높이당 한 색이라 밋밋하다: 고운 천 결(잡음)을 얹는다
    rng = np.random.default_rng(3)
    grain = ndimage.gaussian_filter(rng.random((ch, cw)).astype(np.float32), 1.2)
    out = out * (0.94 + 0.12 * (grain - grain.mean()) / max(1e-6, grain.std()) * 0.5)[..., None]
    return np.clip(out, 0, 255).astype(np.uint8)


def main(argv):
    preview = argv[argv.index('--preview') + 1] if '--preview' in argv else None
    voxel = '--no-voxel' not in argv
    args = [a for i, a in enumerate(argv) if not a.startswith('--') and (i == 0 or argv[i - 1] != '--preview')]
    src, out_path = args[:2]
    im = Image.open(src).convert('RGB')
    W, H = im.size
    halves = {'front': im.crop((0, 0, W // 2, H)), 'back': im.crop((W // 2, 0, W, H))}
    cells, bases = {}, {}
    for name, half in halves.items():
        a = np.asarray(half).copy()
        # 오른쪽 아래 구석의 반짝이 표시를 바탕으로 덮는다
        a[int(H * 0.86):, int(a.shape[1] * 0.86):] = a[int(H * 0.86):, :12].mean((0, 1))
        m, span = bg_mask(a)
        cells[name], _, bases[name] = view_cell(Image.fromarray(a), m, name, span)
    for side in ('sideNX', 'sidePX'):
        cells[side] = side_cell(bases['front'], bases['back'], side)
    try:
        atlas = Image.open(out_path).convert('RGB')
        if atlas.size != (ATLAS, ATLAS):
            atlas = None
    except FileNotFoundError:
        atlas = None
    if atlas is None:
        atlas = Image.new('RGB', (ATLAS, ATLAS), (118, 118, 112))
    for name, (x, y, w, h) in CELLS.items():
        atlas.paste(Image.fromarray(cells[name]), (x, y))
        if voxel:
            vw, vh = int(w * VOXEL_SCALE), int(h * VOXEL_SCALE)
            small = Image.fromarray(cells[name]).resize((max(1, vw // 4), max(1, vh // 4)), Image.BOX).resize((vw, vh), Image.NEAREST)
            atlas.paste(small, (int(VOXEL_ORIGIN[0] + x * VOXEL_SCALE), int(VOXEL_ORIGIN[1] + y * VOXEL_SCALE)))
    atlas.save(out_path, 'WEBP', quality=84, method=6)
    if preview:
        atlas.resize((ATLAS // 2, ATLAS // 2), Image.LANCZOS).save(preview)
    print('구움', out_path)


if __name__ == '__main__':
    main(sys.argv[1:])
