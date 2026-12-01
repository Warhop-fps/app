# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: TX-3 투척 도끼(th_axe)의 1인칭 모형과 상점 그림. 공용 생성기 thrown.py의 'th_axe' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs th_axe

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import thrown  # noqa: E402

thrown.build('th_axe', kit.out_dir())
