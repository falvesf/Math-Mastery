import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { supabase } from '../lib/supabase';
import { GAME_MODES, type MissionGameMode, type RubikCategory } from '../lib/gameModes';
import { setPlayingActivity } from '../lib/onlinePresence';
import { claimFirstTimeMissionRewards, type MissionRewardResult } from '../lib/missionRewards';
import BattleTransition from '../components/BattleTransition';
import { fadeOutAllSounds } from '../lib/audioBank';
import Chess3DGame from '../components/Chess3DGame';
import Rubik3DGame from '../components/Rubik3DGame';
import BoardMonopoly3DGame from '../components/BoardMonopoly3DGame';

export default function GameModePage() {
  const { mode } = useParams<{ mode: string }>();
  const [searchParams] = useSearchParams();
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

  const [questLoaded, setQuestLoaded] = useState<boolean>(!questId);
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
  const [roomId] = useState<string>(() => joinRoomId || `room_${gameMode}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const isSpectator = searchParams.get('spectate') === '1';
  const isChallenger = !!joinRoomId && !isSpectator;
  const isPvpMode = (!!joinRoomId || searchParams.get('pvp') === '1') && !isSpectator;

  useEffect(() => {
    if (!questId) {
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
        if (data) {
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
        }
      })
      .finally(() => setQuestLoaded(true));
  }, [questId]);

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
    const curP = !isPvpMode ? (gameMode === 'rubik' ? 1 : maxP) : pvpPeerJoined ? maxP : 1;
    setPlayingActivity({
      mode: gameMode,
      label: activityLabel,
      sessionId: roomId,
      joinable: GAME_MODES[gameMode]?.supportsPvp ?? false,
      maxPlayers: maxP,
      currentPlayers: curP,
      rubikCategory: gameMode === 'rubik' ? (lockedCatParam || questInfo?.rubikCategory || activeRubikCat) : undefined,
    });
    return () => {
      setPlayingActivity(null);
    };
  }, [gameMode, activityLabel, roomId, lockedCatParam, questInfo?.rubikCategory, activeRubikCat, isPvpMode, pvpPeerJoined, isSpectator]);

  const handleExit = () => {
    if (transition === 'exit') return;
    window.dispatchEvent(new CustomEvent('battle-music-fadeout', { detail: { durationMs: 850 } }));
    try { fadeOutAllSounds(850); } catch { /* noop */ }
    setTransition('exit');
  };

  const handleQuestComplete = async (won: boolean, _score: number) => {
    if (!questId || !userData?.uid || !won) return;
    const res = await claimFirstTimeMissionRewards({
      questId,
      userData,
      gameMode,
      updateUserDataLocally,
    });
    setRewardBanner(res);
  };

  if (!userData) return null;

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
        <Chess3DGame
          userData={userData}
          tenantId={tenantId}
          questId={questId}
          isPvp={isPvpMode}
          isSpectator={isSpectator}
          roomId={joinRoomId || roomId}
          isChallenger={isChallenger}
          opponentName={opponentNameParam}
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
        <Rubik3DGame
          userData={userData}
          tenantId={tenantId}
          questId={questId}
          isPvp={isPvpMode}
          roomId={isPvpMode ? (joinRoomId || roomId) : null}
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
      <BoardMonopoly3DGame
        userData={userData}
        tenantId={tenantId}
        questId={questId}
        isPvp={isPvpMode}
        roomId={isPvpMode ? (joinRoomId || roomId) : null}
        playerCount={isPvpMode ? 5 : (questInfo?.boardPlayerCount ?? 4)}
        battleMusicUrl={questInfo?.battleMusicUrl}
        battleMusicVolume={questInfo?.battleMusicVolume}
        victoryMusicUrl={
          questInfo?.boardVictoryMusicUrl ||
          victoryMusicParam ||
          (typeof window !== 'undefined' ? window.localStorage.getItem(`board_victory_music_${tenantId || 'default'}`) || undefined : undefined)
        }
        onExit={handleExit}
        onQuestComplete={handleQuestComplete}
      />
    </>
  );
}
