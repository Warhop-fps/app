# Date: 06NOV2026
# Author: Minkyu Jung
# Purpose: 대원 콘셉트 그림(앞모습 왼쪽 + 뒷모습 오른쪽, 밝은 회색 바탕)에서 앞모습을 오려 상점·마이페이지·친구 목록 초상 webp를 만든다.
#          회색 바탕을 매끄러운 면으로 맞춰 바탕과의 색 거리로 부드러운 윤곽 마스크를 얻고, 게임 카드 바탕(어두운 남색 그라데이션)에 얹는다.
#          카드(머리부터 허벅지 가운데, 480x640)와 얼굴(머리와 어깨, 256x256)을 assets/ui/operators/에 쓰고 js/engine/operator-portraits.js 목록을 다시 만든다.
#
#   npm run portraits                              콘셉트 폴더의 모든 대원
#   npm run portraits -- av_vector av_titan        이 대원만(나머지 파일은 그대로, 목록은 폴더 전체로 다시 만든다)
#   npm run portraits -- --list                    오리지 않고 목록만 다시 만든다
#   --src <폴더>                                   콘셉트 그림 폴더(기본: 환경 변수 OPERATOR_CONCEPTS, 없으면 E:/ai-folder/_cache/operator-concepts)
#   --hero <폴더>                                  대원마다 다른 자세의 초상 폴더(기본: OPERATOR_HEROES, 없으면 E:/ai-folder/_cache/operator-hero). 있는 대원은 콘셉트 그림 대신 이것으로 만든다
#   --preview <폴더>                               마스크·자른 자리 확인용 그림을 그 폴더에 쓴다
#   필요: Pillow(webp), numpy, scipy
import hashlib
import io
import os
import re
import sys

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_DIR = os.path.join(ROOT, 'assets', 'ui', 'operators')
LIST_FILE = os.path.join(ROOT, 'js', 'engine', 'operator-portraits.js')
DEFAULT_SRC = os.environ.get('OPERATOR_CONCEPTS') or 'E:/ai-folder/_cache/operator-concepts'
# 대원마다 다른 자세의 초상(3:4, 어두운 남색 바탕). 있으면 콘셉트 그림 대신 이것을 쓴다
DEFAULT_HERO = os.environ.get('OPERATOR_HEROES') or 'E:/ai-folder/_cache/operator-hero'

CARD = (480, 640)          # 상점 초상 칸(120x160)과 같은 3:4
FACE = 256
CARD_MAX = 60 * 1024       # 바이트 상한
FACE_MAX = 24 * 1024
SS = 2                     # 바탕과 합성은 2배로 하고 마지막에 줄인다
CHOKE = 2                  # 윤곽을 안으로 깎는 픽셀(원본 그림의 밝은 후광이 비치지 않게)


# ---------- 바탕 면 맞추기와 마스크 ----------

def poly_terms(xs, ys):
    """x 2차 × y 3차 다항식 항(정규화 좌표)"""
    return np.stack([np.ones_like(xs), xs, xs * xs, ys, ys * ys, ys ** 3, xs * ys, xs * xs * ys, xs * ys * ys], axis=-1)


def fit_background(rgb):
    """회색 바탕을 매끄러운 다항식 면으로 맞춘다. 처음에는 가장자리 띠로, 그 뒤 바탕으로 보이는 픽셀로 두 번 다시 맞춘다"""
    h, w, _ = rgb.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    X, Y = xx / w, yy / h
    T = poly_terms(X, Y)
    sel = np.zeros((h, w), bool)
    sel[:, : max(8, w // 20)] = True
    sel[:, w - max(8, w // 20):] = True
    sel[: max(6, h // 40), :] = True
    bg = None
    for _ in range(3):
        idx = np.flatnonzero(sel.ravel())
        if idx.size > 60000:
            idx = idx[:: idx.size // 60000]
        A = T.reshape(-1, T.shape[-1])[idx]
        coef = np.linalg.lstsq(A, rgb.reshape(-1, 3)[idx], rcond=None)[0]
        bg = T @ coef
        diff = np.abs(rgb - bg).max(axis=-1)
        sel = diff < 10
    return bg


def figure_mask(rgb, bg):
    """바탕과의 색 거리 → 0..1 부드러운 마스크. 인물 덩어리만 남기고, 안쪽 구멍은 바탕 색 그대로인 큰 구멍(팔과 몸 사이)만 빼고 메운다"""
    diff = np.abs(rgb - bg).max(axis=-1)
    # 바탕 면 맞춤의 잔차는 살짝 흐리면 99%가 4.5 아래다. 밝은 흰 옷의 평평한 곳도 6은 넘는다
    # (발밑 그림자도 들어오지만 카드·얼굴은 허벅지 위만 쓰고, 키는 뚜렷한 부분으로 잰다)
    smooth = ndimage.gaussian_filter(diff, 1.5)
    # 옷이 어두워 바탕과 크게 다른 대원은 문턱을 올려 몸 가까이 드리운 회색 그늘(팔과 몸 사이 틈)이 인물로 들어오지 않게 한다
    first = smooth > 6
    thr = float(np.clip(0.12 * np.median(smooth[first]), 6.0, 14.0)) if first.any() else 6.0
    if os.environ.get('PORTRAIT_DEBUG'):
        print(f'  문턱 {thr:.1f}')
    core = ndimage.binary_opening(smooth > thr, iterations=2)
    lab, n = ndimage.label(core)
    if n == 0:
        raise RuntimeError('인물을 찾지 못했어요')
    sizes = ndimage.sum(core, lab, range(1, n + 1))
    main = int(np.argmax(sizes)) + 1
    objs = ndimage.find_objects(lab)
    my, mx = objs[main - 1]
    keep = np.zeros(n + 1, bool)
    keep[main] = True
    for i, sl in enumerate(objs, 1):
        # 몸에서 떨어진 큰 조각(손에 든 것 등)은 인물 상자 안에 있을 때만 남긴다(가장자리 바닥 얼룩은 버린다)
        if i != main and sl is not None and sizes[i - 1] >= sizes[main - 1] * 0.01 \
                and sl[1].start >= mx.start and sl[1].stop <= mx.stop and sl[0].stop <= my.stop:
            keep[i] = True
    solid = ndimage.binary_closing(keep[lab], iterations=2)
    filled = ndimage.binary_fill_holes(solid)
    hl, hn = ndimage.label(filled & ~solid)
    if hn:
        idx = list(range(1, hn + 1))
        hsize = ndimage.sum(np.ones_like(diff), hl, idx)
        hmed = ndimage.median(smooth, hl, idx)
        # 구멍을 둘러싼 띠(인물 쪽)의 색 거리: 어두운 옷 사이의 회색 틈은 둘레보다 훨씬 바탕에 가깝다(흰 옷 속 평평한 곳은 둘레와 비슷하다)
        ring_lab = np.where(solid, ndimage.grey_dilation(hl, size=(7, 7)), 0)
        rmed = ndimage.median(smooth, ring_lab, idx)
        back = np.zeros(hn + 1, bool)
        for i, (sz, md, rm) in enumerate(zip(hsize, hmed, rmed), 1):
            back[i] = sz > 40 and (md < 3.8 or (md < 9 and md < 0.15 * rm))
            if os.environ.get('PORTRAIT_DEBUG') and sz > 40:
                print(f'  구멍 {i}: {int(sz)}px 거리 중앙값 {md:.1f}, 둘레 {rm:.1f} → {"바탕" if back[i] else "메움"}')
        filled &= ~back[hl]
    solid = filled
    # 부드러운 가장자리: 단단한 마스크 안쪽은 1, 윤곽 띠는 흐리지 않은 색 거리로 알파를 정한 뒤 살짝 흐린다
    # 부드러운 가장자리: 단단한 마스크를 흐려 계단을 없애고 반 픽셀쯤 안으로 조인다(원본 바탕의 밝은 띠가 비치지 않게)
    choke = ndimage.binary_erosion(solid, iterations=CHOKE) if CHOKE else solid
    alpha = np.clip((ndimage.gaussian_filter(choke.astype(np.float64), 1.0) - 0.2) / 0.6, 0.0, 1.0)
    return alpha, solid


# ---------- 게임 카드 바탕 ----------

def backdrop(w, h, glow_y):
    """fps.css .sk-av-art과 맞춘 어두운 남색 세로 그라데이션 + 인물 뒤 은은한 중립 빛 + 가장자리 어둡게"""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    t = yy / max(1, h - 1)
    top, mid, bot = np.array([27, 42, 68.0]), np.array([15, 24, 40.0]), np.array([7, 11, 19.0])
    k = np.clip(t / 0.55, 0, 1)[..., None]
    k2 = np.clip((t - 0.55) / 0.45, 0, 1)[..., None]
    col = np.where(t[..., None] < 0.55, top + (mid - top) * k, mid + (bot - mid) * k2)
    r = np.hypot((xx - w * 0.5) / (max(w, h) * 0.55), (yy - h * glow_y) / (max(w, h) * 0.55))
    glow = np.clip(1 - r, 0, 1) ** 2 * 0.22
    col = col + (np.array([190, 205, 230.0]) - col) * glow[..., None]
    v = np.hypot((xx - w * 0.5) / (w * 0.75), (yy - h * 0.45) / (h * 0.8))
    col *= (1 - 0.45 * np.clip(v - 0.55, 0, 1) ** 1.2)[..., None]
    return col


def bottom_fade(img, frac):
    """카드 아래를 카드 바닥색으로 녹인다(허벅지에서 끊긴 자리가 자연스럽게)"""
    h = img.shape[0]
    y0 = int(h * (1 - frac))
    t = np.clip((np.arange(h) - y0) / max(1, h - y0), 0, 1) ** 1.3
    base = np.array([7, 11, 19.0])
    a = (t * 0.92)[:, None, None]
    return img * (1 - a) + base * a


# ---------- 자르기와 합성 ----------

def crop_rgba(fg, alpha, box, out_w, out_h):
    """box = (x0, y0, x1, y1) 소수 좌표. 그림 밖은 투명. 미리 곱한 알파로 Lanczos 확대해 가장자리 색이 번지지 않게 한다 → (미리 곱한 색, 알파)"""
    pre = np.dstack([fg * alpha[..., None], alpha * 255.0])
    im = Image.fromarray(np.clip(pre, 0, 255).astype(np.uint8))
    x0, y0, x1, y1 = box
    big = im.transform((out_w, out_h), Image.Transform.EXTENT, (x0, y0, x1, y1), resample=Image.Resampling.BICUBIC) \
        if (x1 - x0) > out_w else None
    if big is None:
        # 확대: 먼저 정수 좌표로 넉넉히 자른 뒤 Lanczos로 키운다(EXTENT는 Lanczos를 받지 않는다)
        ix0, iy0 = int(np.floor(x0)), int(np.floor(y0))
        ix1, iy1 = int(np.ceil(x1)), int(np.ceil(y1))
        sub = im.crop((ix0, iy0, ix1, iy1))
        sx, sy = out_w / (x1 - x0), out_h / (y1 - y0)
        full = sub.resize((max(1, round((ix1 - ix0) * sx)), max(1, round((iy1 - iy0) * sy))), Image.Resampling.LANCZOS)
        ox, oy = round((x0 - ix0) * sx), round((y0 - iy0) * sy)
        big = full.crop((ox, oy, ox + out_w, oy + out_h))
    arr = np.asarray(big).astype(np.float64)
    a = arr[..., 3:4] / 255.0
    # 미리 곱한 색 그대로 돌려준다(알파로 나누면 Lanczos가 넘친 가장자리에서 밝은 점이 생긴다)
    a = np.clip(a, 0.0, 1.0)
    pre = np.clip(arr[..., :3], 0, a * 255.0)
    return pre, a[..., 0]


def compose(fg, alpha, box, w, h, glow_y, fade):
    W, H = w * SS, h * SS
    pre, a = crop_rgba(fg, alpha, box, W, H)
    bg = backdrop(W, H, glow_y)
    out = bg * (1 - a[..., None]) + pre
    if fade > 0:
        out = bottom_fade(out, fade)
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).resize((w, h), Image.Resampling.LANCZOS)
    return im.filter(ImageFilter.UnsharpMask(radius=1.1, percent=55, threshold=2))


def encode(im, path, limit):
    data = None
    for q in range(88, 40, -4):
        buf = io.BytesIO()
        im.save(buf, 'WEBP', quality=q, method=6)
        data = buf.getvalue()
        if len(data) <= limit:
            break
    with open(path, 'wb') as f:
        f.write(data)
    return len(data), q


def process(src_path, out_id, preview=None):
    img = Image.open(src_path).convert('RGB')
    full = np.asarray(img).astype(np.float64)
    H0, W0, _ = full.shape
    # 앞모습 = 왼쪽 절반(오른쪽 아래의 작은 표식은 오른쪽 절반이라 쓰지 않는다). 가운데 이음매를 피해 조금 덜 쓴다
    half = full[:, : int(W0 * 0.49)]
    bg = fit_background(half)
    alpha, solid = figure_mask(half, bg)
    fg = half
    # 키는 뚜렷한 부분(발밑 그림자 제외)으로 잰다
    strict = solid & (np.abs(half - bg).max(axis=-1) > 24)
    rows = np.flatnonzero(strict.sum(axis=1) > 2)
    top, bottom = rows[0], rows[-1]
    fh = bottom - top + 1
    # 머리 가운데(위 13%의 마스크 무게 중심)와 몸 가운데(어깨~허리)의 가로 위치
    head = solid[top: top + int(fh * 0.13)]
    hx = float(np.mean(np.nonzero(head)[1]))
    torso = solid[top + int(fh * 0.15): top + int(fh * 0.45)]
    tx = float(np.mean(np.nonzero(torso)[1]))
    # 카드: 머리 위 여백 4%부터 허벅지 가운데(키의 약 58%)까지, 3:4
    cy0 = top - fh * 0.045
    cy1 = top + fh * 0.585
    ch = cy1 - cy0
    cw = ch * CARD[0] / CARD[1]
    cx = tx * 0.6 + hx * 0.4
    card_box = (cx - cw / 2, cy0, cx + cw / 2, cy1)
    # 얼굴: 머리와 어깨, 얼굴 가운데(키의 약 7%)가 위에서 40%쯤 오게
    fs = fh * 0.255
    fy0 = top + fh * 0.075 - fs * 0.40
    face_box = (hx - fs / 2, fy0, hx + fs / 2, fy0 + fs)
    card = compose(fg, alpha, card_box, CARD[0], CARD[1], 0.34, 0.22)
    face = compose(fg, alpha, face_box, FACE, FACE, 0.40, 0.0)
    os.makedirs(OUT_DIR, exist_ok=True)
    cb, cq = encode(card, os.path.join(OUT_DIR, f'{out_id}.webp'), CARD_MAX)
    fb, fq = encode(face, os.path.join(OUT_DIR, f'{out_id}.face.webp'), FACE_MAX)
    if preview:
        os.makedirs(preview, exist_ok=True)
        m = (alpha * 255).astype(np.uint8)
        Image.fromarray(m).save(os.path.join(preview, f'{out_id}.mask.png'))
    scale = CARD[1] / ch
    print(f'[portraits] {out_id}: 인물 높이 {fh}px, 카드 {cb / 1024:.1f} KB(q{cq}, 확대 {scale:.2f}배), 얼굴 {fb / 1024:.1f} KB(q{fq}, 확대 {FACE / fs:.2f}배)')


def hero_boxes(img):
    """자세 초상에서 카드(3:4, 오른쪽 아래 표식을 뺀다)와 얼굴(살색 덩어리 중 가장 위) 자리"""
    W, H = img.size
    cw = int(W * 0.87)
    ch = int(cw * 4 / 3)
    if ch > H:
        ch = H
        cw = int(ch * 3 / 4)
    x0 = max(0, (W - cw) // 2 - int(W * 0.06))
    card = (x0, 0, x0 + cw, ch)
    a = np.asarray(img.convert('YCbCr')).astype(np.int32)
    y, cb, cr = a[..., 0], a[..., 1], a[..., 2]
    skin = (cr > 135) & (cr < 175) & (cb > 80) & (cb < 130) & (y > 60)
    skin[int(H * 0.55):] = False
    skin = ndimage.binary_opening(skin, iterations=3)
    lab, n = ndimage.label(skin)
    if n:
        sizes = ndimage.sum(skin, lab, range(1, n + 1))
        big = [i for i in range(n) if sizes[i] >= sizes.max() * 0.25]
        cys = ndimage.center_of_mass(skin, lab, [i + 1 for i in big])
        k = big[int(np.argmin([c[0] for c in cys]))] + 1
        ys, xs = np.nonzero(lab == k)
        cx, cy, fh = xs.mean(), ys.mean(), ys.max() - ys.min()
    else:
        cx, cy, fh = W / 2, H * 0.25, H * 0.15
    s = max(fh * 2.0, W * 0.38)
    fx0 = min(max(0, cx - s / 2), W - s)
    fy0 = min(max(0, cy - s * 0.45), H - s)
    face = (int(fx0), int(fy0), int(fx0 + s), int(fy0 + s))
    return card, face


def process_hero(src_path, out_id):
    img = Image.open(src_path).convert('RGB')
    card_box, face_box = hero_boxes(img)
    card = img.crop(card_box).resize(CARD, Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.2, 40, 2))
    face = img.crop(face_box).resize((FACE, FACE), Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.0, 40, 2))
    os.makedirs(OUT_DIR, exist_ok=True)
    cb, cq = encode(card, os.path.join(OUT_DIR, f'{out_id}.webp'), CARD_MAX)
    fb, fq = encode(face, os.path.join(OUT_DIR, f'{out_id}.face.webp'), FACE_MAX)
    print(f'[portraits] {out_id}: 자세 초상, 카드 {cb / 1024:.1f} KB(q{cq}), 얼굴 {fb / 1024:.1f} KB(q{fq})')


# ---------- 목록 모듈 ----------

LIST_TEMPLATE = """/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 미리 만든 대원 초상 목록(tools/portraits/cut.py가 만든다, 손으로 고치지 말 것). 대원 id → 파일 내용 해시(캐시 깨기).
 *          목록에 있는 대원은 assets/ui/operators/의 webp(콘셉트 그림에서 오린 앞모습)를 쓰고, 없는 대원(새 대원 등)은 게임이 실시간으로 그린다(engine/avatars.js).
 */
/** 대원 id → 해시 8자리. 다시 만들기: npm run portraits (docs/art/CHARACTER_ART.md 13절) */
export const OPERATOR_PORTRAITS = Object.freeze({
%s
});

/**
 * 미리 만든 초상 주소. kind = 'card'(480x640, 기본) | 'face'(256x256). 팀과 상관없이 같은 그림이다. 목록에 없는 대원이면 null(실시간으로 그린다)
 * @param {string} id 대원 id
 * @param {string} [team] 팀 id(쓰지 않는다. 실시간 초상과 같은 모양으로 부르게 받는다)
 * @param {string} [kind]
 */
export function operatorPortraitUrl(id, team, kind = 'card') {
  const h = Object.prototype.hasOwnProperty.call(OPERATOR_PORTRAITS, id) ? OPERATOR_PORTRAITS[id] : null;
  if (!h) return null;
  const name = id + (kind === 'face' ? '.face' : '') + '.webp';
  return new URL('../../assets/ui/operators/' + name + '?v=' + h, import.meta.url).href;
}
"""


def write_list():
    files = set(os.listdir(OUT_DIR)) if os.path.isdir(OUT_DIR) else set()
    entries = []
    for id_ in sorted({f.split('.')[0] for f in files if re.match(r'^[a-z0-9_]+\.', f)}):
        names = [f'{id_}.webp', f'{id_}.face.webp']
        if not all(n in files for n in names):
            print(f'[portraits] {id_}: 카드·얼굴이 다 있지 않아 목록에서 뺀다')
            continue
        h = hashlib.sha1()
        for n in names:
            with open(os.path.join(OUT_DIR, n), 'rb') as f:
                h.update(f.read())
        entries.append((id_, h.hexdigest()[:8]))
    body = ',\n'.join(f"  {i}: '{h}'" for i, h in entries)
    with open(LIST_FILE, 'w', encoding='utf-8', newline='\n') as f:
        f.write(LIST_TEMPLATE % body)
    print(f'[portraits] 목록에 대원 {len(entries)}명: {LIST_FILE}')


def main(argv):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    src, hero, preview, ids, list_only = DEFAULT_SRC, DEFAULT_HERO, None, [], False
    it = iter(argv)
    for a in it:
        if a == '--src':
            src = next(it)
        elif a == '--hero':
            hero = next(it)
        elif a == '--preview':
            preview = next(it)
        elif a == '--list':
            list_only = True
        elif a.startswith('--'):
            raise SystemExit(f'모르는 옵션: {a}')
        else:
            ids.append(a)
    failed = 0
    if not list_only:
        if not os.path.isdir(src):
            raise SystemExit(f'콘셉트 그림 폴더가 없어요: {src} (--src 또는 OPERATOR_CONCEPTS)')
        def pngs(d):
            return set(f[:-4] for f in os.listdir(d) if re.match(r'^[a-z0-9_]+\.png$', f)) if os.path.isdir(d) else set()
        have, heroes = pngs(src), pngs(hero)
        for id_ in ids or sorted(have | heroes):
            if id_ not in have and id_ not in heroes:
                print(f'[portraits] {id_}: 콘셉트 그림이 없어 건너뛴다(게임은 실시간 초상을 쓴다)')
                continue
            try:
                if id_ in heroes:
                    process_hero(os.path.join(hero, id_ + '.png'), id_)
                else:
                    process(os.path.join(src, id_ + '.png'), id_, preview)
            except Exception as e:  # 한 장이 실패해도 나머지는 만든다
                print(f'[portraits] {id_}: 실패 {e}')
                failed += 1
    write_list()
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
