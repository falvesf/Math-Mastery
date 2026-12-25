import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, Lock, Landmark, CheckCircle2 } from 'lucide-react';
import BankCard3D from './BankCard3D';
import { BANK_ACCOUNT_TIERS, type BankCardInfo } from '../lib/bank';

interface CardRevealModalProps {
  card: BankCardInfo | null;
  holderRealName: string;
  onClose: () => void;
  onGoToBankCard?: () => void;
}

export default function CardRevealModal({
  card,
  holderRealName,
  onClose,
  onGoToBankCard,
}: CardRevealModalProps) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!card) {
      setEntered(false);
      return;
    }
    const t = setTimeout(() => setEntered(true), 40);
    return () => clearTimeout(t);
  }, [card]);

  if (!card) return null;

  const tier = BANK_ACCOUNT_TIERS.find(t => t.id === card.tierId) || BANK_ACCOUNT_TIERS[0];

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 11000,
        background: 'radial-gradient(circle at center, rgba(15, 23, 42, 0.92) 0%, rgba(2, 6, 23, 0.98) 100%)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.25rem',
        animation: 'fadeIn 0.35s ease-out',
      }}
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '480px',
          maxWidth: '96vw',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '1.15rem',
          textAlign: 'center',
          position: 'relative',
          transform: entered ? 'scale(1) translateY(0)' : 'scale(0.72) translateY(30px)',
          opacity: entered ? 1 : 0,
          transition: 'all 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Halo luminoso na cor da conta */}
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            width: '360px',
            height: '360px',
            transform: 'translate(-50%, -55%)',
            borderRadius: '50%',
            background: `radial-gradient(circle, ${tier.borderColor} 0%, transparent 70%)`,
            filter: 'blur(32px)',
            opacity: 0.45,
            pointerEvents: 'none',
            zIndex: 0,
          }}
        />

        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.28rem 0.85rem',
              borderRadius: '999px',
              background: tier.badgeBg,
              border: `1px solid ${tier.borderColor}`,
              color: tier.accentColor,
              fontSize: '0.75rem',
              fontWeight: 800,
              letterSpacing: '0.08em',
            }}
          >
            <Sparkles size={14} /> NOVO CARTÃO RECEBIDO
          </span>
          <h2 style={{ margin: '0.25rem 0 0', fontSize: '1.55rem', fontWeight: 900, color: '#f8fafc', textShadow: `0 0 20px ${tier.borderColor}` }}>
            {tier.cardTitle}
          </h2>
          <p style={{ margin: 0, fontSize: '0.86rem', color: '#cbd5e1', maxWidth: '400px' }}>
            Parabéns, <strong>{holderRealName}</strong>! Seu cartão exclusivo foi entregue e guardado na sua mochila.
          </p>
        </div>

        <div style={{ position: 'relative', zIndex: 1, width: '100%', display: 'flex', justifyContent: 'center' }}>
          <BankCard3D
            tier={tier}
            cardNumber={card.cardNumber}
            holderName={holderRealName}
            expiryLabel={card.expiryLabel}
            cvc={card.cvc}
            revealDetails={false}
            maxWidth={390}
          />
        </div>

        <div
          style={{
            position: 'relative',
            zIndex: 1,
            width: '100%',
            padding: '0.75rem 1rem',
            borderRadius: '12px',
            background: 'rgba(251, 191, 36, 0.1)',
            border: '1px solid rgba(251, 191, 36, 0.35)',
            color: '#fde68a',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.45rem',
          }}
        >
          <Lock size={15} />
          <span>Por segurança, ele chega <strong>bloqueado</strong>. Digite sua senha no Banco para desbloqueá-lo!</span>
        </div>

        <div style={{ position: 'relative', zIndex: 1, display: 'flex', gap: '0.75rem', width: '100%' }}>
          <button
            type="button"
            onClick={onClose}
            className="login-btn"
            style={{ flex: 1, padding: '0.7rem', background: 'var(--bg-card)', color: 'var(--text-primary)', border: '1px solid var(--border-glass)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem' }}
          >
            <CheckCircle2 size={16} /> Continuar
          </button>
          {onGoToBankCard && (
            <button
              type="button"
              onClick={onGoToBankCard}
              className="login-btn"
              style={{ flex: 1.3, padding: '0.7rem', background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000)', border: 'none', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
            >
              <Landmark size={16} /> Ir ao Banco Desbloquear
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
