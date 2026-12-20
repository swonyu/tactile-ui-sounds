extends Node
## Register this script as the TactileUI autoload. Only native button presses
## trigger automatic cues. Add tactile_quiet to opt out on a particular button.

signal cue_played(material_name: String, action: String)

const VOICE_COUNT := 6
const MATERIALS := ["Paper", "Ceramic", "Relay"]
const ACTIONS := ["press", "open", "confirm", "error"]

var _clips: Dictionary = {}
var _material_name := "Paper"
var _enabled := true
var _volume_db := -6.0
var _voices: Array[AudioStreamPlayer] = []


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	# Warm the cache once at run time. A new project may parse autoloads
	# before the editor has imported its Ogg resources.
	for material in MATERIALS:
		var bank: Dictionary = {}
		for action in ACTIONS:
			var path := "res://tactile_ui/audio/%s/%s_01.ogg" % [material, action]
			var clip := load(path) as AudioStream
			if clip == null or clip.get_length() <= 0.0:
				_enabled = false
				push_error("TactileUI could not load " + path)
				return
			bank[action] = clip
		_clips[material] = bank
	for i in range(VOICE_COUNT):
		var voice := AudioStreamPlayer.new()
		voice.volume_db = _volume_db
		add_child(voice)
		_voices.append(voice)
	get_tree().node_added.connect(_watch_button)
	_watch_existing(get_tree().root)


func _watch_existing(node: Node) -> void:
	_watch_button(node)
	for child in node.get_children(true):
		_watch_existing(child)


func _watch_button(node: Node) -> void:
	if node is BaseButton:
		var button := node as BaseButton
		var sync := _sync_button.bind(button)
		if not button.visibility_changed.is_connected(sync):
			button.visibility_changed.connect(sync)
			button.tree_exited.connect(sync)
		_sync_button(button)


func _sync_button(button: BaseButton) -> void:
	# Godot snapshots signal listeners at emission. If a prior listener hides
	# or detaches the menu, disconnect now but finish the press in progress.
	var handler := _on_pressed.bind(button)
	var active := button.is_inside_tree() and button.is_visible_in_tree()
	if active and not button.pressed.is_connected(handler):
		button.pressed.connect(handler)
	elif not active and button.pressed.is_connected(handler):
		button.pressed.disconnect(handler)


func _on_pressed(button: BaseButton) -> void:
	if not is_instance_valid(button) or button.disabled or button.is_in_group("tactile_quiet"):
		return
	for action in ["error", "confirm", "open"]:
		if button.is_in_group("tactile_" + action):
			play_cue(action)
			return
	play_cue("press")


func set_material_name(value: String) -> bool:
	if not MATERIALS.has(value):
		return false
	_material_name = value
	return true


func get_material_name() -> String:
	return _material_name


func set_enabled(value: bool) -> void:
	_enabled = value
	if not value:
		for voice in _voices:
			voice.stop()


func is_enabled() -> bool:
	return _enabled


func set_volume_db(value: float) -> void:
	if not is_finite(value):
		return
	_volume_db = clampf(value, -80.0, 0.0)
	for voice in _voices:
		voice.volume_db = _volume_db


func get_volume_db() -> float:
	return _volume_db


func play_cue(action: String) -> bool:
	if not _enabled or not is_inside_tree() or _voices.is_empty():
		return false
	var bank: Dictionary = _clips[_material_name]
	if not bank.has(action):
		return false
	# Reuse a free player first. Under load only the oldest voice is replaced.
	var voice := _voices[0]
	for candidate in _voices:
		if not candidate.playing:
			voice = candidate
			break
	_voices.erase(voice)
	_voices.append(voice)
	voice.stop()
	voice.stream = bank[action]
	voice.play()
	if not voice.playing:
		return false
	cue_played.emit(_material_name, action)
	return true
