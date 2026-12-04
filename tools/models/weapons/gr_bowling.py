import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
import thrown

thrown.build('gr_bowling', kit.out_dir())
