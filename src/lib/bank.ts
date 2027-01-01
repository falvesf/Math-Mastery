import { supabase } from './supabase';
import { DEFAULT_RANKS, getRankForXp, RANKS } from './ranks';
import { sendMailboxMessage } from './mailbox';

export type BankTxType = 'deposit' | 'withdraw' | 'invest' | 'redeem' | 'fee' | 'year_rollover' | 'cashback' | 'crypto_buy' | 'crypto_sell' | 'crypto_mine';

export interface BankTransaction {
  id: string;
  type: BankTxType;
  amount: number;
  fee?: number;
  description: string;
  createdAt: string;
}

export interface BankInvestment {
  id: string;
  fundId: 'tesouro_math' | 'fundo_patentes' | 'acoes_forja' | 'agro_graos' | 'coop_pecuaria';
  fundName: string;
  principal: number;
  entryIndex: number;
  investedAt: string;
}

export interface CryptoBlockRecord {
  blockNumber: number;
  hash: string;
  nonce: number;
  rewardMtc: number;
  minedAt: string;
}

export interface CreditInstallment {
  id: string;
  purchaseId: string;
  description: string;
  installmentNumber: number;
  totalInstallments: number;
  dueMonth: string; // YYYY-MM
  amount: number;
  paid: boolean;
  paidAt?: string;
}

export interface BankCardInfo {
  cardNumber: string; // 16 digits
  holderName: string;
  expiryLabel: string; // MM/AA
  expiresAt: string;
  cvc: string;
  pinHash: string;
  issuedAt: string;
  tierId: BankAccountTier['id'];
  closingDay?: number; // ex.: 5, 10, 15, 20
  dueDay?: number;     // ex.: 12, 17, 22, 27
  locked?: boolean;    // chega bloqueado pelos Correios ou bloqueado por 5 tentativas incorretas
  lockReason?: 'delivery' | 'too_many_attempts' | 'manual';
  failedPinAttempts?: number;
  backpackItemDocId?: string;
  installments: CreditInstallment[];
}

export interface CanceledBankCard {
  cardNumber: string;
  holderName: string;
  expiryLabel: string;
  tierId: BankAccountTier['id'];
  canceledAt: string;
  installments: CreditInstallment[];
}

export interface BankCardRequest {
  status: 'producing' | 'awaiting_claim';
  requestedAt: string;
  readyAt: string;
  holderName: string;
  pinHash: string;
  tierId: BankAccountTier['id'];
  closingDay: number;
  dueDay: number;
  deliveryMailSent?: boolean;
  isReplacement?: boolean;
  pendingCard?: BankCardInfo;
}

export interface BankAccount {
  studentId: string;
  tenantId: string;
  accountNumber: string;
  balance: number;
  pinHash: string | null;
  maintenanceActive: boolean;
  lastMaintenanceAt: string | null;
  investments: BankInvestment[];
  transactions: BankTransaction[];
  cryptoBalance?: number;
  cryptoMinedToday?: { date: string; count: number };
  cryptoBlocks?: CryptoBlockRecord[];
  card?: BankCardInfo | null;
  cardRequest?: BankCardRequest | null;
  replacesPreviousCard?: BankCardInfo | null;
  canceledCards?: CanceledBankCard[];
  cardOfferSent?: boolean;
  updatedAt: string;
}

export interface MarketFundSnapshot {
  id: 'tesouro_math' | 'fundo_patentes' | 'acoes_forja' | 'agro_graos' | 'coop_pecuaria';
  name: string;
  riskLabel: string;
  description: string;
  currentIndex: number;
  changePct: number;
  trend: 'up' | 'down' | 'flat';
  history: number[];
  color: string;
}

export const BANK_DEPOSIT_FEE_RATE = 0.02; // 2% (padrão Essencial)
export const BANK_WITHDRAW_FEE_RATE = 0.03; // 3% (padrão Essencial)
export const BANK_MAINTENANCE_FEE_RATE = 0.015; // 1.5% por semana (padrão Essencial)
const MAINTENANCE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export interface BankAccountTier {
  id: 'essencial' | 'vantagem' | 'prime' | 'prestige' | 'black';
  accountName: string;
  cardTitle: string;
  minTotal: number;
  depositFeeRate: number;
  withdrawFeeRate: number;
  maintenanceFeeRate: number;
  investProfitBonusRate: number;
  storeDiscountRate: number;
  cashbackRate: number;
  extraInventorySlots: number;
  gradient: string;
  borderColor: string;
  accentColor: string;
  labelColor: string;
  badgeBg: string;
}

export const BANK_ACCOUNT_TIERS: BankAccountTier[] = [
  {
    id: 'essencial',
    accountName: 'Conta Essencial',
    cardTitle: 'CARTÃO CLÁSSICO • MATH MASTERY',
    minTotal: 0,
    depositFeeRate: 0.02,
    withdrawFeeRate: 0.03,
    maintenanceFeeRate: 0.015,
    investProfitBonusRate: 0,
    storeDiscountRate: 0,
    cashbackRate: 0,
    extraInventorySlots: 0,
    gradient: 'linear-gradient(135deg, #1e293b 0%, #0f172a 70%, #020617 100%)',
    borderColor: 'rgba(148, 163, 184, 0.45)',
    accentColor: '#e2e8f0',
    labelColor: '#94a3b8',
    badgeBg: 'rgba(148, 163, 184, 0.16)',
  },
  {
    id: 'vantagem',
    accountName: 'Conta Vantagem',
    cardTitle: 'CARTÃO PRATA • MATH MASTERY',
    minTotal: 50000,
    depositFeeRate: 0.015,
    withdrawFeeRate: 0.025,
    maintenanceFeeRate: 0.01,
    investProfitBonusRate: 0.05,
    storeDiscountRate: 0.02,
    cashbackRate: 0.01,
    extraInventorySlots: 1,
    gradient: 'linear-gradient(135deg, #475569 0%, #1e293b 65%, #0f172a 100%)',
    borderColor: 'rgba(226, 232, 240, 0.65)',
    accentColor: '#f8fafc',
    labelColor: '#cbd5e1',
    badgeBg: 'rgba(226, 232, 240, 0.18)',
  },
  {
    id: 'prime',
    accountName: 'Conta Prime',
    cardTitle: 'CARTÃO OURO • MATH MASTERY',
    minTotal: 150000,
    depositFeeRate: 0.01,
    withdrawFeeRate: 0.02,
    maintenanceFeeRate: 0.0075,
    investProfitBonusRate: 0.1,
    storeDiscountRate: 0.04,
    cashbackRate: 0.02,
    extraInventorySlots: 2,
    gradient: 'linear-gradient(135deg, #064e3b 0%, #022c22 65%, #1e293b 100%)',
    borderColor: 'rgba(251, 191, 36, 0.65)',
    accentColor: '#fbbf24',
    labelColor: '#a7f3d0',
    badgeBg: 'rgba(251, 191, 36, 0.18)',
  },
  {
    id: 'prestige',
    accountName: 'Conta Prestige',
    cardTitle: 'CARTÃO PLATINA • MATH MASTERY',
    minTotal: 350000,
    depositFeeRate: 0.005,
    withdrawFeeRate: 0.01,
    maintenanceFeeRate: 0.004,
    investProfitBonusRate: 0.15,
    storeDiscountRate: 0.06,
    cashbackRate: 0.035,
    extraInventorySlots: 3,
    gradient: 'linear-gradient(135deg, #1e3a8a 0%, #0f172a 65%, #082f49 100%)',
    borderColor: 'rgba(125, 211, 252, 0.72)',
    accentColor: '#7dd3fc',
    labelColor: '#bae6fd',
    badgeBg: 'rgba(56, 189, 248, 0.18)',
  },
  {
    id: 'black',
    accountName: 'Conta Private',
    cardTitle: 'CARTÃO BLACK • MATH MASTERY',
    minTotal: 1000000,
    depositFeeRate: 0,
    withdrawFeeRate: 0.005,
    maintenanceFeeRate: 0,
    investProfitBonusRate: 0.25,
    storeDiscountRate: 0.1,
    cashbackRate: 0.05,
    extraInventorySlots: 5,
    gradient: 'linear-gradient(135deg, #18181b 0%, #09090b 65%, #27272a 100%)',
    borderColor: 'rgba(245, 158, 11, 0.8)',
    accentColor: '#fef08a',
    labelColor: '#fcd34d',
    badgeBg: 'rgba(245, 158, 11, 0.2)',
  },
];

export function getBankAccountTotalValue(acc: Pick<BankAccount, 'balance' | 'investments'>, liveInvestedValue?: number): number {
  const invested =
    typeof liveInvestedValue === 'number'
      ? liveInvestedValue
      : (acc.investments || []).reduce((sum, inv) => sum + (inv.principal || 0), 0);
  return Math.max(0, (acc.balance || 0) + invested);
}

export function getBankTierByTotal(totalInBank: number): BankAccountTier {
  let chosen = BANK_ACCOUNT_TIERS[0];
  for (const tier of BANK_ACCOUNT_TIERS) {
    if (totalInBank >= tier.minTotal) chosen = tier;
  }
  return chosen;
}

export function getNextBankTier(currentTierId: BankAccountTier['id']): BankAccountTier | null {
  const idx = BANK_ACCOUNT_TIERS.findIndex(t => t.id === currentTierId);
  if (idx < 0 || idx >= BANK_ACCOUNT_TIERS.length - 1) return null;
  return BANK_ACCOUNT_TIERS[idx + 1];
}

export function isBankUnlockedForStudent(xp: number, classId?: string): boolean {
  const rankList = RANKS.length > 0 ? RANKS : DEFAULT_RANKS;
  const firstBronze = rankList.find(r => r.name.toLowerCase().includes('bronze'));
  if (firstBronze) {
    return xp >= firstBronze.minXp;
  }
  const current = getRankForXp(xp, classId);
  const idx = rankList.findIndex(r => r.name === current.name);
  return idx >= 1;
}

export async function hashBankPin(pin: string): Promise<string> {
  const clean = pin.trim();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mm_bank_${clean}`));
    return Array.from(new Uint8Array(buf))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback simples caso WebCrypto indisponível
  let h = 0;
  for (let i = 0; i < clean.length; i++) h = (h * 31 + clean.charCodeAt(i)) >>> 0;
  return `fb_${h.toString(16)}`;
}

function generateAccountNumber(studentId: string): string {
  let sum = 0;
  for (let i = 0; i < studentId.length; i++) sum = (sum * 33 + studentId.charCodeAt(i)) % 9000;
  const suffix = String(1000 + sum);
  return `MM-${new Date().getFullYear()}-${suffix}`;
}

export function createEmptyBankAccount(studentId: string, tenantId: string): BankAccount {
  return {
    studentId,
    tenantId,
    accountNumber: generateAccountNumber(studentId),
    balance: 0,
    pinHash: null,
    maintenanceActive: false,
    lastMaintenanceAt: null,
    investments: [],
    transactions: [],
    updatedAt: new Date().toISOString(),
  };
}

function appendBankTx(acc: BankAccount, tx: BankTransaction): BankTransaction[] {
  return [tx, ...(acc.transactions || [])].slice(0, 60);
}

export async function loadBankAccount(studentId: string, tenantId: string): Promise<BankAccount> {
  const fallback = createEmptyBankAccount(studentId, tenantId);
  if (!studentId || !tenantId) return fallback;

  const docId = `bank_${tenantId}_${studentId}`;
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'student_banks')
      .eq('doc_id', docId)
      .maybeSingle();

    if (data?.data) {
      let acc: BankAccount = { ...fallback, ...(data.data as Partial<BankAccount>) };
      // Aplica taxa de manutenção semanal SOMENTE se já estiver ativa (aluno já movimentou/acessou o banco)
      if (acc.maintenanceActive && acc.balance > 0) {
        const lastMs = acc.lastMaintenanceAt ? new Date(acc.lastMaintenanceAt).getTime() : 0;
        const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
        if (lastMs > 0 && Date.now() - lastMs >= MAINTENANCE_INTERVAL_MS && tier.maintenanceFeeRate > 0) {
          const fee = Math.max(1, Math.round(acc.balance * tier.maintenanceFeeRate));
          const appliedFee = Math.min(acc.balance, fee);
          acc = {
            ...acc,
            balance: acc.balance - appliedFee,
            lastMaintenanceAt: new Date().toISOString(),
            transactions: appendBankTx(acc, {
              id: `tx_maint_${Date.now()}`,
              type: 'fee',
              amount: -appliedFee,
              fee: appliedFee,
              description: `Taxa de manutenção semanal (${tier.accountName})`,
              createdAt: new Date().toISOString(),
            }),
          };
          await saveBankAccount(acc);
        } else if (lastMs > 0 && Date.now() - lastMs >= MAINTENANCE_INTERVAL_MS && tier.maintenanceFeeRate === 0) {
          acc = { ...acc, lastMaintenanceAt: new Date().toISOString() };
          await saveBankAccount(acc);
        }
      }
      return acc;
    }
  } catch (err) {
    console.error('Erro ao carregar conta bancária:', err);
  }
  return fallback;
}

export async function saveBankAccount(account: BankAccount): Promise<boolean> {
  const docId = `bank_${account.tenantId}_${account.studentId}`;
  const payload: BankAccount = { ...account, updatedAt: new Date().toISOString() };
  try {
    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', 'student_banks')
      .eq('doc_id', docId)
      .maybeSingle();

    if (existing?.id) {
      await supabase
        .from('system_collections')
        .update({ data: payload, tenant_id: account.tenantId })
        .eq('id', existing.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: 'student_banks',
        doc_id: docId,
        tenant_id: account.tenantId,
        data: payload,
      });
    }
    return true;
  } catch (err) {
    console.error('Erro ao salvar conta bancária:', err);
    return false;
  }
}

export async function depositYearRolloverCoins(
  studentId: string,
  tenantId: string,
  coinsAmount: number,
  closingYear: number
): Promise<void> {
  if (!studentId || !tenantId || coinsAmount <= 0) return;
  const acc = await loadBankAccount(studentId, tenantId);
  const next: BankAccount = {
    ...acc,
    balance: acc.balance + coinsAmount,
    // Não cobra manutenção enquanto o aluno ainda não acessou/movimentou no novo ano
    maintenanceActive: false,
    transactions: appendBankTx(acc, {
      id: `tx_rollover_${closingYear}_${Date.now()}`,
      type: 'year_rollover',
      amount: coinsAmount,
      fee: 0,
      description: `Depósito automático da virada de ano (${closingYear})`,
      createdAt: new Date().toISOString(),
    }),
  };
  await saveBankAccount(next);
}

// ============================================================================
// Mercado Simulado de Investimentos (determinístico por janela de tempo)
// ============================================================================
function pseudoWave(seed: number, step: number): number {
  const x = Math.sin(seed * 12.9898 + step * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function getMarketSnapshot(nowMs = Date.now()): MarketFundSnapshot[] {
  const bucket = Math.floor(nowMs / (10 * 60 * 1000)); // Atualiza a cada 10 minutos

  const buildHistory = (base: number, vol: number, drift: number, seed: number) => {
    const pts: number[] = [];
    let val = base;
    for (let i = 11; i >= 0; i--) {
      const b = bucket - i;
      const r = pseudoWave(seed, b) * 2 - 1; // -1..1
      val = Math.max(60, Number((val * (1 + drift + r * vol)).toFixed(2)));
      pts.push(val);
    }
    return pts;
  };

  const hTesouro = buildHistory(100, 0.004, 0.009, 1.3);
  const hPatentes = buildHistory(100, 0.025, 0.006, 2.7);
  const hForja = buildHistory(100, 0.055, 0.008, 4.1);

  const toFund = (
    id: MarketFundSnapshot['id'],
    name: string,
    riskLabel: string,
    description: string,
    history: number[],
    color: string
  ): MarketFundSnapshot => {
    const curr = history[history.length - 1];
    const prev = history[history.length - 2] || curr;
    const changePct = Number((((curr - prev) / prev) * 100).toFixed(2));
    const trend = changePct > 0.15 ? 'up' : changePct < -0.15 ? 'down' : 'flat';
    return { id, name, riskLabel, description, currentIndex: curr, changePct, trend, history, color };
  };

  return [
    toFund(
      'tesouro_math',
      'Tesouro Math',
      'Baixo Risco • Renda Fixa',
      'Rendimento estável e previsível lastreado nas missões da escola.',
      hTesouro,
      '#22c55e'
    ),
    toFund(
      'fundo_patentes',
      'Fundo Patentes',
      'Risco Moderado • Multimercado',
      'Oscila conforme o ritmo de evolução e desafios das turmas.',
      hPatentes,
      '#eab308'
    ),
    toFund(
      'acoes_forja',
      'Ações Forja & Bazar',
      'Alto Risco • Renda Variável',
      'Maior potencial de lucro (ou queda) seguindo o mercado de itens.',
      hForja,
      '#38bdf8'
    ),
  ];
}

export type EconomyHealthTier = 'recession' | 'slow' | 'balanced' | 'growing' | 'booming';

export interface TenantEconomyHealth {
  score: number; // 0..100
  tier: EconomyHealthTier;
  label: string;
  emoji: string;
  summary: string;
  activeRanchesCount: number;
  coveragePct: number;
  usingMinimumFloor: boolean;
  targetCaretakerPoolSize: number;
  dailyOffersLimit: number;
  positiveTraitChance: number;
  rateMultiplier: number;
  totalBankLiquidity: number;
  storeVolume: number;
  activeInvestorsRatio: number;
  cryptoMomentumPct: number;
}

/** Índices da Bolsa Agrícola sincronizados com a Estação do Ano, Clima e Economia do Tenant. */
export function getAgroMarketSnapshot(
  seasonId: 'autumn' | 'winter' | 'spring' | 'summer',
  weatherCondition: 'clear' | 'drizzle' | 'rain' | 'storm' | 'drought',
  nowMs = Date.now(),
  economyScore = 55
): MarketFundSnapshot[] {
  const bucket = Math.floor(nowMs / (10 * 60 * 1000));
  const econBias = ((Math.max(0, Math.min(100, economyScore)) - 50) / 50) * 0.008;
  const graosDrift =
    (seasonId === 'spring' ? 0.012 : seasonId === 'winter' ? -0.012 : seasonId === 'summer' ? 0.007 : 0.005) +
    (weatherCondition === 'storm' || weatherCondition === 'drought' ? -0.015 : weatherCondition === 'drizzle' ? 0.006 : 0) +
    econBias;
  const pecuariaDrift =
    (seasonId === 'winter' ? 0.014 : 0.007) +
    (weatherCondition === 'storm' ? 0.006 : 0) +
    econBias;

  const build = (seed: number, vol: number, drift: number) => {
    const pts: number[] = [];
    let val = 100;
    for (let i = 17; i >= 0; i--) {
      const r = pseudoWave(seed, bucket - i) * 2 - 1;
      val = Math.max(55, Number((val * (1 + drift + r * vol)).toFixed(2)));
      pts.push(val);
    }
    return pts;
  };
  const toSnap = (id: 'agro_graos' | 'coop_pecuaria', name: string, riskLabel: string, description: string, hist: number[], color: string): MarketFundSnapshot => {
    const curr = hist[hist.length - 1];
    const prev = hist[hist.length - 2] || curr;
    const changePct = Number((((curr - prev) / prev) * 100).toFixed(2));
    return {
      id, name, riskLabel, description, currentIndex: curr, changePct,
      trend: changePct > 0.15 ? 'up' : changePct < -0.15 ? 'down' : 'flat',
      history: hist, color,
    };
  };
  return [
    toSnap('agro_graos', 'Fundo Safra & Sementes', 'Agro Variável', 'Oscila conforme chuvas, secas, estações produtivas e circulação econômica.', build(6.4, 0.045, graosDrift), '#22c55e'),
    toSnap('coop_pecuaria', 'Cooperativa Pecuária', 'Renda Agro', 'Valoriza no inverno, com demanda de lã/leite/couro e economia aquecida.', build(8.9, 0.032, pecuariaDrift), '#f59e0b'),
  ];
}

/** Mede a saúde econômica do tenant para ajustar mercado de cuidadores e bolsas. */
export async function computeTenantEconomyHealth(tenantId?: string | null): Promise<TenantEconomyHealth> {
  const defaultRes: TenantEconomyHealth = {
    score: 55,
    tier: 'balanced',
    label: 'Economia Estável',
    emoji: '⚖️',
    summary: 'Oferta normal de cuidadores e qualificação equilibrada.',
    activeRanchesCount: 1,
    coveragePct: 50,
    usingMinimumFloor: true,
    targetCaretakerPoolSize: 8,
    dailyOffersLimit: 3,
    positiveTraitChance: 0.54,
    rateMultiplier: 1.0,
    totalBankLiquidity: 0,
    storeVolume: 0,
    activeInvestorsRatio: 0,
    cryptoMomentumPct: 0,
  };
  if (!tenantId) return defaultRes;
  try {
    const [cryptoRes, banksRes, usersRes, ranchesRes] = await Promise.all([
      supabase.from('system_collections').select('data').eq('collection_name', 'crypto_markets').eq('doc_id', `crypto_market_${tenantId}`).maybeSingle(),
      supabase.from('system_collections').select('data').eq('collection_name', 'student_banks').eq('tenant_id', tenantId),
      supabase.from('users').select('id, role, coins, ranch_unlocked').eq('tenant_id', tenantId),
      supabase.from('ranches').select('student_id').eq('tenant_id', tenantId),
    ]);

    const allUsers = (usersRes.data || []) as Array<{ id: string; role?: string; coins?: number; ranch_unlocked?: boolean }>;
    const students = allUsers.filter(u => u.role === 'student');
    const studentCount = Math.max(4, students.length);
    const circulatingCoins = students.reduce((s, u) => s + Math.max(0, Number(u.coins || 0)), 0);

    const ranchOwners = new Set<string>();
    for (const u of allUsers) {
      if (u.ranch_unlocked) ranchOwners.add(String(u.id));
    }
    for (const r of (ranchesRes.data || []) as Array<{ student_id?: string }>) {
      if (r.student_id) ranchOwners.add(String(r.student_id));
    }
    const activeRanchesCount = Math.max(1, ranchOwners.size);

    const bankRows = (banksRes.data || []) as Array<{ data?: Partial<BankAccount> }>;
    let totalBankLiquidity = 0;
    let investorsCount = 0;
    for (const row of bankRows) {
      const d = row?.data;
      if (!d) continue;
      totalBankLiquidity += getBankAccountTotalValue({ balance: d.balance || 0, investments: d.investments || [] });
      if ((d.investments || []).length > 0 || Number(d.cryptoBalance || 0) > 0) investorsCount += 1;
    }

    const cData = (cryptoRes.data?.data || {}) as Partial<PersistedCryptoMarket>;
    const storeVolume = Number(cData.storeVolume || 0);
    const cryptoBuy = Number(cData.cryptoBuyVolume || 0);
    const cryptoPrice = Number(cData.currentPrice || 210);
    const hist = Array.isArray(cData.history) ? cData.history : [];
    const prevP = hist.length >= 2 ? Number(hist[hist.length - 2] || cryptoPrice) : cryptoPrice;
    const cryptoMomentumPct = prevP > 0 ? Number((((cryptoPrice - prevP) / prevP) * 100).toFixed(2)) : 0;

    const avgPerStudent = (totalBankLiquidity + circulatingCoins * 0.4) / studentCount;
    const liqScore = Math.min(35, (avgPerStudent / 2500) * 35);
    const invRatio = Math.min(1, investorsCount / Math.max(3, studentCount));
    const invScore = Math.min(25, invRatio * 40);
    const tradePerStudent = (storeVolume + cryptoBuy * 0.6) / studentCount;
    const tradeScore = Math.min(25, (tradePerStudent / 1600) * 25);
    const priceDelta = Math.max(-15, Math.min(15, ((cryptoPrice - 200) / 140) * 12 + cryptoMomentumPct * 0.6));

    const score = Math.round(Math.max(8, Math.min(100, 18 + liqScore + invScore + tradeScore + priceDelta)));

    const calcPoolSize = (coverageRatio: number, floorMin: number): { poolSize: number; usingMinimumFloor: boolean; scaleThreshold: number } => {
      const scaled = Math.round(activeRanchesCount * coverageRatio);
      const usingMinimumFloor = scaled < floorMin;
      let poolSize = Math.max(floorMin, scaled);
      // Quando há demanda relevante (>= 12 ranchos), nunca permite 1 cuidador por rancho para manter disputa saudável
      if (activeRanchesCount >= 12) {
        poolSize = Math.min(poolSize, Math.max(floorMin, activeRanchesCount - 2));
      }
      return {
        poolSize: Math.min(90, poolSize),
        usingMinimumFloor,
        scaleThreshold: Math.ceil(floorMin / coverageRatio),
      };
    };

    if (score < 30) {
      const { poolSize, usingMinimumFloor, scaleThreshold } = calcPoolSize(0.22, 3);
      return {
        score,
        tier: 'recession',
        label: 'Recessão Econômica',
        emoji: '📉',
        summary: usingMinimumFloor
          ? `Pouco dinheiro circulando na escola: piso mínimo inicial de ${poolSize} cuidadores (escala em ~22% ao atingir ${scaleThreshold}+ ranchos) e baixa qualificação.`
          : `Pouco dinheiro circulando na escola: vagas escassas (~22% dos ranchos = ${poolSize} cuidadores) e baixa qualificação. Movimente o Banco, Loja e Investimentos!`,
        activeRanchesCount,
        coveragePct: 22,
        usingMinimumFloor,
        targetCaretakerPoolSize: poolSize,
        dailyOffersLimit: 2,
        positiveTraitChance: 0.25,
        rateMultiplier: 1.15,
        totalBankLiquidity,
        storeVolume,
        activeInvestorsRatio: invRatio,
        cryptoMomentumPct,
      };
    }
    if (score < 48) {
      const { poolSize, usingMinimumFloor, scaleThreshold } = calcPoolSize(0.35, 5);
      return {
        score,
        tier: 'slow',
        label: 'Economia Desacelerada',
        emoji: '🌥️',
        summary: usingMinimumFloor
          ? `Mercado cauteloso: piso mínimo inicial de ${poolSize} cuidadores (escala em ~35% a partir de ${scaleThreshold}+ ranchos) e maioria com traços medianos.`
          : `Mercado de trabalho cauteloso: vagas para ~35% dos ranchos ativos (${poolSize} cuidadores) e maioria com traços medianos.`,
        activeRanchesCount,
        coveragePct: 35,
        usingMinimumFloor,
        targetCaretakerPoolSize: poolSize,
        dailyOffersLimit: 2,
        positiveTraitChance: 0.39,
        rateMultiplier: 1.07,
        totalBankLiquidity,
        storeVolume,
        activeInvestorsRatio: invRatio,
        cryptoMomentumPct,
      };
    }
    if (score < 68) {
      const { poolSize, usingMinimumFloor, scaleThreshold } = calcPoolSize(0.50, 8);
      return {
        score,
        tier: 'balanced',
        label: 'Economia Estável',
        emoji: '⚖️',
        summary: usingMinimumFloor
          ? `Piso mínimo inicial da cidade: ${poolSize} cuidadores disponíveis para dar opções no início (passa a escalar em ~50% a partir de ${scaleThreshold}+ ranchos ativos).`
          : `Oferta equilibrada (~50% dos ranchos ativos = ${poolSize} cuidadores) e qualificação mista.`,
        activeRanchesCount,
        coveragePct: 50,
        usingMinimumFloor,
        targetCaretakerPoolSize: poolSize,
        dailyOffersLimit: 3,
        positiveTraitChance: 0.54,
        rateMultiplier: 1.0,
        totalBankLiquidity,
        storeVolume,
        activeInvestorsRatio: invRatio,
        cryptoMomentumPct,
      };
    }
    if (score < 84) {
      const { poolSize, usingMinimumFloor, scaleThreshold } = calcPoolSize(0.68, 11);
      return {
        score,
        tier: 'growing',
        label: 'Economia Aquecida',
        emoji: '📈',
        summary: usingMinimumFloor
          ? `Boa circulação de moedas! Piso inicial elevado para ${poolSize} cuidadores qualificados (escala em ~68% a partir de ${scaleThreshold}+ ranchos ativos).`
          : `Boa circulação de moedas! Vagas para ~68% dos ranchos ativos (${poolSize} cuidadores) com maior qualificação.`,
        activeRanchesCount,
        coveragePct: 68,
        usingMinimumFloor,
        targetCaretakerPoolSize: poolSize,
        dailyOffersLimit: 4,
        positiveTraitChance: 0.69,
        rateMultiplier: 0.94,
        totalBankLiquidity,
        storeVolume,
        activeInvestorsRatio: invRatio,
        cryptoMomentumPct,
      };
    }
    const { poolSize, usingMinimumFloor, scaleThreshold } = calcPoolSize(0.85, 14);
    return {
      score,
      tier: 'booming',
      label: 'Prosperidade Máxima',
      emoji: '🚀',
      summary: usingMinimumFloor
        ? `Economia forte! Piso inicial ampliado para ${poolSize} cuidadores experientes (escala em ~85% a partir de ${scaleThreshold}+ ranchos ativos).`
        : `Economia forte! Alta oferta (~85% dos ranchos ativos = ${poolSize} cuidadores experientes) e taxas competitivas.`,
      activeRanchesCount,
      coveragePct: 85,
      usingMinimumFloor,
      targetCaretakerPoolSize: poolSize,
      dailyOffersLimit: 5,
      positiveTraitChance: 0.80,
      rateMultiplier: 0.88,
      totalBankLiquidity,
      storeVolume,
      activeInvestorsRatio: invRatio,
      cryptoMomentumPct,
    };
  } catch {
    return defaultRes;
  }
}

export function calculateInvestmentCurrentValue(inv: BankInvestment, market: MarketFundSnapshot[]): number {
  const fund = market.find(f => f.id === inv.fundId);
  if (!fund || inv.entryIndex <= 0) return inv.principal;
  return Math.max(1, Math.round(inv.principal * (fund.currentIndex / inv.entryIndex)));
}

export async function setOrResetBankPin(studentId: string, tenantId: string, pin: string): Promise<BankAccount> {
  const acc = await loadBankAccount(studentId, tenantId);
  const pinHash = await hashBankPin(pin);
  const next: BankAccount = {
    ...acc,
    pinHash,
    maintenanceActive: true,
    lastMaintenanceAt: acc.lastMaintenanceAt || new Date().toISOString(),
  };
  await saveBankAccount(next);
  return next;
}

function isRpcUnavailableError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '42883' || code === 'PGRST202' || msg.includes('could not find the function') || msg.includes('does not exist');
}

export async function depositToBank(
  studentId: string,
  tenantId: string,
  grossAmount: number
): Promise<{ ok: boolean; message: string; account?: BankAccount; newWalletCoins?: number }> {
  const amount = Math.floor(grossAmount);
  if (amount <= 0) return { ok: false, message: 'Informe um valor válido para depósito.' };

  // Tenta via RPC segura (SECURITY DEFINER)
  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('bank_deposit', { p_tenant_id: tenantId, p_amount: amount });
    if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
      const r = rpcRes as any;
      if (r.ok && r.account) {
        const net = Number((r.account.transactions?.[0]?.amount) || amount);
        recordCryptoEconomySignal(tenantId, 'bank_deposit', Math.max(1, net)).catch(() => {});
      }
      return { ok: !!r.ok, message: r.message || '', account: r.account, newWalletCoins: r.newWalletCoins };
    }
    if (rpcErr && !isRpcUnavailableError(rpcErr)) {
      return { ok: false, message: rpcErr.message || 'Erro no depósito bancário.' };
    }
  } catch { /* fallback abaixo caso RPC ainda não instalada */ }

  const { data: userRow, error } = await supabase.from('users').select('coins').eq('id', studentId).single();
  if (error || !userRow) return { ok: false, message: 'Não foi possível verificar sua carteira.' };

  const walletCoins = Number(userRow.coins || 0);
  if (amount > walletCoins) return { ok: false, message: 'Saldo insuficiente na carteira.' };

  const acc = await loadBankAccount(studentId, tenantId);
  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  const fee = amount >= 10 && tier.depositFeeRate > 0 ? Math.max(1, Math.round(amount * tier.depositFeeRate)) : 0;
  const netCredit = amount - fee;

  const newWalletCoins = walletCoins - amount;
  const { error: updErr } = await supabase.from('users').update({ coins: newWalletCoins }).eq('id', studentId);
  if (updErr) return { ok: false, message: 'Erro ao debitar moedas da carteira.' };

  const next: BankAccount = {
    ...acc,
    balance: acc.balance + netCredit,
    maintenanceActive: true,
    lastMaintenanceAt: acc.lastMaintenanceAt || new Date().toISOString(),
    transactions: appendBankTx(acc, {
      id: `tx_dep_${Date.now()}`,
      type: 'deposit',
      amount: netCredit,
      fee,
      description: fee > 0 ? `Depósito (${amount} moedas - taxa ${fee})` : `Depósito (${amount} moedas)`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  recordCryptoEconomySignal(tenantId, 'bank_deposit', netCredit).catch(() => {});
  return {
    ok: true,
    message: `Depósito de ${netCredit} moedas realizado!${fee > 0 ? ` (Taxa: ${fee})` : ''}`,
    account: next,
    newWalletCoins,
  };
}

export async function withdrawFromBank(
  studentId: string,
  tenantId: string,
  grossAmount: number
): Promise<{ ok: boolean; message: string; account?: BankAccount; newWalletCoins?: number }> {
  const amount = Math.floor(grossAmount);
  if (amount <= 0) return { ok: false, message: 'Informe um valor válido para saque.' };

  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('bank_withdraw', { p_tenant_id: tenantId, p_amount: amount });
    if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
      const r = rpcRes as any;
      if (r.ok) recordCryptoEconomySignal(tenantId, 'bank_withdraw', amount).catch(() => {});
      return { ok: !!r.ok, message: r.message || '', account: r.account, newWalletCoins: r.newWalletCoins };
    }
    if (rpcErr && !isRpcUnavailableError(rpcErr)) {
      return { ok: false, message: rpcErr.message || 'Erro no saque bancário.' };
    }
  } catch { /* fallback abaixo caso RPC ainda não instalada */ }

  const acc = await loadBankAccount(studentId, tenantId);
  if (amount > acc.balance) return { ok: false, message: 'Saldo insuficiente na conta bancária.' };

  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  const fee = amount >= 10 && tier.withdrawFeeRate > 0 ? Math.max(1, Math.round(amount * tier.withdrawFeeRate)) : 0;
  const netToWallet = Math.max(1, amount - fee);

  const { data: userRow, error } = await supabase.from('users').select('coins').eq('id', studentId).single();
  if (error || !userRow) return { ok: false, message: 'Não foi possível acessar sua carteira.' };

  const newWalletCoins = Number(userRow.coins || 0) + netToWallet;
  const { error: updErr } = await supabase.from('users').update({ coins: newWalletCoins }).eq('id', studentId);
  if (updErr) return { ok: false, message: 'Erro ao creditar moedas na carteira.' };

  const next: BankAccount = {
    ...acc,
    balance: acc.balance - amount,
    maintenanceActive: true,
    lastMaintenanceAt: acc.lastMaintenanceAt || new Date().toISOString(),
    transactions: appendBankTx(acc, {
      id: `tx_wd_${Date.now()}`,
      type: 'withdraw',
      amount: -amount,
      fee,
      description: fee > 0 ? `Saque para carteira (${netToWallet} recebidas, taxa ${fee})` : `Saque para carteira (${netToWallet} moedas)`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  recordCryptoEconomySignal(tenantId, 'bank_withdraw', amount).catch(() => {});
  return {
    ok: true,
    message: `Saque realizado! ${netToWallet} moedas enviadas para sua carteira.${fee > 0 ? ` (Taxa: ${fee})` : ''}`,
    account: next,
    newWalletCoins,
  };
}

export async function investInFund(
  studentId: string,
  tenantId: string,
  fund: MarketFundSnapshot,
  amountRaw: number
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const amount = Math.floor(amountRaw);
  if (amount <= 0) return { ok: false, message: 'Informe um valor válido para investir.' };

  const acc = await loadBankAccount(studentId, tenantId);
  if (amount > acc.balance) return { ok: false, message: 'Saldo insuficiente no banco para aplicar.' };

  const newInv: BankInvestment = {
    id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    fundId: fund.id,
    fundName: fund.name,
    principal: amount,
    entryIndex: fund.currentIndex,
    investedAt: new Date().toISOString(),
  };

  const next: BankAccount = {
    ...acc,
    balance: acc.balance - amount,
    maintenanceActive: true,
    lastMaintenanceAt: acc.lastMaintenanceAt || new Date().toISOString(),
    investments: [newInv, ...(acc.investments || [])],
    transactions: appendBankTx(acc, {
      id: `tx_inv_${Date.now()}`,
      type: 'invest',
      amount: -amount,
      fee: 0,
      description: `Aplicação em ${fund.name}`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  recordCryptoEconomySignal(tenantId, 'bank_invest', amount).catch(() => {});
  return { ok: true, message: `Aplicação de ${amount} moedas em ${fund.name} confirmada!`, account: next };
}

export async function redeemFromFund(
  studentId: string,
  tenantId: string,
  investmentId: string,
  market: MarketFundSnapshot[]
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const acc = await loadBankAccount(studentId, tenantId);
  const inv = acc.investments.find(i => i.id === investmentId);
  if (!inv) return { ok: false, message: 'Aplicação não encontrada.' };

  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  const baseVal = calculateInvestmentCurrentValue(inv, market);
  const rawProfit = baseVal - inv.principal;
  const bonusProfit = rawProfit > 0 && tier.investProfitBonusRate > 0 ? Math.round(rawProfit * tier.investProfitBonusRate) : 0;
  const currentVal = baseVal + bonusProfit;
  const profit = currentVal - inv.principal;

  const next: BankAccount = {
    ...acc,
    balance: acc.balance + currentVal,
    investments: acc.investments.filter(i => i.id !== investmentId),
    transactions: appendBankTx(acc, {
      id: `tx_red_${Date.now()}`,
      type: 'redeem',
      amount: currentVal,
      fee: 0,
      description: `Resgate de ${inv.fundName} (${profit >= 0 ? `+${profit}` : profit} de resultado${bonusProfit > 0 ? `, bônus ${tier.accountName} +${bonusProfit}` : ''})`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  return {
    ok: true,
    message: `Resgatado ${currentVal} moedas de ${inv.fundName}! (${profit >= 0 ? `Lucro de +${profit}` : `Variação de ${profit}`}${bonusProfit > 0 ? ` • Bônus ${tier.accountName}: +${bonusProfit}` : ''})`,
    account: next,
  };
}

export const CRYPTO_MIN_TIER_ID: BankAccountTier['id'] = 'prime';
export const CRYPTO_DAILY_BLOCK_LIMIT = 12;

export function isCryptoUnlockedForTier(tier: BankAccountTier): boolean {
  return ['prime', 'prestige', 'black'].includes(tier.id);
}

export interface CryptoCandle {
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface CryptoMarketDrivers {
  bankLiquidity: number;
  storeVolume: number;
  cryptoBuyVolume: number;
  cryptoSellVolume: number;
  minedBlocks: number;
  lastReason: string;
}

export interface CryptoMarketSnapshot {
  symbol: string;
  name: string;
  currentPrice: number;
  changePct: number;
  high24: number;
  low24: number;
  history: number[];
  candles: CryptoCandle[];
  difficultyLabel: string;
  drivers?: CryptoMarketDrivers;
}

export type CryptoEconomySignalType =
  | 'bank_deposit'
  | 'bank_withdraw'
  | 'bank_invest'
  | 'store_spend'
  | 'crypto_buy'
  | 'crypto_sell'
  | 'crypto_mine';

interface PersistedCryptoMarket {
  currentPrice: number;
  history: number[];
  candles: CryptoCandle[];
  lastBucket: number;
  pendingDeltaPct: number;
  storeVolume: number;
  cryptoBuyVolume: number;
  cryptoSellVolume: number;
  minedBlocks: number;
  bankLiquidity: number;
  lastReason: string;
  updatedAt: string;
}

export function getCryptoMarketSnapshot(nowMs = Date.now()): CryptoMarketSnapshot {
  const bucket = Math.floor(nowMs / (2 * 60 * 1000)); // Atualiza a cada 2 minutos
  const history: number[] = [];
  const candles: CryptoCandle[] = [];
  let price = 210;

  for (let i = 23; i >= 0; i--) {
    const b = bucket - i;
    const wave1 = pseudoWave(7.7, b) * 2 - 1;
    const wave2 = Math.sin(b * 0.45) * 0.035;
    const deltaPct = wave1 * 0.065 + wave2;
    const open = price;
    price = Math.max(85, Math.min(480, Number((price * (1 + deltaPct)).toFixed(2))));
    history.push(price);
    if (i < 12) {
      const wickUp = 1 + pseudoWave(9.1, b) * 0.03;
      const wickDown = 1 - pseudoWave(3.4, b) * 0.03;
      candles.push({
        open,
        close: price,
        high: Number((Math.max(open, price) * wickUp).toFixed(2)),
        low: Number((Math.min(open, price) * wickDown).toFixed(2)),
      });
    }
  }

  const currentPrice = history[history.length - 1];
  const prevPrice = history[history.length - 2] || currentPrice;
  const changePct = Number((((currentPrice - prevPrice) / prevPrice) * 100).toFixed(2));
  const high24 = Math.max(...history);
  const low24 = Math.min(...history);

  return {
    symbol: 'MTC',
    name: 'MathCoin',
    currentPrice,
    changePct,
    high24,
    low24,
    history,
    candles,
    difficultyLabel: currentPrice > 280 ? 'Alta (Dificuldade 4)' : currentPrice > 180 ? 'Média (Dificuldade 3)' : 'Baixa (Dificuldade 2)',
  };
}

function buildSnapshotFromPersisted(state: PersistedCryptoMarket): CryptoMarketSnapshot {
  const history = state.history.length >= 2 ? state.history : [200, state.currentPrice];
  const currentPrice = history[history.length - 1];
  const prevPrice = history[history.length - 2] || currentPrice;
  const changePct = prevPrice > 0 ? Number((((currentPrice - prevPrice) / prevPrice) * 100).toFixed(2)) : 0;
  const high24 = Math.max(...history);
  const low24 = Math.min(...history);
  return {
    symbol: 'MTC',
    name: 'MathCoin',
    currentPrice,
    changePct,
    high24,
    low24,
    history,
    candles: state.candles,
    difficultyLabel: currentPrice > 280 ? 'Alta (Dificuldade 4)' : currentPrice > 180 ? 'Média (Dificuldade 3)' : 'Baixa (Dificuldade 2)',
    drivers: {
      bankLiquidity: state.bankLiquidity || 0,
      storeVolume: state.storeVolume || 0,
      cryptoBuyVolume: state.cryptoBuyVolume || 0,
      cryptoSellVolume: state.cryptoSellVolume || 0,
      minedBlocks: state.minedBlocks || 0,
      lastReason: state.lastReason || 'Equilíbrio econômico da escola',
    },
  };
}

function advanceMarketBuckets(state: PersistedCryptoMarket, nowMs = Date.now()): { next: PersistedCryptoMarket; changed: boolean } {
  const currentBucket = Math.floor(nowMs / (2 * 60 * 1000));
  if (state.lastBucket >= currentBucket) {
    return { next: state, changed: false };
  }

  const steps = Math.min(12, Math.max(1, currentBucket - state.lastBucket));
  let price = state.currentPrice;
  const history = [...state.history];
  const candles = [...state.candles];
  let pending = state.pendingDeltaPct || 0;

  for (let s = 0; s < steps; s++) {
    const b = state.lastBucket + s + 1;
    const organic = (pseudoWave(7.7, b) * 2 - 1) * 0.015;
    const stepDelta = Math.max(-0.14, Math.min(0.14, (s === 0 ? pending : pending * 0.25) + organic));
    if (s === 0) pending = 0;

    const open = price;
    price = Math.max(60, Math.min(850, Number((price * (1 + stepDelta)).toFixed(2))));
    history.push(price);
    if (history.length > 24) history.shift();

    const wickUp = 1 + Math.max(0.004, Math.abs(stepDelta) * 0.45);
    const wickDown = 1 - Math.max(0.004, Math.abs(stepDelta) * 0.45);
    candles.push({
      open,
      close: price,
      high: Number((Math.max(open, price) * wickUp).toFixed(2)),
      low: Number((Math.min(open, price) * wickDown).toFixed(2)),
    });
    if (candles.length > 12) candles.shift();
  }

  return {
    changed: true,
    next: {
      ...state,
      currentPrice: price,
      history,
      candles,
      lastBucket: currentBucket,
      pendingDeltaPct: pending,
      updatedAt: new Date(nowMs).toISOString(),
    },
  };
}

async function computeSchoolBankLiquidity(tenantId: string): Promise<number> {
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', 'student_banks')
      .eq('tenant_id', tenantId);
    if (!data) return 0;
    return data.reduce((sum, row: any) => {
      const d = row?.data as Partial<BankAccount> | undefined;
      if (!d) return sum;
      return sum + getBankAccountTotalValue({ balance: d.balance || 0, investments: d.investments || [] });
    }, 0);
  } catch {
    return 0;
  }
}

export async function loadTenantCryptoMarket(tenantId: string, nowMs = Date.now()): Promise<CryptoMarketSnapshot> {
  if (!tenantId) return getCryptoMarketSnapshot(nowMs);
  const docId = `crypto_market_${tenantId}`;
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('id, data')
      .eq('collection_name', 'crypto_markets')
      .eq('doc_id', docId)
      .maybeSingle();

    if (data?.data) {
      const persisted = data.data as PersistedCryptoMarket;
      const { next, changed } = advanceMarketBuckets(persisted, nowMs);
      if (changed) {
        await supabase.from('system_collections').update({ data: next }).eq('id', data.id);
      }
      return buildSnapshotFromPersisted(next);
    }

    const seed = getCryptoMarketSnapshot(nowMs);
    const bankLiquidity = await computeSchoolBankLiquidity(tenantId);
    const initial: PersistedCryptoMarket = {
      currentPrice: seed.currentPrice,
      history: seed.history,
      candles: seed.candles,
      lastBucket: Math.floor(nowMs / (2 * 60 * 1000)),
      pendingDeltaPct: 0,
      storeVolume: 0,
      cryptoBuyVolume: 0,
      cryptoSellVolume: 0,
      minedBlocks: 0,
      bankLiquidity,
      lastReason: 'Mercado conectado à economia da escola',
      updatedAt: new Date(nowMs).toISOString(),
    };
    await supabase.from('system_collections').insert({
      collection_name: 'crypto_markets',
      doc_id: docId,
      tenant_id: tenantId,
      data: initial,
    });
    return buildSnapshotFromPersisted(initial);
  } catch (err) {
    console.error('Erro ao carregar mercado MathCoin:', err);
    return getCryptoMarketSnapshot(nowMs);
  }
}

export async function recordCryptoEconomySignal(
  tenantId: string,
  signal: CryptoEconomySignalType,
  amount: number
): Promise<void> {
  if (!tenantId || amount <= 0) return;
  const docId = `crypto_market_${tenantId}`;
  const nowMs = Date.now();
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('id, data')
      .eq('collection_name', 'crypto_markets')
      .eq('doc_id', docId)
      .maybeSingle();

    let state: PersistedCryptoMarket;
    const rowId: string | null = data?.id || null;
    if (data?.data) {
      state = advanceMarketBuckets(data.data as PersistedCryptoMarket, nowMs).next;
    } else {
      const seed = getCryptoMarketSnapshot(nowMs);
      state = {
        currentPrice: seed.currentPrice,
        history: seed.history,
        candles: seed.candles,
        lastBucket: Math.floor(nowMs / (2 * 60 * 1000)),
        pendingDeltaPct: 0,
        storeVolume: 0,
        cryptoBuyVolume: 0,
        cryptoSellVolume: 0,
        minedBlocks: 0,
        bankLiquidity: 0,
        lastReason: 'Mercado conectado à economia da escola',
        updatedAt: new Date(nowMs).toISOString(),
      };
    }

    let delta = 0;
    let reason = state.lastReason;
    if (signal === 'crypto_buy') {
      delta = Math.min(0.08, Math.max(0.003, (amount / 5000) * 0.035));
      state.cryptoBuyVolume = (state.cryptoBuyVolume || 0) + amount;
      reason = `Compra de MTC (+${amount.toLocaleString('pt-BR')} moedas)`;
    } else if (signal === 'crypto_sell') {
      delta = -Math.min(0.08, Math.max(0.003, (amount / 5000) * 0.035));
      state.cryptoSellVolume = (state.cryptoSellVolume || 0) + amount;
      reason = `Venda de MTC (-${amount.toLocaleString('pt-BR')} moedas)`;
    } else if (signal === 'bank_deposit') {
      delta = Math.min(0.035, Math.max(0.0015, (amount / 15000) * 0.02));
      state.bankLiquidity = (state.bankLiquidity || 0) + amount;
      reason = `Depósito bancário (+${amount.toLocaleString('pt-BR')} moedas)`;
    } else if (signal === 'bank_withdraw') {
      delta = -Math.min(0.025, Math.max(0.001, (amount / 20000) * 0.015));
      state.bankLiquidity = Math.max(0, (state.bankLiquidity || 0) - amount);
      reason = `Saque bancário (-${amount.toLocaleString('pt-BR')} moedas)`;
    } else if (signal === 'bank_invest') {
      delta = Math.min(0.04, Math.max(0.002, (amount / 15000) * 0.025));
      reason = `Aplicação em fundo (+${amount.toLocaleString('pt-BR')} moedas)`;
    } else if (signal === 'store_spend') {
      delta = Math.min(0.03, Math.max(0.0015, (amount / 10000) * 0.02));
      state.storeVolume = (state.storeVolume || 0) + amount;
      reason = `Movimentação no Mercado (+${amount.toLocaleString('pt-BR')} moedas)`;
    } else if (signal === 'crypto_mine') {
      delta = -0.0025;
      state.minedBlocks = (state.minedBlocks || 0) + 1;
      reason = `Novo bloco minerado na rede (#${state.minedBlocks})`;
    }

    const open = state.currentPrice;
    const immediateFactor = 1 + delta * 0.6;
    const newPrice = Math.max(60, Math.min(850, Number((open * immediateFactor).toFixed(2))));
    const history = [...state.history];
    if (history.length === 0) history.push(newPrice);
    else history[history.length - 1] = newPrice;

    const candles = [...state.candles];
    if (candles.length > 0) {
      const last = { ...candles[candles.length - 1] };
      last.close = newPrice;
      last.high = Number(Math.max(last.high, newPrice).toFixed(2));
      last.low = Number(Math.min(last.low, newPrice).toFixed(2));
      candles[candles.length - 1] = last;
    }

    const updated: PersistedCryptoMarket = {
      ...state,
      currentPrice: newPrice,
      history,
      candles,
      pendingDeltaPct: Math.max(-0.12, Math.min(0.12, (state.pendingDeltaPct || 0) + delta * 0.4)),
      lastReason: reason,
      updatedAt: new Date(nowMs).toISOString(),
    };

    if (rowId) {
      await supabase.from('system_collections').update({ data: updated }).eq('id', rowId);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: 'crypto_markets',
        doc_id: docId,
        tenant_id: tenantId,
        data: updated,
      });
    }
  } catch (err) {
    console.warn('Erro ao registrar sinal econômico MathCoin:', err);
  }
}

export async function buyCryptoMtc(
  studentId: string,
  tenantId: string,
  coinsToSpendRaw: number,
  currentPrice: number
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const coinsToSpend = Math.floor(coinsToSpendRaw);
  if (coinsToSpend < 20) return { ok: false, message: 'Informe pelo menos 20 moedas para comprar MathCoin (MTC).' };
  if (currentPrice <= 0) return { ok: false, message: 'Cotação indisponível.' };

  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('bank_buy_crypto', {
      p_tenant_id: tenantId,
      p_coins_to_spend: coinsToSpend,
      p_current_price: currentPrice,
    });
    if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
      const r = rpcRes as any;
      if (r.ok) recordCryptoEconomySignal(tenantId, 'crypto_buy', coinsToSpend).catch(() => {});
      return { ok: !!r.ok, message: r.message || '', account: r.account };
    }
    if (rpcErr && !isRpcUnavailableError(rpcErr)) {
      return { ok: false, message: rpcErr.message || 'Erro ao comprar MathCoin.' };
    }
  } catch { /* fallback abaixo caso RPC ainda não instalada */ }

  const acc = await loadBankAccount(studentId, tenantId);
  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  if (!isCryptoUnlockedForTier(tier)) {
    return { ok: false, message: 'Cripto MathCoin disponível a partir da Conta Prime (Cartão Ouro).' };
  }
  if (coinsToSpend > acc.balance) return { ok: false, message: 'Saldo insuficiente no banco.' };

  const gasRate = tier.id === 'black' ? 0.003 : tier.id === 'prestige' ? 0.006 : 0.01;
  const gasFee = Math.max(1, Math.round(coinsToSpend * gasRate));
  const netCoins = coinsToSpend - gasFee;
  const mtcBought = Number((netCoins / currentPrice).toFixed(4));

  const next: BankAccount = {
    ...acc,
    balance: acc.balance - coinsToSpend,
    cryptoBalance: Number(((acc.cryptoBalance || 0) + mtcBought).toFixed(4)),
    transactions: appendBankTx(acc, {
      id: `tx_cbuy_${Date.now()}`,
      type: 'crypto_buy',
      amount: -coinsToSpend,
      fee: gasFee,
      description: `Compra de ${mtcBought.toFixed(4)} MTC @ ${currentPrice.toFixed(2)} (Gas: ${gasFee})`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  recordCryptoEconomySignal(tenantId, 'crypto_buy', coinsToSpend).catch(() => {});
  return { ok: true, message: `Comprado ${mtcBought.toFixed(4)} MTC! (Taxa de rede: ${gasFee} moedas)`, account: next };
}

export async function sellCryptoMtc(
  studentId: string,
  tenantId: string,
  mtcAmountRaw: number,
  currentPrice: number
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const mtcAmount = Number(mtcAmountRaw.toFixed(4));
  if (mtcAmount <= 0) return { ok: false, message: 'Informe uma quantidade válida de MTC para vender.' };

  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('bank_sell_crypto', {
      p_tenant_id: tenantId,
      p_mtc_amount: mtcAmount,
      p_current_price: currentPrice,
    });
    if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
      const r = rpcRes as any;
      if (r.ok) recordCryptoEconomySignal(tenantId, 'crypto_sell', Number(r.netCoins || Math.round(mtcAmount * currentPrice))).catch(() => {});
      return { ok: !!r.ok, message: r.message || '', account: r.account };
    }
    if (rpcErr && !isRpcUnavailableError(rpcErr)) {
      return { ok: false, message: rpcErr.message || 'Erro ao vender MathCoin.' };
    }
  } catch { /* fallback abaixo caso RPC ainda não instalada */ }

  const acc = await loadBankAccount(studentId, tenantId);
  const currentMtc = Number((acc.cryptoBalance || 0).toFixed(4));
  if (mtcAmount > currentMtc) return { ok: false, message: 'Saldo insuficiente de MathCoin (MTC).' };

  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  const grossCoins = Math.round(mtcAmount * currentPrice);
  const gasRate = tier.id === 'black' ? 0.003 : tier.id === 'prestige' ? 0.006 : 0.01;
  const gasFee = grossCoins >= 20 ? Math.max(1, Math.round(grossCoins * gasRate)) : 0;
  const netCoins = Math.max(1, grossCoins - gasFee);

  const next: BankAccount = {
    ...acc,
    balance: acc.balance + netCoins,
    cryptoBalance: Number(Math.max(0, currentMtc - mtcAmount).toFixed(4)),
    transactions: appendBankTx(acc, {
      id: `tx_csell_${Date.now()}`,
      type: 'crypto_sell',
      amount: netCoins,
      fee: gasFee,
      description: `Venda de ${mtcAmount.toFixed(4)} MTC @ ${currentPrice.toFixed(2)} (Gas: ${gasFee})`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  recordCryptoEconomySignal(tenantId, 'crypto_sell', netCoins).catch(() => {});
  return { ok: true, message: `Vendido ${mtcAmount.toFixed(4)} MTC por +${netCoins} moedas no banco!`, account: next };
}

export async function claimMinedCryptoBlock(
  studentId: string,
  tenantId: string,
  nonce: number,
  hash: string,
  solvedMathBonus: boolean
): Promise<{ ok: boolean; message: string; rewardMtc?: number; account?: BankAccount }> {
  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('bank_claim_mined_block', {
      p_tenant_id: tenantId,
      p_nonce: nonce,
      p_hash: hash,
      p_solved_math_bonus: solvedMathBonus,
    });
    if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
      const r = rpcRes as any;
      if (r.ok) {
        const reward = Number(r.rewardMtc || 0.25);
        recordCryptoEconomySignal(tenantId, 'crypto_mine', Math.max(1, Math.round(reward * 100))).catch(() => {});
      }
      return { ok: !!r.ok, message: r.message || '', rewardMtc: r.rewardMtc, account: r.account };
    }
    if (rpcErr && !isRpcUnavailableError(rpcErr)) {
      return { ok: false, message: rpcErr.message || 'Erro ao registrar mineração.' };
    }
  } catch { /* fallback abaixo caso RPC ainda não instalada */ }

  const acc = await loadBankAccount(studentId, tenantId);
  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  if (!isCryptoUnlockedForTier(tier)) {
    return { ok: false, message: 'Mineração disponível a partir da Conta Prime (Cartão Ouro).' };
  }

  const today = new Date().toISOString().slice(0, 10);
  const usedToday = acc.cryptoMinedToday?.date === today ? acc.cryptoMinedToday.count : 0;
  if (usedToday >= CRYPTO_DAILY_BLOCK_LIMIT) {
    return { ok: false, message: `Limite diário de ${CRYPTO_DAILY_BLOCK_LIMIT} blocos minerados atingido. Volte amanhã!` };
  }

  const tierBoost = tier.id === 'black' ? 1.35 : tier.id === 'prestige' ? 1.18 : 1.0;
  const mathBoost = solvedMathBonus ? 1.5 : 1.0;
  const baseReward = 0.25 + (nonce % 15) * 0.01;
  const rewardMtc = Number((baseReward * tierBoost * mathBoost).toFixed(4));
  const nextBlockNumber = ((acc.cryptoBlocks?.[0]?.blockNumber) || 10240) + 1;

  const newBlock: CryptoBlockRecord = {
    blockNumber: nextBlockNumber,
    hash,
    nonce,
    rewardMtc,
    minedAt: new Date().toISOString(),
  };

  const next: BankAccount = {
    ...acc,
    cryptoBalance: Number(((acc.cryptoBalance || 0) + rewardMtc).toFixed(4)),
    cryptoMinedToday: { date: today, count: usedToday + 1 },
    cryptoBlocks: [newBlock, ...(acc.cryptoBlocks || [])].slice(0, 15),
    transactions: appendBankTx(acc, {
      id: `tx_mine_${Date.now()}`,
      type: 'crypto_mine',
      amount: 0,
      fee: 0,
      description: `Mineração Bloco #${nextBlockNumber} (+${rewardMtc.toFixed(4)} MTC • Hash ${hash.slice(0, 10)}...)`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  recordCryptoEconomySignal(tenantId, 'crypto_mine', Math.max(1, Math.round(rewardMtc * 100))).catch(() => {});
  return {
    ok: true,
    message: `⛏️ Bloco #${nextBlockNumber} minerado! Recompensa: +${rewardMtc.toFixed(4)} MTC`,
    rewardMtc,
    account: next,
  };
}

export async function creditBankCashback(
  studentId: string,
  tenantId: string,
  spentCoins: number,
  itemTitle: string
): Promise<{ cashback: number; tier: BankAccountTier } | null> {
  if (!studentId || !tenantId || spentCoins <= 0) return null;
  const acc = await loadBankAccount(studentId, tenantId);
  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  if (tier.cashbackRate <= 0) return { cashback: 0, tier };
  const cashback = Math.max(1, Math.round(spentCoins * tier.cashbackRate));
  const next: BankAccount = {
    ...acc,
    balance: acc.balance + cashback,
    transactions: appendBankTx(acc, {
      id: `tx_cb_${Date.now()}`,
      type: 'cashback',
      amount: cashback,
      fee: 0,
      description: `Cashback (${tier.accountName}) pela compra de ${itemTitle}`,
      createdAt: new Date().toISOString(),
    }),
  };
  await saveBankAccount(next);
  return { cashback, tier };
}

// ============================================================
// CARTÃO DE DÉBITO / CRÉDITO & FATURAS MENSAIS
// ============================================================

export const CARD_MIN_BANK_TOTAL = 5000;
export const CARD_MIN_MOVEMENTS = 2;

export const CARD_BILLING_CYCLES = [
  { dueDay: 12, closingDay: 5, label: 'Vence dia 12 (Fecha dia 05 • Melhor compra: dia 06)' },
  { dueDay: 17, closingDay: 10, label: 'Vence dia 17 (Fecha dia 10 • Melhor compra: dia 11)' },
  { dueDay: 22, closingDay: 15, label: 'Vence dia 22 (Fecha dia 15 • Melhor compra: dia 16)' },
  { dueDay: 27, closingDay: 20, label: 'Vence dia 27 (Fecha dia 20 • Melhor compra: dia 21)' },
];

export function getCreditLimitForTier(tierId: BankAccountTier['id']): number {
  switch (tierId) {
    case 'black': return 1000000;
    case 'prestige': return 350000;
    case 'prime': return 150000;
    case 'vantagem': return 60000;
    default: return 20000;
  }
}

export function getCardBillingStatus(card?: BankCardInfo | null, now = new Date()): {
  closingDay: number;
  dueDay: number;
  bestPurchaseDay: number;
  isClosed: boolean;
  isOverdue: boolean;
  isBestPurchaseWindow: boolean;
} {
  const dueDay = card?.dueDay || 12;
  const closingDay = card?.closingDay || Math.max(1, dueDay - 7);
  const bestPurchaseDay = closingDay + 1;
  const todayDay = now.getDate();
  const isClosed = todayDay >= closingDay;
  const isOverdue = todayDay > dueDay;
  const isBestPurchaseWindow = todayDay >= bestPurchaseDay && todayDay <= bestPurchaseDay + 4;
  return { closingDay, dueDay, bestPurchaseDay, isClosed, isOverdue, isBestPurchaseWindow };
}

export function getCardOverdueInfo(card?: BankCardInfo | null, now = new Date()): {
  isCreditBlocked: boolean;
  overdueAmount: number;
  lateFee: number;
  overdueIds: string[];
} {
  if (!card?.installments?.length) {
    return { isCreditBlocked: false, overdueAmount: 0, lateFee: 0, overdueIds: [] };
  }
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const dueDay = card.dueDay || 12;
  const pastDueToday = now.getDate() > dueDay;

  const overdue = card.installments.filter(
    i => !i.paid && (i.dueMonth < currentMonth || (i.dueMonth === currentMonth && pastDueToday))
  );
  const overdueAmount = overdue.reduce((s, i) => s + (i.amount || 0), 0);
  const lateFee = overdueAmount > 0 ? Math.max(1, Math.round(overdueAmount * 0.05)) : 0;
  return {
    isCreditBlocked: overdueAmount > 0,
    overdueAmount,
    lateFee,
    overdueIds: overdue.map(i => i.id),
  };
}

export function evaluateBankCardEligibility(
  acc: BankAccount,
  xp: number,
  classId?: string
): { eligible: boolean; bankUnlocked: boolean; totalInBank: number; movements: number; reason?: string } {
  const bankUnlocked = isBankUnlockedForStudent(xp, classId);
  const totalInBank = getBankAccountTotalValue(acc);
  const movements = (acc.transactions || []).filter(t => t.type !== 'fee').length;
  if (!bankUnlocked) {
    return { eligible: false, bankUnlocked, totalInBank, movements, reason: 'Desbloqueie o Banco na patente Bronze I.' };
  }
  if (totalInBank < CARD_MIN_BANK_TOTAL) {
    return {
      eligible: false,
      bankUnlocked,
      totalInBank,
      movements,
      reason: `Guarde pelo menos ${CARD_MIN_BANK_TOTAL.toLocaleString('pt-BR')} moedas no banco (atual: ${totalInBank.toLocaleString('pt-BR')}).`,
    };
  }
  if (movements < CARD_MIN_MOVEMENTS) {
    return {
      eligible: false,
      bankUnlocked,
      totalInBank,
      movements,
      reason: `Realize pelo menos ${CARD_MIN_MOVEMENTS} movimentações bancárias (atual: ${movements}).`,
    };
  }
  return { eligible: true, bankUnlocked, totalInBank, movements };
}

export function calculateCreditPlan(baseAmount: number, installments: number): {
  installments: number;
  interestRatePct: number;
  totalWithInterest: number;
  perInstallment: number;
} {
  const n = Math.max(1, Math.min(12, Math.floor(installments)));
  // 1x a 3x sem juros; 4x a 12x com 2% de juros ao mês sobre os meses extras
  const extraMonths = Math.max(0, n - 3);
  const interestRatePct = extraMonths * 2;
  const totalWithInterest = Math.max(baseAmount, Math.round(baseAmount * (1 + interestRatePct / 100)));
  const perInstallment = Math.max(1, Math.ceil(totalWithInterest / n));
  return { installments: n, interestRatePct, totalWithInterest, perInstallment };
}

export function getCardUsedCredit(card?: BankCardInfo | null): number {
  if (!card?.installments) return 0;
  return card.installments
    .filter(inst => !inst.paid)
    .reduce((sum, inst) => sum + (inst.amount || 0), 0);
}

export function getCardMonthSummary(card?: BankCardInfo | null, targetMonth?: string): {
  month: string;
  openAmount: number;
  items: CreditInstallment[];
} {
  const now = new Date();
  const month = targetMonth || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const items = (card?.installments || []).filter(i => !i.paid && i.dueMonth <= month);
  const openAmount = items.reduce((s, i) => s + (i.amount || 0), 0);
  return { month, openAmount, items };
}

export const CARD_PRODUCTION_MS = 24 * 60 * 60 * 1000; // 1 dia

export async function requestBankCard(
  studentId: string,
  tenantId: string,
  holderName: string,
  cardPin: string,
  xp: number,
  classId?: string,
  isStaff = false,
  preferredDueDay = 12
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const cleanPin = cardPin.trim();
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return { ok: false, message: 'A senha do cartão deve ter entre 4 e 6 dígitos numéricos.' };
  }

  const acc = await loadBankAccount(studentId, tenantId);
  if (acc.card && new Date(acc.card.expiresAt).getTime() > Date.now()) {
    return { ok: false, message: 'Você já possui um cartão ativo válido.' };
  }
  if (acc.cardRequest) {
    return { ok: false, message: 'Você já possui uma solicitação de cartão em andamento.' };
  }

  if (!isStaff) {
    const elig = evaluateBankCardEligibility(acc, xp, classId);
    if (!elig.eligible) {
      return { ok: false, message: elig.reason || 'Você ainda não atingiu os requisitos para solicitar o cartão.' };
    }
  }

  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  const cycle = CARD_BILLING_CYCLES.find(c => c.dueDay === preferredDueDay) || CARD_BILLING_CYCLES[0];
  const pinHash = await hashBankPin(cleanPin);
  const now = new Date();
  const readyAt = new Date(now.getTime() + CARD_PRODUCTION_MS);

  const req: BankCardRequest = {
    status: 'producing',
    requestedAt: now.toISOString(),
    readyAt: readyAt.toISOString(),
    holderName,
    pinHash,
    tierId: tier.id,
    closingDay: cycle.closingDay,
    dueDay: cycle.dueDay,
    deliveryMailSent: false,
  };

  const next: BankAccount = {
    ...acc,
    cardRequest: req,
    cardOfferSent: true,
    transactions: appendBankTx(acc, {
      id: `tx_cardreq_${Date.now()}`,
      type: 'fee',
      amount: 0,
      fee: 0,
      description: `Solicitação de emissão do ${tier.cardTitle} (prazo: 1 dia)`,
      createdAt: now.toISOString(),
    }),
  };

  await saveBankAccount(next);
  return {
    ok: true,
    message: `🏦 Pedido confirmado! Seu ${tier.cardTitle} está em fabricação e chegará em 1 dia na sua Caixa de Mensagens.`,
    account: next,
  };
}

export async function checkAndDeliverReadyBankCard(
  studentId: string,
  tenantId: string,
  forceDeliverNow = false
): Promise<BankAccount | null> {
  if (!studentId || !tenantId) return null;
  const acc = await loadBankAccount(studentId, tenantId);
  const req = acc.cardRequest;
  if (!req || req.deliveryMailSent) return acc;

  const readyMs = new Date(req.readyAt).getTime();
  if (!forceDeliverNow && Date.now() < readyMs) {
    return acc;
  }

  const now = new Date();
  const exp = new Date(now);
  exp.setMonth(exp.getMonth() + 6);
  const expiryLabel = `${String(exp.getMonth() + 1).padStart(2, '0')}/${String(exp.getFullYear()).slice(-2)}`;
  const rand4 = () => String(Math.floor(1000 + Math.random() * 9000));
  const cardNumber = `4532${rand4()}${rand4()}${rand4()}`;
  const cvc = String(Math.floor(100 + Math.random() * 900));
  const tier = BANK_ACCOUNT_TIERS.find(t => t.id === req.tierId) || getBankTierByTotal(getBankAccountTotalValue(acc));

  const pendingCard: BankCardInfo = {
    cardNumber,
    holderName: req.holderName,
    expiryLabel,
    expiresAt: exp.toISOString(),
    cvc,
    pinHash: req.pinHash,
    issuedAt: now.toISOString(),
    tierId: tier.id,
    closingDay: req.closingDay,
    dueDay: req.dueDay,
    backpackItemDocId: req.isReplacement ? undefined : acc.card?.backpackItemDocId,
    installments: req.isReplacement ? [] : (acc.card?.installments || []),
  };

  const updatedReq: BankCardRequest = {
    ...req,
    status: 'awaiting_claim',
    readyAt: now.toISOString(),
    deliveryMailSent: true,
    pendingCard,
  };

  const next: BankAccount = {
    ...acc,
    cardRequest: updatedReq,
  };
  await saveBankAccount(next);

  const masked = `•••• •••• •••• ${cardNumber.slice(-4)}`;
  await sendMailboxMessage({
    tenantId,
    senderType: 'bank',
    senderName: 'Banco Central Math Mastery',
    targetType: 'user',
    targetValue: studentId,
    dedupeKey: `bank_card_delivery_${studentId}_${req.requestedAt.slice(0, 19).replace(/[:T-]/g, '')}`,
    title: `📦 Seu ${tier.cardTitle} chegou!`,
    body: `Prezado(a) ${req.holderName},\n\nTemos o prazer de informar que o seu cartão físico ${tier.cardTitle} (final ${cardNumber.slice(-4)}) foi confeccionado e entregue com segurança!\n\nClique em "Resgatar Anexos" abaixo para retirar seu cartão, guardá-lo na mochila e ativá-lo para compras no Débito e Crédito.\n\n• Titular: ${req.holderName.toUpperCase()}\n• Vencimento da fatura: dia ${String(req.dueDay).padStart(2, '0')} (fecha dia ${String(req.closingDay).padStart(2, '0')})`,
    attachments: {
      bankCard: {
        tierId: tier.id,
        cardTitle: tier.cardTitle,
        accountName: tier.accountName,
        expiryLabel,
        cardNumberMasked: masked,
      },
    },
  });

  return next;
}

export async function activateClaimedBankCard(
  studentId: string,
  tenantId: string
): Promise<{ ok: boolean; message: string; account?: BankAccount; card?: BankCardInfo }> {
  const acc = await loadBankAccount(studentId, tenantId);
  const pending = acc.cardRequest?.pendingCard;
  if (!pending) {
    if (acc.card) return { ok: true, message: 'Cartão já ativado!', account: acc, card: acc.card };
    return { ok: false, message: 'Nenhum cartão pendente de entrega encontrado.' };
  }

  const tier = BANK_ACCOUNT_TIERS.find(t => t.id === pending.tierId) || getBankTierByTotal(getBankAccountTotalValue(acc));
  let backpackItemDocId = pending.backpackItemDocId;
  try {
    const cardPayload = {
      itemTitle: `Cartão ${tier.accountName}`,
      itemDescription: `Cartão oficial Math Mastery (${tier.cardTitle}). Validade: ${pending.expiryLabel}. Use na Loja ou Mercado para compras no Débito ou Crédito parcelado!`,
      itemType: 'other',
      itemCategory: 'bank_card',
      rarity: tier.id === 'black' ? 'legendary' : tier.id === 'prestige' ? 'epic' : tier.id === 'prime' ? 'rare' : tier.id === 'vantagem' ? 'uncommon' : 'common',
      isBankCardItem: true,
      noSlotCost: true,
      nonSellable: true,
      cardNumberMasked: `•••• •••• •••• ${pending.cardNumber.slice(-4)}`,
      expiryLabel: pending.expiryLabel,
      holderName: pending.holderName,
      tierId: tier.id,
      purchasedAt: new Date().toISOString(),
    };

    if (backpackItemDocId) {
      await supabase.from('user_items').update({ data: cardPayload }).eq('id', backpackItemDocId);
    } else {
      const { data: ins } = await supabase
        .from('user_items')
        .insert({
          student_id: studentId,
          item_id: null,
          equipped: false,
          data: cardPayload,
        })
        .select('id')
        .single();
      if (ins?.id) backpackItemDocId = ins.id;
    }
  } catch (e) {
    console.warn('Aviso ao criar item do cartão na mochila:', e);
  }

  const isReplacement = !!acc.cardRequest?.isReplacement;
  const previousCardToReplace = isReplacement && acc.card && acc.card.cardNumber !== pending.cardNumber
    ? acc.card
    : acc.replacesPreviousCard || null;

  const activeCard: BankCardInfo = {
    ...pending,
    locked: true, // Chega bloqueado pelos Correios; exige senha para desbloquear no Banco
    lockReason: 'delivery',
    failedPinAttempts: 0,
    backpackItemDocId,
  };

  const next: BankAccount = {
    ...acc,
    card: activeCard,
    cardRequest: null,
    replacesPreviousCard: previousCardToReplace,
    transactions: appendBankTx(acc, {
      id: `tx_card_${Date.now()}`,
      type: 'fee',
      amount: 0,
      fee: 0,
      description: `Recebimento do ${tier.cardTitle} (final ${pending.cardNumber.slice(-4)} • aguardando desbloqueio)`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  return { ok: true, message: `💳 ${tier.cardTitle} recebido e guardado na mochila! Desbloqueie no Banco para usar.`, account: next, card: activeCard };
}

export async function unlockBankCard(
  studentId: string,
  tenantId: string,
  pinInput: string
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const acc = await loadBankAccount(studentId, tenantId);
  const card = acc.card;
  if (!card) return { ok: false, message: 'Nenhum cartão encontrado.' };
  if (!card.locked) return { ok: true, message: 'Cartão já está desbloqueado.', account: acc };

  const enteredHash = await hashBankPin(pinInput);
  if (enteredHash !== card.pinHash) {
    const attempts = (card.failedPinAttempts || 0) + 1;
    const updatedAcc: BankAccount = {
      ...acc,
      card: {
        ...card,
        failedPinAttempts: attempts,
        lockReason: attempts >= 5 ? 'too_many_attempts' : (card.lockReason || 'delivery'),
      },
    };
    await saveBankAccount(updatedAcc);
    return {
      ok: false,
      message: `Senha do cartão incorreta (${attempts} tentativa(s)). Se esqueceu, use "Esqueci a senha do cartão".`,
      account: updatedAcc,
    };
  }

  // Se este cartão substitui um anterior, cancela o anterior agora que o novo foi desbloqueado:
  // - Remove o item do cartão antigo da mochila
  // - Se o antigo tiver parcelas em aberto, mantém em canceledCards para pagamento no Banco;
  //   se não tiver nenhuma parcela pendente, ele some completamente do sistema.
  let nextCanceledCards = [...(acc.canceledCards || [])];
  const prevCard = acc.replacesPreviousCard;
  let canceledNotice = '';
  if (prevCard && prevCard.cardNumber !== card.cardNumber) {
    if (prevCard.backpackItemDocId) {
      try {
        await supabase.from('user_items').delete().eq('id', prevCard.backpackItemDocId);
      } catch { /* noop */ }
    }
    const unpaidOld = (prevCard.installments || []).filter(i => !i.paid);
    if (unpaidOld.length > 0) {
      nextCanceledCards.push({
        cardNumber: prevCard.cardNumber,
        holderName: prevCard.holderName,
        expiryLabel: prevCard.expiryLabel,
        tierId: prevCard.tierId,
        canceledAt: new Date().toISOString(),
        installments: prevCard.installments,
      });
      canceledNotice = ` O cartão anterior (final ${prevCard.cardNumber.slice(-4)}) foi cancelado e removido da mochila, permanecendo no Banco apenas até quitar as ${unpaidOld.length} parcela(s) pendente(s).`;
    } else {
      canceledNotice = ` O cartão anterior (final ${prevCard.cardNumber.slice(-4)}) foi cancelado e removido do sistema.`;
    }
  }

  const next: BankAccount = {
    ...acc,
    card: { ...card, locked: false, failedPinAttempts: 0, lockReason: undefined },
    replacesPreviousCard: null,
    canceledCards: nextCanceledCards,
    transactions: appendBankTx(acc, {
      id: `tx_unlock_${Date.now()}`,
      type: 'fee',
      amount: 0,
      fee: 0,
      description: `Desbloqueio do cartão (final ${card.cardNumber.slice(-4)})`,
      createdAt: new Date().toISOString(),
    }),
  };
  await saveBankAccount(next);
  return { ok: true, message: `🔓 Cartão desbloqueado com sucesso! Já pode usar na Loja e no Bazar.${canceledNotice}`, account: next };
}

async function verifyCardSecurityIdentity(
  acc: BankAccount,
  bankPinInput: string,
  verifyIdentityInput: string,
  userEmail?: string | null,
  userName?: string | null
): Promise<{ ok: boolean; message?: string }> {
  if (!acc.pinHash) {
    return { ok: false, message: 'Defina primeiro uma senha do Banco antes de recuperar o cartão.' };
  }
  const enteredBankHash = await hashBankPin(bankPinInput.trim());
  if (enteredBankHash !== acc.pinHash) {
    return { ok: false, message: 'Senha do Banco incorreta.' };
  }
  const typed = verifyIdentityInput.trim().toLowerCase();
  const emailMatch = !!userEmail && typed === userEmail.trim().toLowerCase();
  const nameMatch = !!userName && typed === userName.trim().toLowerCase();
  if (!typed || (!emailMatch && !nameMatch)) {
    return { ok: false, message: 'Confirme seu e-mail ou nome completo exatamente como cadastrado.' };
  }
  return { ok: true };
}

export async function resetBankCardPin(params: {
  studentId: string;
  tenantId: string;
  bankPinInput: string;
  verifyIdentityInput: string;
  userEmail?: string | null;
  userName?: string | null;
  newCardPin: string;
}): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const { studentId, tenantId, bankPinInput, verifyIdentityInput, userEmail, userName, newCardPin } = params;
  const cleanPin = newCardPin.trim();
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return { ok: false, message: 'A nova senha do cartão deve ter entre 4 e 6 dígitos numéricos.' };
  }
  const acc = await loadBankAccount(studentId, tenantId);
  if (!acc.card) return { ok: false, message: 'Nenhum cartão encontrado.' };

  const check = await verifyCardSecurityIdentity(acc, bankPinInput, verifyIdentityInput, userEmail, userName);
  if (!check.ok) return { ok: false, message: check.message || 'Falha na verificação de segurança.' };

  const newPinHash = await hashBankPin(cleanPin);
  const next: BankAccount = {
    ...acc,
    card: {
      ...acc.card,
      pinHash: newPinHash,
      failedPinAttempts: 0,
      locked: false,
      lockReason: undefined,
    },
    transactions: appendBankTx(acc, {
      id: `tx_cardpin_${Date.now()}`,
      type: 'fee',
      amount: 0,
      fee: 0,
      description: `Redefinição de senha e desbloqueio do cartão (final ${acc.card.cardNumber.slice(-4)})`,
      createdAt: new Date().toISOString(),
    }),
  };
  await saveBankAccount(next);
  return { ok: true, message: '🔐 Senha do cartão redefinida e cartão desbloqueado com sucesso!', account: next };
}

export async function requestReplacementBankCard(params: {
  studentId: string;
  tenantId: string;
  holderName: string;
  newCardPin: string;
  preferredDueDay?: number;
  reason?: 'lost_credentials' | 'renewal';
}): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const { studentId, tenantId, holderName, newCardPin, preferredDueDay = 12, reason = 'lost_credentials' } = params;
  const cleanPin = newCardPin.trim();
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return { ok: false, message: 'A senha do novo cartão deve ter entre 4 e 6 dígitos numéricos.' };
  }
  const acc = await loadBankAccount(studentId, tenantId);
  if (acc.cardRequest) {
    return { ok: false, message: 'Você já possui uma solicitação de novo cartão em andamento.' };
  }

  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  const cycle = CARD_BILLING_CYCLES.find(c => c.dueDay === preferredDueDay) || CARD_BILLING_CYCLES[0];
  const pinHash = await hashBankPin(cleanPin);
  const now = new Date();
  const readyAt = new Date(now.getTime() + CARD_PRODUCTION_MS);

  const req: BankCardRequest = {
    status: 'producing',
    requestedAt: now.toISOString(),
    readyAt: readyAt.toISOString(),
    holderName,
    pinHash,
    tierId: tier.id,
    closingDay: cycle.closingDay,
    dueDay: cycle.dueDay,
    deliveryMailSent: false,
    isReplacement: true,
  };

  const next: BankAccount = {
    ...acc,
    cardRequest: req,
    transactions: appendBankTx(acc, {
      id: `tx_cardrep_${Date.now()}`,
      type: 'fee',
      amount: 0,
      fee: 0,
      description: reason === 'renewal'
        ? `Renovação do ${tier.cardTitle} por vencimento (prazo: 1 dia)`
        : `Solicitação de 2ª via do ${tier.cardTitle} (prazo: 1 dia)`,
      createdAt: now.toISOString(),
    }),
  };
  await saveBankAccount(next);
  return {
    ok: true,
    message: reason === 'renewal'
      ? '🏦 Renovação solicitada! Seu novo cartão chegará em 1 dia pelo Correio.'
      : '🏦 2ª via solicitada! O novo cartão chegará em 1 dia pelo Correio. O cartão anterior será cancelado assim que você desbloquear o novo.',
    account: next,
  };
}

export async function issueBankCard(
  studentId: string,
  tenantId: string,
  holderName: string,
  cardPin: string,
  xp: number,
  classId?: string,
  isStaff = false,
  preferredDueDay = 12
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  const cleanPin = cardPin.trim();
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return { ok: false, message: 'A senha do cartão deve ter entre 4 e 6 dígitos numéricos.' };
  }

  const acc = await loadBankAccount(studentId, tenantId);
  if (acc.card && new Date(acc.card.expiresAt).getTime() > Date.now()) {
    return { ok: false, message: 'Você já possui um cartão ativo válido.' };
  }

  if (!isStaff) {
    const elig = evaluateBankCardEligibility(acc, xp, classId);
    if (!elig.eligible) {
      return { ok: false, message: elig.reason || 'Você ainda não atingiu os requisitos para emitir o cartão.' };
    }
  }

  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  const now = new Date();
  const exp = new Date(now);
  exp.setMonth(exp.getMonth() + 6);
  const expiryLabel = `${String(exp.getMonth() + 1).padStart(2, '0')}/${String(exp.getFullYear()).slice(-2)}`;

  const rand4 = () => String(Math.floor(1000 + Math.random() * 9000));
  const cardNumber = `4532${rand4()}${rand4()}${rand4()}`;
  const cvc = String(Math.floor(100 + Math.random() * 900));
  const pinHash = await hashBankPin(cleanPin);

  // Cria o item real do Cartão na mochila do aluno (sem ocupar slot extra)
  let backpackItemDocId = acc.card?.backpackItemDocId;
  try {
    const cardPayload = {
      itemTitle: `Cartão ${tier.accountName}`,
      itemDescription: `Cartão oficial Math Mastery (${tier.cardTitle}). Validade: ${expiryLabel}. Use na Loja ou Mercado para compras no Débito ou Crédito parcelado!`,
      itemType: 'other',
      itemCategory: 'bank_card',
      rarity: tier.id === 'black' ? 'legendary' : tier.id === 'prestige' ? 'epic' : tier.id === 'prime' ? 'rare' : tier.id === 'vantagem' ? 'uncommon' : 'common',
      isBankCardItem: true,
      noSlotCost: true,
      nonSellable: true,
      cardNumberMasked: `•••• •••• •••• ${cardNumber.slice(-4)}`,
      expiryLabel,
      holderName,
      tierId: tier.id,
      purchasedAt: now.toISOString(),
    };

    if (backpackItemDocId) {
      await supabase.from('user_items').update({ data: cardPayload }).eq('id', backpackItemDocId);
    } else {
      const { data: ins } = await supabase
        .from('user_items')
        .insert({
          student_id: studentId,
          item_id: null,
          equipped: false,
          data: cardPayload,
        })
        .select('id')
        .single();
      if (ins?.id) backpackItemDocId = ins.id;
    }
  } catch (e) {
    console.warn('Aviso ao criar item do cartão na mochila:', e);
  }

  const cycle = CARD_BILLING_CYCLES.find(c => c.dueDay === preferredDueDay) || CARD_BILLING_CYCLES[0];

  const card: BankCardInfo = {
    cardNumber,
    holderName,
    expiryLabel,
    expiresAt: exp.toISOString(),
    cvc,
    pinHash,
    issuedAt: now.toISOString(),
    tierId: tier.id,
    closingDay: cycle.closingDay,
    dueDay: cycle.dueDay,
    backpackItemDocId,
    installments: acc.card?.installments || [],
  };

  const next: BankAccount = {
    ...acc,
    card,
    cardOfferSent: true,
    transactions: appendBankTx(acc, {
      id: `tx_card_${Date.now()}`,
      type: 'fee',
      amount: 0,
      fee: 0,
      description: `Emissão do ${tier.cardTitle} (final ${cardNumber.slice(-4)})`,
      createdAt: now.toISOString(),
    }),
  };

  await saveBankAccount(next);
  return { ok: true, message: `💳 ${tier.cardTitle} emitido com sucesso! Ele também já está guardado na sua mochila.`, account: next };
}

export async function payWithBankCard(params: {
  studentId: string;
  tenantId: string;
  mode: 'debit' | 'credit';
  amount: number;
  installments: number;
  cardNumberInput: string;
  expiryInput: string;
  cvcInput: string;
  pinInput: string;
  description: string;
}): Promise<{ ok: boolean; message: string; account?: BankAccount; totalCharged?: number }> {
  const { studentId, tenantId, mode, amount, installments, cardNumberInput, expiryInput, cvcInput, pinInput, description } = params;
  if (amount <= 0) return { ok: false, message: 'Valor inválido.' };

  const acc = await loadBankAccount(studentId, tenantId);
  const card = acc.card;
  if (!card) return { ok: false, message: 'Você ainda não possui um cartão do banco emitido.' };
  if (card.locked) {
    return { ok: false, message: 'Seu cartão ainda está bloqueado! Acesse Banco → Meu Cartão & Faturas e digite sua senha para desbloqueá-lo.' };
  }
  if (new Date(card.expiresAt).getTime() <= Date.now()) {
    return { ok: false, message: 'Seu cartão venceu! Emita um novo cartão no Banco.' };
  }

  const cleanNum = cardNumberInput.replace(/\D/g, '');
  const cleanExp = expiryInput.trim();
  const cleanCvc = cvcInput.trim();
  if (cleanNum !== card.cardNumber) return { ok: false, message: 'Número do cartão incorreto.' };
  if (cleanExp !== card.expiryLabel) return { ok: false, message: 'Data de vencimento (MM/AA) incorreta.' };
  if (cleanCvc !== card.cvc) return { ok: false, message: 'CVC incorreto.' };

  const enteredHash = await hashBankPin(pinInput);
  if (enteredHash !== card.pinHash) {
    const attempts = (card.failedPinAttempts || 0) + 1;
    const lockedNow = attempts >= 5;
    const updatedAcc: BankAccount = {
      ...acc,
      card: {
        ...card,
        failedPinAttempts: attempts,
        locked: lockedNow ? true : card.locked,
        lockReason: lockedNow ? 'too_many_attempts' : card.lockReason,
      },
      transactions: lockedNow
        ? appendBankTx(acc, {
            id: `tx_lock_${Date.now()}`,
            type: 'fee',
            amount: 0,
            fee: 0,
            description: `Cartão bloqueado por segurança após 5 tentativas incorretas (final ${card.cardNumber.slice(-4)})`,
            createdAt: new Date().toISOString(),
          })
        : acc.transactions,
    };
    await saveBankAccount(updatedAcc);
    return {
      ok: false,
      message: lockedNow
        ? '🔒 Cartão bloqueado por segurança após 5 tentativas incorretas! Acesse Banco → Meu Cartão & Faturas para desbloquear.'
        : `Senha do cartão incorreta (tentativa ${attempts}/5).`,
      account: updatedAcc,
    };
  }

  // Zera contador de tentativas após senha correta
  const accCleanAttempts: BankAccount = (card.failedPinAttempts || 0) > 0
    ? { ...acc, card: { ...card, failedPinAttempts: 0 } }
    : acc;

  if (mode === 'debit') {
    if (acc.balance < amount) {
      return { ok: false, message: `Saldo insuficiente no Banco para débito (disponível: ${acc.balance.toLocaleString('pt-BR')} moedas).` };
    }
    // Tenta RPC segura primeiro
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('bank_card_debit_pay', {
        p_tenant_id: tenantId,
        p_amount: amount,
        p_description: `Débito (${description})`,
      });
      if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
        const r = rpcRes as any;
        return { ok: !!r.ok, message: r.message || '', account: r.account, totalCharged: amount };
      }
      if (rpcErr && !isRpcUnavailableError(rpcErr)) {
        return { ok: false, message: rpcErr.message || 'Erro no pagamento no débito.' };
      }
    } catch { /* fallback abaixo */ }

    const next: BankAccount = {
      ...accCleanAttempts,
      balance: accCleanAttempts.balance - amount,
      transactions: appendBankTx(accCleanAttempts, {
        id: `tx_deb_${Date.now()}`,
        type: 'withdraw',
        amount: -amount,
        fee: 0,
        description: `Cartão Débito: ${description}`,
        createdAt: new Date().toISOString(),
      }),
    };
    await saveBankAccount(next);
    return { ok: true, message: `Pagamento de ${amount.toLocaleString('pt-BR')} moedas aprovado no Débito!`, account: next, totalCharged: amount };
  }

  // Crédito
  const overdueInfo = getCardOverdueInfo(card);
  if (overdueInfo.isCreditBlocked) {
    return {
      ok: false,
      message: `Crédito bloqueado por fatura vencida (${overdueInfo.overdueAmount.toLocaleString('pt-BR')} moedas + ${overdueInfo.lateFee.toLocaleString('pt-BR')} multa). Pague em Banco → Meu Cartão & Faturas para liberar.`,
    };
  }
  const tier = getBankTierByTotal(getBankAccountTotalValue(acc));
  const limit = getCreditLimitForTier(tier.id);
  const used = getCardUsedCredit(card);
  const plan = calculateCreditPlan(amount, installments);
  if (used + plan.totalWithInterest > limit) {
    const avail = Math.max(0, limit - used);
    return { ok: false, message: `Limite de crédito insuficiente! Disponível: ${avail.toLocaleString('pt-BR')} moedas.` };
  }

  const now = new Date();
  const billing = getCardBillingStatus(card, now);
  // Se comprou após o fechamento (melhor dia de compra), a 1ª parcela entra só no mês seguinte
  const startOffset = now.getDate() > billing.closingDay ? 1 : 0;
  const purchaseId = `pur_${Date.now()}`;
  const newInstallments: CreditInstallment[] = [];
  for (let i = 1; i <= plan.installments; i++) {
    const due = new Date(now.getFullYear(), now.getMonth() + startOffset + (i - 1), 1);
    const dueMonth = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}`;
    const instAmount = i === plan.installments
      ? Math.max(1, plan.totalWithInterest - plan.perInstallment * (plan.installments - 1))
      : plan.perInstallment;
    newInstallments.push({
      id: `${purchaseId}_${i}`,
      purchaseId,
      description,
      installmentNumber: i,
      totalInstallments: plan.installments,
      dueMonth,
      amount: instAmount,
      paid: false,
    });
  }

  const next: BankAccount = {
    ...accCleanAttempts,
    card: {
      ...accCleanAttempts.card!,
      tierId: tier.id,
      failedPinAttempts: 0,
      installments: [...(accCleanAttempts.card!.installments || []), ...newInstallments],
    },
    transactions: appendBankTx(accCleanAttempts, {
      id: `tx_cred_${Date.now()}`,
      type: 'fee',
      amount: 0,
      fee: 0,
      description: `Cartão Crédito (${plan.installments}x): ${description} • Total ${plan.totalWithInterest} moedas`,
      createdAt: now.toISOString(),
    }),
  };

  await saveBankAccount(next);
  return {
    ok: true,
    message: `Compra aprovada no Crédito em ${plan.installments}x de ${plan.perInstallment.toLocaleString('pt-BR')} moedas!`,
    account: next,
    totalCharged: plan.totalWithInterest,
  };
}

export async function payCreditInvoice(
  studentId: string,
  tenantId: string,
  installmentIds: string[]
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  if (!installmentIds.length) return { ok: false, message: 'Nenhuma parcela selecionada.' };
  const acc = await loadBankAccount(studentId, tenantId);
  if (!acc.card) return { ok: false, message: 'Cartão não encontrado.' };

  const idSet = new Set(installmentIds);
  const toPay = (acc.card.installments || []).filter(i => !i.paid && idSet.has(i.id));
  if (toPay.length === 0) return { ok: false, message: 'Todas as parcelas selecionadas já estão pagas.' };

  const baseToPay = toPay.reduce((s, i) => s + (i.amount || 0), 0);
  const overdueInfo = getCardOverdueInfo(acc.card);
  const payingOverdue = toPay.some(i => overdueInfo.overdueIds.includes(i.id));
  const lateFee = payingOverdue ? overdueInfo.lateFee : 0;
  const totalToPay = baseToPay + lateFee;
  if (acc.balance < totalToPay) {
    return { ok: false, message: `Saldo insuficiente no Banco para pagar a fatura (${totalToPay.toLocaleString('pt-BR')} moedas${lateFee > 0 ? `, incluindo ${lateFee} de multa por atraso` : ''}).` };
  }

  // Tenta RPC segura primeiro
  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('bank_pay_credit_invoice', {
      p_tenant_id: tenantId,
      p_installment_ids: installmentIds,
      p_late_fee: lateFee,
    });
    if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
      const r = rpcRes as any;
      return { ok: !!r.ok, message: r.message || '', account: r.account };
    }
    if (rpcErr && !isRpcUnavailableError(rpcErr)) {
      return { ok: false, message: rpcErr.message || 'Erro ao pagar fatura.' };
    }
  } catch { /* fallback abaixo */ }

  const nowIso = new Date().toISOString();
  const next: BankAccount = {
    ...acc,
    balance: acc.balance - totalToPay,
    card: {
      ...acc.card,
      installments: acc.card.installments.map(i => (idSet.has(i.id) ? { ...i, paid: true, paidAt: nowIso } : i)),
    },
    transactions: appendBankTx(acc, {
      id: `tx_invpay_${Date.now()}`,
      type: 'withdraw',
      amount: -totalToPay,
      fee: lateFee,
      description: `Pagamento de Fatura do Cartão (${toPay.length} parcela(s)${lateFee > 0 ? ` + multa atraso ${lateFee}` : ''})`,
      createdAt: nowIso,
    }),
  };
  await saveBankAccount(next);
  return { ok: true, message: `Fatura paga com sucesso! (-${totalToPay.toLocaleString('pt-BR')} moedas do Banco)`, account: next };
}

export async function payCanceledCardInvoice(
  studentId: string,
  tenantId: string,
  canceledCardNumber: string,
  installmentIds: string[]
): Promise<{ ok: boolean; message: string; account?: BankAccount }> {
  if (!installmentIds.length) return { ok: false, message: 'Nenhuma parcela selecionada.' };
  const acc = await loadBankAccount(studentId, tenantId);
  const canceledList = acc.canceledCards || [];
  const targetCard = canceledList.find(c => c.cardNumber === canceledCardNumber);
  if (!targetCard) return { ok: false, message: 'Cartão cancelado não encontrado.' };

  const idSet = new Set(installmentIds);
  const toPay = (targetCard.installments || []).filter(i => !i.paid && idSet.has(i.id));
  if (toPay.length === 0) return { ok: false, message: 'Todas as parcelas selecionadas já estão pagas.' };

  const totalToPay = toPay.reduce((s, i) => s + (i.amount || 0), 0);
  if (acc.balance < totalToPay) {
    return { ok: false, message: `Saldo insuficiente no Banco para quitar (${totalToPay.toLocaleString('pt-BR')} moedas).` };
  }

  const nowIso = new Date().toISOString();
  const updatedInstallments = targetCard.installments.map(i => (idSet.has(i.id) ? { ...i, paid: true, paidAt: nowIso } : i));
  const hasRemainingUnpaid = updatedInstallments.some(i => !i.paid);

  // Assim que não houver mais parcelas pendentes, o cartão cancelado some do sistema
  const nextCanceledCards = hasRemainingUnpaid
    ? canceledList.map(c => (c.cardNumber === canceledCardNumber ? { ...c, installments: updatedInstallments } : c))
    : canceledList.filter(c => c.cardNumber !== canceledCardNumber);

  const next: BankAccount = {
    ...acc,
    balance: acc.balance - totalToPay,
    canceledCards: nextCanceledCards,
    transactions: appendBankTx(acc, {
      id: `tx_cancinv_${Date.now()}`,
      type: 'withdraw',
      amount: -totalToPay,
      fee: 0,
      description: `Quitação de parcela(s) do cartão cancelado (final ${canceledCardNumber.slice(-4)})`,
      createdAt: nowIso,
    }),
  };
  await saveBankAccount(next);
  return {
    ok: true,
    message: hasRemainingUnpaid
      ? `Parcela(s) paga(s) com sucesso! (-${totalToPay.toLocaleString('pt-BR')} moedas)`
      : `Todas as parcelas do cartão final ${canceledCardNumber.slice(-4)} foram quitadas e ele foi removido do sistema!`,
    account: next,
  };
}

