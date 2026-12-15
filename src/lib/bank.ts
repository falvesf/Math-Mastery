import { supabase } from './supabase';
import { DEFAULT_RANKS, getRankForXp, RANKS } from './ranks';

export type BankTxType = 'deposit' | 'withdraw' | 'invest' | 'redeem' | 'fee' | 'year_rollover';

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
  fundId: 'tesouro_math' | 'fundo_patentes' | 'acoes_forja';
  fundName: string;
  principal: number;
  entryIndex: number;
  investedAt: string;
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
  updatedAt: string;
}

export interface MarketFundSnapshot {
  id: 'tesouro_math' | 'fundo_patentes' | 'acoes_forja';
  name: string;
  riskLabel: string;
  description: string;
  currentIndex: number;
  changePct: number;
  trend: 'up' | 'down' | 'flat';
  history: number[];
  color: string;
}

export const BANK_DEPOSIT_FEE_RATE = 0.02; // 2%
export const BANK_WITHDRAW_FEE_RATE = 0.03; // 3%
export const BANK_MAINTENANCE_FEE_RATE = 0.015; // 1.5% por semana após ativação
const MAINTENANCE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export function isBankUnlockedForStudent(xp: number, classId?: string): boolean {
  const rankList = RANKS.length > 0 ? RANKS : DEFAULT_RANKS;
  const firstOuro = rankList.find(r => r.name.toLowerCase().includes('ouro'));
  if (firstOuro) {
    return xp >= firstOuro.minXp;
  }
  const current = getRankForXp(xp, classId);
  const idx = rankList.findIndex(r => r.name === current.name);
  return idx >= 8;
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
        if (lastMs > 0 && Date.now() - lastMs >= MAINTENANCE_INTERVAL_MS) {
          const fee = Math.max(1, Math.round(acc.balance * BANK_MAINTENANCE_FEE_RATE));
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
              description: 'Taxa de manutenção semanal da conta',
              createdAt: new Date().toISOString(),
            }),
          };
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

export async function depositToBank(
  studentId: string,
  tenantId: string,
  grossAmount: number
): Promise<{ ok: boolean; message: string; account?: BankAccount; newWalletCoins?: number }> {
  const amount = Math.floor(grossAmount);
  if (amount <= 0) return { ok: false, message: 'Informe um valor válido para depósito.' };

  const { data: userRow, error } = await supabase.from('users').select('coins').eq('id', studentId).single();
  if (error || !userRow) return { ok: false, message: 'Não foi possível verificar sua carteira.' };

  const walletCoins = Number(userRow.coins || 0);
  if (amount > walletCoins) return { ok: false, message: 'Saldo insuficiente na carteira.' };

  const fee = amount >= 10 ? Math.max(1, Math.round(amount * BANK_DEPOSIT_FEE_RATE)) : 0;
  const netCredit = amount - fee;

  const newWalletCoins = walletCoins - amount;
  const { error: updErr } = await supabase.from('users').update({ coins: newWalletCoins }).eq('id', studentId);
  if (updErr) return { ok: false, message: 'Erro ao debitar moedas da carteira.' };

  const acc = await loadBankAccount(studentId, tenantId);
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

  const acc = await loadBankAccount(studentId, tenantId);
  if (amount > acc.balance) return { ok: false, message: 'Saldo insuficiente na conta bancária.' };

  const fee = amount >= 10 ? Math.max(1, Math.round(amount * BANK_WITHDRAW_FEE_RATE)) : 0;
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

  const currentVal = calculateInvestmentCurrentValue(inv, market);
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
      description: `Resgate de ${inv.fundName} (${profit >= 0 ? `+${profit}` : profit} de resultado)`,
      createdAt: new Date().toISOString(),
    }),
  };

  await saveBankAccount(next);
  return {
    ok: true,
    message: `Resgatado ${currentVal} moedas de ${inv.fundName}! (${profit >= 0 ? `Lucro de +${profit}` : `Variação de ${profit}`})`,
    account: next,
  };
}
