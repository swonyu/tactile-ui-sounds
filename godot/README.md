# Tactile 12 for Godot 4

Play a sound when a player activates a menu button. Switch between paper taps, ceramic tones and mechanical switches. Reload the menu while the sound plays. The audio players live outside the menu, so the tail of the sound survives the scene change.

## Try the example

Extract the ZIP and open `project.godot` in Godot. Wait for the Ogg files to import. Run the project with F5. Press Enter to hear a paper tap. Pick **Ceramic**, choose **Confirm**, then try **Reload scene**. The selection stays on Ceramic. You can also use Tab, Shift + Tab and Space. **Mute sounds** stops the current clips and silences new ones.

The example was tested in Godot 4.8 on macOS with Apple silicon. The same 12 sounds are in the [browser sampler](https://swonyu.github.io/tactile-ui-sounds/). No network connection is needed to run the project.

## Add the sounds to an existing project

1. Copy just the `tactile_ui` folder into your project root. Keep its name and contents intact. Wait for Godot to finish importing the files.
2. Open **Project → Project Settings → Globals → Autoload**. Select `res://tactile_ui/tactile_ui.gd`, set the name to `TactileUI` and click **Add**. Register it once.
3. Run your game. Activate any visible, enabled button. The script connects to `BaseButton.pressed` on existing controls and new ones. Remove any old sound handler on the same button to avoid playing two clicks.

If you export selected resources, include the Ogg files under `res://tactile_ui/audio/`. The script loads all twelve at startup. The **Export all resources** preset includes them automatically.

## Choose what each button plays

Select a button in the Scene dock. In the [Groups dock](https://docs.godotengine.org/en/stable/tutorials/scripting/groups.html), create a group below and check its box for that button. If you use several groups, the first matching group wins.

* `tactile_quiet` silences this button.
* `tactile_error` plays the error cue.
* `tactile_confirm` plays the confirmation.
* `tactile_open` plays the open cue.
* All other buttons play the press cue.

For example, add `tactile_open` to a settings button. For a save that can fail, use `tactile_quiet` and play a cue only when the result arrives.

```gdscript
func _on_save_finished(success: bool) -> void:
    TactileUI.play_cue("confirm" if success else "error")
```

When a handler disables its own button immediately, it may run before the audio callback and suppress the click. Use `button.set_deferred("disabled", true)` to start the sound first. If you need immediate disabling, use `tactile_quiet` and play a result cue yourself.

## Adjust the mix

```gdscript
func _ready() -> void:
    TactileUI.set_material_name("Relay")
    TactileUI.set_volume_db(-10.0)
    TactileUI.set_enabled(true)
```

Material names are case sensitive. Use `Paper`, `Ceramic` or `Relay`. Valid actions are `press`, `open`, `confirm` and `error`. Unknown names return false. Use `get_material_name()`, `get_volume_db()` and `is_enabled()` to read the current settings. The defaults are Paper, −6 dB and enabled. Volume is limited to −80 through 0 dB. Up to six voices can overlap on the Master bus. A seventh simultaneous press replaces the oldest. The `cue_played(material_name, action)` signal reports playback starts.

The script uses activation only. Hover, focus and slider changes do not trigger clicks. For a controller, map its confirm button to the Godot action `ui_accept` and give a button focus. Touch needs your normal button input setup. The script leaves input settings alone. The audio can run in a pause menu if that menu accepts input while paused. Choices last until you quit. To remove the integration, remove calls to `TactileUI`, remove its Autoload entry, then remove the copied folder.

See [usage rights](tactile_ui/USAGE.txt) for commercial use and redistribution. [Godot Autoload documentation](https://docs.godotengine.org/en/stable/tutorials/scripting/singletons_autoload.html) explains how a persistent node survives a scene change.
