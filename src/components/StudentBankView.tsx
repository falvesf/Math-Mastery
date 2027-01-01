import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Building2,
  Check,
  CloudRain,
  Coins,
  Copy,
  Cpu,
  CreditCard,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Landmark,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sprout,
  Sun,
  TrendingDown,
  TrendingUp,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import BankCard3D from './BankCard3D';
import {
  BANK_ACCOUNT_TIERS,
  buyCryptoMtc,
  calculateInvestmentCurrentValue,
  claimMinedCryptoBlock,
  computeTenantEconomyHealth,
  CRYPTO_DAILY_BLOCK_LIMIT,
  depositToBank,
  getAgroMarketSnapshot,
  getBankAccountTotalValue,
  getBankTierByTotal,
  getCryptoMarketSnapshot,
  loadTenantCryptoMarket,
  getMarketSnapshot,
  getNextBankTier,
  type CryptoMarketSnapshot,
  type TenantEconomyHealth,
  evaluateBankCardEligibility,
  requestBankCard,
  checkAndDeliverReadyBankCard,
  unlockBankCard,
  resetBankCardPin,
  requestReplacementBankCard,
  payCreditInvoice,
  payCanceledCardInvoice,
  getCreditLimitForTier,
  getCardUsedCredit,
  getCardMonthSummary,
  getCardBillingStatus,
  getCardOverdueInfo,
  CARD_BILLING_CYCLES,
  CARD_MIN_BANK_TOTAL,
  CARD_MIN_MOVEMENTS,
  saveBankAccount,
  hashBankPin,
  investInFund,
  isCryptoUnlockedForTier,
  loadBankAccount,
  redeemFromFund,
  sellCryptoMtc,
  setOrResetBankPin,
  withdrawFromBank,
  type BankAccount,
  type CryptoCandle,
  type MarketFundSnapshot,
} from '../lib/bank';
import { sendMailboxMessage } from '../lib/mailbox';
import { supabase } from '../lib/supabase';
import { describeWeather, getCurrentSeasonInfo, loadOrSyncTenantWeather, type TenantWeatherState } from '../lib/ranchWeather';
import { getBrasiliaAsLocalDate } from '../lib/serverTime';

interface StudentBankViewProps {
  userData: UserData;
  tenantId: string;
  initialSubTab?: 'overview' | 'invest' | 'agro' | 'crypto' | 'card' | 'statement';
  onWalletUpdated?: (newCoins: number) => void;
}

function MarketSparkline({ data, color }: { data: number[]; color: string }) {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const w = 130;
  const h = 38;
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((v - min) / span) * (h - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ overflow: 'visible' }}>
      <polyline fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
}

function AgroDetailedChart({ fund }: { fund: MarketFundSnapshot }) {
  const data = fund.history || [];
  if (data.length < 2) return null;
  const w = 480;
  const h = 155;
  const padX = 10;
  const padY = 16;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const gradId = `agroGrad_${fund.id}`;

  const coords = data.map((v, i) => {
    const x = padX + (i / (data.length - 1)) * (w - padX * 2);
    const y = h - padY - ((v - min) / span) * (h - padY * 2);
    return { x, y, v };
  });
  const pts = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPts = `${coords[0].x.toFixed(1)},${h - padY} ${pts} ${coords[coords.length - 1].x.toFixed(1)},${h - padY}`;
  const midVal = (min + max) / 2;

  return (
    <div style={{ background: 'rgba(2,6,23,0.6)', borderRadius: 12, padding: '0.65rem 0.75rem', border: `1px solid ${fund.color}33` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#94a3b8', marginBottom: 4 }}>
        <span>Mín: <strong style={{ color: '#f8fafc' }}>{min.toFixed(2)}</strong></span>
        <span>Média: <strong style={{ color: '#cbd5e1' }}>{midVal.toFixed(2)}</strong></span>
        <span>Máx: <strong style={{ color: '#f8fafc' }}>{max.toFixed(2)}</strong></span>
        <span>Atual: <strong style={{ color: fund.color }}>{fund.currentIndex.toFixed(2)} pts</strong></span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 155, display: 'block' }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fund.color} stopOpacity="0.38" />
            <stop offset="100%" stopColor={fund.color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.2, 0.5, 0.8].map((frac, idx) => {
          const gy = padY + frac * (h - padY * 2);
          return <line key={idx} x1={padX} y1={gy} x2={w - padX} y2={gy} stroke="rgba(148,163,184,0.14)" strokeDasharray="4 4" strokeWidth="1" />;
        })}
        <polygon points={areaPts} fill={`url(#${gradId})`} />
        <polyline fill="none" stroke={fund.color} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" points={pts} />
        {coords.map((c, idx) => {
          const isLast = idx === coords.length - 1;
          return (
            <circle
              key={idx}
              cx={c.x}
              cy={c.y}
              r={isLast ? 4.8 : 2.6}
              fill={isLast ? '#fff' : fund.color}
              stroke={fund.color}
              strokeWidth={isLast ? 2.5 : 0}
            >
              <title>{`${c.v.toFixed(2)} pts`}</title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}

function BankEmblemArt() {
  return (
    <svg width="64" height="64" viewBox="0 0 80 80" style={{ flexShrink: 0, filter: 'drop-shadow(0 6px 14px rgba(16,185,129,0.28))' }}>
      <defs>
        <linearGradient id="bankGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="50%" stopColor="#eab308" />
          <stop offset="100%" stopColor="#a16207" />
        </linearGradient>
        <linearGradient id="bankEmeraldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#065f46" />
          <stop offset="100%" stopColor="#022c22" />
        </linearGradient>
      </defs>
      <circle cx="40" cy="40" r="37" fill="url(#bankEmeraldGrad)" stroke="url(#bankGoldGrad)" strokeWidth="3" />
      <polygon points="40,14 64,27 16,27" fill="url(#bankGoldGrad)" />
      <rect x="20" y="30" width="6" height="24" rx="1.5" fill="url(#bankGoldGrad)" />
      <rect x="37" y="30" width="6" height="24" rx="1.5" fill="url(#bankGoldGrad)" />
      <rect x="54" y="30" width="6" height="24" rx="1.5" fill="url(#bankGoldGrad)" />
      <rect x="14" y="56" width="52" height="6" rx="2" fill="url(#bankGoldGrad)" />
    </svg>
  );
}

function CryptoCandlesChart({ candles, history, mode }: { candles: CryptoCandle[]; history: number[]; mode: 'candles' | 'line' }) {
  const w = 520;
  const h = 170;
  if (mode === 'line') {
    const min = Math.min(...history) * 0.98;
    const max = Math.max(...history) * 1.02;
    const span = max - min || 1;
    const pts = history
      .map((v, i) => `${((i / Math.max(1, history.length - 1)) * w).toFixed(1)},${(h - ((v - min) / span) * (h - 20) - 10).toFixed(1)}`)
      .join(' ');
    const areaPts = `0,${h} ${pts} ${w},${h}`;
    return (
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: '185px', display: 'block' }}>
        <defs>
          <linearGradient id="mtcAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(56,189,248,0.38)" />
            <stop offset="100%" stopColor="rgba(56,189,248,0.02)" />
          </linearGradient>
        </defs>
        <polygon points={areaPts} fill="url(#mtcAreaGrad)" />
        <polyline fill="none" stroke="#38bdf8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" points={pts} />
      </svg>
    );
  }
  const allVals = candles.flatMap(c => [c.high, c.low]);
  const min = Math.min(...allVals) * 0.985;
  const max = Math.max(...allVals) * 1.015;
  const span = max - min || 1;
  const toY = (v: number) => h - ((v - min) / span) * (h - 20) - 10;
  const stepX = w / Math.max(1, candles.length);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: '185px', display: 'block' }}>
      {candles.map((c, idx) => {
        const cx = idx * stepX + stepX * 0.5;
        const up = c.close >= c.open;
        const color = up ? '#22c55e' : '#ef4444';
        const yOpen = toY(c.open);
        const yClose = toY(c.close);
        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(3, Math.abs(yClose - yOpen));
        return (
          <g key={idx}>
            <line x1={cx} y1={toY(c.high)} x2={cx} y2={toY(c.low)} stroke={color} strokeWidth="2" />
            <rect x={cx - stepX * 0.28} y={bodyTop} width={stepX * 0.56} height={bodyH} rx="2" fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

export default function StudentBankView({ userData, tenantId, initialSubTab = 'overview', onWalletUpdated }: StudentBankViewProps) {
  const [account, setAccount] = useState<BankAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [unlocked, setUnlocked] = useState(false);

  // PIN states
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [resetVerifyText, setResetVerifyText] = useState('');
  const [pinError, setPinError] = useState('');

  // Banking UI states
  const [subTab, setSubTab] = useState<'overview' | 'invest' | 'agro' | 'crypto' | 'card' | 'statement'>(initialSubTab);
  const [hasActiveRanch, setHasActiveRanch] = useState<boolean>(Boolean((userData as any)?.ranch_unlocked));
  const [tenantWeather, setTenantWeather] = useState<TenantWeatherState | null>(null);
  const [economyHealth, setEconomyHealth] = useState<TenantEconomyHealth | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [cardPinInput, setCardPinInput] = useState('');
  const [unlockPinInput, setUnlockPinInput] = useState('');
  const [cardDueDay, setCardDueDay] = useState<number>(12);
  const [revealCardDetails, setRevealCardDetails] = useState(false);
  const [copiedCardNumber, setCopiedCardNumber] = useState(false);
  const [hideBalances, setHideBalances] = useState(false);
  const [depositAmt, setDepositAmt] = useState('');
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [investAmts, setInvestAmts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [marketTick, setMarketTick] = useState(Date.now());
  const [showTiersModal, setShowTiersModal] = useState(false);

  // Recuperação / 2ª via de senha do cartão
  const [cardRecoveryOpen, setCardRecoveryOpen] = useState(false);
  const [recoveryCheckFailed, setRecoveryCheckFailed] = useState(false);
  const [recBankPin, setRecBankPin] = useState('');
  const [recIdentity, setRecIdentity] = useState('');
  const [recNewCardPin, setRecNewCardPin] = useState('');
  const [recDueDay, setRecDueDay] = useState(12);

  // Crypto MathCoin (MTC) states
  const [cryptoChartMode, setCryptoChartMode] = useState<'candles' | 'line'>('candles');
  const [cryptoBuyCoins, setCryptoBuyCoins] = useState('');
  const [cryptoSellMtc, setCryptoSellMtc] = useState('');
  const [miningActive, setMiningActive] = useState(false);
  const [miningProgress, setMiningProgress] = useState(0);
  const [miningNonce, setMiningNonce] = useState(1000);
  const [miningHashPreview, setMiningHashPreview] = useState('0x9f4a21c8...');
  const [mathChallenge, setMathChallenge] = useState<{ q: string; ans: number } | null>(null);
  const [mathInput, setMathInput] = useState('');

  const seasonInfo = useMemo(() => getCurrentSeasonInfo(getBrasiliaAsLocalDate(marketTick)), [marketTick]);
  const market = useMemo(() => getMarketSnapshot(marketTick), [marketTick]);
  const agroMarket = useMemo(
    () => getAgroMarketSnapshot(seasonInfo.id, tenantWeather?.condition || 'clear', marketTick, economyHealth?.score ?? 55),
    [seasonInfo.id, tenantWeather?.condition, marketTick, economyHealth?.score]
  );
  const allMarketFunds = useMemo(() => [...market, ...agroMarket], [market, agroMarket]);
  const [cryptoMarket, setCryptoMarket] = useState<CryptoMarketSnapshot>(() => getCryptoMarketSnapshot(marketTick));

  useEffect(() => {
    let active = true;
    loadTenantCryptoMarket(tenantId, marketTick)
      .then(snap => { if (active) setCryptoMarket(snap); })
      .catch(() => {});
    loadOrSyncTenantWeather(tenantId)
      .then(w => { if (active && w) setTenantWeather(w); })
      .catch(() => {});
    computeTenantEconomyHealth(tenantId)
      .then(ec => { if (active) setEconomyHealth(ec); })
      .catch(() => {});
    return () => { active = false; };
  }, [tenantId, marketTick]);

  useEffect(() => {
    let active = true;
    if (!userData?.uid) return;
    if ((userData as any)?.ranch_unlocked) {
      setHasActiveRanch(true);
      return;
    }
    Promise.all([
      supabase.from('users').select('ranch_unlocked').eq('id', userData.uid).maybeSingle(),
      supabase.from('ranches').select('student_id').eq('student_id', userData.uid).maybeSingle(),
      supabase.from('ranch_items').select('id').eq('student_id', userData.uid).limit(1),
      supabase.from('pets').select('id').eq('student_id', userData.uid).limit(1),
    ])
      .then(([uR, rR, riR, pR]) => {
        if (!active) return;
        const unlocked =
          Boolean((uR.data as any)?.ranch_unlocked) ||
          Boolean(rR.data) ||
          ((riR.data || []).length > 0) ||
          ((pR.data || []).length > 0);
        setHasActiveRanch(unlocked);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [userData?.uid, (userData as any)?.ranch_unlocked]);

  useEffect(() => {
    if (!hasActiveRanch && subTab === 'agro') {
      setSubTab('overview');
    }
  }, [hasActiveRanch, subTab]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadBankAccount(userData.uid, tenantId)
      .then(async acc => {
        if (!active) return;
        if (acc.cardRequest && !acc.cardRequest.deliveryMailSent) {
          const updated = await checkAndDeliverReadyBankCard(userData.uid, tenantId).catch(() => acc);
          if (active && updated) {
            setAccount(updated);
            return;
          }
        }
        setAccount(acc);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userData.uid, tenantId]);

  const totalInvestedValue = useMemo(() => {
    if (!account) return 0;
    return (account.investments || []).reduce(
      (sum, inv) => sum + calculateInvestmentCurrentValue(inv, allMarketFunds),
      0
    );
  }, [account, allMarketFunds]);

  const totalBankPatrimony = useMemo(() => {
    if (!account) return 0;
    return getBankAccountTotalValue(account, totalInvestedValue);
  }, [account, totalInvestedValue]);

  const currentTier = useMemo(() => getBankTierByTotal(totalBankPatrimony), [totalBankPatrimony]);
  const nextTier = useMemo(() => getNextBankTier(currentTier.id), [currentTier.id]);
  const cryptoUnlocked = isCryptoUnlockedForTier(currentTier);

  // Envia oferta de Cartão para o Correio do aluno quando ele atingir os requisitos pela primeira vez
  useEffect(() => {
    if (!account || !tenantId || !userData?.uid) return;
    if (account.card || account.cardOfferSent) return;
    const elig = evaluateBankCardEligibility(account, userData.xp || 0, userData.classId);
    if (!elig.eligible) return;

    const updated = { ...account, cardOfferSent: true };
    setAccount(updated);
    saveBankAccount(updated).catch(() => {});
    sendMailboxMessage({
      tenantId,
      senderType: 'bank',
      senderName: 'Banco Central Math Mastery',
      targetType: 'user',
      targetValue: userData.uid,
      dedupeKey: `bank_card_offer_${userData.uid}`,
      title: '💳 Seu Cartão Math Mastery está disponível!',
      body: `Parabéns! Pela sua boa movimentação e reserva no Banco (${totalBankPatrimony.toLocaleString('pt-BR')} moedas), você já pode emitir seu Cartão de Débito e Crédito (${currentTier.cardTitle}) com validade de 6 meses!\n\nAcesse a aba Banco → Meu Cartão & Faturas para definir a senha do seu cartão e começar a comprar na Loja e no Bazar no Débito ou Crédito parcelado!`,
    }).catch(() => {});
  }, [account, tenantId, userData?.uid, userData?.xp, userData?.classId, totalBankPatrimony, currentTier.cardTitle]);

  // Avisa no Correio quando a fatura do cartão fechar e informa a melhor data de pagamento/compra
  useEffect(() => {
    if (!account?.card || !tenantId || !userData?.uid) return;
    const summary = getCardMonthSummary(account.card);
    if (summary.openAmount <= 0) return;
    const billing = getCardBillingStatus(account.card);
    if (!billing.isClosed) return;

    sendMailboxMessage({
      tenantId,
      senderType: 'bank',
      senderName: 'Banco Central Math Mastery',
      targetType: 'user',
      targetValue: userData.uid,
      dedupeKey: `bank_invoice_closed_${userData.uid}_${summary.month}`,
      title: `📄 Fatura do Cartão Fechada (${summary.month})`,
      body: `Sua fatura do cartão referente a ${summary.month} fechou no valor de ${summary.openAmount.toLocaleString('pt-BR')} moedas.\n\n• Vencimento ideal para pagamento: até o dia ${String(billing.dueDay).padStart(2, '0')}\n• Melhor data de compra: a partir do dia ${String(billing.bestPurchaseDay).padStart(2, '0')} (compras após o fechamento entram só na fatura do próximo mês!)\n\nAcesse Banco → Meu Cartão & Faturas para realizar o pagamento.`,
    }).catch(() => {});

    const overdue = getCardOverdueInfo(account.card);
    if (overdue.isCreditBlocked) {
      sendMailboxMessage({
        tenantId,
        senderType: 'bank',
        senderName: 'Banco Central Math Mastery',
        targetType: 'user',
        targetValue: userData.uid,
        dedupeKey: `bank_invoice_overdue_${userData.uid}_${summary.month}`,
        title: `⚠️ Fatura Vencida — Crédito Bloqueado (${summary.month})`,
        body: `Identificamos que a sua fatura venceu no dia ${String(billing.dueDay).padStart(2, '0')} e ainda está em aberto.\n\n• Valor vencido: ${overdue.overdueAmount.toLocaleString('pt-BR')} moedas\n• Multa por atraso (+5%): +${overdue.lateFee.toLocaleString('pt-BR')} moedas\n• Total para quitação: ${(overdue.overdueAmount + overdue.lateFee).toLocaleString('pt-BR')} moedas\n\nEnquanto a fatura não for paga, novas compras no Crédito ficam bloqueadas (o Débito continua funcionando normalmente). Acesse Banco → Meu Cartão & Faturas para regularizar.`,
      }).catch(() => {});
    }
  }, [account?.card, tenantId, userData?.uid]);

  const handleBuyCrypto = async () => {
    const val = Number(cryptoBuyCoins);
    if (!val || val <= 0) {
      setToast({ type: 'err', text: 'Informe um valor válido em moedas para comprar MTC.' });
      return;
    }
    setBusy(true);
    setToast(null);
    try {
      const res = await buyCryptoMtc(userData.uid, tenantId, val, cryptoMarket.currentPrice);
      if (res.ok && res.account) {
        setAccount(res.account);
        setCryptoBuyCoins('');
        setToast({ type: 'ok', text: res.message });
        loadTenantCryptoMarket(tenantId, Date.now()).then(setCryptoMarket).catch(() => {});
      } else {
        setToast({ type: 'err', text: res.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSellCrypto = async () => {
    const val = Number(cryptoSellMtc);
    if (!val || val <= 0) {
      setToast({ type: 'err', text: 'Informe uma quantidade válida de MTC para vender.' });
      return;
    }
    setBusy(true);
    setToast(null);
    try {
      const res = await sellCryptoMtc(userData.uid, tenantId, val, cryptoMarket.currentPrice);
      if (res.ok && res.account) {
        setAccount(res.account);
        setCryptoSellMtc('');
        setToast({ type: 'ok', text: res.message });
        loadTenantCryptoMarket(tenantId, Date.now()).then(setCryptoMarket).catch(() => {});
      } else {
        setToast({ type: 'err', text: res.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const finishMiningBlock = async (solvedMathBonus: boolean, finalNonce: number) => {
    const rawHex = Array.from({ length: 12 }, (_, i) => ((finalNonce * (i + 7) * 2654435761) >>> 0).toString(16).padStart(2, '0')).join('').slice(0, 16);
    const validHash = `000${rawHex}`;
    setMiningHashPreview(validHash);
    setMiningActive(false);
    setMiningProgress(0);
    setMathChallenge(null);
    setMathInput('');
    setBusy(true);
    try {
      const res = await claimMinedCryptoBlock(userData.uid, tenantId, finalNonce, validHash, solvedMathBonus);
      if (res.ok && res.account) {
        setAccount(res.account);
        setToast({ type: 'ok', text: res.message });
        loadTenantCryptoMarket(tenantId, Date.now()).then(setCryptoMarket).catch(() => {});
      } else {
        setToast({ type: 'err', text: res.message });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleStartMining = () => {
    if (miningActive || busy) return;
    const a = 4 + Math.floor(Math.random() * 9);
    const b = 3 + Math.floor(Math.random() * 9);
    const c = 5 + Math.floor(Math.random() * 15);
    setMathChallenge({ q: `${a} × ${b} + ${c}`, ans: a * b + c });
    setMathInput('');
    setMiningActive(true);
    setMiningProgress(0);
  };

  useEffect(() => {
    if (!miningActive) return;
    let pct = 0;
    let nonce = Math.floor(1000 + Math.random() * 8000);
    const iv = window.setInterval(() => {
      pct += 10;
      nonce += 137;
      setMiningProgress(pct);
      setMiningNonce(nonce);
      setMiningHashPreview(`0x${((nonce * 2654435761) >>> 0).toString(16).padStart(8, '0')}...`);
      if (pct >= 100) {
        window.clearInterval(iv);
        finishMiningBlock(false, nonce);
      }
    }, 520);
    return () => window.clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [miningActive]);

  const handleCreatePin = async () => {
    setPinError('');
    if (!/^\d{4,6}$/.test(pinInput.trim())) {
      setPinError('A senha deve ter de 4 a 6 números.');
      return;
    }
    if (pinInput.trim() !== pinConfirm.trim()) {
      setPinError('As senhas não coincidem.');
      return;
    }
    setBusy(true);
    const updated = await setOrResetBankPin(userData.uid, tenantId, pinInput.trim());
    setAccount(updated);
    setUnlocked(true);
    setPinInput('');
    setPinConfirm('');
    setBusy(false);
  };

  const handleUnlock = async () => {
    if (!account?.pinHash) return;
    setPinError('');
    const h = await hashBankPin(pinInput.trim());
    if (h === account.pinHash) {
      setUnlocked(true);
      setPinInput('');
    } else {
      setPinError('Senha incorreta. Tente novamente ou use "Esqueci minha senha".');
    }
  };

  const handleResetPin = async () => {
    setPinError('');
    const v = resetVerifyText.trim().toLowerCase();
    const matchesEmail = userData.email && v === userData.email.trim().toLowerCase();
    const matchesName = userData.name && v === userData.name.trim().toLowerCase();
    if (!matchesEmail && !matchesName) {
      setPinError('Digite seu e-mail ou nome completo exatamente como cadastrado para confirmar sua identidade.');
      return;
    }
    if (!/^\d{4,6}$/.test(pinInput.trim())) {
      setPinError('A nova senha deve ter de 4 a 6 números.');
      return;
    }
    setBusy(true);
    const updated = await setOrResetBankPin(userData.uid, tenantId, pinInput.trim());
    setAccount(updated);
    setUnlocked(true);
    setResetMode(false);
    setPinInput('');
    setResetVerifyText('');
    setBusy(false);
    setToast({ type: 'ok', text: 'Senha do banco redefinida com sucesso!' });
  };

  const handleDeposit = async () => {
    const val = Number(depositAmt);
    if (!val || val <= 0) return;
    setBusy(true);
    setToast(null);
    const res = await depositToBank(userData.uid, tenantId, val);
    setBusy(false);
    if (res.ok && res.account) {
      setAccount(res.account);
      setDepositAmt('');
      if (typeof res.newWalletCoins === 'number') onWalletUpdated?.(res.newWalletCoins);
      setToast({ type: 'ok', text: res.message });
    } else {
      setToast({ type: 'err', text: res.message });
    }
  };

  const handleWithdraw = async () => {
    const val = Number(withdrawAmt);
    if (!val || val <= 0) return;
    setBusy(true);
    setToast(null);
    const res = await withdrawFromBank(userData.uid, tenantId, val);
    setBusy(false);
    if (res.ok && res.account) {
      setAccount(res.account);
      setWithdrawAmt('');
      if (typeof res.newWalletCoins === 'number') onWalletUpdated?.(res.newWalletCoins);
      setToast({ type: 'ok', text: res.message });
    } else {
      setToast({ type: 'err', text: res.message });
    }
  };

  const handleInvest = async (fund: MarketFundSnapshot) => {
    const val = Number(investAmts[fund.id] || 0);
    if (!val || val <= 0) return;
    setBusy(true);
    setToast(null);
    const res = await investInFund(userData.uid, tenantId, fund, val);
    setBusy(false);
    if (res.ok && res.account) {
      setAccount(res.account);
      setInvestAmts(prev => ({ ...prev, [fund.id]: '' }));
      setToast({ type: 'ok', text: res.message });
    } else {
      setToast({ type: 'err', text: res.message });
    }
  };

  const handleRedeem = async (investmentId: string) => {
    setBusy(true);
    setToast(null);
    const res = await redeemFromFund(userData.uid, tenantId, investmentId, allMarketFunds);
    setBusy(false);
    if (res.ok && res.account) {
      setAccount(res.account);
      setToast({ type: 'ok', text: res.message });
    } else {
      setToast({ type: 'err', text: res.message });
    }
  };

  if (loading) {
    return (
      <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        Conectando ao Banco Central Math Mastery...
      </div>
    );
  }

  // TELA DE BLOQUEIO / CRIAÇÃO DE SENHA DO BANCO
  if (!unlocked && account) {
    const needsSetup = !account.pinHash;

    return (
      <div style={{ animation: 'fadeIn 0.3s ease-out', maxWidth: '520px', margin: '1rem auto' }}>
        <div
          className="glass-panel"
          style={{
            padding: '2rem',
            border: '1px solid rgba(16, 185, 129, 0.45)',
            background: 'linear-gradient(165deg, rgba(6, 78, 59, 0.35), rgba(15, 23, 42, 0.9))',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '1.1rem',
            textAlign: 'center',
          }}
        >
          <BankEmblemArt />
          <div>
            <h2 style={{ margin: 0, color: '#fbbf24', fontSize: '1.45rem' }}>
              Banco Central Math Mastery
            </h2>
            <p style={{ margin: '0.35rem 0 0 0', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              {needsSetup
                ? 'Bem-vindo ao seu cofre bancário! Crie uma senha numérica de 4 a 6 dígitos para proteger suas moedas e investimentos.'
                : resetMode
                ? 'Confirme seu e-mail ou nome completo para cadastrar uma nova senha bancária.'
                : 'Digite sua senha bancária para acessar sua conta, cartões e investimentos.'}
            </p>
          </div>

          {account.balance > 0 && (
            <div style={{ padding: '0.55rem 1rem', borderRadius: '999px', background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.35)', fontSize: '0.84rem', color: '#fde68a' }}>
              Saldo protegido no cofre: <strong>{account.balance.toLocaleString('pt-BR')} moedas</strong>
            </div>
          )}

          {resetMode && (
            <input
              type="text"
              value={resetVerifyText}
              onChange={e => setResetVerifyText(e.target.value)}
              placeholder="Seu e-mail ou nome completo cadastrado"
              style={{ width: '100%', padding: '0.7rem 0.9rem', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.35)', color: 'white' }}
            />
          )}

          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={e => setPinInput(e.target.value.replace(/\D/g, ''))}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                if (needsSetup) handleCreatePin();
                else if (resetMode) handleResetPin();
                else handleUnlock();
              }
            }}
            placeholder={needsSetup || resetMode ? 'Nova senha (4 a 6 números)' : 'Senha do Banco'}
            style={{ width: '100%', padding: '0.75rem 0.9rem', borderRadius: '10px', border: '1px solid rgba(16,185,129,0.45)', background: 'rgba(0,0,0,0.4)', color: 'white', textAlign: 'center', fontSize: '1.15rem', letterSpacing: '0.35em' }}
          />

          {needsSetup && (
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinConfirm}
              onChange={e => setPinConfirm(e.target.value.replace(/\D/g, ''))}
              placeholder="Confirmar senha"
              style={{ width: '100%', padding: '0.75rem 0.9rem', borderRadius: '10px', border: '1px solid rgba(16,185,129,0.45)', background: 'rgba(0,0,0,0.4)', color: 'white', textAlign: 'center', fontSize: '1.15rem', letterSpacing: '0.35em' }}
            />
          )}

          {pinError && (
            <div style={{ color: '#fca5a5', fontSize: '0.84rem', background: 'rgba(239,68,68,0.14)', padding: '0.5rem 0.8rem', borderRadius: '8px', width: '100%' }}>
              {pinError}
            </div>
          )}

          {needsSetup ? (
            <button
              onClick={handleCreatePin}
              disabled={busy}
              className="login-btn"
              style={{ width: '100%', padding: '0.8rem', background: 'linear-gradient(135deg, #10b981, #047857)', color: '#fff', fontWeight: 'bold', border: 'none', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.45rem' }}
            >
              <ShieldCheck size={18} /> Criar Senha e Abrir Conta
            </button>
          ) : resetMode ? (
            <div style={{ display: 'flex', gap: '0.5rem', width: '100%' }}>
              <button
                onClick={() => { setResetMode(false); setPinError(''); setPinInput(''); }}
                className="login-btn"
                style={{ flex: 1, padding: '0.75rem', background: 'transparent', border: '1px solid var(--border-glass)' }}
              >
                Cancelar
              </button>
              <button
                onClick={handleResetPin}
                disabled={busy}
                className="login-btn"
                style={{ flex: 2, padding: '0.75rem', background: '#eab308', color: '#000', fontWeight: 'bold', border: 'none' }}
              >
                Redefinir Senha
              </button>
            </div>
          ) : (
            <>
              <button
                onClick={handleUnlock}
                className="login-btn"
                style={{ width: '100%', padding: '0.8rem', background: 'linear-gradient(135deg, #10b981, #047857)', color: '#fff', fontWeight: 'bold', border: 'none', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.45rem' }}
              >
                <Unlock size={18} /> Acessar Minha Conta
              </button>

              <button
                type="button"
                onClick={() => { setResetMode(true); setPinError(''); setPinInput(''); }}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <KeyRound size={14} /> Esqueci minha senha / Redefinir senha
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (!account) return null;

  const mask = (v: number) => (hideBalances ? '••••' : v.toLocaleString('pt-BR'));

  return (
    <div style={{ animation: 'fadeIn 0.3s ease-out', display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      {/* Cabeçalho Institucional do Banco */}
      <div
        className="glass-panel"
        style={{
          padding: '1.25rem 1.5rem',
          border: '1px solid rgba(16, 185, 129, 0.45)',
          background: 'linear-gradient(135deg, rgba(6, 78, 59, 0.42), rgba(15, 23, 42, 0.85))',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <BankEmblemArt />
          <div>
            <h2 style={{ margin: 0, fontSize: '1.4rem', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              Banco Central Math Mastery
            </h2>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.86rem', color: '#a7f3d0', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span>Conta: <strong>{account.accountNumber}</strong> • Titular: <strong>{userData.name}</strong></span>
              <span style={{ padding: '0.15rem 0.55rem', borderRadius: '999px', background: currentTier.badgeBg, border: `1px solid ${currentTier.borderColor}`, color: currentTier.accentColor, fontSize: '0.75rem', fontWeight: 700 }}>
                {currentTier.accountName}
              </span>
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <button
            onClick={() => setHideBalances(v => !v)}
            className="login-btn"
            style={{ padding: '0.5rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem', border: '1px solid var(--border-glass)' }}
          >
            {hideBalances ? <Eye size={15} /> : <EyeOff size={15} />}
            {hideBalances ? 'Mostrar Saldos' : 'Ocultar Saldos'}
          </button>
          <button
            onClick={() => setUnlocked(false)}
            className="login-btn"
            style={{ padding: '0.5rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.35rem', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5' }}
          >
            <Lock size={15} /> Trancar Cofre
          </button>
        </div>
      </div>

      {toast && (
        <div style={{ padding: '0.75rem 1rem', borderRadius: '10px', background: toast.type === 'ok' ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.16)', border: `1px solid ${toast.type === 'ok' ? '#10b981' : '#ef4444'}`, color: toast.type === 'ok' ? '#6ee7b7' : '#fca5a5', fontSize: '0.88rem' }}>
          {toast.text}
        </div>
      )}

      {/* Navegação Interna do Banco */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {[
          { key: 'overview', label: 'Conta & Operações', icon: <Landmark size={16} /> },
          { key: 'invest', label: `Investimentos (${account.investments.filter(i => i.fundId !== 'agro_graos' && i.fundId !== 'coop_pecuaria').length})`, icon: <TrendingUp size={16} /> },
          ...(hasActiveRanch
            ? [{ key: 'agro', label: `Bolsa Agro (${account.investments.filter(i => i.fundId === 'agro_graos' || i.fundId === 'coop_pecuaria').length})`, icon: <Sprout size={16} /> }]
            : []),
          { key: 'crypto', label: cryptoUnlocked ? 'Cripto MathCoin (MTC)' : 'Cripto (Conta Prime+)', icon: cryptoUnlocked ? <Cpu size={16} /> : <Lock size={16} /> },
          { key: 'card', label: 'Meu Cartão & Faturas', icon: <CreditCard size={16} /> },
          { key: 'statement', label: 'Extrato Bancário', icon: <History size={16} /> },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setSubTab(t.key as any)}
            className="login-btn"
            style={{
              padding: '0.6rem 1.05rem',
              borderRadius: '10px',
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              background: subTab === t.key ? '#10b981' : 'var(--bg-card)',
              color: subTab === t.key ? '#022c22' : 'var(--text-primary)',
              fontWeight: subTab === t.key ? 'bold' : 'normal',
              border: subTab === t.key ? 'none' : '1px solid var(--border-glass)',
            }}
          >
            {t.icon} {t.label}
          </button>
        ))}
        <button
          onClick={() => setShowTiersModal(true)}
          className="login-btn"
          style={{
            padding: '0.6rem 1.05rem',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            background: currentTier.badgeBg,
            color: currentTier.accentColor,
            fontWeight: 700,
            border: `1px solid ${currentTier.borderColor}`,
          }}
        >
          <CreditCard size={16} /> Cartões & Benefícios
        </button>
      </div>

      {/* ABA 1: CONTA & OPERAÇÕES */}
      {subTab === 'overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem' }}>
          {/* Cartão Virtual Dinâmico por Nível + Resumo */}
          <div
            style={{
              padding: '1.35rem',
              borderRadius: '16px',
              background: currentTier.gradient,
              border: `1px solid ${currentTier.borderColor}`,
              boxShadow: '0 12px 28px rgba(0,0,0,0.45)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '0.95rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <div>
                <div style={{ fontSize: '0.74rem', letterSpacing: '0.15em', color: currentTier.accentColor, fontWeight: 'bold' }}>
                  {currentTier.cardTitle}
                </div>
                <div style={{ fontSize: '0.72rem', color: currentTier.labelColor, marginTop: '2px' }}>
                  {currentTier.accountName} • Patrimônio: {mask(totalBankPatrimony)}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <div style={{ width: '28px', height: '20px', borderRadius: '4px', background: 'linear-gradient(135deg, #fde68a, #ca8a04)', border: '1px solid rgba(255,255,255,0.35)' }} title="Chip do Cartão" />
                <Building2 size={20} color={currentTier.accentColor} />
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.78rem', color: currentTier.labelColor }}>Saldo Disponível no Banco</div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: currentTier.accentColor, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Coins size={24} /> {mask(account.balance)}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', paddingTop: '0.6rem', borderTop: '1px solid rgba(255,255,255,0.12)' }}>
              <div>
                <div style={{ fontSize: '0.74rem', color: currentTier.labelColor }}>Total Investido</div>
                <div style={{ fontWeight: 'bold', fontSize: '1.05rem', color: '#6ee7b7' }}>{mask(totalInvestedValue)}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: currentTier.labelColor }}>Carteira (Mochila)</div>
                <div style={{ fontWeight: 'bold', fontSize: '1.05rem', color: '#ffffff' }}>{mask(userData.coins || 0)}</div>
              </div>
            </div>

            {nextTier ? (
              <div style={{ paddingTop: '0.45rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: currentTier.labelColor, marginBottom: '4px' }}>
                  <span>Próximo nível: <strong style={{ color: nextTier.accentColor }}>{nextTier.accountName}</strong></span>
                  <span>Faltam {Math.max(0, nextTier.minTotal - totalBankPatrimony).toLocaleString('pt-BR')}</span>
                </div>
                <div style={{ height: '6px', borderRadius: '999px', background: 'rgba(0,0,0,0.35)', overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.min(100, Math.max(4, ((totalBankPatrimony - currentTier.minTotal) / Math.max(1, nextTier.minTotal - currentTier.minTotal)) * 100))}%`,
                      background: currentTier.accentColor,
                      borderRadius: '999px',
                      transition: 'width 0.35s ease',
                    }}
                  />
                </div>
              </div>
            ) : (
              <div style={{ fontSize: '0.73rem', color: currentTier.accentColor, fontWeight: 700, paddingTop: '0.35rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                ★ Nível Máximo Private Black desbloqueado!
              </div>
            )}
          </div>

          {/* Depositar */}
          <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#4ade80', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <ArrowDownLeft size={19} /> Depositar no Banco
            </h3>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Transfira moedas da sua carteira ({(userData.coins || 0).toLocaleString('pt-BR')} disponíveis) para o banco. Taxa ({currentTier.accountName}):{' '}
              <strong>{currentTier.depositFeeRate === 0 ? 'ISENTO (0%)' : `${(currentTier.depositFeeRate * 100).toFixed(1).replace(/\.0$/, '')}%`}</strong>.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="number"
                min={1}
                value={depositAmt}
                onChange={e => setDepositAmt(e.target.value)}
                placeholder="Quantidade de moedas"
                style={{ flex: 1, padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white' }}
              />
              <button
                onClick={handleDeposit}
                disabled={busy}
                className="login-btn"
                style={{ padding: '0.6rem 1.1rem', background: '#10b981', color: '#022c22', fontWeight: 'bold', border: 'none' }}
              >
                Depositar
              </button>
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              Manutenção semanal ({currentTier.accountName}):{' '}
              <strong>{currentTier.maintenanceFeeRate === 0 ? 'ISENTO (0%)' : `${(currentTier.maintenanceFeeRate * 100).toFixed(2).replace(/\.?0+$/, '')}%`}</strong>
              {currentTier.investProfitBonusRate > 0 ? ` • Bônus lucro investimentos: +${(currentTier.investProfitBonusRate * 100).toFixed(0)}%` : ''}.
            </div>
          </div>

          {/* Sacar */}
          <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <ArrowUpRight size={19} /> Sacar para Carteira
            </h3>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Retire moedas do banco para usar na Loja/Forja/Bazar. Taxa de saque ({currentTier.accountName}):{' '}
              <strong>{(currentTier.withdrawFeeRate * 100).toFixed(1).replace(/\.0$/, '')}%</strong>.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="number"
                min={1}
                value={withdrawAmt}
                onChange={e => setWithdrawAmt(e.target.value)}
                placeholder="Quantidade para saque"
                style={{ flex: 1, padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white' }}
              />
              <button
                onClick={handleWithdraw}
                disabled={busy}
                className="login-btn"
                style={{ padding: '0.6rem 1.1rem', background: '#eab308', color: '#000', fontWeight: 'bold', border: 'none' }}
              >
                Sacar
              </button>
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <Wallet size={13} /> Crédito imediato na sua carteira.
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: INVESTIMENTOS */}
      {subTab === 'invest' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Saldo em conta para aplicar: <strong style={{ color: '#fbbf24' }}>{account.balance.toLocaleString('pt-BR')} moedas</strong>
            </div>
            <button
              onClick={() => setMarketTick(Date.now())}
              className="login-btn"
              style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.35rem', border: '1px solid var(--border-glass)' }}
            >
              <RefreshCw size={14} /> Atualizar Pregão
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(275px, 1fr))', gap: '1rem' }}>
            {market.map(fund => (
              <div key={fund.id} className="glass-panel" style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', border: `1px solid ${fund.color}44` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 'bold', fontSize: '1.05rem', color: fund.color }}>{fund.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{fund.riskLabel}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontWeight: 'bold', fontSize: '0.84rem', color: fund.changePct >= 0 ? '#4ade80' : '#f87171' }}>
                    {fund.changePct >= 0 ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
                    {fund.changePct >= 0 ? `+${fund.changePct}%` : `${fund.changePct}%`}
                  </div>
                </div>

                <MarketSparkline data={fund.history} color={fund.color} />

                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  {fund.description}
                </p>

                <div style={{ display: 'flex', gap: '0.45rem', marginTop: 'auto' }}>
                  <input
                    type="number"
                    min={1}
                    value={investAmts[fund.id] || ''}
                    onChange={e => setInvestAmts(prev => ({ ...prev, [fund.id]: e.target.value }))}
                    placeholder="Valor"
                    style={{ flex: 1, padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white', fontSize: '0.85rem' }}
                  />
                  <button
                    onClick={() => handleInvest(fund)}
                    disabled={busy}
                    className="login-btn"
                    style={{ padding: '0.45rem 0.9rem', background: fund.color, color: '#000', fontWeight: 'bold', border: 'none', fontSize: '0.84rem' }}
                  >
                    Aplicar
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Minhas Aplicações Ativas */}
          <div className="glass-panel" style={{ padding: '1.15rem' }}>
            <h3 style={{ margin: '0 0 0.85rem 0', fontSize: '1.02rem', color: '#fbbf24' }}>Minhas Aplicações Ativas</h3>
            {account.investments.filter(i => i.fundId !== 'agro_graos' && i.fundId !== 'coop_pecuaria').length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
                Você ainda não possui aplicações ativas nestes fundos. Escolha um fundo acima para investir!
              </p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.75rem' }}>
                {account.investments.filter(i => i.fundId !== 'agro_graos' && i.fundId !== 'coop_pecuaria').map(inv => {
                  const curr = calculateInvestmentCurrentValue(inv, allMarketFunds);
                  const diff = curr - inv.principal;
                  return (
                    <div key={inv.id} style={{ padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div style={{ fontWeight: 'bold', fontSize: '0.92rem' }}>{inv.fundName}</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        Aplicado: <strong>{inv.principal}</strong> • Atual: <strong style={{ color: '#fbbf24' }}>{curr}</strong>{' '}
                        <span style={{ color: diff >= 0 ? '#4ade80' : '#f87171' }}>
                          ({diff >= 0 ? `+${diff}` : diff})
                        </span>
                      </div>
                      <button
                        onClick={() => handleRedeem(inv.id)}
                        disabled={busy}
                        className="login-btn"
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', background: 'rgba(16,185,129,0.2)', border: '1px solid #10b981', color: '#6ee7b7', fontWeight: 'bold' }}
                      >
                        Resgatar para Conta
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 2.2: BOLSA AGRO (EXCLUSIVA PARA QUEM TEM RANCHO ATIVO) */}
      {subTab === 'agro' && hasActiveRanch && (() => {
        const weatherDesc = tenantWeather ? describeWeather(tenantWeather, seasonInfo, marketTick) : null;
        const agroInvestments = account.investments.filter(i => i.fundId === 'agro_graos' || i.fundId === 'coop_pecuaria');
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            {/* Cabeçalho Econômico & Climático da Bolsa Agro */}
            <div className="glass-panel" style={{ padding: '1rem 1.2rem', border: '1px solid rgba(34,197,94,0.35)', background: 'linear-gradient(135deg, rgba(6,78,59,0.28), rgba(15,23,42,0.85))', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontWeight: 800, fontSize: '1.05rem', color: '#86efac', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Sprout size={18} /> Bolsa Agrícola & Cooperativa Pecuária (Exclusivo Rancho Ativo)
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <span>Saldo em conta: <strong style={{ color: '#fbbf24' }}>{account.balance.toLocaleString('pt-BR')} moedas</strong></span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fde68a' }}>
                    <Sun size={13} /> {seasonInfo.emoji} {seasonInfo.name}
                  </span>
                  {weatherDesc && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#7dd3fc' }}>
                      <CloudRain size={13} /> {weatherDesc.emoji} {weatherDesc.label}
                    </span>
                  )}
                  {economyHealth && (
                    <span style={{ color: economyHealth.score >= 60 ? '#4ade80' : economyHealth.score < 35 ? '#fca5a5' : '#fde047', fontWeight: 700 }}>
                      {economyHealth.emoji} {economyHealth.label} ({economyHealth.score}/100)
                    </span>
                  )}
                </div>
              </div>
              <button
                onClick={() => setMarketTick(Date.now())}
                className="login-btn"
                style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.35rem', border: '1px solid rgba(34,197,94,0.45)' }}
              >
                <RefreshCw size={14} /> Atualizar Cotações Agro
              </button>
            </div>

            {/* Fundos Agro com Gráficos Completos */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1rem' }}>
              {agroMarket.map(fund => (
                <div key={fund.id} className="glass-panel" style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.8rem', border: `1px solid ${fund.color}55` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                    <div>
                      <div style={{ fontWeight: 'bold', fontSize: '1.08rem', color: fund.color }}>{fund.name}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{fund.riskLabel}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontWeight: 'bold', fontSize: '0.9rem', color: fund.changePct >= 0 ? '#4ade80' : '#f87171' }}>
                      {fund.changePct >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                      {fund.changePct >= 0 ? `+${fund.changePct}%` : `${fund.changePct}%`}
                    </div>
                  </div>

                  <AgroDetailedChart fund={fund} />

                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {fund.description}
                  </p>

                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    {[100, 500].map(v => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setInvestAmts(prev => ({ ...prev, [fund.id]: String(Math.min(account.balance, v)) }))}
                        style={{ padding: '0.22rem 0.5rem', borderRadius: 6, border: '1px solid var(--border-glass)', background: 'rgba(255,255,255,0.05)', color: '#cbd5e1', fontSize: '0.72rem', cursor: 'pointer' }}
                      >
                        {v}m
                      </button>
                    ))}
                    {[0.25, 0.5].map(pct => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setInvestAmts(prev => ({ ...prev, [fund.id]: String(Math.max(1, Math.floor(account.balance * pct))) }))}
                        style={{ padding: '0.22rem 0.5rem', borderRadius: 6, border: '1px solid var(--border-glass)', background: 'rgba(255,255,255,0.05)', color: '#cbd5e1', fontSize: '0.72rem', cursor: 'pointer' }}
                      >
                        {Math.round(pct * 100)}% saldo
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'flex', gap: '0.45rem', marginTop: 'auto' }}>
                    <input
                      type="number"
                      min={1}
                      value={investAmts[fund.id] || ''}
                      onChange={e => setInvestAmts(prev => ({ ...prev, [fund.id]: e.target.value }))}
                      placeholder="Valor em moedas"
                      style={{ flex: 1, padding: '0.48rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.32)', color: 'white', fontSize: '0.86rem' }}
                    />
                    <button
                      onClick={() => handleInvest(fund)}
                      disabled={busy}
                      className="login-btn"
                      style={{ padding: '0.48rem 1rem', background: fund.color, color: '#000', fontWeight: 'bold', border: 'none', fontSize: '0.85rem' }}
                    >
                      Aplicar
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Minhas Aplicações Agro Ativas */}
            <div className="glass-panel" style={{ padding: '1.15rem' }}>
              <h3 style={{ margin: '0 0 0.85rem 0', fontSize: '1.02rem', color: '#86efac' }}>
                Minha Carteira Agro ({agroInvestments.length})
              </h3>
              {agroInvestments.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
                  Você ainda não possui aplicações nos fundos da Bolsa Agro. Escolha acima para começar!
                </p>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(275px, 1fr))', gap: '0.8rem' }}>
                  {agroInvestments.map(inv => {
                    const fundSnap = agroMarket.find(f => f.id === inv.fundId);
                    const baseCurr = calculateInvestmentCurrentValue(inv, agroMarket);
                    const rawDiff = baseCurr - inv.principal;
                    const tierBonus = rawDiff > 0 && currentTier.investProfitBonusRate > 0 ? Math.round(rawDiff * currentTier.investProfitBonusRate) : 0;
                    const totalResgate = baseCurr + tierBonus;
                    const netDiff = totalResgate - inv.principal;
                    const pctChange = inv.principal > 0 ? ((netDiff / inv.principal) * 100).toFixed(1) : '0.0';
                    return (
                      <div key={inv.id} style={{ padding: '0.9rem', borderRadius: '10px', border: '1px solid rgba(34,197,94,0.35)', background: 'rgba(0,0,0,0.28)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <strong style={{ fontSize: '0.92rem', color: '#f8fafc' }}>{inv.fundName}</strong>
                          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: netDiff >= 0 ? '#4ade80' : '#f87171' }}>
                            {netDiff >= 0 ? `+${pctChange}%` : `${pctChange}%`}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          Cota entrada: <b>{inv.entryIndex.toFixed(2)}</b> → Atual: <b>{(fundSnap?.currentIndex || inv.entryIndex).toFixed(2)}</b>
                        </div>
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          Aplicado: <strong>{inv.principal.toLocaleString('pt-BR')}</strong> • Resgate est.: <strong style={{ color: '#fbbf24' }}>{totalResgate.toLocaleString('pt-BR')}</strong>{' '}
                          <span style={{ color: netDiff >= 0 ? '#4ade80' : '#f87171' }}>
                            ({netDiff >= 0 ? `+${netDiff}` : netDiff})
                          </span>
                        </div>
                        {tierBonus > 0 && (
                          <div style={{ fontSize: '0.72rem', color: '#6ee7b7' }}>
                            ✨ Inclui bônus {currentTier.accountName}: +{tierBonus} moedas
                          </div>
                        )}
                        <button
                          onClick={() => handleRedeem(inv.id)}
                          disabled={busy}
                          className="login-btn"
                          style={{ padding: '0.42rem 0.78rem', fontSize: '0.8rem', background: 'rgba(16,185,129,0.22)', border: '1px solid #10b981', color: '#6ee7b7', fontWeight: 'bold', marginTop: 2 }}
                        >
                          Resgatar para Conta
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ABA 2.5: CRIPTO MATHCOIN (MTC) */}
      {subTab === 'crypto' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {!cryptoUnlocked ? (
            <div className="glass-panel" style={{ padding: '2rem', textAlign: 'center', border: '1px solid rgba(251,191,36,0.4)' }}>
              <Lock size={40} color="#fbbf24" style={{ marginBottom: '0.6rem' }} />
              <h3 style={{ margin: '0 0 0.5rem', color: '#fbbf24' }}>Exchange & Mineração MathCoin (MTC)</h3>
              <p style={{ margin: '0 auto 0.9rem', maxWidth: '540px', color: '#cbd5e1', fontSize: '0.9rem', lineHeight: 1.5 }}>
                O simulador educativo de criptomoeda (com gráficos de velas, taxas de rede e mineração Proof-of-Work) é desbloqueado a partir da <strong>Conta Prime • Cartão Ouro</strong> (150.000 moedas no banco).
              </p>
              <div style={{ display: 'inline-block', padding: '0.45rem 0.9rem', borderRadius: '999px', background: 'rgba(251,191,36,0.14)', border: '1px solid rgba(251,191,36,0.4)', color: '#fde68a', fontSize: '0.84rem', fontWeight: 700 }}>
                Seu patrimônio atual: {totalBankPatrimony.toLocaleString('pt-BR')} / 15.000 moedas
              </div>
            </div>
          ) : (
            <>
              {/* Cabeçalho da Carteira Cripto + Gráfico */}
              <div className="glass-panel" style={{ padding: '1.2rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: '1.15rem', color: '#38bdf8' }}>MathCoin (MTC) • Mercado Econômico da Escola</h3>
                      <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.55rem', borderRadius: '999px', background: 'rgba(56,189,248,0.15)', border: '1px solid rgba(56,189,248,0.4)', color: '#7dd3fc' }}>
                        Carteira: 0xMM...{account.accountNumber.slice(-4)}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
                      {cryptoMarket.difficultyLabel} • Máx: {cryptoMarket.high24.toFixed(2)} • Mín: {cryptoMarket.low24.toFixed(2)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#f8fafc' }}>{cryptoMarket.currentPrice.toFixed(2)} <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>moedas/MTC</span></div>
                      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: cryptoMarket.changePct >= 0 ? '#4ade80' : '#f87171' }}>
                        {cryptoMarket.changePct >= 0 ? `+${cryptoMarket.changePct}%` : `${cryptoMarket.changePct}%`} (último ciclo)
                      </div>
                    </div>
                    <button
                      onClick={() => setMarketTick(Date.now())}
                      className="login-btn"
                      style={{ padding: '0.45rem 0.65rem', border: '1px solid var(--border-glass)' }}
                      title="Atualizar cotação"
                    >
                      <RefreshCw size={15} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ fontSize: '0.86rem', color: '#e2e8f0' }}>
                    Seu saldo cripto: <strong style={{ color: '#38bdf8' }}>{hideBalances ? '••••' : (account.cryptoBalance || 0).toFixed(4)} MTC</strong>{' '}
                    <span style={{ color: '#94a3b8', fontSize: '0.78rem' }}>
                      (≈ {hideBalances ? '••••' : Math.round((account.cryptoBalance || 0) * cryptoMarket.currentPrice).toLocaleString('pt-BR')} moedas)
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <button
                      onClick={() => setCryptoChartMode('candles')}
                      className="login-btn"
                      style={{ padding: '0.3rem 0.7rem', fontSize: '0.76rem', background: cryptoChartMode === 'candles' ? '#38bdf8' : 'rgba(0,0,0,0.3)', color: cryptoChartMode === 'candles' ? '#082f49' : '#cbd5e1', border: 'none', fontWeight: 700 }}
                    >
                      Velas (Candles)
                    </button>
                    <button
                      onClick={() => setCryptoChartMode('line')}
                      className="login-btn"
                      style={{ padding: '0.3rem 0.7rem', fontSize: '0.76rem', background: cryptoChartMode === 'line' ? '#38bdf8' : 'rgba(0,0,0,0.3)', color: cryptoChartMode === 'line' ? '#082f49' : '#cbd5e1', border: 'none', fontWeight: 700 }}
                    >
                      Linha
                    </button>
                  </div>
                </div>

                <div style={{ background: 'rgba(2,6,23,0.65)', borderRadius: '12px', padding: '0.75rem', border: '1px solid rgba(56,189,248,0.2)' }}>
                  <CryptoCandlesChart candles={cryptoMarket.candles} history={cryptoMarket.history} mode={cryptoChartMode} />
                </div>

                {cryptoMarket.drivers && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center', justifyContent: 'space-between', padding: '0.55rem 0.85rem', borderRadius: '10px', background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.2)', fontSize: '0.76rem', color: '#cbd5e1' }}>
                    <span>📡 <strong>Último movimento:</strong> {cryptoMarket.drivers.lastReason}</span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', color: '#94a3b8' }}>
                      <span>Loja: <strong style={{ color: '#e2e8f0' }}>{cryptoMarket.drivers.storeVolume.toLocaleString('pt-BR')}</strong></span>
                      <span>Compras MTC: <strong style={{ color: '#4ade80' }}>{cryptoMarket.drivers.cryptoBuyVolume.toLocaleString('pt-BR')}</strong></span>
                      <span>Vendas MTC: <strong style={{ color: '#f87171' }}>{cryptoMarket.drivers.cryptoSellVolume.toLocaleString('pt-BR')}</strong></span>
                      <span>Blocos: <strong style={{ color: '#38bdf8' }}>{cryptoMarket.drivers.minedBlocks}</strong></span>
                    </div>
                  </div>
                )}
              </div>

              {/* Grid: Compra/Venda + Minerador Proof-of-Work */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
                {/* Comprar & Vender MTC */}
                <div className="glass-panel" style={{ padding: '1.2rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                  <h4 style={{ margin: 0, color: '#fbbf24', fontSize: '1rem' }}>💱 Negociar MathCoin (Exchange)</h4>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    Taxa de rede (Gas): <strong>{currentTier.id === 'black' ? '0.3%' : currentTier.id === 'prestige' ? '0.6%' : '1.0%'}</strong> ({currentTier.accountName}).
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.78rem', color: '#4ade80', fontWeight: 700 }}>Comprar MTC (usando saldo do banco)</label>
                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                      <input
                        type="number"
                        min={20}
                        value={cryptoBuyCoins}
                        onChange={e => setCryptoBuyCoins(e.target.value)}
                        placeholder="Moedas (mín. 20)"
                        style={{ flex: 1, padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white' }}
                      />
                      <button onClick={handleBuyCrypto} disabled={busy} className="login-btn" style={{ padding: '0.55rem 1rem', background: '#22c55e', color: '#052e16', fontWeight: 'bold', border: 'none' }}>
                        Comprar
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', paddingTop: '0.5rem', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label style={{ fontSize: '0.78rem', color: '#38bdf8', fontWeight: 700 }}>Vender MTC para moedas</label>
                      <div style={{ display: 'flex', gap: '0.25rem' }}>
                        {[0.25, 0.5, 1].map(pct => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setCryptoSellMtc(((account.cryptoBalance || 0) * pct).toFixed(4))}
                            style={{ padding: '0.12rem 0.4rem', borderRadius: '6px', background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.35)', color: '#7dd3fc', fontSize: '0.68rem', cursor: 'pointer' }}
                          >
                            {pct * 100}%
                          </button>
                        ))}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                      <input
                        type="number"
                        step="0.0001"
                        min={0}
                        value={cryptoSellMtc}
                        onChange={e => setCryptoSellMtc(e.target.value)}
                        placeholder="Quantidade de MTC"
                        style={{ flex: 1, padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white' }}
                      />
                      <button onClick={handleSellCrypto} disabled={busy} className="login-btn" style={{ padding: '0.55rem 1rem', background: '#38bdf8', color: '#082f49', fontWeight: 'bold', border: 'none' }}>
                        Vender
                      </button>
                    </div>
                  </div>
                </div>

                {/* Minerador Educativo Proof-of-Work */}
                <div className="glass-panel" style={{ padding: '1.2rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h4 style={{ margin: 0, color: '#a78bfa', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Cpu size={17} /> Mineração (Prova de Trabalho)
                    </h4>
                    <span style={{ fontSize: '0.72rem', color: '#c4b5fd', fontWeight: 700 }}>
                      Hoje: {(account.cryptoMinedToday?.date === new Date().toISOString().slice(0, 10) ? account.cryptoMinedToday.count : 0)}/{CRYPTO_DAILY_BLOCK_LIMIT}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    Encontre um hash válido começando com <code>000</code> testando Nonces para validar o próximo bloco. Bônus de poder ({currentTier.accountName}):{' '}
                    <strong>{currentTier.id === 'black' ? '+35%' : currentTier.id === 'prestige' ? '+18%' : '+0%'}</strong>.
                  </p>

                  {miningActive ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', padding: '0.75rem', borderRadius: '10px', background: 'rgba(139,92,246,0.12)', border: '1px solid rgba(139,92,246,0.35)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: '#ddd6fe' }}>
                        <span>Testando Nonce #{miningNonce}</span>
                        <span>{miningProgress}%</span>
                      </div>
                      <div style={{ height: '7px', borderRadius: '999px', background: 'rgba(0,0,0,0.4)', overflow: 'hidden' }}>
                        <div style={{ width: `${miningProgress}%`, height: '100%', background: '#a78bfa', transition: 'width 0.3s linear' }} />
                      </div>
                      <div style={{ fontFamily: 'monospace', fontSize: '0.74rem', color: '#94a3b8' }}>Hash atual: {miningHashPreview}</div>

                      {mathChallenge && (
                        <div style={{ marginTop: '0.25rem', paddingTop: '0.5rem', borderTop: '1px solid rgba(255,255,255,0.1)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          <div style={{ fontSize: '0.76rem', color: '#fde047', fontWeight: 700 }}>
                            🧮 Valide agora (+50% MTC): quanto é {mathChallenge.q}?
                          </div>
                          <div style={{ display: 'flex', gap: '0.4rem' }}>
                            <input
                              type="number"
                              value={mathInput}
                              onChange={e => setMathInput(e.target.value)}
                              placeholder="Resposta"
                              style={{ flex: 1, padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.35)', color: '#fff', fontSize: '0.82rem' }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (Number(mathInput) === mathChallenge.ans) {
                                  finishMiningBlock(true, miningNonce + 77);
                                } else {
                                  setToast({ type: 'err', text: 'Resposta incorreta — continue tentando ou aguarde a mineração!' });
                                }
                              }}
                              className="login-btn"
                              style={{ padding: '0.4rem 0.75rem', background: '#fbbf24', color: '#000', fontWeight: 800, border: 'none', fontSize: '0.78rem' }}
                            >
                              Validar +50%
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (() => {
                    const todayStr = new Date().toISOString().slice(0, 10);
                    const minedToday = account.cryptoMinedToday?.date === todayStr ? account.cryptoMinedToday.count : 0;
                    const limitReached = minedToday >= CRYPTO_DAILY_BLOCK_LIMIT;
                    return (
                      <button
                        type="button"
                        onClick={handleStartMining}
                        disabled={busy || limitReached}
                        className="login-btn"
                        style={{
                          padding: '0.7rem 1rem',
                          background: limitReached ? 'rgba(100,116,139,0.35)' : 'linear-gradient(135deg, #8b5cf6, #6d28d9)',
                          color: '#fff',
                          fontWeight: 800,
                          border: 'none',
                          borderRadius: '10px',
                          cursor: busy || limitReached ? 'not-allowed' : 'pointer',
                          opacity: busy ? 0.7 : 1,
                        }}
                      >
                        {busy
                          ? '⏳ Registrando bloco na blockchain...'
                          : limitReached
                          ? `Limite diário atingido (${CRYPTO_DAILY_BLOCK_LIMIT}/${CRYPTO_DAILY_BLOCK_LIMIT})`
                          : '⛏️ Iniciar Mineração de Bloco'}
                      </button>
                    );
                  })()}

                  {(account.cryptoBlocks || []).length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', maxHeight: '115px', overflowY: 'auto', marginTop: '0.2rem' }}>
                      {(account.cryptoBlocks || []).slice(0, 4).map(b => (
                        <div key={b.blockNumber} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', padding: '0.3rem 0.5rem', borderRadius: '6px', background: 'rgba(0,0,0,0.28)', color: '#cbd5e1' }}>
                          <span style={{ fontFamily: 'monospace' }}>#{b.blockNumber} • {b.hash.slice(0, 10)}...</span>
                          <strong style={{ color: '#4ade80' }}>+{b.rewardMtc.toFixed(4)} MTC</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ABA 4: MEU CARTÃO & FATURAS */}
      {subTab === 'card' && (() => {
        const isStaff = userData.role !== 'student' && !userData.studentViewActive;
        const elig = evaluateBankCardEligibility(account, userData.xp || 0, userData.classId);
        const card = account.card;
        const isExpired = card ? new Date(card.expiresAt).getTime() <= Date.now() : false;
        const creditLimit = getCreditLimitForTier(currentTier.id);
        const usedCredit = getCardUsedCredit(card);
        const availCredit = Math.max(0, creditLimit - usedCredit);
        const monthSummary = getCardMonthSummary(card);
        const futureInsts = (card?.installments || []).filter(i => !i.paid && i.dueMonth > monthSummary.month);

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {account.cardRequest && (!card || isExpired) ? (
              <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                {account.cardRequest.status === 'producing' && !account.cardRequest.deliveryMailSent ? (
                  <>
                    <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#fbbf24' }}>
                      🛠️ Cartão em Fabricação e Envio
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-primary)', lineHeight: 1.55 }}>
                      Seu pedido foi aprovado! Nosso banco está confeccionando o seu cartão físico com validade de 6 meses.
                      Assim que ficar pronto (prazo de <strong>1 dia</strong>), ele será entregue na sua <strong>Caixa de Mensagens (Correio)</strong> para você resgatar.
                    </p>
                    <div style={{ padding: '0.75rem 0.9rem', borderRadius: '10px', background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.3)', fontSize: '0.84rem', color: '#fde68a' }}>
                      📅 Previsão de entrega: <strong>{new Date(account.cardRequest.readyAt).toLocaleString('pt-BR')}</strong>
                    </div>
                    {isStaff && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            const updated = await checkAndDeliverReadyBankCard(userData.uid, tenantId, true);
                            if (updated) setAccount(updated);
                            setToast({ type: 'ok', text: '📦 Cartão entregue no seu Correio! Abra a Caixa de Mensagens para resgatar.' });
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="login-btn"
                        style={{ alignSelf: 'flex-start', padding: '0.5rem 0.95rem', background: 'rgba(56,189,248,0.18)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.45)', fontSize: '0.82rem', fontWeight: 700 }}
                      >
                        ⚡ Simular entrega imediata (Staff)
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#4ade80' }}>
                      📬 Seu Cartão Chegou no Correio!
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-primary)', lineHeight: 1.55 }}>
                      O Banco Central Math Mastery já enviou o seu cartão! Abra a <strong>Caixa de Mensagens (ícone de envelope no topo da tela)</strong> e clique em <strong>Resgatar Anexos</strong> para colocá-lo na sua mochila e ativá-lo aqui no Banco.
                    </p>
                  </>
                )}
              </div>
            ) : !card || isExpired ? (
              <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.1rem', color: currentTier.accentColor }}>
                  💳 {isExpired ? 'Renovar Cartão Expirado' : 'Solicitar Cartão de Débito & Crédito'}
                </h3>
                <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                  Após solicitar, o cartão leva <strong>1 dia</strong> para ser confeccionado e enviado para sua <strong>Caixa de Mensagens (Correio)</strong>. Ao resgatá-lo, ele entra na sua mochila e fica ativo para compras no <strong>Débito</strong> ou <strong>Crédito</strong>!
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', padding: '0.8rem', borderRadius: '10px', background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border-glass)', fontSize: '0.84rem' }}>
                  <div style={{ color: elig.bankUnlocked ? '#4ade80' : '#f87171' }}>
                    {elig.bankUnlocked ? '✓' : '✕'} Acesso ao Banco (Patente Bronze I+)
                  </div>
                  <div style={{ color: elig.totalInBank >= CARD_MIN_BANK_TOTAL ? '#4ade80' : '#fbbf24' }}>
                    {elig.totalInBank >= CARD_MIN_BANK_TOTAL ? '✓' : '•'} Reserva no Banco: {elig.totalInBank.toLocaleString('pt-BR')} / {CARD_MIN_BANK_TOTAL.toLocaleString('pt-BR')} moedas
                  </div>
                  <div style={{ color: elig.movements >= CARD_MIN_MOVEMENTS ? '#4ade80' : '#fbbf24' }}>
                    {elig.movements >= CARD_MIN_MOVEMENTS ? '✓' : '•'} Movimentações bancárias: {elig.movements} / {CARD_MIN_MOVEMENTS}
                  </div>
                </div>

                {(elig.eligible || isStaff) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                        Escolha a data de vencimento / fechamento da fatura:
                      </label>
                      <select
                        value={cardDueDay}
                        onChange={e => setCardDueDay(Number(e.target.value))}
                        style={{ maxWidth: '420px', width: '100%', padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'var(--text-primary)', fontSize: '0.84rem' }}
                      >
                        {CARD_BILLING_CYCLES.map(c => (
                          <option key={c.dueDay} value={c.dueDay}>{c.label}</option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        type="password"
                        maxLength={6}
                        value={cardPinInput}
                        onChange={e => setCardPinInput(e.target.value.replace(/\D/g, ''))}
                        placeholder="Senha do cartão (4 a 6 dígitos)"
                        style={{ width: '230px', padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setToast(null);
                          try {
                            const res = await requestBankCard(
                              userData.uid,
                              tenantId,
                              userData.name || 'Titular',
                              cardPinInput,
                              userData.xp || 0,
                              userData.classId,
                              isStaff,
                              cardDueDay
                            );
                            if (res.ok && res.account) {
                              setAccount(res.account);
                              setCardPinInput('');
                              setToast({ type: 'ok', text: res.message });
                            } else {
                              setToast({ type: 'err', text: res.message });
                            }
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="login-btn"
                        style={{ padding: '0.6rem 1.15rem', background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000)', border: 'none', fontWeight: 800 }}
                      >
                        {busy ? 'Solicitando...' : 'Solicitar Cartão (Entrega em 1 dia)'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(290px, 400px) 1fr', gap: '1.25rem', alignItems: 'start' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
                  <BankCard3D
                    tier={currentTier}
                    cardNumber={card.cardNumber}
                    holderName={userData.name || card.holderName}
                    expiryLabel={card.expiryLabel}
                    cvc={card.cvc}
                    revealDetails={!card.locked && revealCardDetails}
                  />

                  {!card.locked && (
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                      <button
                        type="button"
                        onClick={() => setRevealCardDetails(v => !v)}
                        className="login-btn"
                        style={{ padding: '0.35rem 0.85rem', fontSize: '0.78rem', background: 'var(--bg-card)', color: 'var(--text-primary)', border: '1px solid var(--border-glass)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                      >
                        {revealCardDetails ? <EyeOff size={14} /> : <Eye size={14} />}
                        {revealCardDetails ? 'Ocultar número e CVC' : 'Mostrar número e CVC'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(card.cardNumber);
                          } catch {
                            const ta = document.createElement('textarea');
                            ta.value = card.cardNumber;
                            ta.style.position = 'fixed';
                            ta.style.opacity = '0';
                            document.body.appendChild(ta);
                            ta.select();
                            document.execCommand('copy');
                            document.body.removeChild(ta);
                          }
                          setCopiedCardNumber(true);
                          setToast({ type: 'ok', text: 'Número do cartão copiado para a área de transferência!' });
                          setTimeout(() => setCopiedCardNumber(false), 2000);
                        }}
                        className="login-btn"
                        style={{
                          padding: '0.35rem 0.85rem',
                          fontSize: '0.78rem',
                          background: copiedCardNumber ? 'rgba(16, 185, 129, 0.2)' : 'rgba(56, 189, 248, 0.14)',
                          color: copiedCardNumber ? '#34d399' : '#38bdf8',
                          border: `1px solid ${copiedCardNumber ? 'rgba(16, 185, 129, 0.45)' : 'rgba(56, 189, 248, 0.4)'}`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          fontWeight: 700,
                        }}
                      >
                        {copiedCardNumber ? <Check size={14} /> : <Copy size={14} />}
                        {copiedCardNumber ? 'Copiado!' : 'Copiar número'}
                      </button>
                    </div>
                  )}
                </div>

                {card.locked ? (
                  <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', border: card.lockReason === 'too_many_attempts' ? '1px solid rgba(239, 68, 68, 0.5)' : '1px solid rgba(251, 191, 36, 0.45)' }}>
                    <h4 style={{ margin: 0, color: card.lockReason === 'too_many_attempts' ? '#f87171' : '#fbbf24', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <Lock size={18} /> {card.lockReason === 'too_many_attempts' ? 'Cartão Bloqueado por Segurança (5 Tentativas Incorretas)' : 'Cartão Bloqueado (Segurança dos Correios)'}
                    </h4>
                    <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      {card.lockReason === 'too_many_attempts'
                        ? 'Por segurança, seu cartão foi bloqueado após 5 tentativas incorretas de senha na Loja/Bazar. Digite a senha correta do cartão abaixo para desbloquear ou use a recuperação de senha.'
                        : 'Seu cartão acabou de chegar! Por segurança, digite a senha do cartão que você definiu na solicitação para desbloqueá-lo e liberar os dados e compras na Loja.'}
                    </p>
                    <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        type="password"
                        maxLength={6}
                        value={unlockPinInput}
                        onChange={e => setUnlockPinInput(e.target.value.replace(/\D/g, ''))}
                        placeholder="Digite a senha do cartão"
                        style={{ width: '210px', padding: '0.6rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setToast(null);
                          try {
                            const res = await unlockBankCard(userData.uid, tenantId, unlockPinInput);
                            if (res.ok && res.account) {
                              setAccount(res.account);
                              setUnlockPinInput('');
                              setToast({ type: 'ok', text: res.message });
                            } else {
                              if (res.account) setAccount(res.account);
                              setToast({ type: 'err', text: res.message });
                            }
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="login-btn"
                        style={{ padding: '0.6rem 1.15rem', background: '#10b981', color: '#022c22', border: 'none', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                      >
                        <Unlock size={15} /> {busy ? 'Desbloqueando...' : 'Desbloquear Cartão'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCardRecoveryOpen(v => !v)}
                        style={{ background: 'transparent', border: 'none', color: '#38bdf8', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.4rem' }}
                      >
                        <KeyRound size={14} /> Esqueci a senha do cartão
                      </button>
                    </div>
                  </div>
                ) : (
                <div className="glass-panel" style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
                  <h4 style={{ margin: 0, color: '#fbbf24', fontSize: '1rem' }}>Limite de Crédito & Fatura</h4>
                  {(() => {
                    const billing = getCardBillingStatus(card);
                    return (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', fontSize: '0.76rem', color: 'var(--text-secondary)', padding: '0.45rem 0.65rem', borderRadius: '8px', background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.22)' }}>
                        <span>Fechamento: <strong style={{ color: '#e2e8f0' }}>dia {String(billing.closingDay).padStart(2, '0')}</strong></span>
                        <span>Vencimento: <strong style={{ color: '#fbbf24' }}>dia {String(billing.dueDay).padStart(2, '0')}</strong></span>
                        <span>Melhor dia de compra: <strong style={{ color: '#4ade80' }}>dia {String(billing.bestPurchaseDay).padStart(2, '0')}</strong></span>
                        <span style={{ color: billing.isClosed ? '#fbbf24' : '#38bdf8', fontWeight: 700 }}>
                          {billing.isClosed ? '• Fatura Fechada' : '• Fatura Aberta'}
                        </span>
                      </div>
                    );
                  })()}
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-primary)' }}>
                    Disponível: <strong style={{ color: '#4ade80' }}>{availCredit.toLocaleString('pt-BR')}</strong> / {creditLimit.toLocaleString('pt-BR')} moedas
                    <div style={{ height: '8px', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', marginTop: '0.35rem', overflow: 'hidden' }}>
                      <div style={{ width: `${Math.min(100, Math.round((usedCredit / Math.max(1, creditLimit)) * 100))}%`, height: '100%', background: usedCredit > creditLimit * 0.8 ? '#ef4444' : '#38bdf8' }} />
                    </div>
                  </div>

                  <div style={{ padding: '0.75rem', borderRadius: '10px', background: 'rgba(0,0,0,0.24)', border: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {(() => {
                      const overdue = getCardOverdueInfo(card);
                      const totalDueNow = monthSummary.openAmount + overdue.lateFee;
                      return (
                        <>
                          <div>
                            <div style={{ fontSize: '0.75rem', color: overdue.isCreditBlocked ? '#f87171' : 'var(--text-secondary)', fontWeight: overdue.isCreditBlocked ? 700 : 400 }}>
                              {overdue.isCreditBlocked
                                ? `⚠️ Fatura Vencida (${monthSummary.month}) • Crédito bloqueado (+5% multa: ${overdue.lateFee.toLocaleString('pt-BR')})`
                                : `Fatura Atual (${monthSummary.month})`}
                            </div>
                            <div style={{ fontSize: '1.1rem', fontWeight: 800, color: overdue.isCreditBlocked ? '#f87171' : (totalDueNow > 0 ? '#fbbf24' : '#4ade80') }}>
                              {totalDueNow.toLocaleString('pt-BR')} moedas
                            </div>
                          </div>
                          {monthSummary.openAmount > 0 && (
                            <button
                              type="button"
                              disabled={busy || account.balance < totalDueNow}
                              onClick={async () => {
                                setBusy(true);
                                setToast(null);
                                try {
                                  const res = await payCreditInvoice(userData.uid, tenantId, monthSummary.items.map(i => i.id));
                                  if (res.ok && res.account) {
                                    setAccount(res.account);
                                    setToast({ type: 'ok', text: res.message });
                                  } else {
                                    setToast({ type: 'err', text: res.message });
                                  }
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="login-btn"
                              style={{ padding: '0.5rem 0.9rem', background: overdue.isCreditBlocked ? '#ef4444' : '#10b981', color: overdue.isCreditBlocked ? '#fff' : '#022c22', fontWeight: 800, border: 'none' }}
                            >
                              {overdue.isCreditBlocked ? 'Quitar Atraso' : 'Pagar Fatura'}
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {(monthSummary.items.length > 0 || futureInsts.length > 0) && (
                    <div style={{ maxHeight: '140px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      {[...monthSummary.items, ...futureInsts].map(inst => (
                        <div key={inst.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', padding: '0.35rem 0.55rem', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', color: '#cbd5e1' }}>
                          <span>{inst.dueMonth} • {inst.description} ({inst.installmentNumber}/{inst.totalInstallments})</span>
                          <strong style={{ color: '#fbbf24' }}>{inst.amount.toLocaleString('pt-BR')}</strong>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '0.25rem' }}>
                    <button
                      type="button"
                      onClick={() => setCardRecoveryOpen(v => !v)}
                      style={{ background: 'transparent', border: 'none', color: '#38bdf8', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                    >
                      <KeyRound size={13} /> Esqueci a senha do cartão / Solicitar 2ª via
                    </button>
                  </div>
                </div>
                )}

                {/* Status de 2ª via em andamento */}
                {account.cardRequest?.isReplacement && (
                  <div className="glass-panel" style={{ padding: '0.95rem 1.1rem', border: '1px solid rgba(56,189,248,0.45)', background: 'rgba(56,189,248,0.08)', fontSize: '0.84rem', color: '#bae6fd' }}>
                    {account.cardRequest.status === 'producing'
                      ? `🏭 Sua 2ª via está em fabricação (previsão: ${new Date(account.cardRequest.readyAt).toLocaleString('pt-BR')}). Assim que chegar pelo Correio e for desbloqueada, o cartão anterior será cancelado.`
                      : '📬 Sua 2ª via já chegou na Caixa de Mensagens! Resgate no Correio e desbloqueie aqui no Banco para substituir o cartão anterior.'}
                  </div>
                )}

                {/* Renovação separada por expiração / vencimento próximo (<= 30 dias) */}
                {(() => {
                  const msLeft = new Date(card.expiresAt).getTime() - Date.now();
                  const daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));
                  if (daysLeft > 30 || account.cardRequest) return null;
                  return (
                    <div className="glass-panel" style={{ padding: '0.95rem 1.1rem', border: '1px solid rgba(251, 191, 36, 0.45)', background: 'rgba(251, 191, 36, 0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ fontSize: '0.82rem', color: '#fde68a' }}>
                        {daysLeft <= 0
                          ? `⚠️ Seu cartão venceu em ${card.expiryLabel}. Solicite a renovação para receber um novo cartão.`
                          : `⏳ Seu cartão vence em ${daysLeft} dia(s) (${card.expiryLabel}). Você já pode solicitar a renovação antecipada.`}
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          const pin = recNewCardPin && /^\d{4,6}$/.test(recNewCardPin) ? recNewCardPin : prompt('Defina a senha de 4 a 6 dígitos para o cartão renovado:') || '';
                          if (!/^\d{4,6}$/.test(pin.trim())) {
                            setToast({ type: 'err', text: 'A senha do cartão renovado deve ter entre 4 e 6 dígitos numéricos.' });
                            return;
                          }
                          setBusy(true);
                          try {
                            const res = await requestReplacementBankCard({
                              studentId: userData.uid,
                              tenantId,
                              holderName: userData.name || userData.characterName || 'Titular',
                              newCardPin: pin,
                              preferredDueDay: card.dueDay || 12,
                              reason: 'renewal',
                            });
                            if (res.ok && res.account) {
                              setAccount(res.account);
                              setToast({ type: 'ok', text: res.message });
                            } else {
                              setToast({ type: 'err', text: res.message });
                            }
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="login-btn"
                        style={{ padding: '0.48rem 0.95rem', background: '#fbbf24', color: '#000', border: 'none', fontWeight: 800, fontSize: '0.78rem' }}
                      >
                        Renovar Cartão (1 dia)
                      </button>
                    </div>
                  );
                })()}

                {/* Painel de Segurança: Redefinir senha do cartão (e 2ª via somente se falhar na validação) */}
                {cardRecoveryOpen && (
                  <div className="glass-panel" style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', border: '1px solid rgba(56,189,248,0.4)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h4 style={{ margin: 0, color: '#38bdf8', fontSize: '0.98rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <KeyRound size={16} /> Redefinir Senha do Cartão
                      </h4>
                      <button type="button" onClick={() => { setCardRecoveryOpen(false); setRecoveryCheckFailed(false); }} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.8rem' }}>Fechar</button>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      Por segurança, confirme sua <strong>senha do Banco</strong> e seu <strong>e-mail ou nome completo</strong> cadastrado para redefinir a senha do cartão atual:
                    </p>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.55rem' }}>
                      <input
                        type="password"
                        maxLength={6}
                        value={recBankPin}
                        onChange={e => setRecBankPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="Senha atual do Banco"
                        style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                      />
                      <input
                        type="text"
                        value={recIdentity}
                        onChange={e => setRecIdentity(e.target.value)}
                        placeholder="E-mail ou Nome completo cadastrado"
                        style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                      />
                      <input
                        type="password"
                        maxLength={6}
                        value={recNewCardPin}
                        onChange={e => setRecNewCardPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="Nova senha do cartão (4-6 dígitos)"
                        style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                      />
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setToast(null);
                        try {
                          const res = await resetBankCardPin({
                            studentId: userData.uid,
                            tenantId,
                            bankPinInput: recBankPin,
                            verifyIdentityInput: recIdentity,
                            userEmail: userData.email,
                            userName: userData.name,
                            newCardPin: recNewCardPin,
                          });
                          if (res.ok && res.account) {
                            setAccount(res.account);
                            setCardRecoveryOpen(false);
                            setRecoveryCheckFailed(false);
                            setRecBankPin('');
                            setRecIdentity('');
                            setRecNewCardPin('');
                            setToast({ type: 'ok', text: res.message });
                          } else {
                            setRecoveryCheckFailed(true);
                            setToast({ type: 'err', text: res.message });
                          }
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="login-btn"
                      style={{ alignSelf: 'flex-start', padding: '0.55rem 1.1rem', background: '#10b981', color: '#022c22', border: 'none', fontWeight: 800 }}
                    >
                      {busy ? 'Validando...' : 'Confirmar e Redefinir Senha'}
                    </button>

                    {/* 2ª via aparece SOMENTE se o usuário não conseguiu confirmar a validação de segurança */}
                    {recoveryCheckFailed && !account.cardRequest && (
                      <div style={{ marginTop: '0.35rem', padding: '0.85rem', borderRadius: '10px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.35)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                        <div style={{ fontSize: '0.8rem', color: '#fca5a5', lineHeight: 1.45 }}>
                          <strong>Não conseguiu confirmar os dados acima?</strong> Como último recurso, você pode solicitar a emissão de uma <strong>2ª via (novo cartão)</strong>. O novo cartão leva <strong>1 dia</strong> para chegar pelo Correio; o cartão atual será cancelado assim que você desbloquear o novo (parcelas pendentes continuarão aqui no Banco até a quitação).
                        </div>
                        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            type="password"
                            maxLength={6}
                            value={recNewCardPin}
                            onChange={e => setRecNewCardPin(e.target.value.replace(/\D/g, ''))}
                            placeholder="Senha do novo cartão (4-6 dígitos)"
                            style={{ width: '220px', padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                          />
                          <select
                            value={recDueDay}
                            onChange={e => setRecDueDay(Number(e.target.value))}
                            style={{ padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'var(--text-primary)' }}
                          >
                            {CARD_BILLING_CYCLES.map(c => (
                              <option key={c.dueDay} value={c.dueDay}>Vencimento dia {c.dueDay}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              setToast(null);
                              try {
                                const res = await requestReplacementBankCard({
                                  studentId: userData.uid,
                                  tenantId,
                                  holderName: userData.name || userData.characterName || 'Titular',
                                  newCardPin: recNewCardPin,
                                  preferredDueDay: recDueDay,
                                  reason: 'lost_credentials',
                                });
                                if (res.ok && res.account) {
                                  setAccount(res.account);
                                  setCardRecoveryOpen(false);
                                  setRecoveryCheckFailed(false);
                                  setRecBankPin('');
                                  setRecIdentity('');
                                  setRecNewCardPin('');
                                  setToast({ type: 'ok', text: res.message });
                                } else {
                                  setToast({ type: 'err', text: res.message });
                                }
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="login-btn"
                            style={{ padding: '0.5rem 0.95rem', background: '#38bdf8', color: '#082f49', border: 'none', fontWeight: 800, fontSize: '0.78rem' }}
                          >
                            Solicitar 2ª Via (1 dia)
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Cartões cancelados que ainda possuem parcelas pendentes */}
                {(account.canceledCards || []).map(oldCard => {
                  const unpaidOld = (oldCard.installments || []).filter(i => !i.paid);
                  if (unpaidOld.length === 0) return null;
                  const totalOldUnpaid = unpaidOld.reduce((s, i) => s + (i.amount || 0), 0);
                  return (
                    <div key={oldCard.cardNumber} className="glass-panel" style={{ padding: '1rem 1.15rem', border: '1px solid rgba(245,158,11,0.45)', background: 'rgba(245,158,11,0.06)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <div>
                          <strong style={{ color: '#fbbf24', fontSize: '0.9rem' }}>
                            Cartão Cancelado (final {oldCard.cardNumber.slice(-4)}) • Parcelas Pendentes
                          </strong>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                            Não pode mais ser usado para compras. Ao quitar todas as {unpaidOld.length} parcela(s), ele será removido automaticamente.
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setToast(null);
                            try {
                              const res = await payCanceledCardInvoice(
                                userData.uid,
                                tenantId,
                                oldCard.cardNumber,
                                unpaidOld.map(i => i.id)
                              );
                              if (res.ok && res.account) {
                                setAccount(res.account);
                                setToast({ type: 'ok', text: res.message });
                              } else {
                                setToast({ type: 'err', text: res.message });
                              }
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="login-btn"
                          style={{ padding: '0.48rem 0.9rem', background: '#f59e0b', color: '#000', border: 'none', fontWeight: 800, fontSize: '0.78rem' }}
                        >
                          Quitar tudo ({totalOldUnpaid.toLocaleString('pt-BR')} moedas)
                        </button>
                      </div>
                      <div style={{ maxHeight: '110px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                        {unpaidOld.map(inst => (
                          <div key={inst.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', padding: '0.3rem 0.5rem', borderRadius: '6px', background: 'rgba(255,255,255,0.04)', color: '#cbd5e1' }}>
                            <span>{inst.dueMonth} • {inst.description} ({inst.installmentNumber}/{inst.totalInstallments})</span>
                            <strong style={{ color: '#fbbf24' }}>{inst.amount.toLocaleString('pt-BR')}</strong>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* ABA 3: EXTRATO BANCÁRIO */}
      {subTab === 'statement' && (
        <div className="glass-panel" style={{ padding: '1.15rem' }}>
          <h3 style={{ margin: '0 0 0.85rem 0', fontSize: '1.05rem', color: '#fbbf24' }}>Extrato Bancário</h3>
          {account.transactions.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>Nenhuma movimentação registrada ainda.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '420px', overflowY: 'auto' }}>
              {account.transactions.map(tx => {
                const isPositive = tx.amount >= 0;
                return (
                  <div key={tx.id} style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                    <div>
                      <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>{tx.description}</div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        {new Date(tx.createdAt).toLocaleString('pt-BR')}
                      </div>
                    </div>
                    <div style={{ fontWeight: 'bold', fontSize: '0.92rem', color: isPositive ? '#4ade80' : '#f87171', whiteSpace: 'nowrap' }}>
                      {isPositive ? `+${tx.amount}` : tx.amount} moedas
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {/* Modal: Níveis de Conta Corrente & Cartões */}
      {showTiersModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: '680px', width: '100%', padding: '1.4rem', border: `2px solid ${currentTier.borderColor}`, maxHeight: '88vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Award size={20} color={currentTier.accentColor} />
                <h3 style={{ margin: 0, fontSize: '1.15rem', color: '#f8fafc' }}>Tipos de Conta & Níveis de Cartão</h3>
              </div>
              <button onClick={() => setShowTiersModal(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <p style={{ margin: '0 0 1rem', fontSize: '0.84rem', color: '#cbd5e1' }}>
              Quanto maior o seu patrimônio mantido no banco (Saldo + Investimentos), maior o nível da sua conta e menores são as taxas, além de bônus extras no lucro dos resgates. Para conservar o cartão e os benefícios, é necessário manter esse valor mínimo de forma estável — se o saldo cair abaixo do mínimo, o nível da conta é reajustado automaticamente.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {BANK_ACCOUNT_TIERS.map(tier => {
                const isCurrent = tier.id === currentTier.id;
                const unlockedTier = totalBankPatrimony >= tier.minTotal;
                return (
                  <div
                    key={tier.id}
                    style={{
                      padding: '0.9rem 1rem',
                      borderRadius: '12px',
                      background: tier.gradient,
                      border: isCurrent ? `2px solid ${tier.accentColor}` : `1px solid ${tier.borderColor}`,
                      opacity: unlockedTier ? 1 : 0.7,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                      <div>
                        <span style={{ fontWeight: 800, fontSize: '0.92rem', color: tier.accentColor }}>{tier.accountName}</span>
                        <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', color: tier.labelColor }}>{tier.cardTitle}</span>
                      </div>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, padding: '0.15rem 0.55rem', borderRadius: '999px', background: 'rgba(0,0,0,0.35)', color: isCurrent ? '#4ade80' : tier.accentColor }}>
                        {isCurrent ? '★ Seu Nível Atual' : tier.minTotal === 0 ? 'Inicial (0+)' : `A partir de ${tier.minTotal.toLocaleString('pt-BR')} moedas`}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.9rem', flexWrap: 'wrap', fontSize: '0.78rem', color: '#e2e8f0' }}>
                      <span>Depósito: <strong>{tier.depositFeeRate === 0 ? 'Isento' : `${(tier.depositFeeRate * 100).toFixed(1).replace(/\.0$/, '')}%`}</strong></span>
                      <span>Saque: <strong>{(tier.withdrawFeeRate * 100).toFixed(1).replace(/\.0$/, '')}%</strong></span>
                      <span>Manutenção: <strong>{tier.maintenanceFeeRate === 0 ? 'Isento' : `${(tier.maintenanceFeeRate * 100).toFixed(2).replace(/\.?0+$/, '')}%/sem`}</strong></span>
                      <span>Bônus Investimento: <strong>{tier.investProfitBonusRate === 0 ? '—' : `+${(tier.investProfitBonusRate * 100).toFixed(0)}% no lucro`}</strong></span>
                      <span>Desconto Loja: <strong>{tier.storeDiscountRate === 0 ? '—' : `${(tier.storeDiscountRate * 100).toFixed(0)}%`}</strong></span>
                      <span>Cashback Mercado: <strong>{tier.cashbackRate === 0 ? '—' : `${(tier.cashbackRate * 100).toFixed(1).replace(/\.0$/, '')}% no banco`}</strong></span>
                      <span>Mochila Extra: <strong>{tier.extraInventorySlots === 0 ? '—' : `+${tier.extraInventorySlots} slots`}</strong></span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
