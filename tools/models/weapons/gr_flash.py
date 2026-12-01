# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: FL-9 섬광탄(gr_flash)의 1인칭 모형과 상점 그림. 공용 생성기 thrown.py의 'gr_flash' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs gr_flash

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import thrown  # noqa: E402

thrown.build('gr_flash', kit.out_dir())
