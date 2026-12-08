// Motor de trilha sonora cerimonial da Apresentação de Gala (MP3 local/URL com transição suave entre blocos)

export type GalaTrackKey = 'lendarios' | 'melhores' | 'redacao' | 'adventure' | 'superacao' | 'especial';

class GalaSoundEngine {
  private muted = false;
  private tracks = new Map<GalaTrackKey, HTMLAudioElement>();
  private trackUrls = new Map<GalaTrackKey, string>();
  private fadeTimers = new Map<HTMLAudioElement, number>();
  private activeKey: GalaTrackKey | null = null;
  private musicVolume = 0.5;
  private musicPlaying = false;
  private switchToken = 0;

  public setMuted(muted: boolean) {
    this.muted = muted;
    this.tracks.forEach(a => { a.muted = muted; });
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMusicVolume(vol: number) {
    this.musicVolume = Math.max(0, Math.min(1, vol));
    if (this.activeKey) {
      const active = this.tracks.get(this.activeKey);
      if (active && !active.paused) active.volume = this.musicVolume;
    }
  }

  public configureTracks(urls: Partial<Record<GalaTrackKey, string | null>>) {
    this.stopMusic();
    this.tracks.clear();
    this.trackUrls.clear();
    const sharedByUrl = new Map<string, HTMLAudioElement>();

    (Object.entries(urls) as [GalaTrackKey, string | null | undefined][]).forEach(([key, url]) => {
      if (!url) return;
      this.trackUrls.set(key, url);
      let audio = sharedByUrl.get(url);
      if (!audio) {
        audio = new Audio(url);
        audio.loop = true;
        audio.volume = this.musicVolume;
        audio.muted = this.muted;
        sharedByUrl.set(url, audio);
      }
      this.tracks.set(key, audio);
    });
  }

  public configureMusicTracks(moment1Url?: string | null, moment2Url?: string | null) {
    this.configureTracks({
      lendarios: moment1Url || null,
      melhores: moment2Url || null,
    });
  }

  public playTrack(key: GalaTrackKey) {
    const target = this.tracks.get(key) || null;
    const prevKey = this.activeKey;
    const prevAudio = prevKey ? this.tracks.get(prevKey) || null : null;

    // Se já está tocando esta mesma faixa (ou outra categoria que usa exatamente a mesma música), mantém contínua
    if (target && prevAudio === target && !target.paused) {
      this.activeKey = key;
      this.musicPlaying = true;
      return;
    }
    if (this.activeKey === key && this.musicPlaying) return;

    this.activeKey = key;
    const token = ++this.switchToken;

    // Pausa outras faixas em reprodução com fade out suave
    const fadingPromises: Promise<void>[] = [];
    const seen = new Set<HTMLAudioElement>();
    this.tracks.forEach(audio => {
      if (seen.has(audio)) return;
      seen.add(audio);
      if (audio !== target && !audio.paused) {
        fadingPromises.push(this.fadeOutAndPause(audio));
      }
    });

    const startTarget = () => {
      if (token !== this.switchToken) return;
      if (!target) {
        this.musicPlaying = false;
        return;
      }
      this.clearFade(target);
      target.muted = this.muted;
      target.volume = 0;
      target.play()
        .then(() => {
          if (token !== this.switchToken) {
            target.pause();
            return;
          }
          this.musicPlaying = true;
          this.fadeIn(target, this.musicVolume);
        })
        .catch(() => {
          this.musicPlaying = false;
        });
    };

    // Se havia outra música tocando, espera ela diminuir até sumir antes de entrar a próxima aos poucos
    if (fadingPromises.length > 0) {
      Promise.all(fadingPromises).then(startTarget);
    } else {
      startTarget();
    }
  }

  public playMomentMusic(moment: 1 | 2) {
    this.playTrack(moment === 1 ? 'lendarios' : 'melhores');
  }

  public toggleMusic(): boolean {
    const key = this.activeKey || 'melhores';
    const target = this.tracks.get(key) || Array.from(this.tracks.values())[0];
    if (!target) return false;
    if (target.paused) {
      this.clearFade(target);
      target.volume = this.musicVolume;
      target.play().catch(() => {});
      this.musicPlaying = true;
      return true;
    } else {
      this.clearFade(target);
      target.pause();
      this.musicPlaying = false;
      return false;
    }
  }

  public isMusicPlaying(): boolean {
    return this.musicPlaying;
  }

  public fadeOutMusic(steps = 28, intervalMs = 65): Promise<void> {
    this.switchToken++;
    this.musicPlaying = false;
    this.activeKey = null;
    const promises: Promise<void>[] = [];
    const seen = new Set<HTMLAudioElement>();
    this.tracks.forEach(a => {
      if (seen.has(a)) return;
      seen.add(a);
      if (!a.paused) {
        promises.push(
          this.fadeOutAndPause(a, steps, intervalMs).then(() => {
            a.currentTime = 0;
          })
        );
      } else {
        this.clearFade(a);
        a.currentTime = 0;
      }
    });
    return Promise.all(promises).then(() => {});
  }

  public stopMusic() {
    this.switchToken++;
    this.musicPlaying = false;
    this.activeKey = null;
    this.tracks.forEach(a => {
      this.clearFade(a);
      a.pause();
      a.currentTime = 0;
    });
  }

  private clearFade(audio: HTMLAudioElement) {
    const existing = this.fadeTimers.get(audio);
    if (existing !== undefined) {
      window.clearInterval(existing);
      this.fadeTimers.delete(audio);
    }
  }

  private fadeIn(audio: HTMLAudioElement, targetVol: number) {
    this.clearFade(audio);
    let step = 0;
    const steps = 22;
    const timer = window.setInterval(() => {
      step++;
      audio.volume = Math.min(targetVol, (step / steps) * targetVol);
      if (step >= steps) {
        this.clearFade(audio);
      }
    }, 55);
    this.fadeTimers.set(audio, timer);
  }

  private fadeOutAndPause(audio: HTMLAudioElement, steps = 20, intervalMs = 50): Promise<void> {
    this.clearFade(audio);
    return new Promise(resolve => {
      const startVol = audio.volume;
      if (startVol <= 0.01 || audio.paused) {
        audio.volume = 0;
        audio.pause();
        resolve();
        return;
      }
      let step = 0;
      const timer = window.setInterval(() => {
        step++;
        audio.volume = Math.max(0, startVol * (1 - step / steps));
        if (step >= steps) {
          this.clearFade(audio);
          audio.volume = 0;
          audio.pause();
          resolve();
        }
      }, intervalMs);
      this.fadeTimers.set(audio, timer);
    });
  }
}

export const galaAudio = new GalaSoundEngine();
