extends RefCounted
# ZzFX for Godot: a GDScript port of the sample generator from ZzFX, the Zuper Zmall Zound Zynth.
# A sound is a list of up to 21 numbers (the same lists the ZzFX designer at https://killedbyapixel.github.io/ZzFX/ gives you):
# volume, randomness, frequency, attack, sustain, release, shape, shapeCurve, slide, deltaSlide, pitchJump, pitchJumpTime,
# repeatTime, noise, modulation, bitCrush, delay, sustainVolume, decay, tremolo, filter. build() turns one into an AudioStreamWAV.
#
# Ported from ZzFX v1.4.0 (https://github.com/KilledByAPixel/ZzFX):
# MIT License, Copyright (c) 2019 - Frank Force
# Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files
# (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge,
# publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
# subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or
# substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
# BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
# AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
# ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

const SAMPLE_RATE := 22050          # ZzFX uses 44100; half is plenty for game effects and builds twice as fast
const MASTER := 0.3                 # ZzFX's master volume
const DEFAULTS := [1.0, 0.05, 220.0, 0.0, 0.0, 0.1, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0]

static func samples(p: Array, rng: RandomNumberGenerator = null) -> PackedFloat32Array:
	var a: Array = DEFAULTS.duplicate()
	for k in mini(p.size(), a.size()):
		a[k] = float(p[k])
	var volume: float = a[0]
	var randomness: float = a[1]
	var frequency: float = a[2]
	var attack: float = a[3]
	var sustain: float = a[4]
	var release: float = a[5]
	var shape: float = a[6]
	var shape_curve: float = a[7]
	var slide: float = a[8]
	var delta_slide: float = a[9]
	var pitch_jump: float = a[10]
	var pitch_jump_time: float = a[11]
	var repeat_time_s: float = a[12]
	var noise: float = a[13]
	var modulation: float = a[14]
	var bit_crush: float = a[15]
	var delay: float = a[16]
	var sustain_volume: float = a[17]
	var decay: float = a[18]
	var tremolo: float = a[19]
	var filter: float = a[20]
	var sr := float(SAMPLE_RATE)
	var PI2 := TAU
	var rnd := rng.randf() if rng else randf()
	slide *= 500.0 * PI2 / sr / sr
	var start_slide := slide
	frequency *= (1.0 + randomness * 2.0 * rnd - randomness) * PI2 / sr
	var start_frequency := frequency
	var mod_offset := 0.0
	var repeat := 0
	var crush := 0
	var jump := 1
	var t := 0.0
	var s := 0.0
	var f := 0.0
	# biquad: high-pass when filter > 0, low-pass when filter < 0 (as in ZzFX)
	var quality := 2.0
	var w := PI2 * absf(filter) * 2.0 / sr
	var cw := cos(w)
	var alpha := sin(w) / 2.0 / quality
	var a0 := 1.0 + alpha
	var a1 := -2.0 * cw / a0
	var a2 := (1.0 - alpha) / a0
	var sg := -1.0 if filter < 0.0 else 1.0
	var b0 := (1.0 + sg * cw) / 2.0 / a0
	var b1 := -(sg + cw) / a0
	var b2 := b0
	var x2 := 0.0
	var x1 := 0.0
	var y2 := 0.0
	var y1 := 0.0
	attack = attack * sr if attack > 0.0 else 9.0
	decay *= sr
	sustain *= sr
	release *= sr
	delay *= sr
	delta_slide *= 500.0 * PI2 / (sr * sr * sr)
	modulation *= PI2 / sr
	pitch_jump *= PI2 / sr
	pitch_jump_time *= sr
	var repeat_time := int(repeat_time_s * sr)
	var length := int(attack + decay + sustain + release + delay)
	var b := PackedFloat32Array()
	b.resize(maxi(length, 0))
	var crush_every := int(bit_crush * 100.0)
	for i in length:
		crush += 1
		if crush_every == 0 or crush % crush_every == 0:
			if shape > 4.0:
				s = 1.0 if fmod(t / PI2, 1.0) < shape_curve / 2.0 else -1.0       # square with duty
			elif shape > 3.0:
				s = sin(t * t * t)                                                    # noise
			elif shape > 2.0:
				s = clampf(tan(t), -1.0, 1.0)                                         # tan
			elif shape > 1.0:
				s = 1.0 - fmod(fmod(2.0 * t / PI2, 2.0) + 2.0, 2.0)                   # saw
			elif shape > 0.0:
				s = 1.0 - 4.0 * absf(floorf(t / PI2 + 0.5) - t / PI2)                # triangle
			else:
				s = sin(t)                                                            # sine
			var env := 0.0
			var fi := float(i)
			if fi < attack:
				env = fi / attack
			elif fi < attack + decay:
				env = 1.0 - ((fi - attack) / decay) * (1.0 - sustain_volume)
			elif fi < attack + decay + sustain:
				env = sustain_volume
			elif fi < float(length) - delay:
				env = (float(length) - fi - delay) / release * sustain_volume
			var trem := (1.0 - tremolo + tremolo * sin(PI2 * fi / float(repeat_time))) if repeat_time > 0 else 1.0
			var curved := s if shape > 4.0 else signf(s) * pow(absf(s), shape_curve)
			if s == 0.0:
				curved = 0.0
			s = trem * curved * env
			if delay > 0.0:
				var back := 0.0
				if fi >= delay:
					var di := int(fi - delay)
					back = (1.0 if fi < float(length) - delay else (float(length) - fi) / delay) * b[di] / 2.0 / volume
				s = s / 2.0 + back
			if filter != 0.0:
				var y := b2 * x2 + b1 * x1 + b0 * s - a2 * y2 - a1 * y1
				x2 = x1
				x1 = s
				y2 = y1
				y1 = y
				s = y
		slide += delta_slide
		frequency += slide
		f = frequency * cos(modulation * mod_offset)
		mod_offset += 1.0
		t += f + f * noise * (fmod(float(i) * float(i) * PI2, 2.0) - 1.0)
		if jump > 0:
			jump += 1
			if float(jump) > pitch_jump_time:
				frequency += pitch_jump
				start_frequency += pitch_jump
				jump = 0
		if repeat_time > 0:
			repeat += 1
			if repeat % repeat_time == 0:
				frequency = start_frequency
				slide = start_slide
				if jump == 0:
					jump = 1
		b[i] = s * volume
	return b

# one sound as a 16-bit mono AudioStreamWAV
static func build(p: Array, rng: RandomNumberGenerator = null) -> AudioStreamWAV:
	var b := samples(p, rng)
	var data := PackedByteArray()
	data.resize(b.size() * 2)
	for i in b.size():
		data.encode_s16(i * 2, int(clampf(b[i] * MASTER, -1.0, 1.0) * 32767.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = SAMPLE_RATE
	w.stereo = false
	w.data = data
	return w
