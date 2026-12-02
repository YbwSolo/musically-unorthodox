#!/usr/bin/env python3
"""How far a peak stands over the soft clipper's threshold after it, on real mixes.

The clipper rounds peaks at four times the sample rate. Coming back down removes the harmonics above the top
of hearing, and a peak without them is a little taller again. A test tone showed up to 1.9 dB; this measures
it on music. The clipper is always followed by the true-peak limiter, which is what holds the ceiling, so this
is how much the limiter is left to do on a clipped peak, not a level that leaves the plugin.

  python3 tools/soundlab/experiments/clip_overshoot.py path/to/MUSoundLab mix1.f32 [mix2.f32 ...]

Each mix is raw 32-bit float, mono, 48 kHz. The recordings used for the saved result are not in the repository.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from scipy.signal import resample_poly


def main():
    lab, files = sys.argv[1], sys.argv[2:]
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        for index, path in enumerate(files):
            x = np.fromfile(path, dtype=np.float32)
            peak_db = 20 * np.log10(np.abs(x).max())
            for over in (2.0, 4.0):                      # how far the mix's tallest peak is above the threshold
                for soft in (0.0, 0.5, 1.0):
                    thr = peak_db - over
                    out = os.path.join(tmp, 'out.f32')
                    subprocess.run([lab, path, out, 'clip', f'thr={thr}', f'soft={soft}'], check=True, capture_output=True)
                    y = np.fromfile(out, dtype=np.float32).reshape(-1, 2)[:, 0].astype(np.float64)
                    rows.append({
                        'mix': 'ABCDEFGH'[index], 'tallest_peak_over_threshold_db': over, 'softness': soft,
                        'sample_peak_over_threshold_db': round(float(20 * np.log10(np.abs(y).max()) - thr), 2),
                        'true_peak_over_threshold_db': round(float(20 * np.log10(np.abs(resample_poly(y, 4, 1)).max()) - thr), 2),
                    })
    print(json.dumps(rows, indent=1))


if __name__ == '__main__':
    main()
