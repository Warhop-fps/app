# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 무한의 매그넘(pt_inf, 좀비 물량 막기 전설 증강 전용)의 1인칭 모형과 상점 그림. 공용 생성기 handgun.py의 'pt_inf' 값으로 만든다
#          (M-44 매그넘과 같은 모양에 금빛 뼈대·검은 손잡이, 모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs pt_inf

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import handgun  # noqa: E402

handgun.build('pt_inf', kit.out_dir())
