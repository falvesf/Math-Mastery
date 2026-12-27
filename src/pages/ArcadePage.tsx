import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { supabase } from '../lib/supabase';
import ArcadeBeatEmUp from '../components/ArcadeBeatEmUp';
import BattleTransition from '../components/BattleTransition';
import { fadeOutAllSounds } from '../lib/audioBank';
import { claimFirstTimeMissionRewards, recordGameModeAttempt, type MissionRewardResult } from '../lib/missionRewards';

export default function ArcadePage() {
  const { userData, updateUserDataLocally } = useAuth();
  const { tenantId } = useTenant();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const questId = searchParams.get('questId');
  const isStudent = userData?.role === 'student';
  const [questAuthorized, setQuestAuthorized] = useState<boolean>(!isStudent);
  const [rewardBanner, setRewardBanner] = useState<MissionRewardResult | null>(null);
  const [transition, setTransition] = useState<'enter' | 'exit' | 'none'>('enter');

  useEffect(() => {
    if (!userData?.uid) return;
    if (!isStudent) {
      setQuestAuthorized(true);
      return;
    }
    if (!questId) {
      setQuestAuthorized(false);
      navigate('/dashboard', { replace: true });
      return;
    }
    supabase
      .from('quests')
      .select('id, active, tenant_id, target_classes')
      .eq('id', questId)
      .maybeSingle()
      .then(({ data }) => {
        const targetClasses = (data?.target_classes || []) as string[];
        const tenantMatches = !tenantId || !data?.tenant_id || data.tenant_id === tenantId;
        const classMatches = !Array.isArray(targetClasses) || targetClasses.length === 0 || targetClasses.includes(userData?.classId || '');
        if (!data || !data.active || !tenantMatches || !classMatches) {
          setQuestAuthorized(false);
          navigate('/dashboard', { replace: true });
        } else {
          setQuestAuthorized(true);
        }
      });
  }, [userData?.uid, userData?.classId, isStudent, questId, tenantId, navigate]);

  if (!userData?.uid || (isStudent && !questAuthorized)) {
    return (
      <div style={{ minHeight: '100vh', background: '#050814' }} />
    );
  }

  const handleCampaignComplete = async () => {
    if (!questId) return;
    const res = await claimFirstTimeMissionRewards({
      questId,
      userData,
      gameMode: 'arcade',
      updateUserDataLocally,
    });
    if (!res.firstTime) {
      await recordGameModeAttempt({
        questId,
        userId: userData.uid,
        gameMode: 'arcade',
        won: true,
      });
    }
    setRewardBanner(res);
  };

  const handleExit = () => {
    if (transition === 'exit') return;
    window.dispatchEvent(new CustomEvent('battle-music-fadeout', { detail: { durationMs: 850 } }));
    try { fadeOutAllSounds(850); } catch { /* noop */ }
    setTransition('exit');
  };

  return (
    <>
      <BattleTransition
        active={transition !== 'none'}
        direction={transition === 'exit' ? 'exit' : 'enter'}
        onComplete={() => {
          if (transition === 'enter') setTransition('none');
          else if (transition === 'exit') navigate(-1);
        }}
      />
      {rewardBanner && (
        <div style={{ position: 'fixed', top: '16px', left: '50%', transform: 'translateX(-50%)', zIndex: 999, padding: '0.75rem 1.35rem', borderRadius: '12px', background: rewardBanner.firstTime ? 'rgba(16,185,129,0.95)' : 'rgba(30,41,59,0.95)', color: rewardBanner.firstTime ? '#022c22' : '#e2e8f0', fontWeight: 'bold', fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {rewardBanner.firstTime ? (
            <span>
              🎉 Missão Arcade Concluída! +{rewardBanner.xpAwarded} XP
              {rewardBanner.coinsAwarded > 0 ? ` • +${rewardBanner.coinsAwarded} Moedas` : ''}
              {rewardBanner.itemsAwarded.length > 0 ? ` • Baú: ${rewardBanner.itemsAwarded.join(', ')}` : ''}
            </span>
          ) : (
            <span>Missão já concluída anteriormente (modo revisita — sem nova premiação).</span>
          )}
          <button onClick={() => setRewardBanner(null)} style={{ background: 'transparent', border: 'none', color: 'inherit', fontWeight: 800, cursor: 'pointer' }}>✕</button>
        </div>
      )}
      <ArcadeBeatEmUp
        userData={userData}
        onExit={handleExit}
        onCampaignComplete={handleCampaignComplete}
        onCoinsUpdated={(coins) => updateUserDataLocally({ coins })}
      />
    </>
  );
}
