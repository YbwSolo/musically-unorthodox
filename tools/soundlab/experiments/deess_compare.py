#!/usr/bin/env python3
"""Open-source research, experiment 3: MU's de-esser (as it was, and as it is from engine 4) against
Airwindows DeEss, at the same amount.

Both are set so that the esses of the same vocal come down by 6 dB in the band where esses live (5 to 11 kHz).
Then what else each one did is measured:
  vowels       the change in that same band on the sung, voiced parts: a de-esser should leave them alone
  body         the change below 3 kHz while an ess is sounding: ducking the whole voice sounds like a lisp
  evenness     how far apart the loudest and quietest esses are afterwards: the loud ones should come down most

Airwindows DeEss is MIT licensed (Copyright (c) 2016 airwindows, github.com/airwindows/airwindows,
plugins/LinuxVST/src/DeEss/DeEssProc.cpp). It is transcribed below for one channel, for measurement only, and
is not in the plugin. Left out of the transcription: the "live air" noise it adds at about -320 dB and its
final dither, neither of which can affect these measurements.

  python3 tools/soundlab/experiments/deess_compare.py path/to/MUSoundLab voice.f32 [out_dir]

voice.f32: raw 32-bit float, mono, 48 kHz. With out_dir, level-matched listening files are written there.
A measurement says what each one does. It does not say which sounds better: that takes ears.
"""
import json, os, subprocess, sys, tempfile, wave
import numpy as np
from scipy.signal import butter, sosfiltfilt

FS = 48000
TARGET_DB = -6.0


def airwindows_deess(x, intensity_a, max_b=0.5, freq_c=0.5):
    """Airwindows DeEss (MIT), one channel."""
    scale = FS / 44100.0
    intensity = intensity_a ** 5 * (8192 / scale)
    maxdess = 1.0 / 10 ** (((max_b - 1.0) * 48.0) / 20)
    iir_amount = freq_c ** 2 / scale
    s1 = s2 = s3 = 0.0
    iir = [0.0, 0.0]
    ratio = [1.0, 1.0]
    flip = 0
    out = np.empty(len(x))
    for i in range(len(x)):
        v = float(x[i])
        s3, s2, s1 = s2, s1, v
        m1 = (s1 - s2) * ((s1 - s2) / 1.3)
        m2 = (s2 - s3) * ((s1 - s2) / 1.3)
        sense = abs((m1 - m2) * ((m1 - m2) / 1.3))
        attack = 7.0 + sense * 1024
        sense = 1.0 + intensity * intensity * sense
        if sense > intensity: sense = intensity
        recovery = 1.0 + 0.01 / sense
        offset = 1.0 - abs(v)
        iir[flip] = iir[flip] * (1 - offset * iir_amount) + v * (offset * iir_amount)
        if ratio[flip] < sense: ratio[flip] = (ratio[flip] * attack + sense) / (attack + 1.0)
        else: ratio[flip] = 1.0 + (ratio[flip] - 1.0) / recovery
        if ratio[flip] > maxdess: ratio[flip] = maxdess
        out[i] = iir[flip] + (v - iir[flip]) / ratio[flip]
        flip ^= 1
    return out


class Lab:
    def __init__(self, path):
        self.path, self.tmp = path, tempfile.mkdtemp()

    def deess(self, x, thr_db, range_db=10.0, freq=6500.0, split=1, design=2):
        a, b = os.path.join(self.tmp, 'in.f32'), os.path.join(self.tmp, 'out.f32')
        x.astype(np.float32).tofile(a)
        subprocess.run([self.path, a, b, 'deess', f'thr={thr_db}', f'range={range_db}', f'freq={freq}', f'split={split}', f'design={design}'], check=True, capture_output=True)
        return np.fromfile(b, dtype=np.float32).reshape(-1, 2)[:, 0].astype(np.float64)[:len(x)]


def frames_db(x, lo, hi, n=480):
    y = sosfiltfilt(butter(4, [lo, hi], btype='band', fs=FS, output='sos'), x)
    f = y[:len(y) // n * n].reshape(-1, n)
    return 10 * np.log10(np.mean(f ** 2, axis=1) + 1e-14)


def kinds(voice):
    top, body = frames_db(voice, 5000, 11000), frames_db(voice, 150, 3000)
    ess = (top > body - 3.0) & (top > top.max() - 25.0)
    vowel = (body > body.max() - 20.0) & ~ess
    return ess, vowel


def measure(voice, y, ess, vowel):
    n = min(len(voice), len(y))
    top0, top1 = frames_db(voice[:n], 5000, 11000), frames_db(y[:n], 5000, 11000)
    body0, body1 = frames_db(voice[:n], 150, 3000), frames_db(y[:n], 150, 3000)
    e, v = ess[:len(top0)], vowel[:len(top0)]
    return {
        'ess_change_db': round(float(np.mean(top1[e] - top0[e])), 2),
        'vowel_top_change_db': round(float(np.mean(top1[v] - top0[v])), 2),
        'body_change_during_ess_db': round(float(np.mean(body1[e] - body0[e])), 2),
        'ess_spread_before_db': round(float(np.percentile(top0[e], 95) - np.percentile(top0[e], 50)), 2),
        'ess_spread_after_db': round(float(np.percentile(top1[e], 95) - np.percentile(top1[e], 50)), 2),
    }


def match(fn, lo, hi, voice, ess, vowel, rising):
    """the setting at which fn takes the target amount off the esses. rising: more of the control means more cut"""
    for _ in range(14):
        mid = 0.5 * (lo + hi)
        cut = measure(voice, fn(voice, mid), ess, vowel)['ess_change_db']
        if (cut > TARGET_DB) == rising: lo = mid
        else: hi = mid
    return 0.5 * (lo + hi)


def write_wav(path, y):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(FS); w.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())


def main():
    lab = Lab(sys.argv[1])
    voice = np.fromfile(sys.argv[2], dtype=np.float32).astype(np.float64)
    voice *= 10 ** (-6 / 20) / np.abs(voice).max()
    ess, vowel = kinds(voice)
    contenders = {
        'MU de-esser, engine 3': (lambda x, thr: lab.deess(x, thr, 10.0, 6500.0, 1, 1), -70.0, 0.0, False, 'threshold, dB (range 10 dB, 6.5 kHz, split band)'),
        'MU de-esser, engine 4': (lambda x, thr: lab.deess(x, thr, 10.0, 6500.0, 1, 2), -70.0, 0.0, False, 'threshold, dB (range 10 dB, 6.5 kHz, split band)'),
        'Airwindows DeEss': (airwindows_deess, 0.0, 1.0, True, 'intensity (max de-ess and frequency at their defaults)'),
    }
    out = {'matched_to': 'esses 6 dB down in the 5 to 11 kHz band, on the same vocal', 'ess_frames': int(ess.sum()), 'voiced_frames': int(vowel.sum()), 'frame_ms': 10, 'rows': []}
    for i, (name, (fn, lo, hi, rising, what)) in enumerate(contenders.items()):
        setting = match(fn, lo, hi, voice, ess, vowel, rising)
        y = fn(voice, setting)
        row = {'name': name, 'set_by': what, 'setting': round(setting, 3)}
        row.update(measure(voice, y, ess, vowel))
        out['rows'].append(row)
        if len(sys.argv) >= 4:
            os.makedirs(sys.argv[3], exist_ok=True)
            if i == 0: write_wav(os.path.join(sys.argv[3], 'deess_0_dry.wav'), voice)
            write_wav(os.path.join(sys.argv[3], f"deess_{i + 1}_{name.replace(' ', '_').replace(',', '')}.wav"), y)
    print(json.dumps(out, indent=1))


if __name__ == '__main__':
    main()
