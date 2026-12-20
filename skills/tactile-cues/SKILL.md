---
name: tactile-cues
description: Layer short local WAV files into a game or app sound effect. Use to time a click, tune button feedback, build a confirmation cue or render repeatable pitch and volume variations for a UI.
license: Personal and commercial use. See USAGE.txt for terms.
---

# Tactile Cues

Keep a JSON recipe alongside each rendered effect so a designer can change one layer and recreate the cue. The renderer runs locally with Python 3.9 or newer and uses the standard library. It does not need an audio editor or an API key. See [usage rights](USAGE.txt).

## Pick the sounds

Use the project's own sounds or other files cleared for the intended use. Pick one folder as the audio root. Its inputs can be 16 or 24 bit PCM WAV, mono or stereo, at 44.1 or 48 kHz. Trim longer recordings to two seconds or less in a separate working copy. Stereo mixes down to mono, so check for cancellation if a layer goes quiet.

For a button that opens a panel, place a short press on the input and a softer mechanical sound about 40 ms later. For a successful action, try a short chime near the end. If the action waits on a server, render the click and confirmation separately. Only play the chime when the action succeeds.

## Write a recipe

Save a UTF-8 JSON array of one to twelve layers in a file of up to 128 KiB. Each `file` is a relative WAV path under the audio root. Use forward slashes. The audio root, paths inside it and recipe must be free of symbolic links. The three optional numbers default to zero.

```json
[
  {"file": "tap.wav"},
  {"file": "chime.wav", "at_ms": 90, "gain_db": -4, "semitones": 2}
]
```

* `at_ms` is an absolute start time from 0 to 4000 whole milliseconds. Give layers the same start time to play them together.
* `gain_db` adjusts the layer from -48 to +6 dB before mixing.
* `semitones` shifts pitch from -12 to +12, including fractional values. It changes speed as well. An octave up halves the duration.

## Render and check

Resolve [the renderer](scripts/render.py) and [the example recipe](assets/menu-confirm.json) from the skill folder. Pass the audio root, the recipe and a new WAV path in an existing folder as separate arguments. The command below assumes you saved the recipe as `cue.json` in the skill folder and put the two input files under `sounds/`.

```sh
python3 scripts/render.py sounds cue.json confirm.wav
```

In a Tactile 12 checkout, the example works with the repository's `audio/WAV` folder. In an extracted Tactile 96 library, use its `WAV` folder. For other libraries, replace the recipe paths with the actual filenames. No pack is required.

The output is mono 24 bit PCM at 48 kHz. The renderer reduces the whole mix if its peak exceeds 89 percent of full scale. It leaves quieter mixes alone. Use a fresh filename for each take. Check the reported frame count divided by 48000 against the intended duration and confirm the file opens. Listen at the intended game or app volume when playback is available. Report what was checked and give the paths to the WAV and recipe.
