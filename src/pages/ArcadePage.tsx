import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import ArcadeBeatEmUp from '../components/ArcadeBeatEmUp';
import { claimFirstTimeMissionRewards, type MissionRewardResult } from '../lib/missionRewards';

export default function ArcadePage() {
  const { userData, updateUserDataLocally } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const questId = searchParams.get('questId');
  const [rewardBanner, setRewardBanner] = useState<MissionRewardResult | null>(null);

  if (!userData?.uid) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
        Carregando modo Arcade...
      </div>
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
    setRewardBanner(res);
  };

  return (
    <>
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
        onExit={() => navigate(-1)}
        onCampaignComplete={handleCampaignComplete}
      />
    </>
  );
}
