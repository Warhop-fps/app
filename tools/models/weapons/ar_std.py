# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: RX-4 돌격소총(ar_std) 1인칭 모형. 공용 생성기 rifle.py에 js/weapons/viewmodel.js BUILDERS.ar_std와 같은 값을 준다(색·포인트는 콘셉트 그림 기준).
#
#   node tools/models/weapons/build.mjs ar_std

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rifle  # noqa: E402

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(os.getcwd(), 'assets', 'models', 'weapons')
os.makedirs(OUT, exist_ok=True)
rifle.build(dict(wid='ar_std', guardLen=0.23, barrel=0.165, barrelR=0.0095, muzzle='flash', magLen=1.0, magCurve=0.05, stock='fixed', optic='holo',
                body='cerakote', furn='polymer', accent=(0.46, 0.20, 0.05), accentAt='mag'), OUT)
