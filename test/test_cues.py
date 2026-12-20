"""Exercise the offline renderer as a user would, with generated PCM fixtures."""

import cmath
import json
import math
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
import wave

RENDER = Path(__file__).resolve().parents[1] / "skills" / "tactile-cues" / "scripts" / "render.py"


def wav(path, samples, rate=48000, width=3, channels=1):
    with wave.open(str(path), "wb") as f:
        f.setparams((channels, width, rate, 0, "NONE", ""))
        f.writeframes(b"".join(x.to_bytes(width, "little", signed=True) for x in samples))


def read24(path):
    with wave.open(str(path), "rb") as f:
        assert (f.getnchannels(), f.getsampwidth(), f.getframerate()) == (1, 3, 48000)
        return [lo + hi * 256 for lo, hi in struct.iter_unpack("<Bh", f.readframes(f.getnframes()))]


class CueTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name) / "audio"
        self.root.mkdir()
        self.spec = self.root.parent / "cue.json"
        self.target = self.root.parent / "new.wav"
        self.source = self.root / "tap.wav"
        self.layer = {"file": "tap.wav"}
        wav(self.source, [0, -2053, 912, 49702, 1])

    def render(self, layers, valid=True, root=None):
        if layers is not None:
            raw = layers if isinstance(layers, bytes) else json.dumps(layers).encode()
            self.spec.write_bytes(raw)
        before = self.target.read_bytes() if self.target.exists() else None
        result = subprocess.run([sys.executable, "-B", RENDER, root or self.root, self.spec, self.target],
                                capture_output=True, text=True, timeout=10)
        if valid:
            self.assertEqual(result.returncode, 0, result.stderr)
            samples = read24(self.target)
            self.assertIn(f"{len(samples)} frames", result.stdout)
            self.assertIn("dBFS", result.stdout)
            return samples
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("error:", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(self.target.read_bytes() if self.target.exists() else None, before)

    def test_exact_low_level_copy_riff_padding_and_exclusive_output(self):
        self.assertEqual(self.render([self.layer]), [0, -2053, 912, 49702, 1])
        data = self.target.read_bytes()
        self.assertEqual(struct.unpack_from("<I", data, 4)[0], len(data) - 8)
        self.assertEqual(struct.unpack_from("<I", data, 40)[0], 15)
        self.assertEqual((len(data), data[-1]), (60, 0))
        self.render([dict(self.layer, at_ms=80)], valid=False)

    def test_stereo_average_signed_16_bit_gain_and_exact_offset(self):
        (self.root / "kit").mkdir()
        wav(self.root / "kit/button.wav", [32767, -32768, 16384, 8192], width=2, channels=2)
        wav(self.source, [1 << 20])
        out = self.render([{"file": "kit/button.wav"}, dict(self.layer, at_ms=1, gain_db=-6.0206)])
        self.assertEqual(out, [-128, 3145728] + [0] * 46 + [524288])

    def test_loud_mix_gets_one_gain_change(self):
        wav(self.source, [6000000, -3000000])
        a, b = self.render([self.layer] * 12)
        self.assertEqual(a, int(0.89 * 2**23))
        self.assertLessEqual(abs(b * 2 + a), 1)

    def test_pitch_doubles_frequency_halves_duration_and_rejects_alias(self):
        # At double speed, 1 kHz moves to 2 kHz and 16 kHz would fold back to 16 kHz.
        tone = [round(9000 * sum(math.sin(math.tau * f * i / 44100) for f in (1000, 16000)))
                for i in range(4410)]
        wav(self.source, tone, 44100, width=2)
        out = self.render([dict(self.layer, semitones=12)])
        self.assertEqual(len(out), 2400)
        middle = out[192:-192]

        def amplitude(hz):
            bins = sum(x * cmath.exp(-1j * math.tau * hz * i / 48000) for i, x in enumerate(middle))
            return 2 * abs(bins) / len(middle)

        self.assertAlmostEqual(amplitude(2000) / (9000 * 256), 1, delta=0.002)
        self.assertLess(amplitude(16000), amplitude(2000) * 0.001)

    def test_fractional_pitch_is_reproducible(self):
        wav(self.source, [250000, -32000, 1019, 0] * 120, channels=2)
        layers = [dict(self.layer, at_ms=4, gain_db=2.5, semitones=-2.5)]
        expected = 192 + round(240 * 2 ** (2.5 / 12))
        self.assertEqual(len(self.render(layers)), expected)
        first = self.target.read_bytes()
        self.target = self.target.with_name("again.wav")
        self.render(layers)
        self.assertEqual(self.target.read_bytes(), first)

    def test_invalid_recipe_never_creates_output(self):
        for layers in ([], [self.layer] * 13, [dict(self.layer, typo=1)], b"[",
                       b'[{"file":"tap.wav","file":"tap.wav"}]',
                       [dict(self.layer, at_ms=True)], [dict(self.layer, at_ms=1.5)],
                       [dict(self.layer, gain_db=float("nan"))], [dict(self.layer, gain_db=6.1)],
                       [dict(self.layer, semitones=-13)], [dict(self.layer, semitones="1")]):
            with self.subTest(recipe=layers):
                self.render(layers, valid=False)
        exact = json.dumps([self.layer]).encode().ljust(128 * 1024)
        self.render(exact + b" ", valid=False)
        self.render(exact)

    def test_invalid_audio_and_silent_cancellation(self):
        for rate, width, count in ((22050, 2, 40), (48000, 4, 40), (48000, 2, 96001)):
            wav(self.source, [100] * count, rate, width)
            self.render([self.layer], valid=False)
        wav(self.source, [-100, 100], channels=2)
        self.render([self.layer], valid=False)
        wav(self.source, [271, -12], width=2)
        self.source.write_bytes(self.source.read_bytes()[:-1])
        self.render([self.layer], valid=False)

    def test_source_confinement(self):
        outside = self.root.parent / "outside.wav"
        wav(outside, [12345])
        for path in ("../outside.wav", str(outside), "dir/../tap.wav", "C:/outside.wav"):
            self.render([{"file": path}], valid=False)
        if hasattr(os, "mkfifo"):
            os.mkfifo(self.root / "pipe.wav")
            self.render([{"file": "pipe.wav"}], valid=False)

    def test_symlinks_are_not_followed(self):
        try:
            (self.root / "alias.wav").symlink_to(self.source)
            (self.root / "folder").symlink_to(self.root, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("symlink creation unavailable")
        self.render([{"file": "alias.wav"}], valid=False)
        self.render([{"file": "folder/tap.wav"}], valid=False)
        self.render([self.layer], valid=False, root=self.root / "folder")
        link = self.root.parent / "linked.json"
        link.symlink_to(self.spec)
        self.spec = link
        self.render(None, valid=False)


if __name__ == "__main__":
    unittest.main()
