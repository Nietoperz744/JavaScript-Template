import * as THREE from 'three';
import { builtinSound, getAudioClip } from './clips.js';
import { settings, onSettingsChange } from '../settings/settings.js';

/**
 * SOUND ENGINE
 *
 * One Web Audio graph for the whole game:
 *
 *  - every world sound is a PannerNode (HRTF), so it comes from the emitter's
 *    position in 3D and falls off with distance;
 *  - walls matter: a ray from the listener to the source is cast against the
 *    level. A blocked path low-passes and ducks the sound (occlusion), and the
 *    same rays fired around the listener measure the room, which drives a
 *    ConvolverNode impulse response. That is the "bounce": early reflections
 *    land at 2 × wall distance ÷ speed of sound and the tail decays with the
 *    measured room size, so an open field sounds dry and a corridor rings.
 *  - built-in sounds are synthesised notes; imported clips are decoded once and
 *    cached. Music is a non-positional looping channel.
 *  - volumes follow the user settings: every sound feeds either the `sfx` or the
 *    `music` bus, both feed `master`. Changes ramp smoothly, even mid-sound.
 */

const SPEED_OF_SOUND = 343;
const MAX_OCCLUSION_DISTANCE = 70;
const PROBE_DIRECTIONS = 14;
/** Headroom under the compressor; the user's master volume scales on top of it. */
const MASTER_TRIM = 0.9;
const VOLUME_RAMP = 0.04;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Fibonacci sphere: evenly spread ray directions for the room probe. */
function probeDirections(count = PROBE_DIRECTIONS) {
  const directions = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let index = 0; index < count; index += 1) {
    const y = 1 - (index / (count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * index;
    directions.push(new THREE.Vector3(Math.cos(theta) * radius, y, Math.sin(theta) * radius));
  }
  return directions;
}

const PROBE = probeDirections();

export class SoundEngine {
  constructor({ camera = null, getOccluders = () => [] } = {}) {
    this.camera = camera;
    this.getOccluders = getOccluders;
    this.context = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.reverb = null;
    this.reverbGain = null;
    this.music = null;
    this.handles = new Set();
    this.buffers = new Map();
    this.listenerPosition = new THREE.Vector3();
    this.probedAt = new THREE.Vector3(1e9, 1e9, 1e9);
    this.room = { distances: [], average: 28, wet: 0.14, hits: 0 };
    this.lastProbe = 0;
    this.lastOcclusion = 0;
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = MAX_OCCLUSION_DISTANCE;
    this.unsubscribeSettings = onSettingsChange((key) => {
      if (key === 'masterVolume' || key === 'musicVolume' || key === 'sfxVolume') this.applyVolumes();
    });
    this.onGesture = () => {
      const context = this.ensureContext();
      if (context?.state === 'suspended') context.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', this.onGesture);
    window.addEventListener('keydown', this.onGesture);
  }

  /** Creates the graph on first use (browsers block audio before a gesture). */
  ensureContext() {
    if (this.context) {
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
      return this.context;
    }
    const Ctor = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctor) return null;
    const context = new Ctor();
    this.context = context;

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 24;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.25;

    this.master = context.createGain();
    this.master.gain.value = settings.get('masterVolume') * MASTER_TRIM;
    this.master.connect(compressor);
    compressor.connect(context.destination);
    this.sfxBus = context.createGain();
    this.sfxBus.gain.value = settings.get('sfxVolume');
    this.sfxBus.connect(this.master);
    this.musicBus = context.createGain();
    this.musicBus.gain.value = settings.get('musicVolume');
    this.musicBus.connect(this.master);

    this.reverb = context.createConvolver();
    this.reverbGain = context.createGain();
    this.reverbGain.gain.value = this.room.wet;
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.master);
    this.rebuildReverb();
    return context;
  }

  /** Pushes the user's master/music/sfx volumes to the buses with a short ramp. */
  applyVolumes() {
    const context = this.context;
    if (!context) return;
    const now = context.currentTime;
    this.master.gain.setTargetAtTime(settings.get('masterVolume') * MASTER_TRIM, now, VOLUME_RAMP);
    this.sfxBus.gain.setTargetAtTime(settings.get('sfxVolume'), now, VOLUME_RAMP);
    this.musicBus.gain.setTargetAtTime(settings.get('musicVolume'), now, VOLUME_RAMP);
    // Reverb returns go straight to master, so each sound's send follows its bus.
    for (const handle of this.handles) {
      handle.send?.gain.setTargetAtTime(handle.reverbSend * this.busVolume(handle.bus), now, VOLUME_RAMP);
    }
  }

  busVolume(bus) {
    return settings.get(bus === 'music' ? 'musicVolume' : 'sfxVolume');
  }

  /* ------------------------------------------------------------------ */
  /* Listener + room                                                     */
  /* ------------------------------------------------------------------ */

  updateListener(camera = this.camera) {
    if (!camera) return;
    camera.getWorldPosition(this.listenerPosition);
    const context = this.context;
    if (!context) return;
    const listener = context.listener;
    const forward = camera.getWorldDirection(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const now = context.currentTime;
    if (listener.positionX) {
      listener.positionX.setValueAtTime(this.listenerPosition.x, now);
      listener.positionY.setValueAtTime(this.listenerPosition.y, now);
      listener.positionZ.setValueAtTime(this.listenerPosition.z, now);
      listener.forwardX.setValueAtTime(forward.x, now);
      listener.forwardY.setValueAtTime(forward.y, now);
      listener.forwardZ.setValueAtTime(forward.z, now);
      listener.upX.setValueAtTime(up.x, now);
      listener.upY.setValueAtTime(up.y, now);
      listener.upZ.setValueAtTime(up.z, now);
    } else {
      listener.setPosition(this.listenerPosition.x, this.listenerPosition.y, this.listenerPosition.z);
      listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
    this.probeRoom();
    this.updateOcclusion();
  }

  /**
   * Measures the surrounding room with rays and rebuilds the reverb impulse
   * when the listener has moved far enough for the answer to change.
   */
  probeRoom(force = false) {
    if (!this.context) return;
    const now = performance.now();
    if (!force && now - this.lastProbe < 1200) return;
    if (!force && this.listenerPosition.distanceTo(this.probedAt) < 2.5) return;
    this.lastProbe = now;
    this.probedAt.copy(this.listenerPosition);

    const occluders = this.getOccluders?.() ?? [];
    const distances = [];
    if (occluders.length) {
      for (const direction of PROBE) {
        this.raycaster.set(this.listenerPosition, direction);
        this.raycaster.far = MAX_OCCLUSION_DISTANCE;
        const hits = this.raycaster.intersectObjects(occluders, true);
        if (hits.length) distances.push(hits[0].distance);
      }
    }
    distances.sort((a, b) => a - b);
    // Ignore rays that hit something right next to the camera (the player's own
    // nook, a prop touching them) and prefer the median wall distance, so one
    // close surface does not make the whole world sound like a cupboard.
    const walls = distances.filter((distance) => distance >= 0.75);
    const average = walls.length >= 2
      ? clamp(walls[Math.floor(walls.length / 2)] * 1.3, 3, 60)
      : 34;
    const previous = this.room;
    // Rebuilding the impulse response is the expensive part; skip it while the
    // measured room still looks the same.
    const changed = Math.abs(average - previous.average) > 1.2 || distances.length !== previous.hits;
    this.room = {
      distances: distances.slice(0, 8),
      average,
      // A tight room returns rays quickly and sounds wetter than open sky.
      wet: clamp(0.42 - average * 0.009, 0.07, 0.4),
      hits: distances.length,
    };
    this.reverbGain?.gain.setTargetAtTime(this.room.wet, this.context.currentTime, 0.25);
    if (changed || !this.reverb.buffer) this.rebuildReverb();
  }

  /** Impulse response built from measured wall distances: taps + noise tail. */
  rebuildReverb() {
    const context = this.context;
    if (!context || !this.reverb) return;
    const sampleRate = context.sampleRate;
    const average = clamp(this.room.average, 3, 60);
    const duration = clamp(0.3 + average * 0.05, 0.36, 2.8);
    const length = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = context.createBuffer(2, length, sampleRate);
    const decay = 3.2 / duration;

    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let low = 0;
      for (let index = 0; index < length; index += 1) {
        const t = index / sampleRate;
        const noise = Math.random() * 2 - 1;
        // One-pole low-pass: hard walls reflect less top end than open air.
        low = low * 0.62 + noise * 0.38;
        data[index] = low * Math.exp(-decay * t) * 0.6;
      }
      // Early reflections from the rays that actually hit geometry.
      this.room.distances.forEach((distance, index) => {
        const delay = Math.min(duration - 0.01, (2 * distance) / SPEED_OF_SOUND);
        const at = Math.floor(delay * sampleRate);
        if (at <= 0 || at >= length) return;
        const amplitude = (channel ? -1 : 1) * (0.5 / (index + 1.4));
        for (let offset = 0; offset < 6; offset += 1) {
          const spot = at + offset;
          if (spot >= length) break;
          data[spot] += amplitude * (1 - offset / 6);
        }
      });
    }
    this.reverb.buffer = buffer;
  }

  /* ------------------------------------------------------------------ */
  /* Clip decoding                                                       */
  /* ------------------------------------------------------------------ */

  async loadBuffer(clipId) {
    if (!clipId) return null;
    if (this.buffers.has(clipId)) return this.buffers.get(clipId);
    const promise = (async () => {
      const context = this.ensureContext();
      if (!context) return null;
      try {
        const record = await getAudioClip(clipId);
        if (!record?.blob) return null;
        const data = await record.blob.arrayBuffer();
        return await new Promise((resolve) => {
          context.decodeAudioData(data, (buffer) => resolve(buffer), () => resolve(null));
        });
      } catch (error) {
        console.warn('[Audio] Could not decode an imported clip.', error);
        return null;
      }
    })();
    this.buffers.set(clipId, promise);
    return promise;
  }

  /* ------------------------------------------------------------------ */
  /* Playback                                                            */
  /* ------------------------------------------------------------------ */

  createPanner(position, { refDistance = 3, maxDistance = 70, rolloff = 1.3 } = {}) {
    const context = this.context;
    const panner = context.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = Math.max(0.1, refDistance);
    panner.maxDistance = Math.max(panner.refDistance + 1, maxDistance);
    panner.rolloffFactor = rolloff;
    if (panner.positionX) {
      panner.positionX.value = position.x;
      panner.positionY.value = position.y;
      panner.positionZ.value = position.z;
    } else {
      panner.setPosition(position.x, position.y, position.z);
    }
    return panner;
  }

  /**
   * Plays one sound. `position` makes it positional; omit it for UI/music.
   * `bus` is 'sfx' (default) or 'music' and picks which user volume applies.
   * Returns a handle with `stop()` so a trigger or emitter can cut it short.
   */
  play({
    clipId,
    position = null,
    volume = 1,
    pitch = 1,
    loop = false,
    refDistance = 3,
    maxDistance = 70,
    occlude = true,
    reverbSend = 0.32,
    bus = 'sfx',
  } = {}) {
    const context = this.ensureContext();
    const handle = {
      stopped: false,
      nodes: [],
      stop: (fade = 0.08) => this.stopHandle(handle, fade),
    };
    if (!context) return handle;

    const gain = context.createGain();
    gain.gain.value = 0;
    const lowpass = context.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = occlude ? 20000 : 20000;
    lowpass.Q.value = 0.4;

    const destination = bus === 'music' ? this.musicBus : this.sfxBus;
    let output = gain;
    let panner = null;
    if (position) {
      panner = this.createPanner(position, { refDistance, maxDistance });
      lowpass.connect(gain);
      gain.connect(panner);
      panner.connect(destination);
      output = lowpass;
    } else {
      lowpass.connect(gain);
      gain.connect(destination);
      output = lowpass;
    }
    if (this.reverb && reverbSend > 0) {
      const send = context.createGain();
      send.gain.value = reverbSend * this.busVolume(bus);
      gain.connect(send);
      send.connect(this.reverb);
      handle.nodes.push(send);
      handle.send = send;
    }
    handle.bus = bus;
    handle.reverbSend = reverbSend;

    handle.gain = gain;
    handle.lowpass = lowpass;
    handle.panner = panner;
    handle.baseVolume = clamp(volume, 0, 4);
    handle.occlude = Boolean(occlude && position);
    handle.position = position ? position.clone() : null;
    handle.volume = clamp(volume, 0, 4);
    handle.nodes.push(lowpass, gain);

    const preset = builtinSound(clipId);
    if (preset) {
      const notes = preset.notes;
      const source = context.createGain();
      source.gain.value = 1;
      source.connect(output);
      handle.nodes.push(source);
      const start = context.currentTime + 0.01;
      const total = Math.max(...notes.map(([, offset, duration]) => offset + duration));
      const playOnce = (at) => {
        for (const [frequency, offset, duration, type = 'triangle'] of notes) {
          if (handle.stopped) return;
          const oscillator = context.createOscillator();
          const envelope = context.createGain();
          oscillator.type = type;
          oscillator.frequency.setValueAtTime(frequency * pitch, at + offset);
          const peak = Math.max(0.0002, handle.baseVolume * 0.22);
          envelope.gain.setValueAtTime(0.0001, at + offset);
          envelope.gain.exponentialRampToValueAtTime(peak, at + offset + Math.min(0.03, duration * 0.3));
          envelope.gain.exponentialRampToValueAtTime(0.0001, at + offset + duration);
          oscillator.connect(envelope).connect(source);
          oscillator.start(at + offset);
          oscillator.stop(at + offset + duration + 0.03);
          // Oscillators end themselves; tracking them would grow this array for
          // every loop cycle of a long-running emitter.
        }
      };
      playOnce(start);
      gain.gain.setValueAtTime(handle.baseVolume, start);
      if (loop) {
        handle.timer = window.setInterval(() => {
          if (handle.stopped) return;
          playOnce(context.currentTime + 0.02);
        }, Math.max(200, total * 1000));
        handle.nodes.push({ disconnect: () => window.clearInterval(handle.timer) });
      }
      handle.started = true;
      this.handles.add(handle);
      return handle;
    }

    void this.loadBuffer(clipId).then((buffer) => {
      if (!buffer || handle.stopped) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;
      source.playbackRate.value = clamp(pitch, 0.25, 4);
      source.connect(output);
      const start = context.currentTime;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, handle.baseVolume), start + 0.02);
      source.start();
      handle.source = source;
      handle.nodes.push(source);
      handle.started = true;
      this.handles.add(handle);
    });
    this.handles.add(handle);
    return handle;
  }

  /** Compatibility helper used by trigger SOUND mode. */
  playSound(id, volume = 0.8, pitch = 1, position = null) {
    return this.play({ clipId: id, volume, pitch, position, maxDistance: 80 });
  }

  stopHandle(handle, fade = 0.12) {
    if (!handle || handle.stopped) return;
    handle.stopped = true;
    this.handles.delete(handle);
    const context = this.context;
    if (handle.timer) window.clearInterval(handle.timer);
    if (handle.gain && context) {
      try {
        handle.gain.gain.cancelScheduledValues(context.currentTime);
        handle.gain.gain.setTargetAtTime(0.0001, context.currentTime, Math.max(0.01, fade / 3));
      } catch {
        // Already torn down.
      }
    }
    if (handle.source) {
      try {
        handle.source.stop(context.currentTime + fade + 0.05);
      } catch {
        // Source never started.
      }
    }
    window.setTimeout(() => {
      for (const node of handle.nodes) {
        try {
          node.disconnect?.();
        } catch {
          // Already disconnected.
        }
      }
    }, (fade + 0.2) * 1000);
  }

  /** Occlusion: cast listener → source, duck and muffle when a wall is in the way. */
  updateOcclusion() {
    if (!this.context) return;
    const now = performance.now();
    if (now - this.lastOcclusion < 180) return;
    this.lastOcclusion = now;
    const occluders = this.getOccluders?.() ?? [];
    if (!occluders.length) return;
    const origin = this.listenerPosition;
    const direction = new THREE.Vector3();
    for (const handle of this.handles) {
      if (handle.stopped || !handle.occlude || !handle.position || !handle.lowpass) continue;
      direction.copy(handle.position).sub(origin);
      const distance = direction.length();
      if (distance < 0.4 || distance > MAX_OCCLUSION_DISTANCE) continue;
      direction.divideScalar(distance);
      this.raycaster.set(origin, direction);
      this.raycaster.far = distance - 0.25;
      const blocked = occluders.length > 0 && this.raycaster.intersectObjects(occluders, true).length > 0;
      const target = blocked ? 720 : 18000;
      const gain = handle.baseVolume * (blocked ? 0.42 : 1);
      try {
        handle.lowpass.frequency.setTargetAtTime(target, this.context.currentTime, 0.12);
        handle.gain.gain.setTargetAtTime(Math.max(0.0002, gain), this.context.currentTime, 0.15);
      } catch {
        // Node already removed from the graph.
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Music + footsteps                                                   */
  /* ------------------------------------------------------------------ */

  stopMusic() {
    if (!this.music) return;
    if (this.music.timer) window.clearInterval(this.music.timer);
    this.music.handle?.stop?.(0.2);
    this.music = null;
  }

  playMusic(id, volume = 0.8, pitch = 1) {
    this.stopMusic();
    if (!id) return;
    const handle = this.play({
      clipId: id,
      volume: volume * 0.85,
      pitch,
      loop: true,
      occlude: false,
      reverbSend: 0.18,
      maxDistance: 0,
      bus: 'music',
    });
    this.music = { handle, timer: null };
  }

  /** Soft procedural footstep when the player walks (no audio files needed). */
  footstep(sprinting = false) {
    const context = this.ensureContext();
    if (!context || !this.sfxBus) return;
    const start = context.currentTime;
    const duration = 0.12;
    const buffer = context.createBuffer(1, Math.floor(context.sampleRate * duration), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
      const t = index / context.sampleRate;
      data[index] = (Math.random() * 2 - 1) * Math.exp(-t * 42);
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = sprinting ? 1100 : 800;
    const gain = context.createGain();
    gain.gain.value = sprinting ? 0.22 : 0.14;
    source.connect(filter).connect(gain).connect(this.sfxBus);
    source.start(start);
    source.stop(start + duration);
  }

  stopAll() {
    for (const handle of [...this.handles]) this.stopHandle(handle, 0.12);
    this.handles.clear();
    this.stopMusic();
  }

  dispose() {
    this.stopAll();
    this.unsubscribeSettings?.();
    window.removeEventListener('pointerdown', this.onGesture);
    window.removeEventListener('keydown', this.onGesture);
    this.context?.close?.().catch(() => {});
    this.context = null;
  }
}
