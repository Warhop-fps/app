# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: M-7 연막탄(gr_smoke)의 1인칭 모형과 상점 그림. 공용 생성기 thrown.py의 'gr_smoke' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs gr_smoke

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import thrown  # noqa: E402

thrown.build('gr_smoke', kit.out_dir())
