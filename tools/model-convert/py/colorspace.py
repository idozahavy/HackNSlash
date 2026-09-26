"""Colour maths for the model converter: sRGB <-> linear <-> OKLab (Bjorn Ottosson's matrices).

Keep in step with tools/model-convert/colors.mjs (the plan precomputes the contract colours in OKLab there;
here the sampled source colours are converted the same way).
"""
import numpy as np

_M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                [0.2119034982, 0.6806995451, 0.1073969566],
                [0.0883024619, 0.2817188376, 0.6299787005]])
_M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                [1.9779984951, -2.4285922050, 0.4505937099],
                [0.0259040371, 0.7827717662, -0.8086757660]])


def srgb_to_linear(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    c = np.clip(np.asarray(c, float), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def linear_to_oklab(rgb):
    """rgb (..., 3) linear -> OKLab (..., 3)."""
    rgb = np.clip(np.asarray(rgb, float), 0, None)
    lms = rgb @ _M1.T
    return np.cbrt(lms) @ _M2.T


def lab_distance(a, b, wl=1.0):
    """Pairwise distances between OKLab arrays a (n,3) and b (k,3) -> (n,k); lightness weighted by wl."""
    d = a[:, None, :] - b[None, :, :]
    d[..., 0] *= wl
    return np.sqrt((d * d).sum(-1))
