import { useEffect, useState } from 'react';

export default function LandscapeGuard() {
  const [isPortrait, setIsPortrait] = useState(
    () => typeof window !== 'undefined' && window.innerHeight > window.innerWidth
  );
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const check = () => {
      const portrait = window.innerHeight > window.innerWidth;
      setIsPortrait(portrait);
      if (!portrait) setDismissed(false);
    };

    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);

    // Tenta travar em paisagem automaticamente quando suportado pelo navegador
    let didLock = false;
    if (window.innerHeight > window.innerWidth) {
      const ori = (window.screen as any)?.orientation;
      if (ori && typeof ori.lock === 'function') {
        ori.lock('landscape').then(() => { didLock = true; }).catch(() => {});
      }
    }

    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
      if (didLock) {
        try { (window.screen as any)?.orientation?.unlock?.(); } catch { /* noop */ }
      }
    };
  }, []);

  if (!isPortrait || dismissed) return null;

  const tryForceLandscape = async () => {
    try {
      const el = document.documentElement as any;
      if (document.fullscreenElement == null && typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      }
      const ori = (window.screen as any)?.orientation;
      if (ori && typeof ori.lock === 'function') {
        await ori.lock('landscape');
      }
    } catch {
      // Navegadores como iOS Safari não permitem lock programático — o usuário gira fisicamente o aparelho
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(6, 10, 20, 0.94)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
        textAlign: 'center',
        color: '#f8fafc',
      }}
    >
      <style>{`
        @keyframes rotatePhoneHint {
          0%, 20% { transform: rotate(0deg); }
          55%, 80% { transform: rotate(-90deg); }
          100% { transform: rotate(0deg); }
        }
      `}</style>
      <div
        style={{
          width: '68px',
          height: '112px',
          borderRadius: '14px',
          border: '3px solid #38bdf8',
          background: 'rgba(56, 189, 248, 0.12)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '2rem',
          marginBottom: '1.25rem',
          animation: 'rotatePhoneHint 2.4s ease-in-out infinite',
          boxShadow: '0 0 24px rgba(56, 189, 248, 0.35)',
        }}
      >
        📱
      </div>
      <h3 style={{ margin: '0 0 0.5rem', fontSize: '1.25rem', color: '#fbbf24' }}>
        Gire a tela para o Modo Paisagem
      </h3>
      <p style={{ margin: '0 0 1.25rem', maxWidth: '340px', fontSize: '0.9rem', color: '#cbd5e1', lineHeight: 1.5 }}>
        Este jogo 3D foi projetado para a tela na horizontal. Vire seu celular ou tablet para aproveitar melhor!
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', width: '100%', maxWidth: '280px' }}>
        <button
          type="button"
          onClick={tryForceLandscape}
          className="login-btn"
          style={{
            padding: '0.75rem 1rem',
            background: 'linear-gradient(135deg, #0284c7, #0369a1)',
            color: '#fff',
            fontWeight: 800,
            border: 'none',
            borderRadius: '10px',
            cursor: 'pointer',
          }}
        >
          🔄 Girar Automaticamente (Tela Cheia)
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          style={{
            padding: '0.5rem',
            background: 'transparent',
            border: 'none',
            color: '#94a3b8',
            fontSize: '0.8rem',
            cursor: 'pointer',
            textDecoration: 'underline',
          }}
        >
          Continuar em retrato mesmo assim
        </button>
      </div>
    </div>
  );
}
