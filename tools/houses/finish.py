"""Cleans the grain out of the baked light and writes the pictures the game reads (see bake.py)."""
import ctypes
import glob
import importlib.util
import json
import sys

import cv2
import numpy as np
from PIL import Image

DATA, ROOT = sys.argv[1], sys.argv[2]
TOP = 6.0
info = json.load(open(f'{DATA}/houses.json'))
light, spots = 0, 0
for h in info['houses']:
    try:
        b = np.load(f"{DATA}/{h['id']}-light.npz")
    except FileNotFoundError:
        print('NOT BAKED YET:', h['id'])
        continue
    light = light + b['light']
    # (a bake writes a few points beyond its own end: those are the next house's, and would be lit twice)
    own = np.zeros((b['spots'].size // 3, 1), np.float32)
    own[h['first'] : h['first'] + h['spots']] = 1
    spots = spots + (b['spots'].reshape(-1, 3) * own).reshape(b['spots'].shape)

# Open Image Denoise, as shipped with Blender: for light brighter than a screen can show
lib = ctypes.CDLL(glob.glob(f'{importlib.util.find_spec("bpy").submodule_search_locations[0]}/lib/libOpenImageDenoise.so*')[0])
for n in ('oidnNewDevice', 'oidnNewFilter'):
    getattr(lib, n).restype = ctypes.c_void_p
device = ctypes.c_void_p(lib.oidnNewDevice(0))
lib.oidnCommitDevice(device)


def denoise(a):
    a = np.ascontiguousarray(a, np.float32)
    out = np.empty_like(a)
    f = ctypes.c_void_p(lib.oidnNewFilter(device, b'RT'))
    size = [ctypes.c_size_t(v) for v in (a.shape[1], a.shape[0], 0, 0, 0)]
    for n, b in ((b'color', a), (b'output', out)):
        lib.oidnSetSharedFilterImage(f, n, b.ctypes.data_as(ctypes.c_void_p), 3, *size)
    lib.oidnSetFilterBool(f, b'hdr', True)
    lib.oidnCommitFilter(f)
    lib.oidnExecuteFilter(f)
    why = ctypes.c_char_p()
    if lib.oidnGetDeviceError(device, ctypes.byref(why)):
        raise RuntimeError(why.value)
    lib.oidnReleaseFilter(f)
    return out


# what an eye (or a camera that has got used to the room) makes of it: the shade comes up, the light by the window stays
def lift(a):
    # (no corner of a lived-in room is quite black)
    a = np.maximum(a, 0) + 0.03
    grey = np.maximum(a.mean(-1, keepdims=True), 1e-4)
    # (and it takes most of a lamp's yellow for white)
    return 2.0 * (grey + (a - grey) * 0.42) * grey**-0.27


def even(light, at):
    """The spots of one house, each mended by its neighbours that look the same way: one that lay inside something is dark."""
    p, n = at[:, :3], at[:, 3:]
    grey = light.mean(1)
    out = np.empty_like(light)
    order = np.argsort(p[:, 0])
    x = p[order, 0]
    for k in range(0, len(p), 512):
        me = order[k : k + 512]
        near = order[np.searchsorted(x, x[k] - 0.35) : np.searchsorted(x, p[me[-1], 0] + 0.35)]
        d = ((p[me, None] - p[None, near]) ** 2).sum(2)
        w = np.exp(-d / (2 * 0.11**2)) * np.clip(n[me] @ n[near].T, 0, 1) ** 4 + 1e-9
        for _ in range(2):
            typical = (w @ grey[near]) / w.sum(1)
            w = w * np.clip(grey[near][None] / (typical[:, None] * 0.6 + 1e-6), 0.02, 1) ** 2
        out[me] = (w @ light[near]) / w.sum(1, keepdims=True)
    return out


flat = spots.reshape(-1, 3)
for h in info['houses']:
    q = slice(h['first'], h['first'] + h['spots'])
    if flat[q].any():
        flat[q] = even(flat[q], np.fromfile(f"{DATA}/{h['id']}-spots.bin", np.float32).reshape(-1, 6))
spots = flat.reshape(spots.shape)


def fill(a):
    """Points of a wall that lie inside something standing against it are black, and would bleed out from under it: they take the light around them."""
    grey = a.mean(2)
    seen = grey > 0
    for r in (6, 6, 12):
        blur = lambda v: cv2.GaussianBlur(v.astype(np.float32), (0, 0), r, borderType=cv2.BORDER_REFLECT)
        around = blur(grey * seen) / np.maximum(blur(seen), 1e-4)
        seen = seen & (grey > 0.07 * around)
    if seen.all() or not seen.any():
        return a
    soft = np.zeros_like(a)
    total = np.zeros(a.shape[:2], np.float32)
    for r in (1.2, 3, 8, 24, 80):
        w = cv2.GaussianBlur(seen.astype(np.float32), (0, 0), r, borderType=cv2.BORDER_REFLECT)
        c = cv2.GaussianBlur((a * seen[..., None]).astype(np.float32), (0, 0), r, borderType=cv2.BORDER_REFLECT)
        take = np.clip(w * 4, 0, 1) * (1 - total)
        soft += (c / np.maximum(w, 1e-5)[..., None]) * take[..., None]
        total += take
    return np.where(seen[..., None], a, soft / np.maximum(total, 1e-5)[..., None])


def calm(a):
    """A small face (a cupboard door) has too few points for the grain to be told from the light: its light is as smooth as it would be there, a few odd points left out."""
    if min(a.shape[:2]) >= 24:
        return a
    m = cv2.copyMakeBorder(a.astype(np.float32), 3, 3, 3, 3, cv2.BORDER_REFLECT)
    grey = m.mean(2)
    usual = cv2.blur(grey, (7, 7)) + 1e-6
    m *= (np.minimum(grey, 2.5 * usual) / np.maximum(grey, 1e-6))[..., None]
    return cv2.GaussianBlur(m, (0, 0), 1.7)[3:-3, 3:-3]


def tint(a):
    """The colour of light changes slowly over a wall, its strength may not: patches of colour in what grain is left are smoothed away."""
    m = cv2.copyMakeBorder(np.maximum(a, 0).astype(np.float32), 24, 24, 24, 24, cv2.BORDER_REPLICATE)
    grey = m.mean(2, keepdims=True)
    # (each point counts by its light: next to a bright one a dark one's colour tells little)
    soft = cv2.GaussianBlur(m, (0, 0), 6)
    return (grey * soft / np.maximum(soft.mean(2, keepdims=True), 1e-5))[24:-24, 24:-24]


code = lambda a: np.sqrt(np.clip(lift(a) / TOP, 0, 1)).astype(np.float32)

rng = np.random.default_rng(7)
out = np.zeros_like(light, dtype=np.float32)
gains = []
for x, y, w, h in info['charts']:
    # each face by itself, so no light crosses from one to its neighbour on the picture
    q = denoise(cv2.copyMakeBorder(calm(fill(light[y : y + h, x : x + w])).astype(np.float32), 16, 16, 16, 16, cv2.BORDER_REFLECT))[16:-16, 16:-16]
    q = code(tint(q))
    # a dark face is stored brighter (the game turns it down again), so its shades are not eight steps of grey
    gain = next((g for g in (32, 64, 128) if q.max() * 255 / g <= 1), 255)
    gains.append(gain)
    q = cv2.copyMakeBorder(q * 255 / gain, 4, 4, 4, 4, cv2.BORDER_REPLICATE)
    out[y - 4 : y + h + 4, x - 4 : x + w + 4] = q
out[:8, :8] = 0
# (a touch of noise, less than one step, hides the steps)
Image.fromarray((np.clip(out + (rng.random(out.shape[:2] + (1,)) - 0.5) * (out > 0) / 255, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{ROOT}/public/textures/{info["name"]}-light.webp', quality=92, method=6)
Image.fromarray((code(spots) * 255 + 0.5).astype(np.uint8)).save(f'{ROOT}/public/textures/{info["name"]}-spots.webp', lossless=True, method=6)
json.dump({'key': info['key'], 'density': info['atlas']['density'], 'spots': info['spots'], 'gains': gains}, open(f'{ROOT}/src/world/town/{info["name"]}Light.json', 'w'))
print('light', light.max((0, 1)), 'mean', light[light.sum(2) > 0].mean(0))
