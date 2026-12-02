#!/usr/bin/env python3
"""Open-source research, experiment 2: MU's saturator against two Airwindows saturators, at the same amount.

Compared, each set to add the same total harmonic distortion (2 %) to a 220 Hz tone at -12 dBFS:
  - MU saturator: tape and warm (fully wet, set by drive), and the tube as it was up to engine 3 and as it is
    from engine 4 (at its lowest drive the tube adds more than 2 % fully wet, so it is set by its mix control,
    which is how it is turned down in use). MUSoundLab, module "sat".
  - Density from Airwindows, at full density with its highpass off, driven by a gain in front
  - PurestDrive from Airwindows, at full intensity, driven by a gain in front
Both Airwindows algorithms are MIT licensed (Copyright (c) 2016 airwindows, github.com/airwindows/airwindows,
plugins/LinuxVST/src/Density/DensityProc.cpp and PurestDrive/PurestDriveProc.cpp). They are transcribed below
for measurement only; neither is in the plugin.

What is measured, with every one of them at that same amount:
  harmonics    the level of harmonics 2 to 5 of the 220 Hz tone: the character (even = warm, odd = edgy)
  quiet        the distortion of the same tone at -40 dBFS: whether a quiet sound is left clean
  aliasing     everything below 20 kHz that is not a harmonic of a 6163 Hz tone at -6 dBFS: false tones from
               the sample rate
  sibilance    two tones at 6 and 7 kHz, -12 dBFS each: what appears below 5 kHz (the "spit" that saturation
               adds to S sounds), against the tones
  on a voice   how much the peaks come down against the average (crest), and the change in the top end

  python3 tools/soundlab/experiments/sat_compare.py path/to/MUSoundLab [voice.f32 out_dir]

voice.f32: raw 32-bit float, mono, 48 kHz. With it, level-matched listening files are written to out_dir.
A measurement says what each one does. It does not say which sounds better: that takes ears.
"""
import json, os, subprocess, sys, tempfile, wave
import numpy as np

FS = 48000
TARGET_THD_DB = -34.0          # 2 %


def density(x, gain_db):
    """Airwindows Density (MIT) at density 1.0 (control A = 0.4), highpass off, output and wet full."""
    g = 10 ** (gain_db / 20)
    v = x.astype(np.float64) * g
    b = np.minimum(np.abs(v) * 1.57079633, 1.57079633)
    return np.sign(v) * np.sin(b) / g          # with density 1.0 the blend is all shaped signal


def purest_drive(x, gain_db):
    """Airwindows PurestDrive (MIT) at intensity 1.0."""
    g = 10 ** (gain_db / 20)
    v = x.astype(np.float64) * g
    s = np.sin(v)
    prev = np.concatenate(([0.0], s[:-1]))     # previousSample is sin(dry) of the sample before
    apply = np.abs(prev + s) / 2.0
    return (v * (1.0 - apply) + s * apply) / g


class Lab:
    def __init__(self, path):
        self.path, self.tmp = path, tempfile.mkdtemp()

    def sat(self, x, kind, drive_db, mix=1.0, engine=4):
        a, b = os.path.join(self.tmp, 'in.f32'), os.path.join(self.tmp, 'out.f32')
        x.astype(np.float32).tofile(a)
        subprocess.run([self.path, a, b, 'sat', f'type={kind}', f'drive={drive_db}', f'mix={mix}', f'engine={engine}'], check=True, capture_output=True)
        return np.fromfile(b, dtype=np.float32).reshape(-1, 2)[:, 0].astype(np.float64)[:len(x)]


def tone(hz, db, seconds=2.0):
    return 10 ** (db / 20) * np.sin(2 * np.pi * hz * np.arange(int(FS * seconds)) / FS)


def spectrum(y):
    y = y[FS // 2:]                           # past any settling
    w = np.blackman(len(y))
    return np.abs(np.fft.rfft(y * w)) / (w.sum() / 2), np.fft.rfftfreq(len(y), 1 / FS)


def band(S, f, hz, width=12.0):
    return np.sqrt(np.sum(S[(f > hz - width) & (f < hz + width)] ** 2))


def thd_db(y, hz=220.0):
    S, f = spectrum(y)
    fund = band(S, f, hz)
    harm = np.sqrt(sum(band(S, f, hz * k) ** 2 for k in range(2, int(20000 / hz))))
    return 20 * np.log10(harm / fund + 1e-12)


def match(fn, lo, hi):
    """the drive at which fn adds the target distortion to the 220 Hz tone"""
    x = tone(220.0, -12.0)
    for _ in range(18):
        mid = 0.5 * (lo + hi)
        if thd_db(fn(x, mid)) < TARGET_THD_DB: lo = mid
        else: hi = mid
    return 0.5 * (lo + hi)


def measure(fn, drive):
    row = {}
    y = fn(tone(220.0, -12.0), drive)
    S, f = spectrum(y)
    fund = band(S, f, 220.0)
    row['thd_db'] = round(float(thd_db(y)), 1)
    for k in (2, 3, 4, 5):
        row[f'h{k}_db'] = round(float(20 * np.log10(band(S, f, 220.0 * k) / fund + 1e-12)), 1)
    y = fn(tone(6163.0, -6.0), drive)
    S, f = spectrum(y)
    fund = band(S, f, 6163.0)
    keep = np.ones(len(S), bool)
    for k in range(1, 4): keep &= ~((f > 6163.0 * k - 40) & (f < 6163.0 * k + 40))
    keep &= (f > 30) & (f < 20000)             # what can be heard: a harmonic left just under half the sample rate is not counted
    row['aliasing_db'] = round(float(20 * np.log10(np.sqrt(np.sum(S[keep] ** 2)) / fund + 1e-12)), 1)
    y = fn(tone(6000.0, -12.0) + tone(7000.0, -12.0), drive)
    S, f = spectrum(y)
    tones = np.sqrt(band(S, f, 6000.0) ** 2 + band(S, f, 7000.0) ** 2)
    low = (f > 30) & (f < 5000)
    row['sibilance_spit_db'] = round(float(20 * np.log10(np.sqrt(np.sum(S[low] ** 2)) / tones + 1e-12)), 1)
    return row


def rms_db(y):
    frames = y[:len(y) // 2400 * 2400].reshape(-1, 2400)
    level = np.sqrt(np.mean(frames ** 2, axis=1))
    loud = level > level.max() * 10 ** (-30 / 20)       # the parts where there is voice
    return 20 * np.log10(np.sqrt(np.mean(frames[loud] ** 2)))


def top_share_db(y):
    S = np.abs(np.fft.rfft(y)) ** 2; f = np.fft.rfftfreq(len(y), 1 / FS)
    return 10 * np.log10(S[(f > 6000) & (f < 16000)].sum() / S[(f > 100) & (f < 16000)].sum())


def write_wav(path, y):
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(FS); w.writeframes(pcm.tobytes())


def main():
    lab = Lab(sys.argv[1])
    contenders = {
        'MU tape': (lambda x, d: lab.sat(x, 0, d), 0.0, 30.0, 'drive, dB'),
        'MU warm': (lambda x, d: lab.sat(x, 2, d), 0.0, 30.0, 'drive, dB'),
        'MU tube, engine 3': (lambda x, m: lab.sat(x, 1, 0.0, m, 3), 0.0, 1.0, 'mix at 0 dB of drive'),
        'MU tube, engine 4': (lambda x, m: lab.sat(x, 1, 0.0, m, 4), 0.0, 1.0, 'mix at 0 dB of drive'),
        'Airwindows Density': (density, -30.0, 20.0, 'gain in front, dB'),
        'Airwindows PurestDrive': (purest_drive, -10.0, 30.0, 'gain in front, dB'),
    }
    out = {'matched_to': 'THD of 2 % (-34 dB) on a 220 Hz tone at -12 dBFS', 'rows': []}
    drives = {}
    for name, (fn, lo, hi, what) in contenders.items():
        drives[name] = match(fn, lo, hi)
        row = {'name': name, 'set_by': what, 'setting': round(drives[name], 2)}
        x40 = tone(220.0, -40.0)
        row['thd_at_-40dbfs_db'] = round(float(thd_db(fn(x40, drives[name]))), 1)
        row.update(measure(fn, drives[name]))
        out['rows'].append(row)

    if len(sys.argv) >= 4:
        voice = np.fromfile(sys.argv[2], dtype=np.float32).astype(np.float64)
        voice *= 10 ** (-6 / 20) / np.abs(voice).max()            # peaks at -6 dBFS: loud, and still inside the range the two sine shapers are meant for
        os.makedirs(sys.argv[3], exist_ok=True)
        base = rms_db(voice)
        crest = lambda y: 20 * np.log10(np.abs(y).max()) - rms_db(y)
        write_wav(os.path.join(sys.argv[3], 'sat_0_dry.wav'), voice)
        for i, row in enumerate(out['rows']):
            fn = contenders[row['name']][0]
            y = fn(voice, drives[row['name']])
            y = y * 10 ** ((base - rms_db(y)) / 20)                # the same loudness as the dry voice
            n = min(len(y), len(voice))
            # lined up in time with the dry voice (the plugin's saturator is late by its oversampling filters)
            seg = slice(FS, FS * 3)
            lags = range(0, 400)
            lag = max(lags, key=lambda k: float(np.dot(y[seg.start + k:seg.stop + k], voice[seg])))
            y = np.concatenate((y[lag:], np.zeros(lag)))
            row['late_by_samples'] = lag
            row['voice_crest_change_db'] = round(float(crest(y) - crest(voice)), 2)
            row['voice_top_end_change_db'] = round(float(top_share_db(y) - top_share_db(voice)), 2)
            row['voice_changed_by_db'] = round(float(20 * np.log10(np.sqrt(np.mean((y[:n] - voice[:n]) ** 2)) / np.sqrt(np.mean(voice[:n] ** 2)))), 1)
            write_wav(os.path.join(sys.argv[3], f"sat_{i + 1}_{row['name'].replace(' ', '_')}.wav"), y)
    print(json.dumps(out, indent=1))


if __name__ == '__main__':
    main()
