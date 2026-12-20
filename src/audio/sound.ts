/**
 * Procedural Web Audio synthesizer for Pocket Putt Neon.
 * Zero external audio assets; strictly subordinate to YouTube Playables host audio state.
 */

class NeonGolfAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private hostAudioEnabled = true;
  private bgmEnabled = false;
  private paused = false;

  private bgmTimer: number | null = null;
  private bgmStep = 0;

  private lastBounceAt = 0;
  private lastSandAt = 0;
  private lastBoostAt = 0;

  private ensureContext(): AudioContext | null {
    if (!this.hostAudioEnabled || this.paused) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.72;
        this.masterGain.connect(this.ctx.destination);

        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = 0.22;
        this.bgmGain.connect(this.masterGain);

        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.4);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public unlock(): void {
    if (!this.hostAudioEnabled || this.paused) return;
    const ctx = this.ensureContext();
    if (ctx && this.bgmEnabled && this.bgmTimer === null) {
      this.startBgmLoop();
    }
  }

  public setHostAudioEnabled(enabled: boolean): void {
    this.hostAudioEnabled = Boolean(enabled);
    if (!this.hostAudioEnabled) {
      this.silenceAll();
    } else {
      this.applyActiveState();
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.silenceAll();
    } else {
      this.applyActiveState();
    }
  }

  /**
   * Toggle optional ambient BGM. Subordinate to host mute — cannot override YouTube mute!
   */
  public toggleBgm(): boolean {
    if (!this.hostAudioEnabled) {
      this.bgmEnabled = false;
      this.stopBgmLoop();
      return false;
    }
    this.bgmEnabled = !this.bgmEnabled;
    if (this.bgmEnabled && !this.paused) {
      this.ensureContext();
      this.startBgmLoop();
    } else {
      this.stopBgmLoop();
    }
    return this.bgmEnabled;
  }

  public isHostAudioEnabled(): boolean {
    return this.hostAudioEnabled;
  }

  public isBgmActive(): boolean {
    return this.hostAudioEnabled && this.bgmEnabled;
  }

  private applyActiveState(): void {
    if (!this.hostAudioEnabled || this.paused) {
      this.silenceAll();
      return;
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(0.72, now);
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    }
    if (this.bgmEnabled && this.bgmTimer === null && this.ctx) {
      this.startBgmLoop();
    }
  }

  private silenceAll(): void {
    this.stopBgmLoop();
    if (this.ctx && this.masterGain) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(0, now);
        if (this.ctx.state === 'running') {
          void this.ctx.suspend().catch(() => {});
        }
      } catch {
        // Ignore suspend errors
      }
    }
  }

  private startBgmLoop(): void {
    if (!this.hostAudioEnabled || this.paused || !this.bgmEnabled) return;
    if (this.bgmTimer !== null) return;

    // Chill midnight club neon synth bass & soft pad pulse (112 BPM eighth-note step)
    const bassNotes = [110, 110, 146.83, 130.81, 98, 98, 123.47, 130.81]; // A2, D3, C3, G2, B2, C3
    const sparkleNotes = [440, 523.25, 659.25, 783.99, 587.33, 659.25, 493.88, 523.25];

    const playStep = () => {
      if (!this.hostAudioEnabled || this.paused || !this.bgmEnabled) {
        this.stopBgmLoop();
        return;
      }
      const ctx = this.ensureContext();
      if (!ctx || !this.bgmGain) return;

      const now = ctx.currentTime;
      const step = this.bgmStep % 16;
      const barIdx = Math.floor(step / 2) % bassNotes.length;

      // Soft warm sub-bass pulse on even steps
      if (step % 2 === 0) {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const env = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(bassNotes[barIdx], now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(340, now);

        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.24, now + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

        osc.connect(filter);
        filter.connect(env);
        env.connect(this.bgmGain);
        osc.start(now);
        osc.stop(now + 0.45);
      }

      // Delicate neon electric-piano sparkle on offbeats
      if (step % 4 === 1 || step % 4 === 3) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        const freq = sparkleNotes[(barIdx + (step % 3)) % sparkleNotes.length];
        osc.frequency.setValueAtTime(freq, now);

        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.085, now + 0.015);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

        osc.connect(env);
        env.connect(this.bgmGain);
        osc.start(now);
        osc.stop(now + 0.35);
      }

      this.bgmStep += 1;
    };

    playStep();
    this.bgmTimer = window.setInterval(playStep, 268);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  public playUiClick(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.055);
    env.gain.setValueAtTime(0.14, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playPutt(power: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const p = Math.max(0.08, Math.min(1, power));
    const now = ctx.currentTime;

    // Crisp putter clubhead body thwack
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165 + p * 125, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.075);

    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.18 + p * 0.24, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);

    // Subtle crisp click transient
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1650 + p * 900, now);
      filter.Q.value = 2.4;

      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.12 + p * 0.14, now);
      nEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

      noise.connect(filter);
      filter.connect(nEnv);
      nEnv.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.04);
    }
  }

  public playBounce(speed: number, kind: 'rail' | 'bumper' | 'gate'): void {
    const nowMs = performance.now();
    if (nowMs - this.lastBounceAt < 32) return;
    this.lastBounceAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const intensity = Math.max(0.15, Math.min(1, speed / 700));
    const now = ctx.currentTime;

    if (kind === 'bumper') {
      // Bright harmonic neon bumper chime
      const freqs = [587.33, 880];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f * (0.96 + intensity * 0.12), now);
        osc.frequency.exponentialRampToValueAtTime(f * 1.15, now + 0.08);
        env.gain.setValueAtTime((0.16 - idx * 0.05) * intensity, now);
        env.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(env);
        env.connect(this.masterGain!);
        osc.start(now);
        osc.stop(now + 0.18);
      });
      return;
    }

    if (kind === 'gate') {
      // Electric laser gate deflection buzz-ping
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      osc.frequency.setValueAtTime(240 + intensity * 140, now);
      osc.frequency.exponentialRampToValueAtTime(125, now + 0.12);
      env.gain.setValueAtTime(0.16 * intensity, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(filter);
      filter.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.14);
      return;
    }

    // Crisp beveled neon rail ping
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    const baseFreq = 320 + intensity * 240;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 0.075);

    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.2 * intensity, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playBoost(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastBoostAt < 280) return;
    this.lastBoostAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.18);
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.2, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playSand(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastSandAt < 220) return;
    this.lastSandAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.Q.value = 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.09, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.18);
  }

  public playLipOut(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.06);
    env.gain.setValueAtTime(0.15, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playCupSink(tier: 'ace' | 'eagle' | 'birdie' | 'par' | 'other'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // Cup drop double-rattle
    [0, 0.055].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 480 : 390, now + offset);
      osc.frequency.exponentialRampToValueAtTime(190, now + offset + 0.045);
      env.gain.setValueAtTime(0.18, now + offset);
      env.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
      osc.connect(env);
      env.connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.06);
    });

    // Celebratory neon chord arpeggio based on achievement tier
    const notes =
      tier === 'ace'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
        : tier === 'eagle' || tier === 'birdie'
          ? [523.25, 659.25, 783.99, 1046.5]
          : tier === 'par'
            ? [440, 554.37, 659.25]
            : [392, 493.88];

    notes.forEach((freq, i) => {
      const t = now + 0.11 + i * 0.068;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = i === notes.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.2, t + 0.015);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(env);
      env.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.42);
    });
  }

  public playTourClear(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5, 1318.51, 1567.98];
    fanfare.forEach((freq, i) => {
      const t = now + i * 0.085;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.22, t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(env);
      env.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }
}

export const sound = new NeonGolfAudio();
