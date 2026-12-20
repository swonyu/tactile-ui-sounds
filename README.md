# Tactile 12

Play button presses, menu opens, confirmations and errors in three different materials. Compare a soft paper tap with a ringing ceramic edge or a mechanical switch. Arrange up to eight sounds, adjust the time between steps and export the interaction as a single WAV file.

[Open the free sampler](https://swonyu.github.io/tactile-ui-sounds/) · [Usage rights](USAGE.txt)

[![Tactile 12, free interface sounds and a browser sequence builder](docs/tactile-12.png)](https://swonyu.github.io/tactile-ui-sounds/)

## Try a checkout interaction

1. Select **Paper**, press **1**, then choose **Add step**.
2. Select **Relay**, press **2** and add that step.
3. Select **Ceramic**, press **3** and add the final step.
4. Choose **175 ms** for the step time and press **Play**. Use **Mix WAV** to save the result.

Key **4** selects an error sound. Escape stops playback. Turn off the single-key shortcuts in the help dialog if they get in your way. The volume slider controls the preview only. Export your mix before reloading because the sequence lives in memory.

The sampler runs locally, including from a saved copy of [docs/index.html](docs/index.html). It has no dependencies, analytics, microphone access or account requirement. Individual files and mixed WAVs are created in the browser.

## Use the sounds directly

Each of the twelve sounds comes in two mono formats at 48 kHz. Choose [24-bit WAV](audio/WAV) for editing or [Ogg Vorbis](audio/OGG) for smaller files. Both versions use the same material and action names. The [catalog](audio/catalog.json) includes paths, durations in seconds and WAV peak levels.

- **Paper**  [Press](audio/WAV/Paper/press_01.wav) · [Open](audio/WAV/Paper/open_01.wav) · [Confirm](audio/WAV/Paper/confirm_01.wav) · [Error](audio/WAV/Paper/error_01.wav)
- **Ceramic**  [Press](audio/WAV/Ceramic/press_01.wav) · [Open](audio/WAV/Ceramic/open_01.wav) · [Confirm](audio/WAV/Ceramic/confirm_01.wav) · [Error](audio/WAV/Ceramic/error_01.wav)
- **Relay**  [Press](audio/WAV/Relay/press_01.wav) · [Open](audio/WAV/Relay/open_01.wav) · [Confirm](audio/WAV/Relay/confirm_01.wav) · [Error](audio/WAV/Relay/error_01.wav)

## Godot 4 button sounds

[Download the Godot project](https://github.com/swonyu/tactile-ui-sounds/releases/download/v1.2.0/Tactile-12-Godot.zip) · [Setup guide](https://swonyu.github.io/tactile-ui-sounds/godot/) · [Script and usage rights](godot/README.md)

Press **Reload scene** in the example and listen to the tone continue into the next menu. The audio players live in an Autoload that connects to existing and new buttons. Choose one of three materials, change the sound on a particular button with a group or leave it silent. You can use just the `tactile_ui` folder in an existing project. The example was tested in Godot 4.8 on macOS.

## Mix a cue from the command line

The [Tactile Cues skill](skills/tactile-cues/SKILL.md) works with these sounds or short WAVs you already have. Run this from the project folder with Python 3.9 or newer. It uses the standard library and leaves the source files alone.

```sh
python3 skills/tactile-cues/scripts/render.py audio/WAV skills/tactile-cues/assets/menu-confirm.json menu-confirm.wav
```

The [example recipe](skills/tactile-cues/assets/menu-confirm.json) starts with a paper tap, brings in a softer switch after 38 ms and plays a ceramic confirmation at 124 ms. Lower the chime by setting its `semitones` to zero and use a new output name to compare the two versions. A positive pitch change also shortens the sound. The result is a mono 24 bit WAV at 48 kHz.

If you use a coding agent that supports local skills, the entire `skills/tactile-cues` folder is portable. The audio stays in your project. For example, ask the agent to use the tap and chime in your game folder to create a short confirmation, keep the chime 90 ms behind the tap and save both the WAV and its recipe.

## Install a sound player with shadcn

The [registry index](https://swonyu.github.io/tactile-ui-sounds/r/registry.json) lists three independent TypeScript utilities. Run one of these commands in a project with shadcn configured.

```sh
npx shadcn@latest add https://swonyu.github.io/tactile-ui-sounds/r/tactile-paper.json
npx shadcn@latest add https://swonyu.github.io/tactile-ui-sounds/r/tactile-ceramic.json
npx shadcn@latest add https://swonyu.github.io/tactile-ui-sounds/r/tactile-relay.json
```

Each item installs one file in your configured `lib` directory. It includes four WAVs and a Web Audio player with no runtime packages or audio requests. The example below uses Paper and assumes your `@/lib` alias points to that directory.

```ts
import { createPaperSounds } from "@/lib/tactile-paper"

// Call on the client when the button is mounted.
export function mountConfirmSound(button: HTMLButtonElement) {
  const sounds = createPaperSounds({ volume: 0.6 })
  const onClick = () => {
    void sounds.play("confirm").then((scheduled) => {
      if (!scheduled) console.warn("Sound unavailable. Try again on the next click.")
    })
  }
  button.addEventListener("click", onClick)
  return () => {
    button.removeEventListener("click", onClick)
    void sounds.dispose()
  }
}
```

Call `play` from a user gesture. It accepts `press`, `open`, `confirm` or `error` and resolves to whether playback was scheduled. A blocked or failed attempt can be retried on the next gesture. Volume must be a finite number from 0 to 1 and defaults to 0.6. Sounds can overlap. Dispose the player when the view unmounts. Create a new player on each mount, including when React Strict Mode runs an effect setup again after cleanup. The module can be imported during server rendering.

`dispose()` immediately stops active sounds and disables further playback. It resolves to `true` when the audio context is closed or no context was created. If closing fails or takes longer than 1.2 seconds and the context is still open, it resolves to `false`. The player stays disabled. Calls made while an attempt is pending share that attempt. After a timeout, call `dispose()` again to check whether the context has closed. If the original close is still pending, the call returns `false` without starting another close. Once that attempt settles with the context still open, a subsequent call can retry.

The [usage terms](USAGE.txt) permit personal and commercial projects and make credit optional. Standalone sound pack and sampler redistribution is restricted. The full notice is included in each installed file. The audio was synthesized with original code developed with AI assistance.

## Add a sound to a web game

Copy `src/trigger.mjs` and `audio/` to your project, keeping the folder structure. Serve them from your app or a local HTTP server. Use the [working example](example.html) as a starting point.

```js
import { createTactile } from './src/trigger.mjs'

const player = createTactile({ volume: 0.65 })
const button = document.querySelector('#confirm')
button.addEventListener('click', () => {
  player.play('Ceramic', 'confirm').catch(console.warn)
})
```

Call `play` from a user gesture to enable browser audio. Each play can overlap the previous one. Use `await player.preload('Paper')` to prepare one material, or `await player.preload()` for all twelve clips. A relative `base` points to the audio folder relative to the module URL. The default format is `wav`. Use `format: 'ogg'` where your browser supports Vorbis. Call `await player.dispose()` when the game closes. During playback, the player waits up to 1.2 seconds for audio to unlock and another 1.2 seconds for the clip to load. Preload the sounds to avoid a delay on the first tap. Each clip has an eight-second load deadline. A stalled clip is dropped from the cache so the next request can retry it.

## Build and check

Use a recent Node.js release. No package installation is needed. Run `node registry/build.mjs` to rebuild the registry from the free WAVs and template. Run `node registry/build.mjs --check` to verify generated files and `node --test test/registry.test.mjs` to check the registry and simulated playback with Node 24 or newer.

Run `node build.mjs` to rebuild the standalone HTML from the catalog and sources. Run `node test/engine.test.mjs` and `node test/trigger.test.mjs` to check the sound files, timing, exported audio and playback helper.

Run `python3 -B -m unittest discover -s test -p 'test_cues.py'` to test the optional offline renderer.

The sampler reads 24-bit PCM directly, draws each waveform from the actual samples and sums the selected clips at the specified intervals. The mixer preserves overlapping tails and lowers the whole sequence if its peak exceeds 89% of full scale.

## Use in projects

Personal and commercial use in finished projects is permitted. Attribution is optional. Redistribution as a standalone sound pack or sampler is restricted. See the [usage terms](USAGE.txt) for details. The sounds were synthesized with original code developed with AI assistance.

For additional actions and alternate takes, the related [Tactile 96 sound library](https://salayed.gumroad.com/l/tactile-96-ui-sounds) is available separately. These twelve sounds are included in that library.
