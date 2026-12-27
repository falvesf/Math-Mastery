import { useEffect, useState } from 'react';
import { X, Newspaper, Clock, CalendarCheck, Coins, UserCheck, UserMinus, RefreshCw } from 'lucide-react';
import MonsterThumb from './MonsterThumb';
import {
  CARETAKER_TRAITS, dismissCaretaker, fetchDailyNewspaperClassifieds,
  getCaretakerWorkStatus, hireCaretaker, resolveWorkingCaretakerNpc, syncPlayerActiveCaretaker,
  type RanchCaretakerNpc,
} from '../lib/ranchCaretakers';
import { supabase } from '../lib/supabase';
import { getRealUtcMs } from '../lib/serverTime';

interface CaretakerClassifiedsModalProps {
  isOpen: boolean;
  onClose: () => void;
  studentId: string;
  studentName: string;
  tenantId: string | null;
  onContractChanged: (caretaker: RanchCaretakerNpc | null, message?: string) => void;
}

export default function CaretakerClassifiedsModal({
  isOpen,
  onClose,
  studentId,
  studentName,
  tenantId,
  onContractChanged,
}: CaretakerClassifiedsModalProps) {
  const [loading, setLoading] = useState(false);
  const [activeCaretaker, setActiveCaretaker] = useState<RanchCaretakerNpc | null>(null);
  const [offers, setOffers] = useState<RanchCaretakerNpc[]>([]);
  const [poolStats, setPoolStats] = useState({ totalAvailable: 0, totalPool: 0 });
  const [coins, setCoins] = useState<number>(0);
  const [hoursByNpc, setHoursByNpc] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const loadData = async () => {
    if (!studentId) return;
    setLoading(true);
    try {
      const nowMs = getRealUtcMs();
      const [syncRes, newsRes, uRes] = await Promise.all([
        syncPlayerActiveCaretaker({ studentId, tenantId, nowMs }),
        fetchDailyNewspaperClassifieds({ studentId, tenantId, nowMs }),
        supabase.from('users').select('coins').eq('id', studentId).maybeSingle(),
      ]);
      setActiveCaretaker(syncRes.caretaker);
      setOffers(newsRes.offers);
      setPoolStats({ totalAvailable: newsRes.totalAvailable, totalPool: newsRes.totalPool });
      setCoins(Number(uRes.data?.coins || 0));
      if (syncRes.autoRenewMsg) setFeedback(syncRes.autoRenewMsg);
    } catch { /* noop */ }
    setLoading(false);
  };

  useEffect(() => {
    if (isOpen) {
      setFeedback('');
      loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, studentId, tenantId]);

  if (!isOpen) return null;

  const handleHire = async (npc: RanchCaretakerNpc, mode: 'hourly' | 'daily_recurring') => {
    setBusyId(npc.id);
    setFeedback('');
    const hrs = Math.max(1, Math.min(12, Number(hoursByNpc[npc.id]) || 4));
    const res = await hireCaretaker({
      tenantId,
      caretakerId: npc.id,
      studentId,
      studentName,
      mode,
      hours: hrs,
    });
    setBusyId(null);
    setFeedback(res.message);
    if (res.ok && res.caretaker) {
      setActiveCaretaker(res.caretaker);
      if (res.newBalance !== undefined) setCoins(res.newBalance);
      onContractChanged(res.caretaker, res.message);
      loadData();
    } else {
      loadData();
    }
  };

  const handleDismiss = async () => {
    if (!activeCaretaker) return;
    if (!window.confirm(`Demitir ${activeCaretaker.name}?\n\nAtenção: o valor já pago NÃO será devolvido, e o(a) trabalhador(a) voltará para os classificados da cidade.`)) return;
    setBusyId(activeCaretaker.id);
    const res = await dismissCaretaker({ tenantId, caretakerId: activeCaretaker.id, studentId });
    setBusyId(null);
    setFeedback(res.message);
    if (res.ok) {
      setActiveCaretaker(null);
      onContractChanged(null, res.message);
      loadData();
    }
  };

  const todayLabel = new Date(getRealUtcMs()).toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo',
  });

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1350,
        background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(5px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14,
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          width: '100%', maxWidth: 880, maxHeight: '90vh', overflowY: 'auto',
          borderRadius: 14,
          background: '#f5efe0',
          color: '#1f2937',
          border: '3px solid #78350f',
          boxShadow: '0 24px 60px rgba(0,0,0,0.6)',
          padding: '18px 20px',
          fontFamily: 'Georgia, "Times New Roman", serif',
        }}
      >
        {/* Cabeçalho estilo Jornal Rural */}
        <div style={{ borderBottom: '3px double #451a03', paddingBottom: 10, marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Newspaper size={30} color="#78350f" />
              <div>
                <div style={{ fontSize: '0.68rem', letterSpacing: 1.5, textTransform: 'uppercase', color: '#78350f', fontWeight: 700 }}>
                  Edição Diária · {todayLabel}
                </div>
                <h2 style={{ margin: 0, fontSize: '1.45rem', color: '#291509', letterSpacing: 0.4 }}>
                  DIÁRIO RURAL — CLASSIFICADOS DE CUIDADORES
                </h2>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'system-ui, sans-serif' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0.28rem 0.65rem', borderRadius: 999, background: '#fef3c7', border: '1px solid #d97706', color: '#92400e', fontWeight: 800, fontSize: '0.78rem' }}>
                <Coins size={14} /> {coins.toLocaleString('pt-BR')} moedas
              </span>
              <button onClick={loadData} title="Atualizar classificados" style={{ padding: '0.32rem', borderRadius: 8, background: '#e7dcc5', border: '1px solid #b45309', color: '#451a03', cursor: 'pointer', display: 'inline-flex' }}>
                <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              </button>
              <button onClick={onClose} style={{ padding: '0.32rem', borderRadius: 8, background: '#451a03', border: 'none', color: '#fef3c7', cursor: 'pointer', display: 'inline-flex' }}>
                <X size={16} />
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 6, fontSize: '0.75rem', color: '#57534e', fontFamily: 'system-ui, sans-serif' }}>
            <span>Analise os traços e valores antes de contratar: cada candidato possui personalidade e pontualidade sorteadas hoje!</span>
            <b>Vagas livres na região: {poolStats.totalAvailable}/{poolStats.totalPool}</b>
          </div>
        </div>

        {feedback && (
          <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: '#fef3c7', border: '1px solid #d97706', color: '#78350f', fontFamily: 'system-ui, sans-serif', fontSize: '0.8rem', fontWeight: 700 }}>
            {feedback}
          </div>
        )}

        {/* Cuidador Ativo do Jogador */}
        {activeCaretaker && (() => {
          const st = getCaretakerWorkStatus(activeCaretaker);
          const c = activeCaretaker.contract!;
          const working = resolveWorkingCaretakerNpc(activeCaretaker) || activeCaretaker;
          const leave = activeCaretaker.medicalLeave;
          return (
            <div style={{ marginBottom: 16, padding: 12, borderRadius: 10, background: leave ? '#fffbeb' : '#ecfdf5', border: leave ? '2px solid #d97706' : '2px solid #059669', fontFamily: 'system-ui, sans-serif' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ width: 68, height: 68, borderRadius: 10, background: '#064e3b18', border: leave ? '1px solid #d97706' : '1px solid #10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                  <MonsterThumb
                    thumbKey={`ct_active_${working.id}_${JSON.stringify(working.avatarConfig)}`}
                    avatarConfig={working.avatarConfig}
                    slim={working.gender === 'female'}
                    size={64}
                    transparentBg
                  />
                </div>
                <div style={{ flex: 1, minWidth: 210 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <UserCheck size={16} color={leave ? '#b45309' : '#059669'} />
                    <strong style={{ fontSize: '0.98rem', color: leave ? '#78350f' : '#065f46' }}>
                      {leave ? `${working.name} (Substituto temporário de ${activeCaretaker.name})` : activeCaretaker.name}
                    </strong>
                    <span style={{ fontSize: '0.7rem', padding: '0.12rem 0.48rem', borderRadius: 999, background: st.onDuty ? '#10b981' : '#f59e0b', color: '#fff', fontWeight: 700 }}>
                      {st.statusNote}
                    </span>
                  </div>
                  {leave && (
                    <div style={{ marginTop: 4, padding: '4px 8px', borderRadius: 6, background: '#fef3c7', border: '1px solid #f59e0b', color: '#92400e', fontSize: '0.73rem' }}>
                      🚑 <b>{activeCaretaker.name}</b> está de licença médica ({leave.injury.label}) até <b>{new Date(leave.endsAt).toLocaleDateString('pt-BR')}</b>.
                      {' '}Chance de retorno: <b>{leave.returnChancePct}%</b> (senão <b>{working.name}</b> assume em definitivo!).
                    </div>
                  )}
                  <div style={{ fontSize: '0.76rem', color: '#047857', marginTop: 3 }}>
                    {c.mode === 'daily_recurring'
                      ? `Contrato Diário Recorrente (${activeCaretaker.dailyRate} moedas/dia · pago hoje)`
                      : `Contrato por Hora (${c.hoursBooked}h contratadas · termina às ${new Date(c.expiresAt!).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })})`}
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                    {working.traits.map(tid => {
                      const tr = CARETAKER_TRAITS[tid];
                      if (!tr) return null;
                      return (
                        <span key={tid} title={tr.description} style={{ fontSize: '0.69rem', fontWeight: 700, padding: '0.14rem 0.45rem', borderRadius: 6, background: tr.positive ? '#d1fae5' : '#fee2e2', color: tr.positive ? '#065f46' : '#991b1b', border: tr.positive ? '1px solid #34d399' : '1px solid #f87171' }}>
                          {tr.label}
                        </span>
                      );
                    })}
                    {(working.injuries || []).map(inj => (
                      <span key={inj.id} title={inj.cause} style={{ fontSize: '0.69rem', fontWeight: 700, padding: '0.14rem 0.45rem', borderRadius: 6, background: '#ffe4e6', color: '#9f1239', border: '1px solid #fda4af' }}>
                        🩹 {inj.label}
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  disabled={busyId === activeCaretaker.id}
                  onClick={handleDismiss}
                  style={{ padding: '0.45rem 0.78rem', borderRadius: 8, background: '#dc2626', border: 'none', color: '#fff', fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <UserMinus size={14} /> Demitir (sem reembolso)
                </button>
              </div>
            </div>
          );
        })()}

        {/* Colunas de Classificados (3 opções aleatórias do dia) */}
        {loading ? (
          <div style={{ textAlign: 'center', padding: '2rem', fontFamily: 'system-ui, sans-serif', color: '#78350f' }}>
            Folheando os classificados de hoje...
          </div>
        ) : offers.length === 0 ? (
          <div style={{ padding: 20, borderRadius: 10, border: '2px dashed #b45309', background: '#ede4d0', textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
            <strong style={{ fontSize: '0.96rem', color: '#78350f', display: 'block', marginBottom: 6 }}>
              📭 Todos os cuidadores da cidade já estão empregados hoje!
            </strong>
            <span style={{ fontSize: '0.8rem', color: '#57534e' }}>
              Os cuidadores são limitados e exclusivos por jogador. Aguarde algum contrato encerrar ou volte em outros dias para conferir novos anúncios!
            </span>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 12, fontFamily: 'system-ui, sans-serif' }}>
            {offers.map(npc => {
              const hrs = Math.max(1, Math.min(12, Number(hoursByNpc[npc.id]) || 4));
              const hrTotal = npc.hourlyRate * hrs;
              const st = getCaretakerWorkStatus(npc);
              const disabled = Boolean(activeCaretaker) || busyId === npc.id;
              return (
                <div
                  key={npc.id}
                  style={{
                    padding: 12, borderRadius: 10,
                    background: '#fffdf7',
                    border: '2px solid #92400e',
                    display: 'flex', flexDirection: 'column', gap: 8,
                    boxShadow: '3px 3px 0 #d6c5a3',
                  }}
                >
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', borderBottom: '1px dashed #d6c5a3', paddingBottom: 8 }}>
                    <div style={{ width: 72, height: 72, borderRadius: 8, background: '#f5efe0', border: '1px solid #b45309', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                      <MonsterThumb
                        thumbKey={`news_npc_${npc.id}_${JSON.stringify(npc.avatarConfig)}`}
                        avatarConfig={npc.avatarConfig}
                        slim={npc.gender === 'female'}
                        size={68}
                        transparentBg
                      />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#291509', fontFamily: 'Georgia, serif' }}>{npc.name}</div>
                      <div style={{ fontSize: '0.72rem', color: '#78350f', fontWeight: 600 }}>
                        {npc.gender === 'female' ? '♀️ Cuidadora' : '♂️ Cuidador'} · Expediente ~{st.arrivalStr}–{st.departureStr}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: '#57534e', marginTop: 2, lineHeight: 1.3 }}>{npc.bio}</div>
                    </div>
                  </div>

                  {/* Traços sorteados hoje */}
                  <div>
                    <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', color: '#78350f', marginBottom: 4 }}>
                      Características de hoje:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {npc.traits.map(tid => {
                        const tr = CARETAKER_TRAITS[tid];
                        if (!tr) return null;
                        return (
                          <div
                            key={tid}
                            title={tr.description}
                            style={{
                              fontSize: '0.69rem', fontWeight: 700, padding: '0.16rem 0.45rem', borderRadius: 6,
                              background: tr.positive ? '#dcfce7' : '#fee2e2',
                              color: tr.positive ? '#166534' : '#991b1b',
                              border: tr.positive ? '1px solid #86efac' : '1px solid #fca5a5',
                            }}
                          >
                            {tr.label}
                          </div>
                        );
                      })}
                      {(npc.injuries || []).map(inj => (
                        <div key={inj.id} title={inj.cause} style={{ fontSize: '0.69rem', fontWeight: 700, padding: '0.16rem 0.45rem', borderRadius: 6, background: '#ffe4e6', color: '#9f1239', border: '1px solid #fda4af' }}>
                          🩹 {inj.label}
                        </div>
                      ))}
                    </div>
                    <div style={{ fontSize: '0.67rem', color: '#57534e', marginTop: 4, lineHeight: 1.35 }}>
                      {npc.traits.map(t => CARETAKER_TRAITS[t]?.description).filter(Boolean).join(' ')}
                    </div>
                  </div>

                  {/* Opções de Contratação (Pago na hora!) */}
                  <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 6, borderTop: '1px solid #e7dcc5' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <label style={{ fontSize: '0.71rem', color: '#451a03', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Clock size={12} /> Horas:
                      </label>
                      <select
                        value={hrs}
                        onChange={e => setHoursByNpc(prev => ({ ...prev, [npc.id]: Number(e.target.value) }))}
                        style={{ padding: '0.18rem 0.35rem', borderRadius: 6, border: '1px solid #b45309', background: '#fff', color: '#1f2937', fontSize: '0.72rem' }}
                      >
                        {[1, 2, 3, 4, 6, 8, 10, 12].map(h => <option key={h} value={h}>{h}h ({npc.hourlyRate * h}m)</option>)}
                      </select>
                      <button
                        disabled={disabled}
                        onClick={() => handleHire(npc, 'hourly')}
                        style={{
                          flex: 1, padding: '0.32rem 0.5rem', borderRadius: 7, border: 'none',
                          background: disabled ? '#d6d3d1' : '#b45309', color: '#fff',
                          fontWeight: 700, fontSize: '0.72rem', cursor: disabled ? 'not-allowed' : 'pointer',
                        }}
                      >
                        Contratar {hrs}h ({hrTotal}m)
                      </button>
                    </div>

                    <button
                      disabled={disabled}
                      onClick={() => handleHire(npc, 'daily_recurring')}
                      style={{
                        width: '100%', padding: '0.38rem 0.6rem', borderRadius: 7, border: 'none',
                        background: disabled ? '#d6d3d1' : '#15803d', color: '#fff',
                        fontWeight: 800, fontSize: '0.74rem', cursor: disabled ? 'not-allowed' : 'pointer',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                      }}
                    >
                      <CalendarCheck size={14} /> Dia Inteiro Recorrente ({npc.dailyRate} moedas/dia)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
