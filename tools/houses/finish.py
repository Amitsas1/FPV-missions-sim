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
baked = []
for h in info['houses']:
    try:
        baked.append(np.load(f"{DATA}/{h['id']}-light.npz"))
    except FileNotFoundError:
        print('NOT BAKED YET:', h['id'])
light, spots = (sum(b[k] for b in baked) for k in ('light', 'spots'))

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
lift = lambda a: 1.45 * np.maximum(a, 0) * (np.maximum(a.mean(-1, keepdims=True), 1e-4) ** -0.27)
code = lambda a: np.sqrt(np.clip(lift(a) / TOP, 0, 1)).astype(np.float32)

out = np.zeros_like(light, dtype=np.float32)
for x, y, w, h in info['charts']:
    # each face by itself, so no light crosses from one to its neighbour on the picture
    q = denoise(cv2.copyMakeBorder(light[y : y + h, x : x + w], 16, 16, 16, 16, cv2.BORDER_REFLECT))[16:-16, 16:-16]
    out[y - 2 : y + h + 2, x - 2 : x + w + 2] = cv2.copyMakeBorder(code(q), 2, 2, 2, 2, cv2.BORDER_REPLICATE)
out[:8, :8] = 0
Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{ROOT}/public/textures/rooms-light.webp', quality=88, method=6)
Image.fromarray((code(spots) * 255 + 0.5).astype(np.uint8)).save(f'{ROOT}/public/textures/rooms-spots.webp', lossless=True, method=6)
json.dump({'key': info['key'], 'density': info['atlas']['density'], 'spots': info['spots']}, open(f'{ROOT}/src/world/town/roomsLight.json', 'w'))
print('light', light.max((0, 1)), 'mean', light[light.sum(2) > 0].mean(0))
