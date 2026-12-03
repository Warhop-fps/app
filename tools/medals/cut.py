# Date: 03DEC2026
# Author: Minkyu Jung
# Purpose: Gemini로 만든 훈장 시트(자홍 바탕, 3x3 격자)를 훈장 하나씩 잘라 assets/medals/<id>.webp(256x256, 투명 바탕)로 굽는다.
#          쓰는 법: python tools/medals/cut.py <시트.png> <id1,id2,...,id9> [--single]
#          --single이면 시트 전체가 훈장 하나다(특별 훈장). 오른쪽 아래 반짝이 표시는 지운다(docs/TITLES.md 4절).
import sys
from pathlib import Path
from PIL import Image, ImageFilter
import numpy as np

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'medals'
SIZE = 256
PAD = 0.06  # 잘라 낸 그림 둘레에 남길 빈칸(긴 변 비율)


def key_magenta(rgb):
    """자홍(#FF00FF) 바탕 → 알파. 자홍에 가까울수록 투명, 가장자리는 자홍 기운을 걷어 낸다"""
    a = rgb.astype(np.float32) / 255.0
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # 자홍다움: 빨강·파랑이 높고 초록이 낮다
    mag = np.clip((np.minimum(r, b) - g) * 1.6 - 0.25, 0, 1)
    alpha = 1.0 - mag
    # 자홍 번짐 걷기: 초록보다 높은 빨강·파랑을 초록 쪽으로 당긴다
    spill = np.clip(np.minimum(r, b) - g, 0, 1) * (1 - alpha * 0.5)
    r2 = np.clip(r - spill * 0.8, 0, 1)
    b2 = np.clip(b - spill * 0.8, 0, 1)
    out = np.dstack([r2, g, b2, alpha])
    return (out * 255).astype(np.uint8)


def strip_mark(img):
    """오른쪽 아래 반짝이 표시 자리를 바탕으로 지운다(그림과 겹치지 않는 구석)"""
    w, h = img.size
    px = img.load()
    x0, y0 = int(w * 0.925), int(h * 0.915)
    for y in range(y0, h):
        for x in range(x0, w):
            px[x, y] = (255, 0, 255)
    return img


def crop_one(rgba):
    a = rgba[..., 3]
    ys, xs = np.where(a > 24)
    if not len(xs):
        raise SystemExit('빈 칸')
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    side = int(max(x1 - x0, y1 - y0) * (1 + PAD * 2))
    canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    piece = Image.fromarray(rgba[y0:y1, x0:x1])
    canvas.paste(piece, ((side - (x1 - x0)) // 2, (side - (y1 - y0)) // 2))
    return canvas.resize((SIZE, SIZE), Image.LANCZOS)


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__ or 'python tools/medals/cut.py <sheet.png> <ids> [--single]')
    sheet = strip_mark(Image.open(sys.argv[1]).convert('RGB'))
    ids = sys.argv[2].split(',')
    single = '--single' in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    w, h = sheet.size
    cells = [(0, 0, w, h)] if single else [(c * w // 3, r * h // 3, (c + 1) * w // 3, (r + 1) * h // 3) for r in range(3) for c in range(3)]
    if len(ids) != len(cells):
        raise SystemExit(f'id {len(ids)}개, 칸 {len(cells)}개')
    for mid, box in zip(ids, cells):
        rgba = key_magenta(np.asarray(sheet.crop(box)))
        img = crop_one(rgba)
        # 알파 가장자리를 살짝 다듬어 계단을 줄인다
        r, g, b, a = img.split()
        a = a.filter(ImageFilter.GaussianBlur(0.4))
        img = Image.merge('RGBA', (r, g, b, a))
        path = OUT / f'{mid}.webp'
        img.save(path, 'WEBP', quality=88, method=6)
        print(path.relative_to(OUT.parents[1]), img.size)


if __name__ == '__main__':
    main()
