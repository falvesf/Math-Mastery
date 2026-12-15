import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { supabase } from '../lib/supabase';
import { GAME_MODES, type MissionGameMode, type RubikCategory } from '../lib/gameModes';
import { setPlayingActivity } from '../lib/onlinePresence';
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
  const opponentNameParam = searchParams.get('oppName') || undefined;

  const [questInfo, setQuestInfo] = useState<{ title: string; xpReward: number } | null>(null);
  const [roomId] = useState<string>(() => joinRoomId || `room_${gameMode}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const isChallenger = !!joinRoomId;

  useEffect(() => {
    if (!questId) return;
    supabase
      .from('quests')
      .select('title, xp_reward')
      .eq('id', questId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setQuestInfo({ title: data.title, xpReward: Number(data.xp_reward || 100) });
      });
  }, [questId]);

  const activityLabel = useMemo(() => {
    const base = GAME_MODES[gameMode]?.shortLabel || 'Jogo 3D';
    return questInfo ? `${base} (${questInfo.title})` : base;
  }, [gameMode, questInfo]);

  // Publica atividade no chat (respeita offline/invisível automaticamente dentro de onlinePresence)
  useEffect(() => {
    setPlayingActivity({
      mode: gameMode,
      label: activityLabel,
      sessionId: roomId,
      joinable: GAME_MODES[gameMode]?.supportsPvp ?? false,
      maxPlayers: GAME_MODES[gameMode]?.maxPlayers ?? 2,
      rubikCategory: lockedCatParam || (gameMode === 'rubik' ? '3x3' : undefined),
    });
    return () => {
      setPlayingActivity(null);
    };
  }, [gameMode, activityLabel, roomId, lockedCatParam]);

  const handleExit = () => {
    setPlayingActivity(null);
    navigate('/dashboard');
  };

  const handleQuestComplete = async (won: boolean, _score: number) => {
    if (!questId || !userData?.uid || !won) return;
    try {
      const xpGain = questInfo?.xpReward || 100;
      const nextXp = (userData.xp || 0) + xpGain;
      await supabase.from('users').update({ xp: nextXp }).eq('id', userData.uid);
      updateUserDataLocally({ xp: nextXp });
      await supabase.from('quest_attempts').insert({
        quest_id: questId,
        student_id: userData.uid,
        status: 'completed',
        score: xpGain,
      });
    } catch (err) {
      console.error('Erro ao registrar conclusão da missão:', err);
    }
  };

  if (!userData) return null;

  if (gameMode === 'chess') {
    return (
      <Chess3DGame
        userData={userData}
        tenantId={tenantId}
        roomId={joinRoomId ? joinRoomId : roomId}
        isChallenger={isChallenger}
        opponentName={opponentNameParam}
        onExit={handleExit}
        onQuestComplete={handleQuestComplete}
      />
    );
  }

  if (gameMode === 'rubik') {
    return (
      <Rubik3DGame
        userData={userData}
        tenantId={tenantId}
        roomId={joinRoomId ? joinRoomId : roomId}
        lockedCategory={joinRoomId && lockedCatParam ? lockedCatParam : null}
        opponentName={opponentNameParam}
        onExit={handleExit}
        onQuestComplete={handleQuestComplete}
      />
    );
  }

  return (
    <BoardMonopoly3DGame
      userData={userData}
      roomId={joinRoomId ? joinRoomId : null}
      playerCount={4}
      onExit={handleExit}
      onQuestComplete={handleQuestComplete}
    />
  );
}
