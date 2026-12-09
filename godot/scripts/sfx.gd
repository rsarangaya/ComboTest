extends Node
# Game sounds, generated at start with ZzFX (zzfx.gd): no sound files. Each entry is a ZzFX parameter list
# (volume, randomness, frequency, attack, sustain, release, shape, shapeCurve, slide, deltaSlide, pitchJump, pitchJumpTime,
#  repeatTime, noise, modulation, bitCrush, delay, sustainVolume, decay, tremolo, filter); paste new ones from the ZzFX designer.
# filter (the last number): negative is a low-pass at that frequency, positive a high-pass.
# Sounds with variants get a few builds so repeats (footsteps) do not sound identical.

const Z := preload("res://scripts/zzfx.gd")

const SOUNDS := {
	"jump":   [0.5, 0.05, 320, 0, 0.04, 0.12, 0, 1.5, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0.8, 0.02, 0, -1800],
	"land":   [0.9, 0.1, 90, 0, 0.02, 0.12, 4, 1, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0.5, 0.03, 0, -600],
	"step":   [0.45, 0.25, 140, 0, 0, 0.05, 4, 1, 0, 0, 0, 0, 0, 0.8, 0, 0, 0, 0.4, 0.02, 0, -900],
	"slide":  [0.5, 0.05, 300, 0.02, 0.3, 0.25, 4, 1, -2, 0, 0, 0, 0, 1, 0, 0, 0, 0.6, 0.05, 0, -1400],
	"mantle": [0.45, 0.05, 180, 0.01, 0.05, 0.1, 1, 1, 6, 0, 0, 0, 0, 0.3, 0, 0, 0, 0.7, 0.02, 0, -1200],
	"climb":  [0.35, 0.1, 220, 0, 0.02, 0.05, 4, 1, 0, 0, 0, 0, 0.07, 0.5, 0, 0, 0, 0.6, 0, 0, -1500],
	"kick":   [0.6, 0.05, 200, 0, 0.03, 0.15, 2, 1, 20, 0, 0, 0, 0, 0.2, 0, 0, 0, 0.8, 0.02, 0, -2000],
	"launch": [0.7, 0.02, 150, 0.02, 0.2, 0.3, 0, 1, 18, 0, 0, 0, 0, 0, 10, 0, 0, 0.8, 0.05, 0, 0],
	"cash":   [0.5, 0, 1200, 0, 0.04, 0.18, 1, 1, 0, 0, 400, 0.06, 0, 0, 0, 0, 0, 0.8, 0.02],
	"hurt":   [0.7, 0.1, 140, 0, 0.05, 0.2, 2, 2, -6, 0, 0, 0, 0, 0.4, 0, 0, 0, 0.7, 0.03, 0, -900],
	"dead":   [0.9, 0.05, 220, 0.02, 0.3, 0.6, 2, 1.5, -3, 0, 0, 0, 0, 0.2, 0, 0.2, 0, 0.6, 0.1, 0, -700],
	"splash": [0.7, 0.3, 400, 0.01, 0.1, 0.4, 4, 1, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.05, 0, -2500],
}
const VARIANTS := {"step": 4, "land": 2, "climb": 2}

var bank := {}
var voices: Array[AudioStreamPlayer] = []
var next := 0
var rng := RandomNumberGenerator.new()

func _ready() -> void:
	rng.seed = 5
	for name in SOUNDS:
		var list: Array = []
		for k in VARIANTS.get(name, 1):
			list.append(Z.build(SOUNDS[name], rng))
		bank[name] = list
	for i in 10:
		var p := AudioStreamPlayer.new()
		add_child(p)
		voices.append(p)

func play(name: String, volume_db := 0.0, pitch := 1.0) -> void:
	if not bank.has(name):
		return
	var list: Array = bank[name]
	var p := voices[next]
	next = (next + 1) % voices.size()
	p.stream = list[rng.randi() % list.size()]
	p.volume_db = volume_db
	p.pitch_scale = pitch
	p.play()
