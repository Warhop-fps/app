# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: bake.py와 같지만 윤곽 상자를 잴 때 가는 부분(안테나)을 빼고, 옆 칸 가로 폭을 몸통(--side-body)·머리띠(--side-head)·정강이(--side-legs) 높이에서만 잰다.
#          그림 도구가 옆모습에 주머니·챙·포니테일을 넓게 그려 옆 칸 가로 배율이 틀어질 때 쓴다(2026-12-02 대원 덧칠에서 씀).
#   python tools/paint/bake_fit.py <bake.py와 같은 인자> [--thin K] [--side-body|--side-head|--side-legs]
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bake
import numpy as np
from scipy import ndimage

argv = sys.argv[1:]
k = 16
if '--thin' in argv:
    i = argv.index('--thin')
    k = int(argv[i + 1])
    del argv[i:i + 2]
side_body = '--side-body' in argv
if side_body:
    argv.remove('--side-body')
# --side-head: side-cell column extent from the head band only (10-22% of height), for bulky painted bodies
side_head = '--side-head' in argv
if side_head:
    argv.remove('--side-head')
# --side-legs: side-cell column extent from the lower legs and boots only (bottom 35%)
side_legs = '--side-legs' in argv
if side_legs:
    argv.remove('--side-legs')
_orig = bake.bbox


def bbox_thick(mask):
    side = mask.shape[1] < 500
    # side cells (narrow, no arms): also drop thin diagonal parts for the column fit
    if side:
        m = ndimage.binary_opening(mask, iterations=4)
        if m.any():
            mask = m
    rows = np.nonzero(mask.sum(axis=1) >= k)[0]
    if len(rows) == 0:
        return _orig(mask)
    r0, r1 = rows.min(), rows.max() + 1
    colmask = mask
    if side and side_body:
        colmask = mask[r0 + int((r1 - r0) * 0.25):r1]
    if side and side_head:
        colmask = mask[r0 + int((r1 - r0) * 0.10):r0 + int((r1 - r0) * 0.22)]
    if side and side_legs:
        colmask = mask[r0 + int((r1 - r0) * 0.65):r1]
    cols = np.nonzero(colmask.sum(axis=0) >= 1)[0]
    if len(cols) == 0:
        return _orig(mask)
    return cols.min(), r0, cols.max() + 1, r1


bake.bbox = bbox_thick
bake.main(argv)
