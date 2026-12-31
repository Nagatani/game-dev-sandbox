import { GAME_CONFIG } from '../config';
import { loadMutedPreference, saveMutedPreference } from '../core/Storage';

/**
 * Pure Web Audio API procedural sound engine (zero external audio files):
 * - Rich 3-layer heavy rainfall ambience (low downpour roar + mid rain curtain + vinyl umbrella patter + individual drop ticks)
 * - Passing car road-noise swell
 * - Umbrella bump ("コツン"), heavy body bump ("ドスン"), wall scrape, street-lamp clank
 * - Umbrella fold/unfold swish, Smart Pass chime, Splash Guard / Soaked spray, station clear jingle
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private rainLowGain: GainNode | null = null;
  private rainMidGain: GainNode | null = null;
  private patterFilter: BiquadFilterNode | null = null;
  private patterGain: GainNode | null = null;
  private trafficFilter: BiquadFilterNode | null = null;
  private trafficGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private muted: boolean;
  private paused = false;
  private wasShrunk = false;
  private dropTickAccumulator = 0;
  private drumDropAccumulator = 0;

  constructor() {
    this.muted = loadMutedPreference();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.ctx) return;
    if (paused) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend();
      }
    } else if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    saveMutedPreference(muted);
    if (this.ctx && this.masterGain) {
      const target = muted ? 0 : GAME_CONFIG.audio.masterVolume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : GAME_CONFIG.audio.masterVolume;
      master.connect(ctx.destination);
      this.masterGain = master;

      this.noiseBuffer = this.createNoiseBuffer(ctx, 3.0);

      // Layer 1: Deep downpour roar (warm lowpass rainfall)
      const rainLowSrc = ctx.createBufferSource();
      rainLowSrc.buffer = this.noiseBuffer;
      rainLowSrc.loop = true;

      const rainLowFilter = ctx.createBiquadFilter();
      rainLowFilter.type = 'lowpass';
      rainLowFilter.frequency.value = 680;

      const rainLowGain = ctx.createGain();
      rainLowGain.gain.value = GAME_CONFIG.audio.rainLowVolume;

      rainLowSrc.connect(rainLowFilter);
      rainLowFilter.connect(rainLowGain);
      rainLowGain.connect(master);
      rainLowSrc.start();
      this.rainLowGain = rainLowGain;

      // Layer 2: Mid-high steady rain sheet across asphalt
      const rainMidSrc = ctx.createBufferSource();
      rainMidSrc.buffer = this.noiseBuffer;
      rainMidSrc.loop = true;
      rainMidSrc.playbackRate.value = 1.07; // Decorrelate from layer 1

      const rainMidFilter = ctx.createBiquadFilter();
      rainMidFilter.type = 'bandpass';
      rainMidFilter.frequency.value = 1750;
      rainMidFilter.Q.value = 0.7;

      const rainMidGain = ctx.createGain();
      rainMidGain.gain.value = GAME_CONFIG.audio.rainMidVolume;

      rainMidSrc.connect(rainMidFilter);
      rainMidFilter.connect(rainMidGain);
      rainMidGain.connect(master);
      rainMidSrc.start();
      this.rainMidGain = rainMidGain;

      // Layer 3: Rain hitting the player's vinyl umbrella canopy
      const patterSrc = ctx.createBufferSource();
      patterSrc.buffer = this.noiseBuffer;
      patterSrc.loop = true;
      patterSrc.playbackRate.value = 0.93;

      const patterFilter = ctx.createBiquadFilter();
      patterFilter.type = 'bandpass';
      patterFilter.frequency.value = 2850;
      patterFilter.Q.value = 1.3;

      const patterGain = ctx.createGain();
      patterGain.gain.value = GAME_CONFIG.audio.umbrellaPatterVolume * 0.5;

      patterSrc.connect(patterFilter);
      patterFilter.connect(patterGain);
      patterGain.connect(master);
      patterSrc.start();
      this.patterFilter = patterFilter;
      this.patterGain = patterGain;

      // Layer 4: Approaching car wet-tire road noise
      const trafficSrc = ctx.createBufferSource();
      trafficSrc.buffer = this.noiseBuffer;
      trafficSrc.loop = true;

      const trafficFilter = ctx.createBiquadFilter();
      trafficFilter.type = 'bandpass';
      trafficFilter.frequency.value = 420;
      trafficFilter.Q.value = 1.2;

      const trafficGain = ctx.createGain();
      trafficGain.gain.value = 0;

      trafficSrc.connect(trafficFilter);
      trafficFilter.connect(trafficGain);
      trafficGain.connect(master);
      trafficSrc.start();
      this.trafficFilter = trafficFilter;
      this.trafficGain = trafficGain;

      // Layer 5: Storm wind gust howl
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;
      windSrc.playbackRate.value = 0.78;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 2.4;

      const windGain = ctx.createGain();
      windGain.gain.value = 0;

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();
      this.windFilter = windFilter;
      this.windGain = windGain;
    }

    if (this.ctx && this.ctx.state === 'suspended' && !this.paused) {
      void this.ctx.resume();
    }
  }

  public updateAmbience(
    isPlaying: boolean,
    shrinkAmount: number,
    absTiltRad: number,
    carUrgency: number,
    dt: number,
    windStrength = 0,
    stormIntensity = 0
  ): void {
    if (
      !this.ctx ||
      this.paused ||
      !this.rainLowGain ||
      !this.rainMidGain ||
      !this.patterFilter ||
      !this.patterGain ||
      !this.trafficFilter ||
      !this.trafficGain ||
      !this.windFilter ||
      !this.windGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const cfg = GAME_CONFIG.audio;

    // Ambient street rain intensifies slightly in Storm mode
    const rainBoost = 1 + stormIntensity * 0.25;
    this.rainLowGain.gain.setTargetAtTime(cfg.rainLowVolume * rainBoost, now, 0.12);
    this.rainMidGain.gain.setTargetAtTime(cfg.rainMidVolume * rainBoost, now, 0.12);

    // Umbrella canopy rain-impact factor:
    // Drops cleanly to 0 when the umbrella is folded/shrunk OR tilted horizontally to guard
    const isFolded = shrinkAmount > 0.35;
    const isGuarding = absTiltRad > 0.95; // ~55+ deg (right-click 90-deg shield)
    const canopyCatchFactor =
      !isPlaying || isFolded || isGuarding
        ? 0
        : Math.max(0, (1 - shrinkAmount / 0.35) * Math.cos(absTiltRad));

    const targetPatterVol = cfg.umbrellaPatterVolume * canopyCatchFactor;
    this.patterGain.gain.setTargetAtTime(targetPatterVol, now, 0.06);
    this.patterFilter.frequency.setTargetAtTime(2750, now, 0.06);

    // Individual raindrops hitting the vinyl umbrella (only when canopy is catching overhead rain)
    if (!this.muted && canopyCatchFactor > 0.08) {
      // Crisp high-frequency vinyl taps
      this.dropTickAccumulator += dt * (14 * canopyCatchFactor);
      if (this.dropTickAccumulator >= 1) {
        this.dropTickAccumulator -= 1;
        this.playRaindropTick(canopyCatchFactor);
      }

      // Deep resonant vinyl-membrane "bon-bon / poko-poko" drops on the stretched canopy
      this.drumDropAccumulator += dt * (11 * canopyCatchFactor);
      if (this.drumDropAccumulator >= 1) {
        this.drumDropAccumulator -= 1;
        this.playUmbrellaDrumDrop(canopyCatchFactor);
      }
    } else {
      this.dropTickAccumulator = 0;
      this.drumDropAccumulator = 0;
    }

    // Fold / unfold swish trigger
    const isShrunkNow = isPlaying && shrinkAmount > 0.45;
    if (isShrunkNow !== this.wasShrunk) {
      if (isPlaying) {
        this.playUmbrellaSwish(isShrunkNow);
      }
      this.wasShrunk = isShrunkNow;
    }

    // Passing car road-noise swell
    const carVol = isPlaying ? cfg.trafficVolume * Math.pow(carUrgency, 1.3) : 0;
    const carFreq = 320 + carUrgency * 680;
    this.trafficGain.gain.setTargetAtTime(carVol, now, 0.05);
    this.trafficFilter.frequency.setTargetAtTime(carFreq, now, 0.05);

    // Storm crosswind gust howl
    const clampedWind = Math.max(0, Math.min(1, Math.abs(windStrength)));
    const windVol = isPlaying ? clampedWind * 0.34 : 0;
    const windFreq = 260 + clampedWind * 460;
    this.windGain.gain.setTargetAtTime(windVol, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(windFreq, now, 0.08);
  }

  /** Soft dull vinyl bump ("コツン！") */
  public playUmbrellaBump(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.sfxVolume;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.1);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(vol * 0.78, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);

    this.playFilteredNoiseBurst(980, 'bandpass', 0.1, vol * 0.55);
  }

  /** Heavier thud when bumping directly into a pedestrian's body ("ドスン！") */
  public playBodyBump(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.sfxVolume;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(vol * 1.05, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);

    this.playFilteredNoiseBurst(520, 'lowpass', 0.16, vol * 0.72);
  }

  public playWallScrape(): void {
    if (!this.ctx || !this.masterGain) return;
    this.playFilteredNoiseBurst(1600, 'bandpass', 0.09, GAME_CONFIG.audio.sfxVolume * 0.42);
  }

  public playPoleClank(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const vol = GAME_CONFIG.audio.sfxVolume * 0.55;

    for (const [freq, decay] of [
      [780, 0.14],
      [1420, 0.09],
    ] as [number, number][]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + decay);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + decay);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + decay + 0.02);
    }
  }

  public playSmartPass(combo: number): void {
    if (!this.ctx || !this.masterGain) return;
    const semitoneShift = Math.min(combo - 1, 7);
    const ratio = Math.pow(2, semitoneShift / 12);
    const vol = GAME_CONFIG.audio.sfxVolume * 0.62;

    this.scheduleTone(587.33 * ratio, 0, 0.13, 'sine', vol);
    this.scheduleTone(880 * ratio, 0.055, 0.2, 'triangle', vol * 0.85);
  }

  public playSplashGuard(): void {
    if (!this.ctx || !this.masterGain) return;
    const vol = GAME_CONFIG.audio.sfxVolume;
    this.playFilteredNoiseBurst(2400, 'highpass', 0.22, vol * 0.72);
    this.scheduleTone(659.25, 0.02, 0.14, 'triangle', vol * 0.55);
    this.scheduleTone(987.77, 0.08, 0.2, 'triangle', vol * 0.6);
  }

  public playSplashSoaked(): void {
    if (!this.ctx || !this.masterGain) return;
    const vol = GAME_CONFIG.audio.sfxVolume;
    this.playFilteredNoiseBurst(750, 'lowpass', 0.34, vol * 0.95);
    this.scheduleTone(196, 0, 0.18, 'sawtooth', vol * 0.28);
  }

  public playStationClearJingle(): void {
    if (!this.ctx || !this.masterGain) return;
    const vol = GAME_CONFIG.audio.sfxVolume * 0.65;
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    notes.forEach((freq, i) => {
      this.scheduleTone(freq, i * 0.09, i === notes.length - 1 ? 0.55 : 0.2, 'triangle', vol);
    });
  }

  public playMilestoneChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const vol = GAME_CONFIG.audio.sfxVolume * 0.48;
    this.scheduleTone(659.25, 0, 0.14, 'sine', vol);
    this.scheduleTone(987.77, 0.08, 0.22, 'triangle', vol * 0.9);
  }

  /** Classic Japanese station departure melody hint when approaching the final 60m */
  public playStationDepartureBell(): void {
    if (!this.ctx || !this.masterGain) return;
    const vol = GAME_CONFIG.audio.sfxVolume * 0.42;
    const notes = [587.33, 659.25, 783.99, 659.25, 880.0];
    notes.forEach((freq, i) => {
      this.scheduleTone(freq, i * 0.11, 0.18, 'sine', vol);
    });
  }

  public playMissionClearFanfare(): void {
    if (!this.ctx || !this.masterGain) return;
    const vol = GAME_CONFIG.audio.sfxVolume * 0.55;
    this.scheduleTone(523.25, 0, 0.15, 'triangle', vol);
    this.scheduleTone(659.25, 0.07, 0.15, 'triangle', vol);
    this.scheduleTone(783.99, 0.14, 0.18, 'triangle', vol);
    this.scheduleTone(1046.5, 0.22, 0.38, 'sine', vol);
  }

  public playDistantThunder(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    this.playFilteredNoiseBurst(125, 'lowpass', 1.15, GAME_CONFIG.audio.sfxVolume * 0.75);
  }

  private playRaindropTick(openFactor: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2400 + Math.random() * 2400;
    filter.Q.value = 3.2;

    const vol =
      GAME_CONFIG.audio.rainDropTickVolume * openFactor * (0.45 + Math.random() * 0.55);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 2.5, 0.028);
  }

  /**
   * Low resonant vinyl-membrane thump ("ボンッ / ポコッ") from heavy raindrops hitting the umbrella.
   */
  private playUmbrellaDrumDrop(catchFactor: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const startFreq = 125 + Math.random() * 95; // 125..220 Hz membrane resonance
    const endFreq = startFreq * 0.56;
    const dur = 0.045 + Math.random() * 0.032;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + dur);

    const vol =
      GAME_CONFIG.audio.umbrellaDrumVolume *
      catchFactor *
      (0.35 + Math.random() * 0.65);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  private playUmbrellaSwish(closing: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.0;
    filter.frequency.setValueAtTime(closing ? 2200 : 1100, now);
    filter.frequency.exponentialRampToValueAtTime(closing ? 900 : 2400, now + 0.1);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(GAME_CONFIG.audio.sfxVolume * 0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.12);
  }

  private playFilteredNoiseBurst(
    freq: number,
    type: BiquadFilterType,
    durationSec: number,
    volume: number
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + durationSec + 0.02);
  }

  private scheduleTone(
    freq: number,
    delaySec: number,
    durationSec: number,
    type: OscillatorType,
    volume: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const start = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationSec);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
