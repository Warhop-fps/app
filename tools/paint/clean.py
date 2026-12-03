# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 굽기 전에 덧칠 결과를 다듬는다(원본은 <sheet>.raw.png로 남긴다). 칸 줄 위아래를 바탕색으로 지우고, 칸마다 주 인물 위·아래에 따로 떠 있는
#          덩어리(그림 도구가 덧그린 유령 인물·떠 있는 머리·소품)를 지운다.
#   python tools/paint/clean.py <sheet.png> <layout.json>
import json
import os
import shutil
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bake  # noqa: E402

path, layout_path = sys.argv[1], sys.argv[2]
L = json.load(open(layout_path, encoding='utf-8'))
W, H = L['width'], L['height']
raw = path[:-4] + '.raw.png'
src = raw if os.path.exists(raw) else path
im = Image.open(src).convert('RGB')
if im.size != (W, H):
    im = im.resize((W, H), Image.LANCZOS)
a = bake.strip_mark(np.asarray(im), L)   # 오른쪽 아래 표시 띠는 처음부터 바탕으로
y0 = min(v['px'][1] for v in L['views'])
y1 = max(v['px'][1] + v['px'][3] for v in L['views'])
m = 8
before = a.copy()
a[:max(0, y0 - m)] = (255, 0, 255)
a[min(H, y1 + m):] = (255, 0, 255)

mask = bake.key_mask(a)
gap = 32
dropped = 0
for v in L['views']:
    x, _, w, _ = v['px']
    gx0, gx1 = max(0, x - gap), min(W, x + w + gap)
    sub = mask[:, gx0:gx1]
    lab, n = ndimage.label(sub)
    if n < 2:
        continue
    sizes = ndimage.sum(sub, lab, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1
    objs = ndimage.find_objects(lab)
    mt, mb = objs[main - 1][0].start, objs[main - 1][0].stop
    for i, sl in enumerate(objs, start=1):
        if i == main or sl is None:
            continue
        if sl[0].stop <= mt + 2 or sl[0].start >= mb - 2:
            region = lab == i
            a[:, gx0:gx1][region] = (255, 0, 255)
            dropped += int(region.sum())

changed = int((np.abs(before.astype(int) - a.astype(int)).sum(axis=2) > 90).sum())
if not os.path.exists(raw):
    shutil.copyfile(path, raw)
Image.fromarray(a).save(path)
print('clean: rows', y0 - m, y1 + m, 'blanked', changed, 'of which stray blobs', dropped)
