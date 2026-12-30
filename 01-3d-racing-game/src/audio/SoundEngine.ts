import { GAME_CONFIG } from '../config';
import { loadMutedPreference, saveMutedPreference } from '../core/Storage';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';

/**
 * Procedural Web Audio API sound synthesizer (zero external audio files):
 * - Gear-ratio reactive dual-oscillator engine synth + lowpass filter
 * - Bandpass-filtered noise tire squeal during drift / heavy slip
 * - Impact thud (wall & car collisions), countdown beeps, lap chimes, finish fanfare
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private engineOscMain: OscillatorNode | null = null;
  private engineOscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private skidFilter: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted: boolean;
  private lastImpactTime = 0;
  private wasBoosting = false;

  constructor() {
    this.muted = loadMutedPreference();
  }

  public isMuted(): boolean {
    return this.muted;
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

  /**
   * Unlocks/initializes AudioContext on the first user interaction.
   */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : GAME_CONFIG.audio.masterVolume;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Shared 2-second white noise buffer for tire squeal & impact thuds
      this.noiseBuffer = this.createNoiseBuffer(ctx, 2.0);

      // 1. Engine synth (sawtooth + sub triangle -> lowpass -> gain)
      const oscMain = ctx.createOscillator();
      oscMain.type = 'sawtooth';
      oscMain.frequency.value = 65;

      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      oscSub.frequency.value = 32.5;

      const subMix = ctx.createGain();
      subMix.gain.value = 0.55;

      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 360;
      engineFilter.Q.value = 1.8;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;

      oscMain.connect(engineFilter);
      oscSub.connect(subMix);
      subMix.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);

      oscMain.start();
      oscSub.start();

      this.engineOscMain = oscMain;
      this.engineOscSub = oscSub;
      this.engineFilter = engineFilter;
      this.engineGain = engineGain;

      // 2. Tire squeal loop (noise -> bandpass -> gain)
      const skidSource = ctx.createBufferSource();
      skidSource.buffer = this.noiseBuffer;
      skidSource.loop = true;

      const skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 1650;
      skidFilter.Q.value = 4.2;

      const skidGain = ctx.createGain();
      skidGain.gain.value = 0;

      skidSource.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(master);
      skidSource.start();

      this.skidFilter = skidFilter;
      this.skidGain = skidGain;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public update(vehicle: VehiclePhysics, activeDriving: boolean): void {
    if (!this.ctx || !this.engineOscMain || !this.engineOscSub || !this.engineFilter || !this.engineGain || !this.skidFilter || !this.skidGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const cfg = GAME_CONFIG.audio;

    if (!activeDriving) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.skidGain.gain.setTargetAtTime(0, now, 0.05);
      this.wasBoosting = false;
      return;
    }

    // 1. Engine pitch based on virtual 6-speed gearbox
    const kmh = Math.abs(vehicle.forwardSpeed) * 3.6;
    const thresholds = cfg.gearThresholdsKmh;
    let gear = 0;
    for (let g = 0; g < thresholds.length - 1; g++) {
      if (kmh >= thresholds[g]) {
        gear = g;
      }
    }
    const low = thresholds[gear];
    const high = thresholds[Math.min(gear + 1, thresholds.length - 1)];
    const gearProgress = high > low ? Math.min(Math.max((kmh - low) / (high - low), 0), 1) : 1;

    // Higher gears sit slightly higher in pitch band, with rev drops on upshift
    const rpmNorm = 0.22 + gearProgress * 0.78;
    const baseFreq = 58 + gear * 14 + rpmNorm * (115 + gear * 12) + (vehicle.isBoosting ? 28 : 0);

    this.engineOscMain.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.engineOscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(280 + rpmNorm * 950 + (vehicle.isBoosting ? 450 : 0), now, 0.05);

    const engineVol = cfg.engineVolume * (0.48 + rpmNorm * 0.52);
    this.engineGain.gain.setTargetAtTime(engineVol, now, 0.05);

    // 2. Tire squeal during drift or heavy lateral slip on asphalt
    const slipMag = Math.abs(vehicle.lateralSpeed);
    const shouldSqueal =
      !vehicle.isOffRoad &&
      (vehicle.isDrifting || slipMag > 5.5 || (vehicle.isBraking && vehicle.forwardSpeed > 20));
    const squealStrength = shouldSqueal
      ? Math.min(1, (vehicle.isDrifting ? 0.55 : 0.2) + slipMag / 16)
      : 0;

    this.skidGain.gain.setTargetAtTime(cfg.skidVolume * squealStrength, now, 0.04);
    this.skidFilter.frequency.setTargetAtTime(
      1450 + Math.min(kmh * 3.2, 650) + (vehicle.isDriftCharged ? 220 : 0),
      now,
      0.05
    );

    // 3. Mini-turbo activation whoosh
    if (vehicle.isBoosting && !this.wasBoosting) {
      this.playBoostWhoosh();
    }
    this.wasBoosting = vehicle.isBoosting;
  }

  public playImpact(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpactTime < 0.14 || intensity < 1.8) return;
    this.lastImpactTime = now;

    const strength = Math.min(1, intensity / 18);
    const vol = GAME_CONFIG.audio.sfxVolume * (0.35 + strength * 0.65);

    // Low thud oscillator
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(vol, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);

    // Short filtered crunch noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 650 + strength * 600;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.7, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  public playCountdownBeep(isGo: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freq = isGo ? 1046.5 : 523.25; // C6 for GO, C5 for 3-2-1
    const duration = isGo ? 0.36 : 0.16;

    const osc = this.ctx.createOscillator();
    osc.type = isGo ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(GAME_CONFIG.audio.sfxVolume * 0.85, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playLapChime(isFinalLap: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const notes = isFinalLap ? [659.25, 880, 1174.66] : [587.33, 880];
    notes.forEach((freq, i) => {
      this.scheduleTone(freq, i * 0.085, 0.18, 'triangle', 0.65);
    });
  }

  public playFinishFanfare(): void {
    if (!this.ctx || !this.masterGain) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.scheduleTone(freq, i * 0.09, i === notes.length - 1 ? 0.45 : 0.18, 'triangle', 0.75);
    });
  }

  private playBoostWhoosh(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.22);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + 0.22);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(GAME_CONFIG.audio.sfxVolume * 0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  private scheduleTone(
    freq: number,
    delaySec: number,
    durationSec: number,
    type: OscillatorType,
    volumeScale: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const start = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(GAME_CONFIG.audio.sfxVolume * volumeScale, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationSec);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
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
