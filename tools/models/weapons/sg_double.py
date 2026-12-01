# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: DB-2 쌍발(sg_double)의 1인칭 모형과 상점 그림. 공용 생성기 shotgun.py의 'sg_double' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs sg_double

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import shotgun  # noqa: E402

shotgun.build('sg_double', kit.out_dir())
