import { useState, useEffect, useRef } from 'react';
import {
  X, Mail, Gift, Coins, Star, Package, CheckCircle2, Landmark, ShieldCheck,
  Trash2, CheckSquare, Square, PanelLeftClose, PanelLeftOpen, ArrowLeft,
} from 'lucide-react';
import {
  fetchStudentMailboxMessages,
  markMailboxMessageRead,
  claimMailboxAttachments,
  deleteMailboxMessagesForUser,
  hasUnclaimedMailboxAttachments,
  type MailboxMessage,
} from '../lib/mailbox';
import { useDialog } from '../contexts/DialogContext';
import type { BankCardInfo } from '../lib/bank';

interface MailboxModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  tenantId: string;
  classId?: string | null;
  onRewardsClaimed?: () => void;
  onBankCardClaimed?: (card: BankCardInfo) => void;
}

export default function MailboxModal({
  isOpen,
  onClose,
  userId,
  tenantId,
  classId,
  onRewardsClaimed,
  onBankCardClaimed,
}: MailboxModalProps) {
  const { showToast } = useDialog();
  const [messages, setMessages] = useState<MailboxMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 720 : false));
  const [listCollapsed, setListCollapsed] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 720 : false));
  const [sidebarWidth, setSidebarWidth] = useState(265);
  const resizingRef = useRef(false);
  const viewedIdRef = useRef<string | null>(null);

  useEffect(() => {
    const onResize = () => {
      const mob = window.innerWidth <= 720;
      setIsMobile(mob);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      const modalEl = document.getElementById('mailbox-modal-panel');
      if (!modalEl) return;
      const rect = modalEl.getBoundingClientRect();
      const nextW = Math.max(180, Math.min(Math.min(420, rect.width - 220), e.clientX - rect.left));
      setSidebarWidth(nextW);
    };
    const onUp = () => {
      resizingRef.current = false;
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const markIdRead = async (msgId: string | null) => {
    if (!msgId) return;
    const target = messages.find(x => x.id === msgId);
    if (!target || target.readBy.includes(userId)) return;
    setMessages(prev => prev.map(x => (x.id === msgId ? { ...x, readBy: [...x.readBy, userId] } : x)));
    await markMailboxMessageRead(tenantId, msgId, userId);
    onRewardsClaimed?.();
  };

  const load = async () => {
    if (!userId || !tenantId) return;
    setLoading(true);
    const list = await fetchStudentMailboxMessages(userId, tenantId, classId);
    setMessages(list);
    setCheckedIds([]);
    if (list.length > 0 && (!selectedId || !list.some(m => m.id === selectedId))) {
      setSelectedId(list[0].id);
      viewedIdRef.current = list[0].id;
    } else if (list.length === 0) {
      setSelectedId(null);
      viewedIdRef.current = null;
    }
    if (typeof window !== 'undefined' && window.innerWidth <= 720) {
      setListCollapsed(list.length > 0);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (isOpen) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, userId, tenantId, classId]);

  if (!isOpen) return null;

  const selected = messages.find(m => m.id === selectedId) || null;

  const handleClose = async () => {
    const idToMark = viewedIdRef.current || selectedId;
    if (idToMark) {
      await markIdRead(idToMark);
    }
    viewedIdRef.current = null;
    onClose();
  };

  const handleSelect = async (m: MailboxMessage) => {
    const prevId = viewedIdRef.current || selectedId;
    if (prevId && prevId !== m.id) {
      await markIdRead(prevId);
    }
    setSelectedId(m.id);
    viewedIdRef.current = m.id;
    if (isMobile) {
      setListCollapsed(true);
    }
  };

  const toggleChecked = (id: string) => {
    setCheckedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleDeleteIds = async (idsToDelete: string[]) => {
    if (idsToDelete.length === 0 || deleting) return;
    const targets = messages.filter(m => idsToDelete.includes(m.id));
    const blocked = targets.filter(m => hasUnclaimedMailboxAttachments(m, userId));
    const allowed = targets.filter(m => !hasUnclaimedMailboxAttachments(m, userId));

    if (allowed.length === 0) {
      showToast('Resgate os prêmios anexados antes de excluir esta(s) mensagem(ns)!', 'error');
      return;
    }

    setDeleting(true);
    try {
      const res = await deleteMailboxMessagesForUser(
        tenantId,
        allowed.map(m => m.id),
        userId
      );
      if (res.deletedIds.length > 0) {
        const deletedSet = new Set(res.deletedIds);
        const remaining = messages.filter(m => !deletedSet.has(m.id));
        setMessages(remaining);
        setCheckedIds(prev => prev.filter(id => !deletedSet.has(id)));
        if (selectedId && deletedSet.has(selectedId)) {
          const nextSel = remaining[0]?.id || null;
          setSelectedId(nextSel);
          viewedIdRef.current = nextSel;
        }
        onRewardsClaimed?.();
      }
      if (blocked.length > 0 || res.blockedIds.length > 0) {
        const bCount = blocked.length + res.blockedIds.length;
        showToast(
          `${res.deletedIds.length} excluída(s). ${bCount} com anexo pendente não foi(ram) apagada(s) — resgate antes!`,
          'error'
        );
      } else if (res.deletedIds.length > 0) {
        showToast(`${res.deletedIds.length} mensagem(ns) excluída(s).`, 'success');
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleClaim = async (m: MailboxMessage) => {
    setClaimingId(m.id);
    try {
      const res = await claimMailboxAttachments(tenantId, m.id, userId);
      if (res.ok) {
        setMessages(prev =>
          prev.map(x =>
            x.id === m.id
              ? {
                  ...x,
                  readBy: x.readBy.includes(userId) ? x.readBy : [...x.readBy, userId],
                  claimedBy: [...x.claimedBy, userId],
                }
              : x
          )
        );
        const parts: string[] = [];
        if (res.addedCoins) parts.push(`+${res.addedCoins} moedas`);
        if (res.addedXp) parts.push(`+${res.addedXp} XP`);
        if (res.addedItemsCount) parts.push(`+${res.addedItemsCount} item(ns)`);
        if (res.activatedBankCard) parts.push('💳 Cartão ativado na mochila');
        showToast(`Resgatado: ${parts.join(', ') || 'sucesso'}!`, 'success');
        onRewardsClaimed?.();
        if (res.claimedBankCard) {
          onBankCardClaimed?.(res.claimedBankCard);
        }
      } else {
        showToast(res.message, 'error');
      }
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.78)',
        backdropFilter: 'blur(6px)',
        zIndex: 10000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isMobile ? '0.45rem' : '1rem',
      }}
      onClick={handleClose}
    >
      <div
        id="mailbox-modal-panel"
        className="glass-panel"
        onClick={e => e.stopPropagation()}
        style={{
          width: '860px',
          maxWidth: isMobile ? '98vw' : '96vw',
          height: isMobile ? '92vh' : '580px',
          maxHeight: isMobile ? '92vh' : '88vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1px solid var(--border-glass)',
          background: 'var(--bg-dark)',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: isMobile ? '0.75rem 0.9rem' : '1rem 1.25rem',
            borderBottom: '1px solid var(--border-glass)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
            <Mail size={isMobile ? 20 : 22} color="var(--gold-primary)" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: isMobile ? '0.98rem' : '1.15rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Caixa de Mensagens & Correio
              </h3>
              {!isMobile && (
                <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                  Comunicados da escola, professores e Banco Central Math Mastery
                </span>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setListCollapsed(v => !v)}
              title={listCollapsed ? 'Mostrar lista de mensagens' : 'Recolher lista de mensagens'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.32rem 0.6rem',
                borderRadius: '8px',
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid var(--border-glass)',
                color: 'var(--text-primary)',
                fontSize: '0.74rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {listCollapsed ? <PanelLeftOpen size={15} color="var(--gold-primary)" /> : <PanelLeftClose size={15} color="var(--gold-primary)" />}
              <span>{listCollapsed ? `Mensagens (${messages.length})` : (isMobile ? 'Ler' : 'Recolher')}</span>
            </button>
            <button
              onClick={handleClose}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
            >
              <X size={22} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div
          style={{
            flex: 1,
            display: isMobile ? 'flex' : 'grid',
            gridTemplateColumns: isMobile
              ? undefined
              : listCollapsed
                ? '0px 0px 1fr'
                : `${sidebarWidth}px 6px 1fr`,
            flexDirection: isMobile ? 'column' : undefined,
            overflow: 'hidden',
          }}
        >
          {/* Left list (retrátil no mobile e desktop!) */}
          {(!listCollapsed || (isMobile && !selected)) && (
          <div
            style={{
              width: isMobile ? '100%' : undefined,
              flex: isMobile ? 1 : undefined,
              borderRight: isMobile ? 'none' : '1px solid var(--border-glass)',
              overflowY: 'auto',
              padding: '0.65rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
            }}
          >
            {messages.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', paddingBottom: '0.35rem', borderBottom: '1px solid var(--border-glass)' }}>
                <button
                  type="button"
                  onClick={() => {
                    if (checkedIds.length === messages.length) setCheckedIds([]);
                    else setCheckedIds(messages.map(m => m.id));
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    fontSize: '0.72rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                    padding: '0.2rem 0.25rem',
                  }}
                >
                  {checkedIds.length === messages.length ? <CheckSquare size={13} color="var(--gold-primary)" /> : <Square size={13} />}
                  <span>{checkedIds.length === messages.length ? 'Desmarcar' : 'Selecionar tudo'}</span>
                </button>
                {checkedIds.length > 0 && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => handleDeleteIds(checkedIds)}
                    style={{
                      background: 'rgba(239, 68, 68, 0.16)',
                      border: '1px solid rgba(239, 68, 68, 0.4)',
                      color: '#fca5a5',
                      borderRadius: '6px',
                      padding: '0.22rem 0.5rem',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: deleting ? 'wait' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                    }}
                  >
                    <Trash2 size={12} /> Excluir ({checkedIds.length})
                  </button>
                )}
              </div>
            )}
            {loading ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', padding: '0.5rem' }}>Carregando...</p>
            ) : messages.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', padding: '0.75rem' }}>
                Nenhuma mensagem na sua caixa de correio.
              </p>
            ) : (
              messages.map(m => {
                const isRead = m.readBy.includes(userId);
                const hasAttachments = !!(
                  (m.attachments?.coins || 0) > 0 ||
                  (m.attachments?.xp || 0) > 0 ||
                  (m.attachments?.items?.length || 0) > 0 ||
                  !!m.attachments?.bankCard
                );
                const isClaimed = m.claimedBy.includes(userId);
                const isSelected = m.id === selectedId;
                const isChecked = checkedIds.includes(m.id);
                return (
                  <div
                    key={m.id}
                    onClick={() => handleSelect(m)}
                    style={{
                      textAlign: 'left',
                      padding: '0.65rem 0.75rem',
                      borderRadius: '10px',
                      border: isSelected ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)',
                      background: isSelected ? 'rgba(255,255,255,0.07)' : 'var(--bg-card)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      position: 'relative',
                      opacity: isRead && !isSelected ? 0.56 : 1,
                      transition: 'opacity 0.2s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleChecked(m.id);
                          }}
                          title="Selecionar mensagem"
                          style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', color: isChecked ? 'var(--gold-primary)' : 'var(--text-secondary)' }}
                        >
                          {isChecked ? <CheckSquare size={14} /> : <Square size={14} />}
                        </button>
                        <span
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            color: m.senderType === 'bank' ? '#38bdf8' : 'var(--gold-primary)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {m.senderType === 'bank' ? <Landmark size={11} /> : <ShieldCheck size={11} />}
                          {m.senderName}
                        </span>
                      </div>
                      {!isRead && (
                        <span
                          style={{
                            width: '8px',
                            height: '8px',
                            borderRadius: '50%',
                            background: '#ef4444',
                            flexShrink: 0,
                          }}
                        />
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: '0.84rem',
                        fontWeight: isRead ? 600 : 800,
                        color: 'var(--text-primary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {m.title}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                      <span>{new Date(m.createdAt).toLocaleDateString('pt-BR')}</span>
                      {hasAttachments && (
                        <span style={{ color: isClaimed ? '#4ade80' : '#fbbf24', fontWeight: 700 }}>
                          {isClaimed ? '✓ Resgatado' : '🎁 Anexo'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
          )}

          {/* Divisória ajustável (desktop) */}
          {!isMobile && !listCollapsed && (
            <div
              onMouseDown={() => {
                resizingRef.current = true;
                document.body.style.cursor = 'col-resize';
              }}
              title="Arraste para ajustar a largura da lista"
              style={{
                width: '6px',
                cursor: 'col-resize',
                background: 'rgba(255,255,255,0.03)',
                borderRight: '1px solid var(--border-glass)',
                transition: 'background 0.15s',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = 'rgba(251,191,36,0.22)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.03)'; }}
            />
          )}

          {/* Right detail */}
          {(!isMobile || (listCollapsed && !!selected)) && (
          <div style={{ flex: isMobile ? 1 : undefined, padding: isMobile ? '0.9rem' : '1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.9rem', minWidth: 0 }}>
            {isMobile && (
              <button
                type="button"
                onClick={() => setListCollapsed(false)}
                style={{
                  alignSelf: 'flex-start',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.32rem 0.65rem',
                  borderRadius: '8px',
                  background: 'rgba(251, 191, 36, 0.12)',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                  color: 'var(--gold-primary)',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <ArrowLeft size={14} /> Voltar à lista ({messages.length})
              </button>
            )}
            {!selected ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--text-secondary)' }}>
                <Mail size={40} style={{ opacity: 0.35, marginBottom: '0.5rem' }} />
                <p style={{ margin: 0 }}>Selecione uma mensagem para ler.</p>
              </div>
            ) : (
              <>
                <div style={{ borderBottom: '1px solid var(--border-glass)', paddingBottom: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem' }}>
                  <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.35rem' }}>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          padding: '0.15rem 0.55rem',
                          borderRadius: '999px',
                          background: selected.senderType === 'bank' ? 'rgba(56,189,248,0.16)' : 'rgba(251,191,36,0.16)',
                          color: selected.senderType === 'bank' ? '#38bdf8' : 'var(--gold-primary)',
                        }}
                      >
                        {selected.senderName}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {new Date(selected.createdAt).toLocaleString('pt-BR')}
                      </span>
                    </div>
                    <h4 style={{ margin: 0, fontSize: isMobile ? '1.04rem' : '1.15rem', color: 'var(--text-primary)', wordBreak: 'break-word' }}>{selected.title}</h4>
                  </div>
                  {(() => {
                    const blockedByPrize = hasUnclaimedMailboxAttachments(selected, userId);
                    return (
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => handleDeleteIds([selected.id])}
                        title={blockedByPrize ? 'Resgate os prêmios anexados antes de excluir' : 'Excluir mensagem'}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          padding: '0.35rem 0.65rem',
                          borderRadius: '8px',
                          border: blockedByPrize ? '1px solid rgba(148,163,184,0.25)' : '1px solid rgba(239,68,68,0.4)',
                          background: blockedByPrize ? 'rgba(148,163,184,0.08)' : 'rgba(239,68,68,0.14)',
                          color: blockedByPrize ? 'var(--text-secondary)' : '#fca5a5',
                          cursor: 'pointer',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          flexShrink: 0,
                          opacity: blockedByPrize ? 0.65 : 1,
                        }}
                      >
                        <Trash2 size={13} /> Excluir
                      </button>
                    );
                  })()}
                </div>

                <div style={{ fontSize: '0.92rem', color: 'var(--text-primary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                  {selected.body}
                </div>

                {selected.attachments &&
                  ((selected.attachments.coins || 0) > 0 ||
                    (selected.attachments.xp || 0) > 0 ||
                    (selected.attachments.items?.length || 0) > 0 ||
                    !!selected.attachments.bankCard) && (
                    <div
                      style={{
                        marginTop: 'auto',
                        padding: '1rem',
                        borderRadius: '12px',
                        background: 'rgba(251, 191, 36, 0.08)',
                        border: '1px solid rgba(251, 191, 36, 0.35)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.75rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, color: 'var(--gold-primary)', fontSize: '0.88rem' }}>
                        <Gift size={16} /> Recompensas anexadas
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                        {selected.attachments.bankCard && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.35rem 0.7rem', borderRadius: '8px', background: 'rgba(56, 189, 248, 0.16)', border: '1px solid rgba(56, 189, 248, 0.4)', color: '#38bdf8', fontSize: '0.82rem', fontWeight: 700 }}>
                            💳 {selected.attachments.bankCard.cardTitle} ({selected.attachments.bankCard.cardNumberMasked})
                          </span>
                        )}
                        {(selected.attachments.coins || 0) > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.65rem', borderRadius: '8px', background: 'rgba(0,0,0,0.3)', color: '#fbbf24', fontSize: '0.82rem', fontWeight: 700 }}>
                            <Coins size={14} /> +{selected.attachments.coins} moedas
                          </span>
                        )}
                        {(selected.attachments.xp || 0) > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.65rem', borderRadius: '8px', background: 'rgba(0,0,0,0.3)', color: '#34d399', fontSize: '0.82rem', fontWeight: 700 }}>
                            <Star size={14} /> +{selected.attachments.xp} XP
                          </span>
                        )}
                        {(selected.attachments.items || []).map((it, idx) => (
                          <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.3rem 0.65rem', borderRadius: '8px', background: 'rgba(0,0,0,0.3)', color: '#e2e8f0', fontSize: '0.82rem', fontWeight: 700 }}>
                            {it.imageUrl ? <img src={it.imageUrl} alt={it.title} style={{ width: '18px', height: '18px', objectFit: 'contain' }} /> : <Package size={14} />}
                            {it.quantity}x {it.title}
                          </span>
                        ))}
                      </div>
                      {selected.claimedBy.includes(userId) ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#4ade80', fontWeight: 700, fontSize: '0.85rem' }}>
                          <CheckCircle2 size={16} /> Recursos já resgatados!
                        </div>
                      ) : (
                        <button
                          onClick={() => handleClaim(selected)}
                          disabled={claimingId === selected.id}
                          className="login-btn"
                          style={{
                            alignSelf: 'flex-start',
                            padding: '0.55rem 1.1rem',
                            background: 'var(--gold-primary)',
                            color: 'var(--text-on-gold, #000)',
                            border: 'none',
                            fontWeight: 800,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.4rem',
                          }}
                        >
                          <Gift size={16} /> {claimingId === selected.id ? 'Resgatando...' : 'Resgatar Anexos'}
                        </button>
                      )}
                    </div>
                  )}
              </>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
