# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: TW-2 쌍발 기관단총(sm_uzi_dual)의 1인칭 모형과 상점 그림. 공용 생성기 smg.py의 'sm_uzi_dual' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs sm_uzi_dual

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import smg  # noqa: E402

smg.build('sm_uzi_dual', kit.out_dir())
