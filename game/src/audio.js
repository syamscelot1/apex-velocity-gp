// APEX VELOCITY GP — audio.js
// Synthesised sound only (no audio files): a WebAudio engine hum whose pitch
// follows speed, tyre screech while drifting, a nitro whoosh, countdown
// beeps, a finish jingle and UI clicks. The context is created on the first
// user gesture; screenshots run silent.

/** Engine hum: two detuned oscillators through a low-pass filter. */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.skidGain = null;
    this.muted = false;
    this.started = false;
  }

  /** Create the context (call from a user gesture). Safe to call repeatedly. */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
    } catch {
      this.ctx = null;
      return;
    }
    const ctx = this.ctx;
    // Engine: sawtooth + square an octave up, low-passed.
    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 60;
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineOsc2.frequency.value = 120;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 900;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(ctx.destination);
    this.engineOsc1.start();
    this.engineOsc2.start();
    // Skid: looped noise through a band-pass.
    const noiseLen = ctx.sampleRate;
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 900;
    band.Q.value = 1.2;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    noise.connect(band);
    band.connect(this.skidGain);
    this.skidGain.connect(ctx.destination);
    noise.start();
    this.started = true;
  }

  /** Per-frame engine/skid levels from the player car. */
  update(player, racing) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const speed01 = Math.min(1, Math.abs(player.speed) / 70);
    const rpm = 55 + speed01 * 165 + (player.nitroActive ? 40 : 0);
    const engineLevel = racing ? 0.05 + speed01 * 0.075 : 0;
    this.engineOsc1.frequency.setTargetAtTime(rpm, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 2.02, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(500 + speed01 * 2200, t, 0.1);
    this.engineGain.gain.setTargetAtTime(engineLevel, t, 0.08);
    const skidLevel = player.drifting && racing ? 0.12 : 0;
    this.skidGain.gain.setTargetAtTime(skidLevel, t, 0.05);
  }

  /** One short beep (countdown). `freq` in Hz, `dur` in seconds. */
  beep(freq, dur = 0.16, type = 'sine', level = 0.25) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(level, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  countdownBeep(final) {
    this.beep(final ? 880 : 440, final ? 0.5 : 0.16, 'sine', final ? 0.3 : 0.22);
  }

  /** Nitro whoosh: filtered noise sweeping up. */
  nitroWhoosh() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 0.5;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1;
    filter.frequency.setValueAtTime(400, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(3200, ctx.currentTime + 0.45);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  /** UI click. */
  click() {
    this.beep(660, 0.06, 'triangle', 0.12);
  }

  /** Finish jingle: a rising arpeggio. */
  jingle() {
    if (!this.ctx || this.muted) return;
    const notes = [523, 659, 784, 1047, 784, 1047];
    notes.forEach((freq, i) => {
      window.setTimeout(() => this.beep(freq, 0.22, 'triangle', 0.25), i * 130);
    });
  }

  /** Wall scrape: short noise burst. */
  scrape() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 0.12;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1200;
    const gain = ctx.createGain();
    gain.gain.value = 0.2;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }
}
