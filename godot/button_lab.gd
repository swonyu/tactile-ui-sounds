extends Control
## This scene is only the demo. Copy the tactile_ui folder to use the sounds.

const INK := Color("#1c2624")
const PANEL := Color("#eff1eb")
const ACCENT := Color("#ff763e")
const MUTED := Color("#45514e")

var status: Label
var mute: Button
var banks: Array[Button] = []
var actions: Array[Button] = []


func _ready() -> void:
	var panel := Panel.new()
	panel.position = Vector2(40, 91)
	panel.size = Vector2(768, 95)
	panel.add_theme_stylebox_override("panel", _style(INK))
	add_child(panel)
	_label("Tactile 12", 39, 19, 225, 42, INK)
	_label("GODOT  /  BUTTON LAB", 271, 42, 300, 15, MUTED)
	mute = _key("", 621, 26, 187, 49, "quiet")
	mute.name = "SoundSwitch"
	mute.pressed.connect(_toggle_mute)
	_label("LAST CUE", 63, 128, 107, 15, ACCENT)
	status = _label("", 184, 110, 601, 37, PANEL)
	_label("01    SELECT A MATERIAL", 41, 205, 590, 15, MUTED)
	for bank: String in ["Paper", "Ceramic", "Relay"]:
		var key := _key(bank, 40 + banks.size() * 260, 240, 248, 58, "quiet")
		key.pressed.connect(_select.bind(bank))
		banks.append(key)
	_label("02    PLAY A BUTTON", 41, 321, 530, 15, MUTED)
	for action: String in ["Press", "Open", "Confirm", "Error"]:
		var group := "" if action == "Press" else action.to_lower()
		actions.append(_key(action, 40 + actions.size() * 195, 356, 183, 66, group))
	_label("Tab to move. Enter or Space to play.", 41, 454, 525, 17, INK)
	_label("Reload the scene to hear the open cue ring out.", 41, 481, 545, 15, MUTED)
	var reload := _key("Reload scene", 609, 454, 199, 52, "open")
	reload.pressed.connect(_reload)
	TactileUI.cue_played.connect(_show_cue)
	_refresh()
	actions[0].grab_focus()


func _style(fill: Color, depth := false) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = fill
	style.set_corner_radius_all(10)
	if depth:
		style.border_width_bottom = 4
		style.border_color = fill.darkened(0.26)
	return style


func _label(caption: String, x: int, y: int, w: int, px: int, color: Color) -> Label:
	var label := Label.new()
	label.text = caption
	label.position = Vector2(x, y)
	label.size = Vector2(w, px * 1.5)
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	label.add_theme_color_override("font_color", color)
	label.add_theme_font_size_override("font_size", px)
	add_child(label)
	return label


func _key(caption: String, x: int, y: int, w: int, h: int, group: String) -> Button:
	var key := Button.new()
	key.name = caption.replace(" ", "") if not caption.is_empty() else "Mute"
	key.text = caption
	key.position = Vector2(x, y)
	key.size = Vector2(w, h)
	key.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	key.add_theme_font_size_override("font_size", 20)
	for prop: String in ["font_color", "font_hover_color", "font_pressed_color",
			"font_hover_pressed_color", "font_focus_color"]:
		key.add_theme_color_override(prop, INK)
	key.add_theme_stylebox_override("normal", _style(PANEL, true))
	key.add_theme_stylebox_override("hover", _style(Color.WHITE, true))
	key.add_theme_stylebox_override("pressed", _style(ACCENT.lightened(0.22)))
	var focus := _style(Color.TRANSPARENT)
	focus.border_color = INK
	focus.set_border_width_all(3)
	focus.set_expand_margin_all(4)
	key.add_theme_stylebox_override("focus", focus)
	if not group.is_empty():
		key.add_to_group("tactile_" + group)
	add_child(key)
	return key


func _refresh() -> void:
	var current := TactileUI.get_material_name()
	var active := TactileUI.is_enabled()
	mute.text = "Mute sounds" if active else "Enable sounds"
	status.text = current + ("   /   Ready" if active else "   /   Muted")
	for bank in banks:
		var chosen := String(bank.name) == current
		bank.text = String(bank.name) + ("   ·   Active" if chosen else "")
		bank.add_theme_stylebox_override("normal", _style(ACCENT if chosen else PANEL, true))
		bank.add_theme_stylebox_override("hover", _style(ACCENT.lightened(0.19) if chosen else Color.WHITE, true))


func _select(bank: String) -> void:
	TactileUI.set_material_name(bank)
	_refresh()
	TactileUI.play_cue("press")


func _toggle_mute() -> void:
	TactileUI.set_enabled(not TactileUI.is_enabled())
	_refresh()


func _show_cue(bank: String, action: String) -> void:
	status.text = bank + "   /   " + action.capitalize()


func _reload() -> void:
	var result := get_tree().reload_current_scene()
	if result != OK:
		status.text = "Could not reload this scene."
