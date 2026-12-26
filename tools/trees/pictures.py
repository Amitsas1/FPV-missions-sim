"""Reads Blender's float pictures and saves cut-outs that don't get dark or pale edges when shrunk."""
import numpy as np, bpy, cv2
from scipy.ndimage import distance_transform_edt

def read(path):
    im = bpy.data.images.load(path); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1].copy()

def srgb(c): return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)

def fill(rgb, alpha, floor=0.35):
    """Colour under the see-through parts: that of the nearest solid pixel, blurred."""
    solid = alpha > floor; idx = distance_transform_edt(~solid, return_distances=False, return_indices=True)
    out = rgb[idx[0], idx[1]]; soft = cv2.GaussianBlur(out, (0, 0), 6)
    d = distance_transform_edt(~solid)[..., None]; return np.where(solid[..., None], rgb, out + (soft - out) * np.clip(d / 12, 0, 1))
