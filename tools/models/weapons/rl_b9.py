# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: BZ-9 바주카포(rl_b9)의 1인칭 모형과 상점 그림. 공용 생성기 launcher.py의 'rl_b9' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs rl_b9

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import launcher  # noqa: E402

launcher.build('rl_b9', kit.out_dir())
