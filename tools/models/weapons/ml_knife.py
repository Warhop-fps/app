# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 호크빌 나이프(ml_knife)의 1인칭 모형과 상점 그림. 공용 생성기 blade.py의 'ml_knife' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs ml_knife

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import blade  # noqa: E402

blade.build('ml_knife', kit.out_dir())
