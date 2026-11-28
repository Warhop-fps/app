# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: RX-9 스톰(ar_rapid) 1인칭 모형. 공용 생성기 rifle.py에 js/weapons/viewmodel.js BUILDERS.ar_rapid와 같은 값을 준다(색·포인트는 콘셉트 그림 기준).
#
#   node tools/models/weapons/build.mjs ar_rapid

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rifle  # noqa: E402

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(os.getcwd(), 'assets', 'models', 'weapons')
os.makedirs(OUT, exist_ok=True)
rifle.build(dict(wid='ar_rapid', guardLen=0.165, barrel=0.085, barrelR=0.0098, muzzle='comp', magLen=1.24, magCurve=0.07, stock='skeleton', optic='dot',
                body='cerakote', guardFin='tan', furn='tan', accent=(0.55, 0.06, 0.05), accentAt='sight'), OUT)
