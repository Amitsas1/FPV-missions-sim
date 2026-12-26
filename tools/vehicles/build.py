"""Builds the vehicles and drones (needs Blender's `bpy`, numpy, scipy, shapely, scikit-image).

  python3 build.py make <name> <work folder>     one vehicle at every level of detail
  python3 build.py pack <work folder> <out>      all of them into models.bin and models-close.bin

Several `make`s can run side by side. The files are plain arrays squeezed with
zlib; src/render/models.ts reads them.
"""
import sys, os, glob, zlib, time
import numpy as np
import kit, parts, cars
from kit import Model, File, shade, thin
from parts import MATERIALS
NAMES = list(MATERIALS); SEE = [NAMES.index(n) for n in ('glass', 'lens')]; THIN = SEE + [NAMES.index(n) for n in ('rubber', 'chrome', 'steel')]   # (seals and mouldings are too thin to shade what they sit on)

def split(a, S, clear):
    """Only the see-through triangles, or only the others."""
    P, N, M, U, G, T = a; pick = np.isin(M[T[:, 0]], SEE); T = T[pick if clear else ~pick]
    if not len(T): return None
    used, T = np.unique(T, return_inverse=True); return P[used], N[used], M[used], U[used], G[used], T.reshape(-1, 3), S[used]

def fewer(a, S, share):
    """A coarse copy for far away: each material thinned by itself, directions and shade from the nearest corner."""
    from scipy.spatial import cKDTree
    P, N, M, U, G, T = a; out = []; k = 0
    for m in np.unique(M):
        t = T[M[T[:, 0]] == m]; used, t = np.unique(t, return_inverse=True); t = t.reshape(-1, 3); p = P[used]
        weld, back = np.unique(np.round(p * 2000), axis=0, return_inverse=True); q = np.zeros((len(weld), 3)); q[back.reshape(-1)] = p; t = back.reshape(-1)[t]; t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
        if len(t) > 24: q, t = thin(q, t, share)
        if not len(t): continue
        # every triangle gets its own corners: the direction nearest to its own
        c = q[t]; fn = kit.unit(np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])); d, i = cKDTree(p).query(c.reshape(-1, 3), k=min(6, len(p))); i = i.reshape(len(c) * 3, -1); f = np.repeat(fn, 3, 0); score = (N[used][i] * f[:, None]).sum(-1) - .5 * (d.reshape(i.shape) / .05); best = i[np.arange(len(i)), score.argmax(1)]; n = N[used][best]; bad = (n * f).sum(1) < .2; n[bad] = f[bad]
        out.append((c.reshape(-1, 3), n, np.full(len(n), m), U[used][best], G[used][best], np.arange(len(n)).reshape(-1, 3) + k, S[used][best])); k += len(n)
    a = [np.concatenate(x) for x in zip(*out)]
    key = np.round(np.c_[a[0] * 1e4, a[1] * 20, a[2], a[4]]).astype(np.int64); _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True); return tuple(x[first] for x in a[:5]) + (back.reshape(-1)[a[5]], a[6][first])

def wheels_at(c, W):
    m = Model(MATERIALS, .2, False); parts.wheel(m, c.name, c.R, W); P, _, _, _, _, T = m.arrays(); P = P * c.R * .98; V, F = [], []
    for z in c.axles:
        for s in (1, -1): F.append(T + len(P) * len(F)); V.append(P * [s, 1, 1] + [s * (c.hw - W / 2 - .02), c.R, z])
    return np.concatenate(V), np.concatenate(F)

def make_car(k):
    c = getattr(cars, k.upper()); W = .215 if k == 'pickup' else .185; out = {}; round_ = [wheels_at(c, W)]
    for name, d, small in (('close', .62, True), ('near', .33, True), ('mid', .30, False)):
        m = cars.CARS[k](d, small); a = m.arrays(); S = shade(a[0], a[1], a[5], np.isin(a[2], THIN), ground=(c.hw - .05, 0, -c.L / 2 + .05, c.L / 2 - .05), extra=round_, rays=40 if small else 28); S = np.where(np.isin(a[2], [NAMES.index(n) for n in ('reflector', 'bulb')]), np.maximum(S, .9), S)
        if small: out[f'{k} {name}'] = split(a, S, False); out[f'{k} {name} glass'] = split(a, S, True)
        else:
            w = Model(MATERIALS, .16, False); parts.wheel(w, k, c.R, W); wp, wn, wm, wu, wg, wt = w.arrays()
            a = list(a); a[2] = np.where(np.isin(a[2], SEE), NAMES.index('dark glass'), a[2]); keep = ~np.isin(a[2], [NAMES.index(n) for n in ('seat', 'carpet', 'dash', 'card', 'headliner', 'reflector')]); a[5] = a[5][keep[a[5][:, 0]]]; used, t = np.unique(a[5], return_inverse=True); a = [x[used] for x in a[:5]] + [t.reshape(-1, 3)]; S = S[used]
            out[f'{k} mid'] = tuple(a) + (S,)
            for z in c.axles:   # far away the wheels are part of the body
                for s in (1, -1): f = np.array([s, 1, s]); n = len(a[0]); add = (wp * f * c.R + [s * (c.hw - W / 2 - .01), c.R, z], wn * f, wm, wu, wg); a = [np.concatenate(x) for x in zip(a[:5], add)] + [np.concatenate([a[5], wt + n])]; S = np.concatenate([S, np.full(len(wp), .5)])
            out[f'{k} far'] = fewer(a, S, .13)
    for name, d, small in (('close', .62, True), ('near', .42, False), ('mid', .12, False)):
        m = Model(MATERIALS, d, small); parts.wheel(m, k, c.R, W); a = m.arrays(); S = shade(a[0] * c.R, a[1], a[5], reach=.12, rays=24) * .85; out[f'{k} wheel {name}'] = a + (S,)
    return out

def make(name, work):
    t = time.time(); out = make_car(name); np.savez(os.path.join(work, name + '.npz'), **{f'{k}|{i}': v for k, a in out.items() if a for i, v in enumerate(a)}); print(name, {k: len(a[5]) for k, a in out.items() if a}, round(time.time() - t), 's')

def pack(work, out):
    shapes = {}
    for f in sorted(glob.glob(os.path.join(work, '*.npz'))):
        z = np.load(f)
        for key in z.files: k, i = key.split('|'); shapes.setdefault(k, {})[int(i)] = z[key]
    pal = [dict(name=n, **m) for n, m in MATERIALS.items()]
    for file, want in (('models', False), ('models-close', True)):
        f = File(pal)
        for k, a in shapes.items():
            if ('close' in k) == want: P, N, M, U, G, T, S = (a[i] for i in range(7)); f.shape(k, P, N, M, U, G, T, S)
        raw = os.path.join(work, file); f.write(raw); data = open(raw, 'rb').read(); z = zlib.compress(data, 9); open(os.path.join(out, file + '.bin'), 'wb').write(z); print(file, 'squeezed', round(len(z) / 1e6, 2), 'MB')

if __name__ == '__main__':
    if sys.argv[1] == 'make': make(*sys.argv[2:4])
    else: pack(*sys.argv[2:4])
