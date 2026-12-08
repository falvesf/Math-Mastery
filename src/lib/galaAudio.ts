// Motor de trilha sonora cerimonial da Apresentação de Gala (MP3 local/URL com crossfade por bloco)

export type GalaTrackKey = 'lendarios' | 'melhores' | 'redacao' | 'adventure' | 'superacao' | 'especial';

class GalaSoundEngine {
  private muted = false;
  private tracks = new Map<GalaTrackKey, HTMLAudioElement>();
  private activeKey: GalaTrackKey | null = null;
  private musicVolume = 0.5;
  private musicPlaying = false;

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
      if (active) active.volume = this.musicVolume;
    }
  }

  public configureTracks(urls: Partial<Record<GalaTrackKey, string | null>>) {
    this.stopMusic();
    this.tracks.clear();
    (Object.entries(urls) as [GalaTrackKey, string | null | undefined][]).forEach(([key, url]) => {
      if (!url) return;
      const audio = new Audio(url);
      audio.loop = true;
      audio.volume = this.musicVolume;
      audio.muted = this.muted;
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
    if (this.activeKey === key && this.musicPlaying) return;
    const target = this.tracks.get(key) || null;
    const prevKey = this.activeKey;
    this.activeKey = key;

    this.tracks.forEach((audio, k) => {
      if (k !== key && !audio.paused && audio !== target) {
        this.fadeOutAndPause(audio);
      }
    });

    if (target) {
      // Se outra chave aponta para a mesma URL e já está tocando, apenas mantém
      if (prevKey && target === this.tracks.get(prevKey) && !target.paused) {
        this.musicPlaying = true;
        return;
      }
      target.muted = this.muted;
      target.volume = 0;
      target.play()
        .then(() => {
          this.musicPlaying = true;
          this.fadeIn(target, this.musicVolume);
        })
        .catch(() => {
          this.musicPlaying = false;
        });
    } else {
      this.musicPlaying = false;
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
      target.volume = this.musicVolume;
      target.play().catch(() => {});
      this.musicPlaying = true;
      return true;
    } else {
      target.pause();
      this.musicPlaying = false;
      return false;
    }
  }

  public isMusicPlaying(): boolean {
    return this.musicPlaying;
  }

  public stopMusic() {
    this.musicPlaying = false;
    this.activeKey = null;
    this.tracks.forEach(a => {
      a.pause();
      a.currentTime = 0;
    });
  }

  private fadeIn(audio: HTMLAudioElement, targetVol: number) {
    let step = 0;
    const steps = 18;
    const timer = window.setInterval(() => {
      step++;
      audio.volume = Math.min(targetVol, (step / steps) * targetVol);
      if (step >= steps) window.clearInterval(timer);
    }, 65);
  }

  private fadeOutAndPause(audio: HTMLAudioElement) {
    const startVol = audio.volume;
    let step = 0;
    const steps = 14;
    const timer = window.setInterval(() => {
      step++;
      audio.volume = Math.max(0, startVol * (1 - step / steps));
      if (step >= steps) {
        window.clearInterval(timer);
        audio.pause();
      }
    }, 55);
  }
}

export const galaAudio = new GalaSoundEngine();
