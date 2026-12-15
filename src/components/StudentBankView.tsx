import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Coins,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Landmark,
  Lock,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Unlock,
  Wallet,
} from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import {
  BANK_DEPOSIT_FEE_RATE,
  BANK_MAINTENANCE_FEE_RATE,
  BANK_WITHDRAW_FEE_RATE,
  calculateInvestmentCurrentValue,
  depositToBank,
  getMarketSnapshot,
  hashBankPin,
  investInFund,
  loadBankAccount,
  redeemFromFund,
  setOrResetBankPin,
  withdrawFromBank,
  type BankAccount,
  type MarketFundSnapshot,
} from '../lib/bank';

interface StudentBankViewProps {
  userData: UserData;
  tenantId: string;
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

export default function StudentBankView({ userData, tenantId, onWalletUpdated }: StudentBankViewProps) {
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
  const [subTab, setSubTab] = useState<'overview' | 'invest' | 'statement'>('overview');
  const [hideBalances, setHideBalances] = useState(false);
  const [depositAmt, setDepositAmt] = useState('');
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [investAmts, setInvestAmts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [marketTick, setMarketTick] = useState(Date.now());

  const market = useMemo(() => getMarketSnapshot(marketTick), [marketTick]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadBankAccount(userData.uid, tenantId)
      .then(acc => {
        if (!active) return;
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
      (sum, inv) => sum + calculateInvestmentCurrentValue(inv, market),
      0
    );
  }, [account, market]);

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
    const res = await redeemFromFund(userData.uid, tenantId, investmentId, market);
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
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.86rem', color: '#a7f3d0' }}>
              Conta: <strong>{account.accountNumber}</strong> • Titular: <strong>{userData.name}</strong>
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
          { key: 'invest', label: `Investimentos (${account.investments.length})`, icon: <TrendingUp size={16} /> },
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
      </div>

      {/* ABA 1: CONTA & OPERAÇÕES */}
      {subTab === 'overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem' }}>
          {/* Cartão Virtual Ouro + Resumo */}
          <div
            style={{
              padding: '1.35rem',
              borderRadius: '16px',
              background: 'linear-gradient(135deg, #064e3b 0%, #022c22 65%, #1e293b 100%)',
              border: '1px solid rgba(251, 191, 36, 0.55)',
              boxShadow: '0 12px 28px rgba(0,0,0,0.4)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '1.1rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.78rem', letterSpacing: '0.16em', color: '#fde68a', fontWeight: 'bold' }}>
                CARTÃO OURO • MATH MASTERY
              </span>
              <Building2 size={20} color="#fbbf24" />
            </div>

            <div>
              <div style={{ fontSize: '0.78rem', color: '#a7f3d0' }}>Saldo Disponível no Banco</div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Coins size={24} /> {mask(account.balance)}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', paddingTop: '0.6rem', borderTop: '1px solid rgba(255,255,255,0.12)' }}>
              <div>
                <div style={{ fontSize: '0.74rem', color: '#a7f3d0' }}>Total Investido</div>
                <div style={{ fontWeight: 'bold', fontSize: '1.05rem', color: '#6ee7b7' }}>{mask(totalInvestedValue)}</div>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: '#a7f3d0' }}>Carteira (Mochila)</div>
                <div style={{ fontWeight: 'bold', fontSize: '1.05rem', color: '#ffffff' }}>{mask(userData.coins || 0)}</div>
              </div>
            </div>
          </div>

          {/* Depositar */}
          <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#4ade80', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <ArrowDownLeft size={19} /> Depositar no Banco
            </h3>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Transfira moedas da sua carteira ({(userData.coins || 0).toLocaleString('pt-BR')} disponíveis) para o banco. Taxa bancária: <strong>{(BANK_DEPOSIT_FEE_RATE * 100).toFixed(0)}%</strong>.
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
              Taxa de manutenção semanal: {(BANK_MAINTENANCE_FEE_RATE * 100).toFixed(1)}% (ativa após movimentação).
            </div>
          </div>

          {/* Sacar */}
          <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <ArrowUpRight size={19} /> Sacar para Carteira
            </h3>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Retire moedas do banco para usar na Loja/Forja/Bazar. Taxa de saque: <strong>{(BANK_WITHDRAW_FEE_RATE * 100).toFixed(0)}%</strong>.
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
            {account.investments.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
                Você ainda não possui aplicações ativas. Escolha um fundo acima para investir!
              </p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.75rem' }}>
                {account.investments.map(inv => {
                  const curr = calculateInvestmentCurrentValue(inv, market);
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
    </div>
  );
}
