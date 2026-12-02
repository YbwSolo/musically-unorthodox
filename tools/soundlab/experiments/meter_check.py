#!/usr/bin/env python3
"""MU's loudness meter against FFmpeg's, on the same audio.

Both follow ITU-R BS.1770 (K-weighting, 400 ms blocks, the two gates) and report true peak from an oversampled
signal. FFmpeg's ebur128 filter is an independent implementation, so agreement here is evidence that the
numbers the plugin shows, and that the mastering assistant aims for, are the standard's numbers.

  python3 tools/soundlab/experiments/meter_check.py path/to/MUSoundLab file1.f32 [file2.f32 ...]

Each file is raw 32-bit float, mono, 48 kHz; it is measured as the same signal on both channels.
The recordings used for the saved result are not in the repository.
"""
import json, os, re, subprocess, sys, tempfile
import numpy as np


def ffmpeg_read(path):
    out = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-f', 'f32le', '-ar', '48000', '-ac', '1', '-i', path,
                          '-af', 'pan=stereo|c0=c0|c1=c0,ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    tail = out[out.rfind('Summary:'):]
    lufs = float(re.search(r'I:\s+(-?[\d.]+) LUFS', tail).group(1))
    peak = float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', tail).group(1))
    return lufs, peak


def main():
    lab, files = sys.argv[1], sys.argv[2:]
    rows = []
    for index, path in enumerate(files):
        mine = json.loads(subprocess.run([lab, path, os.devnull, 'meter'], capture_output=True, text=True, check=True).stdout.strip().splitlines()[-1])
        lufs, peak = ffmpeg_read(path)
        rows.append({'file': index + 1, 'seconds': round(os.path.getsize(path) / 4 / 48000, 1),
                     'mu_integrated_lufs': round(mine['integrated_lufs'], 2), 'ffmpeg_integrated_lufs': lufs, 'difference_lu': round(mine['integrated_lufs'] - lufs, 2),
                     'mu_true_peak_dbtp': round(mine['true_peak_dbtp'], 2), 'ffmpeg_true_peak_dbtp': peak, 'difference_db': round(mine['true_peak_dbtp'] - peak, 2)})
    print(json.dumps(rows, indent=1))


if __name__ == '__main__':
    main()
