import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  ChevronLeft,
  ChevronRight,
  Eye,
  Grid,
  Maximize2,
  Minimize2,
  Monitor,
  Music,
  SkipForward,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth, mapUserToClient, type UserData } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { supabase } from '../lib/supabase';
import { initRanks, RANKS } from '../lib/ranks';
import {
  buildGalaSlides,
  createDefaultGalaConfig,
  createInitialsAvatarSvg,
  DEFAULT_GALA_CATEGORY_TEXTS,
  formatXpPtBr,
  loadGalaConfig,
  loadGalaLocalAudio,
  type GalaCategoryTextKey,
  type GalaConfig,
  type GalaProgramBlockId,
  type GalaSlide,
} from '../lib/gala';
import { galaAudio } from '../lib/galaAudio';
import { loadPreAuthorizedStudentsAsUsers, loadHiddenStudentIds } from '../lib/gradebook';
import { formatFirstAndLastName } from '../lib/nameValidation';

function ensureGalaFonts() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('gala-google-fonts')) return;
  const link = document.createElement('link');
  link.id = 'gala-google-fonts';
  link.rel = 'stylesheet';
  link.href =
    'https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700;800&family=Dancing+Script:wght@600;700&family=Great+Vibes&family=Montserrat:wght@400;500;600;700;800&display=swap';
  document.head.appendChild(link);
}

const CLASS_FONT = '"Lucida Handwriting", "Dancing Script", cursive';

function LeftColoredWave({ color, visible = true }: { color: string; visible?: boolean }) {
  return (
    <svg
      viewBox="0 0 777 1888"
      preserveAspectRatio="none"
      style={{
        position: 'fixed',
        left: 0,
        top: '-6vh',
        height: '112vh',
        width: '46.09vh',
        zIndex: 1,
        pointerEvents: 'none',
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateX(0)' : 'translateX(-14vh)',
        transition: 'opacity 1.15s ease, transform 1.25s cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <path
        d="M 0 0 L 777 0 L 767 38 L 744 113 L 705 189 L 649 264 L 569 340 L 475 415 L 376 491 L 291 566 L 227 642 L 185 717 L 220 793 L 269 868 L 345 944 L 429 1020 L 514 1095 L 591 1171 L 655 1246 L 701 1322 L 727 1397 L 736 1473 L 707 1548 L 652 1624 L 547 1699 L 515 1775 L 457 1850 L 457 1888 L 0 1888 Z"
        fill={color}
        style={{ transition: 'fill 1.1s ease' }}
      />
    </svg>
  );
}

function LeftRibbonWithShadow({ centered = false, showShadow = true }: { centered?: boolean; showShadow?: boolean }) {
  const leftPos = centered ? 'calc(50vw - 18.74vh)' : '8.6vh';
  return (
    <>
      <img
        src="/gala/image10.png"
        alt=""
        style={{
          position: 'fixed',
          left: centered ? 'calc(50vw - 18.9vh)' : '8.4vh',
          top: '-6vh',
          height: '112vh',
          width: 'auto',
          zIndex: 1,
          pointerEvents: 'none',
          opacity: showShadow ? 0.65 : 0,
          transition: 'left 1.25s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.9s ease',
        }}
      />
      <img
        src="/gala/image11.png"
        alt=""
        style={{
          position: 'fixed',
          left: leftPos,
          top: '-6vh',
          height: '112vh',
          width: 'auto',
          zIndex: 2,
          pointerEvents: 'none',
          transition: 'left 1.25s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
    </>
  );
}

function AdventistLogoSvg() {
  return (
    <svg
      viewBox="0 0 120 120"
      style={{
        width: 'clamp(92px, 11.5vw, 150px)',
        height: 'auto',
        filter: 'drop-shadow(0 6px 18px rgba(0,0,0,0.55))',
        animation: 'galaFadeIn 1.2s ease-out both',
      }}
    >
      <path d="M51 12 L24 104 L43 104 L55 54 L55 12 Z" fill="#FFFFFF" />
      <path d="M69 12 L96 104 L77 104 L65 54 L65 12 Z" fill="#FFFFFF" />
      <path d="M22 88 C42 74, 72 68, 92 48 C82 54, 48 64, 24 78 Z" fill="#FFFFFF" />
      <path d="M26 76 C44 63, 70 57, 88 39 C78 45, 48 53, 28 66 Z" fill="#FFFFFF" />
      <path d="M30 64 C46 52, 68 47, 84 31 C74 36, 48 43, 32 55 Z" fill="#FFFFFF" />
    </svg>
  );
}

function GoldenMedalTail() {
  return (
    <svg
      width="74"
      height="108"
      viewBox="0 0 74 108"
      style={{ position: 'absolute', bottom: '-54px', left: '50%', transform: 'translateX(-50%)', zIndex: 0, filter: 'drop-shadow(0 6px 12px rgba(0,0,0,0.45))', pointerEvents: 'none' }}
    >
      <defs>
        <linearGradient id="galaTailGold" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#d4af37" />
          <stop offset="48%" stopColor="#fef08a" />
          <stop offset="100%" stopColor="#c5922c" />
        </linearGradient>
      </defs>
      <polygon points="8,0 66,0 66,104 37,82 8,104" fill="url(#galaTailGold)" stroke="#f7e99c" strokeWidth="1.5" />
    </svg>
  );
}

function getClassCrestSrc(className?: string): string {
  const lower = (className || '').toLowerCase();
  if (lower.includes('7')) return '/gala/image6.png';
  if (lower.includes('8')) return '/gala/image8.png';
  if (lower.includes('9')) return '/gala/image5.png';
  return '/gala/image7.png';
}

function BestOfYearMedalBadge({ medalLabel, schoolName, medalTitle }: { medalLabel?: string; schoolName?: string; medalTitle?: string }) {
  const lower = (medalLabel || 'ouro').toLowerCase();
  const tier = lower.includes('diamant')
    ? 'diamante'
    : lower.includes('prata')
    ? 'prata'
    : lower.includes('bronze')
    ? 'bronze'
    : 'ouro';

  const normalizedTitle = (medalTitle || 'MELHORES DO ANO').trim().toUpperCase();
  if (normalizedTitle === 'MELHORES DO ANO' || normalizedTitle === 'OS MELHORES DO ANO') {
    const officialMedalSrc =
      tier === 'bronze'
        ? '/gala/image126.png'
        : tier === 'prata'
        ? '/gala/image127.png'
        : tier === 'diamante'
        ? '/gala/image129.png'
        : '/gala/image128.png';
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem' }}>
        <img
          src={officialMedalSrc}
          alt={medalLabel || 'Medalha'}
          style={{ width: '172px', height: 'auto', filter: 'drop-shadow(0 10px 22px rgba(0,0,0,0.65))' }}
        />
      </div>
    );
  }

  const palettes = {
    bronze: {
      c1: '#f3b07a',
      c2: '#b45309',
      c3: '#78350f',
      ring: '#d97706',
      text: '#fef3c7',
    },
    prata: {
      c1: '#f8fafc',
      c2: '#94a3b8',
      c3: '#475569',
      ring: '#cbd5e1',
      text: '#ffffff',
    },
    ouro: {
      c1: '#fef08a',
      c2: '#eab308',
      c3: '#a16207',
      ring: '#facc15',
      text: '#fef9c3',
    },
    diamante: {
      c1: '#bae6fd',
      c2: '#38bdf8',
      c3: '#0369a1',
      ring: '#7dd3fc',
      text: '#e0f2fe',
    },
  };
  const p = palettes[tier];

  // Gera iniciais da escola (ex: "E.A.I" para Colégio Adventista de Ibiúna)
  const initials = (schoolName || 'E.A.I')
    .replace(/^(a|o)\s+/i, '')
    .split(/\s+/)
    .filter(w => w.length > 2 || /^[A-Z]/.test(w))
    .slice(0, 3)
    .map(w => w[0].toUpperCase())
    .join('.') || 'E.A.I';

  const gradId = `medalGrad_${tier}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem' }}>
      <svg width="168" height="176" viewBox="0 0 200 210" style={{ filter: 'drop-shadow(0 10px 22px rgba(0,0,0,0.65))' }}>
        <defs>
          <radialGradient id={gradId} cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor={p.c1} />
            <stop offset="55%" stopColor={p.c2} />
            <stop offset="100%" stopColor={p.c3} />
          </radialGradient>
        </defs>

        {/* Fitas azuis inferiores */}
        <polygon points="75,148 56,204 82,190 96,204 100,152" fill="#1e3a8a" stroke="#60a5fa" strokeWidth="1.5" />
        <polygon points="125,148 144,204 118,190 104,204 100,152" fill="#1d4ed8" stroke="#60a5fa" strokeWidth="1.5" />

        {/* Coroa de louros estilizada */}
        {Array.from({ length: 11 }).map((_, idx) => {
          const angleL = (-135 + idx * 14) * (Math.PI / 180);
          const xL = 100 + Math.cos(angleL) * 74;
          const yL = 94 + Math.sin(angleL) * 74;
          const angleR = (-45 - idx * 14) * (Math.PI / 180);
          const xR = 100 + Math.cos(angleR) * 74;
          const yR = 94 + Math.sin(angleR) * 74;
          return (
            <g key={idx}>
              <ellipse cx={xL} cy={yL} rx="8" ry="4" transform={`rotate(${-45 + idx * 14}, ${xL}, ${yL})`} fill={p.ring} opacity="0.92" />
              <ellipse cx={xR} cy={yR} rx="8" ry="4" transform={`rotate(${45 - idx * 14}, ${xR}, ${yR})`} fill={p.ring} opacity="0.92" />
            </g>
          );
        })}

        {/* Disco metálico central */}
        <circle cx="100" cy="94" r="58" fill={`url(#${gradId})`} stroke={p.c1} strokeWidth="3" />
        <circle cx="100" cy="94" r="51" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" />

        {/* Logo A estilizado */}
        <image href="/gala/image3.png" x="80" y="45" width="40" height="40" opacity="0.95" />

        {/* Textos da medalha */}
        <text x="100" y="102" textAnchor="middle" fontFamily="Montserrat, sans-serif" fontSize="8" fontWeight="700" fill={p.text} letterSpacing="0.4">
          {normalizedTitle.slice(0, 22)}
        </text>
        <text x="100" y="122" textAnchor="middle" fontFamily="Montserrat, sans-serif" fontSize="15" fontWeight="800" fill={p.text} letterSpacing="1.2">
          {initials}
        </text>
      </svg>
    </div>
  );
}

export default function GalaPresentation() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isProjectorMode = searchParams.get('projector') === '1';
  const onlyBlockParam = (searchParams.get('block') || '') as GalaProgramBlockId | '';
  const { userData } = useAuth();
  const { tenantId, tenant } = useTenant();

  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<GalaConfig>(() =>
    createDefaultGalaConfig(tenant?.name || 'Colégio Adventista de Ibiúna', 10000)
  );
  const [slides, setSlides] = useState<GalaSlide[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [revealed, setRevealed] = useState(true);
  const [suspenseEnabled, setSuspenseEnabled] = useState(true);

  const [muted, setMuted] = useState(false);
  const [musicActive, setMusicActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showHud, setShowHud] = useState(true);
  const [showNavigator, setShowNavigator] = useState(false);
  const hudTimerRef = useRef<number | null>(null);

  useEffect(() => {
    ensureGalaFonts();
  }, []);

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      setLoading(true);
      try {
        await initRanks(tenantId || undefined);
        const legendRank = RANKS.find(r => r.name.toLowerCase().includes('lend'));
        const { data: memberRows } = tenantId
          ? await supabase.from('tenant_users').select('user_id').eq('tenant_id', tenantId)
          : { data: [] as any[] };
        const memberIds = (memberRows || []).map((r: any) => r.user_id).filter(Boolean);
        let usersQuery = supabase.from('users').select('*');
        if (tenantId) {
          usersQuery = memberIds.length > 0
            ? usersQuery.or(`tenant_id.eq.${tenantId},id.in.(${memberIds.join(',')})`)
            : usersQuery.eq('tenant_id', tenantId);
        } else {
          usersQuery = usersQuery.eq('tenant_id', '');
        }
        const [cfg, localA1, localA2, localRedacao, localAdventure, localSuperacao, localEspecial, classesRes, usersRes] = await Promise.all([
          loadGalaConfig(tenantId || '', tenant?.name || 'Colégio Adventista de Ibiúna', legendRank?.minXp || 10000),
          loadGalaLocalAudio('moment1'),
          loadGalaLocalAudio('moment2'),
          loadGalaLocalAudio('redacao'),
          loadGalaLocalAudio('adventure'),
          loadGalaLocalAudio('superacao'),
          loadGalaLocalAudio('especial'),
          supabase.from('classes').select('*').eq('tenant_id', tenantId || ''),
          usersQuery,
        ]);

        if (!active) return;
        setConfig(cfg);
        setSuspenseEnabled(cfg.suspenseMode);

        const classesList = (classesRes.data || []).map((c: any) => ({ id: c.id, name: c.name, color: c.color }));
        const usersList: UserData[] = (usersRes.data || []).map(mapUserToClient);
        const [preAuthUsers, hiddenIds] = await Promise.all([
          loadPreAuthorizedStudentsAsUsers(tenantId || '', usersList),
          loadHiddenStudentIds(tenantId || ''),
        ]);
        const hiddenSet = new Set(hiddenIds);
        const mergedUsersList = [...usersList, ...preAuthUsers].filter(u => !hiddenSet.has(u.uid));

        const deck = buildGalaSlides(cfg, mergedUsersList, classesList, RANKS, onlyBlockParam || undefined);
        setSlides(deck);
        setCurrentIdx(0);
        setRevealed(true);

        const urlLendarios = cfg.musicMoment1Url || localA1?.url || '/gala/moment1.mp3';
        const urlMelhores = cfg.musicMoment2Url || localA2?.url || '/gala/moment2.mp3';
        const urlRedacao = cfg.musicRedacaoUrl || localRedacao?.url || urlMelhores;
        const urlAdventure = cfg.musicAdventureUrl || localAdventure?.url || urlMelhores;
        const urlSuperacao = cfg.musicSuperacaoUrl || localSuperacao?.url || urlMelhores;
        const urlEspecial = cfg.musicEspecialUrl || localEspecial?.url || urlLendarios;

        galaAudio.configureTracks({
          lendarios: urlLendarios,
          melhores: urlMelhores,
          redacao: urlRedacao,
          adventure: urlAdventure,
          superacao: urlSuperacao,
          especial: urlEspecial,
        });
      } catch (err) {
        console.error('Erro ao carregar dados da Gala:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadAll();
    return () => {
      active = false;
      galaAudio.fadeOutMusic();
    };
  }, [tenantId, tenant?.name]);

  const currentSlide = slides[currentIdx];

  useEffect(() => {
    if (!currentSlide) return;

    if (!isProjectorMode && (currentIdx > 0 || Boolean(onlyBlockParam))) {
      const targetTrack = currentSlide.musicKey || (currentSlide.moment === 2 ? 'melhores' : 'lendarios');
      galaAudio.playTrack(targetTrack);
      setMusicActive(galaAudio.isMusicPlaying());
    }

    const isStudentSlide =
      currentSlide.type === 'student_lendario' ||
      currentSlide.type === 'student_melhor' ||
      currentSlide.type === 'student_redacao' ||
      currentSlide.type === 'student_adventure' ||
      currentSlide.type === 'student_superacao';
    setRevealed(!(isStudentSlide && suspenseEnabled));
  }, [currentIdx, currentSlide?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const goNext = useCallback(() => {
    if (!currentSlide) return;
    const isStudentSlide =
      currentSlide.type === 'student_lendario' ||
      currentSlide.type === 'student_melhor' ||
      currentSlide.type === 'student_redacao' ||
      currentSlide.type === 'student_adventure' ||
      currentSlide.type === 'student_superacao';
    if (isStudentSlide && !revealed) {
      setRevealed(true);
      return;
    }
    if (currentIdx < slides.length - 1) {
      setCurrentIdx(i => i + 1);
    } else if (currentIdx === slides.length - 1) {
      galaAudio.fadeOutMusic();
      setMusicActive(false);
    }
  }, [currentSlide, revealed, currentIdx, slides.length]);

  const goPrev = useCallback(() => {
    if (currentIdx > 0) {
      setCurrentIdx(i => i - 1);
    }
  }, [currentIdx]);

  const skipNextSlide = useCallback(() => {
    if (currentIdx + 2 < slides.length) {
      setCurrentIdx(i => Math.min(slides.length - 1, i + 2));
    }
  }, [currentIdx, slides.length]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted(prev => {
      const next = !prev;
      galaAudio.setMuted(next);
      return next;
    });
  }, []);

  const galaSyncChannelRef = useRef<BroadcastChannel | null>(null);
  const applyingRemoteSyncRef = useRef(false);
  const lastSyncSigRef = useRef('');
  const latestSyncStateRef = useRef({ currentIdx: 0, revealed: true, suspenseEnabled: true });
  latestSyncStateRef.current = { currentIdx, revealed, suspenseEnabled };
  const [projectorConnected, setProjectorConnected] = useState(false);
  const [projectorFullscreenPrompt, setProjectorFullscreenPrompt] = useState(false);
  const projectorWinRef = useRef<Window | null>(null);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('math_mastery_gala_sync');
    galaSyncChannelRef.current = ch;

    ch.onmessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'request_sync' && !isProjectorMode) {
        setProjectorConnected(true);
        const st = latestSyncStateRef.current;
        ch.postMessage({ type: 'sync', ...st });
      } else if (msg.type === 'projector_bye' && !isProjectorMode) {
        setProjectorConnected(false);
      } else if (msg.type === 'close_projector' && isProjectorMode) {
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
        window.close();
      } else if (msg.type === 'sync') {
        const st = latestSyncStateRef.current;
        if (
          msg.currentIdx === st.currentIdx &&
          msg.revealed === st.revealed &&
          msg.suspenseEnabled === st.suspenseEnabled
        ) {
          return;
        }
        applyingRemoteSyncRef.current = true;
        lastSyncSigRef.current = `${msg.currentIdx}|${msg.revealed}|${msg.suspenseEnabled}`;
        if (typeof msg.suspenseEnabled === 'boolean') setSuspenseEnabled(msg.suspenseEnabled);
        if (typeof msg.currentIdx === 'number') setCurrentIdx(msg.currentIdx);
        if (typeof msg.revealed === 'boolean') setRevealed(msg.revealed);
        window.setTimeout(() => { applyingRemoteSyncRef.current = false; }, 40);
      }
    };

    if (isProjectorMode) {
      ch.postMessage({ type: 'request_sync' });
      const onUnload = () => ch.postMessage({ type: 'projector_bye' });
      window.addEventListener('beforeunload', onUnload);
      // Tenta entrar automaticamente em tela cheia no monitor/projetor secundário
      window.setTimeout(() => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {
            setProjectorFullscreenPrompt(true);
          });
        }
      }, 250);
      return () => {
        window.removeEventListener('beforeunload', onUnload);
        ch.postMessage({ type: 'projector_bye' });
        ch.close();
        galaSyncChannelRef.current = null;
      };
    }

    const closeProjOnExit = () => {
      ch.postMessage({ type: 'close_projector' });
      try { projectorWinRef.current?.close(); } catch {}
    };
    window.addEventListener('beforeunload', closeProjOnExit);

    return () => {
      window.removeEventListener('beforeunload', closeProjOnExit);
      closeProjOnExit();
      ch.close();
      galaSyncChannelRef.current = null;
    };
  }, [isProjectorMode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const sig = `${currentIdx}|${revealed}|${suspenseEnabled}`;
    if (applyingRemoteSyncRef.current || !galaSyncChannelRef.current || sig === lastSyncSigRef.current) return;
    lastSyncSigRef.current = sig;
    galaSyncChannelRef.current.postMessage({
      type: 'sync',
      currentIdx,
      revealed,
      suspenseEnabled,
    });
  }, [currentIdx, revealed, suspenseEnabled]);

  const openProjectorOnSecondScreen = useCallback(async () => {
    const blockQuery = onlyBlockParam ? `&block=${encodeURIComponent(onlyBlockParam)}` : '';
    const projUrl = `${window.location.origin}${window.location.pathname}?projector=1${blockQuery}`;
    let left = window.screen.availWidth || 1280;
    let top = 0;
    let width = window.screen.availWidth || 1280;
    let height = window.screen.availHeight || 720;

    try {
      const winAny = window as any;
      if (typeof winAny.getScreenDetails === 'function') {
        const details = await winAny.getScreenDetails();
        const screens: any[] = details?.screens || [];
        const secondary = screens.find((s: any) => !s.isPrimary) || screens[0];
        if (secondary) {
          left = secondary.availLeft ?? secondary.left ?? left;
          top = secondary.availTop ?? secondary.top ?? 0;
          width = secondary.availWidth ?? secondary.width ?? width;
          height = secondary.availHeight ?? secondary.height ?? height;
        }
      }
    } catch {
      // Fallback para extensão lateral padrão caso a permissão de telas não seja concedida
    }

    const features = `popup=yes,left=${left},top=${top},width=${width},height=${height},menubar=no,toolbar=no,location=no,status=no`;
    const win = window.open(projUrl, 'GalaProjectorWindow', features);
    if (win) {
      projectorWinRef.current = win;
      setProjectorConnected(true);
      try {
        win.moveTo(left, top);
        win.resizeTo(width, height);
      } catch {}
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showNavigator && e.key === 'Escape') {
        setShowNavigator(false);
        return;
      }
      // Suporte completo para passador de slides (PageDown/PageUp) e teclado
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (!isProjectorMode && e.key.toLowerCase() === 'm') {
        toggleMute();
      } else if (!isProjectorMode && e.key.toLowerCase() === 's') {
        setSuspenseEnabled(v => !v);
      } else if (!isProjectorMode && e.key.toLowerCase() === 'g') {
        setShowNavigator(v => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, toggleFullscreen, toggleMute, showNavigator]);

  const bumpHud = useCallback(() => {
    setShowHud(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setShowHud(false), 3200);
  }, []);

  useEffect(() => {
    bumpHud();
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, [bumpHud]);

  const [navSearch, setNavSearch] = useState('');
  const [selectedNavSectionIdx, setSelectedNavSectionIdx] = useState<number | null>(null);

  const sectionMarkers = useMemo(() => {
    const raw: { label: string; index: number }[] = [];
    slides.forEach((s, idx) => {
      if (s.type === 'intro_school') raw.push({ label: 'Abertura', index: idx });
      else if (s.type === 'intro_lendarios') raw.push({ label: 'Momento 1: Os Lendários', index: idx });
      else if (s.type === 'class_title_lendarios') raw.push({ label: `Lendários — ${s.className}`, index: idx });
      else if (s.type === 'top_ranking_title') raw.push({ label: 'Top Ranking Geral', index: idx });
      else if (s.type === 'special_medal_title') raw.push({ label: 'Medalha Especial', index: idx });
      else if (s.type === 'intro_melhores') raw.push({ label: s.sectionTitle || 'Melhores do Ano', index: idx });
      else if (s.type === 'class_title_melhores') raw.push({ label: `Destaques — ${s.className}`, index: idx });
      else if (s.type === 'intro_redacao') raw.push({ label: s.sectionTitle || 'Concurso de Redação', index: idx });
      else if (s.type === 'class_title_redacao') raw.push({ label: `Redação — ${s.className}`, index: idx });
      else if (s.type === 'intro_adventure') raw.push({ label: s.sectionTitle || 'Adventure School', index: idx });
      else if (s.type === 'class_title_adventure') raw.push({ label: `Adventure — ${s.className}`, index: idx });
      else if (s.type === 'intro_superacao') raw.push({ label: s.sectionTitle || 'Superação', index: idx });
      else if (s.type === 'class_title_superacao') raw.push({ label: `Superação — ${s.className}`, index: idx });
      else if (s.type === 'closing_thanks') raw.push({ label: 'Encerramento', index: idx });
    });
    return raw.map((m, pos) => ({
      ...m,
      endIndex: pos + 1 < raw.length ? raw[pos + 1].index - 1 : slides.length - 1,
    }));
  }, [slides]);

  const getSlideNavInfo = (s: GalaSlide, idx: number): { title: string; subtitle: string; searchText: string } => {
    if (s.student) {
      const sub = [s.className || s.student.className, s.student.medalLabel].filter(Boolean).join(' • ');
      return {
        title: s.student.name,
        subtitle: sub,
        searchText: `${s.student.name} ${sub}`.toLowerCase(),
      };
    }
    if (s.type === 'award_grid_summary') {
      const names = (s.gridStudents || []).map(st => st.name).join(', ');
      return {
        title: `Mural (${(s.gridStudents || []).length} alunos)`,
        subtitle: `${s.className || ''} ${names ? `• ${names}` : ''}`.trim(),
        searchText: `${s.className || ''} ${names}`.toLowerCase(),
      };
    }
    const title = s.sectionTitle || s.className || s.subtitle || `Slide ${idx + 1}`;
    const sub = s.className && s.sectionTitle ? s.className : (s.subtitle || '');
    return {
      title,
      subtitle: sub,
      searchText: `${title} ${sub}`.toLowerCase(),
    };
  };

  useEffect(() => {
    if (showNavigator) {
      const activeSection = sectionMarkers.find(m => currentIdx >= m.index && currentIdx <= m.endIndex);
      setSelectedNavSectionIdx(activeSection ? activeSection.index : (sectionMarkers[0]?.index ?? null));
      setNavSearch('');
    }
  }, [showNavigator, currentIdx, sectionMarkers]);

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: '#050505', color: '#EFBD39', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: 'Montserrat, sans-serif' }}>
        <Trophy size={48} />
        <p style={{ marginTop: '1rem', fontSize: '1rem', letterSpacing: '0.18em' }}>CARREGANDO APRESENTAÇÃO...</p>
      </div>
    );
  }

  if (!currentSlide) {
    return (
      <div style={{ minHeight: '100vh', background: '#050505', color: 'white', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', padding: '2rem', textAlign: 'center' }}>
        <Trophy size={48} color="#EFBD39" />
        <h2>Nenhum slide disponível</h2>
        <button onClick={() => navigate('/admin')} className="login-btn" style={{ padding: '0.75rem 1.5rem', background: '#EFBD39', color: '#000', fontWeight: 'bold' }}>
          Voltar ao Painel
        </button>
      </div>
    );
  }

  const isStageDark =
    currentSlide.type === 'intro_school' ||
    currentSlide.type === 'intro_lendarios';

  const isMelhoresDark =
    currentSlide.type === 'intro_melhores' ||
    currentSlide.type === 'class_title_melhores' ||
    currentSlide.type === 'student_melhor' ||
    currentSlide.type === 'intro_redacao' ||
    currentSlide.type === 'class_title_redacao' ||
    currentSlide.type === 'student_redacao' ||
    currentSlide.type === 'intro_adventure' ||
    currentSlide.type === 'class_title_adventure' ||
    currentSlide.type === 'student_adventure' ||
    currentSlide.type === 'intro_superacao' ||
    currentSlide.type === 'class_title_superacao' ||
    currentSlide.type === 'student_superacao' ||
    currentSlide.type === 'award_grid_summary' ||
    currentSlide.type === 'closing_title' ||
    currentSlide.type === 'closing_thanks';

  const isMoment2StudentSlide =
    currentSlide.type === 'student_melhor' ||
    currentSlide.type === 'student_redacao' ||
    currentSlide.type === 'student_adventure' ||
    currentSlide.type === 'student_superacao';

  const isMoment2ClassSlide =
    currentSlide.type === 'class_title_melhores' ||
    currentSlide.type === 'class_title_redacao' ||
    currentSlide.type === 'class_title_adventure' ||
    currentSlide.type === 'class_title_superacao';

  const isMoment2IntroSlide =
    currentSlide.type === 'intro_melhores' ||
    currentSlide.type === 'intro_redacao' ||
    currentSlide.type === 'intro_adventure' ||
    currentSlide.type === 'intro_superacao';

  const isLightMoment1 = !isStageDark && !isMelhoresDark;

  const activeClassColor = currentSlide.classColor || '#00449E';

  const isMoment1ContentSlide =
    currentSlide.type === 'student_lendario' ||
    currentSlide.type === 'class_highlights' ||
    currentSlide.type === 'top_ranking_summary' ||
    currentSlide.type === 'special_medal_list';

  return (
    <div
      onMouseMove={bumpHud}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        if (!showNavigator) goNext();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        overflow: 'hidden',
        userSelect: 'none',
        cursor: isProjectorMode ? 'none' : (showHud ? 'default' : 'none'),
        fontFamily: 'Montserrat, sans-serif',
        background: isStageDark
          ? '#070503'
          : isMelhoresDark
          ? '#0b0b0c'
          : '#ffffff',
        color: isLightMoment1 ? '#2B2B2B' : '#FFFFFF',
      }}
    >
      {/* FUNDOS EXATOS DO POWERPOINT (VÍDEO DE LUZES EM LOOP NA CAMADA DE TRÁS + ARTE COM TRANSPARÊNCIA ACIMA) */}
      {/* Na tela do operador, pausa a decodificação de vídeo quando a 2ª tela está aberta para evitar lentidão */}
      {isStageDark && (
        <>
          {(isProjectorMode || !projectorConnected) && (
            <video
              src="/gala/intro-lights.mp4"
              autoPlay
              loop
              muted
              playsInline
              style={{
                position: 'fixed',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                zIndex: 0,
                pointerEvents: 'none',
              }}
            />
          )}
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundImage: 'url(/gala/image2.jpg)',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              opacity: 0.72,
              zIndex: 0,
              pointerEvents: 'none',
            }}
          />
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundImage: 'url(/gala/image4.png)',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              opacity: 0.18,
              mixBlendMode: 'screen',
              zIndex: 0,
              pointerEvents: 'none',
            }}
          />
        </>
      )}

      {isMelhoresDark && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundImage: 'url(/gala/image1.png)',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            zIndex: 0,
          }}
        />
      )}

      {isLightMoment1 && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background:
              isMoment1ContentSlide
                ? 'url(/gala/image15.png) center/cover no-repeat, #ffffff'
                : `linear-gradient(90deg, ${activeClassColor} 0%, ${activeClassColor} 18%, #f6f6ac 66%, #ffffff 100%)`,
            transition: 'background 1.1s ease',
            zIndex: 0,
          }}
        />
      )}

      {/* CAMADA PERSISTENTE MORPH ("TRANSFORMAR") — ONDA + FITA + BRASÃO + TURMA DESLIZANDO SUAVEMENTE ENTRE SLIDES */}
      {(currentSlide.type === 'class_title_lendarios' || isMoment1ContentSlide) && (
        <>
          <LeftColoredWave color={activeClassColor} visible={isMoment1ContentSlide} />
          <div style={{ animation: 'galaFadeIn 0.85s ease-out both' }}>
            <LeftRibbonWithShadow centered={currentSlide.type === 'class_title_lendarios'} showShadow={isMoment1ContentSlide} />
          </div>
          {(currentSlide.type === 'class_title_lendarios' || currentSlide.type === 'student_lendario' || currentSlide.type === 'class_highlights') && (
            <>
              <div
                style={{
                  position: 'fixed',
                  left: currentSlide.type === 'class_title_lendarios' ? 'calc(50vw - 15vh)' : '6.5vh',
                  top: currentSlide.type === 'class_title_lendarios' ? '50%' : '43%',
                  transform: 'translateY(-50%)',
                  width: '30vh',
                  zIndex: 4,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  pointerEvents: 'none',
                  animation: 'galaZoomIn 0.9s cubic-bezier(0.22, 1, 0.36, 1) 0.25s both',
                  transition: 'left 1.25s cubic-bezier(0.22, 1, 0.36, 1), top 1.25s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              >
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <GoldenMedalTail />
                  <img
                    src={getClassCrestSrc(currentSlide.className)}
                    alt=""
                    style={{
                      position: 'relative',
                      zIndex: 1,
                      width: currentSlide.type === 'class_title_lendarios' ? 'clamp(190px, 31vh, 310px)' : 'clamp(150px, 28vh, 260px)',
                      height: 'auto',
                      filter: 'drop-shadow(0 10px 24px rgba(0,0,0,0.4))',
                      transition: 'width 1.25s cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  />
                </div>
              </div>
              <div
                style={{
                  position: 'fixed',
                  left: currentSlide.type === 'class_title_lendarios' ? '10vw' : '2vh',
                  top: currentSlide.type === 'class_title_lendarios' ? '50%' : '81%',
                  transform: 'translateY(-50%)',
                  width: currentSlide.type === 'class_title_lendarios' ? '26vw' : '33vh',
                  zIndex: 4,
                  textAlign: 'center',
                  fontFamily: CLASS_FONT,
                  fontSize: currentSlide.type === 'class_title_lendarios' ? 'clamp(2.4rem, 4.4vw, 3.8rem)' : 'clamp(1.6rem, 4.2vh, 2.7rem)',
                  color: '#F7E99C',
                  textShadow: '0 2px 4px rgba(0,0,0,0.95), 0 4px 14px rgba(0,0,0,0.88), 0 0 22px rgba(0,0,0,0.72)',
                  pointerEvents: 'none',
                  animation: 'galaFadeIn 0.85s ease-out 0.6s both',
                  transition: 'all 1.25s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              >
                {currentSlide.className}
              </div>
            </>
          )}
        </>
      )}

      {(isMoment2ClassSlide || isMoment2StudentSlide) && (
        <>
          <LeftColoredWave color="#050506" visible={isMoment2StudentSlide} />
          <div style={{ animation: 'galaFadeIn 0.85s ease-out both' }}>
            <LeftRibbonWithShadow centered={isMoment2ClassSlide} showShadow={isMoment2StudentSlide} />
          </div>
          <div
            style={{
              position: 'fixed',
              left: isMoment2ClassSlide ? 'calc(50vw - 15vh)' : '6.5vh',
              top: isMoment2ClassSlide ? '44%' : '43%',
              transform: 'translateY(-50%)',
              width: '30vh',
              zIndex: 4,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              pointerEvents: 'none',
              animation: 'galaZoomIn 0.9s cubic-bezier(0.22, 1, 0.36, 1) 0.25s both',
              transition: 'left 1.25s cubic-bezier(0.22, 1, 0.36, 1), top 1.25s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <GoldenMedalTail />
              <img
                src="/gala/image13.png"
                alt=""
                style={{
                  position: 'relative',
                  zIndex: 1,
                  width: isMoment2ClassSlide ? 'clamp(190px, 30vh, 300px)' : 'clamp(150px, 26vh, 240px)',
                  height: 'auto',
                  filter: 'drop-shadow(0 10px 24px rgba(0,0,0,0.5))',
                  transition: 'width 1.25s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />
              <div style={{ position: 'absolute', top: '40%', zIndex: 2, transform: 'translateY(-50%)', maxWidth: '140px', fontSize: isMoment2ClassSlide ? 'clamp(0.9rem, 1.35vw, 1.25rem)' : 'clamp(0.74rem, 1.05vw, 0.95rem)', fontWeight: 700, color: '#996600', lineHeight: 1.18, textTransform: 'uppercase' }}>
                {currentSlide.sectionTitle || config.melhoresTitle || 'Melhores do Ano'}
              </div>
            </div>
          </div>
          <div
            style={{
              position: 'fixed',
              left: isMoment2ClassSlide ? 'calc(50vw - 16.5vh)' : '2vh',
              top: isMoment2ClassSlide ? '76%' : '81%',
              transform: 'translateY(-50%)',
              width: '33vh',
              zIndex: 4,
              textAlign: 'center',
              fontFamily: CLASS_FONT,
              fontSize: isMoment2ClassSlide ? 'clamp(2.1rem, 3.6vw, 3.1rem)' : 'clamp(1.6rem, 4.2vh, 2.7rem)',
              color: '#F7E99C',
              textShadow: '0 2px 4px rgba(0,0,0,0.96), 0 4px 14px rgba(0,0,0,0.92), 0 0 24px rgba(0,0,0,0.78)',
              WebkitTextStroke: '0.6px rgba(10,10,14,0.65)',
              pointerEvents: 'none',
              animation: 'galaFadeIn 0.85s ease-out 0.6s both',
              transition: 'all 1.25s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {currentSlide.className}
          </div>
        </>
      )}

      {/* CONTEÚDO DO SLIDE */}
      <div
        key={currentSlide.id}
        style={{
          position: 'relative',
          zIndex: 3,
          width: '100%',
          height: '100%',
        }}
      >
        {/* SLIDE 1: LOGO + ARTIGO + NOME DA INSTITUIÇÃO + APRESENTA */}
        {currentSlide.type === 'intro_school' && (() => {
          const sName = currentSlide.schoolName || 'Colégio Adventista de Ibiúna';
          const art = config.schoolArticle !== undefined
            ? config.schoolArticle
            : (/^(colégio|colegio|instituto|centro|liceu)/i.test(sName.trim()) ? 'O' : 'A');
          const fullTitle = art ? `${art} ${sName}` : sName;
          return (
            <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '4vw', textAlign: 'center', gap: '1.25rem' }}>
              <img
                src="/gala/logo-educacao-adventista.png"
                alt="Educação Adventista"
                style={{
                  width: 'clamp(90px, 10.5vw, 140px)',
                  height: 'auto',
                  filter: 'drop-shadow(0 6px 18px rgba(0,0,0,0.55))',
                  animation: 'galaFadeIn 1.2s ease-out both',
                }}
              />
              <h1
                style={{
                  margin: 0,
                  fontFamily: 'Montserrat, sans-serif',
                  fontSize: 'clamp(1.85rem, 3.8vw, 3.3rem)',
                  fontWeight: 600,
                  color: '#FFFFFF',
                  letterSpacing: '0.02em',
                  animation: 'galaFadeIn 1.2s ease-out 0.7s both',
                }}
              >
                {fullTitle}
              </h1>
              <p
                style={{
                  margin: 0,
                  fontFamily: 'Montserrat, sans-serif',
                  fontSize: 'clamp(1.2rem, 2.2vw, 1.9rem)',
                  fontWeight: 400,
                  color: '#E2E8F0',
                  animation: 'galaFadeIn 1.2s ease-out 1.4s both',
                }}
              >
                Apresenta
              </p>
            </div>
          );
        })()}

        {/* SLIDE 2: PROJETO MATH MASTERY -> OS LENDÁRIOS -> 4 BRASÕES (TIMING FIEL AO VIDEO 2) */}
        {currentSlide.type === 'intro_lendarios' && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '3rem 5vw', textAlign: 'center', gap: '0.5rem' }}>
            <div style={{ fontSize: 'clamp(0.95rem, 1.5vw, 1.25rem)', letterSpacing: '0.32em', color: '#EFBD39', fontWeight: 600, animation: 'galaFadeIn 1.0s ease-out 0.2s both' }}>
              PROJETO
            </div>
            <div style={{ fontSize: 'clamp(1.5rem, 2.8vw, 2.4rem)', letterSpacing: '0.16em', color: '#EFBD39', fontWeight: 700, animation: 'galaFadeIn 1.1s ease-out 0.7s both' }}>
              MATH MASTERY
            </div>
            <h1 style={{ margin: '0.7rem 0 1.4rem 0', fontSize: 'clamp(3rem, 6.8vw, 5.8rem)', fontWeight: 800, color: '#A97B34', letterSpacing: '0.06em', animation: 'galaZoomIn 1.35s cubic-bezier(0.22, 1, 0.36, 1) 1.9s both' }}>
              OS LENDÁRIOS
            </h1>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'clamp(1rem, 2.8vw, 2.4rem)', flexWrap: 'wrap' }}>
              {['/gala/image7.png', '/gala/image6.png', '/gala/image8.png', '/gala/image5.png'].map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt=""
                  style={{
                    width: 'clamp(80px, 10vw, 130px)',
                    height: 'auto',
                    filter: 'drop-shadow(0 8px 20px rgba(0,0,0,0.65))',
                    animation: `galaCrestFlip 1.0s cubic-bezier(0.22, 1, 0.36, 1) ${3.1 + i * 0.65}s both`,
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {/* SLIDE 3: TURMA (RENDERIZADA PELA CAMADA MORPH PERSISTENTE) */}
        {currentSlide.type === 'class_title_lendarios' && (
          <div style={{ width: '100%', height: '100%' }} />
        )}

        {/* SLIDE 4: ALUNO LENDÁRIO (TEXTOS CERIMONIAIS + MORPH NA ESQUERDA) */}
        {currentSlide.type === 'student_lendario' && currentSlide.student && (
          <div style={{ width: '100%', height: '100%', position: 'relative', display: 'flex', alignItems: 'center' }}>
            {/* Área Central/Direita (Fundo Branco) — 2 colunas flex para nunca sobrepor a foto em nenhuma resolução */}
            <div style={{ marginLeft: 'clamp(220px, 44vh, 48vh)', marginRight: '2.5vw', flex: 1, minWidth: 0, height: '100%', display: 'flex', alignItems: 'center', gap: 'clamp(1rem, 2.5vw, 2.5rem)' }}>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                {/* Parabéns! em Cinzel (sério/editorial) */}
                <div style={{ fontFamily: 'Cinzel, serif', fontSize: 'clamp(2.4rem, 4.8vw, 5.0rem)', color: '#2B2B2B', fontWeight: 500, letterSpacing: '0.02em', animation: 'galaFadeIn 0.95s ease-out 0.2s both' }}>
                  Parabéns!
                </div>

                {revealed ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.9rem', marginTop: '0.5rem', maxWidth: '100%' }}>
                    {/* Nome do Aluno em Great Vibes cursiva */}
                    <h2 style={{ margin: 0, fontFamily: '"Great Vibes", cursive', fontSize: 'clamp(2.1rem, 4.2vw, 4.5rem)', fontWeight: 400, color: '#2B2B2B', lineHeight: 1.15, animation: 'galaFadeIn 1.05s ease-out 0.75s both', maxWidth: '100%' }}>
                      {currentSlide.student.name}
                    </h2>

                    <div style={{ fontSize: 'clamp(1.15rem, 1.9vw, 1.85rem)', color: '#A97B34', fontWeight: 600, letterSpacing: '0.05em', marginTop: '0.2rem', animation: 'galaFadeIn 0.95s ease-out 1.45s both' }}>
                      {config.categoryTexts?.lendarios?.subtitle?.trim() || DEFAULT_GALA_CATEGORY_TEXTS.lendarios.subtitle}
                    </div>

                    <p style={{ margin: 0, fontSize: 'clamp(0.95rem, 1.35vw, 1.3rem)', color: '#64748b', fontWeight: 500, lineHeight: 1.5, maxWidth: '640px', animation: 'galaFadeIn 0.95s ease-out 2.1s both' }}>
                      {config.categoryTexts?.lendarios?.body?.trim() || DEFAULT_GALA_CATEGORY_TEXTS.lendarios.body}
                    </p>

                    <div style={{ marginTop: '0.5rem', fontSize: 'clamp(2.0rem, 3.6vw, 3.4rem)', fontWeight: 800, color: '#1e293b', animation: 'galaZoomIn 0.9s cubic-bezier(0.22, 1, 0.36, 1) 2.85s both' }}>
                      {formatXpPtBr(currentSlide.student.xp)} XP
                    </div>
                  </div>
                ) : (
                  <div style={{ marginTop: '1.5rem', color: '#A97B34', fontSize: '1.25rem', fontWeight: 500, letterSpacing: '0.08em' }}>
                    Aguardando revelação...
                  </div>
                )}
              </div>

              {/* Foto em coluna dedicada à direita para nunca colidir com os textos */}
              {revealed && (
                <div style={{ flexShrink: 0, alignSelf: 'flex-start', paddingTop: '5vh', animation: 'galaFadeIn 1.0s ease-out 0.75s both' }}>
                  <img
                    src={currentSlide.student.photoUrl}
                    alt={currentSlide.student.name}
                    onError={e => { e.currentTarget.src = createInitialsAvatarSvg(currentSlide.student!.name); }}
                    style={{
                      width: 'clamp(130px, 15vw, 225px)',
                      height: 'clamp(160px, 18.5vw, 270px)',
                      objectFit: 'cover',
                      objectPosition: '50% 15%',
                      borderRadius: '4px',
                      boxShadow: '0 10px 28px rgba(0,0,0,0.18)',
                      border: '3px solid #ffffff',
                      background: '#1e293b',
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* DESTAQUES DA TURMA (SLIDE 15 — ENTRADA SEQUENCIAL 1º, 2º, 3º LUGAR + XP) */}
        {currentSlide.type === 'class_highlights' && currentSlide.topStudents && (
          <div style={{ width: '100%', height: '100%', position: 'relative', display: 'flex', alignItems: 'center' }}>
            <div style={{ marginLeft: '48vh', marginRight: '4vw', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.8rem' }}>
              <div style={{ textAlign: 'center', animation: 'galaFadeIn 0.9s ease-out 0.2s both' }}>
                <h2 style={{ margin: 0, fontFamily: 'Cinzel, serif', fontSize: 'clamp(2.4rem, 4.4vw, 3.6rem)', fontWeight: 700, color: '#2B2B2B', letterSpacing: '0.06em' }}>
                  DESTAQUES
                </h2>
                <div style={{ fontSize: 'clamp(1.1rem, 1.7vw, 1.45rem)', color: '#A97B34', fontWeight: 600 }}>
                  Melhor desempenho
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, currentSlide.topStudents.length)}, minmax(175px, 240px))`, gap: '1.5rem', justifyContent: 'center', width: '100%' }}>
                {currentSlide.topStudents.map((st, idx) => (
                  <div
                    key={st.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '0.65rem',
                      textAlign: 'center',
                      background: 'rgba(255,255,255,0.9)',
                      padding: '1rem',
                      borderRadius: '10px',
                      border: idx === 0 ? '2px solid #A97B34' : '1px solid #e2e8f0',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                      animation: `galaFadeIn 0.95s ease-out ${0.85 + idx * 1.15}s both`,
                    }}
                  >
                    <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#A97B34', letterSpacing: '0.1em' }}>
                      {idx + 1}º LUGAR
                    </div>
                    <img
                      src={st.photoUrl}
                      alt={st.name}
                      onError={e => { e.currentTarget.src = createInitialsAvatarSvg(st.name); }}
                      style={{ width: '140px', height: '172px', borderRadius: '4px', objectFit: 'cover', objectPosition: '50% 15%', border: '2px solid #EFBD39', background: '#1e293b' }}
                    />
                    <div style={{ fontFamily: '"Great Vibes", cursive', fontSize: '1.5rem', color: '#2B2B2B', lineHeight: 1.15 }}>
                      {st.name}
                    </div>
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#996600', animation: `galaZoomIn 0.75s ease-out ${1.45 + idx * 1.15}s both` }}>
                      {formatXpPtBr(st.xp)} XP
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TOP RANKING TÍTULO */}
        {currentSlide.type === 'top_ranking_title' && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 10vw', textAlign: 'center', gap: '0.8rem', animation: 'galaMorphIn 0.7s ease-out both' }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(3rem, 6.5vw, 5.4rem)', fontWeight: 800, color: '#2B2B2B', letterSpacing: '0.1em' }}>
              TOP RANKING
            </h1>
            <div style={{ fontSize: 'clamp(1.4rem, 2.8vw, 2.3rem)', fontWeight: 700, color: '#A97B34', letterSpacing: '0.2em' }}>
              {currentSlide.subtitle}
            </div>
          </div>
        )}

        {/* TOP RANKING RESUMO (OS MELHORES DE CADA TURMA) */}
        {currentSlide.type === 'top_ranking_summary' && currentSlide.classTops && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2rem 4vw 2rem 48vh', gap: '1.25rem' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '0.95rem', letterSpacing: '0.28em', color: '#A97B34', fontWeight: 700 }}>
                TOP RANKING • {currentSlide.subtitle}
              </div>
              <h2 style={{ margin: '0.2rem 0 0 0', fontSize: 'clamp(1.8rem, 3.2vw, 2.7rem)', fontWeight: 800, color: '#2B2B2B' }}>
                OS MELHORES DE CADA TURMA
              </h2>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.9rem', width: '100%' }}>
              {currentSlide.classTops.map(ct => (
                <div key={ct.classId} style={{ padding: '0.9rem', borderRadius: '10px', border: '1px solid rgba(169,123,52,0.45)', background: 'rgba(255,255,255,0.9)', boxShadow: '0 6px 20px rgba(0,0,0,0.06)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <div style={{ textAlign: 'center', fontWeight: 800, color: '#996600', fontSize: '1.02rem', borderBottom: '1px solid rgba(169,123,52,0.25)', paddingBottom: '0.35rem' }}>
                    {ct.className}
                  </div>
                  {ct.topStudents.map((st, idx) => (
                    <div key={st.id} style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                      <img
                        src={st.photoUrl}
                        alt={st.name}
                        onError={e => { e.currentTarget.src = createInitialsAvatarSvg(st.name); }}
                        style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover', objectPosition: '50% 15%', border: '1px solid #A97B34', background: '#1e293b' }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#2B2B2B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {idx + 1}º {st.name}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#996600', fontWeight: 700 }}>
                          {formatXpPtBr(st.xp)} XP
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MEDALHA ESPECIAL TÍTULO */}
        {currentSlide.type === 'special_medal_title' && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 10vw', textAlign: 'center', gap: '1rem', animation: 'galaMorphIn 0.7s ease-out both' }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(2.8rem, 6vw, 5rem)', fontWeight: 800, color: '#2B2B2B', letterSpacing: '0.08em' }}>
              MEDALHA ESPECIAL
            </h1>
          </div>
        )}

        {/* MEDALHA ESPECIAL LISTA */}
        {currentSlide.type === 'special_medal_list' && currentSlide.specialMedals && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2rem 4vw 2rem 48vh', gap: '1.5rem' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '0.95rem', letterSpacing: '0.28em', color: '#A97B34', fontWeight: 700 }}>MEDALHA ESPECIAL</div>
              <h2 style={{ margin: '0.2rem 0 0 0', fontSize: 'clamp(2rem, 3.8vw, 3.2rem)', fontWeight: 800, color: '#2B2B2B' }}>
                SEMPRE NO TOPO
              </h2>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.9rem', width: '100%' }}>
              {currentSlide.specialMedals.map(item => (
                <div key={item.id} style={{ padding: '0.95rem', borderRadius: '10px', border: '1px solid rgba(169,123,52,0.5)', background: 'rgba(255,255,255,0.92)', display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                  {item.photoUrl ? (
                    <img
                      src={item.photoUrl}
                      alt={item.name}
                      onError={e => { e.currentTarget.src = createInitialsAvatarSvg(item.name); }}
                      style={{ width: '50px', height: '50px', borderRadius: '50%', objectFit: 'cover', objectPosition: '50% 15%', border: '2px solid #A97B34' }}
                    />
                  ) : (
                    <div style={{ width: '50px', height: '50px', borderRadius: '50%', border: '2px solid #A97B34', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fbf7e3' }}>
                      <Award size={24} color="#A97B34" />
                    </div>
                  )}
                  <div>
                    <div style={{ fontFamily: 'Cinzel, serif', fontWeight: 700, fontSize: '1rem', color: '#2B2B2B' }}>{item.name}</div>
                    {item.subtitle && <div style={{ fontSize: '0.8rem', color: '#A97B34', fontWeight: 600 }}>{item.subtitle}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* INTRO MOMENTO 2 / REDAÇÃO / ADVENTURE SCHOOL */}
        {isMoment2IntroSlide && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '0 6vw', gap: '1rem', animation: 'galaFadeIn 0.8s ease-out both' }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(2.8rem, 6.4vw, 5.4rem)', fontWeight: 800, color: '#A97B34', letterSpacing: '0.08em', lineHeight: 1.12, textTransform: 'uppercase' }}>
              {currentSlide.sectionTitle || config.melhoresTitle || 'Melhores do Ano'}
            </h1>
            {currentSlide.hasCertificate && (
              <div style={{ fontSize: 'clamp(1rem, 1.8vw, 1.45rem)', color: '#F7E99C', letterSpacing: '0.2em', fontWeight: 600 }}>
                MEDALHAS & CERTIFICADOS OFICIAIS
              </div>
            )}
          </div>
        )}

        {/* TÍTULO DE TURMA (MOMENTO 2 / REDAÇÃO / ADVENTURE — RENDERIZADO PELA CAMADA MORPH PERSISTENTE) */}
        {isMoment2ClassSlide && (
          <div style={{ width: '100%', height: '100%' }} />
        )}

        {/* ALUNO PREMIADO (MELHORES/DESTAQUES, CONCURSO DE REDAÇÃO, ADVENTURE SCHOOL, SUPERAÇÃO) */}
        {isMoment2StudentSlide && currentSlide.student && (
          <div style={{ width: '100%', height: '100%', position: 'relative', display: 'flex', alignItems: 'center' }}>
            {/* Área Central/Direita (Fundo Preto Texturizado) — 2 colunas flex para nunca sobrepor a foto em nenhuma resolução */}
            <div style={{ marginLeft: 'clamp(220px, 44vh, 48vh)', marginRight: '2.5vw', flex: 1, minWidth: 0, height: '100%', display: 'flex', alignItems: 'center', gap: 'clamp(1rem, 2.5vw, 2.5rem)' }}>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                {/* PARABÉNS! em Cinzel dourado claro */}
                <div style={{ fontFamily: 'Cinzel, serif', fontSize: 'clamp(2.4rem, 4.8vw, 5.0rem)', color: '#F7E99C', fontWeight: 600, letterSpacing: '0.03em', animation: 'galaFadeIn 0.6s ease-out both' }}>
                  PARABÉNS!
                </div>

                {revealed ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem', marginTop: '0.5rem', maxWidth: '100%' }}>
                    {/* Nome em Great Vibes cursiva branco */}
                    <h2 style={{ margin: 0, fontFamily: '"Great Vibes", cursive', fontSize: 'clamp(2.1rem, 4.2vw, 4.5rem)', fontWeight: 400, color: '#FFFFFF', lineHeight: 1.15, animation: 'galaFadeIn 0.7s ease-out 0.35s both', maxWidth: '100%' }}>
                      {currentSlide.student.name}
                    </h2>

                    {(() => {
                      const catKey: GalaCategoryTextKey =
                        currentSlide.type === 'student_redacao'
                          ? 'redacao'
                          : currentSlide.type === 'student_adventure'
                          ? 'adventure'
                          : currentSlide.type === 'student_superacao'
                          ? 'superacao'
                          : 'melhores';
                      const customSub = config.categoryTexts?.[catKey]?.subtitle?.trim();
                      const customBody = config.categoryTexts?.[catKey]?.body?.trim();
                      const def = DEFAULT_GALA_CATEGORY_TEXTS[catKey];
                      return (
                        <>
                          <div style={{ fontSize: 'clamp(1.15rem, 1.9vw, 1.85rem)', color: '#A97B34', fontWeight: 600, letterSpacing: '0.05em', marginTop: '0.15rem', animation: 'galaFadeIn 0.7s ease-out 0.75s both' }}>
                            {customSub || def.subtitle}
                          </div>

                          <p style={{ margin: 0, fontSize: 'clamp(0.95rem, 1.35vw, 1.3rem)', color: '#cbd5e1', fontWeight: 500, lineHeight: 1.5, maxWidth: '640px', animation: 'galaFadeIn 0.7s ease-out 1.05s both' }}>
                            {customBody || def.body}
                          </p>
                        </>
                      );
                    })()}

                    {/* Medalha Bronze / Prata / Ouro / Diamante + Certificado se Redação */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.45rem', marginTop: '0.4rem', animation: 'galaFadeIn 0.7s ease-out 1.45s both' }}>
                      <BestOfYearMedalBadge
                        medalLabel={currentSlide.student.medalLabel}
                        schoolName={config.schoolName}
                        medalTitle={currentSlide.sectionTitle || config.melhoresTitle || 'Melhores do Ano'}
                      />
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                        {currentSlide.hasCertificate && (
                          <div style={{ padding: '0.35rem 1rem', borderRadius: '999px', border: '1px solid rgba(250, 204, 21, 0.55)', background: 'rgba(234, 179, 8, 0.16)', color: '#fef08a', fontWeight: 700, fontSize: '0.9rem' }}>
                            📜 + Certificado Oficial
                          </div>
                        )}
                        {currentSlide.student.subject && (
                          <div style={{ padding: '0.35rem 1rem', borderRadius: '999px', border: '1px solid rgba(56, 189, 248, 0.55)', background: 'rgba(56, 189, 248, 0.16)', color: '#bae6fd', fontWeight: 700, fontSize: '0.92rem' }}>
                            Disciplina: {currentSlide.student.subject}
                          </div>
                        )}
                        {currentSlide.student.boletimAverage && (
                          <div style={{ padding: '0.35rem 1rem', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.25)', color: '#e2e8f0', fontWeight: 600, fontSize: '0.95rem' }}>
                            {currentSlide.type === 'student_redacao' ? 'Nota' : 'Média'}: {currentSlide.student.boletimAverage}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ marginTop: '1.5rem', color: '#A97B34', fontSize: '1.15rem', fontWeight: 500, letterSpacing: '0.08em' }}>
                    Aguardando revelação...
                  </div>
                )}
              </div>

              {/* Foto em coluna dedicada à direita para nunca colidir com os textos */}
              {revealed && (
                <div style={{ flexShrink: 0, alignSelf: 'flex-start', paddingTop: '5vh', animation: 'galaFadeIn 1.0s ease-out 0.75s both' }}>
                  <img
                    src={currentSlide.student.photoUrl}
                    alt={currentSlide.student.name}
                    onError={e => { e.currentTarget.src = createInitialsAvatarSvg(currentSlide.student!.name); }}
                    style={{
                      width: 'clamp(130px, 15vw, 225px)',
                      height: 'clamp(160px, 18.5vw, 270px)',
                      objectFit: 'cover',
                      objectPosition: '50% 15%',
                      borderRadius: '4px',
                      boxShadow: '0 10px 28px rgba(0,0,0,0.6)',
                      border: '2px solid #A97B34',
                      background: '#1e293b',
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* GRADE COMPACTA (TODOS OS PREMIADOS JUNTOS NA TELA, ESCALADA CONFORME QUANTIDADE) */}
        {currentSlide.type === 'award_grid_summary' && (() => {
          const list = currentSlide.gridStudents || [];
          const count = list.length;
          const isHero = count <= 4;
          const isMedium = count > 4 && count <= 8;
          const isStandard = count > 8 && count <= 15;
          const isFourRows = count > 15 && count <= 20;
          const cols =
            count <= 4 ? Math.max(1, count)
            : count <= 8 ? Math.min(4, count)
            : count <= 20 ? 5
            : count <= 24 ? 6
            : 7;
          const photoSizeCss = isHero
            ? '168px'
            : isMedium
            ? '128px'
            : isStandard
            ? 'clamp(82px, 11vh, 118px)'
            : isFourRows
            ? 'clamp(72px, 9.6vh, 110px)'
            : 'clamp(64px, 8.2vh, 92px)';
          const showMedalArt = count <= 12;
          const medalScale = isHero ? 0.92 : isMedium ? 0.78 : 0.68;
          const gapPx = isHero ? 22 : isMedium ? 16 : isFourRows ? 14 : 11;
          const topAnchored = count > 8;

          return (
            <div style={{
              width: '100%',
              height: '100vh',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: topAnchored ? 'flex-start' : 'center',
              padding: topAnchored ? '1.1rem 2.2rem 3.8rem' : '1.4rem 2.2rem 2.4rem',
              boxSizing: 'border-box',
              zIndex: 5,
            }}>
              <div style={{ textAlign: 'center', marginBottom: isHero ? '1.5rem' : isMedium ? '1.1rem' : '0.65rem', animation: 'galaFadeIn 0.6s ease-out both', flexShrink: 0 }}>
                <div style={{ fontFamily: 'Cinzel, serif', fontSize: isHero ? 'clamp(2.2rem, 3.8vw, 3.2rem)' : 'clamp(1.85rem, 3.1vw, 2.6rem)', fontWeight: 700, color: '#F7E99C', letterSpacing: '0.07em', textShadow: '0 4px 16px rgba(0,0,0,0.65)' }}>
                  {(currentSlide.sectionTitle || 'PREMIAÇÃO').toUpperCase()}
                </div>
                {currentSlide.gridTotalPages && currentSlide.gridTotalPages > 1 && (
                  <div style={{ fontSize: '0.88rem', color: '#D4AF37', fontWeight: 600, marginTop: '0.15rem' }}>
                    Parte {currentSlide.gridPageIndex} de {currentSlide.gridTotalPages}
                  </div>
                )}
              </div>

              <div
                style={{
                  width: '100%',
                  maxWidth: isHero ? `${Math.min(1380, count * 330)}px` : '1500px',
                  margin: topAnchored ? 'auto 0' : undefined,
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  alignItems: 'stretch',
                  gap: `${gapPx}px`,
                }}
              >
                {list.map((st, idx) => {
                  const medalLow = (st.medalLabel || '').toLowerCase();
                  const medalColor = medalLow.includes('diamante')
                    ? '#38bdf8'
                    : medalLow.includes('prata')
                    ? '#e2e8f0'
                    : medalLow.includes('bronze')
                    ? '#fb923c'
                    : '#facc15';
                  const shortName = formatFirstAndLastName(st.name);
                  return (
                    <div
                      key={st.id}
                      style={{
                        width: `calc((100% - ${(cols - 1) * gapPx}px) / ${cols})`,
                        boxSizing: 'border-box',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        textAlign: 'center',
                        padding: isHero ? '1.35rem 1rem' : isMedium ? '0.95rem 0.65rem' : isFourRows ? 'clamp(0.55rem, 1vh, 0.85rem) 0.55rem' : '0.6rem 0.45rem',
                        borderRadius: isHero ? '18px' : '14px',
                        background: 'linear-gradient(180deg, rgba(15, 23, 42, 0.86) 0%, rgba(10, 15, 28, 0.94) 100%)',
                        border: isHero ? `1.5px solid ${medalColor}99` : `1px solid ${medalColor}66`,
                        boxShadow: isHero ? `0 14px 36px rgba(0,0,0,0.55), 0 0 24px ${medalColor}22` : `0 8px 20px rgba(0,0,0,0.45), 0 0 12px ${medalColor}18`,
                        animation: `galaFadeIn 0.45s ease-out ${Math.min(0.8, idx * 0.03)}s both`,
                      }}
                    >
                      <img
                        src={st.photoUrl}
                        alt={shortName}
                        onError={e => { e.currentTarget.src = createInitialsAvatarSvg(st.name || 'Aluno'); }}
                        style={{
                          width: photoSizeCss,
                          height: photoSizeCss,
                          borderRadius: '50%',
                          objectFit: 'cover',
                          objectPosition: '50% 15%',
                          border: `${isHero ? 4 : 3}px solid ${medalColor}`,
                          boxShadow: `0 6px 20px rgba(0,0,0,0.5), 0 0 14px ${medalColor}44`,
                          marginBottom: isHero ? '0.75rem' : '0.45rem',
                        }}
                      />
                      <div style={{
                        fontFamily: isHero ? '"Great Vibes", cursive' : 'Montserrat, sans-serif',
                        fontWeight: isHero ? 400 : 700,
                        fontSize: isHero ? 'clamp(1.75rem, 2.3vw, 2.25rem)' : isMedium ? '1.1rem' : isStandard ? 'clamp(0.95rem, 1.15vw, 1.12rem)' : isFourRows ? 'clamp(0.88rem, 1.1vw, 1.05rem)' : '0.86rem',
                        color: '#FFFFFF',
                        lineHeight: 1.15,
                        whiteSpace: 'nowrap',
                        overflow: isHero ? 'visible' : 'hidden',
                        textOverflow: 'ellipsis',
                        paddingInline: isHero ? '0.35rem' : 0,
                        maxWidth: '100%',
                      }}>
                        {shortName}
                      </div>
                      <div style={{ fontSize: isHero ? '0.95rem' : isMedium ? '0.82rem' : isFourRows ? 'clamp(0.72rem, 0.85vw, 0.84rem)' : '0.72rem', color: '#cbd5e1', fontWeight: 600, marginTop: '0.18rem' }}>
                        {st.className}{st.subject ? ` • ${st.subject}` : ''}
                      </div>
                      {showMedalArt ? (
                        <div style={{ marginTop: isHero ? '0.45rem' : '0.25rem', transform: `scale(${medalScale})`, transformOrigin: 'top center', height: `${Math.round(120 * medalScale)}px` }}>
                          <BestOfYearMedalBadge
                            medalLabel={st.medalLabel}
                            schoolName={config.schoolName}
                            medalTitle={currentSlide.sectionTitle || 'Premiação'}
                          />
                        </div>
                      ) : (
                        <div style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          marginTop: '0.36rem',
                          padding: '0.2rem 0.62rem',
                          borderRadius: '999px',
                          border: `1px solid ${medalColor}88`,
                          background: `${medalColor}1f`,
                          color: medalColor,
                          fontSize: isFourRows ? 'clamp(0.72rem, 0.85vw, 0.82rem)' : '0.74rem',
                          fontWeight: 700,
                        }}>
                          <Award size={14} />
                          {(st.medalLabel || 'Ouro').replace('Medalha de ', '')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* ENCERRAMENTO */}
        {currentSlide.type === 'closing_title' && (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '0 6vw', animation: 'galaFadeIn 0.8s ease-out both' }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(3rem, 6.5vw, 5.5rem)', fontWeight: 800, color: '#A97B34', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              {currentSlide.sectionTitle || config.melhoresTitle || 'Melhores do Ano'}
            </h1>
          </div>
        )}

        {currentSlide.type === 'closing_thanks' && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: '1rem', padding: '0 6vw', animation: 'galaFadeIn 0.9s ease-out both' }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(2.4rem, 5.2vw, 4.4rem)', fontFamily: 'Cinzel, serif', fontWeight: 800, color: '#F7E99C', letterSpacing: '0.08em' }}>
              AGRADECEMOS A SUA PRESENÇA
            </h1>
            <div style={{ fontSize: '1.1rem', color: '#A97B34', letterSpacing: '0.2em', fontWeight: 600 }}>
              {config.schoolName} • {config.year}
            </div>
          </div>
        )}
      </div>

      {isProjectorMode && projectorFullscreenPrompt && !document.fullscreenElement && (
        <button
          type="button"
          onClick={() => {
            document.documentElement.requestFullscreen?.().catch(() => {});
            setProjectorFullscreenPrompt(false);
          }}
          style={{
            position: 'fixed',
            bottom: '18px',
            right: '18px',
            zIndex: 60,
            padding: '0.55rem 0.95rem',
            borderRadius: '10px',
            border: '1px solid rgba(250,204,21,0.65)',
            background: 'rgba(15,15,15,0.88)',
            color: '#F7E99C',
            fontWeight: 700,
            fontSize: '0.82rem',
            cursor: 'pointer',
          }}
        >
          Clique aqui (ou F) para Tela Cheia no Telão
        </button>
      )}

      {/* BARRA SUPERIOR DE CONTROLES (APENAS NA TELA DO OPERADOR — OCULTA NA 2ª TELA / TELÃO) */}
      {!isProjectorMode && (
      <div
        style={{
          position: 'fixed',
          top: '18px',
          left: '24px',
          right: '24px',
          zIndex: 20,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          opacity: showHud ? 1 : 0,
          transition: 'opacity 0.35s ease',
          pointerEvents: showHud ? 'auto' : 'none',
        }}
      >
        <button
          onClick={() => {
            galaSyncChannelRef.current?.postMessage({ type: 'close_projector' });
            try { projectorWinRef.current?.close(); } catch {}
            if (userData?.role !== 'student') {
              try { sessionStorage.setItem('admin_return_general_tab', 'gala'); } catch {}
              navigate('/admin');
            } else {
              navigate('/dashboard');
            }
          }}
          style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.5rem 0.9rem', borderRadius: '10px', border: '1px solid rgba(169,123,52,0.55)', background: 'rgba(15,15,15,0.82)', color: '#F7E99C', cursor: 'pointer', fontSize: '0.85rem' }}
        >
          <ArrowLeft size={16} /> Sair
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(15,15,15,0.82)', padding: '0.35rem 0.65rem', borderRadius: '12px', border: '1px solid rgba(169,123,52,0.45)' }}>
          <button
            onClick={openProjectorOnSecondScreen}
            title="Detectar projetor/TV conectada e abrir Telão Limpo em tela cheia na 2ª tela"
            style={{ background: projectorConnected ? 'rgba(34,197,94,0.2)' : 'rgba(56,189,248,0.18)', border: projectorConnected ? '1px solid rgba(34,197,94,0.55)' : '1px solid rgba(56,189,248,0.45)', color: projectorConnected ? '#86efac' : '#7dd3fc', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', fontWeight: 700, padding: '0.32rem 0.6rem', borderRadius: '8px' }}
          >
            <Monitor size={14} /> {projectorConnected ? '2ª Tela Ativa' : '2ª Tela'}
          </button>

          <button
            onClick={() => setShowNavigator(v => !v)}
            title="Navegar entre seções (G)"
            style={{ background: 'transparent', border: 'none', color: '#F7E99C', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.82rem', padding: '0.3rem 0.5rem' }}
          >
            <Grid size={15} /> {currentIdx + 1} / {slides.length}
          </button>

          <button
            onClick={() => setSuspenseEnabled(v => !v)}
            title="Alternar Modo Suspense (S)"
            style={{ background: suspenseEnabled ? 'rgba(239,189,57,0.2)' : 'transparent', border: 'none', color: suspenseEnabled ? '#EFBD39' : '#94a3b8', cursor: 'pointer', padding: '0.35rem 0.55rem', borderRadius: '8px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
          >
            <Eye size={15} /> Suspense {suspenseEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            onClick={() => {
              const playing = galaAudio.toggleMusic();
              setMusicActive(playing);
            }}
            title="Tocar / Pausar Música de Fundo"
            style={{ background: musicActive ? 'rgba(239,189,57,0.2)' : 'transparent', border: 'none', color: musicActive ? '#EFBD39' : '#94a3b8', cursor: 'pointer', padding: '0.35rem' }}
          >
            <Music size={16} />
          </button>

          <button onClick={toggleMute} title="Silenciar música (M)" style={{ background: 'transparent', border: 'none', color: muted ? '#ef4444' : '#F7E99C', cursor: 'pointer', padding: '0.35rem' }}>
            {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>

          <button onClick={toggleFullscreen} title="Tela Cheia (F)" style={{ background: 'transparent', border: 'none', color: '#F7E99C', cursor: 'pointer', padding: '0.35rem' }}>
            {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </div>
      </div>
      )}

      {/* CONTROLES INFERIORES + PRÉVIA DO PRÓXIMO SLIDE (OCULTOS NA 2ª TELA / TELÃO) */}
      {!isProjectorMode && (() => {
        const nextSlide = slides[currentIdx + 1];
        const canSkipNext = currentIdx + 2 < slides.length;
        const nextLabel = (() => {
          if (!nextSlide) return '';
          if (nextSlide.student) {
            const medal = nextSlide.student.medalLabel ? ` • ${nextSlide.student.medalLabel.replace('Medalha de ', '')}` : '';
            return `${nextSlide.student.name} (${nextSlide.className || ''}${medal})`;
          }
          if (nextSlide.type === 'intro_school') return 'Abertura da Escola';
          if (nextSlide.type === 'intro_lendarios') return 'Abertura — Os Lendários';
          if (nextSlide.type.startsWith('intro_')) return `Abertura — ${nextSlide.sectionTitle || 'Premiação'}`;
          if (nextSlide.type.startsWith('class_title_')) return `Título — ${nextSlide.className || ''}`;
          if (nextSlide.type === 'class_highlights') return `Destaques — ${nextSlide.className || ''}`;
          if (nextSlide.type === 'top_ranking_title' || nextSlide.type === 'top_ranking_summary') return 'Top Ranking';
          if (nextSlide.type === 'special_medal_title' || nextSlide.type === 'special_medal_list') return 'Medalha Especial';
          if (nextSlide.type === 'award_grid_summary') return `Grade — ${nextSlide.sectionTitle || 'Premiação'}`;
          if (nextSlide.type === 'closing_thanks' || nextSlide.type === 'closing_title') return 'Encerramento';
          return `Slide ${currentIdx + 2}`;
        })();

        return (
          <div
            onClick={e => e.stopPropagation()}
            style={{
              position: 'fixed',
              bottom: '18px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 20,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '0.45rem',
              opacity: showHud ? 1 : 0,
              transition: 'opacity 0.35s ease',
              pointerEvents: showHud ? 'auto' : 'none',
              maxWidth: '92vw',
            }}
          >
            {nextSlide && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0.32rem 0.78rem',
                  borderRadius: '999px',
                  border: '1px solid rgba(169,123,52,0.42)',
                  background: 'rgba(10,12,18,0.88)',
                  backdropFilter: 'blur(6px)',
                  color: '#e2e8f0',
                  fontSize: '0.78rem',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
                  maxWidth: '100%',
                }}
              >
                {nextSlide.student && (
                  <img
                    src={nextSlide.student.photoUrl}
                    alt={nextSlide.student.name}
                    onError={e => { e.currentTarget.src = createInitialsAvatarSvg(nextSlide.student?.name || 'Aluno'); }}
                    style={{ width: '24px', height: '24px', borderRadius: '50%', objectFit: 'cover', objectPosition: '50% 15%', border: '1.5px solid #EFBD39', flexShrink: 0 }}
                  />
                )}
                <span style={{ color: '#EFBD39', fontWeight: 700, flexShrink: 0 }}>Próximo:</span>
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {nextLabel}
                </span>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                onClick={goPrev}
                disabled={currentIdx === 0}
                style={{ padding: '0.55rem 0.9rem', borderRadius: '999px', border: '1px solid rgba(169,123,52,0.5)', background: 'rgba(15,15,15,0.82)', color: currentIdx === 0 ? '#666' : '#F7E99C', cursor: currentIdx === 0 ? 'default' : 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
              >
                <ChevronLeft size={18} /> Anterior
              </button>

              <button
                onClick={goNext}
                style={{ padding: '0.55rem 1.25rem', borderRadius: '999px', border: 'none', background: 'linear-gradient(135deg, #EFBD39, #A97B34)', color: '#000', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem', boxShadow: '0 4px 16px rgba(0,0,0,0.35)' }}
              >
                {!revealed ? 'Revelar Aluno' : currentIdx === slides.length - 1 ? 'Fim' : 'Próximo'} <ChevronRight size={18} />
              </button>

              <button
                onClick={skipNextSlide}
                disabled={!canSkipNext}
                title={nextSlide ? `Pular "${nextLabel}" e ir direto para o seguinte` : 'Não há próximo slide para pular'}
                style={{
                  padding: '0.55rem 0.95rem',
                  borderRadius: '999px',
                  border: canSkipNext ? '1px solid rgba(248,113,113,0.55)' : '1px solid rgba(100,116,139,0.3)',
                  background: canSkipNext ? 'rgba(127,29,29,0.55)' : 'rgba(15,15,15,0.6)',
                  color: canSkipNext ? '#fecaca' : '#64748b',
                  cursor: canSkipNext ? 'pointer' : 'default',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                }}
              >
                <SkipForward size={16} /> Pular próximo
              </button>
            </div>
          </div>
        );
      })()}

      {/* DRAWER NAVEGADOR DE SEÇÕES */}
      {!isProjectorMode && showNavigator && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.75)',
            backdropFilter: 'blur(6px)',
            zIndex: 30,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '2rem',
          }}
          onClick={() => setShowNavigator(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              maxWidth: '720px',
              width: '100%',
              maxHeight: '80vh',
              overflowY: 'auto',
              background: '#11100d',
              border: '1px solid rgba(239,189,57,0.45)',
              borderRadius: '16px',
              padding: '1.5rem',
              color: '#fff',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
              <h3 style={{ margin: 0, color: '#EFBD39' }}>Pular para Seção ou Slide da Cerimônia</h3>
              <button onClick={() => setShowNavigator(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <input
              type="text"
              value={navSearch}
              onChange={e => setNavSearch(e.target.value)}
              placeholder="Buscar aluno por nome ou turma para ir direto ao slide..."
              autoFocus
              style={{
                width: '100%',
                marginBottom: '0.9rem',
                padding: '0.6rem 0.85rem',
                borderRadius: '10px',
                border: '1px solid rgba(239,189,57,0.35)',
                background: 'rgba(255,255,255,0.06)',
                color: '#fff',
                fontSize: '0.88rem',
                outline: 'none',
              }}
            />
            {navSearch.trim() ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '52vh', overflowY: 'auto' }}>
                {slides
                  .map((s, idx) => ({ s, idx, info: getSlideNavInfo(s, idx) }))
                  .filter(item => item.info.searchText.includes(navSearch.trim().toLowerCase()))
                  .map(({ idx, info }) => (
                    <button
                      key={idx}
                      onClick={() => {
                        setCurrentIdx(idx);
                        setShowNavigator(false);
                      }}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.75rem',
                        padding: '0.6rem 0.85rem',
                        borderRadius: '9px',
                        border: currentIdx === idx ? '1px solid #EFBD39' : '1px solid rgba(255,255,255,0.1)',
                        background: currentIdx === idx ? 'rgba(239,189,57,0.2)' : 'rgba(255,255,255,0.04)',
                        color: '#fff',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.88rem', color: '#F7E99C' }}>{info.title}</div>
                        {info.subtitle && <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>{info.subtitle}</div>}
                      </div>
                      <span style={{ fontSize: '0.75rem', color: '#EFBD39', fontWeight: 600, flexShrink: 0 }}>Slide {idx + 1}</span>
                    </button>
                  ))}
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '0.6rem' }}>
                  {sectionMarkers.map(m => {
                    const isSelected = selectedNavSectionIdx === m.index;
                    const isCurrent = currentIdx >= m.index && currentIdx <= m.endIndex;
                    const count = m.endIndex - m.index + 1;
                    return (
                      <button
                        key={m.index}
                        onClick={() => {
                          if (count <= 1) {
                            setCurrentIdx(m.index);
                            setShowNavigator(false);
                          } else {
                            setSelectedNavSectionIdx(m.index);
                          }
                        }}
                        style={{
                          padding: '0.7rem 0.9rem',
                          borderRadius: '10px',
                          border: isSelected ? '1px solid #EFBD39' : isCurrent ? '1px solid rgba(239,189,57,0.5)' : '1px solid rgba(255,255,255,0.12)',
                          background: isSelected ? 'rgba(239,189,57,0.22)' : 'rgba(255,255,255,0.04)',
                          color: '#F7E99C',
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontSize: '0.86rem',
                          fontWeight: 600,
                        }}
                      >
                        <div>{m.label}</div>
                        <div style={{ fontSize: '0.72rem', color: '#A6A6A6' }}>
                          {count > 1 ? `Slides ${m.index + 1}–${m.endIndex + 1} (${count})` : `Slide ${m.index + 1}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {(() => {
                  const activeSec = sectionMarkers.find(m => m.index === selectedNavSectionIdx);
                  if (!activeSec || activeSec.endIndex <= activeSec.index) return null;
                  const sectionSlides = slides.slice(activeSec.index, activeSec.endIndex + 1);
                  return (
                    <div style={{ marginTop: '1rem', paddingTop: '0.9rem', borderTop: '1px solid rgba(239,189,57,0.25)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.55rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#EFBD39' }}>
                          Slides em: {activeSec.label}
                        </span>
                        <button
                          onClick={() => {
                            setCurrentIdx(activeSec.index);
                            setShowNavigator(false);
                          }}
                          style={{
                            padding: '0.35rem 0.7rem',
                            borderRadius: '8px',
                            border: '1px solid rgba(239,189,57,0.45)',
                            background: 'rgba(239,189,57,0.14)',
                            color: '#F7E99C',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Ir para início da seção (Slide {activeSec.index + 1})
                        </button>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.45rem', maxHeight: '32vh', overflowY: 'auto' }}>
                        {sectionSlides.map((s, offset) => {
                          const idx = activeSec.index + offset;
                          const info = getSlideNavInfo(s, idx);
                          return (
                            <button
                              key={idx}
                              onClick={() => {
                                setCurrentIdx(idx);
                                setShowNavigator(false);
                              }}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '0.5rem',
                                padding: '0.5rem 0.7rem',
                                borderRadius: '8px',
                                border: currentIdx === idx ? '1px solid #EFBD39' : '1px solid rgba(255,255,255,0.1)',
                                background: currentIdx === idx ? 'rgba(239,189,57,0.2)' : 'rgba(255,255,255,0.03)',
                                color: '#fff',
                                textAlign: 'left',
                                cursor: 'pointer',
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: '#F7E99C', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {info.title}
                                </div>
                                {info.subtitle && (
                                  <div style={{ fontSize: '0.7rem', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {info.subtitle}
                                  </div>
                                )}
                              </div>
                              <span style={{ fontSize: '0.7rem', color: '#EFBD39', fontWeight: 600, flexShrink: 0 }}>#{idx + 1}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        </div>
      )}

      <style>{`
        @keyframes galaFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes galaMorphIn {
          from { opacity: 0; transform: scale(0.96); }
          to { opacity: 1; transform: scale(1); }
        }
        @keyframes galaZoomIn {
          from { opacity: 0; transform: scale(0.88); }
          to { opacity: 1; transform: scale(1); }
        }
        @keyframes galaCrestFlip {
          from { opacity: 0; transform: perspective(600px) rotateY(85deg) scale(0.9); }
          to { opacity: 1; transform: perspective(600px) rotateY(0deg) scale(1); }
        }
      `}</style>
    </div>
  );
}
