"""Packs CC0 photo textures (Poly Haven, ambientCG) into small sheets. usage: textures.py <downloads> <scratch with trees.png> <out>"""
import sys, zipfile, io, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
D, S, O = sys.argv[1:4]
ph = lambda n, k='diff', s=512: Image.open(f'{D}/ph/{n}_{k}.jpg').convert('RGB').resize((s, s), Image.LANCZOS)
def acg(n, kind='Color', s=512):
    z = zipfile.ZipFile(f'{D}/acg/{n}.zip'); return Image.open(io.BytesIO(z.read([x for x in z.namelist() if kind in x][0]))).convert('RGB').resize((s, s), Image.LANCZOS)
def even(im, k=1.0, chroma=.6, low=70):
    """Flatten large blotches and centre on mid grey so the shader can set the colour and the photo supplies the detail."""
    a = np.asarray(im).astype(float); n = a.shape[0]; t = Image.fromarray(np.tile(a, (3, 3, 1)).astype('uint8')).filter(ImageFilter.GaussianBlur(low)); b = np.asarray(t).astype(float)[n:2*n, n:2*n]
    r = a / np.maximum(b, 8); g = r.mean(-1, keepdims=True); r = g + (r - g) * chroma; return np.clip(128 * (1 + (r - 1) * k), 0, 255).astype('uint8')
def sheet(ims, f, q=82): Image.fromarray(np.concatenate([np.asarray(i) for i in ims], 0).astype('uint8')).save(f'{O}/{f}', quality=q, method=6)
sheet([even(ph('grass_ground'), 1.1), even(ph('leafy_grass'), 1.25), even(ph('dirt_aerial_03'), 1.7), even(ph('coast_sand_01'), 1.3), even(ph('aerial_asphalt_01'), 1.3, .3, 160)], 'ground.webp')
# --- facades: RGB = wall photo, A = glass mask
R = random.Random(4); fac = []
def glass(im, lum, blue=0): a = np.asarray(im).astype(float); m = (a.mean(-1) < lum) | ((a[..., 2] - a[..., 0]) > blue if blue else False); return Image.fromarray((m * 255).astype('uint8')).filter(ImageFilter.MedianFilter(5))
f1 = acg('Facade001'); fac.append((f1, glass(f1, 400))); f6 = acg('Facade006'); fac.append((f6, glass(f6, 150))); f21 = acg('Facade021A'); fac.append((f21, glass(f21, 88)))
base = [ph('plastered_wall_04', s=1024), ph('clay_plaster', s=1024) if False else ph('concrete_floor_worn_001', s=1024)]
def flat(v): # one Mumbai apartment front, 4 bays x 4 floors, painted on photographed plaster
    P = np.asarray(base[v % 2]).astype(float); P = P / P.mean((0, 1)) * (218 if v != 2 else 196); im = Image.fromarray(np.clip(P, 0, 255).astype('uint8')); m = Image.new('L', (1024, 1024), 0); d = ImageDraw.Draw(im, 'RGBA'); dm = ImageDraw.Draw(m); C = 256
    for r in range(4):
        y = r * C; d.rectangle([0, y + 238, 1024, y + 246], fill=(120, 116, 110, 120)); d.rectangle([0, y + 246, 1024, y + 249], fill=(40, 38, 36, 110))
        for c in range(4):
            x = c * C
            def win(x0, y0, x1, y1, n=2):
                d.rectangle([x0 - 5, y0 - 5, x1 + 5, y1 + 5], fill=(235, 232, 225, 255)); dk = R.choice([(38, 48, 56), (52, 62, 68), (30, 36, 44), (70, 78, 80)]); d.rectangle([x0, y0, x1, y1], fill=dk + (255,)); dm.rectangle([x0, y0, x1, y1], fill=255)
                if R.random() < .55: h = R.uniform(.25, .8); q = R.choice([(196, 170, 130), (150, 90, 80), (120, 140, 150), (210, 205, 190)]); d.rectangle([x0, y0, x0 + (x1 - x0) * R.uniform(.25, .5), y0 + (y1 - y0) * h], fill=q + (170,))
                for i in range(1, n): xx = x0 + (x1 - x0) * i / n; d.rectangle([xx - 2, y0, xx + 2, y1], fill=(190, 188, 182, 255)); dm.rectangle([xx - 2, y0, xx + 2, y1], fill=0)
                d.rectangle([x0 - 16, y0 - 22, x1 + 16, y0 - 12], fill=(190, 186, 178, 255)); d.rectangle([x0 - 12, y0 - 12, x1 + 12, y0 + 6], fill=(20, 20, 24, 110))
                for i in range(5): sx = R.uniform(x0 - 14, x1 + 14); d.line([sx, y1 + 6, sx + R.uniform(-2, 2), y1 + R.uniform(24, 90)], fill=(50, 46, 40, 34), width=R.randint(3, 9))
            if v == 1 and c in (1, 2): # balcony with railing
                d.rectangle([x + 8, y + 30, x + 248, y + 232], fill=(64, 60, 58, 255)); win(x + 66, y + 76, x + 190, y + 226, 3) if True else 0
                d.rectangle([x + 2, y + 226, x + 254, y + 244], fill=(205, 200, 192, 255)); d.rectangle([x + 2, y + 158, x + 254, y + 166], fill=(170, 168, 164, 255))
                for i in range(18): d.rectangle([x + 8 + i * 14, y + 166, x + 11 + i * 14, y + 226], fill=(178, 176, 170, 255))
                if R.random() < .5:
                    for i in range(5): q = R.choice([(180, 60, 50), (60, 90, 150), (225, 222, 214), (200, 150, 60), (80, 130, 100)]); xx = x + 24 + i * 42; d.rectangle([xx, y + 128, xx + 30, y + 128 + R.randint(26, 58)], fill=q + (255,))
            else:
                win(x + 58, y + 78, x + 198, y + 182, 3 if v else 2)
                if v == 2:
                    for i in range(8): d.line([x + 58 + i * 20, y + 78, x + 58 + i * 20, y + 182], fill=(120, 110, 100, 220), width=2)
                if R.random() < .4: d.rectangle([x + 204, y + 176, x + 250, y + 210], fill=(214, 213, 208, 255)); d.ellipse([x + 210, y + 180, x + 236, y + 206], fill=(110, 112, 112, 255)); d.line([x + 226, y + 210, x + 226, y + 256], fill=(90, 90, 90, 160), width=2)
        for i in range(26): sx = R.uniform(0, 1024); d.line([sx, y, sx + R.uniform(-6, 6), y + R.uniform(30, 256)], fill=(58, 54, 46, R.randint(6, 24 if v else 14)), width=R.randint(4, 26))
    for x in (0, 512): d.line([x + 10, 0, x + 10, 1024], fill=(120, 118, 112, 255), width=7)
    return im.resize((512, 512), Image.LANCZOS), m.resize((512, 512), Image.LANCZOS)
for v in range(3): fac.append(flat(v))
sheet([i for i, _ in fac], 'facades.webp', 80); sheet([m.convert('RGB') for _, m in fac], 'glass.webp', 60)
# --- roofs: clay tiles, stained concrete, corrugated sheet
t = np.asarray(ph('clay_roof_tiles_02')).astype(float); t *= np.array([.80, .72, .74]); c = even(ph('aerial_asphalt_01'), 1.5, .3).astype(float) * 1.22
x = np.arange(512); s = np.sin(x / 512 * 2 * np.pi * 24); w = (150 + 44 * s)[None, :, None] * np.ones((512, 1, 3)); w *= even(ph('concrete_floor_worn_001'), 3.).astype(float) / 128; w[::128] *= .6
sheet([np.clip(t, 0, 255), np.clip(c, 0, 255), np.clip(w, 0, 255)], 'roofs.webp')
# --- runway, apron
Image.fromarray(even(ph('aerial_asphalt_01', s=1024), 1.25, .25, 300)).save(f'{O}/asphalt.webp', quality=80, method=6); ph('asphalt_02', 'nor_gl').save(f'{O}/asphalt_n.webp', quality=80, method=6)
Image.open(f'{D}/misc/waternormals.jpg').convert('RGB').resize((512, 512), Image.LANCZOS).save(f'{O}/water_n.webp', quality=88, method=6)
# --- cabin and cockpit
sheet([even(ph('denim_fabric_03'), 1.6, 0), even(ph('fabric_leather_02'), 1.0, 0), even(ph('dirty_carpet'), 1.1, .25)], 'cloth.webp', 80); ph('brown_leather', 'nor_gl').save(f'{O}/leather_n.webp', quality=80, method=6)
# --- trees: spread leaf colour into empty pixels, then keep alpha
im = Image.open(f'{S}/trees.png').convert('RGBA'); a = np.asarray(im).astype(float); al = a[..., 3:] / 255; acc = a[..., :3] * al; wt = al.copy(); rgb = a[..., :3].copy(); res = acc.copy(); rw = wt.copy()
for r in (2, 5, 12, 30, 70):
    b = np.dstack([np.asarray(Image.fromarray(np.dstack([acc, wt * 255])[..., i].clip(0, 255).astype('uint8')).filter(ImageFilter.GaussianBlur(r))).astype(float) for i in range(4)]); f = b[..., 3:] / 255; k = (rw < .02) & (f > .004); res = np.where(k, b[..., :3] / np.maximum(f, .004), res); rw = np.where(k, 1, rw)
rgb = np.where(al > .05, a[..., :3], res); Image.fromarray(np.dstack([np.clip(rgb, 0, 255), np.maximum(a[..., 3], 1)]).astype('uint8')).save(f'{O}/trees.webp', quality=82, method=6, alpha_quality=90, exact=True)
