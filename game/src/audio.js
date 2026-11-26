// audio.js — all of Skyway Flight's sound is synthesised live with
// WebAudio: a prop-engine drone, wind that grows with speed, a chime for
// each ring, a thud for a crash and a little fanfare for a landing.
// No audio files, no network — the context starts on the first gesture.

export function makeAudio() {
  const audio = {
    ctx: null,
    muted: false,
    engineOscA: null,
    engineOscB: null,
    engineGain: null,
    windGain: null,
    windFilter: null,
    started: false,
  };

  audio.ensure = function ensure() {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    audio.ctx = ctx;

    // Engine: two detuned sawtooths through a low-pass filter.
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 70;
    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.value = 71.5;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    oscA.connect(engineFilter);
    oscB.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(ctx.destination);
    oscA.start();
    oscB.start();

    // Wind: a looped noise buffer through a band-pass filter.
    const noiseLength = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 700;
    windFilter.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    noise.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ctx.destination);
    noise.start();

    audio.engineOscA = oscA;
    audio.engineOscB = oscB;
    audio.engineGain = engineGain;
    audio.windGain = windGain;
    audio.windFilter = windFilter;
    audio.started = true;
  };

  // Called every frame: engine pitch follows throttle, wind follows speed.
  audio.update = function update(plane, flying) {
    if (!audio.ctx || audio.muted) {
      if (audio.engineGain) audio.engineGain.gain.value = 0;
      if (audio.windGain) audio.windGain.gain.value = 0;
      return;
    }
    const t = audio.ctx.currentTime;
    const engineLevel = flying ? 0.05 + plane.throttle * 0.075 : 0;
    audio.engineGain.gain.setTargetAtTime(engineLevel, t, 0.1);
    const freq = 55 + plane.throttle * 85 + plane.speed * 0.35;
    audio.engineOscA.frequency.setTargetAtTime(freq, t, 0.1);
    audio.engineOscB.frequency.setTargetAtTime(freq * 1.012 + 1.5, t, 0.1);
    const windLevel = flying && !plane.onGround ? Math.min(0.12, plane.speed * 0.0013) : 0;
    audio.windGain.gain.setTargetAtTime(windLevel, t, 0.15);
    audio.windFilter.frequency.setTargetAtTime(500 + plane.speed * 9, t, 0.2);
  };

  function blip(freq, at, duration, type, level) {
    if (!audio.ctx || audio.muted) return;
    const ctx = audio.ctx;
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level || 0.16, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(at);
    osc.stop(at + duration + 0.05);
  }

  audio.ring = function ring() {
    if (!audio.ctx) return;
    const now = audio.ctx.currentTime;
    blip(880, now, 0.18, 'sine', 0.18);
    blip(1318, now + 0.09, 0.26, 'sine', 0.16);
  };

  audio.land = function land() {
    if (!audio.ctx) return;
    const now = audio.ctx.currentTime;
    [523, 659, 784].forEach((freq, i) => blip(freq, now + i * 0.1, 0.3, 'triangle', 0.14));
  };

  audio.crash = function crash() {
    if (!audio.ctx || audio.muted) return;
    const ctx = audio.ctx;
    const now = ctx.currentTime;
    const length = ctx.sampleRate * 0.4;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    blip(55, now, 0.5, 'sine', 0.4);
  };

  audio.toggleMute = function toggleMute() {
    audio.muted = !audio.muted;
    if (audio.ctx && audio.muted) {
      if (audio.engineGain) audio.engineGain.gain.value = 0;
      if (audio.windGain) audio.windGain.gain.value = 0;
    }
    return audio.muted;
  };

  return audio;
}
