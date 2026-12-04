# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 그림 도구가 덧칠한 대원 기준 사진을 대원 무늬 한 장으로 굽는다. 칸마다 기준 사진(자홍 바탕)과 덧칠 결과의 윤곽 상자를 맞춰
#          앞·뒤·양옆을 무늬 칸(js/engine/operator-paint.js ATLAS)에 옮기고, 바탕 자리는 가장 가까운 몸 색으로 채워 가장자리에 자홍이 묻지 않게 한다.
#
#   python tools/paint/bake.py <덧칠 결과.png> <기준 사진.ref.png> <layout.json> <출력.webp> [--voxel] [--preview 미리보기.png]
#   --erode N: 윤곽 가장자리를 N픽셀 깎는다(기본 4). 그림 도구가 반 크기로 내주면 키울 때 번짐이 넓어 10 정도로 올린다.
#   --voxel이면 블록 대원 칸(아래 오른쪽, 반 크기)에 굽고, 출력 파일이 이미 있으면 그 위에 덧쓴다(실사 칸은 그대로).
#   필요: Pillow, numpy, scipy
import json
import sys

import numpy as np
from PIL import Image
from scipy import ndimage


def key_mask(rgb, key=None):
    """몸(참) / 바탕(거짓). 바탕 색은 네 구석의 중앙값으로 잡는다(그림 도구의 자홍은 조금씩 다르다)"""
    a = rgb.astype(np.int32)
    if key is None:
        h, w = a.shape[:2]
        k = 24
        corners = np.concatenate([a[:k, :k].reshape(-1, 3), a[:k, -k:].reshape(-1, 3), a[-k:, :k].reshape(-1, 3), a[-k:, -k:].reshape(-1, 3)])
        key = np.median(corners, axis=0)
    d = np.abs(a - np.asarray(key, dtype=np.int32)).sum(axis=2)
    # 자홍 계열(빨강·파랑 높고 초록 낮음)이면 바탕으로 본다: 바탕 그늘·번짐까지
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    magenta = (r > 120) & (b > 110) & (g < np.minimum(r, b) * 0.55) & (np.abs(r - b) < 90)
    return ~((d < 90) | magenta)


# 그림 도구가 오른쪽 아래 구석에 찍는 표시(반짝이 모양) 자리. js/engine/operator-paint.js PAINT_SHEET.reserveRightPx와 같은 값.
# 기준 사진의 칸은 이 띠를 쓰지 않는다(tools/check-operator-paint.mjs가 검사)
MARK_STRIP_PX = 180


def strip_mark(rgb, layout=None):
    """오른쪽 표시 띠 전체를 바탕 자홍으로 덮는다. 표시가 몸 윤곽에 붙거나 무늬 칸으로 옮겨지는 일이 없게 굽기 전에 늘 지운다"""
    a = np.array(rgb, copy=True)
    strip = (layout or {}).get('reserveRightPx', MARK_STRIP_PX)
    a[:, a.shape[1] - strip:] = (255, 0, 255)
    return a


def largest_blob(mask, min_frac=0.02):
    """작은 조각(워터마크·티끌)을 뺀다: 가장 큰 덩어리 크기의 min_frac보다 작은 덩어리를 지운다"""
    lab, n = ndimage.label(mask)
    if n == 0:
        return mask
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = sizes >= sizes.max() * min_frac
    return keep[lab]


def bbox(mask):
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return None
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def fill_background(rgb, mask):
    """바탕 픽셀을 가장 가까운 몸 픽셀 색으로 채운다"""
    if mask.all():
        return rgb
    idx = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return rgb[idx[0], idx[1]]


def main(argv):
    voxel = '--voxel' in argv
    preview = None
    if '--preview' in argv:
        preview = argv[argv.index('--preview') + 1]
    erode = 4
    if '--erode' in argv:
        erode = int(argv[argv.index('--erode') + 1])
    args = [a for i, a in enumerate(argv) if not a.startswith('--') and (i == 0 or argv[i - 1] not in ('--preview', '--erode'))]
    gen_path, ref_path, layout_path, out_path = args[:4]
    layout = json.load(open(layout_path, encoding='utf-8'))
    W, H = layout['width'], layout['height']
    ref = np.asarray(Image.open(ref_path).convert('RGB'))
    gen_img = Image.open(gen_path).convert('RGB')
    if gen_img.size != (W, H):
        gen_img = gen_img.resize((W, H), Image.LANCZOS)
    gen = strip_mark(np.asarray(gen_img), layout)
    ref_mask = key_mask(ref, key=(255, 0, 255))
    gen_mask = largest_blob(key_mask(gen))
    # 윤곽 가장자리 몇 픽셀은 바탕 자홍이 섞인 색이라 깎아 내고 안쪽 색으로 채운다
    core = ndimage.binary_erosion(gen_mask, iterations=erode)
    gen_filled = Image.fromarray(fill_background(gen, core).astype(np.uint8))

    atlas_cfg = layout['atlas']
    A = atlas_cfg['size']
    try:
        atlas = Image.open(out_path).convert('RGB')   # 실사·블록 어느 쪽을 구워도 다른 쪽 칸은 그대로 둔다
    except FileNotFoundError:
        atlas = None
    if atlas is None or atlas.size != (A, A):
        atlas = Image.new('RGB', (A, A), (118, 118, 112))
    s = atlas_cfg['voxel']['scale'] if voxel else 1
    ox, oy = atlas_cfg['voxel']['origin'] if voxel else (0, 0)

    report = []
    gap = 32
    for v in layout['views']:
        x, y, w, h = v['px']
        # 기준 사진의 몸 윤곽(칸 안)
        rb = bbox(ref_mask[y:y + h, x:x + w])
        # 덧칠 결과의 몸 윤곽(칸을 옆 칸과 겹치지 않게 조금 넓혀서)
        gx0, gx1 = max(0, x - gap), min(W, x + w + gap)
        gm = largest_blob(gen_mask[:, gx0:gx1], 0.05)
        gb = bbox(gm)
        if rb is None or gb is None:
            raise SystemExit(f'{v["name"]}: 윤곽을 찾지 못했어요')
        rx0, ry0, rx1, ry1 = rb[0] + x, rb[1] + y, rb[2] + x, rb[3] + y
        tx0, ty0, tx1, ty1 = gb[0] + gx0, gb[1], gb[2] + gx0, gb[3]
        sx = (tx1 - tx0) / max(1, rx1 - rx0)
        sy = (ty1 - ty0) / max(1, ry1 - ry0)
        report.append(f'{v["name"]}: 가로 {sx:.3f} 세로 {sy:.3f} 이동 ({tx0 - rx0:+d}, {ty0 - ry0:+d})')
        # 무늬 칸 (cx, cy) → 기준 사진 (x + cx/cw*w, y + cy/ch*h) → 덧칠 결과 (tx0 + (X - rx0)*sx, ...)
        cx, cy, cw, ch = atlas_cfg['cells'][v['name']]
        cw2, ch2 = int(round(cw * s)), int(round(ch * s))
        a = w / cw2 * sx
        c = tx0 + (x - rx0) * sx
        e = h / ch2 * sy
        f = ty0 + (y - ry0) * sy
        cell = gen_filled.transform((cw2, ch2), Image.AFFINE, (a, 0, c, 0, e, f), resample=Image.BICUBIC)
        if voxel:
            # 블록 대원은 또렷한 픽셀로: 한 번 줄였다 가장 가까운 이웃으로 키운다
            small = cell.resize((max(1, cw2 // 4), max(1, ch2 // 4)), Image.BOX)
            cell = small.resize((cw2, ch2), Image.NEAREST)
        atlas.paste(cell, (int(ox + cx * s), int(oy + cy * s)))
    atlas.save(out_path, 'WEBP', quality=84, method=6)
    if preview:
        atlas.resize((A // 2, A // 2), Image.LANCZOS).save(preview)
    print('\n'.join(report))
    print('구움', out_path)


if __name__ == '__main__':
    main(sys.argv[1:])
