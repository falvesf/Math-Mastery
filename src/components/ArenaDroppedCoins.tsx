import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchActiveCoin } from '../lib/model3d';
import { normalizeCombatCoinDrop } from '../lib/utils';
import { playCoinCollect } from '../lib/audioBank';

export interface ArenaDroppedCoin {
  id: string;
  value: number;
  xPct: number;
  yPct: number;
  delay: number;
}

export interface ArenaCollectPopup {
  id: string;
  value: number;
  xPct: number;
  yPct: number;
}

interface UseArenaCoinDropsOptions {
  userId?: string | null;
  combatCoinDrop?: any;
  onCoinsUpdated?: (newTotalCoins: number) => void;
}

/**
 * Hook compartilhado para dropar e coletar moedas no chão das arenas 3D
 * seguindo o mesmo padrão de `QuestGameplay.tsx` (combatCoinDrop + RPC `collect_combat_coin`).
 */
export function useArenaCoinDrops({ userId, combatCoinDrop, onCoinsUpdated }: UseArenaCoinDropsOptions) {
  const [droppedCoins, setDroppedCoins] = useState<ArenaDroppedCoin[]>([]);
  const [collectPopups, setCollectPopups] = useState<ArenaCollectPopup[]>([]);
  const [activeCoinModel, setActiveCoinModel] = useState<any>(null);
  const coinIdCounter = useRef(0);
  const collectingIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    fetchActiveCoin()
      .then((coin) => {
        if (alive && coin) setActiveCoinModel(coin);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const triggerCoinDrop = useCallback((mult = 1) => {
    const cfg = normalizeCombatCoinDrop(combatCoinDrop);
    const minCoins = cfg.minCoins ?? 1;
    const maxCoins = Math.max(minCoins, cfg.maxCoins ?? 3);
    const minValue = cfg.minValue ?? 1;
    const maxValue = Math.max(minValue, cfg.maxValue ?? 2);

    const baseCount = Math.floor(Math.random() * (maxCoins - minCoins + 1)) + minCoins;
    const count = Math.max(1, Math.min(12, Math.round(baseCount * mult)));

    const spawned: ArenaDroppedCoin[] = [];
    for (let i = 0; i < count; i++) {
      coinIdCounter.current += 1;
      const value = Math.floor(Math.random() * (maxValue - minValue + 1)) + minValue;
      spawned.push({
        id: `arena-coin-${Date.now()}-${coinIdCounter.current}`,
        value,
        xPct: 30 + Math.random() * 40,
        yPct: 68 + Math.random() * 14,
        delay: i * 0.06,
      });
    }

    setDroppedCoins((prev) => [...prev.slice(-18), ...spawned]);
  }, [combatCoinDrop]);

  const collectCoin = useCallback(async (coin: ArenaDroppedCoin) => {
    if (collectingIds.current.has(coin.id)) return;
    collectingIds.current.add(coin.id);

    setDroppedCoins((prev) => prev.filter((c) => c.id !== coin.id));
    playCoinCollect((activeCoinModel as any)?.coinSoundUrl);

    const popupId = `popup-${coin.id}`;
    setCollectPopups((prev) => [
      ...prev,
      { id: popupId, value: coin.value, xPct: coin.xPct, yPct: coin.yPct },
    ]);
    setTimeout(() => {
      setCollectPopups((prev) => prev.filter((p) => p.id !== popupId));
    }, 1100);

    if (!userId) return;

    try {
      const { data, error } = await supabase.rpc('collect_combat_coin', {
        p_student_id: userId,
        p_value: coin.value,
      });
      if (!error && (data as any)?.ok && typeof (data as any)?.coins === 'number') {
        onCoinsUpdated?.((data as any).coins);
      }
    } catch {
      // Silencioso para não interromper a partida
    }
  }, [activeCoinModel, onCoinsUpdated, userId]);

  const clearCoins = useCallback(() => {
    setDroppedCoins([]);
    setCollectPopups([]);
    collectingIds.current.clear();
  }, []);

  return {
    droppedCoins,
    collectPopups,
    activeCoinImageUrl: (activeCoinModel as any)?.imageUrl as string | undefined,
    triggerCoinDrop,
    collectCoin,
    clearCoins,
  };
}

interface ArenaDroppedCoinsProps {
  droppedCoins: ArenaDroppedCoin[];
  collectPopups: ArenaCollectPopup[];
  activeCoinImageUrl?: string;
  onCollect: (coin: ArenaDroppedCoin) => void;
}

export function ArenaDroppedCoins({
  droppedCoins,
  collectPopups,
  activeCoinImageUrl,
  onCollect,
}: ArenaDroppedCoinsProps) {
  if (droppedCoins.length === 0 && collectPopups.length === 0) return null;

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 35,
        overflow: 'hidden',
      }}
    >
      <style>{`
        @keyframes arenaCoinBounce {
          0% { transform: translate(-50%, -45px) scale(0.4); opacity: 0; }
          55% { transform: translate(-50%, 4px) scale(1.1); opacity: 1; }
          80% { transform: translate(-50%, -6px) scale(0.96); }
          100% { transform: translate(-50%, 0px) scale(1); opacity: 1; }
        }
        @keyframes arenaCoinFloat {
          0%, 100% { transform: translate(-50%, 0px); }
          50% { transform: translate(-50%, -5px); }
        }
        @keyframes arenaCoinPopup {
          0% { transform: translate(-50%, 0px) scale(0.9); opacity: 1; }
          100% { transform: translate(-50%, -48px) scale(1.15); opacity: 0; }
        }
      `}</style>

      {droppedCoins.map((coin) => (
        <button
          key={coin.id}
          type="button"
          onClick={() => onCollect(coin)}
          title={`Clique para coletar +${coin.value} moeda(s)`}
          style={{
            position: 'absolute',
            left: `${coin.xPct}%`,
            top: `${coin.yPct}%`,
            pointerEvents: 'auto',
            background: 'radial-gradient(circle at 35% 30%, #fde047, #f59e0b 68%, #b45309)',
            border: '2px solid #fef08a',
            borderRadius: '999px',
            width: '42px',
            height: '42px',
            padding: 0,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 6px 16px rgba(245, 158, 11, 0.55), 0 0 12px rgba(253, 224, 71, 0.4)',
            animation: `arenaCoinBounce 0.45s ease-out ${coin.delay}s both, arenaCoinFloat 1.8s ease-in-out ${coin.delay + 0.45}s infinite`,
          }}
        >
          {activeCoinImageUrl ? (
            <img
              src={activeCoinImageUrl}
              alt="Moeda"
              style={{ width: '32px', height: '32px', objectFit: 'contain', pointerEvents: 'none' }}
            />
          ) : (
            <span style={{ fontSize: '1.15rem', fontWeight: '900', color: '#451a03', pointerEvents: 'none' }}>
              🪙
            </span>
          )}
          <span
            style={{
              position: 'absolute',
              bottom: '-7px',
              right: '-6px',
              background: '#111827',
              color: '#fde047',
              border: '1px solid rgba(253, 224, 71, 0.7)',
              borderRadius: '999px',
              fontSize: '0.62rem',
              fontWeight: '900',
              padding: '0 4px',
              lineHeight: 1.3,
              pointerEvents: 'none',
            }}
          >
            +{coin.value}
          </span>
        </button>
      ))}

      {collectPopups.map((popup) => (
        <div
          key={popup.id}
          style={{
            position: 'absolute',
            left: `${popup.xPct}%`,
            top: `${popup.yPct}%`,
            color: '#fde047',
            fontWeight: '900',
            fontSize: '1.05rem',
            textShadow: '0 2px 8px rgba(0,0,0,0.9)',
            pointerEvents: 'none',
            animation: 'arenaCoinPopup 1s ease-out forwards',
          }}
        >
          +{popup.value} 🪙
        </div>
      ))}
    </div>
  );
}
