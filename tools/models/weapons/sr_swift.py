# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: S-3 스위프트(sr_swift)의 1인칭 모형과 상점 그림. 공용 생성기 sniper.py의 'sr_swift' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs sr_swift

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import sniper  # noqa: E402

sniper.build('sr_swift', kit.out_dir())
