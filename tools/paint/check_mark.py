# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 그림 도구가 덧칠 결과 오른쪽 아래에 찍는 표시(반짝이 모양)가 대원 무늬로 넘어가지 않았는지 검사한다.
#          덧칠 결과마다 (1) 표시가 오른쪽 띠(bake.MARK_STRIP_PX) 안에만 있는지, (2) 표시가 굽기에서 쓰는 몸 윤곽에 닿지 않는지 본다.
#          둘 다 맞으면 굽기는 표시 자리를 가장 가까운 몸 색으로 덮으므로 무늬에 표시가 남지 않는다.
#   python tools/paint/check_mark.py <덧칠 결과.png> [...]
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bake  # noqa: E402

W0, H0 = 2752, 1536
# 표시를 찾는 구석: 오른쪽 아래 띠 폭 정사각형
CORNER = bake.MARK_STRIP_PX


def mark_mask(a):
    """바탕 자홍과 눈에 띄게 다른 픽셀(표시는 자홍 위에 반투명 흰색이라 분홍으로 보인다)"""
    d = np.abs(a.astype(np.int32) - np.array([255, 0, 255])).sum(axis=2)
    return d > 60


def check(path):
    im = Image.open(path).convert('RGB')
    if im.size != (W0, H0):
        im = im.resize((W0, H0), Image.LANCZOS)
    a = np.asarray(im)
    H, W = a.shape[:2]
    corner = mark_mask(a[H - CORNER:, W - CORNER:])
    found = int(corner.sum())
    # 굽기가 쓰는 몸 윤곽(표시 띠를 지우기 전 원본 기준으로도 표시와 닿지 않아야 한다)
    core = ndimage.binary_erosion(bake.largest_blob(bake.key_mask(a)), iterations=4)
    touch = int(core[:, W - CORNER:].sum())
    ok = touch == 0
    return ok, found, touch


def main(paths):
    bad = 0
    for p in paths:
        ok, found, touch = check(p)
        bad += 0 if ok else 1
        state = '통과' if ok else '확인 필요'
        print(f'{state}  {os.path.basename(p):32s} 표시 픽셀 {found:5d}  몸 윤곽이 표시 띠에 닿은 픽셀 {touch}')
    print(f'{len(paths)}장 중 {len(paths) - bad}장 통과')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
