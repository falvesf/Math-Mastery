import React, { useState, useRef } from 'react';
import { RotateCw } from 'lucide-react';
import { BANK_ACCOUNT_TIERS, type BankAccountTier } from '../lib/bank';

interface BankCard3DProps {
  tier?: BankAccountTier;
  tierId?: BankAccountTier['id'];
  cardNumber?: string;
  cardNumberMasked?: string;
  holderName: string;
  expiryLabel: string;
  cvc?: string;
  revealDetails?: boolean;
  maxWidth?: number;
}

export default function BankCard3D({
  tier: tierProp,
  tierId,
  cardNumber,
  cardNumberMasked,
  holderName,
  expiryLabel,
  cvc,
  revealDetails = false,
  maxWidth = 390,
}: BankCard3DProps) {
  const tier =
    tierProp ||
    BANK_ACCOUNT_TIERS.find(t => t.id === tierId) ||
    BANK_ACCOUNT_TIERS[0];

  const [rotY, setRotY] = useState(0);
  const [rotX, setRotX] = useState(0);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; baseY: number; baseX: number }>({
    active: false,
    startX: 0,
    startY: 0,
    baseY: 0,
    baseX: 0,
  });

  const handlePointerDown = (e: React.PointerEvent) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      baseY: rotY,
      baseX: rotX,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setRotY(dragRef.current.baseY + dx * 0.65);
    setRotX(Math.max(-25, Math.min(25, dragRef.current.baseX - dy * 0.35)));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const formattedNumber = revealDetails && cardNumber
    ? cardNumber.replace(/(\d{4})(?=\d)/g, '$1 ')
    : cardNumberMasked || (cardNumber ? `•••• •••• •••• ${cardNumber.slice(-4)}` : '•••• •••• •••• ••••');

  const faceBaseStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    backfaceVisibility: 'hidden',
    WebkitBackfaceVisibility: 'hidden',
    background: tier.gradient,
    border: `2px solid ${tier.borderColor}`,
    borderRadius: '18px',
    padding: '1.15rem 1.3rem',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    boxShadow: '0 16px 36px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.18)',
    overflow: 'hidden',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem', width: '100%' }}>
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          width: '100%',
          maxWidth: `${maxWidth}px`,
          aspectRatio: '1.586 / 1',
          perspective: '1100px',
          cursor: 'grab',
          userSelect: 'none',
          touchAction: 'none',
        }}
        title="Arraste para girar o cartão em 3D"
      >
        <div
          style={{
            width: '100%',
            height: '100%',
            position: 'relative',
            transformStyle: 'preserve-3d',
            transform: `rotateX(${rotX}deg) rotateY(${rotY}deg)`,
            transition: dragRef.current.active ? 'none' : 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {/* FRENTE DO CARTÃO */}
          <div style={faceBaseStyle}>
            <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(circle at 85% 15%, rgba(255,255,255,0.14), transparent 55%)', pointerEvents: 'none' }} />

            {/* Topo */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'relative', zIndex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <img
                  src={`${import.meta.env.BASE_URL}logo-math-mastery.png`}
                  alt="Math Mastery"
                  draggable={false}
                  style={{ width: '26px', height: '26px', objectFit: 'contain', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.5))' }}
                />
                <div>
                  <div style={{ fontSize: '0.62rem', fontWeight: 800, letterSpacing: '0.08em', color: '#f8fafc', lineHeight: 1.1 }}>
                    BANCO MATH MASTERY
                  </div>
                  <div style={{ fontSize: '0.58rem', fontWeight: 700, letterSpacing: '0.06em', color: tier.accentColor }}>
                    {tier.accountName.toUpperCase()}
                  </div>
                </div>
              </div>
              <span style={{ fontSize: '0.6rem', fontWeight: 800, padding: '0.16rem 0.45rem', borderRadius: '6px', background: 'rgba(0,0,0,0.35)', border: `1px solid ${tier.borderColor}`, color: tier.accentColor }}>
                MÚLTIPLO
              </span>
            </div>

            {/* Chip + Contactless */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'relative', zIndex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <svg width="38" height="28" viewBox="0 0 38 28" fill="none" aria-hidden="true">
                  <rect x="0.75" y="0.75" width="36.5" height="26.5" rx="4.5" fill="url(#chipGold3d)" stroke="#b45309" strokeWidth="1" />
                  <path d="M13 1V27M25 1V27M1 10H13M25 10H37M1 18H13M25 18H37" stroke="#92400e" strokeWidth="1" opacity="0.7" />
                  <defs>
                    <linearGradient id="chipGold3d" x1="0" y1="0" x2="38" y2="28" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#fde68a" />
                      <stop offset="0.5" stopColor="#f59e0b" />
                      <stop offset="1" stopColor="#d97706" />
                    </linearGradient>
                  </defs>
                </svg>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M8.5 16.5a6.5 6.5 0 0 0 0-9" />
                  <path d="M12 19a10 10 0 0 0 0-14" />
                  <path d="M15.5 21.5a13.5 13.5 0 0 0 0-19" />
                </svg>
              </div>
              <span style={{ fontSize: '0.62rem', color: 'rgba(255,255,255,0.72)', fontWeight: 600 }}>
                DÉBITO • CRÉDITO
              </span>
            </div>

            {/* Número */}
            <div style={{ fontFamily: 'monospace', fontSize: '1.08rem', fontWeight: 800, letterSpacing: '0.13em', color: '#f8fafc', textShadow: '0 2px 4px rgba(0,0,0,0.55)', position: 'relative', zIndex: 1 }}>
              {formattedNumber}
            </div>

            {/* Rodapé */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '0.5rem', position: 'relative', zIndex: 1 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '0.54rem', color: tier.labelColor, letterSpacing: '0.06em' }}>TITULAR</div>
                <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {holderName.toUpperCase()}
                </div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '0.54rem', color: tier.labelColor }}>VAL</div>
                <div style={{ fontSize: '0.76rem', fontWeight: 700, fontFamily: 'monospace', color: '#f8fafc' }}>
                  {revealDetails ? expiryLabel : '••/••'}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: '#ef4444', opacity: 0.9 }} />
                  <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: '#f59e0b', opacity: 0.9, marginLeft: '-7px' }} />
                </div>
                <span style={{ fontSize: '0.5rem', fontWeight: 800, letterSpacing: '0.05em', color: '#f8fafc', marginTop: '1px' }}>MATHPAY</span>
              </div>
            </div>
          </div>

          {/* VERSO DO CARTÃO */}
          <div
            style={{
              ...faceBaseStyle,
              transform: 'rotateY(180deg)',
              padding: '1rem 0',
            }}
          >
            {/* Tarja magnética */}
            <div style={{ width: '100%', height: '38px', background: '#09090b', borderTop: '1px solid rgba(255,255,255,0.12)', borderBottom: '1px solid rgba(255,255,255,0.12)' }} />

            {/* Faixa de assinatura + CVC */}
            <div style={{ padding: '0 1.3rem', display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <div style={{ flex: 1, height: '32px', borderRadius: '4px', background: 'repeating-linear-gradient(45deg, #e2e8f0, #e2e8f0 6px, #cbd5e1 6px, #cbd5e1 12px)', display: 'flex', alignItems: 'center', padding: '0 0.6rem', color: '#0f172a', fontFamily: 'cursive, sans-serif', fontSize: '0.78rem', fontWeight: 700, overflow: 'hidden', whiteSpace: 'nowrap' }}>
                {holderName}
              </div>
              <div style={{ background: '#f8fafc', color: '#0f172a', borderRadius: '4px', padding: '0.25rem 0.6rem', textAlign: 'center', minWidth: '54px' }}>
                <div style={{ fontSize: '0.5rem', fontWeight: 800, color: '#475569' }}>CVC</div>
                <div style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '0.82rem' }}>
                  {revealDetails && cvc ? cvc : '•••'}
                </div>
              </div>
            </div>

            {/* Rodapé verso */}
            <div style={{ padding: '0 1.3rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.56rem', color: tier.labelColor, lineHeight: 1.35 }}>
                Cartão emitido pelo Banco Central Math Mastery.<br />
                Uso exclusivo na Loja e Mercado Oficial.
              </div>
              <img
                src={`${import.meta.env.BASE_URL}logo-math-mastery.png`}
                alt="Math Mastery"
                draggable={false}
                style={{ width: '24px', height: '24px', objectFit: 'contain', opacity: 0.85 }}
              />
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          setRotX(0);
          setRotY(y => (Math.abs(y % 360) < 90 ? 180 : 0));
        }}
        className="login-btn"
        style={{ padding: '0.28rem 0.7rem', fontSize: '0.74rem', background: 'rgba(255,255,255,0.06)', color: 'var(--text-secondary)', border: '1px solid var(--border-glass)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
      >
        <RotateCw size={12} /> Virar Cartão 3D (Arraste para girar)
      </button>
    </div>
  );
}
