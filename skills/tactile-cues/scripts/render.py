"""Mix a short UI cue offline. Usage: python3 render.py AUDIO_ROOT RECIPE.json NEW.wav"""

import json
import math
import os
import stat
import struct
import sys
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from operator import mul
from pathlib import Path

RATE = 48000
FULL_SCALE = 1 << 23
LIMIT = int(0.89 * FULL_SCALE)
RECIPE_LIMIT = 128 * 1024
FIELDS = {"file", "at_ms", "gain_db", "semitones"}


def unique_fields(pairs):
    item = dict(pairs)
    if len(item) != len(pairs):
        raise ValueError("duplicate recipe field")
    return item


def layer(item):
    if not isinstance(item, dict) or "file" not in item or item.keys() - FIELDS:
        raise ValueError("use file and optional at_ms, gain_db, semitones only")
    name = item["file"]
    if (not isinstance(name, str) or not name.lower().endswith(".wav")
            or "\\" in name or ":" in name or not name.isprintable()
            or any(not p or p.endswith((" ", ".")) for p in name.split("/"))):
        raise ValueError("use a relative WAV path with forward slashes, without . or .. segments")
    name.encode("utf-8")
    at = item.get("at_ms", 0)
    if type(at) is not int or not 0 <= at <= 4000:
        raise ValueError("at_ms must be an integer from 0 to 4000")
    values = []
    for field, low, high in (("gain_db", -48, 6), ("semitones", -12, 12)):
        x = item.get(field, 0)
        if type(x) not in (int, Decimal) or not low <= x <= high:
            raise ValueError(f"{field} must be a number from {low} to {high}")
        values.append(float(x))
    return name, at * 48, 10 ** (values[0] / 20), 2 ** (values[1] / 12)


def recipe(path):
    try:
        with regular_file(path) as stream:
            raw = stream.read(RECIPE_LIMIT + 1)
    except (OSError, ValueError):
        raise ValueError("recipe must be a readable regular file without symlinks") from None
    if len(raw) > RECIPE_LIMIT:
        raise ValueError("recipe exceeds 128 KiB")
    try:
        data = json.loads(raw.decode("utf-8"), parse_float=Decimal, object_pairs_hook=unique_fields)
    except (UnicodeError, json.JSONDecodeError, InvalidOperation, RecursionError):
        raise ValueError("invalid UTF-8 JSON recipe") from None
    if not isinstance(data, list) or not 1 <= len(data) <= 12:
        raise ValueError("recipe must be an array of 1 to 12 layers")
    return [layer(item) for item in data]


def regular_file(path, directory=None):
    """Reject links and non-files before opening, including blocking FIFOs."""
    info = os.stat(path, dir_fd=directory, follow_symlinks=False)
    if (not stat.S_ISREG(info.st_mode) or
            getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError("expected a regular file without symlinks")
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NONBLOCK", 0)
    fd = os.open(path, flags | getattr(os, "O_NOFOLLOW", 0), dir_fd=directory)
    if not os.path.samestat(info, os.fstat(fd)):
        os.close(fd)
        raise ValueError("input changed while opening")
    return os.fdopen(fd, "rb")


def open_audio(root, name):
    parts = name.split("/")
    if os.open in os.supports_dir_fd and hasattr(os, "O_NOFOLLOW") and hasattr(os, "O_DIRECTORY"):
        # Keep each lookup relative to an open directory, even during a rename.
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY
        folder = os.open(root, flags)
        try:
            for part in parts[:-1]:
                child = os.open(part, flags, dir_fd=folder)
                os.close(folder)
                folder = child
            return regular_file(parts[-1], folder)
        finally:
            os.close(folder)
    # Windows junctions are reparse points even when is_symlink is false.
    path = root
    for part in [""] + parts[:-1]:
        path = path / part
        info = path.lstat()
        if (not stat.S_ISDIR(info.st_mode) or
                getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError("audio paths cannot include links")
    path.resolve(strict=True).relative_to(root.resolve(strict=True))
    return regular_file(path / parts[-1])


def pcm_format(data, size):
    if len(data) < 16 or size == 17:
        raise ValueError("short WAV format chunk")
    if size > 16 and (len(data) < 18 or struct.unpack_from("<H", data, 16)[0] > size - 18):
        raise ValueError("invalid WAV format extension")
    tag, channels, rate, byte_rate, align, bits = struct.unpack_from("<HHIIHH", data)
    if tag == 0xFFFE:
        # WAVE_FORMAT_EXTENSIBLE with the integer PCM subformat GUID.
        pcm = bytes.fromhex("01000000 0000 1000 8000 00aa00389b71")
        if (len(data) < 40 or data[24:40] != pcm or
                struct.unpack_from("<H", data, 16)[0] < 22 or
                struct.unpack_from("<H", data, 18)[0] != bits):
            raise ValueError("unsupported extensible WAV format")
    elif tag != 1:
        raise ValueError("audio must be integer PCM WAV")
    if channels not in (1, 2) or bits not in (16, 24) or rate not in (44100, RATE):
        raise ValueError("use mono or stereo 16/24-bit PCM at 44100 or 48000 Hz")
    if align != channels * (bits // 8) or byte_rate != rate * align:
        raise ValueError("inconsistent WAV frame size or byte rate")
    return rate, channels, bits, align


def read_wav(stream):
    """Walk RIFF chunks, skipping metadata without loading it into memory."""
    total = os.fstat(stream.fileno()).st_size
    head = stream.read(12)
    if (head[:4] != b"RIFF" or head[8:] != b"WAVE" or
            struct.unpack_from("<I", head, 4)[0] != total - 8):
        raise ValueError("invalid or truncated RIFF/WAVE file")
    fmt = data = None
    while stream.tell() < total:
        header = stream.read(8)
        if len(header) != 8:
            raise ValueError("truncated WAV chunk")
        tag, size = struct.unpack("<4sI", header)
        end = stream.tell() + size
        if end > total:
            raise ValueError("truncated WAV chunk")
        if tag == b"fmt ":
            if fmt is not None:
                raise ValueError("duplicate WAV format chunk")
            fmt = pcm_format(stream.read(min(40, size)), size)
        elif tag == b"data":
            if fmt is None or data is not None:
                raise ValueError("invalid WAV data chunk order")
            rate, channels, bits, align = fmt
            if not size or size % align or size > 2 * rate * align:
                raise ValueError("audio must contain whole frames lasting at most two seconds")
            data = stream.read(size)
            if len(data) != size:
                raise ValueError("truncated WAV samples")
        # Some WAV writers omit the last pad byte on an odd-sized file.
        stream.seek(end + (size % 2 if end < total else 0))
    if data is None:
        raise ValueError("missing WAV data")
    # Work in signed 24-bit units so an unchanged 48 kHz signal stays exact.
    if bits == 16:
        samples = [x << 8 for x, in struct.iter_unpack("<h", data)]
    else:
        samples = [lo + (hi << 8) for lo, hi in struct.iter_unpack("<Bh", data)]
    if channels == 2:
        samples = [(a + b) * 0.5 for a, b in zip(samples[::2], samples[1::2])]
    return rate, samples


def resample(samples, step):
    """Interpolate Blackman-windowed sinc phases, with zero outside the clip."""
    if step == 1:
        return samples
    count = max(1, int(len(samples) / step + 0.5))
    # Widen the filter in input samples when pitching up. Leave room for
    # its transition band below the new Nyquist frequency.
    radius = math.ceil(32 * max(1, step))
    cutoff = 0.92 / step if step > 1 else 1.0
    phases = 512

    @lru_cache(maxsize=phases + 1)
    def kernel(phase):
        coeff = []
        for j in range(1 - radius, radius + 1):
            t = math.pi * (j - phase / phases)
            c = math.cos(t / radius)
            window = 0.34 + 0.5 * c + 0.16 * c * c
            coeff.append(window * (math.sin(t * cutoff) / t if t else cutoff))
        total = math.fsum(coeff)
        return [x / total for x in coeff]

    padded = [0] * (radius - 1) + samples + [0] * radius
    result = []
    for i in range(count):
        pos = i * step
        left = int(pos)
        phase = (pos - left) * phases
        p = int(phase)
        frame = padded[left:left + 2 * radius]
        a = math.fsum(map(mul, frame, kernel(p)))
        if p != phase:
            b = math.fsum(map(mul, frame, kernel(p + 1)))
            a += (b - a) * (phase - p)
        result.append(a)
    return result


def mix(root, layers):
    out = []
    for i, (name, start, gain, speed) in enumerate(layers, 1):
        try:
            with open_audio(root, name) as source:
                rate, samples = read_wav(source)
        except OSError as exc:
            raise ValueError(f"layer {i}: cannot open WAV ({exc.strerror})") from None
        except ValueError as exc:
            raise ValueError(f"layer {i}: {exc}") from None
        samples = resample(samples, rate / RATE * speed)
        end = start + len(samples)
        if end > len(out):
            out.extend([0.0] * (end - len(out)))
        for j, sample in enumerate(samples, start):
            out[j] += sample * gain
    return out


def write_wav(path, samples):
    peak = max(abs(min(samples)), abs(max(samples)))
    if round(peak) == 0:
        raise ValueError("the mix is silent at 24-bit precision")
    scale = min(1.0, LIMIT / peak)
    size = 3 * len(samples)
    payload = bytearray(struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + size + size % 2,
                                    b"WAVE", b"fmt ", 16, 1, 1, RATE, RATE * 3, 3, 24,
                                    b"data", size))
    for sample in samples:
        payload.extend(round(sample * scale).to_bytes(3, "little", signed=True))
    if size % 2:
        payload.append(0)
    # The only write is an exclusive create after the entire render succeeds.
    with path.open("xb") as output:
        output.write(payload)
    return 20 * math.log10(round(peak * scale) / FULL_SCALE)


def main(args):
    if len(args) != 3:
        raise ValueError("usage: python3 render.py AUDIO_ROOT RECIPE.json NEW.wav")
    root, specification, target = map(Path, args)
    if target.suffix.lower() != ".wav":
        raise ValueError("output must be a new .wav file")
    if os.path.lexists(target):
        raise FileExistsError
    samples = mix(root, recipe(specification))
    peak = write_wav(target, samples)
    print(f"{len(samples)} frames, peak {peak:.2f} dBFS")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except FileExistsError:
        sys.exit("error: output already exists")
    except OSError as exc:
        sys.exit(f"error: {exc.strerror}")
    except ValueError as exc:
        sys.exit(f"error: {exc}")
