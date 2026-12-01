# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: GL-6 유탄 발사기(gl_m32)의 1인칭 모형과 상점 그림. 공용 생성기 launcher.py의 'gl_m32' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs gl_m32

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import launcher  # noqa: E402

launcher.build('gl_m32', kit.out_dir())
