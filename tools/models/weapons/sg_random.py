import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
import shotgun

shotgun.build('sg_random', kit.out_dir())
