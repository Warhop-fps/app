# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: ST-1 말뚝건(sk_stake)의 1인칭 모형과 상점 그림. 공용 생성기 special.py의 'sk_stake' 값으로 만든다(모양·색은 그 파일에서 고친다).
#
#   node tools/models/weapons/build.mjs sk_stake

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import special  # noqa: E402

special.build('sk_stake', kit.out_dir())
