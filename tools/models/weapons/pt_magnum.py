# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: M-44 매그넘(pt_magnum)의 1인칭 모형과 상점 그림. 공용 생성기 handgun.py의 'pt_magnum' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs pt_magnum

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import handgun  # noqa: E402

handgun.build('pt_magnum', kit.out_dir())
