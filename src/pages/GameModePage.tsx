import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { supabase } from '../lib/supabase';
import { GAME_MODES, type MissionGameMode, type RubikCategory } from '../lib/gameModes';
import { setPlayingActivity } from '../lib/onlinePresence';
import { formatAvatarDisplayName } from '../lib/threeAvatarBuilder';
import { claimFirstTimeMissionRewards, recordGameModeAttempt, type MissionRewardResult } from '../lib/missionRewards';
import BattleTransition from '../components/BattleTransition';
import { fadeOutAllSounds } from '../lib/audioBank';
import Chess3DGame from '../components/Chess3DGame';
import Rubik3DGame from '../components/Rubik3DGame';
import BoardMonopoly3DGame from '../components/BoardMonopoly3DGame';
import { recordMoodEvent } from '../lib/playerMood';

export default function GameModePage() {
  const { mode } = useParams<{ mode: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { userData, updateUserDataLocally } = useAuth();
  const { tenantId } = useTenant();

  const gameMode = (mode === 'chess' || mode === 'rubik' || mode === 'board' ? mode : 'chess') as MissionGameMode;
  const questId = searchParams.get('questId');
  const joinRoomId = searchParams.get('join');
  const lockedCatParam = searchParams.get('cat') as RubikCategory | null;
  const themeParam = searchParams.get('theme') || undefined;
  const opponentNameParam = searchParams.get('oppName') || undefined;
  const victoryMusicParam = searchParams.get('victoryMusic') || undefined;
  const [pvpPeerJoined, setPvpPeerJoined] = useState(false);
  const [forcedPvpSession, setForcedPvpSession] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);
  const [pendingNextChallenger, setPendingNextChallenger] = useState<{ uid: string; name: string } | null>(null);
  const [challengerWaiting, setChallengerWaiting] = useState(false);
  const [spectators, setSpectators] = useState<Array<{ uid: string; name: string; avatarConfig?: any }>>([]);
  const lobbyChannelRef = useState<any>(null);

  const isStudent = userData?.role === 'student';
  const [questLoaded, setQuestLoaded] = useState<boolean>(!questId && !isStudent);
  const [questAuthorized, setQuestAuthorized] = useState<boolean>(!isStudent);
  const [questInfo, setQuestInfo] = useState<{
    title: string;
    xpReward: number;
    boardPlayerCount: number;
    boardVictoryMusicUrl?: string;
    rubikCategory?: RubikCategory;
    battleMusicUrl?: string;
    battleMusicVolume?: number;
    battleBiome?: string;
    combatCoinDrop?: any;
  } | null>(null);
  const [activeRubikCat, setActiveRubikCat] = useState<RubikCategory>(lockedCatParam || '3x3');
  const [rewardBanner, setRewardBanner] = useState<MissionRewardResult | null>(null);
  const [transition, setTransition] = useState<'enter' | 'exit' | 'none'>('enter');

  useEffect(() => {
    if (!rewardBanner) return;
    const id = window.setTimeout(() => setRewardBanner(null), 6000);
    return () => window.clearTimeout(id);
  }, [rewardBanner]);
  const [roomId] = useState<string>(() => {
    if (joinRoomId) return joinRoomId;
    // Cada entrada em um jogo gera uma sessão independente (nunca reaproveita ?room= salvo ou sessionStorage)
    return `room_${gameMode}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  });

  useEffect(() => {
    if (joinRoomId) return;
    if (searchParams.get('room') !== roomId) {
      const next = new URLSearchParams(searchParams);
      next.set('room', roomId);
      setSearchParams(next, { replace: true });
    }
  }, [joinRoomId, roomId, searchParams, setSearchParams]);
  const isSpectator = searchParams.get('spectate') === '1';
  const isChallenger = !!joinRoomId && !isSpectator;
  const isPvpMode = (!!joinRoomId || searchParams.get('pvp') === '1' || forcedPvpSession) && !isSpectator;

  useEffect(() => {
    if (!userData?.uid) return;

    // Alunos só podem acessar jogos vinculados a uma missão ATIVA e válida para sua escola/turma
    if (isStudent && !questId) {
      setQuestAuthorized(false);
      setQuestLoaded(true);
      navigate('/dashboard', { replace: true });
      return;
    }

    if (!questId) {
      setQuestAuthorized(true);
      setQuestLoaded(true);
      return;
    }

    setQuestLoaded(false);
    Promise.resolve(
      supabase
        .from('quests')
        .select('*')
        .eq('id', questId)
        .maybeSingle()
    )
      .then(({ data }) => {
        if (!data) {
          if (isStudent) {
            setQuestAuthorized(false);
            navigate('/dashboard', { replace: true });
          }
          return;
        }

        if (isStudent) {
          const targetClasses = (data.target_classes || data.targetClasses || []) as string[];
          const tenantMatches = !tenantId || !data.tenant_id || data.tenant_id === tenantId;
          const classMatches = !Array.isArray(targetClasses) || targetClasses.length === 0 || targetClasses.includes(userData?.classId || '');
          if (!data.active || !tenantMatches || !classMatches) {
            setQuestAuthorized(false);
            navigate('/dashboard', { replace: true });
            return;
          }
        }

        setQuestAuthorized(true);
        const cfg = (data.map_config || {}) as { boardPlayerCount?: number; boardVictoryMusicUrl?: string; rubikCategory?: RubikCategory };
        const cc = (data.chestconfig || {}) as { _boardPlayerCount?: number; _boardVictoryMusicUrl?: string; _rubikCategory?: RubikCategory };
        const bCount = Math.min(5, Math.max(2, Number(cfg.boardPlayerCount ?? cc._boardPlayerCount) || 4));
        const bVictoryMusic = cfg.boardVictoryMusicUrl || cc._boardVictoryMusicUrl || undefined;
        if (bVictoryMusic && typeof window !== 'undefined') {
          try { window.localStorage.setItem(`board_victory_music_${tenantId || 'default'}`, bVictoryMusic); } catch {}
        }
        const rCat = (cfg.rubikCategory || cc._rubikCategory || '3x3') as RubikCategory;
        setActiveRubikCat(rCat);
        setQuestInfo({
          title: data.title,
          xpReward: Number(data.xp_reward || 100),
          boardPlayerCount: bCount,
          boardVictoryMusicUrl: bVictoryMusic,
          rubikCategory: rCat,
          battleMusicUrl: (data as any).battle_music_url || undefined,
          battleMusicVolume: (data as any).battle_music_volume ?? 0.5,
          battleBiome: (data as any).battleBiome || undefined,
          combatCoinDrop: (data as any).combatcoindrop || (data as any).combatCoinDrop || undefined,
        });
      })
      .finally(() => setQuestLoaded(true));
  }, [questId, isStudent, userData?.uid, userData?.classId, tenantId, navigate]);

  const activityLabel = useMemo(() => {
    const base = GAME_MODES[gameMode]?.shortLabel || 'Jogo 3D';
    return questInfo ? `${base} (${questInfo.title})` : base;
  }, [gameMode, questInfo]);

  // Publica atividade no chat (respeita offline/invisível automaticamente dentro de onlinePresence)
  useEffect(() => {
    if (isSpectator) {
      setPlayingActivity(null);
      return;
    }
    const maxP = GAME_MODES[gameMode]?.maxPlayers ?? 2;
    const curP = pvpPeerJoined ? maxP : 1;
    setPlayingActivity({
      mode: gameMode,
      label: activityLabel,
      sessionId: roomId,
      questId: questId || undefined,
      joinable: GAME_MODES[gameMode]?.supportsPvp ?? false,
      maxPlayers: maxP,
      currentPlayers: curP,
      rubikCategory: gameMode === 'rubik' ? (lockedCatParam || questInfo?.rubikCategory || activeRubikCat) : undefined,
    });
    return () => {
      setPlayingActivity(null);
    };
  }, [gameMode, activityLabel, roomId, lockedCatParam, questInfo?.rubikCategory, activeRubikCat, isPvpMode, pvpPeerJoined, isSpectator]);

  // Canal de lobby para fila de entrada na próxima sessão e presença de espectadores
  useEffect(() => {
    const targetRoom = joinRoomId || roomId;
    if (!targetRoom || !userData?.uid) return;
    const ch = supabase.channel(`game_lobby_${targetRoom}`, {
      config: { presence: { key: userData.uid } },
    });
    lobbyChannelRef[1](ch);

    ch.on('broadcast', { event: 'request_next_session' }, ({ payload }: any) => {
      if (isChallenger || isSpectator || !payload?.uid || payload.uid === userData.uid) return;
      if (isPvpMode) {
        ch.send({ type: 'broadcast', event: 'start_pvp_session', payload: { hostName: formatAvatarDisplayName(userData) } });
        setPvpPeerJoined(true);
      } else {
        setPendingNextChallenger(prev => prev || { uid: payload.uid, name: payload.name || 'Jogador' });
      }
    });

    ch.on('broadcast', { event: 'start_pvp_session' }, () => {
      if (!isChallenger) return;
      setChallengerWaiting(false);
      setForcedPvpSession(true);
      setPvpPeerJoined(true);
      setSessionKey(k => k + 1);
    });

    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState() as Record<string, any[]>;
      const specList: Array<{ uid: string; name: string; avatarConfig?: any }> = [];
      let hostIsSolo = false;
      Object.values(state).forEach(entries => {
        const latest = entries?.[entries.length - 1];
        if (!latest) return;
        if (latest.role === 'host_solo') hostIsSolo = true;
        if (latest.role === 'spectator' && latest.uid) {
          specList.push({ uid: latest.uid, name: latest.name || 'Espectador', avatarConfig: latest.avatarConfig });
        }
      });
      setSpectators(specList);
      if (isChallenger && hostIsSolo && !forcedPvpSession) {
        setChallengerWaiting(true);
      }
    });

    ch.subscribe(async status => {
      if (status !== 'SUBSCRIBED') return;
      const role = isSpectator ? 'spectator' : isChallenger ? 'challenger' : isPvpMode ? 'host_pvp' : 'host_solo';
      await ch.track({
        role,
        uid: userData.uid,
        name: formatAvatarDisplayName(userData),
        avatarConfig: isSpectator ? userData.avatarConfig : undefined,
      });
      if (isChallenger) {
        ch.send({
          type: 'broadcast',
          event: 'request_next_session',
          payload: { uid: userData.uid, name: formatAvatarDisplayName(userData) },
        });
      }
    });

    return () => {
      supabase.removeChannel(ch);
      lobbyChannelRef[1](null);
    };
  }, [joinRoomId, roomId, userData?.uid, isChallenger, isSpectator, isPvpMode, forcedPvpSession]); // eslint-disable-line react-hooks/exhaustive-deps

  const startNextSessionWithChallenger = () => {
    if (!pendingNextChallenger) return;
    lobbyChannelRef[0]?.send({
      type: 'broadcast',
      event: 'start_pvp_session',
      payload: { hostName: formatAvatarDisplayName(userData) },
    });
    setPendingNextChallenger(null);
    setForcedPvpSession(true);
    setPvpPeerJoined(true);
    setSessionKey(k => k + 1);
  };

  const lobbyOverlays = (
    <>
      {pendingNextChallenger && !isChallenger && !isSpectator && (
        <div style={{ position: 'fixed', top: '66px', left: '50%', transform: 'translateX(-50%)', zIndex: 90, padding: '0.65rem 1rem', borderRadius: '12px', background: 'rgba(15,23,42,0.96)', border: '2px solid #38bdf8', color: '#e0f2fe', display: 'flex', alignItems: 'center', gap: '0.75rem', boxShadow: '0 8px 28px rgba(0,0,0,0.6)', flexWrap: 'wrap', maxWidth: '92vw' }}>
          <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
            🔔 <strong style={{ color: '#fbbf24' }}>{pendingNextChallenger.name}</strong> entrará na próxima sessão!
          </span>
          <button
            type="button"
            onClick={startNextSessionWithChallenger}
            className="login-btn"
            style={{ padding: '0.35rem 0.8rem', borderRadius: '8px', background: '#22c55e', color: '#000', fontWeight: 800, fontSize: '0.78rem', border: 'none', cursor: 'pointer' }}
          >
            ⚡ Encerrar e Jogar Juntos
          </button>
          <button
            type="button"
            onClick={() => setPendingNextChallenger(null)}
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontWeight: 800 }}
            title="Aguardar o fim desta partida"
          >
            ✕
          </button>
        </div>
      )}
      {challengerWaiting && isChallenger && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 95, background: 'rgba(2,6,23,0.88)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '430px', width: '100%', padding: '1.6rem', textAlign: 'center', border: '2px solid #38bdf8' }}>
            <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>⏳</div>
            <h3 style={{ margin: '0 0 0.5rem 0', color: '#38bdf8' }}>Aguardando Próxima Sessão</h3>
            <p style={{ margin: '0 0 1.2rem 0', fontSize: '0.88rem', color: '#cbd5e1' }}>
              <strong>{opponentNameParam || 'O anfitrião'}</strong> está concluindo a partida solo atual. Assim que encerrar ou iniciar a próxima sessão, vocês entrarão juntos automaticamente!
            </p>
            <button onClick={handleExit} className="login-btn" style={{ padding: '0.55rem 1.2rem', background: 'rgba(239,68,68,0.2)', border: '1px solid rgba(239,68,68,0.5)', color: '#fca5a5', fontWeight: 700 }}>
              ← Voltar
            </button>
          </div>
        </div>
      )}
    </>
  );

  const handleExit = () => {
    if (transition === 'exit') return;
    window.dispatchEvent(new CustomEvent('battle-music-fadeout', { detail: { durationMs: 850 } }));
    try { fadeOutAllSounds(850); } catch { /* noop */ }
    setTransition('exit');
  };

  const handleQuestComplete = async (won: boolean, _score: number) => {
    if (!questId || !userData?.uid) return;
    recordMoodEvent(userData.uid, tenantId, won ? 'game_victory' : 'game_defeat').catch(() => {});
    const effectiveMode = gameMode === 'rubik' ? `rubik_${activeRubikCat}` : gameMode;
    if (!won) {
      await recordGameModeAttempt({
        questId,
        userId: userData.uid,
        gameMode: effectiveMode,
        won: false,
        questTitle: questTitle || undefined,
      });
      return;
    }
    const res = await claimFirstTimeMissionRewards({
      questId,
      userData,
      gameMode: effectiveMode,
      updateUserDataLocally,
    });
    if (!res.firstTime) {
      await recordGameModeAttempt({
        questId,
        userId: userData.uid,
        gameMode: effectiveMode,
        won: true,
        questTitle: questTitle || undefined,
      });
    }
    setRewardBanner(res);
  };

  if (!userData) return null;

  if (isStudent && (!questLoaded || !questAuthorized)) {
    return <div style={{ width: '100%', height: '100vh', background: '#050814' }} />;
  }

  if (questId && !questLoaded) {
    return (
      <div style={{ width: '100%', height: '100vh', background: '#0f172a', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#e2e8f0', fontWeight: 'bold', fontSize: '1rem' }}>
        Carregando desafio 3D...
      </div>
    );
  }

  const rewardOverlay = rewardBanner && (
    <div style={{ position: 'fixed', top: '112px', left: '50%', transform: 'translateX(-50%)', zIndex: 60, padding: '0.75rem 1.35rem', borderRadius: '12px', background: rewardBanner.firstTime ? 'rgba(16,185,129,0.95)' : 'rgba(30,41,59,0.95)', border: '1px solid rgba(255,255,255,0.25)', color: rewardBanner.firstTime ? '#022c22' : '#e2e8f0', fontWeight: 'bold', fontSize: '0.88rem', boxShadow: '0 8px 24px rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', gap: '0.75rem', pointerEvents: 'auto' }}>
      {rewardBanner.firstTime ? (
        <span>
          🎉 Missão Concluída pela 1ª vez! +{rewardBanner.xpAwarded} XP
          {rewardBanner.coinsAwarded > 0 ? ` • +${rewardBanner.coinsAwarded} Moedas` : ''}
          {rewardBanner.itemsAwarded.length > 0 ? ` • Baú: ${rewardBanner.itemsAwarded.join(', ')}` : ''}
        </span>
      ) : (
        <span>Missão já concluída anteriormente (modo revisita — sem nova premiação).</span>
      )}
      <button onClick={() => setRewardBanner(null)} style={{ background: 'transparent', border: 'none', color: 'inherit', fontWeight: 800, cursor: 'pointer' }}>✕</button>
    </div>
  );

  const transitionOverlay = (
    <BattleTransition
      active={transition !== 'none'}
      direction={transition === 'exit' ? 'exit' : 'enter'}
      onComplete={() => {
        if (transition === 'enter') {
          setTransition('none');
        } else if (transition === 'exit') {
          setPlayingActivity(null);
          navigate('/dashboard');
        }
      }}
    />
  );

  if (gameMode === 'chess') {
    return (
      <>
        {transitionOverlay}
        {rewardOverlay}
        {lobbyOverlays}
        <Chess3DGame
          key={`chess_${sessionKey}`}
          userData={userData}
          tenantId={tenantId}
          questId={questId}
          isPvp={isPvpMode}
          isSpectator={isSpectator}
          roomId={joinRoomId || roomId}
          isChallenger={isChallenger}
          opponentName={pendingNextChallenger?.name || opponentNameParam}
          spectators={spectators}
          battleMusicUrl={questInfo?.battleMusicUrl}
          battleMusicVolume={questInfo?.battleMusicVolume}
          battleBiome={questInfo?.battleBiome || themeParam}
          combatCoinDrop={questInfo?.combatCoinDrop}
          onCoinsUpdated={(coins) => updateUserDataLocally({ coins })}
          onPeerJoined={() => setPvpPeerJoined(true)}
          onExit={handleExit}
          onQuestComplete={handleQuestComplete}
        />
      </>
    );
  }

  if (gameMode === 'rubik') {
    return (
      <>
        {transitionOverlay}
        {rewardOverlay}
        {lobbyOverlays}
        <Rubik3DGame
          key={`rubik_${sessionKey}`}
          userData={userData}
          tenantId={tenantId}
          questId={questId}
          isPvp={isPvpMode}
          roomId={isPvpMode ? (joinRoomId || roomId) : null}
          spectators={spectators}
          lockedCategory={lockedCatParam || (questId ? (questInfo?.rubikCategory || '3x3') : null)}
          onCategoryChange={cat => setActiveRubikCat(cat)}
          opponentName={opponentNameParam}
          battleMusicUrl={questInfo?.battleMusicUrl}
          battleMusicVolume={questInfo?.battleMusicVolume}
          battleBiome={questInfo?.battleBiome || themeParam}
          combatCoinDrop={questInfo?.combatCoinDrop}
          onCoinsUpdated={(coins) => updateUserDataLocally({ coins })}
          onMatchStart={() => setRewardBanner(null)}
          onExit={handleExit}
          onQuestComplete={handleQuestComplete}
        />
      </>
    );
  }

  return (
    <>
      {transitionOverlay}
      {rewardOverlay}
      {lobbyOverlays}
      <BoardMonopoly3DGame
        key={`board_${sessionKey}`}
        userData={userData}
        tenantId={tenantId}
        questId={questId}
        isPvp={isPvpMode}
        roomId={isPvpMode ? (joinRoomId || roomId) : null}
        spectators={spectators}
        playerCount={isPvpMode ? 5 : (questInfo?.boardPlayerCount ?? 4)}
        battleMusicUrl={questInfo?.battleMusicUrl}
        battleMusicVolume={questInfo?.battleMusicVolume}
        victoryMusicUrl={
          questInfo?.boardVictoryMusicUrl ||
          victoryMusicParam ||
          (typeof window !== 'undefined' ? window.localStorage.getItem(`board_victory_music_${tenantId || 'default'}`) || undefined : undefined)
        }
        onExit={handleExit}
        onCoinsUpdated={(coins) => updateUserDataLocally({ coins })}
        onQuestComplete={handleQuestComplete}
      />
    </>
  );
}
