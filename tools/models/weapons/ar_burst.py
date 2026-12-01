# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: BR-3 트리플(ar_burst)의 1인칭 모형과 상점 그림. 공용 생성기 rifle.py의 'ar_burst' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs ar_burst

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import rifle  # noqa: E402

rifle.build('ar_burst', kit.out_dir())
