import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Archive, Award, CheckCircle2, Lock, Package, ScrollText, Sparkles, X } from 'lucide-react';
import {
  loadStudentMemoryChests,
  redeemItemFromMemoryChest,
  type MemoryChestItem,
  type YearMemoryChest,
} from '../lib/yearRollover';
import { calculateBimesterXp, DEFAULT_WEIGHTS, hasBimesterGrades } from '../lib/gradebook';
import { getMinRankIndex, getRankForXp, RANKS, resolveMinRankName } from '../lib/ranks';

interface MemoryChestsModalProps {
  isOpen: boolean;
  onClose: () => void;
  studentId: string;
  tenantId: string;
  studentXp: number;
  studentClassId?: string;
  initialYear?: number | null;
  onItemRedeemed?: () => void;
}

export default function MemoryChestsModal({
  isOpen,
  onClose,
  studentId,
  tenantId,
  studentXp,
  studentClassId,
  initialYear,
  onItemRedeemed,
}: MemoryChestsModalProps) {
  const [chests, setChests] = useState<YearMemoryChest[]>([]);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [activeView, setActiveView] = useState<'items' | 'scroll'>('items');
  const [loading, setLoading] = useState(true);
  const [redeemingId, setRedeemingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    const list = await loadStudentMemoryChests(studentId, tenantId);
    setChests(list);
    if (list.length > 0) {
      if (initialYear && list.some(c => c.year === initialYear)) {
        setSelectedYear(initialYear);
      } else if (selectedYear === null || !list.some(c => c.year === selectedYear)) {
        setSelectedYear(list[0].year);
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    load();
  }, [isOpen, studentId, tenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen) return null;

  const activeChest = chests.find(c => c.year === selectedYear) || chests[0] || null;
  const currentRank = getRankForXp(studentXp, studentClassId);
  const currentRankIdx = Math.max(0, RANKS.findIndex(r => r.name === currentRank.name));

  const handleRedeem = async (item: MemoryChestItem) => {
    if (!activeChest) return;
    setRedeemingId(item.chestItemId);
    setFeedback(null);
    const res = await redeemItemFromMemoryChest({
      studentId,
      tenantId,
      year: activeChest.year,
      chestItemId: item.chestItemId,
      studentXp,
      studentClassId,
    });
    setRedeemingId(null);
    setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
    if (res.ok) {
      await load();
      onItemRedeemed?.();
    }
  };

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.82)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1200,
        padding: '1rem',
      }}
      onClick={onClose}
    >
      <div
        className="glass-panel"
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '880px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1px solid rgba(251, 191, 36, 0.45)',
        }}
      >
        {/* Cabeçalho fixo */}
        <div style={{ flexShrink: 0, padding: '1rem 1.35rem', borderBottom: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <Archive size={24} color="var(--gold-primary)" />
            <div>
              <h2 style={{ margin: 0, fontSize: '1.2rem', color: 'var(--gold-primary)' }}>Baús de Lembranças</h2>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Seus itens e conquistas dos anos anteriores. Resgate itens conforme sua patente atual ({currentRank.name}).
              </p>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <X size={22} />
          </button>
        </div>

        {/* Barra fixa de seleção de ano e guias (não rola junto com o conteúdo) */}
        {!loading && chests.length > 0 && (
          <div style={{ flexShrink: 0, padding: '0.85rem 1.35rem', borderBottom: '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: '0.65rem', background: 'rgba(0,0,0,0.16)' }}>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {chests.map(c => (
                <button
                  key={c.year}
                  onClick={() => { setSelectedYear(c.year); setFeedback(null); }}
                  className="login-btn"
                  style={{
                    padding: '0.45rem 0.9rem',
                    borderRadius: '10px',
                    background: activeChest?.year === c.year ? 'var(--gold-primary)' : 'var(--bg-card)',
                    color: activeChest?.year === c.year ? '#000' : 'var(--text-primary)',
                    fontWeight: 'bold',
                    border: '1px solid var(--border-glass)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                  }}
                >
                  <Archive size={16} /> {c.chestName}
                </button>
              ))}
            </div>

            {activeChest && (
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.65rem', padding: '0.7rem 0.95rem', borderRadius: '12px', background: 'rgba(251, 191, 36, 0.08)', border: '1px solid rgba(251, 191, 36, 0.25)' }}>
                <div style={{ fontSize: '0.86rem' }}>
                  <strong style={{ color: 'var(--gold-primary)' }}>{activeChest.chestName}</strong> • {activeChest.className} • Patente final: <strong>{activeChest.finalRank}</strong> ({Math.round(activeChest.finalXp).toLocaleString('pt-BR')} XP)
                </div>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => setActiveView('items')}
                    className="login-btn"
                    style={{
                      padding: '0.45rem 0.85rem',
                      fontSize: '0.84rem',
                      background: activeView === 'items' ? 'var(--gold-primary)' : 'transparent',
                      color: activeView === 'items' ? '#000' : 'var(--text-primary)',
                      border: '1px solid var(--border-glass)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <Package size={15} /> Itens Guardados ({activeChest.items.length})
                  </button>
                  <button
                    onClick={() => setActiveView('scroll')}
                    className="login-btn"
                    style={{
                      padding: '0.45rem 0.85rem',
                      fontSize: '0.84rem',
                      background: activeView === 'scroll' ? '#f59e0b' : 'transparent',
                      color: activeView === 'scroll' ? '#000' : 'var(--text-primary)',
                      border: '1px solid var(--border-glass)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <ScrollText size={15} /> Pergaminho de Conquistas ({activeChest.scroll.achievements.length})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div style={{ padding: '1.1rem 1.35rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {loading ? (
            <p style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>Carregando baús...</p>
          ) : chests.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-secondary)', border: '1px dashed var(--border-glass)', borderRadius: '12px' }}>
              <Archive size={40} style={{ opacity: 0.45, marginBottom: '0.6rem' }} />
              <p style={{ margin: 0 }}>Você ainda não possui baús de anos anteriores.</p>
            </div>
          ) : (
            <>
              {activeChest && (
                <>

                  {feedback && (
                    <div style={{ padding: '0.7rem 0.95rem', borderRadius: '8px', background: feedback.type === 'ok' ? 'rgba(34,197,94,0.14)' : 'rgba(239,68,68,0.14)', border: `1px solid ${feedback.type === 'ok' ? '#22c55e' : '#ef4444'}`, color: feedback.type === 'ok' ? '#4ade80' : '#fca5a5', fontSize: '0.86rem' }}>
                      {feedback.text}
                    </div>
                  )}

                  {/* VISUALIZAÇÃO 1: SLOTS SEPARADOS DE ITENS */}
                  {activeView === 'items' && (
                    activeChest.items.length === 0 ? (
                      <p style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '1.5rem' }}>
                        Nenhum item guardado neste baú.
                      </p>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.75rem' }}>
                        {activeChest.items.map(item => {
                          const minIdx = getMinRankIndex(item.minRank);
                          const locked = minIdx > 0 && currentRankIdx < minIdx;
                          const reqRankName = resolveMinRankName(item.minRank);

                          return (
                            <div
                              key={item.chestItemId}
                              style={{
                                padding: '0.85rem',
                                borderRadius: '12px',
                                border: item.redeemed ? '1px solid rgba(34,197,94,0.4)' : locked ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(251,191,36,0.4)',
                                background: 'rgba(0,0,0,0.28)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.6rem',
                                opacity: item.redeemed ? 0.72 : 1,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                                {item.itemImageUrl ? (
                                  <img src={item.itemImageUrl} alt={item.itemTitle} style={{ width: '48px', height: '48px', borderRadius: '8px', objectFit: 'contain', background: 'rgba(255,255,255,0.05)' }} />
                                ) : (
                                  <div style={{ width: '48px', height: '48px', borderRadius: '8px', background: 'rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <Sparkles size={20} color="var(--gold-primary)" />
                                  </div>
                                )}
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ fontWeight: 'bold', fontSize: '0.9rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {item.itemTitle}
                                  </div>
                                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                    {minIdx > 0 ? `Exige: ${reqRankName}` : 'Sem patente mínima'}
                                    {(item.quantity || 1) > 1 ? ` • x${item.quantity}` : ''}
                                  </div>
                                </div>
                              </div>

                              {item.redeemed ? (
                                <div style={{ fontSize: '0.8rem', color: '#4ade80', display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 'bold' }}>
                                  <CheckCircle2 size={15} /> Resgatado ao inventário
                                </div>
                              ) : locked ? (
                                <div style={{ fontSize: '0.78rem', color: '#f59e0b', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                  <Lock size={14} /> Alcance {reqRankName} para resgatar
                                </div>
                              ) : (
                                <button
                                  onClick={() => handleRedeem(item)}
                                  disabled={redeemingId === item.chestItemId}
                                  className="login-btn"
                                  style={{ padding: '0.45rem 0.75rem', fontSize: '0.82rem', background: 'var(--gold-primary)', color: '#000', fontWeight: 'bold', border: 'none' }}
                                >
                                  {redeemingId === item.chestItemId ? 'Resgatando...' : 'Resgatar para Equipar'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}

                  {/* VISUALIZAÇÃO 2: PERGAMINHO DE CONQUISTAS */}
                  {activeView === 'scroll' && (
                    <div
                      style={{
                        padding: '1.75rem 1.5rem',
                        borderRadius: '14px',
                        background: 'linear-gradient(180deg, #fef3c7 0%, #fde68a 100%)',
                        color: '#451a03',
                        border: '3px solid #b45309',
                        boxShadow: 'inset 0 0 36px rgba(180, 83, 9, 0.22)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '1rem',
                      }}
                    >
                      <div style={{ textAlign: 'center', borderBottom: '2px solid rgba(146, 64, 14, 0.3)', paddingBottom: '0.85rem' }}>
                        <ScrollText size={32} color="#92400e" style={{ marginBottom: '0.3rem' }} />
                        <h3 style={{ margin: 0, fontSize: '1.4rem', fontFamily: 'serif', color: '#78350f' }}>
                          {activeChest.scroll.title}
                        </h3>
                        <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.76rem', color: '#92400e', fontWeight: 600 }}>
                          Acessível desde o início • Item de lembrança não vendável
                        </p>
                        <p style={{ margin: '0.3rem 0 0 0', fontSize: '0.9rem', color: '#92400e' }}>
                          Turma: <strong>{activeChest.scroll.className}</strong> • Patente Alcançada: <strong>{activeChest.scroll.finalRank}</strong> • Total: <strong>{Math.round(activeChest.scroll.finalXp).toLocaleString('pt-BR')} XP</strong>
                        </p>
                      </div>

                      {/* Notas dos Bimestres do Ano */}
                      {activeChest.scroll.grades && (
                        <div style={{ background: 'rgba(255,255,255,0.65)', borderRadius: '10px', padding: '0.85rem', border: '1px solid rgba(146, 64, 14, 0.25)' }}>
                          <div style={{ fontWeight: 'bold', fontSize: '0.92rem', color: '#78350f', marginBottom: '0.5rem' }}>
                            Notas dos Bimestres ({activeChest.year})
                          </div>
                          <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', color: '#451a03' }}>
                              <thead>
                                <tr style={{ borderBottom: '1px solid rgba(146,64,14,0.25)', textAlign: 'center' }}>
                                  <th style={{ textAlign: 'left', padding: '0.35rem' }}>Bimestre</th>
                                  <th style={{ padding: '0.35rem' }}>P1</th>
                                  <th style={{ padding: '0.35rem' }}>P2</th>
                                  <th style={{ padding: '0.35rem' }}>TB1</th>
                                  <th style={{ padding: '0.35rem' }}>TB2</th>
                                  <th style={{ padding: '0.35rem' }}>Extra</th>
                                  <th style={{ textAlign: 'right', padding: '0.35rem' }}>XP</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(['b1', 'b2', 'b3', 'b4'] as const).map((key, idx) => {
                                  const bim = activeChest.scroll.grades?.[key];
                                  const weights = activeChest.scroll.gradeWeights || DEFAULT_WEIGHTS;
                                  const has = hasBimesterGrades(bim);
                                  const bimXp = has ? calculateBimesterXp(bim, weights) : 0;
                                  const fmt = (v: any) => (v !== null && v !== undefined && String(v).trim() !== '' ? String(v) : '-');
                                  return (
                                    <tr key={key} style={{ borderBottom: '1px solid rgba(146,64,14,0.12)', textAlign: 'center' }}>
                                      <td style={{ textAlign: 'left', padding: '0.35rem', fontWeight: 'bold' }}>{idx + 1}º Bimestre</td>
                                      <td style={{ padding: '0.35rem' }}>{fmt(bim?.p1)}</td>
                                      <td style={{ padding: '0.35rem' }}>{fmt(bim?.p2)}</td>
                                      <td style={{ padding: '0.35rem' }}>{fmt(bim?.tb1)}</td>
                                      <td style={{ padding: '0.35rem' }}>{fmt(bim?.tb2)}</td>
                                      <td style={{ padding: '0.35rem' }}>{fmt(bim?.extra)}</td>
                                      <td style={{ textAlign: 'right', padding: '0.35rem', fontWeight: 'bold' }}>
                                        {has ? `${Math.round(bimXp).toLocaleString('pt-BR')} XP` : '-'}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {activeChest.scroll.achievements.length === 0 ? (
                        <p style={{ textAlign: 'center', color: '#92400e', fontStyle: 'italic' }}>
                          Nenhuma conquista registrada neste ano.
                        </p>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '340px', overflowY: 'auto', paddingRight: '0.25rem' }}>
                          {activeChest.scroll.achievements.map((ach, idx) => (
                            <div
                              key={ach.id || idx}
                              style={{
                                padding: '0.65rem 0.9rem',
                                borderRadius: '8px',
                                background: 'rgba(255, 255, 255, 0.55)',
                                border: '1px solid rgba(146, 64, 14, 0.25)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '0.75rem',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                                <Award size={18} color="#b45309" />
                                <div>
                                  <div style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>{ach.title}</div>
                                  {ach.subtitle && (
                                    <div style={{ fontSize: '0.78rem', color: '#78350f' }}>{ach.subtitle}</div>
                                  )}
                                </div>
                              </div>
                              {ach.badgeText && (
                                <span style={{ fontSize: '0.78rem', fontWeight: 'bold', color: '#92400e', whiteSpace: 'nowrap' }}>
                                  {ach.badgeText}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
