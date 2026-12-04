# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 투척 무기 생성기(gr_frag 수류탄, gr_smoke 연막탄, gr_flash 섬광탄, th_axe 투척 도끼). 콘셉트 그림이 없어 총과 같은 언어
#          (무광 국방색·건메탈 + 작은 포인트 색 띠 하나, 글자 없음)로 설계했다. 손이 감싸는 몸통 반지름·신관·핀 자리는
#          js/weapons/viewmodel.js의 buildGrFrag·buildGrCan·buildThAxe와 같다. 움직이는 부품: 수류탄류 = nade(몸통 전체)·pin / 도끼 = axe.

import math

import kit
import gunparts as gp
from kit import box, boxes, cut, cutter_box, cyl, empty, finish, lathe, plain, profile, section


def _fuze(top, lever_x, lever_len, ST, DK):
    """신관·안전 손잡이. top = 몸통 윗면 높이. 돌려주는 값 = 만든 메시들(몸통 'nade'에 합친다)"""
    objs = [lathe('fuze', [(0, 0.0), (0.013, 0.0), (0.013, 0.006), (0.0105, 0.009), (0.0105, 0.022), (0.008, 0.026), (0, 0.026)], ST, 'y', 12, (0, top, 0)),
            box('lever_top', (0.03, 0.0045, 0.013), (lever_x / 2 - 0.004, top + 0.0245, 0), DK, bev=0.001)]
    lv = box('lever', (0.0045, lever_len, 0.013), (lever_x, top + 0.024 - lever_len / 2, 0), DK, bev=0.001)
    objs.append(kit.rot(lv, 'z', -5, (lever_x, top + 0.024, 0)))
    return objs


def _pin(px, py, ST):
    """안전핀(부품 'pin'): 가로 핀 + 당기는 고리. 묶음 자리 = (px, py, 0)"""
    rod = cyl('pin', 0.0016, 0.028, (px, py, 0), ST, 'x', 6, bev=0)
    ring = lathe('pin_ring', [(0.0122, -0.0016), (0.0122, 0.0016), (0.0092, 0.0016), (0.0092, -0.0016)], ST, 'z', 14, (px + 0.024, py, 0))
    return kit.group('pin', [rod, ring])


def _frag(out):
    OD, DK, ST = finish('od'), finish('cerakote'), finish('steel')
    AC = finish('accent', (0.62, 0.48, 0.05))
    # 달걀꼴 몸통(가운데 반지름 0.0332 = 손이 감싸는 굵기), 가로 홈 둘, 위쪽 노란 띠(포인트)
    r = 0.0332
    pts = [(0, -0.041)] + [(r * math.sin(math.radians(a)) * (0.94 if abs(a - 90) > 40 else 1.0), -0.041 + 0.082 * (1 - math.cos(math.radians(a))) / 2) for a in range(15, 180, 15)] + [(0, 0.041)]
    body = lathe('nade', pts, OD, 'y', 20, (0, 0, 0))
    objs = [body]
    for y in (-0.014, 0.01):
        objs.append(lathe('groove', [(r + 0.0006, y - 0.0014), (r + 0.0006, y + 0.0014), (r - 0.003, y + 0.0014), (r - 0.003, y - 0.0014)], DK, 'y', 20, (0, 0, 0)))
    objs.append(lathe('band', [(0.0246, 0.027), (0.0192, 0.0335), (0.017, 0.0335), (0.0225, 0.027)], AC, 'y', 20, (0, 0, 0)))
    objs += _fuze(0.039, -0.034, 0.072, ST, DK)
    kit.group('nade', objs)
    _pin(0.012, 0.058, ST)
    empty('muzzle', (0, 0.07, 0))
    kit.bake_and_export('gr_frag', out, size=512, parts=('nade', 'pin'), thumb_dir=(-0.35, 1.0, 0.25), thumb_ortho=False)


def _can(wid, out, body_fin, accent, holes):
    BODY, DK, ST = finish(body_fin), finish('cerakote'), finish('steel')
    AC = finish('accent', accent)
    r, h = 0.027, 0.098
    body = lathe('nade', [(0, -h / 2), (r - 0.002, -h / 2), (r, -h / 2 + 0.002), (r, h / 2 - 0.002), (r - 0.002, h / 2), (0, h / 2)], BODY, 'y', 20, (0, 0, 0))
    objs = [body]
    if holes:                                            # 섬광탄: 옆구리의 어두운 구멍 두 줄(빛이 새는 곳). 몸통을 깎지 않고 얕은 마개로 그린다
        for k in range(6):
            for y in (-0.02, 0.004):
                d = cyl('port', 0.0048, 0.0016, (r - 0.0002, y, 0), DK, 'x', 10, bev=0)
                objs.append(kit.rot(d, 'y', k * 60 + (30 if y > 0 else 0), (0, 0, 0)))
    for y, t in ((-h / 2 + 0.004, 0.008), (h / 2 - 0.004, 0.008)):       # 위아래 테(섬광탄은 육각)
        objs.append(lathe('rim', [(r + 0.0016, y - t / 2), (r + 0.0016, y + t / 2), (r - 0.004, y + t / 2), (r - 0.004, y - t / 2)], DK, 'y', 6 if holes else 20, (0, 0, 0)))
    objs.append(lathe('band', [(r + 0.0005, 0.024), (r + 0.0005, 0.034), (r - 0.002, 0.034), (r - 0.002, 0.024)], AC, 'y', 20, (0, 0, 0)))
    objs += _fuze(h / 2, -0.03, 0.082, ST, DK)
    kit.group('nade', objs)
    _pin(0.012, 0.061, ST)
    empty('muzzle', (0, 0.075, 0))
    kit.bake_and_export(wid, out, size=512, parts=('nade', 'pin'), thumb_dir=(-0.35, 1.0, 0.25), thumb_ortho=False)


def _axe(out):
    DK, PO, GR, ST, BL = finish('cerakote'), finish('polymer'), finish('grip'), finish('steel'), finish('blued')
    AC = finish('accent', (0.62, 0.22, 0.04))
    B, ax, nx = (0.048, -0.135), (-0.32, 0.947), (0.947, 0.32)
    at = lambda s, w: (B[0] + ax[0] * s + nx[0] * w, B[1] + ax[1] * s + nx[1] * w)
    # 자루(아래 끝에서 위로, 권총 손잡이처럼 뒤로 젖혀진 축)·손잡이 감기·끝의 주황 고리(포인트)
    objs = [profile('axe', [at(0, 0.018), at(0.03, 0.0145), at(0.16, 0.013), at(0.262, 0.0115), at(0.262, -0.0115), at(0.16, -0.013), at(0.03, -0.0155), at(0, -0.019)], 0.02, PO,
                    bev=0.0042, seg=2, angle=25),
            profile('wrap', [at(0.022, 0.0158), at(0.14, 0.014), at(0.14, -0.014), at(0.022, -0.0168)], 0.0232, GR, bev=0.0034, seg=2, angle=25),
            lathe('lanyard', [(0.008, -0.002), (0.008, 0.002), (0.0045, 0.002), (0.0045, -0.002)], AC, 'x', 12, (0, at(0.008, 0)[1] - 0.004, at(0.008, 0)[0] + 0.004))]
    # 도끼머리: 자루 끝을 감싼 눈, 넓게 퍼지는 날(밝게 간 날끝), 뒤쪽 송곳
    objs.append(profile('eye', [(0.006, 0.132), (-0.058, 0.134), (-0.062, 0.094), (0.006, 0.096)], 0.026, BL, bev=0.002))
    spine = [(-0.056, 0.13), (-0.086, 0.142), (-0.108, 0.156), (-0.121, 0.141)]
    edge = [(-0.121, 0.141), (-0.1255, 0.106), (-0.119, 0.068), (-0.102, 0.056), (-0.08, 0.084), (-0.056, 0.097)]
    objs.append(profile('head', spine + edge[1:], 0.01, BL, bev=0.001, seg=1))
    objs.append(profile('head_edge', [(-0.108, 0.156), (-0.121, 0.141), (-0.1255, 0.106), (-0.119, 0.068), (-0.102, 0.056), (-0.1, 0.064), (-0.114, 0.076), (-0.1175, 0.106), (-0.114, 0.137), (-0.104, 0.148)],
                        0.0112, finish('bright'), bev=0.0006, seg=1))
    objs.append(profile('spike', [(0.004, 0.126), (0.036, 0.118), (0.05, 0.111), (0.036, 0.108), (0.004, 0.102)], 0.012, BL, bev=0.001, seg=1))
    kit.group('axe', objs)
    empty('muzzle', (0, 0.11, -0.13))
    kit.bake_and_export('th_axe', out, size=512, parts=('axe',))


def _molotov(out):
    glass = finish('accent', (0.34, 0.16, 0.055))
    paper = finish('accent', (0.84, 0.55, 0.15))
    rag = finish('grip')
    body = lathe('bottle', [(0, -0.07), (0.027, -0.07), (0.032, -0.061), (0.032, 0.037), (0.014, 0.054), (0.012, 0.087), (0, 0.087)], glass, 'y', 20, (0, 0, 0))
    label = cyl('band', 0.0324, 0.038, (0, -0.017, 0), paper, 'y', 20, bev=0)
    wick = box('wick', (0.017, 0.043, 0.013), (0.007, 0.101, 0), rag, bev=0.003)
    kit.group('nade', [body, label, wick])
    empty('muzzle', (0, 0.12, 0))
    kit.bake_and_export('gr_molotov', out, size=512, parts=('nade',))


def _bowling(out):
    shell = finish('accent', (0.23, 0.08, 0.52))
    dark = finish('cerakote')
    pts = [(0, -0.078)] + [(0.078 * math.sin(math.radians(a)), -0.078 * math.cos(math.radians(a))) for a in range(10, 180, 10)] + [(0, 0.078)]
    ball = lathe('ball', pts, shell, 'y', 24, (0, 0, 0))
    dots = [cyl('grip_mark', r, 0.002, (x, 0.075, z), dark, 'y', 10, bev=0) for x, z, r in ((-0.013, 0, 0.008), (0.013, 0, 0.008), (0, 0.019, 0.009))]
    kit.group('nade', [ball, *dots])
    empty('muzzle', (0, 0.079, 0))
    kit.bake_and_export('gr_bowling', out, size=512, parts=('nade',))


def build(wid, out):
    kit.reset()
    if wid == 'gr_frag':
        _frag(out)
    elif wid == 'gr_smoke':
        _can(wid, out, 'olive', (0.52, 0.56, 0.44), False)
    elif wid == 'gr_flash':
        _can(wid, out, 'lightgrey', (0.10, 0.36, 0.62), True)
    elif wid == 'gr_molotov':
        _molotov(out)
    elif wid == 'gr_bowling':
        _bowling(out)
    else:
        _axe(out)
