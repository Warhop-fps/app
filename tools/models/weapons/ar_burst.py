# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: BR-3 트리플(ar_burst) 1인칭 모형. 공용 생성기 rifle.py에 js/weapons/viewmodel.js BUILDERS.ar_burst와 같은 값을 준다(색·포인트는 콘셉트 그림 기준).
#
#   node tools/models/weapons/build.mjs ar_burst

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rifle  # noqa: E402

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(os.getcwd(), 'assets', 'models', 'weapons')
os.makedirs(OUT, exist_ok=True)
rifle.build(dict(wid='ar_burst', guardLen=0.145, barrel=0.115, barrelR=0.0098, muzzle='triple', magLen=0.96, magCurve=0.035, optic='holo', layout='bullpup',
                body='plum', furn='polymer', accent=(0.38, 0.20, 0.62), accentAt='line'), OUT)
