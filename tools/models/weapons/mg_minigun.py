# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: MN-6 미니건(mg_minigun)의 1인칭 모형과 상점 그림. 공용 생성기 heavy.py의 'mg_minigun' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs mg_minigun

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import heavy  # noqa: E402

heavy.build('mg_minigun', kit.out_dir())
