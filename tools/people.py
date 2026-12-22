"""Bakes seated passengers from MakeHuman's CC0 assets. usage: people.py <mh dir> <out dir>"""
import sys, json, re, struct
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
D, OUT = sys.argv[1], sys.argv[2]; S = D + '/sys/'
def obj(p):
    v, t, f, g = [], [], [], ''
    for l in open(p, errors='ignore'):
        q = l.split()
        if not q: continue
        if q[0] == 'v': v.append([float(x) for x in q[1:4]])
        elif q[0] == 'vt': t.append([float(x) for x in q[1:3]])
        elif q[0] == 'f': f.append([tuple(int(x or 0) - 1 for x in (c.split('/') + ['0'])[:2]) for c in q[1:]])
    return np.array(v), np.array(t), f
base, _, _ = obj(D + '/base.obj')
def target(n):
    d = np.zeros_like(base)
    for l in open(f'{D}/{n}.target'):
        q = l.split()
        if len(q) == 4 and q[0].isdigit(): d[int(q[0])] = [float(x) for x in q[1:]]
    return d
def clo(p):
    m = {'del': set()}; rows = []; mode = ''
    for l in open(p, errors='ignore'):
        q = l.split()
        if not q or q[0] == '#': continue
        if q[0] in ('x_scale', 'y_scale', 'z_scale'): m[q[0][0]] = (int(q[1]), int(q[2]), float(q[3]))
        elif q[0] == 'verts': mode = 'v'
        elif q[0] == 'delete_verts': mode = 'd'
        elif q[0] == 'weights' or q[0] == 'material' or q[0]=='obj_file' or q[0]=='z_depth': mode = '' if q[0] == 'weights' else mode
        elif mode == 'v' and re.match(r'^\d+$', q[0]):
            if len(q) == 1: rows.append([int(q[0])] * 3 + [1, 0, 0, 0, 0, 0])
            else: rows.append([int(x) for x in q[:3]] + [float(x) for x in q[3:9]])
        elif mode == 'd':
            i = 0
            while i < len(q):
                if not q[i].isdigit(): i += 1; continue
                if i + 2 < len(q) and q[i + 1] == '-': m['del'].update(range(int(q[i]), int(q[i + 2]) + 1)); i += 3
                else: m['del'].add(int(q[i])); i += 1
    r = np.array(rows, float); m['i'] = r[:, :3].astype(int); m['w'] = r[:, 3:6]; m['o'] = r[:, 6:9]; return m
def fit(m, V):
    s = np.array([abs(V[m[k][0]][j] - V[m[k][1]][j]) / m[k][2] if k in m else 1 for j, k in enumerate('xyz')])
    return (V[m['i']] * m['w'][..., None]).sum(1) + m['o'] * s
sk = json.load(open(D + '/default.mhskel')); W = json.load(open(D + '/default_weights.mhw'))['weights']; B = list(sk['bones'])
order = []
def add(b):
    p = sk['bones'][b]['parent']
    if p and p not in order: add(p)
    if b not in order: order.append(b)
for b in B: add(b)
ix = {b: i for i, b in enumerate(order)}; WM = np.zeros((len(base), len(order)))
for b, l in W.items():
    for i, w in l: WM[i, ix[b]] = w
s = WM.sum(1, keepdims=True); WM = np.where(s > 0, WM / np.maximum(s, 1e-9), 0); WM[s[:, 0] == 0, ix['spine03']] = 1
def rot(ax, deg):
    a = np.radians(deg); x, y, z = np.array(ax, float) / np.linalg.norm(ax); c, s = np.cos(a), np.sin(a); C = 1 - c
    return np.array([[c+x*x*C, x*y*C-z*s, x*z*C+y*s], [y*x*C+z*s, c+y*y*C, y*z*C-x*s], [z*x*C-y*s, z*y*C+x*s, c+z*z*C]])
def pose(V, P):
    M = {}
    for b in order:
        j = V[sk['joints'][sk['bones'][b]['head']]].mean(0); p = sk['bones'][b]['parent']; m = M[p].copy() if p else np.eye(4)
        if b in P and P[b][0][0] == 'dir':
            _, to, tw = P[b][0]; tail = V[sk['joints'][sk['bones'][b]['tail']]].mean(0); f = (tail - j) / np.linalg.norm(tail - j); t = np.array(to, float); t /= np.linalg.norm(t)
            ax = np.cross(f, t); R = rot(t, tw) @ rot(ax if np.linalg.norm(ax) > 1e-6 else (1, 0, 0), np.degrees(np.arccos(np.clip(f @ t, -1, 1))))
            m = np.eye(4); m[:3, :3] = R; q = (M[p] @ np.append(j, 1))[:3]; m[:3, 3] = q - R @ j
        elif b in P:
            L = np.eye(4); R = np.eye(3)
            for ax, d in P[b]: R = rot(ax, d) @ R
            L[:3, :3] = R; L[:3, 3] = j - R @ j; m = m @ L
        M[b] = m
    return np.stack([M[b] for b in order])
def skin(X, w, M): A = np.tensordot(w, M, 1); return np.einsum('nij,nj->ni', A[:, :3, :3], X) + A[:, :3, 3]
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
def sit(turn=0, nod=6, tilt=0, arm='lap', lean=8):
    """One seated pose. Rest pose has the arms held out about 45 degrees below horizontal."""
    P = {}
    for s, k in (('L', 1), ('R', -1)):
        P['upperleg01.' + s] = [(X, -84), (Y, 4 * k)]; P['lowerleg01.' + s] = [(X, 80)]; P['foot.' + s] = [(X, 2)]
        U, F, t = {'lap': ((.10, -.93, .34), (-.50, -.34, .79), 35), 'arm': ((.16, -.95, .22), (.02, -.22, .97), 40), 'read': ((.02, -.85, .52), (-.38, .30, .87), -20)}[arm]
        P['upperarm01.' + s] = [('dir', (U[0] * k, U[1], U[2]), 0)]; P['lowerarm01.' + s] = [('dir', (F[0] * k, F[1], F[2]), -t * k)]
    P['spine05'] = [(X, -lean)]; P['neck01'] = [(X, nod * .5 + lean * .6), (Y, turn * .4)]; P['head'] = [(X, nod * .5), (Y, turn * .6), (Z, tilt)]; return P
CH = [ # sex, targets, clothes, hair, brows, skin, skin tint, cloth tint(hue mult), hair tint, pose
 ('male', {'asian-male-young': .5, 'caucasian-male-young': .5}, 'male_casualsuit04', 'short02', 'young_asian_male', (.80,.69,.61), (.20,.36,.44), (1,1,1), sit(0, 4, 0, 'arm')),
 ('male', {'caucasian-male-old': .55, 'caucasian-male-young': .45}, 'male_casualsuit01', 'short04', 'middleage_caucasian_male', (.78,.67,.58), (1.0,1.0,1.05), (1.6,1.6,1.7), sit(18, 12, 0, 'lap')),
 ('male', {'african-male-young': .4, 'caucasian-male-young': .6}, 'male_casualsuit06', 'short01', 'young_caucasian_male', (.70,.58,.50), (.86,.80,.70), (1,1,1), sit(-14, 20, 5, 'read')),
 ('male', {'asian-male-old': .4, 'caucasian-male-old': .6}, 'male_elegantsuit01', 'short02', 'middleage_asian_male', (.84,.73,.65), (1.25,1.25,1.4), (1.1,1.1,1.1), sit(4, -4, 10, 'arm', 14)),
 ('female', {'caucasian-female-young': .55, 'asian-female-young': .45}, 'female_casualsuit01', 'ponytail01', 'young_caucasian_female', (.82,.71,.63), (.72,.20,.22), (.45,.4,.4), sit(-20, 6, 0, 'lap')),
 ('female', {'caucasian-female-old': .5, 'caucasian-female-young': .5}, 'female_casualsuit01', 'braid01', 'middleage_caucasian_female', (.80,.68,.59), (.24,.42,.34), (.7,.68,.68), sit(10, 10, 0, 'lap')),
 ('female', {'asian-female-young': .6, 'african-female-young': .4}, 'female_casualsuit01', 'long01', 'young_asian_female', (.72,.59,.51), (.82,.58,.20), (.55,.5,.5), sit(0, 22, -4, 'read')),
 ('female', {'caucasian-female-young': .7, 'asian-female-young': .3}, 'female_casualsuit01', 'ponytail01', 'young_caucasian_female2', (.82,.70,.61), 'crew', (.32,.28,.27), sit(0, 0, 0, 'arm', 4)),
]
import glob
geo = []; binv = b''
for n, (sex, T, cl, hair, sk_, st, ct, ht, P) in enumerate(CH):
    V = base + sum(w * target(t) for t, w in T.items()); M = pose(V, P)
    parts = [('skin', f'{S}proxymeshes/{"male1591/male1591" if sex == "male" else "female1605/female1605"}'), ('cloth', f'{S}clothes/{cl}/{cl}'), ('hair', f'{S}hair/{hair}/{hair}'), ('eye', S + 'eyes/low-poly/low-poly'), ('brow', S + 'eyebrows/' + ('eyebrow001/eyebrow001' if sex == 'male' else 'eyebrow010/eyebrow010'))]
    dele = clo(parts[1][1] + '.mhclo')['del']; pos, uv, idx = [], [], []; box = {'skin': (0, 0, 512, 512), 'cloth': (512, 0, 512, 512), 'hair': (0, 512, 512, 512), 'eye': (512, 512, 128, 128), 'brow': (640, 512, 256, 128)}
    vmap = {}
    for kind, p in parts:
        m = clo(p + ('.proxy' if kind == 'skin' else '.mhclo')); ov, ot, of = obj(p + '.obj'); X0 = fit(m, V); w = (WM[m['i']] * np.abs(m['w'])[..., None]).sum(1); w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
        if kind in ('hair', 'eye', 'brow'): w = np.zeros_like(w); w[:, ix['head']] = 1
        if kind == 'hair' and hair == 'long01': pass
        X1 = skin(X0, w, M); bx = box[kind]; hid = np.array([all(int(i) in dele for i in m['i'][k]) for k in range(len(m['i']))]) if kind == 'skin' else None
        for f in of:
            if hid is not None and all(hid[a] for a, _ in f): continue
            c = X0[[a for a, _ in f]].mean(0)
            if kind == 'skin' and c[1] < -5.5: continue
            ids = []
            for a, t in f:
                k = (kind, a, t)
                if k not in vmap:
                    vmap[k] = len(pos); pos.append(X1[a]); u = np.clip(ot[t], 0, 1); uv.append(((bx[0] + u[0] * bx[2]) / 1024, (bx[1] + (1 - u[1]) * bx[3]) / 1024))
                ids.append(vmap[k])
            for q in range(1, len(ids) - 1): idx += [ids[0], ids[q], ids[q + 1]]
    pos = np.array(pos) * .1; hip = pos[:, 1]; j = skin(V[sk['joints'][sk['bones']['upperleg01.L']['head']]].mean(0)[None], WM[:1] * 0 + np.eye(len(order))[ix['root']][None], M)[0] * .1
    pos -= [0, j[1], j[2]]; uv = np.array(uv)
    lo, hi = pos.min(0), pos.max(0); q = np.round((pos - lo) / (hi - lo) * 65535).astype('<u2'); u = np.round(uv * 65535).astype('<u2'); I = np.array(idx, '<u2'); assert len(pos) < 65536
    pad = lambda b: b + b'\0' * (-len(b) % 4)
    geo.append({'n': len(pos), 'i': len(I), 'lo': lo.round(4).tolist(), 'hi': hi.round(4).tolist()}); binv += pad(q.tobytes()) + pad(u.tobytes()) + pad(I.tobytes())
    A = Image.new('RGBA', (1024, 1024), (90, 70, 60, 255)); L = lambda g: Image.open(glob.glob(g)[0]).convert('RGBA')
    def tint(im, c, sat=1):
        a = np.asarray(im).astype(float); r = a[..., :3] * np.array(c); g = r.mean(-1, keepdims=True); r = g + (r - g) * sat; a[..., :3] = np.clip(r, 0, 255); return Image.fromarray(a.astype('uint8'))
    sktex = tint(L(f'{S}skins/{sk_}/*.png'), st).resize((512, 512), Image.LANCZOS); A.paste(sktex, (0, 0)); c = L(f'{S}clothes/{cl}/*diffuse*.png').resize((512, 512), Image.LANCZOS)
    a = np.asarray(c).astype(float)
    if 'casualsuit' in cl and cl != 'male_casualsuit01':
        msk = Image.new('L', (512, 512), 0); dr = ImageDraw.Draw(msk); m = clo(parts[1][1] + '.mhclo'); ov, ot, of = obj(parts[1][1] + '.obj'); X0 = fit(m, V); hem = X0[:, 1].max() - (6.1 if sex == 'male' else 5.3)
        for f in of:
            if X0[[q for q, _ in f]][:, 1].mean() > hem: dr.polygon([(ot[t][0] * 512, (1 - ot[t][1]) * 512) for _, t in f], fill=255, outline=255)
        K = np.asarray(msk.filter(ImageFilter.MaxFilter(3))) > 128; rgb = a[..., :3]; med = np.median(rgb[K], 0); far = np.abs(rgb / np.maximum(rgb.sum(-1, keepdims=True), 1) - med / med.sum()).sum(-1) > .10
        far = np.asarray(Image.fromarray((far * 255).astype('uint8')).filter(ImageFilter.MaxFilter(7))) > 128; lum = rgb.mean(-1) / med.mean(); lum = np.where(far | (np.abs(lum - 1) > .55), 1, lum)
        col = np.array((.93, .94, .95) if ct == 'crew' else ct) * 235; rgb = np.where(K[..., None], np.clip(col * (lum[..., None] * .75 + .25), 0, 255), rgb * ((.22, .24, .34) if ct == 'crew' else 1)); a[..., :3] = np.clip(rgb, 0, 255)
    elif ct != (1, 1, 1): a[..., :3] = np.clip(a[..., :3].mean(-1, keepdims=True) * np.array(ct), 0, 255)
    c = Image.fromarray(a.astype('uint8'))
    al = c.split()[3]; c.putalpha(255); A.paste(c, (512, 0)); h = tint(L(f'{S}hair/{hair}/*diffuse*.png'), ht, .7).resize((512, 512), Image.LANCZOS); A.paste(h, (0, 512))
    A.paste(L(S + 'eyes/materials/brown_eye.png').resize((128, 128)), (512, 512)); A.paste(tint(L(glob.glob(S + 'eyebrows/' + ('eyebrow001' if sex == 'male' else 'eyebrow010') + '/*.png')[0]), (.4,.35,.3)).resize((256, 128)), (640, 512)); A.save(f'{OUT}/person{n}.webp', quality=80, method=6, alpha_quality=80)
    print(n, geo[-1])
open(OUT + '/people.bin', 'wb').write(binv); json.dump(geo, open(OUT + '/people.json', 'w'), separators=(',', ':'))
