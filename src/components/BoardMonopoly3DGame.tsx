import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Building2, Coins, Dices, GraduationCap, HelpCircle, Home, RotateCcw, Sparkles as _Sparkles, Timer, Trophy, X } from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import { fetchBoardRanking, formatStopwatchMs, recordBoardMatchResult, type BoardRankingEntry } from '../lib/gameRankings';
import {
  THREE,
  OrbitControls,
  buildSingleSceneAvatar,
  fetchMissionOrRandomMonsters,
  formatAvatarDisplayName,
  loadMonsterRig,
  loadRealPlayerAvatarRig,
  triggerAvatarState,
  updateAvatarRigAnimation,
  type ThreeAvatarRig,
} from '../lib/threeAvatarBuilder';
import { supabase } from '../lib/supabase';
import { useBattleMusic } from '../lib/useBattleMusic';
import { fadeOutAllSounds } from '../lib/audioBank';
import MonsterThumb from './MonsterThumb';
import LandscapeGuard from './LandscapeGuard';
import AvatarCharacter from './AvatarCharacter';

interface BoardMonopoly3DGameProps {
  userData: UserData;
  tenantId?: string | null;
  questId?: string | null;
  isPvp?: boolean;
  roomId?: string | null;
  playerCount?: number; // até 5 jogadores
  battleMusicUrl?: string;
  battleMusicVolume?: number;
  victoryMusicUrl?: string;
  spectators?: Array<{ uid: string; name: string; avatarConfig?: any }>;
  onExit: () => void;
  onCoinsUpdated?: (newCoins: number) => void;
  onQuestComplete?: (won: boolean, score: number) => void;
}

interface BoardTile {
  index: number;
  name: string;
  type: 'start' | 'property' | 'company' | 'chance' | 'tax' | 'jail' | 'parking';
  color: string;
  price?: number;
  rent?: number;
  multiplier?: number;
  icon?: string;
  ownerIndex?: number | null;
  houses?: number;
}

interface BoardPlayer {
  id: string;
  name: string;
  isCpu: boolean;
  money: number;
  position: number;
  skipTurns: number;
  jailCount?: number;
  habeasCorpus?: number;
  brokerCards?: number;
  jailImmunityTurns?: number;
  consecutiveDoubles?: number;
  loanDebt?: number;
  bankrupt: boolean;
  shirtColor: string;
  avatarConfig?: any;
}

const JAIL_TILE_INDEX = 8;
const GOTO_JAIL_TILE_INDEX = 24;

// Tabuleiro 9x9 (32 casas: 8 passos por lado) com Propriedades + Companhias
const INITIAL_TILES: BoardTile[] = [
  { index: 0, name: 'INÍCIO (+200)', type: 'start', color: '#22c55e' },
  { index: 1, name: 'Vila Pitágoras', type: 'property', color: '#a16207', price: 100, rent: 20, ownerIndex: null, houses: 0 },
  { index: 2, name: 'Sorte ou Revés', type: 'chance', color: '#f59e0b' },
  { index: 3, name: 'Av. Álgebra', type: 'property', color: '#a16207', price: 120, rent: 24, ownerIndex: null, houses: 0 },
  { index: 4, name: 'Cia Ferroviária', type: 'company', color: '#334155', price: 200, multiplier: 20, icon: '🚂', ownerIndex: null, houses: 0 },
  { index: 5, name: 'Imposto Escolar', type: 'tax', color: '#ef4444' },
  { index: 6, name: 'Rua Geometria', type: 'property', color: '#0ea5e9', price: 150, rent: 30, ownerIndex: null, houses: 0 },
  { index: 7, name: 'Praça Bhaskara', type: 'property', color: '#0ea5e9', price: 170, rent: 35, ownerIndex: null, houses: 0 },
  { index: 8, name: 'Prisão / Visita', type: 'jail', color: '#64748b' },
  { index: 9, name: 'Bairro Frações', type: 'property', color: '#ec4899', price: 190, rent: 40, ownerIndex: null, houses: 0 },
  { index: 10, name: 'Av. Trigonometria', type: 'property', color: '#ec4899', price: 210, rent: 45, ownerIndex: null, houses: 0 },
  { index: 11, name: 'Sorte ou Revés', type: 'chance', color: '#f59e0b' },
  { index: 12, name: 'Cia de Aviação', type: 'company', color: '#334155', price: 220, multiplier: 25, icon: '✈️', ownerIndex: null, houses: 0 },
  { index: 13, name: 'Laboratório 3D', type: 'property', color: '#f97316', price: 230, rent: 50, ownerIndex: null, houses: 0 },
  { index: 14, name: 'Parque Logaritmo', type: 'property', color: '#f97316', price: 250, rent: 55, ownerIndex: null, houses: 0 },
  { index: 15, name: 'Rua Equações', type: 'property', color: '#f97316', price: 260, rent: 60, ownerIndex: null, houses: 0 },
  { index: 16, name: 'Férias (Livre)', type: 'parking', color: '#10b981' },
  { index: 17, name: 'Centro Cálculo', type: 'property', color: '#dc2626', price: 280, rent: 65, ownerIndex: null, houses: 0 },
  { index: 18, name: 'Sorte ou Revés', type: 'chance', color: '#f59e0b' },
  { index: 19, name: 'Av. Matrizes', type: 'property', color: '#dc2626', price: 300, rent: 70, ownerIndex: null, houses: 0 },
  { index: 20, name: 'Cia Navegação', type: 'company', color: '#334155', price: 220, multiplier: 25, icon: '🚢', ownerIndex: null, houses: 0 },
  { index: 21, name: 'Alameda Vetores', type: 'property', color: '#eab308', price: 330, rent: 80, ownerIndex: null, houses: 0 },
  { index: 22, name: 'Torre Infinito', type: 'property', color: '#eab308', price: 350, rent: 85, ownerIndex: null, houses: 0 },
  { index: 23, name: 'Imposto Real', type: 'tax', color: '#ef4444' },
  { index: 24, name: 'Vá para Prisão', type: 'jail', color: '#475569' },
  { index: 25, name: 'Bulevar Euler', type: 'property', color: '#16a34a', price: 380, rent: 95, ownerIndex: null, houses: 0 },
  { index: 26, name: 'Jardim Fibonacci', type: 'property', color: '#16a34a', price: 400, rent: 100, ownerIndex: null, houses: 0 },
  { index: 27, name: 'Sorte ou Revés', type: 'chance', color: '#f59e0b' },
  { index: 28, name: 'Cia Táxi Aéreo', type: 'company', color: '#334155', price: 250, multiplier: 30, icon: '🚁', ownerIndex: null, houses: 0 },
  { index: 29, name: 'Cidadela Gauss', type: 'property', color: '#6366f1', price: 440, rent: 115, ownerIndex: null, houses: 0 },
  { index: 30, name: 'Av. Newton', type: 'property', color: '#6366f1', price: 470, rent: 125, ownerIndex: null, houses: 0 },
  { index: 31, name: 'Palácio Lendário', type: 'property', color: '#6366f1', price: 520, rent: 145, ownerIndex: null, houses: 0 },
];

interface ChanceCard {
  text: string;
  kind: 'money' | 'habeas' | 'broker' | 'jail' | 'advance_start' | 'repairs' | 'birthday';
  delta: number;
}

const CHANCE_CARDS: ChanceCard[] = [
  // 13 Cartas de Sorte
  { text: 'Bônus de Olimpíada de Matemática! Receba +150 moedas.', kind: 'money', delta: 150 },
  { text: 'Prêmio de Destaque do Bimestre! Receba +200 moedas.', kind: 'money', delta: 200 },
  { text: 'Investimento rendeu bem! Receba +120 moedas.', kind: 'money', delta: 120 },
  { text: 'Monitoria premiada! Receba +180 moedas.', kind: 'money', delta: 180 },
  { text: 'Desconto no Imposto Escolar! Receba +90 moedas de restituição.', kind: 'money', delta: 90 },
  { text: 'Venceu a Feira de Ciências! Receba +250 moedas.', kind: 'money', delta: 250 },
  { text: 'Bolsa Mérito! Avance até o INÍCIO e receba +200 moedas.', kind: 'advance_start', delta: 200 },
  { text: 'Habeas Corpus! Guarde esta carta para sair da Prisão sem pagar fiança.', kind: 'habeas', delta: 0 },
  { text: 'Corretor de Imóveis! Se for preso, continua recebendo aluguel até sair da Prisão (expira ao sair).', kind: 'broker', delta: 0 },
  { text: 'Seu aniversário! Receba +40 moedas de cada outro jogador.', kind: 'birthday', delta: 40 },
  { text: 'Venda de apostilas usadas! Receba +75 moedas.', kind: 'money', delta: 75 },
  { text: 'Patrocínio do Clube de Robótica! Receba +140 moedas.', kind: 'money', delta: 140 },
  { text: 'Acerto perfeito no Desafio Relâmpago! Receba +100 moedas.', kind: 'money', delta: 100 },
  // 12 Cartas de Revés
  { text: 'Taxa de manutenção de livros! Pague 80 moedas.', kind: 'money', delta: -80 },
  { text: 'Multa de atraso na entrega! Pague 100 moedas.', kind: 'money', delta: -100 },
  { text: 'Material extra de geometria! Pague 60 moedas.', kind: 'money', delta: -60 },
  { text: 'Ordem de Detenção! Vá direto para a Prisão sem receber no Início.', kind: 'jail', delta: 0 },
  { text: 'Manutenção dos imóveis! Pague $25/casa, $90/Hotel e $160/Shopping.', kind: 'repairs', delta: 0 },
  { text: 'Reforma da quadra da escola! Pague 140 moedas.', kind: 'money', delta: -140 },
  { text: 'Perdeu a aposta no desafio! Pague 120 moedas.', kind: 'money', delta: -120 },
  { text: 'Reparo de emergência no laboratório! Pague 90 moedas.', kind: 'money', delta: -90 },
  { text: 'Taxa do passeio cultural! Pague 50 moedas.', kind: 'money', delta: -50 },
  { text: 'Quebra de equipamento na sala 3D! Pague 110 moedas.', kind: 'money', delta: -110 },
  { text: 'Excursão de Astronomia! Pague 70 moedas pela inscrição.', kind: 'money', delta: -70 },
  { text: 'Conta de energia das suas companhias! Pague 45 moedas.', kind: 'money', delta: -45 },
];

function getBailCost(player?: Pick<BoardPlayer, 'jailCount'> | null): number {
  return 50 * Math.max(1, player?.jailCount || 1);
}

function isChanceCardLucky(card: ChanceCard): boolean {
  if (card.kind === 'jail' || card.kind === 'repairs') return false;
  if (card.kind === 'habeas' || card.kind === 'broker' || card.kind === 'advance_start' || card.kind === 'birthday') return true;
  return card.delta >= 0;
}

function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
    while (true) {
      window.crypto.getRandomValues(buf);
      if (buf[0] < limit) return buf[0] % maxExclusive;
    }
  }
  return Math.floor(Math.random() * maxExclusive);
}

function rollFairDie(): number {
  return 1 + randomInt(6);
}

function createShuffledDeck(): ChanceCard[] {
  const copy = [...CHANCE_CARDS];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getBuildCost(tile: BoardTile, targetLevel?: number): number {
  const lv = targetLevel ?? (tile.houses || 0) + 1;
  const base = Math.round((tile.price || 120) * 0.45);
  if (lv >= 5) return Math.round(base * 2.6); // Shopping: muito mais caro
  if (lv === 4) return Math.round(base * 1.75); // Hotel: mais caro que casa
  return base; // Casas 1..3
}

function getTileBuildingsInvested(tile: BoardTile): number {
  const h = tile.houses || 0;
  let sum = 0;
  for (let lv = 1; lv <= h; lv++) {
    sum += getBuildCost(tile, lv);
  }
  return sum;
}

function getPropertyRent(tile: BoardTile): number {
  const base = tile.rent || 30;
  const h = tile.houses || 0;
  const mults = [1, 2, 3, 4.5, 6.5, 9];
  return Math.round(base * (mults[Math.min(5, Math.max(0, h))] || 1));
}

function createOwnerPlateTexture(ownerName: string, ownerColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = ownerColor || '#0f172a';
  ctx.fillRect(0, 0, 256, 56);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(4, 4, 248, 48);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const shortName = (ownerName || 'Dono').trim().slice(0, 14);
  ctx.fillText(shortName, 128, 29);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function getBuildingLabel(houses = 0): string {
  if (houses <= 0) return 'Terreno (sem construção)';
  if (houses === 1) return '1 Casa';
  if (houses === 2) return '2 Casas';
  if (houses === 3) return '3 Casas';
  if (houses === 4) return 'Hotel';
  return 'Shopping';
}

// Cédulas clássicas do Banco Imobiliário (cores e nomes reais)
const BANKNOTE_DENOMS = [
  { value: 500, word: 'QUINHENTOS', bg: 'linear-gradient(135deg, #f3e8ff, #e9d5ff)', border: '#7c3aed', ink: '#4c1d95' },
  { value: 200, word: 'DUZENTOS', bg: 'linear-gradient(135deg, #ffedd5, #fed7aa)', border: '#c2410c', ink: '#7c2d12' },
  { value: 100, word: 'CEM', bg: 'linear-gradient(135deg, #a7f3d0, #99f6e4)', border: '#047857', ink: '#064e3b' },
  { value: 50, word: 'CINQUENTA', bg: 'linear-gradient(135deg, #fef3c7, #fde68a)', border: '#b45309', ink: '#78350f' },
  { value: 20, word: 'VINTE', bg: 'linear-gradient(135deg, #fed7aa, #fdba74)', border: '#ea580c', ink: '#7c2d12' },
  { value: 10, word: 'DEZ', bg: 'linear-gradient(135deg, #fef08a, #fde047)', border: '#a16207', ink: '#713f12' },
  { value: 5, word: 'CINCO', bg: 'linear-gradient(135deg, #fbcfe8, #f9a8d4)', border: '#be185d', ink: '#831843' },
  { value: 1, word: 'UM', bg: 'linear-gradient(135deg, #bae6fd, #93c5fd)', border: '#0369a1', ink: '#0c4a6e' },
];

const PAWN_OFFSETS: [number, number][] = [
  [-0.34, -0.34],
  [0.34, -0.34],
  [-0.34, 0.34],
  [0.34, 0.34],
  [0, 0],
];

function getStartingMoneyForCount(count: number): number {
  if (count <= 2) return 400;
  if (count === 3) return 800;
  if (count === 4) return 1200;
  return 1500;
}

function buildDefaultBillsPacket(total: number): Record<number, number> {
  if (total <= 400) {
    return { 200: 1, 100: 1, 50: 1, 10: 3, 5: 3, 1: 5 }; // 400
  }
  if (total <= 800) {
    return { 500: 1, 200: 1, 50: 1, 10: 3, 5: 3, 1: 5 }; // 800
  }
  if (total <= 1200) {
    return { 500: 1, 100: 3, 50: 4, 10: 10, 5: 14, 1: 30 }; // 1200
  }
  return { 500: 1, 200: 2, 100: 3, 50: 4, 10: 6, 5: 6, 1: 10 }; // 1500
}

function loadSavedBillsPacket(uid: string | undefined, total: number): Record<number, number> {
  if (typeof window !== 'undefined' && uid) {
    try {
      const raw = window.localStorage.getItem(`board_saved_bills_${uid}_${total}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, number>;
        if (parsed && typeof parsed === 'object') {
          let sum = 0;
          const clean: Record<number, number> = {};
          for (const [k, v] of Object.entries(parsed)) {
            const val = Number(k);
            const cnt = Math.floor(Number(v));
            if (Number.isFinite(val) && val > 0 && Number.isFinite(cnt) && cnt >= 0) {
              clean[val] = cnt;
              sum += val * cnt;
            }
          }
          if (sum === total) return clean;
        }
      }
    } catch { /* fallback para pacote padrão */ }
  }
  return buildDefaultBillsPacket(total);
}

function saveBillsPacket(uid: string | undefined, total: number, bills: Record<number, number>) {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(`board_saved_bills_${uid}_${total}`, JSON.stringify(bills));
  } catch { /* noop */ }
}

function getTaxAmountForPlayer(playerIdx: number, tilesList: BoardTile[], startingMoney: number): number {
  const baseTax = Math.round(startingMoney * 0.10);
  const ownedAssets = tilesList
    .filter(t => t.ownerIndex === playerIdx)
    .reduce((acc, t) => acc + (t.price || 0) + getTileBuildingsInvested(t), 0);
  const assetTax = Math.round(ownedAssets * 0.05);
  return baseTax + assetTax;
}

function breakdownBanknotes(amount: number): { value: number; word: string; count: number; bg: string; border: string; ink: string }[] {
  let rem = Math.max(0, Math.floor(amount));
  const out: { value: number; word: string; count: number; bg: string; border: string; ink: string }[] = [];
  for (const d of BANKNOTE_DENOMS) {
    const count = Math.floor(rem / d.value);
    if (count > 0) {
      out.push({ ...d, count });
      rem -= count * d.value;
    }
  }
  return out;
}

function billsMapToList(counts: Record<number, number>) {
  return BANKNOTE_DENOMS
    .map(d => ({ ...d, count: counts[d.value] || 0 }))
    .filter(d => d.count > 0);
}

function sumBillsMap(counts: Record<number, number>): number {
  return Object.entries(counts).reduce((s, [val, cnt]) => s + Number(val) * (cnt || 0), 0);
}

function syncBillsToMoney(prev: Record<number, number>, targetMoney: number): Record<number, number> {
  const target = Math.max(0, Math.floor(targetMoney));
  const curSum = sumBillsMap(prev);
  const diff = target - curSum;
  if (diff === 0) return prev;

  const next: Record<number, number> = { ...prev };
  if (diff > 0) {
    for (const b of breakdownBanknotes(diff)) {
      next[b.value] = (next[b.value] || 0) + b.count;
    }
    return next;
  }

  // Pagamento automático (imposto, aluguel, etc.): usa menores notas possíveis e devolve troco
  let owed = -diff;
  const asc = [...BANKNOTE_DENOMS].sort((a, b) => a.value - b.value);
  for (const d of asc) {
    while ((next[d.value] || 0) > 0 && owed >= d.value) {
      next[d.value] -= 1;
      owed -= d.value;
    }
  }
  if (owed > 0) {
    // Quebra uma nota maior disponível
    for (const d of asc) {
      if ((next[d.value] || 0) > 0) {
        next[d.value] -= 1;
        const change = d.value - owed;
        if (change > 0) {
          for (const cb of breakdownBanknotes(change)) {
            next[cb.value] = (next[cb.value] || 0) + cb.count;
          }
        }
        owed = 0;
        break;
      }
    }
  }
  if (sumBillsMap(next) !== target) {
    const fallback: Record<number, number> = {};
    for (const b of breakdownBanknotes(target)) fallback[b.value] = b.count;
    return fallback;
  }
  return next;
}

function BanknotePaymentPicker({
  targetAmount,
  billCounts,
  confirmLabel,
  cancelLabel = 'Passar',
  onConfirm,
  onCancel,
}: {
  targetAmount: number;
  billCounts: Record<number, number>;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: (selectedBills: Record<number, number>, change: number) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState<Record<number, number>>({});
  const bills = billsMapToList(billCounts);
  const paidTotal = Object.entries(selected).reduce((sum, [val, cnt]) => sum + Number(val) * cnt, 0);
  const remaining = Math.max(0, targetAmount - paidTotal);
  const change = Math.max(0, paidTotal - targetAmount);
  const canConfirm = paidTotal >= targetAmount;

  const addBill = (val: number, maxCount: number) => {
    setSelected(prev => {
      const cur = prev[val] || 0;
      if (cur >= maxCount) return prev;
      return { ...prev, [val]: cur + 1 };
    });
  };

  const removeBill = (val: number) => {
    setSelected(prev => {
      const cur = prev[val] || 0;
      if (cur <= 1) {
        const next = { ...prev };
        delete next[val];
        return next;
      }
      return { ...prev, [val]: cur - 1 };
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem', textAlign: 'left' }}>
      <div style={{ padding: '0.6rem 0.75rem', borderRadius: '10px', background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(255,255,255,0.12)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
        <span>Total a pagar: <strong style={{ color: '#fbbf24' }}>${targetAmount}</strong></span>
        <span>
          Pago: <strong style={{ color: canConfirm ? '#4ade80' : '#f87171' }}>${paidTotal}</strong>
          {change > 0 && <span style={{ color: '#38bdf8', marginLeft: '6px' }}>(Troco: ${change})</span>}
          {!canConfirm && <span style={{ color: '#94a3b8', marginLeft: '6px' }}>(Falta: ${remaining})</span>}
        </span>
      </div>

      <div>
        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#94a3b8', marginBottom: '0.35rem' }}>
          Clique nas suas cédulas para pagar:
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', justifyContent: 'center' }}>
          {bills.map(b => {
            const used = selected[b.value] || 0;
            const left = b.count - used;
            return (
              <button
                key={b.value}
                type="button"
                disabled={left <= 0}
                onClick={() => addBill(b.value, b.count)}
                style={{ background: 'transparent', border: 'none', padding: 0, cursor: left > 0 ? 'pointer' : 'not-allowed', opacity: left > 0 ? 1 : 0.35 }}
                title={`Adicionar $${b.value} ao pagamento`}
              >
                <RealisticBanknote {...b} count={left} compact />
              </button>
            );
          })}
        </div>
      </div>

      {paidTotal > 0 && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#4ade80' }}>Cédulas entregues ao banco (clique p/ devolver):</span>
            <button type="button" onClick={() => setSelected({})} style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '0.7rem', cursor: 'pointer', textDecoration: 'underline' }}>
              Limpar
            </button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', justifyContent: 'center', padding: '0.45rem', borderRadius: '8px', background: 'rgba(34,197,94,0.08)', border: '1px dashed rgba(34,197,94,0.4)' }}>
            {Object.entries(selected).map(([valStr, cnt]) => {
              const denom = BANKNOTE_DENOMS.find(d => d.value === Number(valStr));
              if (!denom || cnt <= 0) return null;
              return (
                <button
                  key={valStr}
                  type="button"
                  onClick={() => removeBill(Number(valStr))}
                  style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer' }}
                >
                  <RealisticBanknote {...denom} count={cnt} compact />
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.2rem' }}>
        <button type="button" onClick={onCancel} className="login-btn" style={{ flex: 1, padding: '0.65rem', background: 'transparent', border: '1px solid rgba(255,255,255,0.2)' }}>
          {cancelLabel}
        </button>
        <button
          type="button"
          disabled={!canConfirm}
          onClick={() => onConfirm(selected, change)}
          className="login-btn"
          style={{ flex: 1.4, padding: '0.65rem', background: canConfirm ? '#22c55e' : 'rgba(255,255,255,0.12)', color: canConfirm ? '#000' : '#94a3b8', fontWeight: 800, border: 'none', cursor: canConfirm ? 'pointer' : 'not-allowed' }}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

function RealisticBanknote({ value, word, count, bg, border, ink, compact = false }: {
  value: number; word: string; count: number; bg: string; border: string; ink: string; compact?: boolean;
}) {
  return (
    <div
      style={{
        position: 'relative',
        minWidth: compact ? '66px' : '80px',
        padding: compact ? '0.28rem 0.36rem' : '0.36rem 0.48rem',
        borderRadius: '5px',
        background: bg,
        border: `1.5px solid ${border}`,
        color: ink,
        boxShadow: '0 2px 6px rgba(0,0,0,0.42)',
        fontFamily: 'Georgia, serif',
        textAlign: 'center',
        userSelect: 'none',
      }}
    >
      <div style={{ border: `1px solid ${border}88`, borderRadius: '3px', padding: compact ? '2px 3px' : '3px 4px', position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.46rem', fontWeight: 900, letterSpacing: '0.03em', opacity: 0.9 }}>
          <span>$</span>
          <span>BANCO IMOBILIÁRIO</span>
          <span>$</span>
        </div>
        <div style={{ fontSize: compact ? '0.95rem' : '1.15rem', fontWeight: 900, lineHeight: 1.05, margin: '1px 0' }}>
          {value}
        </div>
        <div style={{ fontSize: '0.46rem', fontWeight: 800, letterSpacing: '0.06em' }}>
          {word}
        </div>
      </div>
      <span
        style={{
          position: 'absolute',
          top: '-6px',
          right: '-6px',
          background: '#0f172a',
          color: '#fde047',
          border: '1px solid rgba(250,204,21,0.75)',
          borderRadius: '999px',
          fontSize: '0.6rem',
          fontWeight: 900,
          fontFamily: 'sans-serif',
          padding: '0 5px',
          lineHeight: 1.35,
          boxShadow: '0 2px 4px rgba(0,0,0,0.5)',
        }}
      >
        ×{count}
      </span>
    </div>
  );
}

function TitleDeedCard({ tile, compact = false }: { tile: BoardTile; compact?: boolean }) {
  if (tile.type === 'company') {
    return (
      <div style={{ background: '#f8fafc', color: '#0f172a', borderRadius: '8px', border: '2px solid #1e293b', padding: compact ? '0.55rem' : '0.75rem', textAlign: 'center', boxShadow: '0 4px 12px rgba(0,0,0,0.35)', fontFamily: 'sans-serif' }}>
        <div style={{ fontSize: compact ? '1.4rem' : '1.8rem', lineHeight: 1 }}>{tile.icon || '🏢'}</div>
        <div style={{ fontWeight: 900, fontSize: compact ? '0.78rem' : '0.9rem', marginTop: '0.25rem', textTransform: 'uppercase' }}>{tile.name}</div>
        <hr style={{ borderColor: '#cbd5e1', margin: '0.35rem 0' }} />
        <div style={{ fontSize: compact ? '0.68rem' : '0.75rem', color: '#334155', lineHeight: 1.35 }}>
          Taxa pelos dados: <strong>1 Cia: ×8 · 2 Cias: ×14</strong>
          <br />
          <span style={{ fontSize: '0.64rem', color: '#64748b' }}>(3 Cias: ×20 · 4 Cias: ×28)</span>
        </div>
        <div style={{ marginTop: '0.35rem', fontSize: compact ? '0.66rem' : '0.72rem', fontWeight: 800, color: '#059669' }}>
          Venda ao Banco: ${Math.round((tile.price || 200) * 0.75)}
        </div>
      </div>
    );
  }

  const base = tile.rent || 30;
  const levels = [
    { label: 'Aluguel Terreno', val: base },
    { label: 'C/ 1 Casa', val: Math.round(base * 2) },
    { label: 'C/ 2 Casas', val: Math.round(base * 3) },
    { label: 'C/ 3 Casas', val: Math.round(base * 4.5) },
    { label: 'C/ Hotel', val: Math.round(base * 6.5) },
    { label: 'C/ Shopping', val: Math.round(base * 9) },
  ];

  return (
    <div style={{ background: '#f8fafc', color: '#0f172a', borderRadius: '8px', border: '2px solid #1e293b', overflow: 'hidden', boxShadow: '0 4px 12px rgba(0,0,0,0.35)', fontFamily: 'sans-serif' }}>
      <div style={{ background: tile.color, color: '#fff', padding: compact ? '0.35rem 0.5rem' : '0.45rem 0.65rem', fontWeight: 900, fontSize: compact ? '0.74rem' : '0.86rem', textAlign: 'center', textTransform: 'uppercase', textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}>
        {tile.name}
      </div>
      <div style={{ padding: compact ? '0.45rem 0.55rem' : '0.55rem 0.75rem', fontSize: compact ? '0.66rem' : '0.74rem', display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {levels.map((lv, idx) => (
          <div key={lv.label} style={{ display: 'flex', justifyContent: 'space-between', fontWeight: (tile.houses || 0) === idx ? 900 : 500, color: (tile.houses || 0) === idx ? '#047857' : '#334155', background: (tile.houses || 0) === idx ? 'rgba(16,185,129,0.14)' : 'transparent', padding: '1px 4px', borderRadius: '3px' }}>
            <span>{lv.label}</span>
            <span>${lv.val}</span>
          </div>
        ))}
        <hr style={{ borderColor: '#cbd5e1', margin: '3px 0' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: compact ? '0.62rem' : '0.68rem', color: '#475569' }}>
          <span>Cada Casa</span>
          <strong>${getBuildCost(tile, 1)}</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: compact ? '0.62rem' : '0.68rem', color: '#475569' }}>
          <span>Hotel / Shopping</span>
          <strong>${getBuildCost(tile, 4)} / ${getBuildCost(tile, 5)}</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: compact ? '0.62rem' : '0.68rem', color: '#475569' }}>
          <span>Venda Terreno</span>
          <strong>${Math.round((tile.price || 100) * 0.75)}</strong>
        </div>
      </div>
    </div>
  );
}

function getTileWorldPos(index: number): THREE.Vector3 {
  // Perímetro 9x9 (32 casas: 8 passos por lado)
  const step = 1.52;
  const half = 4 * step;
  if (index <= 8) return new THREE.Vector3(half - index * step, 0.1, half);
  if (index <= 16) return new THREE.Vector3(-half, 0.1, half - (index - 8) * step);
  if (index <= 24) return new THREE.Vector3(-half + (index - 16) * step, 0.1, -half);
  return new THREE.Vector3(half, 0.1, -half + (index - 24) * step);
}

function getTileRotationY(index: number): number {
  if (index <= 8) return 0;
  if (index <= 16) return -Math.PI / 2;
  if (index <= 24) return Math.PI;
  return Math.PI / 2;
}

function createBoardTileTexture(tile: BoardTile): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bgMap: Record<BoardTile['type'], string> = {
    start: '#dcfce7',
    property: '#f8fafc',
    company: '#f1f5f9',
    chance: '#fef3c7',
    tax: '#fee2e2',
    jail: '#e2e8f0',
    parking: '#d1fae5',
  };
  ctx.fillStyle = bgMap[tile.type] || '#f8fafc';
  ctx.fillRect(0, 0, 256, 256);

  // Borda externa
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 248);

  // Faixa superior colorida
  ctx.fillStyle = tile.color;
  ctx.fillRect(8, 8, 240, 56);

  const badgeMap: Record<BoardTile['type'], string> = {
    start: 'PARTIDA',
    property: 'PROPRIEDADE',
    company: 'COMPANHIA',
    chance: 'SORTE / REVÉS',
    tax: 'IMPOSTO',
    jail: 'PRISÃO',
    parking: 'FÉRIAS',
  };
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeMap[tile.type], 128, 37);

  // Nome da casa (quebra em até 2 linhas)
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 24px sans-serif';
  const words = tile.name.split(' ');
  let line1 = '';
  let line2 = '';
  for (const w of words) {
    if ((line1 + ' ' + w).trim().length <= 14) {
      line1 = (line1 + ' ' + w).trim();
    } else {
      line2 = (line2 + ' ' + w).trim();
    }
  }
  if (line2) {
    ctx.fillText(line1, 128, 114);
    ctx.fillText(line2.slice(0, 16), 128, 146);
  } else {
    ctx.fillText(line1, 128, 128);
  }

  // Valor ou efeito na base
  ctx.font = 'bold 26px sans-serif';
  if ((tile.type === 'property' || tile.type === 'company') && tile.price) {
    ctx.fillStyle = '#059669';
    ctx.fillText(tile.icon ? `${tile.icon} $${tile.price}` : `$${tile.price}`, 128, 212);
  } else if (tile.type === 'start') {
    ctx.fillStyle = '#15803d';
    ctx.fillText('+200 MOEDAS', 128, 212);
  } else if (tile.type === 'tax') {
    ctx.fillStyle = '#dc2626';
    ctx.fillText('10% + BENS', 128, 212);
  } else if (tile.type === 'chance') {
    ctx.fillStyle = '#b45309';
    ctx.fillText('TIRE CARTA', 128, 212);
  } else if (tile.index === GOTO_JAIL_TILE_INDEX) {
    ctx.fillStyle = '#334155';
    ctx.fillText('DETENÇÃO', 128, 212);
  } else {
    ctx.fillStyle = '#475569';
    ctx.fillText('LIVRE', 128, 212);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createCenterBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#064e3b';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, 464, 464);

  ctx.save();
  ctx.translate(256, 256);
  ctx.rotate(-Math.PI / 8);
  ctx.fillStyle = 'rgba(251,191,36,0.16)';
  ctx.fillRect(-195, -58, 390, 116);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.strokeRect(-195, -58, 390, 116);
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BANCO IMOBILIÁRIO', 0, -14);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('MATH MASTERY 3D', 0, 26);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createDieFaceMaterial(value: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 120);

  const pips: Record<number, [number, number][]> = {
    1: [[64, 64]],
    2: [[34, 34], [94, 94]],
    3: [[34, 34], [64, 64], [94, 94]],
    4: [[34, 34], [94, 34], [34, 94], [94, 94]],
    5: [[34, 34], [94, 34], [64, 64], [34, 94], [94, 94]],
    6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]],
  };
  ctx.fillStyle = value === 1 ? '#dc2626' : '#0f172a';
  for (const [px, py] of pips[value] || pips[1]) {
    ctx.beginPath();
    ctx.arc(px, py, 11, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.25 });
}

type FaceMood = 'happy' | 'sad' | 'worried' | 'turn' | 'bankrupt' | 'idle';

function PlayerFaceBadge({
  player,
  photoURL,
  mood,
}: {
  player: BoardPlayer;
  photoURL?: string;
  mood: FaceMood;
}) {
  const cfg = player.avatarConfig || {};
  const isModelFile = (u?: string) => !!u && /\.(glb|gltf)(\?|$)/i.test(u);
  const modelUrl = cfg.customModelUrl || '';
  const skinUrl = [cfg.customSkinUrl, cfg.modelTextureUrl].find((u: any) => u && !isModelFile(u)) || '';

  const expr: 'normal' | 'serious' | 'sad' | 'happy' | 'smile' =
    mood === 'happy'
      ? 'happy'
      : mood === 'sad' || mood === 'bankrupt'
      ? 'sad'
      : mood === 'worried'
      ? 'serious'
      : mood === 'turn'
      ? 'smile'
      : 'normal';

  const animName =
    mood === 'happy'
      ? 'cheer'
      : mood === 'sad'
      ? 'hurt'
      : mood === 'turn'
      ? 'idle'
      : 'none';

  const badgeIcon =
    mood === 'bankrupt'
      ? '💀'
      : mood === 'happy'
      ? '😄'
      : mood === 'sad'
      ? '😥'
      : player.skipTurns > 0
      ? '⛓️'
      : mood === 'worried'
      ? '😰'
      : mood === 'turn'
      ? '🎲'
      : '';

  const animCss =
    mood === 'happy'
      ? 'faceHappyBounce 0.6s ease-in-out infinite alternate'
      : mood === 'sad'
      ? 'faceSadShake 0.45s ease-in-out infinite'
      : mood === 'turn'
      ? 'faceTurnPulse 1.6s ease-in-out infinite'
      : 'none';

  const borderCol =
    mood === 'happy'
      ? '#4ade80'
      : mood === 'sad' || mood === 'bankrupt'
      ? '#f87171'
      : mood === 'worried'
      ? '#fbbf24'
      : mood === 'turn'
      ? '#22c55e'
      : `${player.shirtColor}99`;

  return (
    <div style={{ position: 'relative', width: 42, height: 42, flexShrink: 0 }}>
      <div
        style={{
          width: 42,
          height: 42,
          borderRadius: 10,
          overflow: 'hidden',
          background: 'rgba(15,23,42,0.9)',
          border: `2px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          filter: mood === 'bankrupt' ? 'grayscale(1) brightness(0.6)' : 'none',
          animation: animCss,
        }}
      >
        {player.isCpu ? (
          modelUrl || skinUrl ? (
            <div style={{ transform: 'scale(1.65) translateY(16%)', transformOrigin: 'center center' }}>
              <MonsterThumb
                thumbKey={`face_${player.id}_${modelUrl}_${skinUrl}_${cfg.customRotY || 0}`}
                modelUrl={modelUrl}
                skinUrl={skinUrl}
                slim={cfg.gender === 'female'}
                rotY={cfg.customRotY}
                zoom={cfg.customZoom}
                size={42}
              />
            </div>
          ) : (
            <div style={{ transform: 'scale(1.75)', transformOrigin: 'center 26%' }}>
              <AvatarCharacter config={cfg} size={42} interactive={false} expression={expr} animation={animName} />
            </div>
          )
        ) : photoURL && !cfg.customModelUrl && !cfg.skinColor ? (
          <img src={photoURL} alt={player.name} style={{ width: 42, height: 42, objectFit: 'cover' }} />
        ) : (
          <div style={{ transform: 'scale(1.75)', transformOrigin: 'center 26%' }}>
            <AvatarCharacter config={cfg} size={42} interactive={false} expression={expr} animation={animName} />
          </div>
        )}
      </div>
      {badgeIcon && (
        <span
          style={{
            position: 'absolute',
            bottom: '-4px',
            right: '-5px',
            fontSize: '0.72rem',
            lineHeight: 1,
            background: '#0f172a',
            borderRadius: '999px',
            padding: '2px',
            border: `1px solid ${borderCol}`,
            boxShadow: '0 2px 5px rgba(0,0,0,0.5)',
          }}
        >
          {badgeIcon}
        </span>
      )}
    </div>
  );
}

function OrderDice3DCanvas({ dice, rolling }: { dice: [number, number]; rolling: boolean }) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ dice, rolling });
  stateRef.current = { dice, rolling };

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 30);
    camera.position.set(0, 2.3, 4.4);
    camera.lookAt(0, 0.15, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight('#ffffff', '#334155', 1.2));
    const dir = new THREE.DirectionalLight('#ffffff', 1.2);
    dir.position.set(3, 6, 4);
    scene.add(dir);

    const geo = new THREE.BoxGeometry(1.12, 1.12, 1.12);
    const mats = [3, 4, 1, 6, 2, 5].map(v => createDieFaceMaterial(v));
    const d1 = new THREE.Mesh(geo, mats);
    d1.position.set(-0.95, 0.25, 0);
    const d2 = new THREE.Mesh(geo, mats);
    d2.position.set(0.95, 0.25, 0);
    scene.add(d1, d2);

    const clock = new THREE.Clock();
    let animId = 0;
    const animate = () => {
      const dt = clock.getDelta();
      const t = clock.elapsedTime;
      const { dice: curDice, rolling: isRolling } = stateRef.current;
      if (isRolling) {
        d1.rotation.x += dt * 13;
        d1.rotation.y += dt * 10;
        d1.position.y = 0.25 + Math.abs(Math.sin(t * 9)) * 0.65;
        d2.rotation.x -= dt * 11;
        d2.rotation.z += dt * 14;
        d2.position.y = 0.25 + Math.abs(Math.cos(t * 9)) * 0.65;
      } else {
        const [rx1, ry1, rz1] = getDieRotationForValue(curDice[0]);
        const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx1, ry1, rz1));
        d1.quaternion.slerp(q1, Math.min(1, dt * 12));
        d1.position.y += (0.25 - d1.position.y) * Math.min(1, dt * 12);

        const [rx2, ry2, rz2] = getDieRotationForValue(curDice[1]);
        const q2 = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx2, ry2, rz2));
        d2.quaternion.slerp(q2, Math.min(1, dt * 12));
        d2.position.y += (0.25 - d2.position.y) * Math.min(1, dt * 12);
      }
      renderer.render(scene, camera);
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      try { renderer.forceContextLoss(); } catch {}
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, []);

  return <div ref={mountRef} style={{ width: '260px', height: '108px', margin: '0 auto 0.6rem' }} />;
}

function getDieRotationForValue(value: number): [number, number, number] {
  // Ordem dos materiais do BoxGeometry: [+X=3, -X=4, +Y=1, -Y=6, +Z=2, -Z=5]
  switch (value) {
    case 1: return [0, 0, 0];
    case 6: return [Math.PI, 0, 0];
    case 2: return [-Math.PI / 2, 0, 0];
    case 5: return [Math.PI / 2, 0, 0];
    case 3: return [0, 0, Math.PI / 2];
    case 4: return [0, 0, -Math.PI / 2];
    default: return [0, 0, 0];
  }
}

const BOARD_TUTORIAL_STEPS = [
  {
    icon: '🎯',
    title: 'Objetivo & Preparação',
    body: 'O objetivo do Banco Imobiliário 3D é administrar suas finanças para ser o último jogador restante sem falir! Antes da partida começar, você escolhe suas cédulas iniciais (separe notas menores para facilitar o troco) e todos rolam os dados para definir quem joga primeiro.',
    tip: 'Quanto mais jogadores na partida, maior o saldo inicial (de $400 com 2 jogadores até $1.500 com 5).',
  },
  {
    icon: '🎲',
    title: 'Dados, Duplas & Ponto de Partida',
    body: 'Na sua vez, role os 2 dados 3D para avançar pelo tabuleiro. Se tirar números iguais (Dupla), ganha uma jogada extra! Porém, atenção: 3 duplas seguidas levam você direto para a Prisão.',
    tip: 'Sempre que pisar ou passar pelo Início (Partida), você recebe +$200 na hora (descontando $100 se tiver empréstimo ativo).',
  },
  {
    icon: '🏠',
    title: 'Terrenos & Construções Progressivas',
    body: 'Ao cair em um terreno sem dono, você pode comprá-lo clicando nas suas cédulas até atingir o valor. Você NÃO constrói na primeira compra: para erguer Casa → 2 Casas → 3 Casas → Hotel → Shopping, é preciso revisitar o próprio terreno em rodadas futuras!',
    tip: 'Quando você revisita um terreno seu que já possui construções, lucra 5% do valor investido. Adquirir vários imóveis aumenta o aluguel que os rivais pagam ao cair lá.',
  },
  {
    icon: '✈️',
    title: 'Companhias & Impostos',
    body: 'Companhias (Ferroviária, Aviação, Navegação e Táxi Aéreo) cobram pelos dados de quem cair nelas: ×8 com 1 companhia, ×14 com 2, ×20 com 3 e ×28 com todas as 4! Quando o próprio dono cai na sua companhia, recebe 10% de dividendos.',
    tip: 'As casas de Imposto cobram uma taxa proporcional ao saldo inicial e aumentam conforme você acumula propriedades.',
  },
  {
    icon: '🚓',
    title: 'Prisão & Cartas Sorte ou Revés',
    body: 'Ao cair em Sorte ou Revés, clique no monte de cartas sobre o tabuleiro para revelar sua carta (25 cartas, incluindo Habeas Corpus e Corretor de Imóveis). Se for preso, a viatura escolta seu personagem até a Prisão (pena de 1 a 3 rodadas).',
    tip: 'Preso você NÃO recebe aluguel — salvo se tiver a carta Corretor de Imóveis (expira ao sair). Ao sair da Prisão, você ganha 1 turno de Liberdade Condicional para não voltar preso imediatamente!',
  },
  {
    icon: '🏦',
    title: 'Dívidas, Empréstimos & Falência',
    body: 'Se seu saldo ficar negativo após pagar um aluguel ou imposto, você pode pegar um Empréstimo no Banco (20% de juros, teto de $1.800 em dívida, abatido aos poucos ao passar pelo Início) ou vender uma propriedade consultando sua Carta de Posse.',
    tip: 'Se não tiver como quitar a dívida, o personagem fale e uma ambulância faz a remoção no tabuleiro.',
  },
  {
    icon: '⏱️',
    title: 'Tempo de Decisão (30s) & Velocidade',
    body: 'Para manter o jogo dinâmico, você tem 30 segundos por decisão: aos 10s o botão pisca, aos 20s toca um alerta sonoro e aos 30s o sistema age automaticamente (compras não respondidas são ignoradas para proteger seu dinheiro).',
    tip: 'Contra a CPU, use o controle no topo para pausar (⏸) ou acelerar a partida em 1x, 2x ou 3x!',
  },
];

const BOARD_HELP_TOPICS = [
  {
    id: 'overview',
    label: 'Visão Geral',
    icon: '📘',
    items: [
      { q: 'Como vencer?', a: 'Seja o último jogador ativo quando todos os outros falirem, ou acumule o maior patrimônio líquido (dinheiro + imóveis + construções - empréstimos).' },
      { q: 'Ordem dos turnos', a: 'No início da partida, todos rolam os 2 dados 3D. Quem somar mais pontos começa jogando, seguido em ordem decrescente.' },
      { q: 'Cédulas e Troco', a: 'Ao comprar terrenos, clique nas suas cédulas para pagar. Notas menores evitam depender de troco; o jogo lembra seu pacote favorito nas próximas partidas.' },
      { q: 'Timer de 30 segundos', a: 'Após 10s sem ação o botão destaca, aos 20s soa um bipe por segundo e aos 30s rola os dados automaticamente (ou recusa compras pendentes). Pausar o jogo congela o timer.' },
    ],
  },
  {
    id: 'properties',
    label: 'Terrenos & Obras',
    icon: '🏠',
    items: [
      { q: 'Compra de Terrenos', a: 'Terrenos livres podem ser comprados ao cair neles. O nome e a cor do dono ficam gravados na placa do terreno no tabuleiro.' },
      { q: 'Evolução de Construções', a: 'Ao revisitar um terreno que já é seu, você pode evoluir na ordem: Terreno → 1 Casa → 2 Casas → 3 Casas → Hotel → Shopping. O custo de obra varia conforme o valor do imóvel.' },
      { q: 'Lucro por Revisita', a: 'Cair no próprio imóvel já construído rende 5% de lucro sobre o valor total investido (terreno + edificações).' },
      { q: 'Cartas de Posse', a: 'Use o botão "Cartas de Posse" para consultar todos os valores de aluguel e obra antes de comprar, construir ou vender em caso de dívida.' },
    ],
  },
  {
    id: 'companies',
    label: 'Companhias & Impostos',
    icon: '✈️',
    items: [
      { q: 'Companhias', a: 'Quando um adversário cai na sua companhia, paga conforme a soma dos dados e quantas companhias você possui: 1 Cia (×8), 2 Cias (×14), 3 Cias (×20) ou 4 Cias (×28).' },
      { q: 'Dividendos', a: 'Se você mesmo cair em uma companhia sua, recebe 10% do valor dela em dividendos.' },
      { q: 'Impostos', a: 'Começam em 10% do valor inicial da partida e crescem gradualmente conforme os jogadores adquirem terrenos e construções.' },
    ],
  },
  {
    id: 'jail',
    label: 'Prisão & Cartas',
    icon: '🚓',
    items: [
      { q: 'Como vai para a Prisão?', a: 'Caindo na casa "Vá para Prisão", tirando carta de Ordem de Detenção ou tirando 3 duplas seguidas nos dados.' },
      { q: 'Pena e Liberdade Condicional', a: 'A 1ª prisão dura 1 rodada (fiança $50) e aumenta até o máximo de 3 rodadas. Ao sair da Prisão, você recebe 1 turno de Liberdade Condicional (paga apenas $50 de multa se cair em nova detenção naquela rodada).' },
      { q: 'Restrição de Aluguel & Corretor', a: 'Enquanto estiver preso, você NÃO recebe aluguel — a menos que tenha a carta Corretor de Imóveis (🤵), que mantém seus recebimentos ativos até você sair da Prisão.' },
      { q: 'Sorte ou Revés', a: 'São 25 cartas variadas (incluindo Habeas Corpus e Corretor de Imóveis). Na sua vez, clique no monte amarelo no centro do tabuleiro para puxar sua carta.' },
    ],
  },
  {
    id: 'bank',
    label: 'Banco & Dívidas',
    icon: '🏦',
    items: [
      { q: 'Empréstimo Bancário', a: 'Disponível pelo botão "Banco" ou ao ficar com saldo negativo (20% de juros, teto de $1.800 em dívida). Cada passagem pelo Início abate automaticamente até $100.' },
      { q: 'Venda de Posse', a: 'Em caso de dívida, você escolhe qual propriedade vender ao banco visualizando a Carta de Posse completa de cada imóvel.' },
      { q: 'Desistência', a: 'Contra a CPU, você pode assistir o restante em 3x (toca música de derrota ao final) ou ver o vencedor na hora. No PvP, pode virar espectador enquanto os amigos continuam.' },
    ],
  },
];

export default function BoardMonopoly3DGame({
  userData,
  tenantId,
  questId,
  isPvp: isPvpProp = false,
  roomId,
  playerCount = 4,
  battleMusicUrl,
  battleMusicVolume = 0.5,
  victoryMusicUrl,
  spectators = [],
  onExit,
  onCoinsUpdated,
  onQuestComplete,
}: BoardMonopoly3DGameProps) {
  const victoryAudioRef = useRef<HTMLAudioElement | null>(null);
  const endSynthStopRef = useRef<(() => void) | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const clampedCount = Math.max(2, Math.min(5, playerCount));
  const startingMoney = getStartingMoneyForCount(clampedCount);
  const isPvp = !!isPvpProp && !!roomId;
  const boardSessionKey = `board_session_${roomId || `solo_${questId || 'free'}_${userData.uid}`}`;
  const savedBoardSession = useMemo(() => {
    try {
      const raw = localStorage.getItem(boardSessionKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [boardSessionKey]);

  const [tiles, setTiles] = useState<BoardTile[]>(() =>
    Array.isArray(savedBoardSession?.tiles) && savedBoardSession.tiles.length === INITIAL_TILES.length
      ? savedBoardSession.tiles
      : INITIAL_TILES.map(t => ({ ...t }))
  );
  const [players, setPlayers] = useState<BoardPlayer[]>(() => {
    if (Array.isArray(savedBoardSession?.players) && savedBoardSession.players.length >= 2) {
      return savedBoardSession.players;
    }
    const cpuColors = ['#ef4444', '#22c55e', '#eab308', '#a855f7'];
    const list: BoardPlayer[] = [
      {
        id: userData.uid,
        name: formatAvatarDisplayName(userData),
        isCpu: false,
        money: startingMoney,
        position: 0,
        skipTurns: 0,
        jailCount: 0,
        bankrupt: false,
        shirtColor: userData.avatarConfig?.shirtColor || '#2563eb',
        avatarConfig: userData.avatarConfig || undefined,
      },
    ];
    for (let i = 1; i < clampedCount; i++) {
      list.push({
        id: `cpu_${i}`,
        name: isPvp ? `Jogador ${i + 1}` : `Monstro ${i}`,
        isCpu: !isPvp,
        money: startingMoney,
        position: 0,
        skipTurns: 0,
        jailCount: 0,
        bankrupt: false,
        shirtColor: cpuColors[i - 1],
      });
    }
    return list;
  });

  const [turnIndex, setTurnIndex] = useState<number>(() =>
    typeof savedBoardSession?.turnIndex === 'number' ? savedBoardSession.turnIndex : 0
  );
  const [liveTile, setLiveTile] = useState<{ index: number; playerName: string } | null>(() =>
    savedBoardSession?.liveTile || null
  );
  const [diceValues, setDiceValues] = useState<[number, number]>(() =>
    Array.isArray(savedBoardSession?.diceValues) && savedBoardSession.diceValues.length === 2
      ? savedBoardSession.diceValues
      : [1, 1]
  );
  const [rolling, setRolling] = useState(false);
  const [escortBusy, setEscortBusy] = useState(false);
  const [eventLog, setEventLog] = useState<string>(() =>
    typeof savedBoardSession?.eventLog === 'string' ? savedBoardSession.eventLog : 'Role os 2 dados 3D para iniciar!'
  );
  const [actionHistory, setActionHistory] = useState<string[]>(() =>
    Array.isArray(savedBoardSession?.actionHistory) ? savedBoardSession.actionHistory : []
  );
  const [pendingBuyTile, setPendingBuyTile] = useState<(BoardTile & { buyerIndex?: number }) | null>(null);
  const [pendingUpgradeTile, setPendingUpgradeTile] = useState<(BoardTile & { buyerIndex?: number }) | null>(null);
  const [showManageProps, setShowManageProps] = useState(false);
  const [showBankModal, setShowBankModal] = useState(false);
  const [pendingDebt, setPendingDebt] = useState<{ log: string; dice: [number, number]; keepTurn: boolean } | null>(null);
  const [pendingChanceCard, setPendingChanceCard] = useState<{
    playerIndex: number;
    card: ChanceCard;
    revealed: boolean;
    boardPickPending?: boolean;
    nextTiles: BoardTile[];
    nextPlayers: BoardPlayer[];
    baseLog: string;
    keepTurn?: boolean;
  } | null>(null);
  const pendingChanceCardRef = useRef(pendingChanceCard);
  pendingChanceCardRef.current = pendingChanceCard;
  const [chanceAutoCloseSec, setChanceAutoCloseSec] = useState(6);
  const applyPendingChanceCardRef = useRef<() => void>(() => {});
  useEffect(() => {
    const activeHumanReveal =
      Boolean(pendingChanceCard) &&
      !pendingChanceCard!.boardPickPending &&
      pendingChanceCard!.revealed &&
      !players[pendingChanceCard!.playerIndex]?.isCpu;
    if (!activeHumanReveal) {
      setChanceAutoCloseSec(6);
      return;
    }
    setChanceAutoCloseSec(6);
    const iv = window.setInterval(() => {
      if (gameSpeedRef.current === 0) return;
      setChanceAutoCloseSec(prev => {
        if (prev <= 1) {
          window.setTimeout(() => applyPendingChanceCardRef.current(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(iv);
  }, [pendingChanceCard, players]);
  const tilesRef = useRef(tiles);
  tilesRef.current = tiles;
  const playersRef = useRef(players);
  playersRef.current = players;
  const [winner, setWinner] = useState<BoardPlayer | null>(() => savedBoardSession?.winner || null);
  const winnerRef = useRef<BoardPlayer | null>(null);
  winnerRef.current = winner;
  const [humanLostToCpu, setHumanLostToCpu] = useState(false);
  const [humanEliminatedChoice, setHumanEliminatedChoice] = useState<{ reason: 'forfeit' | 'bankrupt' } | null>(null);
  const [spectatingCpuFinish, setSpectatingCpuFinish] = useState(false);
  const [pvpForfeitChoice, setPvpForfeitChoice] = useState(false);
  const [pvpSpectatorMode, setPvpSpectatorMode] = useState(false);
  const [tutorialStep, setTutorialStep] = useState<number | null>(null);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [helpTopicIdx, setHelpTopicIdx] = useState(0);
  const [isCompactScreen, setIsCompactScreen] = useState(
    () => typeof window !== 'undefined' && (window.innerWidth <= 960 || window.innerHeight <= 540)
  );
  const [billsExpanded, setBillsExpanded] = useState(false);

  useEffect(() => {
    const onResize = () => {
      setIsCompactScreen(window.innerWidth <= 960 || window.innerHeight <= 540);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const turnIndexRef = useRef(0);
  turnIndexRef.current = turnIndex;
  useBattleMusic(winner ? undefined : battleMusicUrl, battleMusicVolume);
  const [matchStarted, setMatchStarted] = useState<boolean>(() => Boolean(savedBoardSession?.matchStarted));
  const matchStartedRef = useRef(false);
  matchStartedRef.current = matchStarted;
  const [preGameStep, setPreGameStep] = useState<'bills' | 'order'>(() =>
    savedBoardSession?.matchStarted ? 'order' : 'bills'
  );
  const [billSelection, setBillSelection] = useState<Record<number, number>>(() => loadSavedBillsPacket(userData.uid, startingMoney));
  const [myBills, setMyBills] = useState<Record<number, number>>(() =>
    savedBoardSession?.myBills && typeof savedBoardSession.myBills === 'object'
      ? savedBoardSession.myBills
      : loadSavedBillsPacket(userData.uid, startingMoney)
  );
  const [orderRolls, setOrderRolls] = useState<Record<string, { d1: number; d2: number; total: number }>>({});
  const [rollingOrder, setRollingOrder] = useState(false);
  const [randomizingOpponents, setRandomizingOpponents] = useState(false);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const spectatorRigsRef = useRef<Map<string, ThreeAvatarRig>>(new Map());
  const [elapsedMs, setElapsedMs] = useState<number>(() =>
    typeof savedBoardSession?.elapsedMs === 'number' ? savedBoardSession.elapsedMs : 0
  );
  const elapsedMsRef = useRef(0);
  elapsedMsRef.current = elapsedMs;
  const [gameSpeed, setGameSpeed] = useState<0 | 1 | 2 | 3>(1);
  const [afkSeconds, setAfkSeconds] = useState(0);
  const afkActionRef = useRef<() => void>(() => {});
  const gameSpeedRef = useRef<0 | 1 | 2 | 3>(1);
  gameSpeedRef.current = gameSpeed;
  const gameElapsedRef = useRef(0);
  const pendingTimersRef = useRef<{ remaining: number; cb: () => void }[]>([]);
  const scheduleGameTimer = (cb: () => void, baseMs: number) => {
    pendingTimersRef.current.push({ remaining: baseMs, cb });
  };
  const matchStartRef = useRef<number | null>(
    savedBoardSession?.matchStarted ? Date.now() - (Number(savedBoardSession?.elapsedMs) || 0) : null
  );
  const exitingRef = useRef(false);
  const victoryCoinsCreditedRef = useRef(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  // Persiste sessão em andamento no localStorage (só limpa ao clicar em Sair ou Reiniciar)
  useEffect(() => {
    if (!matchStarted || exitingRef.current) return;
    try {
      localStorage.setItem(
        boardSessionKey,
        JSON.stringify({
          matchStarted: true,
          tiles,
          players,
          turnIndex,
          diceValues,
          eventLog,
          actionHistory,
          myBills,
          elapsedMs,
          liveTile,
          winner,
        })
      );
    } catch {}
  }, [boardSessionKey, matchStarted, tiles, players, turnIndex, diceValues, eventLog, actionHistory, myBills, elapsedMs, liveTile, winner]);

  useEffect(() => {
    if (!matchStarted || winner) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [matchStarted, winner]);

  const handleExitClean = () => {
    exitingRef.current = true;
    try { localStorage.removeItem(boardSessionKey); } catch {}
    onExit();
  };

  const requestExit = () => {
    if (matchStarted && !winner) {
      setShowExitConfirm(true);
      return;
    }
    handleExitClean();
  };
  const [showRanking, setShowRanking] = useState(false);
  const [rankings, setRankings] = useState<BoardRankingEntry[]>([]);
  const [topRecord, setTopRecord] = useState<BoardRankingEntry | null>(null);
  useEffect(() => {
    fetchBoardRanking(tenantId).then(list => setTopRecord(list[0] || null)).catch(() => {});
  }, [tenantId, winner]);
  const [playerMoods, setPlayerMoods] = useState<Record<string, { mood: 'happy' | 'sad'; until: number }>>({});
  const prevSnapRef = useRef<{ money: number; skipTurns: number; props: number; buildings: number }[]>([]);
  const chanceDeckRef = useRef<ChanceCard[]>(createShuffledDeck());

  useEffect(() => {
    const now = Date.now();
    const updates: Record<string, { mood: 'happy' | 'sad'; until: number }> = {};
    const curSnap = players.map((pl, idx) => {
      const owned = tiles.filter(t => t.ownerIndex === idx);
      return {
        money: pl.money,
        skipTurns: pl.skipTurns,
        props: owned.length,
        buildings: owned.reduce((acc, t) => acc + (t.houses || 0), 0),
      };
    });

    if (matchStarted && prevSnapRef.current.length === players.length) {
      players.forEach((pl, idx) => {
        const prev = prevSnapRef.current[idx];
        const cur = curSnap[idx];
        if (!prev) return;
        const gainedAsset = cur.props > prev.props || cur.buildings > prev.buildings;
        const lostAsset = cur.props < prev.props || cur.buildings < prev.buildings;
        if (lostAsset) {
          // Vender posse/imóvel para pagar dívida deixa o personagem triste/atordoado
          updates[pl.id] = { mood: 'sad', until: now + 2600 };
          if (rigsRef.current[idx]) triggerAvatarState(rigsRef.current[idx], 'stunned', 1.2);
        } else if (gainedAsset) {
          // Adquirir terreno, companhia ou construção deixa feliz, mesmo com o gasto!
          updates[pl.id] = { mood: 'happy', until: now + 2600 };
        } else if (cur.skipTurns > prev.skipTurns || cur.money < prev.money - 10) {
          updates[pl.id] = { mood: 'sad', until: now + 2600 };
        } else if (cur.money > prev.money) {
          updates[pl.id] = { mood: 'happy', until: now + 2600 };
        }
        const moneyDelta = cur.money - prev.money;
        if (moneyDelta !== 0) {
          spawnFloatingMoneySprite(idx, moneyDelta);
        }
      });
    }
    prevSnapRef.current = curSnap;
    if (Object.keys(updates).length > 0) {
      setPlayerMoods(prev => ({ ...prev, ...updates }));
      const tid = window.setTimeout(() => {
        const tNow = Date.now();
        setPlayerMoods(prev => {
          const next: Record<string, { mood: 'happy' | 'sad'; until: number }> = {};
          Object.entries(prev).forEach(([k, v]) => {
            if (v.until > tNow) next[k] = v;
          });
          return next;
        });
      }, 2700);
      return () => window.clearTimeout(tid);
    }
  }, [players, tiles, matchStarted]);

  useEffect(() => {
    if (!matchStarted) return;
    const me = players.find(p => p.id === userData.uid) || players[0];
    if (!me) return;
    setMyBills(prev => syncBillsToMoney(prev, me.money));
  }, [players, matchStarted, userData.uid]);

  const pendingWinnerCelebrationRef = useRef<BoardPlayer | null>(null);
  const victoryMusicTimerRef = useRef<number | null>(null);

  const playEndMusicLoop = (kind: 'victory' | 'defeat', volume: number): (() => void) => {
    let stopped = false;
    let timerId: number | null = null;
    let ctx: AudioContext | null = null;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return () => {};
      ctx = new AudioCtx();
      const notes =
        kind === 'victory'
          ? [
              { f: 523.25, d: 0.16, t: 0 },
              { f: 659.25, d: 0.16, t: 0.16 },
              { f: 783.99, d: 0.16, t: 0.32 },
              { f: 1046.5, d: 0.45, t: 0.48 },
              { f: 783.99, d: 0.18, t: 1.02 },
              { f: 1046.5, d: 0.65, t: 1.22 },
            ]
          : [
              { f: 440.0, d: 0.35, t: 0 },
              { f: 392.0, d: 0.35, t: 0.38 },
              { f: 349.23, d: 0.35, t: 0.76 },
              { f: 329.63, d: 0.65, t: 1.14 },
              { f: 293.66, d: 0.35, t: 1.92 },
              { f: 261.63, d: 0.35, t: 2.3 },
              { f: 220.0, d: 0.85, t: 2.68 },
            ];
      const loopMs = kind === 'victory' ? 2400 : 3900;
      const playOnce = () => {
        if (stopped || !ctx) return;
        const now = ctx.currentTime;
        notes.forEach(n => {
          if (!ctx) return;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = kind === 'victory' ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(n.f, now + n.t);
          gain.gain.setValueAtTime(0.0001, now + n.t);
          gain.gain.linearRampToValueAtTime(Math.max(0.03, Math.min(0.18, volume * 0.22)), now + n.t + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + n.t);
          osc.stop(now + n.t + n.d + 0.02);
        });
        timerId = window.setTimeout(playOnce, loopMs);
      };
      playOnce();
    } catch { /* noop */ }
    return () => {
      stopped = true;
      if (timerId !== null) window.clearTimeout(timerId);
      try { ctx?.close(); } catch { /* noop */ }
    };
  };

  const beginWinnerCelebration = (champ: BoardPlayer) => {
    const wIdx = playersRef.current.findIndex(p => p.id === champ.id);
    if (wIdx >= 0) {
      hopQueuesRef.current[wIdx] = [];
      hopAnimRef.current[wIdx] = null;
      diceAnimRef.current = 0;
      celebrationRef.current = {
        winnerIdx: wIdx,
        phase: 'walk_to_dice',
        timer: 0,
        fireworkCooldown: 0.2,
      };
    }
    fadeOutAllSounds(1200);
    const isDefeatMusic = !isPvp && (humanLostToCpu || champ.id !== userData.uid);
    if (victoryMusicTimerRef.current) window.clearTimeout(victoryMusicTimerRef.current);
    victoryMusicTimerRef.current = window.setTimeout(() => {
      try {
        if (victoryAudioRef.current) {
          victoryAudioRef.current.pause();
          victoryAudioRef.current = null;
        }
        if (endSynthStopRef.current) {
          endSynthStopRef.current();
          endSynthStopRef.current = null;
        }
        if (!isDefeatMusic && victoryMusicUrl) {
          const audio = new Audio(victoryMusicUrl);
          audio.loop = true;
          audio.volume = Math.max(0.05, Math.min(1, battleMusicVolume ?? 0.5));
          audio.play().catch(() => {});
          victoryAudioRef.current = audio;
        } else {
          endSynthStopRef.current = playEndMusicLoop(isDefeatMusic ? 'defeat' : 'victory', battleMusicVolume ?? 0.5);
        }
      } catch { /* noop */ }
    }, 650);
  };

  useEffect(() => {
    if (!winner) return;
    const hasPendingAmbulance =
      !!ambulanceAnimRef.current ||
      playersRef.current.some((p, i) => p.bankrupt && !prevBankruptRef.current[i]);
    if (hasPendingAmbulance) {
      pendingWinnerCelebrationRef.current = winner;
    } else {
      beginWinnerCelebration(winner);
    }
    return () => {
      if (victoryMusicTimerRef.current) {
        window.clearTimeout(victoryMusicTimerRef.current);
        victoryMusicTimerRef.current = null;
      }
      if (victoryAudioRef.current) {
        victoryAudioRef.current.pause();
        victoryAudioRef.current = null;
      }
      if (endSynthStopRef.current) {
        endSynthStopRef.current();
        endSynthStopRef.current = null;
      }
    };
  }, [winner, victoryMusicUrl, battleMusicVolume, humanLostToCpu]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!matchStarted || winner) return;
    if (!matchStartRef.current) matchStartRef.current = Date.now();
    const id = window.setInterval(() => {
      if (gameSpeedRef.current === 0) return;
      setElapsedMs(prev => prev + 100);
    }, 100);
    return () => window.clearInterval(id);
  }, [matchStarted, winner]);

  const rigsRef = useRef<(ThreeAvatarRig | null)[]>([]);
  const diceRefs = useRef<[THREE.Mesh | null, THREE.Mesh | null]>([null, null]);
  const diceTargetRef = useRef<[number, number]>([1, 1]);
  const housesGroupRef = useRef<THREE.Group | null>(null);
  const fireworksGroupRef = useRef<THREE.Group | null>(null);
  const fireworksRef = useRef<{ mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number; burst: boolean; color: number }[]>([]);
  const celebrationRef = useRef<{ winnerIdx: number; phase: 'walk_to_dice' | 'throw_dice' | 'celebrate'; timer: number; fireworkCooldown: number } | null>(null);
  const turnArrowRef = useRef<THREE.Group | null>(null);
  const floatingTextsRef = useRef<{ sprite: THREE.Sprite; life: number; maxLife: number }[]>([]);
  const escortAnimRef = useRef<{
    playerIdx: number;
    kind: 'police' | 'advance_start';
    waypoints: THREE.Vector3[];
    pickupSegIdx?: number;
    segIdx: number;
    segElapsed: number;
    segDuration: number;
    carGroup?: THREE.Group;
    redLight?: THREE.Mesh;
    blueLight?: THREE.Mesh;
    onComplete: () => void;
  } | null>(null);
  const sirenStopRef = useRef<(() => void) | null>(null);

  const stopPoliceSiren = () => {
    if (sirenStopRef.current) {
      try { sirenStopRef.current(); } catch { /* noop */ }
      sirenStopRef.current = null;
    }
  };

  const startPoliceSiren = () => {
    stopPoliceSiren();
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const masterGain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.value = 780;

      // Oscilação clássica de sirene policial (~620 Hz <-> ~960 Hz)
      lfo.type = 'sine';
      lfo.frequency.value = 2.4;
      lfoGain.gain.value = 180;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      masterGain.gain.value = 0.08;
      osc.connect(masterGain);
      masterGain.connect(ctx.destination);

      osc.start();
      lfo.start();
      sirenStopRef.current = () => {
        try {
          masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
          window.setTimeout(() => {
            try { osc.stop(); lfo.stop(); ctx.close(); } catch { /* noop */ }
          }, 90);
        } catch { /* noop */ }
      };
    } catch { /* noop */ }
  };

  const buildPoliceCar3D = () => {
    const car = new THREE.Group();
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.34, 1.65),
      new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.35 })
    );
    chassis.position.y = 0.28;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 0.28, 0.88),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3 })
    );
    cabin.position.set(0, 0.56, -0.08);
    const wheelGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.8 });
    [[-0.48, 0.16, 0.5], [0.48, 0.16, 0.5], [-0.48, 0.16, -0.5], [0.48, 0.16, -0.5]].forEach(([wx, wy, wz]) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, wy, wz);
      car.add(w);
    });
    const redMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 1.2 });
    const blueMat = new THREE.MeshStandardMaterial({ color: '#3b82f6', emissive: '#3b82f6', emissiveIntensity: 1.2 });
    const redLight = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.16), redMat);
    redLight.position.set(-0.18, 0.74, -0.06);
    const blueLight = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 0.16), blueMat);
    blueLight.position.set(0.18, 0.74, -0.06);
    car.add(chassis, cabin, redLight, blueLight);
    return { car, redLight, blueLight };
  };

  const buildShortestTilePath = (startTile: number, endTile: number, totalTiles: number): THREE.Vector3[] => {
    const s = ((startTile % totalTiles) + totalTiles) % totalTiles;
    const e = ((endTile % totalTiles) + totalTiles) % totalTiles;
    const cwDist = (e - s + totalTiles) % totalTiles;
    const ccwDist = (s - e + totalTiles) % totalTiles;
    const step = cwDist <= ccwDist ? 1 : -1;
    const steps = Math.min(cwDist, ccwDist);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const idx = (s + i * step + totalTiles) % totalTiles;
      const tp = getTileWorldPos(idx);
      pts.push(new THREE.Vector3(tp.x, 0.1, tp.z));
    }
    return pts;
  };

  const startAmbulanceSiren = (): (() => void) | undefined => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return undefined;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const masterGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 660;
      masterGain.gain.value = 0.07;
      osc.connect(masterGain);
      masterGain.connect(ctx.destination);
      osc.start();
      let high = false;
      const iv = window.setInterval(() => {
        high = !high;
        try { osc.frequency.setValueAtTime(high ? 880 : 660, ctx.currentTime); } catch { /* noop */ }
      }, 340);
      return () => {
        window.clearInterval(iv);
        try {
          masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
          window.setTimeout(() => {
            try { osc.stop(); ctx.close(); } catch { /* noop */ }
          }, 90);
        } catch { /* noop */ }
      };
    } catch {
      return undefined;
    }
  };

  const buildAmbulance3D = () => {
    const amb = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 0.56, 1.8),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3 })
    );
    body.position.y = 0.42;
    const redMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35 });
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.12, 0.42), redMat);
    crossH.position.set(0, 0.46, -0.15);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.34, 0.14), redMat);
    crossV.position.set(0, 0.46, -0.15);
    const roofCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.14), redMat);
    roofCrossH.position.set(0, 0.72, -0.15);
    const roofCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.42), redMat);
    roofCrossV.position.set(0, 0.72, -0.15);
    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.24, 0.08),
      new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.2 })
    );
    windshield.position.set(0, 0.52, 0.88);
    const wheelGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.8 });
    [[-0.5, 0.16, 0.55], [0.5, 0.16, 0.55], [-0.5, 0.16, -0.55], [0.5, 0.16, -0.55]].forEach(([wx, wy, wz]) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, wy, wz);
      amb.add(w);
    });
    const lightA = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.1, 0.14),
      new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 1.5 })
    );
    lightA.position.set(-0.18, 0.76, 0.45);
    const lightB = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.1, 0.14),
      new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1.2 })
    );
    lightB.position.set(0.18, 0.76, 0.45);
    amb.add(body, crossH, crossV, roofCrossH, roofCrossV, windshield, lightA, lightB);
    return { amb, lightA, lightB };
  };

  const ambulanceAnimRef = useRef<{
    playerIdx: number;
    phase: 'kneel_cry' | 'collapse' | 'to_player' | 'to_start' | 'mourn_pause' | 'mourn_headshake' | 'turn_clockwise';
    timer: number;
    waypoints: THREE.Vector3[];
    toStartWaypoints: THREE.Vector3[];
    segIdx: number;
    segElapsed: number;
    segDuration: number;
    ambGroup?: THREE.Group;
    lightA?: THREE.Mesh;
    lightB?: THREE.Mesh;
    stopSiren?: () => void;
  } | null>(null);
  const prevBankruptRef = useRef<boolean[]>([]);

  const startBankruptcyAmbulance = (playerIdx: number, tileIdx: number) => {
    const totalTiles = tilesRef.current.length;
    const toPlayer = buildShortestTilePath(0, tileIdx, totalTiles);
    const toStart = buildShortestTilePath(tileIdx, 0, totalTiles);
    if (ambulanceAnimRef.current?.ambGroup && sceneRef.current) {
      sceneRef.current.remove(ambulanceAnimRef.current.ambGroup);
      ambulanceAnimRef.current.stopSiren?.();
    }
    const rig = rigsRef.current[playerIdx];
    if (rig) {
      rig.group.visible = true;
      rig.state = 'stunned';
    }
    ambulanceAnimRef.current = {
      playerIdx,
      phase: 'kneel_cry',
      timer: 0,
      waypoints: toPlayer.length > 1 ? toPlayer : [getTileWorldPos(0), getTileWorldPos(tileIdx)],
      toStartWaypoints: toStart.length > 1 ? toStart : [getTileWorldPos(tileIdx), getTileWorldPos(0)],
      segIdx: 0,
      segElapsed: 0,
      segDuration: 0.085,
    };
  };

  const startPoliceEscort = (playerIdx: number, fromTile: number, onComplete: () => void) => {
    const scene = sceneRef.current;
    const totalTiles = tilesRef.current.length;
    const toPlayer = buildShortestTilePath(JAIL_TILE_INDEX, fromTile, totalTiles);
    const toJail = buildShortestTilePath(fromTile, JAIL_TILE_INDEX, totalTiles);
    const pickupSegIdx = Math.max(0, toPlayer.length - 1);
    const waypoints = [...toPlayer, ...toJail.slice(1)];
    if (!scene || waypoints.length <= 1) {
      onComplete();
      return;
    }
    const { car, redLight, blueLight } = buildPoliceCar3D();
    car.position.copy(waypoints[0]);
    scene.add(car);
    startPoliceSiren();
    setEscortBusy(true);
    escortAnimRef.current = {
      playerIdx,
      kind: 'police',
      waypoints,
      pickupSegIdx,
      segIdx: 0,
      segElapsed: 0,
      segDuration: 0.085,
      carGroup: car,
      redLight,
      blueLight,
      onComplete,
    };
  };

  const startAdvanceToStartAnim = (playerIdx: number, fromTile: number, onComplete: () => void) => {
    const totalTiles = tilesRef.current.length;
    const waypoints: THREE.Vector3[] = [];
    let cur = ((fromTile % totalTiles) + totalTiles) % totalTiles;
    const p0 = getTileWorldPos(cur);
    waypoints.push(new THREE.Vector3(p0.x, 0.1, p0.z));
    let guard = 0;
    while (cur !== 0 && guard < totalTiles) {
      cur = (cur + 1) % totalTiles;
      const tp = getTileWorldPos(cur);
      waypoints.push(new THREE.Vector3(tp.x, 0.1, tp.z));
      guard += 1;
    }
    if (waypoints.length <= 1) {
      onComplete();
      return;
    }
    setEscortBusy(true);
    escortAnimRef.current = {
      playerIdx,
      kind: 'advance_start',
      waypoints,
      segIdx: 0,
      segElapsed: 0,
      segDuration: 0.085,
      onComplete,
    };
  };

  const spawnFloatingMoneySprite = (playerIdx: number, delta: number) => {
    const scene = sceneRef.current;
    const rig = rigsRef.current[playerIdx];
    if (!scene || !rig || delta === 0) return;

    const isGain = delta > 0;
    const text = `${isGain ? '+' : '-'}$${Math.abs(delta).toLocaleString('pt-BR')}`;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, 256, 80);
    ctx.font = '900 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text, 128, 42);
    ctx.fillStyle = isGain ? '#4ade80' : '#f87171';
    ctx.fillText(text, 128, 42);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 1, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.2, 0.7, 1);
    sprite.renderOrder = 25;
    sprite.position.set(
      rig.group.position.x,
      rig.group.position.y + 2.25,
      rig.group.position.z
    );
    scene.add(sprite);
    floatingTextsRef.current.push({ sprite, life: 0, maxLife: 1.65 });
  };
  const diceAnimRef = useRef(0);
  const dicePhysRef = useRef<{
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    angVel: THREE.Vector3;
    restPos: THREE.Vector3;
  }[]>([
    { pos: new THREE.Vector3(-0.72, 0.42, 0.15), vel: new THREE.Vector3(), angVel: new THREE.Vector3(), restPos: new THREE.Vector3(-0.72, 0.42, 0.15) },
    { pos: new THREE.Vector3(0.72, 0.42, -0.15), vel: new THREE.Vector3(), angVel: new THREE.Vector3(), restPos: new THREE.Vector3(0.72, 0.42, -0.15) },
  ]);
  const rollingRef = useRef(false);
  rollingRef.current = rolling;
  const hopQueuesRef = useRef<{ target: THREE.Vector3; onReach?: () => void }[][]>([[], [], [], [], []]);
  const hopAnimRef = useRef<({ from: THREE.Vector3; to: THREE.Vector3; elapsed: number; duration: number; onReach?: () => void } | null)[]>([
    null,
    null,
    null,
    null,
    null,
  ]);
  const roomChannelRef = useRef<any>(null);

  // Sincronização PvP (inclui reconexão automática se a página recarregar ou a internet oscilar)
  useEffect(() => {
    if (!roomId) return;
    const ch = supabase.channel(`board_room_${roomId}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'board_sync' }, ({ payload }: any) => {
      if (payload?.tiles) setTiles(payload.tiles);
      if (payload?.players) setPlayers(payload.players);
      if (typeof payload?.turnIndex === 'number') setTurnIndex(payload.turnIndex);
      if (payload?.diceValues) setDiceValues(payload.diceValues);
      if (payload?.eventLog) setEventLog(payload.eventLog);
      if (Array.isArray(payload?.actionHistory)) setActionHistory(payload.actionHistory);
      if (payload?.liveTile) setLiveTile(payload.liveTile);
      if (typeof payload?.elapsedMs === 'number') setElapsedMs(payload.elapsedMs);
      if (payload?.winner) setWinner(payload.winner);
      if (payload?.matchStarted) {
        setMatchStarted(true);
        setPreGameStep('order');
      }
    });
    ch.on('broadcast', { event: 'board_sync_request' }, () => {
      if (!matchStartedRef.current || !roomChannelRef.current) return;
      roomChannelRef.current.send({
        type: 'broadcast',
        event: 'board_sync',
        payload: {
          matchStarted: true,
          tiles: tilesRef.current,
          players: playersRef.current,
          turnIndex,
          diceValues,
          eventLog,
          actionHistory,
          elapsedMs: elapsedMsRef.current,
          liveTile,
          winner: winnerRef.current || null,
        },
      });
    });
    ch.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        ch.send({ type: 'broadcast', event: 'board_sync_request', payload: { uid: userData.uid } });
      }
    });
    roomChannelRef.current = ch;
    return () => {
      supabase.removeChannel(ch);
      roomChannelRef.current = null;
    };
  }, [roomId]);

  const broadcastState = (
    nextTiles: BoardTile[],
    nextPlayers: BoardPlayer[],
    nextTurn: number,
    dice: [number, number],
    log: string,
    winnerPlayer?: BoardPlayer | null
  ) => {
    if (isPvp && roomChannelRef.current) {
      roomChannelRef.current.send({
        type: 'broadcast',
        event: 'board_sync',
        payload: { matchStarted: matchStartedRef.current, tiles: nextTiles, players: nextPlayers, turnIndex: nextTurn, diceValues: dice, eventLog: log, winner: winnerPlayer || null },
      });
    }
  };

  // Inicializa cena única Three.js (Tabuleiro + 2 Dados + até 4 Avatares como pinos)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;
    scene.background = null;

    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 100);
    camera.position.set(0, 15.2, 16.5);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2.2;
    controls.target.set(0, 0.3, 0);

    scene.add(new THREE.HemisphereLight('#f8fafc', '#1e293b', 1.0));
    const dir = new THREE.DirectionalLight('#ffffff', 1.25);
    dir.position.set(8, 15, 10);
    dir.castShadow = true;
    scene.add(dir);

    // Base verde central do tabuleiro com logotipo (9x9)
    const centerBoard = new THREE.Mesh(
      new THREE.BoxGeometry(13.8, 0.25, 13.8),
      new THREE.MeshStandardMaterial({ map: createCenterBoardTexture(), roughness: 0.7 })
    );
    centerBoard.position.y = -0.15;
    centerBoard.receiveShadow = true;
    scene.add(centerBoard);

    // 32 Casas 3D no perímetro com CanvasTexture descritiva
    INITIAL_TILES.forEach(t => {
      const pos = getTileWorldPos(t.index);
      const tileMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.42, 0.16, 1.42),
        new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.55 })
      );
      tileMesh.position.set(pos.x, 0, pos.z);
      tileMesh.receiveShadow = true;
      scene.add(tileMesh);

      const topPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(1.38, 1.38),
        new THREE.MeshStandardMaterial({ map: createBoardTileTexture(t), roughness: 0.45 })
      );
      topPlane.rotation.x = -Math.PI / 2;
      topPlane.rotation.z = getTileRotationY(t.index);
      topPlane.position.set(pos.x, 0.085, pos.z);
      topPlane.receiveShadow = true;
      scene.add(topPlane);
    });

    // 2 Dados 3D com números/pips reais (1 a 6) no centro do tabuleiro
    const dieGeo = new THREE.BoxGeometry(0.76, 0.76, 0.76);
    const dieMaterials = [3, 4, 1, 6, 2, 5].map(v => createDieFaceMaterial(v));
    const d1 = new THREE.Mesh(dieGeo, dieMaterials);
    d1.position.set(-0.68, 0.42, 0);
    d1.castShadow = true;
    const d2 = new THREE.Mesh(dieGeo, dieMaterials);
    d2.position.set(0.68, 0.42, 0);
    d2.castShadow = true;
    scene.add(d1, d2);
    diceRefs.current = [d1, d2];

    const housesGroup = new THREE.Group();
    scene.add(housesGroup);
    housesGroupRef.current = housesGroup;

    const fireworksGroup = new THREE.Group();
    scene.add(fireworksGroup);
    fireworksGroupRef.current = fireworksGroup;

    // Seta 3D dourada sobre a cabeça do jogador da vez
    const turnArrow = new THREE.Group();
    const arrowMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#f59e0b',
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const arrowCone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.42, 8), arrowMat);
    arrowCone.rotation.x = Math.PI;
    const arrowShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.34, 8), arrowMat);
    arrowShaft.position.y = 0.34;
    turnArrow.add(arrowCone, arrowShaft);
    turnArrow.visible = false;
    scene.add(turnArrow);
    turnArrowRef.current = turnArrow;

    // Monte de Cartas "Sorte ou Revés" no centro do tabuleiro (clicável pelo jogador!)
    const deckGroup = new THREE.Group();
    deckGroup.position.set(-2.45, 0.08, -1.65);
    deckGroup.rotation.y = 0.35;
    let deckTopCard: THREE.Mesh | null = null;
    for (let c = 0; c < 4; c++) {
      const cardMat = new THREE.MeshStandardMaterial({
        color: c === 3 ? '#f59e0b' : '#fef3c7',
        emissive: '#000000',
        roughness: 0.45,
      });
      const cardMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.35, 0.04, 0.9),
        cardMat
      );
      cardMesh.position.y = c * 0.042;
      cardMesh.castShadow = true;
      deckGroup.add(cardMesh);
      if (c === 3) deckTopCard = cardMesh;
    }
    scene.add(deckGroup);

    const deckRaycaster = new THREE.Raycaster();
    const onCanvasPointerDown = (e: PointerEvent) => {
      const pc = pendingChanceCardRef.current;
      if (!pc?.boardPickPending) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      deckRaycaster.setFromCamera(ndc, camera);
      const hits = deckRaycaster.intersectObject(deckGroup, true);
      if (hits.length > 0) {
        setPendingChanceCard(prev => (prev ? { ...prev, boardPickPending: false, revealed: true } : null));
      }
    };
    renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);

    // Cria até 5 Avatares reais / Monstros como Pinos no Tabuleiro
    let disposed = false;
    const savedActiveMatch = Boolean(savedBoardSession?.matchStarted);
    const initialList = playersRef.current;
    rigsRef.current = new Array(initialList.length).fill(null);
    const pawnOffsets = PAWN_OFFSETS;

    if (savedActiveMatch) {
      // Sessão restaurada: mantém ordem, nomes, monstros e posições exatas no tabuleiro
      initialList.forEach(async (pl, idx) => {
        const tp = getTileWorldPos(pl.position || 0);
        const off = pawnOffsets[idx] || [0, 0];
        let rig: ThreeAvatarRig;
        if (!pl.isCpu && pl.id === userData.uid) {
          rig = await loadRealPlayerAvatarRig(userData, 1.1, false);
        } else if (pl.isCpu && pl.avatarConfig) {
          rig = await loadMonsterRig({ id: pl.id, name: pl.name, config: pl.avatarConfig }, 1.1);
        } else {
          rig = buildSingleSceneAvatar({ shirtColor: pl.shirtColor, hairColor: '#1e293b' }, 1.1);
        }
        if (disposed) return;
        rig.basePosition.set(tp.x + off[0], 0.1, tp.z + off[1]);
        rig.group.position.copy(rig.basePosition);
        if (pl.bankrupt) rig.group.visible = false;
        scene.add(rig.group);
        rigsRef.current[idx] = rig;
      });
    } else {
      const startPos = getTileWorldPos(0);

      loadRealPlayerAvatarRig(userData, 1.1, false).then(rig => {
        if (disposed) return;
        rig.basePosition.set(startPos.x + pawnOffsets[0][0], 0.1, startPos.z + pawnOffsets[0][1]);
        rig.group.position.copy(rig.basePosition);
        scene.add(rig.group);
        rigsRef.current[0] = rig;
      });

      if (isPvp) {
        for (let idx = 1; idx < clampedCount; idx++) {
          const rig = buildSingleSceneAvatar({ shirtColor: players[idx].shirtColor, hairColor: '#1e293b' }, 1.1);
          rig.basePosition.set(startPos.x + pawnOffsets[idx][0], 0.1, startPos.z + pawnOffsets[idx][1]);
          rig.group.position.copy(rig.basePosition);
          scene.add(rig.group);
          rigsRef.current[idx] = rig;
        }
      } else {
        fetchMissionOrRandomMonsters(questId, clampedCount - 1).then(async monsters => {
          if (disposed) return;
          setPlayers(prev =>
            prev.map((pl, idx) =>
              idx > 0 && monsters[idx - 1]
                ? { ...pl, name: monsters[idx - 1].name, avatarConfig: monsters[idx - 1].config }
                : pl
            )
          );
          for (let idx = 1; idx < clampedCount; idx++) {
            const m = monsters[idx - 1];
            const rig = m
              ? await loadMonsterRig(m, 1.1)
              : buildSingleSceneAvatar({ shirtColor: players[idx].shirtColor, hairColor: '#1e293b' }, 1.1);
            if (disposed) return;
            rig.basePosition.set(startPos.x + pawnOffsets[idx][0], 0.1, startPos.z + pawnOffsets[idx][1]);
            rig.group.position.copy(rig.basePosition);
            scene.add(rig.group);
            rigsRef.current[idx] = rig;
          }
        });
      }
    }

    const onResize = () => {
      if (!el) return;
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();
    let animId = 0;
    const animate = () => {
      const rawDt = Math.min(clock.getDelta(), 0.05);
      const speed = gameSpeedRef.current;
      const dt = rawDt * speed;
      gameElapsedRef.current += dt;
      const elapsed = gameElapsedRef.current;

      if (dt > 0 && pendingTimersRef.current.length > 0) {
        const dtMs = dt * 1000;
        const stillPending: { remaining: number; cb: () => void }[] = [];
        const ready: (() => void)[] = [];
        for (const t of pendingTimersRef.current) {
          t.remaining -= dtMs;
          if (t.remaining <= 0) ready.push(t.cb);
          else stillPending.push(t);
        }
        pendingTimersRef.current = stillPending;
        ready.forEach(cb => cb());
      }

      if (diceAnimRef.current > 0) {
        diceAnimRef.current = Math.max(0, diceAnimRef.current - dt);
        const settleT = diceAnimRef.current < 0.34 ? 1 - diceAnimRef.current / 0.34 : 0;

        diceRefs.current.forEach((die, i) => {
          const phys = dicePhysRef.current[i];
          if (!die || !phys) return;
          if (settleT === 0) {
            phys.vel.y -= 24 * dt;
            phys.pos.addScaledVector(phys.vel, dt);
            if (phys.pos.y < 0.42) {
              phys.pos.y = 0.42;
              phys.vel.y = Math.abs(phys.vel.y) * 0.48;
              phys.vel.x *= 0.65;
              phys.vel.z *= 0.65;
              phys.angVel.multiplyScalar(0.68);
            }
            // Mantém os dados dentro do centro do tabuleiro
            phys.pos.x = Math.max(-2.6, Math.min(2.6, phys.pos.x));
            phys.pos.z = Math.max(-2.6, Math.min(2.6, phys.pos.z));
            die.position.copy(phys.pos);
            die.rotation.x += phys.angVel.x * dt;
            die.rotation.y += phys.angVel.y * dt;
            die.rotation.z += phys.angVel.z * dt;
          } else {
            const [rx, ry, rz] = getDieRotationForValue(diceTargetRef.current[i]);
            const targetQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
            die.quaternion.slerp(targetQuat, Math.min(1, dt * 14));
            die.position.lerp(phys.restPos, Math.min(1, dt * 10));
          }
        });
      } else if (!celebrationRef.current) {
        if (diceRefs.current[0]) {
          const [rx, ry, rz] = getDieRotationForValue(diceTargetRef.current[0]);
          diceRefs.current[0].rotation.set(rx, ry, rz);
          diceRefs.current[0].position.copy(dicePhysRef.current[0].restPos);
        }
        if (diceRefs.current[1]) {
          const [rx, ry, rz] = getDieRotationForValue(diceTargetRef.current[1]);
          diceRefs.current[1].rotation.set(rx, ry, rz);
          diceRefs.current[1].position.copy(dicePhysRef.current[1].restPos);
        }
      }

      // Animação dos pinos pulando casa por casa (sem flicker entre casas)
      rigsRef.current.forEach((rig, idx) => {
        if (!rig) return;
        let hop = hopAnimRef.current[idx];
        if (!hop && hopQueuesRef.current[idx] && hopQueuesRef.current[idx].length > 0) {
          const nextStep = hopQueuesRef.current[idx].shift()!;
          const nextTarget = nextStep.target;
          hop = {
            from: rig.group.position.clone(),
            to: nextTarget,
            elapsed: 0,
            duration: 0.32,
            onReach: nextStep.onReach,
          };
          hopAnimRef.current[idx] = hop;
          rig.state = 'walk';
          const dx = nextTarget.x - hop.from.x;
          const dz = nextTarget.z - hop.from.z;
          if (Math.hypot(dx, dz) > 0.05) {
            rig.group.rotation.y = Math.atan2(dx, dz);
          }
        }

        const rigDt = celebrationRef.current?.winnerIdx === idx ? rawDt : dt;
        const rigElapsed = celebrationRef.current?.winnerIdx === idx ? clock.elapsedTime : elapsed;

        if (hop) {
          hop.elapsed += dt;
          const t = Math.min(1, hop.elapsed / hop.duration);
          const arcY = hop.to.y + Math.sin(t * Math.PI) * 0.72;
          rig.group.position.lerpVectors(hop.from, hop.to, t);
          rig.group.position.y = arcY;
          rig.basePosition.copy(rig.group.position);
          updateAvatarRigAnimation(rig, rigDt, rigElapsed);
          // Reaplica altura do arco após updateAvatarRigAnimation para evitar flicker de 1 frame
          rig.group.position.y = arcY;

          if (t >= 1) {
            rig.group.position.copy(hop.to);
            rig.basePosition.copy(hop.to);
            const doneCb = hop.onReach;
            hopAnimRef.current[idx] = null;
            if (doneCb) doneCb();

            // Inicia imediatamente o próximo pulo no mesmo frame para evitar pausa/flicker entre casas
            if (hopQueuesRef.current[idx] && hopQueuesRef.current[idx].length > 0) {
              const nextStep = hopQueuesRef.current[idx].shift()!;
              const nextTarget = nextStep.target;
              hopAnimRef.current[idx] = {
                from: hop.to.clone(),
                to: nextTarget,
                elapsed: 0,
                duration: 0.32,
                onReach: nextStep.onReach,
              };
              rig.state = 'walk';
              const dx = nextTarget.x - hop.to.x;
              const dz = nextTarget.z - hop.to.z;
              if (Math.hypot(dx, dz) > 0.05) {
                rig.group.rotation.y = Math.atan2(dx, dz);
              }
            } else if (rig.state === 'walk') {
              rig.state = 'idle';
            }
          }
        } else {
          if (celebrationRef.current?.winnerIdx !== idx && escortAnimRef.current?.playerIdx !== idx && ambulanceAnimRef.current?.playerIdx !== idx) {
            rig.group.position.lerp(rig.basePosition, Math.min(1, dt * 8));
          }
          if (ambulanceAnimRef.current?.playerIdx !== idx) {
            updateAvatarRigAnimation(rig, rigDt, rigElapsed);
          }
        }
      });

      // Animação dramática de falência + resgate pela ambulância (a partir do Início, ida e volta pela melhor rota)
      const amb = ambulanceAnimRef.current;
      if (amb) {
        const wRig = rigsRef.current[amb.playerIdx];
        const lerpYaw = (cur: number, target: number, alpha: number) => {
          const diff = ((target - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          return cur + diff * Math.min(1, alpha);
        };
        const lookAtTarget = (targetPos: THREE.Vector3, alpha: number) => {
          playersRef.current.forEach((sp, sIdx) => {
            if (sp.bankrupt || sIdx === amb.playerIdx) return;
            const sRig = rigsRef.current[sIdx];
            if (!sRig) return;
            const dx = targetPos.x - sRig.group.position.x;
            const dz = targetPos.z - sRig.group.position.z;
            if (Math.hypot(dx, dz) > 0.05) {
              const targetYaw = Math.atan2(dx, dz);
              sRig.group.rotation.y = lerpYaw(sRig.group.rotation.y, targetYaw, alpha);
            }
          });
        };

        amb.timer += rawDt;
        if (amb.phase === 'kneel_cry') {
          if (wRig) {
            wRig.group.visible = true;
            const p = Math.min(1, amb.timer / 2.2);
            wRig.group.position.y = 0.1 - p * 0.28;
            if (wRig.head) {
              wRig.head.rotation.x = p * 0.55;
              wRig.head.rotation.y = Math.sin(amb.timer * 10) * 0.45;
            }
            if (wRig.leftArm) wRig.leftArm.rotation.x = -p * 1.1;
            if (wRig.rightArm) wRig.rightArm.rotation.x = -p * 1.1;
            lookAtTarget(wRig.group.position, rawDt * 4.5);
          }
          if (amb.timer >= 2.4) {
            amb.phase = 'collapse';
            amb.timer = 0;
          }
        } else if (amb.phase === 'collapse') {
          if (wRig) {
            const p = Math.min(1, amb.timer / 0.9);
            wRig.group.rotation.x = -p * (Math.PI / 2);
            wRig.group.position.y = 0.22;
            if (wRig.head) wRig.head.rotation.set(0, 0, 0);
            lookAtTarget(wRig.group.position, rawDt * 4.5);
          }
          if (amb.timer >= 1.25) {
            const { amb: ambObj, lightA, lightB } = buildAmbulance3D();
            ambObj.position.copy(amb.waypoints[0]);
            scene.add(ambObj);
            amb.ambGroup = ambObj;
            amb.lightA = lightA;
            amb.lightB = lightB;
            amb.stopSiren = startAmbulanceSiren();
            amb.segIdx = 0;
            amb.segElapsed = 0;
            amb.phase = 'to_player';
          }
        } else if (amb.phase === 'to_player' || amb.phase === 'to_start') {
          const pts = amb.phase === 'to_player' ? amb.waypoints : amb.toStartWaypoints;
          amb.segElapsed += rawDt;
          while (amb.segElapsed >= amb.segDuration && amb.segIdx < pts.length - 1) {
            amb.segElapsed -= amb.segDuration;
            amb.segIdx += 1;
          }
          if (amb.ambGroup) {
            const blink = Math.sin(clock.elapsedTime * 20) > 0;
            if (amb.lightA) (amb.lightA.material as THREE.MeshStandardMaterial).emissiveIntensity = blink ? 2.5 : 0.2;
            if (amb.lightB) (amb.lightB.material as THREE.MeshStandardMaterial).emissiveIntensity = blink ? 0.2 : 2.5;
            // Todos os sobreviventes acompanham a ambulância com os olhos em silêncio
            lookAtTarget(amb.ambGroup.position, rawDt * 7);
          }
          if (amb.segIdx >= pts.length - 1) {
            if (amb.phase === 'to_player') {
              if (wRig) {
                wRig.group.visible = false;
                wRig.group.rotation.x = 0;
                if (wRig.head) wRig.head.rotation.set(0, 0, 0);
                if (wRig.leftArm) wRig.leftArm.rotation.x = 0;
                if (wRig.rightArm) wRig.rightArm.rotation.x = 0;
              }
              amb.segIdx = 0;
              amb.segElapsed = 0;
              amb.phase = 'to_start';
            } else {
              if (amb.ambGroup) {
                scene.remove(amb.ambGroup);
                amb.ambGroup.traverse((obj: any) => {
                  if (obj.geometry) obj.geometry.dispose?.();
                  if (obj.material) obj.material.dispose?.();
                });
                amb.ambGroup = undefined;
              }
              amb.stopSiren?.();
              amb.stopSiren = undefined;
              // Pausa em silêncio olhando o ponto onde a ambulância saiu do mapa
              amb.phase = 'mourn_pause';
              amb.timer = 0;
            }
          } else if (amb.ambGroup) {
            const pA = pts[amb.segIdx];
            const pB = pts[amb.segIdx + 1];
            const t = Math.min(1, amb.segElapsed / amb.segDuration);
            amb.ambGroup.position.lerpVectors(pA, pB, t);
            const dx = pB.x - pA.x;
            const dz = pB.z - pA.z;
            if (Math.hypot(dx, dz) > 0.01) {
              amb.ambGroup.rotation.y = Math.atan2(dx, dz);
            }
          }
        } else if (amb.phase === 'mourn_pause') {
          if (amb.timer >= 1.4) {
            // Após o silêncio, lamentam cabisbaixos balançando a cabeça de um lado para o outro
            const mournUpdates: Record<string, { mood: 'happy' | 'sad'; until: number }> = {};
            const untilMs = Date.now() + 2800;
            playersRef.current.forEach((sp, sIdx) => {
              if (!sp.bankrupt && sIdx !== amb.playerIdx) {
                mournUpdates[sp.id] = { mood: 'sad', until: untilMs };
                if (rigsRef.current[sIdx]) {
                  triggerAvatarState(rigsRef.current[sIdx], 'mourn', 2.5);
                }
              }
            });
            if (Object.keys(mournUpdates).length > 0) {
              setPlayerMoods(prev => ({ ...prev, ...mournUpdates }));
            }
            amb.phase = 'mourn_headshake';
            amb.timer = 0;
          }
        } else if (amb.phase === 'mourn_headshake') {
          if (amb.timer >= 2.6) {
            amb.phase = 'turn_clockwise';
            amb.timer = 0;
          }
        } else if (amb.phase === 'turn_clockwise') {
          const totalTiles = tilesRef.current.length || 32;
          playersRef.current.forEach((sp, sIdx) => {
            if (sp.bankrupt || sIdx === amb.playerIdx) return;
            const sRig = rigsRef.current[sIdx];
            if (!sRig) return;
            const curPos = getTileWorldPos(sp.position);
            const nextPos = getTileWorldPos((sp.position + 1) % totalTiles);
            const cwYaw = Math.atan2(nextPos.x - curPos.x, nextPos.z - curPos.z);
            sRig.group.rotation.y = lerpYaw(sRig.group.rotation.y, cwYaw, rawDt * 8);
          });
          if (amb.timer >= 0.65) {
            ambulanceAnimRef.current = null;
            if (pendingWinnerCelebrationRef.current) {
              const champ = pendingWinnerCelebrationRef.current;
              pendingWinnerCelebrationRef.current = null;
              beginWinnerCelebration(champ);
            }
          }
        }
      }

      // Animação da viatura policial (reverso até a Prisão) ou corrida rápida até o Início
      const esc = escortAnimRef.current;
      if (esc) {
        esc.segElapsed += dt;
        while (esc.segElapsed >= esc.segDuration && esc.segIdx < esc.waypoints.length - 1) {
          esc.segElapsed -= esc.segDuration;
          esc.segIdx += 1;
        }
        const rig = rigsRef.current[esc.playerIdx];
        if (esc.segIdx >= esc.waypoints.length - 1) {
          const endPos = esc.waypoints[esc.waypoints.length - 1];
          const off = PAWN_OFFSETS[esc.playerIdx] || [0, 0];
          if (rig) {
            rig.group.position.set(endPos.x + off[0], 0.1, endPos.z + off[1]);
            rig.basePosition.copy(rig.group.position);
            rig.state = esc.kind === 'police' ? 'stunned' : 'celebrate';
          }
          if (esc.carGroup) {
            scene.remove(esc.carGroup);
            esc.carGroup.traverse((obj: any) => {
              if (obj.geometry) obj.geometry.dispose?.();
              if (obj.material) obj.material.dispose?.();
            });
          }
          const cb = esc.onComplete;
          escortAnimRef.current = null;
          stopPoliceSiren();
          setEscortBusy(false);
          cb();
        } else {
          const pA = esc.waypoints[esc.segIdx];
          const pB = esc.waypoints[esc.segIdx + 1];
          const t = Math.min(1, esc.segElapsed / esc.segDuration);
          const pos = new THREE.Vector3().lerpVectors(pA, pB, t);
          const dx = pB.x - pA.x;
          const dz = pB.z - pA.z;
          const yaw = Math.hypot(dx, dz) > 0.01 ? Math.atan2(dx, dz) : 0;

          if (esc.kind === 'police' && esc.carGroup) {
            esc.carGroup.position.copy(pos);
            esc.carGroup.rotation.y = yaw;
            const blink = Math.sin(clock.elapsedTime * 22) > 0;
            if (esc.redLight) (esc.redLight.material as THREE.MeshStandardMaterial).emissiveIntensity = blink ? 2.4 : 0.2;
            if (esc.blueLight) (esc.blueLight.material as THREE.MeshStandardMaterial).emissiveIntensity = blink ? 0.2 : 2.4;
            if (rig && esc.segIdx >= (esc.pickupSegIdx ?? 0)) {
              rig.group.position.set(pos.x, 0.24, pos.z);
              rig.basePosition.copy(rig.group.position);
              rig.group.rotation.y = yaw;
              rig.state = 'stunned';
            }
          } else if (rig) {
            rig.group.position.set(pos.x, 0.1, pos.z);
            rig.basePosition.copy(rig.group.position);
            rig.group.rotation.y = yaw;
            rig.state = 'walk';
          }
        }
      }

      // Atualiza seta 3D acima da cabeça do jogador da vez
      const arrow = turnArrowRef.current;
      if (arrow) {
        const activeRig = rigsRef.current[turnIndexRef.current];
        const showArrow = matchStartedRef.current && !winnerRef.current && !!activeRig && activeRig.group.visible;
        arrow.visible = showArrow;
        if (showArrow && activeRig) {
          arrow.position.set(
            activeRig.group.position.x,
            activeRig.group.position.y + 2.55 + Math.sin(clock.elapsedTime * 4.5) * 0.14,
            activeRig.group.position.z
          );
          arrow.rotation.y += rawDt * 2.2;
        }
      }

      // Atualiza textos flutuantes de +$ / -$ acima da cabeça dos personagens
      if (floatingTextsRef.current.length > 0) {
        const keepTexts: typeof floatingTextsRef.current = [];
        for (const ft of floatingTextsRef.current) {
          ft.life += rawDt;
          ft.sprite.position.y += rawDt * 1.15;
          const mat = ft.sprite.material as THREE.SpriteMaterial;
          mat.opacity = Math.max(0, 1 - ft.life / ft.maxLife);
          if (ft.life < ft.maxLife) {
            keepTexts.push(ft);
          } else {
            scene.remove(ft.sprite);
            mat.map?.dispose();
            mat.dispose();
          }
        }
        floatingTextsRef.current = keepTexts;
      }

      try {
        // Animação de celebração do vencedor no centro do tabuleiro + fogos de artifício 3D
        const cel = celebrationRef.current;
        if (cel) {
          cel.timer += rawDt;
          const wRig = rigsRef.current[cel.winnerIdx];
          if (wRig) {
            wRig.group.visible = true;
            if (cel.phase === 'walk_to_dice') {
              const targetCenter = new THREE.Vector3(0, 0.1, 0.85);
              const cur = wRig.group.position;
              const dx = targetCenter.x - cur.x;
              const dz = targetCenter.z - cur.z;
              const dist = Math.hypot(dx, dz);
              wRig.state = 'walk';
              if (dist > 0.15 && cel.timer < 5) {
                const step = Math.min(dist, rawDt * 4.2);
                cur.x += (dx / dist) * step;
                cur.z += (dz / dist) * step;
                cur.y = 0.1 + Math.abs(Math.sin(cel.timer * 10)) * 0.18;
                wRig.basePosition.copy(cur);
                wRig.group.rotation.y = Math.atan2(dx, dz);
              } else {
                cur.set(0, 0.1, 0.85);
                wRig.basePosition.copy(cur);
                wRig.group.rotation.y = Math.PI;
                cel.phase = 'throw_dice';
                cel.timer = 0;
              }
            } else if (cel.phase === 'throw_dice') {
              wRig.state = 'celebrate';
              wRig.group.rotation.y = 0;
              diceRefs.current.forEach((die, i) => {
                if (!die) return;
                if (cel.timer < 0.45) {
                  const p = cel.timer / 0.45;
                  const handTarget = new THREE.Vector3(i === 0 ? -0.35 : 0.35, 1.35, 0.45);
                  die.position.lerp(handTarget, Math.min(1, p * 0.35 + 0.15));
                } else {
                  die.position.y += rawDt * 18;
                  die.position.x += (i === 0 ? -1 : 1) * rawDt * 1.4;
                  die.rotation.x += rawDt * 14;
                  die.rotation.z += rawDt * 12;
                  if (die.position.y > 26) die.visible = false;
                }
              });
              if (cel.timer >= 1.9) {
                cel.phase = 'celebrate';
                cel.timer = 0;
              }
            } else {
              wRig.state = 'celebrate';
              wRig.group.position.lerp(new THREE.Vector3(0, 0.1, 0), Math.min(1, rawDt * 4));
              wRig.basePosition.copy(wRig.group.position);
              wRig.group.rotation.y = 0;
            }
          }

          // Lança fogos de artifício contínuos ao redor do vencedor
          const fg = fireworksGroupRef.current;
          if (fg && (cel.phase === 'celebrate' || cel.phase === 'throw_dice')) {
            cel.fireworkCooldown -= rawDt;
            if (cel.fireworkCooldown <= 0) {
              cel.fireworkCooldown = 0.42;
              const colors = [0xfbbf24, 0x22c55e, 0x38bdf8, 0xf43f5e, 0xa855f7, 0xf97316];
              const col = colors[Math.floor(Math.random() * colors.length)];
              const rocket = new THREE.Mesh(
                new THREE.SphereGeometry(0.11, 8, 8),
                new THREE.MeshBasicMaterial({ color: col })
              );
              const angle = Math.random() * Math.PI * 2;
              const rad = 2.2 + Math.random() * 2.8;
              rocket.position.set(Math.cos(angle) * rad, 0.4, Math.sin(angle) * rad);
              fg.add(rocket);
              fireworksRef.current.push({
                mesh: rocket,
                vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 8.5 + Math.random() * 3.5, (Math.random() - 0.5) * 1.2),
                life: 0,
                maxLife: 1.4,
                burst: false,
                color: col,
              });
            }
          }
        }

        // Atualiza física dos fogos e faíscas
        const fg = fireworksGroupRef.current;
        if (fg && fireworksRef.current.length > 0) {
          const nextFw: typeof fireworksRef.current = [];
          for (const fw of fireworksRef.current) {
            fw.life += rawDt;
            fw.vel.y -= 7.5 * rawDt;
            fw.mesh.position.addScaledVector(fw.vel, rawDt);
            if (!fw.burst && fw.vel.y <= 1.2) {
              fg.remove(fw.mesh);
              fw.mesh.geometry.dispose();
              (fw.mesh.material as THREE.Material).dispose();
              for (let s = 0; s < 14; s++) {
                const spark = new THREE.Mesh(
                  new THREE.SphereGeometry(0.08, 6, 6),
                  new THREE.MeshBasicMaterial({ color: fw.color, transparent: true, opacity: 1 })
                );
                spark.position.copy(fw.mesh.position);
                fg.add(spark);
                const theta = Math.random() * Math.PI * 2;
                const phi = Math.random() * Math.PI;
                const spd = 2.5 + Math.random() * 3.8;
                nextFw.push({
                  mesh: spark,
                  vel: new THREE.Vector3(
                    Math.sin(phi) * Math.cos(theta) * spd,
                    Math.cos(phi) * spd + 1.5,
                    Math.sin(phi) * Math.sin(theta) * spd
                  ),
                  life: 0,
                  maxLife: 1.1,
                  burst: true,
                  color: fw.color,
                });
              }
            } else if (fw.life < fw.maxLife) {
              if (fw.burst) {
                const mat = fw.mesh.material as THREE.MeshBasicMaterial;
                mat.opacity = Math.max(0, 1 - fw.life / fw.maxLife);
              }
              nextFw.push(fw);
            } else {
              fg.remove(fw.mesh);
              fw.mesh.geometry.dispose();
              (fw.mesh.material as THREE.Material).dispose();
            }
          }
          fireworksRef.current = nextFw;
        }

        // Destaca a carta do topo quando o jogador humano precisa clicar no monte Sorte ou Revés
        if (deckTopCard) {
          const waitingDeck = !!pendingChanceCardRef.current?.boardPickPending;
          deckTopCard.position.y = waitingDeck ? 0.126 + Math.abs(Math.sin(elapsed * 5)) * 0.16 : 3 * 0.042;
          const mat = deckTopCard.material as THREE.MeshStandardMaterial;
          mat.emissive.set(waitingDeck ? '#b45309' : '#000000');
        }

        spectatorRigsRef.current.forEach(sRig => {
          updateAvatarRigAnimation(sRig, rawDt, clock.elapsedTime);
        });

        controls.update();
        renderer.render(scene, camera);
      } catch {
        // Ignora erro transitório de frame para não interromper o loop 3D
      }
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      stopPoliceSiren();
      ambulanceAnimRef.current?.stopSiren?.();
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
      controls.dispose();
      try { renderer.forceContextLoss(); } catch {}
      renderer.dispose();
      spectatorRigsRef.current.clear();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [clampedCount, isPvp, questId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let cancelled = false;
    spectators.forEach(async (sp, i) => {
      if (!sp?.uid || spectatorRigsRef.current.has(sp.uid)) return;
      const idx = spectatorRigsRef.current.size + i;
      const slotX = ((idx % 5) - 2) * 2.2;
      const rig = await loadRealPlayerAvatarRig(
        { uid: sp.uid, name: sp.name || 'Espectador', avatarConfig: sp.avatarConfig } as any,
        1.45,
        true
      );
      if (cancelled || !sceneRef.current || spectatorRigsRef.current.has(sp.uid)) return;
      rig.basePosition.set(slotX, 0, -10.8);
      rig.group.position.copy(rig.basePosition);
      rig.group.rotation.y = 0;
      sceneRef.current.add(rig.group);
      spectatorRigsRef.current.set(sp.uid, rig);
    });
    return () => {
      cancelled = true;
    };
  }, [spectators]);

  // Atualiza posição 3D dos pinos e casas construídas
  useEffect(() => {
    const offsets = PAWN_OFFSETS;
    players.forEach((p, idx) => {
      const wasBankrupt = prevBankruptRef.current[idx] || false;
      if (p.bankrupt && !wasBankrupt) {
        startBankruptcyAmbulance(idx, p.position);
      }
      const rig = rigsRef.current[idx];
      if (!rig) return;
      if (ambulanceAnimRef.current?.playerIdx !== idx) {
        rig.group.visible = !p.bankrupt;
      }
      if (ambulanceAnimRef.current?.playerIdx === idx || escortAnimRef.current || celebrationRef.current || rollingRef.current || hopAnimRef.current[idx] || (hopQueuesRef.current[idx]?.length || 0) > 0) {
        return;
      }
      const pos = getTileWorldPos(p.position);
      rig.basePosition.set(pos.x + offsets[idx][0], 0.1, pos.z + offsets[idx][1]);
    });
    prevBankruptRef.current = players.map(p => p.bankrupt);

    const hg = housesGroupRef.current;
    if (hg) {
      while (hg.children.length > 0) hg.remove(hg.children[0]);
      tiles.forEach(t => {
        if (t.ownerIndex !== null && t.ownerIndex !== undefined) {
          const pos = getTileWorldPos(t.index);
          const ownerObj = players[t.ownerIndex];
          const ownerColor = ownerObj?.shirtColor || '#fbbf24';
          const ownerName = ownerObj?.name || 'Dono';
          const rotY = getTileRotationY(t.index);

          // Placa com cor + nome do dono gravado no terreno do tabuleiro
          const ownerPlate = new THREE.Mesh(
            new THREE.PlaneGeometry(1.42, 0.28),
            new THREE.MeshStandardMaterial({ map: createOwnerPlateTexture(ownerName, ownerColor), roughness: 0.4 })
          );
          ownerPlate.rotation.x = -Math.PI / 2;
          ownerPlate.rotation.z = rotY;
          const edgeOffset = new THREE.Vector3(0, 0, 0.56).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
          ownerPlate.position.set(pos.x + edgeOffset.x, 0.095, pos.z + edgeOffset.z);
          hg.add(ownerPlate);

          const level = t.houses || 0;
          if (level === 0) {
            // Terreno vazio: apenas a placa de posse com o nome do dono acima
          } else if (level <= 3) {
            for (let h = 0; h < level; h++) {
              const bx = pos.x - 0.34 + h * 0.32;
              const house = new THREE.Mesh(
                new THREE.BoxGeometry(0.2, 0.18, 0.2),
                new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.4 })
              );
              house.position.set(bx, 0.18, pos.z + 0.52);
              const roof = new THREE.Mesh(
                new THREE.ConeGeometry(0.16, 0.12, 4),
                new THREE.MeshStandardMaterial({ color: ownerColor, roughness: 0.35 })
              );
              roof.rotation.y = Math.PI / 4;
              roof.position.set(bx, 0.33, pos.z + 0.52);
              hg.add(house, roof);
            }
          } else if (level === 4) {
            // Hotel (prédio vermelho com topo dourado)
            const hotel = new THREE.Mesh(
              new THREE.BoxGeometry(0.36, 0.42, 0.28),
              new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35 })
            );
            hotel.position.set(pos.x, 0.3, pos.z + 0.52);
            const crown = new THREE.Mesh(
              new THREE.BoxGeometry(0.38, 0.07, 0.3),
              new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.3 })
            );
            crown.position.set(pos.x, 0.54, pos.z + 0.52);
            hg.add(hotel, crown);
          } else {
            // Shopping (torre roxa com cúpula ciano)
            const shop = new THREE.Mesh(
              new THREE.BoxGeometry(0.46, 0.58, 0.34),
              new THREE.MeshStandardMaterial({ color: '#9333ea', roughness: 0.3 })
            );
            shop.position.set(pos.x, 0.38, pos.z + 0.52);
            const dome = new THREE.Mesh(
              new THREE.ConeGeometry(0.26, 0.18, 4),
              new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.25 })
            );
            dome.rotation.y = Math.PI / 4;
            dome.position.set(pos.x, 0.76, pos.z + 0.52);
            hg.add(shop, dome);
          }
        }
      });
    }
  }, [players, tiles]);

  const advanceTurn = (currIdx: number, list: BoardPlayer[]): number => {
    let next = (currIdx + 1) % list.length;
    for (let i = 0; i < list.length; i++) {
      if (!list[next].bankrupt) return next;
      next = (next + 1) % list.length;
    }
    return 0;
  };

  const pushLog = (msg: string) => {
    setEventLog(msg);
    setActionHistory(prev => [msg, ...prev].slice(0, 4));
  };

  const drawChanceCard = (): ChanceCard => {
    if (chanceDeckRef.current.length === 0) {
      chanceDeckRef.current = createShuffledDeck();
    }
    return chanceDeckRef.current.shift()!;
  };

  const liquidateCpuIfInDebt = (playerIdx: number, tilesList: BoardTile[], playersList: BoardPlayer[]): { tiles: BoardTile[]; players: BoardPlayer[]; soldNotes: string[] } => {
    const nextTiles = [...tilesList];
    const nextPlayers = playersList.map(p => ({ ...p }));
    const pl = nextPlayers[playerIdx];
    const soldNotes: string[] = [];

    if (!pl || pl.money >= 0) return { tiles: nextTiles, players: nextPlayers, soldNotes };

    // 1. CPU tenta pegar empréstimo bancário (20% juros, teto $1.800 de dívida) antes de vender imóveis
    while (pl.money < 0 && (pl.loanDebt || 0) <= 1560) {
      const loanAmount = pl.money < -200 && (pl.loanDebt || 0) <= 1320 ? 400 : 200;
      const withInterest = Math.round(loanAmount * 1.2);
      pl.money += loanAmount;
      pl.loanDebt = (pl.loanDebt || 0) + withInterest;
      soldNotes.push(`pegou empréstimo de $${loanAmount} (dívida +$${withInterest})`);
    }

    // 2. Vende construções (casas/hotéis/shoppings) pela metade do valor de construção
    for (let i = 0; i < nextTiles.length && pl.money < 0; i++) {
      const t = nextTiles[i];
      if (t.ownerIndex === playerIdx && (t.houses || 0) > 0) {
        let h = t.houses || 0;
        while (h > 0 && pl.money < 0) {
          pl.money += Math.round(getBuildCost(t, h) * 0.5);
          h -= 1;
        }
        nextTiles[i] = { ...t, houses: h };
        soldNotes.push(`vendeu imóveis de ${t.name}`);
      }
    }

    // 3. Vende terrenos ao banco (75% do valor) se ainda estiver negativo
    for (let i = 0; i < nextTiles.length && pl.money < 0; i++) {
      const t = nextTiles[i];
      if (t.ownerIndex === playerIdx) {
        pl.money += Math.round((t.price || 100) * 0.75);
        nextTiles[i] = { ...t, ownerIndex: null, houses: 0 };
        soldNotes.push(`vendeu ${t.name} ao banco`);
      }
    }

    if (pl.money < 0) {
      pl.bankrupt = true;
    }
    return { tiles: nextTiles, players: nextPlayers, soldNotes };
  };

  const finalizeTurn = (
    nextTiles: BoardTile[],
    nextPlayers: BoardPlayer[],
    log: string,
    dice: [number, number] = diceValues,
    keepTurn = false,
    skipDebtModal = false
  ) => {
    let resolvedTiles = nextTiles;
    let resolvedPlayers = nextPlayers;
    let finalLog = log;

    const currentPl = resolvedPlayers[turnIndex];
    if (currentPl && currentPl.money < 0 && !currentPl.isCpu && !skipDebtModal && !pendingDebt) {
      const ownsAnything = resolvedTiles.some(t => t.ownerIndex === turnIndex);
      const canBorrow = (currentPl.loanDebt || 0) <= 1560;
      if (ownsAnything || canBorrow) {
        setTiles(resolvedTiles);
        setPlayers(resolvedPlayers);
        setPendingDebt({ log: finalLog, dice, keepTurn });
        setEventLog(`⚠️ Saldo negativo ($${currentPl.money})! Escolha uma posse para vender ou faça um empréstimo no Banco.`);
        return;
      }
      resolvedPlayers = resolvedPlayers.map((p, idx) => (idx === turnIndex ? { ...p, bankrupt: true } : p));
      finalLog += ' — FALIU!';
    } else if (currentPl && currentPl.money < 0 && currentPl.isCpu) {
      const liq = liquidateCpuIfInDebt(turnIndex, resolvedTiles, resolvedPlayers);
      resolvedTiles = liq.tiles;
      resolvedPlayers = liq.players;
      if (liq.soldNotes.length > 0) {
        finalLog += ` (${liq.soldNotes.join(', ')}${resolvedPlayers[turnIndex].bankrupt ? ' — FALIU!' : ''})`;
      }
    }

    const alive = resolvedPlayers.filter(p => !p.bankrupt);
    if (alive.length === 1) {
      const champ = alive[0];
      const finalMs = elapsedMsRef.current;
      setElapsedMs(finalMs);
      if (!isPvp && champ.id !== userData.uid) setHumanLostToCpu(true);
      setWinner(champ);
      pushLog(`${champ.name} venceu o Banco Imobiliário 3D!`);
      broadcastState(resolvedTiles, resolvedPlayers, turnIndex, dice, `${champ.name} venceu o Banco Imobiliário 3D!`, champ);
      const myIdx = resolvedPlayers.findIndex(p => p.id === userData.uid);
      const myPlayer = myIdx >= 0 ? resolvedPlayers[myIdx] : resolvedPlayers[0];
      const myOwned = resolvedTiles.filter(t => t.ownerIndex === myIdx);
      const myTotalBuildings = myOwned.reduce((acc, t) => acc + (t.houses || 0), 0);
      const myHouses = myOwned.reduce((acc, t) => acc + ((t.houses || 0) <= 3 ? (t.houses || 0) : 0), 0);
      const myHotels = myOwned.filter(t => (t.houses || 0) === 4).length;
      const myShoppings = myOwned.filter(t => (t.houses || 0) === 5).length;
      const myNetWorth =
        (myPlayer?.money || 0) -
        (myPlayer?.loanDebt || 0) +
        myOwned.reduce((acc, t) => acc + (t.price || 0) + getTileBuildingsInvested(t), 0);
      recordBoardMatchResult({
        studentId: userData.uid,
        studentName: formatAvatarDisplayName(userData),
        classId: userData.classId,
        photoURL: userData.photoURL,
        won: champ.id === userData.uid,
        netWorth: myNetWorth,
        cash: myPlayer?.money || 0,
        durationMs: finalMs,
        propertiesOwned: myOwned.length,
        totalBuildings: myTotalBuildings,
        housesBuilt: myHouses,
        hotelsBuilt: myHotels,
        shoppingsBuilt: myShoppings,
        tenantId,
      }).then(() => {
        fetchBoardRanking(tenantId).then(list => setTopRecord(list[0] || null)).catch(() => {});
      });
      if (champ.id === userData.uid && userData?.uid && !victoryCoinsCreditedRef.current) {
        const winCoins = Math.max(0, Math.round(myNetWorth));
        if (winCoins > 0) {
          victoryCoinsCreditedRef.current = true;
          supabase.rpc('collect_combat_coin', { p_student_id: userData.uid, p_value: winCoins }).then(({ data }: any) => {
            if (data?.ok && typeof data?.coins === 'number') {
              userData.coins = data.coins;
              onCoinsUpdated?.(data.coins);
            }
          }, () => {});
          pushLog(`🪙 ${champ.name} recebeu +${winCoins.toLocaleString('pt-BR')} moedas na conta (Patrimônio + Caixa)!`);
        }
      }
      onQuestComplete?.(champ.id === userData.uid, Math.max(100, champ.money));
    } else {
      const cleanedPlayers = resolvedPlayers.map((p, idx) =>
        idx === turnIndex && !keepTurn ? { ...p, jailImmunityTurns: 0 } : p
      );
      const nextTurn = keepTurn && !cleanedPlayers[turnIndex].bankrupt ? turnIndex : advanceTurn(turnIndex, cleanedPlayers);
      setTurnIndex(nextTurn);
      pushLog(finalLog);
      broadcastState(resolvedTiles, cleanedPlayers, nextTurn, dice, finalLog);
      const myIdxNow = cleanedPlayers.findIndex(p => p.id === userData.uid);
      if (myIdxNow >= 0 && cleanedPlayers[myIdxNow]?.bankrupt) {
        if (!isPvp && !humanLostToCpu && !spectatingCpuFinish) {
          setHumanLostToCpu(true);
          setHumanEliminatedChoice({ reason: 'bankrupt' });
        } else if (isPvp && !pvpSpectatorMode) {
          setPvpForfeitChoice(true);
        }
      }
    }
    setTiles(resolvedTiles);
    setPlayers(resolvedPlayers);
  };

  const handlePayBail = () => {
    if (rolling || winner || pendingBuyTile || pendingUpgradeTile || pendingChanceCard) return;
    const active = players[turnIndex];
    const bail = getBailCost(active);
    if (!active || active.skipTurns <= 0 || active.money < bail) return;
    const hadBroker = (active.brokerCards || 0) > 0;
    const updated = players.map((p, idx) =>
      idx === turnIndex
        ? { ...p, money: p.money - bail, skipTurns: 0, brokerCards: Math.max(0, (p.brokerCards || 0) - 1), jailImmunityTurns: 1 }
        : p
    );
    setPlayers(updated);
    pushLog(`${active.name} pagou $${bail} de fiança e saiu da Prisão${hadBroker ? ' (Corretor expirou)' : ''}! Agora role os dados.`);
  };

  const handleUseHabeasCorpus = () => {
    if (rolling || winner || pendingBuyTile || pendingUpgradeTile || pendingChanceCard) return;
    const active = players[turnIndex];
    if (!active || active.skipTurns <= 0 || (active.habeasCorpus || 0) <= 0) return;
    const hadBroker = (active.brokerCards || 0) > 0;
    const updated = players.map((p, idx) =>
      idx === turnIndex
        ? { ...p, habeasCorpus: (p.habeasCorpus || 1) - 1, skipTurns: 0, brokerCards: Math.max(0, (p.brokerCards || 0) - 1), jailImmunityTurns: 1 }
        : p
    );
    setPlayers(updated);
    pushLog(`${active.name} usou a carta Habeas Corpus e saiu da Prisão${hadBroker ? ' (Corretor expirou)' : ''}! Role os dados.`);
  };

  const handleRollDice = () => {
    if (escortAnimRef.current || gameSpeedRef.current === 0 || rollingRef.current || rolling || winner || pendingBuyTile || pendingUpgradeTile || pendingChanceCard || pendingDebt) return;
    const rollerIdx = turnIndex;
    const activePlayer = playersRef.current[rollerIdx] || players[rollerIdx];
    if (!activePlayer || activePlayer.bankrupt) return;

    rollingRef.current = true;
    setRolling(true);
    hopQueuesRef.current[rollerIdx] = [];
    hopAnimRef.current[rollerIdx] = null;
    setEventLog(`🎲 ${activePlayer.name} lançou os dados...`);
    diceAnimRef.current = 1.55;
    dicePhysRef.current = [
      {
        pos: new THREE.Vector3(-1.35, 2.35, -0.7),
        vel: new THREE.Vector3(0.6 + Math.random() * 0.5, 2.4, 0.5 + Math.random() * 0.5),
        angVel: new THREE.Vector3(14 + Math.random() * 8, 12 + Math.random() * 8, 13 + Math.random() * 7),
        restPos: new THREE.Vector3(-0.72, 0.42, 0.15),
      },
      {
        pos: new THREE.Vector3(1.35, 2.5, 0.7),
        vel: new THREE.Vector3(-0.6 - Math.random() * 0.5, 2.8, -0.5 - Math.random() * 0.5),
        angVel: new THREE.Vector3(-15 - Math.random() * 7, 14 + Math.random() * 7, -12 - Math.random() * 8),
        restPos: new THREE.Vector3(0.72, 0.42, -0.15),
      },
    ];

    const d1 = rollFairDie();
    const d2 = rollFairDie();
    const total = d1 + d2;
    const isDoubles = d1 === d2;
    diceTargetRef.current = [d1, d2];
    setDiceValues([d1, d2]);

    let startCreditedInStep = false;
    let startLoanPaid = 0;

    const creditPassStartNow = () => {
      if (startCreditedInStep) return;
      startCreditedInStep = true;
      const curList = playersRef.current;
      const curMover = curList[rollerIdx];
      if (!curMover) return;
      const curDebt = curMover.loanDebt || 0;
      startLoanPaid = curDebt > 0 ? Math.min(curDebt, 100) : 0;
      const nextList = curList.map((p, idx) =>
        idx === rollerIdx
          ? { ...p, money: p.money + 200 - startLoanPaid, loanDebt: curDebt - startLoanPaid }
          : p
      );
      playersRef.current = nextList;
      setPlayers(nextList);
      setPlayerMoods(prev => ({ ...prev, [curMover.id]: { mood: 'happy', until: Date.now() + 2200 } }));
      if (rigsRef.current[rollerIdx]) triggerAvatarState(rigsRef.current[rollerIdx], 'celebrate', 1.0);
      setEventLog(`🎉 ${curMover.name} passou pelo Início e recebeu +$200${startLoanPaid > 0 ? ` (-$${startLoanPaid} empréstimo)` : ''}!`);
    };

    const resolveLandingOnTile = (
      oldPos: number,
      basePlayers: BoardPlayer[],
      logPrefix: string,
      nextDoublesCount: number,
      allowExtraTurn: boolean
    ) => {
      rollingRef.current = false;
      setRolling(false);
      const latestTiles = tilesRef.current;
      const mover = basePlayers[rollerIdx];
      const newPos = (oldPos + total) % latestTiles.length;
      const passedStart = oldPos + total >= latestTiles.length;
      let paidLoanOnStart = startLoanPaid;
      let nextLoanDebt = mover.loanDebt || 0;
      let newMoney = mover.money;
      if (passedStart && !startCreditedInStep) {
        if (nextLoanDebt > 0) {
          paidLoanOnStart = Math.min(nextLoanDebt, 100);
          nextLoanDebt -= paidLoanOnStart;
        }
        newMoney += 200 - paidLoanOnStart;
      }
      let log = `${logPrefix}${passedStart ? ` (passou pelo Início +200${paidLoanOnStart > 0 ? `, -$${paidLoanOnStart} empréstimo` : ''})` : ''}. `;

      const landed = latestTiles[newPos];
      let nextTiles = [...latestTiles];
      let nextPlayers = basePlayers.map((p, idx) =>
        idx === rollerIdx ? { ...p, position: newPos, money: newMoney, loanDebt: nextLoanDebt, consecutiveDoubles: nextDoublesCount } : p
      );

      if (landed.type === 'tax') {
        const taxAmt = getTaxAmountForPlayer(rollerIdx, nextTiles, startingMoney);
        newMoney -= taxAmt;
        log += `Pagou $${taxAmt} de ${landed.name}.`;
        setPlayerMoods(prev => ({ ...prev, [mover.id]: { mood: 'sad', until: Date.now() + 2600 } }));
        if (rigsRef.current[rollerIdx]) triggerAvatarState(rigsRef.current[rollerIdx], 'stunned', 1.2);
      } else if (landed.index === GOTO_JAIL_TILE_INDEX) {
        if ((nextPlayers[rollerIdx].jailImmunityTurns || 0) > 0) {
          newMoney -= 50;
          nextPlayers[rollerIdx] = { ...nextPlayers[rollerIdx], money: newMoney, jailImmunityTurns: 0 };
          log += `🛡️ Liberdade Condicional! Evitou nova prisão imediata (-$50 multa).`;
          finalizeTurn(nextTiles, nextPlayers, log, [d1, d2], false);
          return;
        }
        const nextJail = (nextPlayers[rollerIdx].jailCount || 0) + 1;
        const jailTurns = Math.min(3, nextJail);
        nextPlayers[rollerIdx] = { ...nextPlayers[rollerIdx], position: JAIL_TILE_INDEX, skipTurns: jailTurns, jailCount: nextJail, consecutiveDoubles: 0 };
        log += `🚓 Viatura levou para a Prisão (${jailTurns} ${jailTurns === 1 ? 'rodada' : 'rodadas'})!`;
        setPlayerMoods(prev => ({ ...prev, [mover.id]: { mood: 'sad', until: Date.now() + 2600 } }));
        setEventLog(`🚓 ${mover.name} foi pego pela viatura e está indo para a Prisão!`);
        startPoliceEscort(rollerIdx, newPos, () => {
          finalizeTurn(nextTiles, nextPlayers, log, [d1, d2], false);
        });
        return;
      } else if (landed.type === 'chance') {
        const card = drawChanceCard();
        playersRef.current = nextPlayers;
        setPlayers(nextPlayers);
        setTiles(nextTiles);
        setPendingChanceCard({
          playerIndex: rollerIdx,
          card,
          revealed: mover.isCpu,
          boardPickPending: !mover.isCpu,
          nextTiles,
          nextPlayers,
          baseLog: log,
          keepTurn: allowExtraTurn,
        });
        setEventLog(
          mover.isCpu
            ? `🃏 ${mover.name} caiu em Sorte ou Revés e vai tirar uma carta!`
            : `🃏 Você caiu em Sorte ou Revés! Clique no monte de cartas sobre o tabuleiro para pegar sua carta.`
        );
        return;
      } else if (landed.type === 'property' || landed.type === 'company') {
        if (landed.ownerIndex === null || landed.ownerIndex === undefined) {
          if (!mover.isCpu && newMoney >= (landed.price || 0)) {
            nextPlayers[rollerIdx].money = newMoney;
            playersRef.current = nextPlayers;
            setPlayers(nextPlayers);
            setPendingBuyTile({ ...landed, buyerIndex: rollerIdx });
            setEventLog(`${log} Caiu em ${landed.name} ($${landed.price}). Deseja adquirir o Título de Posse?`);
            return;
          } else if (mover.isCpu && newMoney >= (landed.price || 0)) {
            const remainingAfterBuy = newMoney - (landed.price || 0);
            const cpuWantsToBuy = remainingAfterBuy >= 120 ? Math.random() < 0.78 : Math.random() < 0.45;
            if (cpuWantsToBuy) {
              newMoney -= landed.price || 0;
              nextTiles[newPos] = { ...landed, ownerIndex: rollerIdx, houses: 0 };
              log += `Adquiriu ${landed.name} por $${landed.price}!`;
              if (rigsRef.current[rollerIdx]) triggerAvatarState(rigsRef.current[rollerIdx], 'celebrate', 1.1);
            } else {
              log += `Decidiu poupar saldo e não comprou ${landed.name}.`;
            }
          } else {
            log += `Caiu em ${landed.name} (sem saldo para comprar).`;
          }
        } else if (landed.ownerIndex !== rollerIdx) {
          const ownerPlayer = nextPlayers[landed.ownerIndex];
          const ownerInJail = (ownerPlayer?.skipTurns || 0) > 0 || (playersRef.current[landed.ownerIndex]?.skipTurns || 0) > 0;
          const ownerHasBroker = (ownerPlayer?.brokerCards || 0) > 0;
          if (ownerInJail && !ownerHasBroker) {
            log += `Caiu em ${landed.name}, mas ${ownerPlayer?.name || 'o dono'} está na Prisão e não recebe aluguel!`;
          } else {
            let rent = 0;
            if (landed.type === 'company') {
              const ownerCompanies = latestTiles.filter(t => t.type === 'company' && t.ownerIndex === landed.ownerIndex).length;
              const companyRates = [0, 8, 14, 20, 28];
              rent = companyRates[Math.min(4, Math.max(1, ownerCompanies))] * total;
              log += `Pagou $${rent} de taxa (${total} nos dados · ${ownerCompanies} Cia${ownerCompanies > 1 ? 's' : ''}) para ${ownerPlayer.name}${ownerInJail ? ' (via Corretor)' : ''}!`;
            } else {
              rent = getPropertyRent(landed);
              log += `Pagou $${rent} de aluguel (${getBuildingLabel(landed.houses)}) para ${ownerPlayer.name}${ownerInJail ? ' (via Corretor)' : ''}!`;
            }
            newMoney -= rent;
            ownerPlayer.money += rent;
            setPlayerMoods(prev => ({
              ...prev,
              [mover.id]: { mood: 'sad', until: Date.now() + 2600 },
              [ownerPlayer.id]: { mood: 'happy', until: Date.now() + 2600 },
            }));
            const payerRig = rigsRef.current[turnIndex];
            const ownerRig = rigsRef.current[landed.ownerIndex];
            if (payerRig) triggerAvatarState(payerRig, 'stunned', 1.2);
            if (ownerRig) triggerAvatarState(ownerRig, 'celebrate', 1.2);
          }
        } else if (landed.type === 'company') {
          const dividend = Math.max(15, Math.round((landed.price || 200) * 0.10));
          newMoney += dividend;
          log += `Lucrou +$${dividend} de dividendos na sua ${landed.name}!`;
          setPlayerMoods(prev => ({ ...prev, [mover.id]: { mood: 'happy', until: Date.now() + 2200 } }));
          if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], 'celebrate', 1.1);
        } else if (landed.type === 'property') {
          // Revisitou sua própria propriedade: lucra com edificações e pode expandir Casa -> Hotel -> Shopping!
          const curLevel = landed.houses || 0;
          if (curLevel >= 1) {
            const assetVal = (landed.price || 100) + getTileBuildingsInvested(landed);
            const profit = Math.max(10, Math.round(assetVal * 0.05));
            newMoney += profit;
            log += `Lucrou +$${profit} com ${getBuildingLabel(curLevel)} em ${landed.name}! `;
            setPlayerMoods(prev => ({ ...prev, [mover.id]: { mood: 'happy', until: Date.now() + 2200 } }));
            if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], 'celebrate', 1.0);
          }
          const bCost = getBuildCost(landed);
          if (curLevel < 5 && newMoney >= bCost) {
            if (!mover.isCpu) {
              nextPlayers[rollerIdx].money = newMoney;
              playersRef.current = nextPlayers;
              setPlayers(nextPlayers);
              setPendingUpgradeTile({ ...landed, buyerIndex: rollerIdx });
              setEventLog(`${log} Revisitou ${landed.name} (${getBuildingLabel(curLevel)}). Deseja construir ${getBuildingLabel(curLevel + 1)}?`);
              return;
            } else if (newMoney >= bCost + 240 && Math.random() < 0.55) {
              newMoney -= bCost;
              nextTiles[newPos] = { ...landed, houses: curLevel + 1 };
              log += `Expandiu ${landed.name} para ${getBuildingLabel(curLevel + 1)} (-${bCost})!`;
              if (rigsRef.current[rollerIdx]) triggerAvatarState(rigsRef.current[rollerIdx], 'celebrate', 1.1);
            }
          } else if (curLevel === 0) {
            log += `Visitou sua própria propriedade (${landed.name} - ${getBuildingLabel(curLevel)}).`;
          }
        }
      }

      nextPlayers[rollerIdx] = {
        ...nextPlayers[rollerIdx],
        money: newMoney,
      };

      finalizeTurn(nextTiles, nextPlayers, log, [d1, d2], allowExtraTurn);
    };

    // Se está na Prisão (Detenção): precisa tirar dupla para sair sem pagar fiança!
    if (activePlayer.skipTurns > 0) {
      scheduleGameTimer(() => {
        if (!isDoubles && activePlayer.skipTurns > 1) {
          rollingRef.current = false;
          setRolling(false);
          const updated = playersRef.current.map((p, idx) =>
            idx === rollerIdx ? { ...p, skipTurns: p.skipTurns - 1, consecutiveDoubles: 0 } : p
          );
          finalizeTurn(tilesRef.current, updated, `${activePlayer.name} tirou ${d1}+${d2} (não deu dupla) e continua na Prisão.`, [d1, d2]);
          return;
        }
        // Saiu por dupla OU cumpriu a pena na prisão (sem pagar fiança!)
        const hadBroker = (activePlayer.brokerCards || 0) > 0;
        const freedPlayers = playersRef.current.map((p, idx) =>
          idx === rollerIdx
            ? { ...p, skipTurns: 0, consecutiveDoubles: 0, brokerCards: Math.max(0, (p.brokerCards || 0) - 1), jailImmunityTurns: 1 }
            : p
        );
        const prefix = isDoubles
          ? `🎉 ${activePlayer.name} tirou dupla (${d1}+${d2}) e saiu da Prisão${hadBroker ? ' (Corretor expirou)' : ''}`
          : `🕊️ ${activePlayer.name} cumpriu sua pena na Prisão e saiu livre (${d1}+${d2})${hadBroker ? ' (Corretor expirou)' : ''}`;
        setEventLog(`${prefix}! Avançando ${total} casas...`);
        const pawnOffsets = PAWN_OFFSETS;
        const steps: { target: THREE.Vector3; onReach?: () => void }[] = [];
        for (let s = 1; s <= total; s++) {
          const tileIdx = (activePlayer.position + s) % tilesRef.current.length;
          const tp = getTileWorldPos(tileIdx);
          steps.push({
            target: new THREE.Vector3(tp.x + pawnOffsets[rollerIdx][0], 0.1, tp.z + pawnOffsets[rollerIdx][1]),
            onReach: () => {
              setLiveTile({ index: tileIdx, playerName: activePlayer.name });
              if (tileIdx === 0) creditPassStartNow();
            },
          });
        }
        playersRef.current = freedPlayers;
        setPlayers(freedPlayers);
        hopQueuesRef.current[rollerIdx].push(...steps);
        scheduleGameTimer(() => {
          resolveLandingOnTile(activePlayer.position, playersRef.current, prefix, 0, false);
        }, total * 335 + 280);
      }, 1550);
      return;
    }

    // 3 duplas seguidas => Prisão direta!
    const nextDoublesCount = isDoubles ? (activePlayer.consecutiveDoubles || 0) + 1 : 0;
    if (nextDoublesCount >= 3) {
      scheduleGameTimer(() => {
        rollingRef.current = false;
        setRolling(false);
        const updated = playersRef.current.map((p, idx) => {
          if (idx !== rollerIdx) return p;
          const nextJail = (p.jailCount || 0) + 1;
          return { ...p, position: JAIL_TILE_INDEX, skipTurns: Math.min(3, nextJail), jailCount: nextJail, consecutiveDoubles: 0 };
        });
        setEventLog(`🚓 ${activePlayer.name} tirou 3 duplas seguidas e foi escoltado pela viatura até a Prisão!`);
        startPoliceEscort(rollerIdx, activePlayer.position, () => {
          finalizeTurn(tilesRef.current, updated, `🚨 ${activePlayer.name} tirou 3 duplas seguidas (${d1}+${d2}) e foi para a Prisão!`, [d1, d2]);
        });
      }, 1550);
      return;
    }

    const oldPos = activePlayer.position;
    const pawnOffsets = PAWN_OFFSETS;

    scheduleGameTimer(() => {
      setEventLog(`🦶 ${activePlayer.name} tirou ${d1} + ${d2} = ${total}${isDoubles ? ' (DUPLA!)' : ''} e está avançando ${total} casas...`);
      const steps: { target: THREE.Vector3; onReach?: () => void }[] = [];
      for (let s = 1; s <= total; s++) {
        const tileIdx = (oldPos + s) % tilesRef.current.length;
        const tp = getTileWorldPos(tileIdx);
        steps.push({
          target: new THREE.Vector3(tp.x + pawnOffsets[rollerIdx][0], 0.1, tp.z + pawnOffsets[rollerIdx][1]),
          onReach: () => {
            setLiveTile({ index: tileIdx, playerName: activePlayer.name });
            if (tileIdx === 0) creditPassStartNow();
          },
        });
      }
      hopQueuesRef.current[rollerIdx].push(...steps);
    }, 1550);

    scheduleGameTimer(() => {
      const normalPrefix = `${activePlayer.name} tirou ${d1} + ${d2} = ${total}${isDoubles ? ' (Dupla!)' : ''}`;
      resolveLandingOnTile(oldPos, playersRef.current, normalPrefix, nextDoublesCount, isDoubles);
    }, 1550 + total * 335 + 320);
  };

  const applyPendingChanceCard = () => {
    if (!pendingChanceCard) return;
    const { playerIndex, card, nextTiles, nextPlayers, baseLog, keepTurn } = pendingChanceCard;
    let updatedPlayers = nextPlayers.map(p => ({ ...p }));
    const pl = updatedPlayers[playerIndex];
    const originPos = pl.position;

    if (card.kind === 'money') {
      pl.money += card.delta;
    } else if (card.kind === 'habeas') {
      pl.habeasCorpus = (pl.habeasCorpus || 0) + 1;
    } else if (card.kind === 'broker') {
      pl.brokerCards = (pl.brokerCards || 0) + 1;
    } else if (card.kind === 'jail') {
      if ((pl.jailImmunityTurns || 0) > 0) {
        pl.money -= 50;
        pl.jailImmunityTurns = 0;
      } else {
        const nextJail = (pl.jailCount || 0) + 1;
        pl.position = JAIL_TILE_INDEX;
        pl.skipTurns = Math.min(3, nextJail);
        pl.jailCount = nextJail;
        pl.consecutiveDoubles = 0;
      }
    } else if (card.kind === 'advance_start') {
      pl.position = 0;
      pl.money += 200;
    } else if (card.kind === 'repairs') {
      let totalCost = 0;
      nextTiles.forEach(t => {
        if (t.ownerIndex === playerIndex) {
          const h = t.houses || 0;
          if (h >= 5) totalCost += 160;
          else if (h === 4) totalCost += 90;
          else totalCost += h * 25;
        }
      });
      pl.money -= totalCost;
    } else if (card.kind === 'birthday') {
      updatedPlayers.forEach((other, idx) => {
        if (idx !== playerIndex && !other.bankrupt) {
          other.money -= 40;
          pl.money += 40;
        }
      });
    }

    const avoidedJailByImmunity = card.kind === 'jail' && (nextPlayers[playerIndex]?.jailImmunityTurns || 0) > 0;
    const log = avoidedJailByImmunity
      ? `${baseLog} Carta: ${card.text} 🛡️ Liberdade Condicional evitou nova prisão (-$50 multa).`
      : `${baseLog} Carta: ${card.text}`;
    setPendingChanceCard(null);
    if (card.kind === 'jail' && !avoidedJailByImmunity) {
      setEventLog(`🚓 ${pl.name} recebeu Ordem de Detenção! A viatura está levando-o para a Prisão...`);
      startPoliceEscort(playerIndex, originPos, () => {
        finalizeTurn(nextTiles, updatedPlayers, log, diceValues, false);
      });
      return;
    }
    if (card.kind === 'advance_start') {
      setEventLog(`🏃 ${pl.name} está avançando rapidamente até o Início (+$200)!`);
      startAdvanceToStartAnim(playerIndex, originPos, () => {
        if (rigsRef.current[playerIndex]) triggerAvatarState(rigsRef.current[playerIndex], 'celebrate', 1.2);
        finalizeTurn(nextTiles, updatedPlayers, log, diceValues, !!keepTurn);
      });
      return;
    }
    if (rigsRef.current[playerIndex]) {
      const good = card.kind === 'habeas' || card.kind === 'broker' || card.kind === 'birthday' || card.delta > 0;
      triggerAvatarState(rigsRef.current[playerIndex], good ? 'celebrate' : 'stunned', 1.2);
    }
    finalizeTurn(nextTiles, updatedPlayers, log, diceValues, !!keepTurn);
  };

  // CPU revela e aplica automaticamente a carta de Sorte ou Revés (escala com velocidade do jogo)
  useEffect(() => {
    if (!pendingChanceCard || gameSpeed === 0) return;
    const pl = players[pendingChanceCard.playerIndex];
    if (!pl?.isCpu) return;
    const t = window.setTimeout(() => applyPendingChanceCard(), Math.round(2200 / gameSpeed));
    return () => window.clearTimeout(t);
  }, [pendingChanceCard, gameSpeed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Turno automático da CPU (só inicia após distribuição das cédulas e início da partida; respeita pausa e velocidade)
  useEffect(() => {
    const active = players[turnIndex];
    if (!matchStarted || gameSpeed === 0 || !active || !active.isCpu || rolling || escortBusy || winner || pendingBuyTile || pendingUpgradeTile || pendingChanceCard || pendingDebt) return;
    const t = window.setTimeout(() => {
      if (active.skipTurns > 1) {
        if ((active.habeasCorpus || 0) > 0) {
          handleUseHabeasCorpus();
          return;
        }
        const bail = getBailCost(active);
        if (active.money >= bail + 100 || (active.money >= bail && Math.random() < 0.65)) {
          handlePayBail();
          return;
        }
      }
      handleRollDice();
    }, Math.round(1800 / gameSpeed));
    return () => window.clearTimeout(t);
  }, [matchStarted, gameSpeed, turnIndex, players, rolling, escortBusy, winner, pendingBuyTile, pendingUpgradeTile, pendingChanceCard, pendingDebt]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleBuyProperty = (buy: boolean) => {
    if (!pendingBuyTile) return;
    const buyerIdx = pendingBuyTile.buyerIndex ?? turnIndex;
    const curPlayers = playersRef.current;
    const curTiles = tilesRef.current;
    const active = curPlayers[buyerIdx];
    if (!active) return;
    let nextTiles = [...curTiles];
    let nextPlayers = [...curPlayers];
    let log = '';

    if (buy && active.money >= (pendingBuyTile.price || 0)) {
      nextPlayers[buyerIdx] = { ...active, money: active.money - (pendingBuyTile.price || 0) };
      nextTiles[pendingBuyTile.index] = { ...curTiles[pendingBuyTile.index], ownerIndex: buyerIdx, houses: 0 };
      log = `${active.name} comprou o terreno ${pendingBuyTile.name} por ${pendingBuyTile.price} moedas!`;
      if (rigsRef.current[buyerIdx]) triggerAvatarState(rigsRef.current[buyerIdx], 'celebrate', 1.2);
    } else {
      log = `${active.name} decidiu não comprar ${pendingBuyTile.name}.`;
    }

    const keep = diceValues[0] === diceValues[1] && (active.consecutiveDoubles || 0) > 0;
    setPendingBuyTile(null);
    finalizeTurn(nextTiles, nextPlayers, log, diceValues, keep);
  };

  const handleUpgradeProperty = (build: boolean) => {
    if (!pendingUpgradeTile) return;
    const ownerIdx = pendingUpgradeTile.buyerIndex ?? turnIndex;
    const curPlayers = playersRef.current;
    const curTiles = tilesRef.current;
    const active = curPlayers[ownerIdx];
    if (!active) return;
    const cost = getBuildCost(pendingUpgradeTile);
    const curLevel = pendingUpgradeTile.houses || 0;
    let nextTiles = [...curTiles];
    let nextPlayers = [...curPlayers];
    let log = '';

    if (build && curLevel < 5 && active.money >= cost) {
      nextPlayers[ownerIdx] = { ...active, money: active.money - cost };
      nextTiles[pendingUpgradeTile.index] = { ...curTiles[pendingUpgradeTile.index], houses: curLevel + 1 };
      log = `${active.name} construiu ${getBuildingLabel(curLevel + 1)} em ${pendingUpgradeTile.name} (-${cost} moedas)!`;
      if (rigsRef.current[turnIndex]) triggerAvatarState(rigsRef.current[turnIndex], 'celebrate', 1.2);
    } else {
      log = `${active.name} manteve ${pendingUpgradeTile.name} em ${getBuildingLabel(curLevel)}.`;
    }

    const keep = diceValues[0] === diceValues[1] && (active.consecutiveDoubles || 0) > 0;
    setPendingUpgradeTile(null);
    finalizeTurn(nextTiles, nextPlayers, log, diceValues, keep);
  };

  const handleSellPropertyToBank = (tileIndex: number) => {
    const curPlayers = playersRef.current;
    const curTiles = tilesRef.current;
    const myIdx = curPlayers.findIndex(p => p.id === userData.uid);
    if (myIdx < 0) return;
    const arrIdx = curTiles.findIndex(item => item.index === tileIndex);
    if (arrIdx < 0) return;
    const t = curTiles[arrIdx];
    if (!t || t.ownerIndex !== myIdx) return;

    const nextTiles = [...curTiles];
    const nextPlayers = curPlayers.map(p => ({ ...p }));
    if ((t.houses || 0) > 0) {
      const refund = Math.round(getBuildCost(t, t.houses || 1) * 0.5);
      nextPlayers[myIdx].money += refund;
      nextTiles[arrIdx] = { ...t, houses: (t.houses || 1) - 1 };
      pushLog(`Vendeu 1 nível de construção de ${t.name} ao banco (+$${refund}).`);
    } else {
      const refund = Math.round((t.price || 100) * 0.75);
      nextPlayers[myIdx].money += refund;
      nextTiles[arrIdx] = { ...t, ownerIndex: null, houses: 0 };
      pushLog(`Vendeu ${t.name} ao banco (+$${refund}).`);
    }
    tilesRef.current = nextTiles;
    playersRef.current = nextPlayers;
    setTiles(nextTiles);
    setPlayers(nextPlayers);
  };

  const handleTakeBankLoan = (amount: number) => {
    const curPlayers = playersRef.current;
    const myIdx = curPlayers.findIndex(p => p.id === userData.uid);
    if (myIdx < 0) return;
    const me = curPlayers[myIdx];
    const withInterest = Math.round(amount * 1.2);
    if ((me.loanDebt || 0) + withInterest > 1800) return;
    const nextPlayers = curPlayers.map((p, idx) =>
      idx === myIdx ? { ...p, money: p.money + amount, loanDebt: (p.loanDebt || 0) + withInterest } : p
    );
    playersRef.current = nextPlayers;
    setPlayers(nextPlayers);
    pushLog(`${me.name} pegou empréstimo de $${amount} no Banco (dívida +$${withInterest} c/ 20% juros).`);
  };

  const handleRepayBankLoan = (payAmount: number) => {
    const curPlayers = playersRef.current;
    const myIdx = curPlayers.findIndex(p => p.id === userData.uid);
    if (myIdx < 0) return;
    const me = curPlayers[myIdx];
    const actual = Math.min(payAmount, me.loanDebt || 0, Math.max(0, me.money));
    if (actual <= 0) return;
    const nextPlayers = curPlayers.map((p, idx) =>
      idx === myIdx ? { ...p, money: p.money - actual, loanDebt: (p.loanDebt || 0) - actual } : p
    );
    playersRef.current = nextPlayers;
    setPlayers(nextPlayers);
    pushLog(`${me.name} pagou $${actual} do empréstimo ao Banco!`);
  };

  const handleForceEndCpuMatch = () => {
    const curPlayers = playersRef.current;
    const curTiles = tilesRef.current;
    const alive = curPlayers.filter(p => !p.bankrupt);
    const scoreOf = (p: BoardPlayer) => {
      const pIdx = curPlayers.findIndex(pl => pl.id === p.id);
      const owned = curTiles.filter(t => t.ownerIndex === pIdx);
      return (p.money || 0) - (p.loanDebt || 0) + owned.reduce((acc, t) => acc + (t.price || 0) + getTileBuildingsInvested(t), 0);
    };
    const champ =
      [...alive].sort((a, b) => scoreOf(b) - scoreOf(a))[0] ||
      curPlayers.find(p => p.id !== userData.uid) ||
      curPlayers[0];
    setHumanEliminatedChoice(null);
    setSpectatingCpuFinish(false);
    setHumanLostToCpu(true);
    const finalMs = matchStartRef.current ? Date.now() - matchStartRef.current : elapsedMs;
    setElapsedMs(finalMs);
    setWinner(champ);
    pushLog(`Partida encerrada após desistência/falência. ${champ.name} venceu!`);
  };

  const handleForfeitMatch = () => {
    if (escortAnimRef.current?.carGroup && sceneRef.current) {
      sceneRef.current.remove(escortAnimRef.current.carGroup);
    }
    escortAnimRef.current = null;
    stopPoliceSiren();
    setEscortBusy(false);
    pendingTimersRef.current = [];
    rollingRef.current = false;
    setRolling(false);
    setPendingBuyTile(null);
    setPendingUpgradeTile(null);
    setPendingChanceCard(null);
    setPendingDebt(null);
    setShowBankModal(false);
    setShowManageProps(false);
    const curPlayers = playersRef.current;
    const curTiles = tilesRef.current;
    const myIdx = curPlayers.findIndex(p => p.id === userData.uid);
    const nextPlayers = curPlayers.map((p, idx) => (idx === myIdx ? { ...p, bankrupt: true } : p));
    const nextTiles = curTiles.map(t => (t.ownerIndex === myIdx ? { ...t, ownerIndex: null, houses: 0 } : t));
    tilesRef.current = nextTiles;
    playersRef.current = nextPlayers;
    setTiles(nextTiles);
    setPlayers(nextPlayers);

    const others = nextPlayers.filter(p => !p.bankrupt);
    const forfeitLog = `${formatAvatarDisplayName(userData)} desistiu da partida.`;

    if (others.length <= 1) {
      const champ = others[0] || nextPlayers.find(p => p.id !== userData.uid) || nextPlayers[0];
      const finalMs = matchStartRef.current ? Date.now() - matchStartRef.current : elapsedMs;
      setElapsedMs(finalMs);
      if (!isPvp) setHumanLostToCpu(true);
      setWinner(champ);
      pushLog(`${forfeitLog} ${champ.name} venceu!`);
      broadcastState(nextTiles, nextPlayers, turnIndex, diceValues, `${forfeitLog} ${champ.name} venceu!`, champ);
      onQuestComplete?.(false, 0);
      return;
    }

    const nextTurn = turnIndex === myIdx ? advanceTurn(myIdx, nextPlayers) : turnIndex;
    setTurnIndex(nextTurn);
    pushLog(forfeitLog);
    onQuestComplete?.(false, 0);

    if (isPvp) {
      broadcastState(nextTiles, nextPlayers, nextTurn, diceValues, forfeitLog);
      setPvpForfeitChoice(true);
    } else {
      setHumanLostToCpu(true);
      setHumanEliminatedChoice({ reason: 'forfeit' });
    }
  };

  const handleResolvePendingDebt = (declareBankrupt = false) => {
    if (!pendingDebt) return;
    const { log, dice, keepTurn } = pendingDebt;
    const curPlayers = playersRef.current;
    const curTiles = tilesRef.current;
    const myIdx = curPlayers.findIndex(p => p.id === userData.uid);
    let nextPlayers = curPlayers.map(p => ({ ...p }));
    if (declareBankrupt && myIdx >= 0) {
      nextPlayers[myIdx].bankrupt = true;
    }
    setPendingDebt(null);
    finalizeTurn(
      curTiles,
      nextPlayers,
      declareBankrupt ? `${log} — FALIU!` : `${log} (Dívida quitada!)`,
      dice,
      declareBankrupt ? false : keepTurn,
      true
    );
  };

  const openRankingModal = async () => {
    setShowRanking(true);
    const list = await fetchBoardRanking(tenantId);
    setRankings(list);
  };

  const chosenBillTotal = Object.entries(billSelection).reduce((sum, [val, cnt]) => sum + Number(val) * cnt, 0);

  const handleRandomizeOpponents = async () => {
    if (isPvp || randomizingOpponents || rollingOrder) return;
    setRandomizingOpponents(true);
    setOrderRolls({});
    try {
      const curPlayers = playersRef.current;
      const cpuIndices = curPlayers
        .map((pl, idx) => (pl.isCpu && pl.id !== userData.uid ? idx : -1))
        .filter(idx => idx >= 0);
      const monsters = await fetchMissionOrRandomMonsters(null, Math.max(1, cpuIndices.length));
      const monsterByPlayerIdx = new Map<number, any>();
      cpuIndices.forEach((pIdx, mPos) => {
        if (monsters[mPos]) monsterByPlayerIdx.set(pIdx, monsters[mPos]);
      });

      const nextPlayers = curPlayers.map((pl, idx) => {
        const m = monsterByPlayerIdx.get(idx);
        return m ? { ...pl, name: m.name, avatarConfig: m.config } : pl;
      });
      playersRef.current = nextPlayers;
      setPlayers(nextPlayers);

      const scene = sceneRef.current;
      if (scene) {
        const startPos = getTileWorldPos(0);
        const pawnOffsets = [
          [-0.32, -0.32],
          [0.32, -0.32],
          [-0.32, 0.32],
          [0.32, 0.32],
        ];
        for (const idx of cpuIndices) {
          const oldRig = rigsRef.current[idx];
          if (oldRig?.group) {
            scene.remove(oldRig.group);
            oldRig.group.traverse((obj: any) => {
              if (obj.geometry) obj.geometry.dispose?.();
              if (obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                mats.forEach((mt: any) => {
                  mt.map?.dispose?.();
                  mt.dispose?.();
                });
              }
            });
          }
          const m = monsterByPlayerIdx.get(idx);
          const rig = m
            ? await loadMonsterRig(m, 1.1)
            : buildSingleSceneAvatar({ shirtColor: nextPlayers[idx]?.shirtColor || '#ef4444', hairColor: '#1e293b' }, 1.1);
          rig.basePosition.set(startPos.x + pawnOffsets[idx][0], 0.1, startPos.z + pawnOffsets[idx][1]);
          rig.group.position.copy(rig.basePosition);
          rig.group.visible = true;
          scene.add(rig.group);
          rigsRef.current[idx] = rig;
        }
      }
    } finally {
      setRandomizingOpponents(false);
    }
  };

  const handleRollTurnOrder = () => {
    if (rollingOrder) return;
    setRollingOrder(true);
    setOrderRolls({});

    const usedTotals = new Set<number>();
    const results: Record<string, { d1: number; d2: number; total: number }> = {};

    players.forEach((pl, idx) => {
      window.setTimeout(() => {
        let d1 = rollFairDie();
        let d2 = rollFairDie();
        let total = d1 + d2;
        // Garante desempate limpo para definir 1º, 2º, 3º e 4º
        let guard = 0;
        while (usedTotals.has(total) && guard < 20) {
          d1 = rollFairDie();
          d2 = rollFairDie();
          total = d1 + d2;
          guard += 1;
        }
        usedTotals.add(total);
        results[pl.id] = { d1, d2, total };
        diceTargetRef.current = [d1, d2];
        setDiceValues([d1, d2]);
        setOrderRolls({ ...results });
        if (idx === players.length - 1) {
          setRollingOrder(false);
        }
      }, idx * 550);
    });
  };

  const handleStartMatchWithOrder = () => {
    const indexed = players.map((pl, idx) => ({
      pl,
      origIdx: idx,
      total: orderRolls[pl.id]?.total ?? 0,
    }));
    indexed.sort((a, b) => b.total - a.total);
    const sortedPlayers = indexed.map(item => item.pl);
    rigsRef.current = indexed.map(item => rigsRef.current[item.origIdx]);
    setPlayers(sortedPlayers);
    setTurnIndex(0);
    matchStartRef.current = Date.now();
    setMatchStarted(true);
    pushLog(`Ordem definida nos dados! ${sortedPlayers[0]?.name} começa jogando.`);
  };

  const handleRestartMatch = () => {
    victoryCoinsCreditedRef.current = false;
    try { localStorage.removeItem(boardSessionKey); } catch {}
    if (ambulanceAnimRef.current?.ambGroup && sceneRef.current) {
      sceneRef.current.remove(ambulanceAnimRef.current.ambGroup);
    }
    ambulanceAnimRef.current?.stopSiren?.();
    ambulanceAnimRef.current = null;
    prevBankruptRef.current = [];
    pendingWinnerCelebrationRef.current = null;
    if (escortAnimRef.current?.carGroup && sceneRef.current) {
      sceneRef.current.remove(escortAnimRef.current.carGroup);
    }
    escortAnimRef.current = null;
    stopPoliceSiren();
    setEscortBusy(false);
    celebrationRef.current = null;
    if (victoryAudioRef.current) {
      victoryAudioRef.current.pause();
      victoryAudioRef.current = null;
    }
    if (endSynthStopRef.current) {
      endSynthStopRef.current();
      endSynthStopRef.current = null;
    }
    setHumanLostToCpu(false);
    setHumanEliminatedChoice(null);
    setSpectatingCpuFinish(false);
    setPvpForfeitChoice(false);
    setPvpSpectatorMode(false);
    if (fireworksGroupRef.current) {
      while (fireworksGroupRef.current.children.length > 0) {
        fireworksGroupRef.current.remove(fireworksGroupRef.current.children[0]);
      }
    }
    fireworksRef.current = [];
    diceRefs.current.forEach(d => { if (d) d.visible = true; });
    pendingTimersRef.current = [];
    setGameSpeed(1);
    hopQueuesRef.current = [[], [], [], [], []];
    hopAnimRef.current = [null, null, null, null, null];
    chanceDeckRef.current = createShuffledDeck();
    const initBills = loadSavedBillsPacket(userData.uid, startingMoney);
    setBillSelection(initBills);
    setMyBills(initBills);
    setTiles(INITIAL_TILES.map(t => ({ ...t })));
    const curPlayers = playersRef.current;
    const indexed = curPlayers.map((pl, origIdx) => ({ pl, origIdx }));
    indexed.sort((a, b) => {
      const aHuman = a.pl.id === userData.uid ? 0 : 1;
      const bHuman = b.pl.id === userData.uid ? 0 : 1;
      if (aHuman !== bHuman) return aHuman - bHuman;
      return a.origIdx - b.origIdx;
    });
    const resetPlayers = indexed.map(({ pl }) => ({
      ...pl,
      money: startingMoney,
      position: 0,
      skipTurns: 0,
      jailCount: 0,
      habeasCorpus: 0,
      brokerCards: 0,
      jailImmunityTurns: 0,
      consecutiveDoubles: 0,
      loanDebt: 0,
      bankrupt: false,
    }));
    const startPos = getTileWorldPos(0);
    const pawnOffsets = PAWN_OFFSETS;
    rigsRef.current = indexed.map(({ origIdx }, newIdx) => {
      const rig = rigsRef.current[origIdx] || null;
      if (rig) {
        rig.group.visible = true;
        rig.group.rotation.set(0, 0, 0);
        if (rig.head) rig.head.rotation.set(0, 0, 0);
        if (rig.leftArm) rig.leftArm.rotation.x = 0;
        if (rig.rightArm) rig.rightArm.rotation.x = 0;
        rig.state = 'idle';
        rig.stateTimer = 0;
        rig.basePosition.set(startPos.x + pawnOffsets[newIdx][0], 0.1, startPos.z + pawnOffsets[newIdx][1]);
        rig.group.position.copy(rig.basePosition);
      }
      return rig;
    });
    playersRef.current = resetPlayers;
    setPlayers(resetPlayers);
    setTurnIndex(0);
    setDiceValues([1, 1]);
    setRolling(false);
    setPendingBuyTile(null);
    setPendingUpgradeTile(null);
    setPendingChanceCard(null);
    setPendingDebt(null);
    setShowBankModal(false);
    setShowManageProps(false);
    setShowRanking(false);
    setWinner(null);
    setOrderRolls({});
    setRollingOrder(false);
    setPreGameStep('bills');
    setMatchStarted(false);
    setElapsedMs(0);
    matchStartRef.current = null;
    setActionHistory([]);
    setEventLog('Role os 2 dados 3D para iniciar!');
  };

  const activePlayer = players[turnIndex];
  const isMyTurn = !activePlayer?.isCpu && (!isPvp || activePlayer?.id === userData.uid);
  const humanChancePending = !!pendingChanceCard && !players[pendingChanceCard.playerIndex]?.isCpu;
  const waitingForHumanDecision =
    matchStarted &&
    !winner &&
    gameSpeed > 0 &&
    !rolling &&
    !escortBusy &&
    !showHelpModal &&
    tutorialStep === null &&
    (isMyTurn || !!pendingBuyTile || !!pendingUpgradeTile || humanChancePending || !!pendingDebt);

  const playAfkTickBeep = (urgent = false) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = urgent ? 1040 : 780;
      gain.gain.value = 0.06;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.11);
      window.setTimeout(() => {
        try { osc.stop(); ctx.close(); } catch { /* noop */ }
      }, 130);
    } catch { /* noop */ }
  };

  afkActionRef.current = () => {
    if (pendingBuyTile) {
      handleBuyProperty(false);
      return;
    }
    if (pendingUpgradeTile) {
      handleUpgradeProperty(false);
      return;
    }
    if (pendingChanceCard && !players[pendingChanceCard.playerIndex]?.isCpu) {
      if (pendingChanceCard.boardPickPending || !pendingChanceCard.revealed) {
        setPendingChanceCard(prev => (prev ? { ...prev, boardPickPending: false, revealed: true } : null));
      } else {
        applyPendingChanceCard();
      }
      return;
    }
    if (pendingDebt) {
      const myIdx = playersRef.current.findIndex(p => p.id === userData.uid);
      const me = myIdx >= 0 ? playersRef.current[myIdx] : playersRef.current[0];
      if ((me?.money || 0) >= 0) {
        handleResolvePendingDebt(false);
      } else if ((me?.loanDebt || 0) + 240 <= 1800) {
        handleTakeBankLoan(200);
      } else {
        const myProps = tilesRef.current.filter(t => t.ownerIndex === myIdx);
        if (myProps.length > 0) {
          const cheapest = [...myProps].sort((a, b) => (a.price || 0) - (b.price || 0))[0];
          handleSellPropertyToBank(cheapest.index);
        } else {
          handleForfeitMatch();
        }
      }
      return;
    }
    if (isMyTurn && !rollingRef.current && !escortAnimRef.current) {
      handleRollDice();
    }
  };

  useEffect(() => {
    setAfkSeconds(0);
  }, [
    waitingForHumanDecision,
    turnIndex,
    pendingBuyTile?.index,
    pendingUpgradeTile?.index,
    pendingChanceCard?.boardPickPending,
    pendingChanceCard?.revealed,
    pendingDebt?.log,
  ]);

  useEffect(() => {
    if (!waitingForHumanDecision) return;
    const resetAfk = () => setAfkSeconds(0);
    window.addEventListener('pointerdown', resetAfk);
    window.addEventListener('keydown', resetAfk);
    const iv = window.setInterval(() => {
      if (gameSpeedRef.current === 0 || rollingRef.current || escortAnimRef.current) return;
      setAfkSeconds(prev => {
        const next = prev + 1;
        if (next >= 20 && next < 30) {
          playAfkTickBeep(next >= 27);
        }
        if (next >= 30) {
          window.setTimeout(() => afkActionRef.current(), 0);
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => {
      window.removeEventListener('pointerdown', resetAfk);
      window.removeEventListener('keydown', resetAfk);
      window.clearInterval(iv);
    };
  }, [waitingForHumanDecision]);

  applyPendingChanceCardRef.current = applyPendingChanceCard;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh', background: 'var(--bg-dark)', color: 'var(--text-primary)', overflow: 'hidden' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <LandscapeGuard />

      {/* Barra Superior */}
      <div style={{ position: 'fixed', top: isCompactScreen ? '6px' : '14px', left: isCompactScreen ? '8px' : '16px', right: isCompactScreen ? '8px' : '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: isCompactScreen ? '0.3rem' : '0.75rem', flexWrap: 'wrap', zIndex: 10, pointerEvents: 'none' }}>
        <div style={{ display: 'flex', gap: isCompactScreen ? '0.28rem' : '0.45rem', alignItems: 'center', pointerEvents: 'auto' }}>
          <button onClick={requestExit} className="login-btn" style={{ padding: isCompactScreen ? '0.3rem 0.55rem' : '0.5rem 0.9rem', fontSize: isCompactScreen ? '0.72rem' : '0.85rem', background: 'var(--bg-panel)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
            ← Sair
          </button>
          {matchStarted && !winner && !spectatingCpuFinish && !pvpSpectatorMode && (
            <button
              onClick={handleForfeitMatch}
              title="Desistir da partida atual"
              className="login-btn"
              style={{ padding: isCompactScreen ? '0.3rem 0.5rem' : '0.5rem 0.85rem', fontSize: isCompactScreen ? '0.72rem' : '0.85rem', background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(239,68,68,0.45)', color: '#ef4444', fontWeight: 700 }}
            >
              🏳️{isCompactScreen ? '' : ' Desistir'}
            </button>
          )}
          {matchStarted && !winner && spectatingCpuFinish && (
            <button
              onClick={handleForceEndCpuMatch}
              title="Encerrar e ver o vencedor agora"
              className="login-btn"
              style={{ padding: '0.5rem 0.85rem', background: 'rgba(245,158,11,0.18)', border: '1px solid rgba(245,158,11,0.55)', color: 'var(--gold-primary)', fontWeight: 800 }}
            >
              🏁 Ver Vencedor
            </button>
          )}
          {matchStarted && !winner && pvpSpectatorMode && (
            <span style={{ padding: '0.45rem 0.8rem', borderRadius: '999px', background: 'var(--bg-panel)', border: '1px solid rgba(56,189,248,0.45)', color: '#0284c7', fontSize: '0.78rem', fontWeight: 800 }}>
              👀 Modo Espectador
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', pointerEvents: 'auto' }}>
          {topRecord && !isCompactScreen && (
            <div style={{ padding: '0.24rem 0.9rem', borderRadius: '999px', background: 'var(--bg-panel)', border: '1px solid rgba(245,158,11,0.55)', color: 'var(--gold-primary)', fontWeight: 900, fontSize: '0.74rem', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '0.4rem', boxShadow: '0 2px 10px rgba(245,158,11,0.18)' }}>
              <Trophy size={13} /> RECORDE: {topRecord.studentName} • ${topRecord.bestNetWorth.toLocaleString('pt-BR')}
            </div>
          )}
          <div style={{ padding: isCompactScreen ? '0.25rem 0.65rem' : '0.5rem 1.2rem', borderRadius: '999px', background: 'var(--bg-panel)', border: '1px solid rgba(34,197,94,0.5)', color: '#16a34a', fontWeight: 'bold', fontSize: isCompactScreen ? '0.72rem' : '0.9rem', display: 'flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <Building2 size={isCompactScreen ? 13 : 17} /> {isCompactScreen ? `Vez: ${activePlayer?.name}` : `Banco Imobiliário 3D • Vez de ${activePlayer?.name}`}
          </div>
        </div>

        <div style={{ display: 'flex', gap: isCompactScreen ? '0.28rem' : '0.5rem', alignItems: 'center', pointerEvents: 'auto' }}>
          {matchStarted && !winner && !isPvp && (
            <div
              title="Velocidade da partida (Pausar / 1x / 2x / 3x)"
              style={{ display: 'flex', alignItems: 'center', gap: '3px', padding: '4px', borderRadius: '10px', background: 'var(--bg-panel)', border: gameSpeed === 0 ? '1px solid rgba(239,68,68,0.65)' : '1px solid var(--border-glass)' }}
            >
              {([
                { val: 0 as const, label: '⏸', title: 'Pausar jogo' },
                { val: 1 as const, label: '▶ 1x', title: 'Velocidade normal (1x)' },
                { val: 2 as const, label: '▶▶ 2x', title: 'Velocidade rápida (2x)' },
                { val: 3 as const, label: '▶▶▶ 3x', title: 'Velocidade turbo (3x)' },
              ]).map(opt => {
                const active = gameSpeed === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    title={opt.title}
                    onClick={() => setGameSpeed(opt.val)}
                    style={{
                      padding: '0.32rem 0.58rem',
                      borderRadius: '7px',
                      border: 'none',
                      cursor: 'pointer',
                      fontWeight: 800,
                      fontSize: '0.76rem',
                      background: active
                        ? opt.val === 0
                          ? '#ef4444'
                          : opt.val === 1
                            ? '#22c55e'
                            : opt.val === 2
                              ? '#38bdf8'
                              : '#f59e0b'
                        : 'transparent',
                      color: active ? (opt.val === 0 ? '#fff' : '#000') : 'var(--text-secondary)',
                      transition: 'all 0.15s',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
          <div style={{ padding: isCompactScreen ? '0.25rem 0.5rem' : '0.5rem 0.9rem', borderRadius: '10px', background: 'var(--bg-panel)', border: '1px solid var(--border-glass)', color: 'var(--gold-primary)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.3rem', fontFamily: 'monospace', fontSize: isCompactScreen ? '0.72rem' : '0.95rem' }}>
            <Timer size={isCompactScreen ? 12 : 16} /> {formatStopwatchMs(elapsedMs)}
          </div>
          {!isCompactScreen && (
            <div style={{ padding: '0.5rem 0.9rem', borderRadius: '10px', background: 'var(--bg-panel)', border: '1px solid rgba(245,158,11,0.45)', color: 'var(--gold-primary)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Dices size={17} /> {diceValues[0]} + {diceValues[1]} = {diceValues[0] + diceValues[1]}
            </div>
          )}
          {winner && (
            <button onClick={openRankingModal} className="login-btn" style={{ padding: isCompactScreen ? '0.28rem 0.55rem' : '0.5rem 0.9rem', fontSize: isCompactScreen ? '0.72rem' : '0.85rem', background: 'var(--bg-panel)', border: '1px solid rgba(245,158,11,0.5)', color: 'var(--gold-primary)', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 'bold' }}>
              <Trophy size={13} /> Ranking
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            title="Manual e Regras do Jogo"
            style={{
              width: isCompactScreen ? '28px' : '36px',
              height: isCompactScreen ? '28px' : '36px',
              borderRadius: '10px',
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-glass)',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <HelpCircle size={isCompactScreen ? 15 : 18} />
          </button>
        </div>
      </div>

      {/* Placar dos até 4 Jogadores com Rostos Expressivos */}
      <style>{`
        @keyframes faceHappyBounce {
          0% { transform: translateY(0px) scale(1); }
          100% { transform: translateY(-3px) scale(1.06); }
        }
        @keyframes faceSadShake {
          0%, 100% { transform: translateX(0px); }
          25% { transform: translateX(-2px) rotate(-2deg); }
          75% { transform: translateX(2px) rotate(2deg); }
        }
        @keyframes faceTurnPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(34,197,94,0.45); }
          50% { box-shadow: 0 0 10px 2px rgba(34,197,94,0.55); }
        }
        @keyframes afkPulseBtn {
          0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(251,191,36,0.75); }
          100% { transform: scale(1.05); box-shadow: 0 0 18px 5px rgba(251,191,36,0.9); }
        }
      `}</style>
      {matchStarted && (
      <div style={{ position: 'fixed', left: isCompactScreen ? '8px' : '16px', top: isCompactScreen ? '46px' : '72px', display: 'flex', flexDirection: 'column', gap: isCompactScreen ? '0.22rem' : '0.45rem', zIndex: 10, maxWidth: isCompactScreen ? '148px' : '275px' }}>
        {players.map((p, idx) => {
          const owned = tiles.filter(t => t.ownerIndex === idx);
          const ownedProps = owned.filter(t => t.type === 'property');
          const ownedCompanies = owned.filter(t => t.type === 'company');
          const builtCount = ownedProps.reduce((acc, t) => acc + (t.houses || 0), 0);
          const timed = playerMoods[p.id];
          const activeTimed = timed && timed.until > Date.now() ? timed.mood : null;
          const mood: FaceMood = p.bankrupt
            ? 'bankrupt'
            : winner?.id === p.id
            ? 'happy'
            : activeTimed
            ? activeTimed
            : p.skipTurns > 0 || p.money < 150 || (p.loanDebt || 0) > 0
            ? 'worried'
            : idx === turnIndex
            ? 'turn'
            : 'idle';

          return (
            <div key={p.id} style={{ padding: isCompactScreen ? '0.24rem 0.4rem' : '0.5rem 0.75rem', borderRadius: isCompactScreen ? '8px' : '10px', background: idx === turnIndex ? 'rgba(34,197,94,0.16)' : 'var(--bg-panel)', border: idx === turnIndex ? '1px solid #22c55e' : '1px solid var(--border-glass)', color: 'var(--text-primary)', opacity: p.bankrupt ? 0.52 : 1, display: 'flex', alignItems: 'center', gap: isCompactScreen ? '0.32rem' : '0.6rem' }}>
              {isCompactScreen ? (
                <div style={{ width: '28px', height: '28px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'visible' }}>
                  <div style={{ transform: 'scale(0.62)', transformOrigin: 'center' }}>
                    <PlayerFaceBadge player={p} photoURL={!p.isCpu ? userData.photoURL : undefined} mood={mood} />
                  </div>
                </div>
              ) : (
                <PlayerFaceBadge player={p} photoURL={!p.isCpu ? userData.photoURL : undefined} mood={mood} />
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 'bold', fontSize: isCompactScreen ? '0.68rem' : '0.84rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.28rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: p.shirtColor, display: 'inline-block', flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-primary)' }}>{p.name} {p.bankrupt ? '(Faliu)' : ''}</span>
                  {p.skipTurns > 0 && !p.bankrupt && (
                    <span title="Na Prisão — não recebe aluguel" style={{ fontSize: '0.6rem', fontWeight: 800, color: '#ef4444', background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '999px', padding: '0 0.28rem', flexShrink: 0 }}>
                      🔒{p.skipTurns}
                    </span>
                  )}
                  {(p.brokerCards || 0) > 0 && !p.bankrupt && (
                    <span title="Corretor de Imóveis ativo — recebe aluguel mesmo na Prisão" style={{ fontSize: '0.62rem', fontWeight: 800, color: '#0284c7', background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.4)', borderRadius: '999px', padding: '0 0.25rem', flexShrink: 0 }}>
                      🤵{p.brokerCards! > 1 ? p.brokerCards : ''}
                    </span>
                  )}
                </div>
                {isCompactScreen ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', marginTop: '1px' }}>
                    <div style={{ fontSize: '0.64rem', color: 'var(--gold-primary)', display: 'flex', alignItems: 'center', gap: '0.22rem', fontWeight: 700 }}>
                      <Coins size={9} /> {p.money.toLocaleString('pt-BR')}
                      {(p.loanDebt || 0) > 0 ? <span style={{ color: '#ef4444', fontSize: '0.58rem' }}>(-${p.loanDebt})</span> : null}
                    </div>
                    <div style={{ fontSize: '0.6rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.22rem', flexWrap: 'wrap' }}>
                      <span>{ownedProps.length}t</span>
                      {builtCount > 0 ? <>• <Home size={9} />{builtCount}</> : null}
                      {ownedCompanies.length > 0 && (
                        <span title={ownedCompanies.map(c => c.name).join(', ')}>
                          • {ownedCompanies.map(c => c.icon).join('')}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.74rem', color: 'var(--gold-primary)', display: 'flex', alignItems: 'center', gap: '0.28rem', flexWrap: 'wrap', marginTop: '2px', fontWeight: 600 }}>
                    {ownedCompanies.length > 0 && (
                      <span title={ownedCompanies.map(c => c.name).join(', ')} style={{ fontSize: '0.8rem' }}>
                        {ownedCompanies.map(c => c.icon).join(' ')} •
                      </span>
                    )}
                    <Coins size={11} /> {p.money.toLocaleString('pt-BR')} • {ownedProps.length === 1 ? '1 terreno' : `${ownedProps.length} terrenos`}
                    {builtCount > 0 ? <> • <Home size={11} /> {builtCount}</> : null}
                    {(p.loanDebt || 0) > 0 ? <span style={{ color: '#ef4444', fontSize: '0.68rem' }}>• 🏦 -${p.loanDebt}</span> : null}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Visualização em zoom da casa atual do tabuleiro por onde o jogador está passando */}
        {!isCompactScreen && !winner && (() => {
          const previewIdx = liveTile?.index ?? activePlayer?.position ?? 0;
          const previewPlayerName = liveTile?.playerName || activePlayer?.name || '';
          const tile = tiles[previewIdx];
          if (!tile) return null;
          const badgeMap: Record<BoardTile['type'], string> = {
            start: 'PARTIDA',
            property: 'PROPRIEDADE',
            company: 'COMPANHIA',
            chance: 'SORTE / REVÉS',
            tax: 'IMPOSTO',
            jail: 'PRISÃO',
            parking: 'FÉRIAS',
          };
          const owner = tile.ownerIndex !== undefined ? players[tile.ownerIndex] : undefined;
          const rentVal = tile.type === 'property' && owner ? getPropertyRent(tile) : 0;
          const footerText =
            (tile.type === 'property' || tile.type === 'company') && tile.price
              ? `${tile.icon ? `${tile.icon} ` : ''}$${tile.price}`
              : tile.type === 'start'
                ? '+200 MOEDAS'
                : tile.type === 'tax'
                  ? '10% + BENS'
                  : tile.type === 'chance'
                    ? 'TIRE CARTA'
                    : tile.index === GOTO_JAIL_TILE_INDEX
                      ? 'DETENÇÃO'
                      : 'LIVRE';
          const footerColor =
            (tile.type === 'property' || tile.type === 'company') && tile.price
              ? '#059669'
              : tile.type === 'start'
                ? '#15803d'
                : tile.type === 'tax'
                  ? '#dc2626'
                  : tile.type === 'chance'
                    ? '#b45309'
                    : tile.index === GOTO_JAIL_TILE_INDEX
                      ? '#334155'
                      : '#475569';
          const bLevel = tile.houses || 0;
          const buildingBadge =
            bLevel >= 5 ? '🏬 Shopping'
            : bLevel === 4 ? '🏨 Hotel'
            : bLevel > 0 ? `${'🏠'.repeat(bLevel)} ${bLevel} ${bLevel === 1 ? 'Casa' : 'Casas'}`
            : null;

          return (
            <div style={{ marginTop: '0.25rem', width: '176px', alignSelf: 'flex-start' }}>
              <div style={{ fontSize: '0.64rem', fontWeight: 800, color: 'var(--text-secondary)', letterSpacing: '0.05em', textTransform: 'uppercase', marginBottom: '0.22rem', paddingLeft: '2px' }}>
                📍 Casa Atual ({previewPlayerName})
              </div>
              <div
                style={{
                  background: '#f8fafc',
                  border: '3px solid #334155',
                  borderRadius: '10px',
                  overflow: 'hidden',
                  boxShadow: '0 8px 22px rgba(0,0,0,0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: '154px',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ background: tile.color, padding: '0.35rem 0.45rem', textAlign: 'center', color: '#ffffff', fontWeight: 900, fontSize: '0.72rem', letterSpacing: '0.04em' }}>
                  {badgeMap[tile.type]}
                </div>
                <div style={{ padding: '0.55rem 0.5rem 0.35rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem', flex: 1, justifyContent: 'center' }}>
                  <div style={{ color: '#0f172a', fontWeight: 800, fontSize: '0.84rem', lineHeight: 1.2 }}>
                    {tile.name}
                  </div>
                  {buildingBadge && (
                    <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#0f172a', background: '#e2e8f0', borderRadius: '999px', padding: '0.08rem 0.45rem' }}>
                      {buildingBadge}
                    </div>
                  )}
                  <div style={{ color: footerColor, fontWeight: 900, fontSize: '0.88rem', marginTop: '0.15rem' }}>
                    {footerText}
                  </div>
                  {owner && rentVal > 0 && (
                    <div style={{ fontSize: '0.66rem', fontWeight: 700, color: '#475569' }}>
                      Aluguel: ${rentVal}
                    </div>
                  )}
                </div>
                {owner && (
                  <div style={{ background: '#334155', color: '#ffffff', padding: '0.26rem 0.45rem', textAlign: 'center', fontWeight: 800, fontSize: '0.72rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem', borderTop: '2px solid #475569' }}>
                    <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: owner.shirtColor, display: 'inline-block', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{owner.name}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </div>
      )}

      {/* Histórico das últimas ações (Direita — oculto no celular para não cobrir o tabuleiro) */}
      {actionHistory.length > 0 && !isCompactScreen && (
        <div style={{ position: 'fixed', right: '16px', top: '72px', width: '270px', maxWidth: '34vw', display: 'flex', flexDirection: 'column', gap: '0.35rem', zIndex: 10 }}>
          <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', letterSpacing: '0.06em', textTransform: 'uppercase', paddingLeft: '4px' }}>
            Últimas jogadas
          </div>
          {actionHistory.map((item, idx) => (
            <div key={idx} style={{ padding: '0.45rem 0.65rem', borderRadius: '8px', background: 'var(--bg-panel)', border: idx === 0 ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)', color: idx === 0 ? 'var(--text-primary)' : 'var(--text-secondary)', fontSize: '0.74rem', lineHeight: 1.3 }}>
              {item}
            </div>
          ))}
        </div>
      )}

      {/* Suas Cédulas em Mãos (Inferior Direita — recolhido em pílula no celular) */}
      {(() => {
        const me = players.find(p => p.id === userData.uid) || players[0];
        if (!me) return null;
        const bills = billsMapToList(matchStarted ? myBills : billSelection);
        if (isCompactScreen && !billsExpanded) {
          return (
            <button
              type="button"
              onClick={() => setBillsExpanded(true)}
              style={{ position: 'fixed', right: '8px', bottom: '8px', padding: '0.35rem 0.65rem', borderRadius: '999px', background: 'var(--bg-panel)', border: '1px solid rgba(34,197,94,0.45)', color: '#16a34a', fontWeight: 800, fontSize: '0.72rem', zIndex: 13, cursor: 'pointer' }}
            >
              💵 ${me.money.toLocaleString('pt-BR')} ▴
            </button>
          );
        }
        return (
          <div style={{ position: 'fixed', right: isCompactScreen ? '8px' : '16px', bottom: isCompactScreen ? '8px' : '16px', maxWidth: isCompactScreen ? '240px' : '295px', padding: isCompactScreen ? '0.45rem 0.6rem' : '0.65rem 0.8rem', borderRadius: '12px', background: 'var(--bg-panel)', border: '1px solid rgba(34,197,94,0.45)', color: 'var(--text-primary)', zIndex: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#16a34a', letterSpacing: '0.04em' }}>💵 SUAS CÉDULAS</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--gold-primary)' }}>${me.money.toLocaleString('pt-BR')}</span>
                {isCompactScreen && (
                  <button type="button" onClick={() => setBillsExpanded(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.8rem', padding: 0 }}>✕</button>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.25rem' }}>
              {bills.length === 0 ? (
                <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Sem cédulas disponíveis</span>
              ) : (
                bills.map(b => (
                  <RealisticBanknote key={b.value} {...b} compact />
                ))
              )}
            </div>
          </div>
        );
      })()}

      {/* Modal Pré-Partida: 1) Escolha de Cédulas ($1.200) -> 2) Disputa nos Dados pela Ordem */}
      {!matchStarted && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40, padding: '1rem' }}>
          <div className="glass-panel" style={{ position: 'relative', maxWidth: '610px', width: '100%', padding: '1.5rem', border: '2px solid rgba(34,197,94,0.55)', textAlign: 'center', maxHeight: '92vh', overflowY: 'auto', color: 'var(--text-primary)' }}>
            <button
              type="button"
              onClick={handleExitClean}
              className="login-btn"
              title="Sair da missão"
              style={{ position: 'absolute', top: '0.9rem', left: '0.9rem', padding: '0.35rem 0.75rem', fontSize: '0.78rem', background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(239,68,68,0.45)', color: '#dc2626', borderRadius: '8px', cursor: 'pointer', fontWeight: 700 }}
            >
              ← Sair
            </button>
            <button
              type="button"
              onClick={() => setTutorialStep(0)}
              className="login-btn"
              title="Aprender como jogar passo a passo"
              style={{ position: 'absolute', top: '0.9rem', right: '0.9rem', padding: '0.35rem 0.75rem', fontSize: '0.78rem', background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.45)', color: '#0284c7', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700 }}
            >
              <GraduationCap size={15} /> Tutorial
            </button>
            {preGameStep === 'bills' ? (
              <>
                <div style={{ fontSize: '0.75rem', fontWeight: 900, color: '#16a34a', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '0.3rem' }}>
                  🏦 Passo 1 de 2 · Banco
                </div>
                <h3 style={{ margin: '0 0 0.35rem 0', fontSize: '1.2rem', color: 'var(--text-primary)' }}>Escolha suas Cédulas Iniciais (${startingMoney.toLocaleString('pt-BR')})</h3>
                <p style={{ margin: '0 0 0.85rem 0', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  Monte seu pacote de <strong style={{ color: 'var(--gold-primary)' }}>${startingMoney.toLocaleString('pt-BR')}</strong> com as notas que preferir (lembre de separar notas menores para troco!):
                </p>

                <div style={{ display: 'flex', gap: '0.45rem', justifyContent: 'center', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
                  <button
                    type="button"
                    onClick={() => setBillSelection(buildDefaultBillsPacket(startingMoney))}
                    className="login-btn"
                    style={{ padding: '0.35rem 0.7rem', fontSize: '0.74rem', background: 'rgba(34,197,94,0.16)', border: '1px solid rgba(34,197,94,0.45)', color: '#15803d', fontWeight: 700 }}
                  >
                    ⚖️ Troco Fácil (${startingMoney.toLocaleString('pt-BR')})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const hi: Record<number, number> = {};
                      for (const b of breakdownBanknotes(startingMoney)) hi[b.value] = b.count;
                      setBillSelection(hi);
                    }}
                    className="login-btn"
                    style={{ padding: '0.35rem 0.7rem', fontSize: '0.74rem', background: 'rgba(168,85,247,0.16)', border: '1px solid rgba(168,85,247,0.45)', color: '#7e22ce', fontWeight: 700 }}
                  >
                    💎 Notas Altas (${startingMoney.toLocaleString('pt-BR')})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillSelection({ 100: Math.floor(startingMoney / 100) })}
                    className="login-btn"
                    style={{ padding: '0.35rem 0.7rem', fontSize: '0.74rem', background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.45)', color: '#0369a1', fontWeight: 700 }}
                  >
                    💵 {Math.floor(startingMoney / 100)}× $100
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillSelection({})}
                    className="login-btn"
                    style={{ padding: '0.35rem 0.7rem', fontSize: '0.74rem', background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.4)', color: '#dc2626', fontWeight: 700 }}
                  >
                    Limpar
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: '0.6rem', marginBottom: '0.95rem', padding: '0.75rem', borderRadius: '12px', background: 'var(--bg-card)', border: '1px solid var(--border-glass)' }}>
                  {BANKNOTE_DENOMS.map(denom => {
                    const cnt = billSelection[denom.value] || 0;
                    const canAdd1 = chosenBillTotal + denom.value <= startingMoney;
                    const canAdd5 = chosenBillTotal + denom.value * 5 <= startingMoney;
                    return (
                      <div key={denom.value} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem', padding: '0.4rem', borderRadius: '8px', background: 'rgba(128,128,128,0.06)' }}>
                        <RealisticBanknote {...denom} count={cnt} compact />
                        <div style={{ display: 'flex', gap: '0.25rem' }}>
                          <button
                            type="button"
                            disabled={cnt <= 0}
                            onClick={() => setBillSelection(prev => ({ ...prev, [denom.value]: Math.max(0, (prev[denom.value] || 0) - 1) }))}
                            style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'var(--bg-panel)', color: 'var(--text-primary)', fontWeight: 900, cursor: cnt > 0 ? 'pointer' : 'not-allowed', opacity: cnt > 0 ? 1 : 0.35 }}
                          >
                            -
                          </button>
                          <button
                            type="button"
                            disabled={!canAdd1}
                            onClick={() => setBillSelection(prev => ({ ...prev, [denom.value]: (prev[denom.value] || 0) + 1 }))}
                            style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid rgba(34,197,94,0.45)', background: 'rgba(34,197,94,0.18)', color: '#15803d', fontWeight: 900, cursor: canAdd1 ? 'pointer' : 'not-allowed', opacity: canAdd1 ? 1 : 0.35 }}
                          >
                            +
                          </button>
                          {denom.value <= 50 && (
                            <button
                              type="button"
                              disabled={!canAdd5}
                              onClick={() => setBillSelection(prev => ({ ...prev, [denom.value]: (prev[denom.value] || 0) + 5 }))}
                              style={{ padding: '0 5px', height: '24px', borderRadius: '6px', border: '1px solid rgba(34,197,94,0.45)', background: 'rgba(34,197,94,0.14)', color: '#15803d', fontSize: '0.68rem', fontWeight: 800, cursor: canAdd5 ? 'pointer' : 'not-allowed', opacity: canAdd5 ? 1 : 0.35 }}
                            >
                              +5
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{ marginBottom: '0.9rem', fontSize: '0.92rem', fontWeight: 800 }}>
                  Total escolhido:{' '}
                  <span style={{ color: chosenBillTotal === startingMoney ? '#4ade80' : '#fbbf24' }}>
                    ${chosenBillTotal.toLocaleString('pt-BR')}
                  </span>{' '}
                  / ${startingMoney.toLocaleString('pt-BR')}
                  {chosenBillTotal < startingMoney && (
                    <span style={{ color: '#94a3b8', fontSize: '0.78rem', marginLeft: '6px' }}>
                      (Faltam ${(startingMoney - chosenBillTotal).toLocaleString('pt-BR')})
                    </span>
                  )}
                </div>

                <button
                  disabled={chosenBillTotal !== startingMoney}
                  onClick={() => {
                    saveBillsPacket(userData.uid, startingMoney, billSelection);
                    setMyBills({ ...billSelection });
                    setPreGameStep('order');
                  }}
                  className="login-btn"
                  style={{ width: '100%', padding: '0.8rem', background: chosenBillTotal === startingMoney ? 'linear-gradient(135deg, #22c55e, #15803d)' : 'rgba(255,255,255,0.12)', color: chosenBillTotal === startingMoney ? '#fff' : '#94a3b8', fontWeight: 800, fontSize: '0.98rem', border: 'none', cursor: chosenBillTotal === startingMoney ? 'pointer' : 'not-allowed' }}
                >
                  💵 Confirmar Cédulas e Sortear Ordem nos Dados →
                </button>
              </>
            ) : (
              <>
                <div style={{ fontSize: '0.75rem', fontWeight: 900, color: 'var(--gold-primary)', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '0.3rem' }}>
                  🎲 Passo 2 de 2 · Disputa de Início
                </div>
                <h3 style={{ margin: '0 0 0.35rem 0', fontSize: '1.2rem', color: 'var(--text-primary)' }}>Quem tirar mais pontos nos dados começa!</h3>
                <p style={{ margin: '0 0 0.55rem 0', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  A ordem de jogada vai do maior para o menor resultado nos 2 dados.
                </p>

                <OrderDice3DCanvas dice={diceValues} rolling={rollingOrder} />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.15rem' }}>
                  {[...players]
                    .sort((a, b) => (orderRolls[b.id]?.total ?? -1) - (orderRolls[a.id]?.total ?? -1))
                    .map((pl, rankIdx) => {
                      const roll = orderRolls[pl.id];
                      const cfg = pl.avatarConfig || {};
                      const isModelFile = (u?: string) => !!u && /\.(glb|gltf)(\?|$)/i.test(u);
                      const modelUrl = cfg.customModelUrl || '';
                      const skinUrl = [cfg.customSkinUrl, cfg.modelTextureUrl].find((u: any) => u && !isModelFile(u)) || '';
                      return (
                        <div key={pl.id} style={{ padding: '0.5rem 0.9rem', borderRadius: '10px', background: 'var(--bg-card)', border: roll && rankIdx === 0 ? '1.5px solid var(--gold-primary)' : '1px solid var(--border-glass)', color: 'var(--text-primary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                            <span style={{ fontWeight: 900, color: roll ? (rankIdx === 0 ? 'var(--gold-primary)' : 'var(--text-secondary)') : 'var(--text-secondary)', width: '26px', textAlign: 'left', flexShrink: 0 }}>
                              {roll ? `${rankIdx + 1}º` : '—'}
                            </span>
                            <div style={{ width: 46, height: 46, borderRadius: 8, overflow: 'hidden', background: 'rgba(128,128,128,0.1)', border: `1px solid ${pl.shirtColor}88`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              {pl.isCpu ? (
                                modelUrl || skinUrl ? (
                                  <MonsterThumb
                                    thumbKey={`order_${pl.id}_${modelUrl}_${skinUrl}_${cfg.customRotY || 0}`}
                                    modelUrl={modelUrl}
                                    skinUrl={skinUrl}
                                    slim={cfg.gender === 'female'}
                                    rotY={cfg.customRotY}
                                    zoom={cfg.customZoom}
                                    size={46}
                                  />
                                ) : (
                                  <AvatarCharacter config={cfg} size={44} interactive={false} />
                                )
                              ) : userData.photoURL && !cfg.customModelUrl && !cfg.skinColor ? (
                                <img src={userData.photoURL} alt={pl.name} style={{ width: 46, height: 46, objectFit: 'cover' }} />
                              ) : (
                                <AvatarCharacter config={cfg} size={44} interactive={false} />
                              )}
                            </div>
                            <strong style={{ fontSize: '0.92rem', textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-primary)' }}>
                              {pl.name}
                            </strong>
                          </div>
                          <span style={{ fontWeight: 800, color: roll ? '#16a34a' : 'var(--text-secondary)', fontSize: '0.88rem', flexShrink: 0 }}>
                            {roll ? `🎲 ${roll.d1} + ${roll.d2} = ${roll.total}` : 'Aguardando...'}
                          </span>
                        </div>
                      );
                    })}
                </div>

                {Object.keys(orderRolls).length < players.length ? (
                  <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                    {!isPvp && Object.keys(orderRolls).length === 0 && (
                      <button
                        type="button"
                        disabled={rollingOrder || randomizingOpponents}
                        onClick={handleRandomizeOpponents}
                        className="login-btn"
                        style={{ flex: '0 0 auto', padding: '0.8rem 1rem', background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.45)', color: '#0369a1', fontWeight: 800, fontSize: '0.9rem' }}
                      >
                        {randomizingOpponents ? '⏳ Sorteando...' : '🔀 Aleatorizar Oponentes'}
                      </button>
                    )}
                    <button
                      disabled={rollingOrder || randomizingOpponents}
                      onClick={handleRollTurnOrder}
                      className="login-btn"
                      style={{ flex: 1, minWidth: '220px', padding: '0.8rem', background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: '#000', fontWeight: 900, fontSize: '1rem', border: 'none' }}
                    >
                      {rollingOrder ? '🎲 Rolando dados dos participantes...' : '🎲 Rolar Dados para Definir Ordem!'}
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={handleStartMatchWithOrder}
                    className="login-btn"
                    style={{ width: '100%', padding: '0.8rem', background: 'linear-gradient(135deg, #22c55e, #15803d)', color: '#fff', fontWeight: 800, fontSize: '1rem', border: 'none' }}
                  >
                    🎮 Iniciar Partida nesta Ordem!
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal Ranking do Banco Imobiliário (disponível após finalizar a partida) */}
      {showRanking && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => setShowRanking(false)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '580px', width: '100%', padding: '1.4rem', border: '1px solid rgba(245,158,11,0.5)', background: 'var(--bg-panel)', color: 'var(--text-primary)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, color: '#b45309', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Trophy size={20} color="#d97706" /> Ranking — Banco Imobiliário 3D
              </h3>
              <button onClick={() => setShowRanking(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            {rankings.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: '1.5rem 0' }}>Nenhuma partida registrada ainda.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '380px', overflowY: 'auto' }}>
                {rankings.slice(0, 15).map((r, i) => (
                  <div key={r.studentId} style={{ padding: '0.65rem 0.85rem', borderRadius: '10px', background: 'var(--bg-card)', border: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <span style={{ fontWeight: 800, color: i < 3 ? '#d97706' : 'var(--text-secondary)', width: '24px' }}>{i + 1}º</span>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '0.9rem', color: 'var(--text-primary)' }}>{r.studentName}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
                          {r.wins}V · {r.propertiesOwned} terrenos · 🏗️ {r.totalBuildings ?? (r.housesBuilt + r.hotelsBuilt + r.shoppingsBuilt)} (🏠{r.housesBuilt} 🏨{r.hotelsBuilt} 🏬{r.shoppingsBuilt})
                          {r.bestTimeMs ? ` · ⏱️ ${formatStopwatchMs(r.bestTimeMs)}` : ''}
                        </div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <strong style={{ color: '#15803d', fontSize: '0.92rem', display: 'block' }} title="Patrimônio Total (Saldo + Terrenos + Construções)">
                        Patrimônio: ${r.bestNetWorth.toLocaleString('pt-BR')}
                      </strong>
                      {r.bestCash !== undefined && (
                        <span style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 700 }}>
                          Caixa: ${r.bestCash.toLocaleString('pt-BR')}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Carta de Sorte ou Revés (só abre após pegar a carta do monte no tabuleiro) */}
      {pendingChanceCard && !pendingChanceCard.boardPickPending && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.68)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 32, padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '390px', width: '100%', padding: '1.5rem', border: '2px solid #f59e0b', textAlign: 'center', background: 'linear-gradient(160deg, rgba(30,41,59,0.98), rgba(15,23,42,0.98))' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#fbbf24', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '0.5rem' }}>
              🃏 Carta de Sorte ou Revés · {players[pendingChanceCard.playerIndex]?.name}
            </div>
            {!pendingChanceCard.revealed ? (
              <>
                <div style={{ margin: '0.8rem auto 1.2rem', width: '170px', height: '105px', borderRadius: '12px', background: 'linear-gradient(135deg, #f59e0b, #b45309)', border: '2px solid #fde68a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', fontWeight: 900, color: '#fff', boxShadow: '0 8px 24px rgba(245,158,11,0.35)' }}>
                  SORTE OU REVÉS
                </div>
                <button
                  onClick={() => setPendingChanceCard(prev => (prev ? { ...prev, revealed: true } : null))}
                  className="login-btn"
                  style={{ width: '100%', padding: '0.75rem', background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: '#000', fontWeight: 800, border: 'none' }}
                >
                  🃏 Virar Carta
                </button>
              </>
            ) : (() => {
              const lucky = isChanceCardLucky(pendingChanceCard.card);
              return (
              <>
                <div style={{ padding: '1.1rem', borderRadius: '12px', background: lucky ? 'rgba(34,197,94,0.14)' : 'rgba(239,68,68,0.14)', border: `1px solid ${lucky ? 'rgba(34,197,94,0.45)' : 'rgba(239,68,68,0.45)'}`, margin: '0.75rem 0 1.1rem' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 900, letterSpacing: '0.08em', color: lucky ? '#4ade80' : '#f87171', marginBottom: '0.25rem' }}>
                    {lucky ? '🎉 CARTA DE SORTE' : '⚠️ CARTA DE REVÉS'}
                  </div>
                  <p style={{ margin: 0, fontSize: '0.94rem', color: '#f8fafc', lineHeight: 1.4 }}>{pendingChanceCard.card.text}</p>
                </div>
                {!players[pendingChanceCard.playerIndex]?.isCpu && (
                  <button
                    onClick={applyPendingChanceCard}
                    className="login-btn"
                    style={{ width: '100%', padding: '0.75rem', background: lucky ? '#22c55e' : '#ef4444', color: lucky ? '#000' : '#fff', fontWeight: 800, border: 'none' }}
                  >
                    Ok ({chanceAutoCloseSec}s)
                  </button>
                )}
              </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Modal de Construção / Expansão de Propriedade (com pagamento em cédulas) */}
      {pendingUpgradeTile && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 30, padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '470px', width: '100%', padding: '1.35rem', border: `2px solid ${pendingUpgradeTile.color}`, textAlign: 'center' }}>
            <Building2 size={28} color="#22c55e" style={{ marginBottom: '0.35rem' }} />
            <h3 style={{ margin: '0 0 0.3rem 0' }}>Expandir {pendingUpgradeTile.name}</h3>
            <p style={{ margin: '0 0 0.85rem 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              Nível atual: <strong>{getBuildingLabel(pendingUpgradeTile.houses)}</strong> → Próximo: <strong style={{ color: '#15803d' }}>{getBuildingLabel((pendingUpgradeTile.houses || 0) + 1)}</strong>
            </p>
            <BanknotePaymentPicker
              targetAmount={getBuildCost(pendingUpgradeTile)}
              billCounts={myBills}
              cancelLabel="Agora não"
              confirmLabel="🏗️ Pagar e Construir!"
              onCancel={() => handleUpgradeProperty(false)}
              onConfirm={(sel, chg) => {
                setMyBills(prev => {
                  const next = { ...prev };
                  Object.entries(sel).forEach(([v, c]) => { next[Number(v)] = Math.max(0, (next[Number(v)] || 0) - c); });
                  if (chg > 0) for (const cb of breakdownBanknotes(chg)) next[cb.value] = (next[cb.value] || 0) + cb.count;
                  return next;
                });
                handleUpgradeProperty(true);
              }}
            />
          </div>
        </div>
      )}

      {/* Modal Banco & Empréstimos (25% juros) */}
      {showBankModal && (() => {
        const myIdx = players.findIndex(p => p.id === userData.uid);
        const me = myIdx >= 0 ? players[myIdx] : players[0];
        const curDebt = me?.loanDebt || 0;
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 38, padding: '1rem' }} onClick={() => setShowBankModal(false)}>
            <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '450px', width: '100%', padding: '1.35rem', border: '1px solid rgba(245,158,11,0.5)', background: 'var(--bg-panel)', color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <h3 style={{ margin: 0, color: 'var(--gold-primary)' }}>🏦 Banco & Empréstimos</h3>
                <button onClick={() => setShowBankModal(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 800 }}>✕</button>
              </div>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 0.9rem 0' }}>
                Precisa de dinheiro para investir ou pagar dívidas? O Banco empresta com <strong>20% de juros</strong> (teto de $1.800 em dívida). Ao passar pelo Início, até $100 são abatidos automaticamente.
              </p>
              <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--border-glass)', marginBottom: '0.9rem', display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                <span>Saldo atual: <strong style={{ color: '#15803d' }}>${me?.money.toLocaleString('pt-BR')}</strong></span>
                <span>Dívida no Banco: <strong style={{ color: curDebt > 0 ? '#dc2626' : 'var(--text-secondary)' }}>${curDebt}</strong></span>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                {[200, 400, 600].map(amt => {
                  const cost = Math.round(amt * 1.2);
                  const allowed = curDebt + cost <= 1800;
                  return (
                    <button
                      key={amt}
                      disabled={!allowed}
                      onClick={() => handleTakeBankLoan(amt)}
                      className="login-btn"
                      style={{ flex: 1, minWidth: '115px', padding: '0.55rem', fontSize: '0.78rem', background: allowed ? 'rgba(245,158,11,0.18)' : 'var(--bg-card)', border: '1px solid rgba(245,158,11,0.5)', color: allowed ? '#b45309' : 'var(--text-secondary)', fontWeight: 700, cursor: allowed ? 'pointer' : 'not-allowed' }}
                    >
                      +${amt} <span style={{ display: 'block', fontSize: '0.66rem', opacity: 0.85 }}>(dívida +${cost})</span>
                    </button>
                  );
                })}
              </div>
              {curDebt > 0 && (me?.money || 0) > 0 && (
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button onClick={() => handleRepayBankLoan(100)} className="login-btn" style={{ flex: 1, padding: '0.5rem', fontSize: '0.78rem', background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.45)', color: '#15803d', fontWeight: 700 }}>
                    Amortizar $100
                  </button>
                  <button onClick={() => handleRepayBankLoan(curDebt)} className="login-btn" style={{ flex: 1, padding: '0.5rem', fontSize: '0.78rem', background: '#22c55e', color: '#000', fontWeight: 800, border: 'none' }}>
                    Quitar Tudo (${Math.min(curDebt, me?.money || 0)})
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Modal de Escolha Manual para Quitar Dívida (antes de falir) */}
      {pendingDebt && (() => {
        const myIdx = players.findIndex(p => p.id === userData.uid);
        const me = myIdx >= 0 ? players[myIdx] : players[0];
        const myProps = tiles.filter(t => t.ownerIndex === myIdx);
        const curDebt = me?.loanDebt || 0;
        const canRecover = (me?.money || 0) >= 0;
        const _canLoanMore = curDebt + 240 <= 1800;
        void _canLoanMore;
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 42, padding: '1rem' }}>
            <div className="glass-panel" style={{ maxWidth: '720px', width: '100%', padding: '1.35rem', border: '2px solid #ef4444', background: 'var(--bg-panel)', color: 'var(--text-primary)', maxHeight: '90vh', overflowY: 'auto' }}>
              <h3 style={{ margin: '0 0 0.35rem 0', color: '#dc2626' }}>⚠️ Saldo Negativo: ${me?.money}</h3>
              <p style={{ margin: '0 0 0.85rem 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                Analise as cartas de posse abaixo para decidir qual vender ao banco ou faça um empréstimo com juros (20%) para quitar sua dívida:
              </p>

              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
                {[200, 400].map(amt => {
                  const cost = Math.round(amt * 1.2);
                  const ok = curDebt + cost <= 1800;
                  return (
                    <button
                      key={amt}
                      disabled={!ok}
                      onClick={() => handleTakeBankLoan(amt)}
                      className="login-btn"
                      style={{ flex: 1, padding: '0.5rem', fontSize: '0.78rem', background: ok ? 'rgba(245,158,11,0.18)' : 'var(--bg-card)', border: '1px solid rgba(245,158,11,0.5)', color: ok ? '#b45309' : 'var(--text-secondary)', fontWeight: 700 }}
                    >
                      🏦 Empréstimo +${amt} (dívida +${cost})
                    </button>
                  );
                })}
              </div>

              <div style={{ maxHeight: '380px', overflowY: 'auto', marginBottom: '1rem', paddingRight: '4px' }}>
                {myProps.length === 0 ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: 0 }}>Você não possui mais terrenos para vender.</p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: '0.75rem' }}>
                    {myProps.map(t => (
                      <div key={t.index} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                        <TitleDeedCard tile={t} compact />
                        <button
                          onClick={() => handleSellPropertyToBank(t.index)}
                          className="login-btn"
                          style={{ padding: '0.4rem 0.65rem', fontSize: '0.74rem', background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.5)', color: '#dc2626', fontWeight: 700, width: '100%' }}
                        >
                          {(t.houses || 0) > 0
                            ? `Vender Imóvel (+$${Math.round(getBuildCost(t, t.houses || 1) * 0.5)})`
                            : `Vender Posse (+$${Math.round((t.price || 100) * 0.75)})`}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button
                  disabled={!canRecover}
                  onClick={() => handleResolvePendingDebt(false)}
                  className="login-btn"
                  style={{ flex: 1, minWidth: '200px', padding: '0.7rem', background: canRecover ? '#22c55e' : 'var(--bg-card)', color: canRecover ? '#000' : 'var(--text-secondary)', fontWeight: 800, border: canRecover ? 'none' : '1px solid var(--border-glass)', cursor: canRecover ? 'pointer' : 'not-allowed' }}
                >
                  ✅ Quitar Dívida e Continuar
                </button>
                <button
                  onClick={handleForfeitMatch}
                  className="login-btn"
                  style={{ flex: 1, minWidth: '170px', padding: '0.7rem', background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.55)', color: '#dc2626', fontWeight: 800 }}
                >
                  🏳️ Desistir da Partida
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Suas Cartas de Título de Posse (Visualizar & Vender ao Banco) */}
      {showManageProps && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 35, padding: '1rem' }} onClick={() => setShowManageProps(false)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '720px', width: '100%', padding: '1.35rem', border: '1px solid rgba(56,189,248,0.45)', background: 'var(--bg-panel)', color: 'var(--text-primary)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.08rem' }}>🃏 Suas Cartas de Título de Posse</h3>
              <button onClick={() => setShowManageProps(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 800 }}>✕</button>
            </div>
            {(() => {
              const myIdx = players.findIndex(p => p.id === userData.uid);
              const myProps = tiles.filter(t => t.ownerIndex === myIdx);
              if (myProps.length === 0) {
                return <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Você ainda não possui nenhum Título de Posse.</p>;
              }
              return (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: '0.75rem', maxHeight: '420px', overflowY: 'auto', paddingRight: '4px' }}>
                  {myProps.map(t => (
                    <div key={t.index} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <TitleDeedCard tile={t} compact />
                      <button
                        onClick={() => handleSellPropertyToBank(t.index)}
                        className="login-btn"
                        style={{ padding: '0.38rem 0.6rem', fontSize: '0.72rem', background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.45)', color: '#dc2626', fontWeight: 700, width: '100%' }}
                      >
                        {(t.houses || 0) > 0
                          ? `Vender Imóvel (+$${Math.round(getBuildCost(t, t.houses || 1) * 0.5)})`
                          : `Vender Posse (+$${Math.round((t.price || 100) * 0.75)})`}
                      </button>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Modal de Compra de Propriedade / Companhia (com Título de Posse + Pagamento em Cédulas) */}
      {pendingBuyTile && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.68)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 30, padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '500px', width: '100%', padding: '1.35rem', border: `2px solid ${afkSeconds >= 10 ? '#fbbf24' : pendingBuyTile.color}`, background: 'var(--bg-panel)', color: 'var(--text-primary)', textAlign: 'center', maxHeight: '92vh', overflowY: 'auto', animation: afkSeconds >= 10 ? 'afkPulseBtn 0.7s ease-in-out infinite alternate' : 'none' }}>
            {afkSeconds >= 10 && (
              <div style={{ marginBottom: '0.5rem', padding: '0.3rem 0.65rem', borderRadius: '999px', background: afkSeconds >= 20 ? 'rgba(239,68,68,0.18)' : 'rgba(245,158,11,0.18)', border: `1px solid ${afkSeconds >= 20 ? '#ef4444' : '#f59e0b'}`, color: afkSeconds >= 20 ? '#dc2626' : '#b45309', fontSize: '0.74rem', fontWeight: 800, display: 'inline-block' }}>
                ⏳ {30 - afkSeconds}s — compra será ignorada se não escolher
              </div>
            )}
            <div style={{ fontSize: '0.72rem', fontWeight: 900, color: 'var(--gold-primary)', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: '0.5rem' }}>
              📜 Título de Posse Disponível
            </div>
            <div style={{ maxWidth: '280px', margin: '0 auto 0.9rem' }}>
              <TitleDeedCard tile={pendingBuyTile} />
            </div>
            <BanknotePaymentPicker
              targetAmount={pendingBuyTile.price || 0}
              billCounts={myBills}
              cancelLabel="Passar"
              confirmLabel="💵 Pagar e Adquirir Posse!"
              onCancel={() => handleBuyProperty(false)}
              onConfirm={(sel, chg) => {
                setMyBills(prev => {
                  const next = { ...prev };
                  Object.entries(sel).forEach(([v, c]) => { next[Number(v)] = Math.max(0, (next[Number(v)] || 0) - c); });
                  if (chg > 0) for (const cb of breakdownBanknotes(chg)) next[cb.value] = (next[cb.value] || 0) + cb.count;
                  return next;
                });
                handleBuyProperty(true);
              }}
            />
          </div>
        </div>
      )}

      {/* Rodapé: Log do Turno + Botão Rolar 2 Dados */}
      <div style={{ position: 'fixed', bottom: isCompactScreen ? '8px' : '16px', left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: isCompactScreen ? '0.3rem' : '0.55rem', zIndex: 12, width: isCompactScreen ? 'calc(100vw - 120px)' : '92vw', maxWidth: '620px' }}>
        <div style={{ padding: isCompactScreen ? '0.3rem 0.65rem' : '0.55rem 1rem', borderRadius: '10px', background: 'var(--bg-panel)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: isCompactScreen ? '0.7rem' : '0.85rem', textAlign: 'center', width: '100%' }}>
          {eventLog}
        </div>
        {pendingChanceCard?.boardPickPending && (
          <button
            onClick={() => setPendingChanceCard(prev => (prev ? { ...prev, boardPickPending: false, revealed: true } : null))}
            className="login-btn"
            style={{ padding: '0.75rem 1.8rem', borderRadius: '999px', background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: '#000', fontWeight: 800, border: '2px solid #fde68a', boxShadow: '0 6px 20px rgba(245,158,11,0.45)', animation: afkSeconds >= 10 ? 'afkPulseBtn 0.7s ease-in-out infinite alternate' : 'none' }}
          >
            🃏 Pegar Carta do Tabuleiro {afkSeconds >= 10 ? `(${30 - afkSeconds}s)` : ''}
          </button>
        )}
        {matchStarted && !winner && gameSpeed === 0 && (
          <div style={{ padding: '0.4rem 1rem', borderRadius: '999px', background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.55)', color: '#dc2626', fontSize: '0.8rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <span>⏸️ Jogo Pausado</span>
            <button
              type="button"
              onClick={() => setGameSpeed(1)}
              style={{ background: '#22c55e', color: '#000', border: 'none', borderRadius: '999px', padding: '0.2rem 0.65rem', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer' }}
            >
              ▶ Retomar (1x)
            </button>
          </div>
        )}
        {matchStarted && !winner && isMyTurn && !escortBusy && !pendingBuyTile && !pendingUpgradeTile && !pendingChanceCard && !pendingDebt && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
            {activePlayer.skipTurns > 1 && (
              <>
                {activePlayer.money >= getBailCost(activePlayer) && (
                  <button onClick={handlePayBail} className="login-btn" style={{ padding: '0.65rem 1.1rem', borderRadius: '999px', background: '#f59e0b', color: '#000', fontWeight: 800, border: 'none' }}>
                    💰 Pagar Fiança (${getBailCost(activePlayer)})
                  </button>
                )}
                {(activePlayer.habeasCorpus || 0) > 0 && (
                  <button onClick={handleUseHabeasCorpus} className="login-btn" style={{ padding: '0.65rem 1.1rem', borderRadius: '999px', background: '#38bdf8', color: '#000', fontWeight: 800, border: 'none' }}>
                    📜 Usar Habeas Corpus
                  </button>
                )}
              </>
            )}
            <button
              onClick={handleRollDice}
              disabled={rolling}
              className="login-btn"
              style={{
                padding: isCompactScreen ? '0.45rem 0.9rem' : '0.75rem 1.8rem',
                fontSize: isCompactScreen ? '0.76rem' : '0.92rem',
                borderRadius: '999px',
                background: 'linear-gradient(135deg, #22c55e, #15803d)',
                color: '#fff',
                fontWeight: 800,
                border: afkSeconds >= 10 ? '2px solid #fbbf24' : 'none',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                boxShadow: '0 6px 20px rgba(34,197,94,0.35)',
                animation: afkSeconds >= 10 ? 'afkPulseBtn 0.7s ease-in-out infinite alternate' : 'none',
              }}
            >
              <Dices size={isCompactScreen ? 15 : 20} /> {rolling ? 'Rolando...' : activePlayer.skipTurns > 1 ? 'Tentar Dupla' : activePlayer.skipTurns === 1 ? 'Sair da Prisão' : isCompactScreen ? 'Rolar Dados' : 'Rolar 2 Dados 3D'}{afkSeconds >= 10 ? ` (${30 - afkSeconds}s)` : ''}
            </button>
            <button
              onClick={() => setShowManageProps(true)}
              className="login-btn"
              style={{ padding: isCompactScreen ? '0.42rem 0.7rem' : '0.65rem 1rem', fontSize: isCompactScreen ? '0.74rem' : '0.88rem', borderRadius: '999px', background: 'var(--bg-panel)', border: '1px solid rgba(56,189,248,0.55)', color: '#0284c7', fontWeight: 'bold' }}
            >
              🏠 {isCompactScreen ? 'Posses' : 'Cartas de Posse'}
            </button>
            <button
              onClick={() => setShowBankModal(true)}
              className="login-btn"
              style={{ padding: isCompactScreen ? '0.42rem 0.7rem' : '0.65rem 1rem', fontSize: isCompactScreen ? '0.74rem' : '0.88rem', borderRadius: '999px', background: 'var(--bg-panel)', border: '1px solid rgba(245,158,11,0.55)', color: 'var(--gold-primary)', fontWeight: 'bold' }}
            >
              🏦 Banco
            </button>
          </div>
        )}
        {winner && (
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
            <div style={{ padding: '0.75rem 1.5rem', borderRadius: '999px', background: !isPvp && humanLostToCpu ? '#ef4444' : '#fbbf24', color: !isPvp && humanLostToCpu ? '#fff' : '#000', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Trophy size={18} /> {!isPvp && humanLostToCpu ? `Derrota — ${winner.name} venceu!` : `Vitória de ${winner.name}!`}
            </div>
            <button
              onClick={handleRestartMatch}
              className="login-btn"
              style={{ padding: '0.75rem 1.45rem', borderRadius: '999px', background: 'linear-gradient(135deg, #22c55e, #15803d)', color: '#fff', fontWeight: 800, border: 'none', display: 'flex', alignItems: 'center', gap: '0.45rem', boxShadow: '0 6px 20px rgba(34,197,94,0.35)' }}
            >
              <RotateCcw size={17} /> Reiniciar Jogo
            </button>
          </div>
        )}
      </div>

      {/* Modal de Escolha após Desistência / Falência contra CPU */}
      {humanEliminatedChoice && !winner && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 55, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '460px', width: '100%', padding: '1.5rem', border: '2px solid #ef4444', background: 'var(--bg-panel)', color: 'var(--text-primary)', textAlign: 'center' }}>
            <div style={{ fontSize: '2.2rem', marginBottom: '0.4rem' }}>{humanEliminatedChoice.reason === 'forfeit' ? '🏳️' : '💸'}</div>
            <h3 style={{ margin: '0 0 0.45rem', color: '#dc2626', fontSize: '1.15rem' }}>
              {humanEliminatedChoice.reason === 'forfeit' ? 'Você desistiu da partida' : 'Você faliu nesta partida'}
            </h3>
            <p style={{ margin: '0 0 1.2rem', color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.45 }}>
              Ainda há oponentes da CPU jogando. O que deseja fazer agora?
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <button
                onClick={() => {
                  setHumanEliminatedChoice(null);
                  setSpectatingCpuFinish(true);
                  setGameSpeed(3);
                }}
                className="login-btn"
                style={{ width: '100%', padding: '0.8rem 1rem', background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', color: '#fff', fontWeight: 800, border: 'none', borderRadius: '10px' }}
              >
                👀 Continuar assistindo a CPU jogar (3x automático)
              </button>
              <button
                onClick={handleForceEndCpuMatch}
                className="login-btn"
                style={{ width: '100%', padding: '0.75rem 1rem', background: 'rgba(245,158,11,0.18)', border: '1px solid rgba(245,158,11,0.55)', color: '#b45309', fontWeight: 800, borderRadius: '10px' }}
              >
                🏁 Encerrar e ver o vencedor agora
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Escolha após Desistência no PvP */}
      {pvpForfeitChoice && !winner && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 55, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '440px', width: '100%', padding: '1.5rem', border: '2px solid #38bdf8', background: 'var(--bg-panel)', color: 'var(--text-primary)', textAlign: 'center' }}>
            <div style={{ fontSize: '2.2rem', marginBottom: '0.4rem' }}>🏳️</div>
            <h3 style={{ margin: '0 0 0.45rem', color: '#0284c7', fontSize: '1.15rem' }}>Você saiu da disputa</h3>
            <p style={{ margin: '0 0 1.2rem', color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.45 }}>
              Os demais jogadores continuam jogando normalmente. Deseja assistir ao restante da partida?
            </p>
            <div style={{ display: 'flex', gap: '0.65rem' }}>
              <button
                onClick={() => {
                  setPvpForfeitChoice(false);
                  setPvpSpectatorMode(true);
                }}
                className="login-btn"
                style={{ flex: 1, padding: '0.78rem', background: 'linear-gradient(135deg, #0284c7, #0369a1)', color: '#fff', fontWeight: 800, border: 'none', borderRadius: '10px' }}
              >
                👀 Assistir como Espectador
              </button>
              <button
                onClick={handleExitClean}
                className="login-btn"
                style={{ flex: 1, padding: '0.78rem', background: 'rgba(239,68,68,0.18)', border: '1px solid rgba(239,68,68,0.5)', color: '#dc2626', fontWeight: 800, borderRadius: '10px' }}
              >
                🚪 Sair do Jogo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Tutorial Guiado Passo a Passo */}
      {tutorialStep !== null && BOARD_TUTORIAL_STEPS[tutorialStep] && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(4px)', zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '520px', width: '100%', padding: '1.5rem', border: '2px solid rgba(56,189,248,0.6)', background: 'var(--bg-panel)', color: 'var(--text-primary)', textAlign: 'left', position: 'relative' }}>
            <button
              type="button"
              onClick={() => setTutorialStep(null)}
              style={{ position: 'absolute', top: '1rem', right: '1rem', background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}
              title="Fechar tutorial"
            >
              <X size={20} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#0284c7', fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.45rem' }}>
              <GraduationCap size={16} /> Tutorial Guiado • Passo {tutorialStep + 1} de {BOARD_TUTORIAL_STEPS.length}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.75rem' }}>
              <span style={{ fontSize: '1.9rem' }}>{BOARD_TUTORIAL_STEPS[tutorialStep].icon}</span>
              <h3 style={{ margin: 0, fontSize: '1.2rem', color: 'var(--text-primary)' }}>{BOARD_TUTORIAL_STEPS[tutorialStep].title}</h3>
            </div>
            <p style={{ margin: '0 0 0.85rem', color: 'var(--text-primary)', fontSize: '0.9rem', lineHeight: 1.55 }}>
              {BOARD_TUTORIAL_STEPS[tutorialStep].body}
            </p>
            <div style={{ padding: '0.7rem 0.85rem', borderRadius: '10px', background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.4)', color: 'var(--text-primary)', fontSize: '0.82rem', lineHeight: 1.45, marginBottom: '1.1rem' }}>
              💡 <strong>Dica:</strong> {BOARD_TUTORIAL_STEPS[tutorialStep].tip}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '0.35rem', marginBottom: '1rem' }}>
              {BOARD_TUTORIAL_STEPS.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setTutorialStep(idx)}
                  style={{
                    width: idx === tutorialStep ? '22px' : '8px',
                    height: '8px',
                    borderRadius: '999px',
                    border: 'none',
                    cursor: 'pointer',
                    background: idx === tutorialStep ? '#0284c7' : 'rgba(148,163,184,0.45)',
                    transition: 'all 0.2s',
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem' }}>
              <button
                type="button"
                onClick={() => setTutorialStep(s => (s !== null && s > 0 ? s - 1 : s))}
                disabled={tutorialStep === 0}
                className="login-btn"
                style={{ padding: '0.6rem 1rem', background: 'var(--bg-card)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', opacity: tutorialStep === 0 ? 0.45 : 1, borderRadius: '8px' }}
              >
                ← Anterior
              </button>
              {tutorialStep < BOARD_TUTORIAL_STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setTutorialStep(s => (s !== null ? s + 1 : 0))}
                  className="login-btn"
                  style={{ padding: '0.6rem 1.25rem', background: 'linear-gradient(135deg, #0284c7, #0369a1)', color: '#fff', fontWeight: 800, border: 'none', borderRadius: '8px' }}
                >
                  Próximo →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setTutorialStep(null)}
                  className="login-btn"
                  style={{ padding: '0.6rem 1.25rem', background: 'linear-gradient(135deg, #22c55e, #15803d)', color: '#fff', fontWeight: 800, border: 'none', borderRadius: '8px' }}
                >
                  ✅ Entendi, vamos jogar!
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Manual / Glossário Rápido In-Game */}
      {showHelpModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(4px)', zIndex: 68, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '680px', width: '100%', padding: '1.4rem', border: '1px solid var(--border-glass)', background: 'var(--bg-panel)', color: 'var(--text-primary)', maxHeight: '88vh', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <BookOpen size={20} color="var(--gold-primary)" />
                <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--gold-primary)' }}>Manual & Regras — Banco Imobiliário 3D</h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <button
                  type="button"
                  onClick={() => { setShowHelpModal(false); setTutorialStep(0); }}
                  className="login-btn"
                  style={{ padding: '0.35rem 0.7rem', fontSize: '0.76rem', background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.45)', color: '#0284c7', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 700 }}
                >
                  <GraduationCap size={14} /> Tutorial Guiado
                </button>
                <button type="button" onClick={() => setShowHelpModal(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <X size={20} />
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              {BOARD_HELP_TOPICS.map((t, idx) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setHelpTopicIdx(idx)}
                  className="login-btn"
                  style={{
                    padding: '0.42rem 0.78rem',
                    fontSize: '0.78rem',
                    borderRadius: '999px',
                    background: helpTopicIdx === idx ? 'var(--gold-primary)' : 'var(--bg-card)',
                    color: helpTopicIdx === idx ? '#000' : 'var(--text-primary)',
                    fontWeight: helpTopicIdx === idx ? 800 : 600,
                    border: helpTopicIdx === idx ? 'none' : '1px solid var(--border-glass)',
                  }}
                >
                  {t.icon} {t.label}
                </button>
              ))}
            </div>

            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingRight: '0.2rem' }}>
              {(BOARD_HELP_TOPICS[helpTopicIdx]?.items || []).map((entry, idx) => (
                <div key={idx} style={{ padding: '0.75rem 0.9rem', borderRadius: '10px', background: 'var(--bg-card)', border: '1px solid var(--border-glass)' }}>
                  <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#0284c7', marginBottom: '0.25rem' }}>{entry.q}</div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.48 }}>{entry.a}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showExitConfirm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={() => setShowExitConfirm(false)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ maxWidth: '400px', width: '100%', padding: '1.35rem', border: '1px solid var(--border-glass)', background: 'var(--bg-panel)', color: 'var(--text-primary)', textAlign: 'center' }}>
            <h3 style={{ margin: '0 0 0.45rem 0', fontSize: '1.1rem', color: 'var(--text-primary)' }}>Tem certeza que deseja sair?</h3>
            <p style={{ margin: '0 0 1.15rem 0', fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Se sair agora, o progresso desta partida em andamento será encerrado.
            </p>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button type="button" onClick={() => setShowExitConfirm(false)} className="login-btn" style={{ flex: 1, padding: '0.65rem', background: 'var(--bg-card)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontWeight: 700, borderRadius: '8px' }}>
                Continuar Jogando
              </button>
              <button type="button" onClick={handleExitClean} className="login-btn" style={{ flex: 1, padding: '0.65rem', background: '#ef4444', border: 'none', color: '#fff', fontWeight: 800, borderRadius: '8px' }}>
                Sair do Jogo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
