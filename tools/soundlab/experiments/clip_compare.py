#!/usr/bin/env python3
"""Open-source research, experiment 1: what a clipper leaves behind that is not a harmonic.

Compares, on the same sine driven 6 dB past the clip point at 48 kHz:
  - a plain hard clip (the reference for "worst")
  - MU's soft clipper as built (MUSoundLab, module "clip"), at softness 0 and at its default 0.5
  - the ClipOnly2 algorithm from Airwindows (MIT licence, Copyright (c) 2016 airwindows), transcribed below
    for measurement only: github.com/airwindows/airwindows, plugins/LinuxVST/src/ClipOnly2/ClipOnly2Proc.cpp

A clipped sine makes harmonics. Those above half the sample rate fold back to frequencies that are not
harmonics of the note: that is aliasing, and it is what makes digital clipping sound harsh. The figure reported
is all the energy that is not at a harmonic, against the fundamental. Lower is cleaner.

  python3 tools/soundlab/experiments/clip_compare.py [path to MUSoundLab]
"""
import json, subprocess, sys, os, tempfile
import numpy as np

FS = 48000
CLIP = 0.9549925859            # ClipOnly2's fixed clip point, -0.4 dBFS


def clip_only2(x, fs=FS):
    """Airwindows ClipOnly2, one channel (MIT). spacing is 1 at 44.1 and 48 kHz."""
    spacing = max(1, min(16, int(fs / 44100.0)))
    inter = [0.0] * 17
    last = 0.0
    was_pos = was_neg = False
    out = np.zeros_like(x)
    for i, s in enumerate(x):
        s = max(-4.0, min(4.0, float(s)))
        if was_pos:
            last = 0.7058208 + s * 0.2609148 if s < last else 0.2491717 + last * 0.7390851
        was_pos = False
        if s > CLIP:
            was_pos = True
            s = 0.7058208 + last * 0.2609148
        if was_neg:
            last = -0.7058208 + s * 0.2609148 if s > last else -0.2491717 + last * 0.7390851
        was_neg = False
        if s < -CLIP:
            was_neg = True
            s = -0.7058208 + last * 0.2609148
        inter[spacing] = s
        s = last
        for k in range(spacing, 0, -1):
            inter[k - 1] = inter[k]
        last = inter[0]
        out[i] = s
    return out


def mu_clip(x, lab, soft):
    with tempfile.TemporaryDirectory() as d:
        a, b = os.path.join(d, 'in.f32'), os.path.join(d, 'out.f32')
        x.astype(np.float32).tofile(a)
        env = dict(os.environ, DISPLAY=os.environ.get('DISPLAY', ':99'))
        subprocess.run([lab, a, b, 'clip', f'thr={20 * np.log10(CLIP):.3f}', f'soft={soft}'], check=True, capture_output=True, env=env, timeout=120)
        y = np.fromfile(b, np.float32).astype(np.float64)
        if len(y) >= 2 * len(x) - 8:
            y = y.reshape(-1, 2)[:, 0]
        return y


def measure(y, f0):
    """(aliasing dB re fundamental, harmonic distortion dB re fundamental, peak) over the steady middle of y."""
    n = FS // 2
    seg = y[len(y) // 2 - n // 2: len(y) // 2 + n // 2]
    spec = np.abs(np.fft.rfft(seg * np.blackman(len(seg)))) ** 2
    hz = np.fft.rfftfreq(len(seg), 1 / FS)
    width = 12.0
    harmonic = np.zeros(len(spec), bool)
    for k in range(1, int(FS / 2 / f0) + 1):
        harmonic |= np.abs(hz - k * f0) < width
    fundamental = spec[np.abs(hz - f0) < width].sum()
    audible = (hz > 20) & (hz < 20000)
    alias = spec[audible & ~harmonic].sum()
    harm = spec[audible & harmonic & (np.abs(hz - f0) >= width)].sum()
    db = lambda p: 10 * np.log10(max(p, 1e-30) / fundamental)
    return round(db(alias), 1), round(db(harm), 1), round(float(np.max(np.abs(seg))), 4)


def main():
    lab = sys.argv[1] if len(sys.argv) > 1 else None
    t = np.arange(FS * 2) / FS
    rows = []
    for f0 in (1245.0, 3729.0, 6163.0):
        x = 2.0 * CLIP * np.sin(2 * np.pi * f0 * t)          # 6 dB past the clip point
        cases = {'hard clip': np.clip(x, -CLIP, CLIP), 'Airwindows ClipOnly2': clip_only2(x)}
        if lab:
            cases['MU clipper, softness 0'] = mu_clip(x, lab, 0.0)
            cases['MU clipper, softness 0.5'] = mu_clip(x, lab, 0.5)
        for name, y in cases.items():
            a, h, pk = measure(y, f0)
            rows.append({'sine_hz': f0, 'clipper': name, 'aliasing_db': a, 'harmonics_db': h, 'peak': pk})
            print(f'{f0:7.0f} Hz  {name:26s} aliasing {a:7.1f} dB   harmonics {h:6.1f} dB   peak {pk:.3f}')
    json.dump(rows, open(os.path.join(os.path.dirname(__file__), '..', 'results', 'clip-compare-build15.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
