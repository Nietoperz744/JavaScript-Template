/**
 * AMBIENT AUDIO
 *
 * Procedural horror bed built straight on the SoundEngine's Web Audio graph (no
 * asset files): a low detuned drone with slow wobble, wind (filtered noise), plus
 * random one-shots (distant thud, creak) and a heartbeat that follows the fear
 * level. The bed goes through the engine's `music` bus, one-shots through `sfx`, so
 * the user's volume sliders apply. Everything is silent until play starts.
 */

const DRONE_GAIN = 0.2;
const WIND_GAIN = 0.07;
const EVENT_INTERVAL = [14, 42];

function makeNoise(context, seconds = 4) {
  const length = Math.floor(context.sampleRate * seconds);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let index = 0; index < length; index += 1) {
    // Brown-ish noise: integrate white noise, leaky so it does not drift.
    last = (last + (Math.random() * 2 - 1) * 0.06) * 0.985;
    data[index] = last * 3.2;
  }
  return buffer;
}

export class Ambience {
  /** @param {import('../audio/SoundEngine.js').SoundEngine} engine */
  constructor(engine) {
    this.engine = engine;
    this.bed = null;
    this.running = false;
    this.nextEvent = 8;
    this.beatLatched = false;
  }

  /** Creates the drone + wind graph once the audio context exists. */
  build() {
    const context = this.engine?.ensureContext?.();
    if (!context || this.bed) return Boolean(this.bed);
    const output = context.createGain();
    output.gain.value = 0;
    output.connect(this.engine.musicBus ?? this.engine.master);

    const droneFilter = context.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 160;
    droneFilter.Q.value = 3;
    const droneGain = context.createGain();
    droneGain.gain.value = DRONE_GAIN;
    droneFilter.connect(droneGain).connect(output);
    const oscillators = [[41.2, 'sine'], [41.9, 'triangle'], [61.7, 'sine'], [82.9, 'sawtooth']].map(([frequency, type], index) => {
      const oscillator = context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      const level = context.createGain();
      level.gain.value = [0.55, 0.4, 0.18, 0.04][index];
      oscillator.connect(level).connect(droneFilter);
      oscillator.start();
      return oscillator;
    });
    const wobble = context.createOscillator();
    wobble.frequency.value = 0.06;
    const wobbleDepth = context.createGain();
    wobbleDepth.gain.value = 60;
    wobble.connect(wobbleDepth).connect(droneFilter.frequency);
    wobble.start();

    const wind = context.createBufferSource();
    wind.buffer = makeNoise(context);
    wind.loop = true;
    const windFilter = context.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.7;
    const windGain = context.createGain();
    windGain.gain.value = WIND_GAIN;
    const gust = context.createOscillator();
    gust.frequency.value = 0.045;
    const gustDepth = context.createGain();
    gustDepth.gain.value = 0.05;
    gust.connect(gustDepth).connect(windGain.gain);
    const gustPitch = context.createGain();
    gustPitch.gain.value = 180;
    gust.connect(gustPitch).connect(windFilter.frequency);
    wind.connect(windFilter).connect(windGain).connect(output);
    wind.start();
    gust.start();

    this.bed = { context, output, nodes: [...oscillators, wobble, wind, gust] };
    return true;
  }

  /** Fades the bed in or out. */
  setRunning(running) {
    if (running === this.running) return;
    this.running = running;
    if (running && !this.build()) return;
    if (!this.bed) return;
    const { context, output } = this.bed;
    output.gain.cancelScheduledValues(context.currentTime);
    output.gain.setTargetAtTime(running ? 1 : 0, context.currentTime, running ? 2.5 : 0.4);
    this.nextEvent = 6 + Math.random() * 10;
  }

  update(dt, { fear = 0, pulse = 0 } = {}) {
    if (!this.running || !this.bed) return;
    this.nextEvent -= dt;
    if (this.nextEvent <= 0) {
      this.nextEvent = EVENT_INTERVAL[0] + Math.random() * (EVENT_INTERVAL[1] - EVENT_INTERVAL[0]);
      if (Math.random() < 0.55) this.thud(0.5 + Math.random() * 0.5);
      else this.creak();
    }
    // Heartbeat: thump on the rising edge of the visual pulse so sound and picture match.
    if (fear > 0.25 && pulse > 0.7 && !this.beatLatched) {
      this.beatLatched = true;
      this.heartbeat(Math.min(1, (fear - 0.2) * 1.4));
    } else if (pulse < 0.3) {
      this.beatLatched = false;
    }
  }

  /** Muffled impact somewhere in the building. */
  thud(strength = 0.7) {
    const context = this.bed?.context;
    if (!context) return;
    const now = context.currentTime;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.5 * strength, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.3);
    const body = context.createOscillator();
    body.frequency.setValueAtTime(70, now);
    body.frequency.exponentialRampToValueAtTime(32, now + 0.5);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    const pan = context.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    body.connect(filter).connect(gain).connect(pan).connect(this.engine.sfxBus);
    if (this.engine.reverb) gain.connect(this.engine.reverb);
    body.start(now);
    body.stop(now + 1.4);
  }

  /** Slow wooden groan. */
  creak() {
    const context = this.bed?.context;
    if (!context) return;
    const now = context.currentTime;
    const length = 1.2 + Math.random() * 1.4;
    const oscillator = context.createOscillator();
    oscillator.type = 'sawtooth';
    const start = 70 + Math.random() * 60;
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.linearRampToValueAtTime(start * (0.6 + Math.random() * 0.5), now + length);
    const vibrato = context.createOscillator();
    vibrato.frequency.value = 7 + Math.random() * 9;
    const vibratoDepth = context.createGain();
    vibratoDepth.gain.value = 9;
    vibrato.connect(vibratoDepth).connect(oscillator.frequency);
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340 + Math.random() * 300;
    filter.Q.value = 6;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + length * 0.35);
    gain.gain.linearRampToValueAtTime(0.0001, now + length);
    const pan = context.createStereoPanner();
    pan.pan.value = Math.random() * 1.8 - 0.9;
    oscillator.connect(filter).connect(gain).connect(pan).connect(this.engine.sfxBus);
    if (this.engine.reverb) gain.connect(this.engine.reverb);
    oscillator.start(now);
    vibrato.start(now);
    oscillator.stop(now + length + 0.1);
    vibrato.stop(now + length + 0.1);
  }

  /** One lub (the dub follows 0.27 of a beat later, close enough to ride the same pulse). */
  heartbeat(strength) {
    const context = this.bed?.context;
    if (!context) return;
    const now = context.currentTime;
    for (const [offset, level] of [[0, 1], [0.17, 0.65]]) {
      const oscillator = context.createOscillator();
      oscillator.frequency.setValueAtTime(58, now + offset);
      oscillator.frequency.exponentialRampToValueAtTime(34, now + offset + 0.14);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.5 * strength * level, now + offset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.2);
      oscillator.connect(gain).connect(this.engine.sfxBus);
      oscillator.start(now + offset);
      oscillator.stop(now + offset + 0.25);
    }
  }

  /** Short click for the flashlight switch. */
  click(on) {
    const context = this.engine?.ensureContext?.();
    if (!context) return;
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(on ? 1800 : 1200, now);
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2200;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    oscillator.connect(filter).connect(gain).connect(this.engine.sfxBus);
    oscillator.start(now);
    oscillator.stop(now + 0.05);
  }

  dispose() {
    if (!this.bed) return;
    for (const node of this.bed.nodes) {
      try { node.stop(); } catch { /* already stopped */ }
    }
    this.bed.output.disconnect();
    this.bed = null;
  }
}
