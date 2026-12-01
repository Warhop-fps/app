# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: AG-8 공기총(pn_air)의 1인칭 모형과 상점 그림. 공용 생성기 special.py의 'pn_air' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs pn_air

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import special  # noqa: E402

special.build('pn_air', kit.out_dir())
