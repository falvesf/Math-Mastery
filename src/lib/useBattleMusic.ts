import { useEffect, useRef, useState } from 'react';

/**
 * Toca a música ambiente configurada na missão em loop contínuo,
 * com fallback automático no primeiro clique caso o navegador bloqueie autoplay.
 */
export function useBattleMusic(url?: string | null, volume = 0.5) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    if (!url) return;
    const cleanUrl = !/^(https?:|data:|blob:)/i.test(url) ? `https://${url}` : url;
    const audio = new Audio(cleanUrl);
    audio.loop = true;
    audio.volume = Math.max(0, Math.min(1, volume));
    audioRef.current = audio;

    let unlocked = false;
    const tryPlay = () => {
      audio.play().then(() => {
        unlocked = true;
      }).catch(() => {
        // Autoplay bloqueado; tenta novamente no primeiro clique do usuário
      });
    };
    tryPlay();

    const onFirstClick = () => {
      if (!unlocked && audioRef.current && !audioRef.current.muted) {
        tryPlay();
      }
    };
    window.addEventListener('pointerdown', onFirstClick, { once: true });

    let fadeTimer = 0;
    const onFadeOut = (ev: Event) => {
      const targetAudio = audioRef.current;
      if (!targetAudio) return;
      const durationMs = Number((ev as CustomEvent)?.detail?.durationMs) || 850;
      const startVol = targetAudio.volume;
      const startTime = performance.now();
      window.clearInterval(fadeTimer);
      fadeTimer = window.setInterval(() => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        targetAudio.volume = Math.max(0, startVol * (1 - progress));
        if (progress >= 1) {
          window.clearInterval(fadeTimer);
          targetAudio.pause();
        }
      }, 30);
    };
    window.addEventListener('battle-music-fadeout', onFadeOut);

    return () => {
      window.clearInterval(fadeTimer);
      window.removeEventListener('pointerdown', onFirstClick);
      window.removeEventListener('battle-music-fadeout', onFadeOut);
      audio.pause();
      audio.src = '';
      audioRef.current = null;
    };
  }, [url]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : Math.max(0, Math.min(1, volume));
      audioRef.current.muted = muted;
    }
  }, [volume, muted]);

  return { muted, toggleMute: () => setMuted(m => !m), hasMusic: !!url };
}
