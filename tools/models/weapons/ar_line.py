# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: LN-3 헤드라인(ar_line) 1인칭 모형. 공용 생성기 rifle.py에 js/weapons/viewmodel.js BUILDERS.ar_line와 같은 값을 준다(색·포인트는 콘셉트 그림 기준).
#
#   node tools/models/weapons/build.mjs ar_line

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rifle  # noqa: E402

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(os.getcwd(), 'assets', 'models', 'weapons')
os.makedirs(OUT, exist_ok=True)
rifle.build(dict(wid='ar_line', guardLen=0.3, barrel=0.235, barrelR=0.0078, guardW=0.046, muzzle='long', magLen=0.86, magCurve=0.02, stock='tube', optic='lpvo',
                body='lightgrey', furn='polymer', accent=(0.05, 0.50, 0.55), accentAt='sight'), OUT)
