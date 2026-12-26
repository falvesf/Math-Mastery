import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Archive, ArrowRight, CalendarClock, CheckCircle2, MessageSquareOff, RotateCcw, ShieldAlert, Trophy } from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { useDialog } from '../contexts/DialogContext';
import {
  buildDefaultClassPromotions,
  cleanupPostRolloverStudents,
  executeTenantYearRollover,
  loadRolloverRecord,
  needsTenantYearRollover,
  restoreClassesFromMemoryChests,
  type ClassPromotionMapping,
  type YearRolloverRecord,
} from '../lib/yearRollover';

interface AdminYearRolloverManagerProps {
  students: UserData[];
  schoolClasses: { id: string; name: string }[];
  onRefreshStudents?: () => void;
}

export default function AdminYearRolloverManager({
  students,
  schoolClasses,
  onRefreshStudents,
}: AdminYearRolloverManagerProps) {
  const { tenantId, tenant } = useTenant();
  const { userData } = useAuth();
  const { showAlert, showConfirm } = useDialog();

  const currentYear = new Date().getFullYear();
  const [closingYear, setClosingYear] = useState<number>(currentYear);
  const [newYear, setNewYear] = useState<number>(currentYear + 1);
  const [record, setRecord] = useState<YearRolloverRecord | null>(null);
  const [promotions, setPromotions] = useState<ClassPromotionMapping[]>([]);
  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [cleaningPending, setCleaningPending] = useState(false);
  const [promptInfo, setPromptInfo] = useState<{ needed: boolean; closingYear: number; targetYear: number } | null>(null);
  const [promptDismissed, setPromptDismissed] = useState(false);

  const sortedClasses = useMemo(
    () => [...schoolClasses].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' })),
    [schoolClasses]
  );

  const orphanClassNames = useMemo(() => {
    const known = new Set(sortedClasses.map(c => c.name.trim().toLowerCase()));
    const orphans = new Set<string>();
    students.forEach(s => {
      if (s.role !== 'student') return;
      const cid = (s.classId || '').trim();
      if (!cid || cid === 'Ex-alunos' || cid === 'Sem Turma') return;
      if (!known.has(cid.toLowerCase())) orphans.add(cid);
    });
    return Array.from(orphans).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  }, [students, sortedClasses]);

  useEffect(() => {
    setPromotions(buildDefaultClassPromotions(sortedClasses, orphanClassNames));
  }, [sortedClasses, orphanClassNames]);

  useEffect(() => {
    if (!tenantId) return;
    const dismissKey = `rollover_prompt_dismissed_${tenantId}_${currentYear}`;
    try {
      setPromptDismissed(sessionStorage.getItem(dismissKey) === '1');
    } catch {
      setPromptDismissed(false);
    }
    loadRolloverRecord(tenantId).then(rec => {
      setRecord(rec);
      if (rec?.activeAcademicYear) {
        setClosingYear(rec.activeAcademicYear);
        setNewYear(rec.activeAcademicYear + 1);
      }
    });
    needsTenantYearRollover(tenantId).then(res => {
      setPromptInfo(res);
      if (res.needed) {
        setClosingYear(res.closingYear);
        setNewYear(res.targetYear);
      }
    });
  }, [tenantId, currentYear]);

  const studentCount = useMemo(
    () => students.filter(s => s.role === 'student').length,
    [students]
  );

  const updateTargetClass = (sourceClassId: string, targetClassId: string) => {
    const targetCls = sortedClasses.find(c => c.id === targetClassId) || null;
    setPromotions(prev =>
      prev.map(p =>
        p.sourceClassId === sourceClassId
          ? {
              ...p,
              targetClassId: targetCls ? targetCls.id : null,
              targetClassName: targetCls ? targetCls.name : null,
            }
          : p
      )
    );
  };

  const handleExecuteRollover = async () => {
    if (!tenantId) return;
    const confirmed1 = await showConfirm(
      `Virada de Ano (${closingYear} → ${newYear})`,
      `Tem certeza que deseja executar a virada do ano letivo para "${tenant?.name || 'esta escola'}"?\n\nIsso irá:\n• Guardar todos os itens e conquistas de ${closingYear} no "Baú ${closingYear}" de cada aluno\n• Zerar XP, patentes e atributos dos ${studentCount} alunos\n• Promover as turmas conforme a tabela configurada\n• Desativar todas as missões ativas\n• Arquivar e limpar o chat de ${closingYear}`
    );
    if (!confirmed1) return;

    const confirmed2 = await showConfirm(
      'Confirmação Final',
      `Esta ação inicia oficialmente o ano letivo de ${newYear} neste Tenant. Deseja prosseguir agora?`
    );
    if (!confirmed2) return;

    setRunning(true);
    setProgressPct(2);
    setProgressText('Iniciando virada de ano...');

    const res = await executeTenantYearRollover({
      tenantId,
      closingYear,
      newYear,
      adminId: userData?.uid,
      promotions,
      onProgress: (label, pct) => {
        setProgressText(label);
        setProgressPct(pct);
      },
    });

    setRunning(false);
    if (res.ok) {
      const updatedRec = await loadRolloverRecord(tenantId);
      setRecord(updatedRec);
      setPromptInfo({ needed: false, closingYear: newYear, targetYear: newYear });
      onRefreshStudents?.();
      await showAlert(
        `Ano Letivo ${newYear} Iniciado!`,
        `Virada concluída com sucesso!\n\n• Alunos processados: ${res.studentsProcessed}\n• Missões desativadas: ${res.questsDeactivated}\n• Mensagens de chat arquivadas: ${res.chatMessagesArchived}`
      );
    } else {
      await showAlert('Erro na Virada de Ano', res.error || 'Ocorreu um erro ao executar a virada de ano.');
    }
  };

  const handleCleanupPending = async () => {
    if (!tenantId) return;
    const refClosingYear = record?.lastRolledOverFrom || closingYear;
    const confirmed = await showConfirm(
      'Zerar Pré-autorizados e Pendentes',
      `Deseja arquivar e zerar o XP dos alunos pré-autorizados (e contas vinculadas em tenant_users) de "${tenant?.name || 'esta escola'}", aplicando também a promoção das turmas configurada ao lado?`
    );
    if (!confirmed) return;

    setCleaningPending(true);
    setProgressPct(5);
    setProgressText('Iniciando limpeza dos pendentes...');
    const res = await cleanupPostRolloverStudents({
      tenantId,
      closingYear: refClosingYear,
      promotions,
      onProgress: (label, pct) => {
        setProgressText(label);
        setProgressPct(pct);
      },
    });
    setCleaningPending(false);

    if (res.ok) {
      onRefreshStudents?.();
      await showAlert(
        'Limpeza Concluída!',
        `• Contas de alunos zeradas/promovidas: ${res.usersReset}\n• Registros de XP pré-autorizados zerados: ${res.preAuthXpResetCount}\n• Turmas pré-autorizadas atualizadas: ${res.preAuthPromoted}`
      );
    } else {
      await showAlert('Erro na Limpeza', res.error || 'Não foi possível concluir a limpeza.');
    }
  };

  const handleRestoreClassesFromChest = async () => {
    if (!tenantId) return;
    const refClosingYear = record?.lastRolledOverFrom || closingYear;
    const confirmed = await showConfirm(
      `Restaurar Turmas pelo Baú ${refClosingYear}`,
      `Esta ação lê a turma original de ${refClosingYear} salva no Baú de cada aluno e aplica apenas 1 promoção conforme a tabela ao lado (ex: quem era 8º ano em ${refClosingYear} vai para 9º ano; quem era 6º vai para 7º).\n\nDeseja corrigir as turmas agora?`
    );
    if (!confirmed) return;

    setCleaningPending(true);
    setProgressPct(5);
    setProgressText(`Lendo Baús de ${refClosingYear}...`);
    const res = await restoreClassesFromMemoryChests({
      tenantId,
      closingYear: refClosingYear,
      promotions,
      onProgress: (label, pct) => {
        setProgressText(label);
        setProgressPct(pct);
      },
    });
    setCleaningPending(false);

    if (res.ok) {
      onRefreshStudents?.();
      await showAlert(
        'Turmas Restauradas!',
        `• Baús verificados: ${res.totalChecked}\n• Alunos com turma corrigida: ${res.updatedCount}`
      );
    } else {
      await showAlert('Erro na Restauração', res.error || 'Não foi possível restaurar as turmas.');
    }
  };

  return (
    <div style={{ animation: 'fadeIn 0.3s ease-out', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {promptInfo?.needed && !promptDismissed && (
        <div
          className="glass-panel"
          style={{
            padding: '1.15rem 1.35rem',
            border: '2px solid var(--gold-primary)',
            background: 'rgba(251, 191, 36, 0.14)',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
          }}
        >
          <div style={{ flex: '1 1 280px' }}>
            <div style={{ fontWeight: 800, fontSize: '1.02rem', color: 'var(--gold-primary)', marginBottom: '0.2rem' }}>
              📅 O ano virou para {promptInfo.targetYear}!
            </div>
            <div style={{ fontSize: '0.88rem', color: 'var(--text-primary)', lineHeight: 1.45 }}>
              A escola <strong>{tenant?.name || 'deste tenant'}</strong> ainda está no ano letivo de <strong>{promptInfo.closingYear}</strong>. Deseja iniciar a virada de ano agora?
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                setPromptDismissed(true);
                try { sessionStorage.setItem(`rollover_prompt_dismissed_${tenantId}_${currentYear}`, '1'); } catch {}
              }}
              className="login-btn"
              style={{ padding: '0.55rem 0.95rem', background: 'var(--btn-bg)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontWeight: 600 }}
            >
              Lembrar depois
            </button>
            <button
              type="button"
              onClick={handleExecuteRollover}
              disabled={running}
              className="login-btn"
              style={{ padding: '0.55rem 1.1rem', background: 'var(--gold-primary)', border: 'none', color: 'var(--text-on-gold, #000)', fontWeight: 800 }}
            >
              Iniciar Virada ({promptInfo.closingYear} → {promptInfo.targetYear})
            </button>
          </div>
        </div>
      )}

      {/* Cabeçalho */}
      <div
        className="glass-panel"
        style={{
          padding: '1.35rem 1.5rem',
          border: '1px solid rgba(251, 191, 36, 0.45)',
          background: 'linear-gradient(135deg, rgba(251, 191, 36, 0.1), rgba(15, 23, 42, 0.65))',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.4rem', display: 'flex', alignItems: 'center', gap: '0.6rem', color: 'var(--gold-primary)' }}>
            <CalendarClock size={26} />
            Virada de Ano Letivo — {tenant?.name || 'Escola'}
          </h2>
          <p style={{ margin: '0.35rem 0 0 0', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            Execute somente quando o novo ano letivo começar. Tudo permanece intacto até você confirmar a virada.
          </p>
        </div>

        {record?.lastRolledOverFrom && (
          <div style={{ padding: '0.55rem 0.95rem', borderRadius: '10px', border: '1px solid rgba(34, 197, 94, 0.4)', background: 'rgba(34, 197, 94, 0.1)', fontSize: '0.84rem', color: '#4ade80' }}>
            Última virada: <strong>{record.lastRolledOverFrom} → {record.activeAcademicYear}</strong>
          </div>
        )}
      </div>

      {/* Resumo do que acontece */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
        <div className="glass-panel" style={{ padding: '1rem', display: 'flex', gap: '0.7rem', alignItems: 'flex-start' }}>
          <Archive size={20} color="#fbbf24" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '0.84rem' }}>
            <strong>Baú {closingYear} + Pergaminho</strong>
            <div style={{ color: 'var(--text-secondary)' }}>Itens são desequipados e guardados no Baú {closingYear}; conquistas vão para o Pergaminho.</div>
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '1rem', display: 'flex', gap: '0.7rem', alignItems: 'flex-start' }}>
          <RotateCcw size={20} color="#a855f7" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '0.84rem' }}>
            <strong>Patentes, XP, Moedas & Atributos</strong>
            <div style={{ color: 'var(--text-secondary)' }}>Os {studentCount} alunos voltam para 0 XP, Sem Patente e atributos zerados; moedas vão para o Banco (liberado em Ouro).</div>
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '1rem', display: 'flex', gap: '0.7rem', alignItems: 'flex-start' }}>
          <Trophy size={20} color="#38bdf8" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '0.84rem' }}>
            <strong>Missões, Notas, Bestiário & Rankings</strong>
            <div style={{ color: 'var(--text-secondary)' }}>Missões desativadas; Planilha de Notas arquivada e zerada (notas salvas no Pergaminho); Bestiário, Dano e Arcade zerados.</div>
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '1rem', display: 'flex', gap: '0.7rem', alignItems: 'flex-start' }}>
          <MessageSquareOff size={20} color="#22c55e" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '0.84rem' }}>
            <strong>Chat Arquivado</strong>
            <div style={{ color: 'var(--text-secondary)' }}>Mensagens de {closingYear} são arquivadas e o chat inicia limpo em {newYear}.</div>
          </div>
        </div>
      </div>

      {/* Configuração dos anos e Promoção de Turmas */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
        <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--gold-primary)' }}>1. Anos Letivos</h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                Ano que está encerrando (Nome do Baú)
              </label>
              <input
                type="number"
                value={closingYear}
                onChange={e => setClosingYear(Number(e.target.value) || currentYear)}
                style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                Novo Ano Letivo
              </label>
              <input
                type="number"
                value={newYear}
                onChange={e => setNewYear(Number(e.target.value) || currentYear + 1)}
                style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
              />
            </div>
          </div>

          <div style={{ padding: '0.9rem', borderRadius: '10px', border: '1px solid rgba(245, 158, 11, 0.35)', background: 'rgba(245, 158, 11, 0.08)', fontSize: '0.84rem', color: '#fde68a', display: 'flex', gap: '0.6rem', alignItems: 'flex-start' }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              As séries/turmas cadastradas continuam existindo. Alunos da última série (ex: <strong>9º ano</strong>) ficarão <strong>Sem Turma</strong>, e os novos alunos que vierem para a série inicial (ex: 6º ano) farão cadastro normalmente.
            </div>
          </div>

          {(running || cleaningPending) && (
            <div style={{ padding: '0.9rem', borderRadius: '10px', border: '1px solid var(--gold-primary)', background: 'rgba(0,0,0,0.35)' }}>
              <div style={{ fontSize: '0.86rem', color: 'var(--gold-primary)', marginBottom: '0.4rem' }}>{progressText} ({progressPct}%)</div>
              <div style={{ height: '8px', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                <div style={{ width: `${progressPct}%`, height: '100%', background: 'var(--gold-primary)', transition: 'width 0.25s ease' }} />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleExecuteRollover}
            disabled={running || cleaningPending}
            className="login-btn"
            style={{
              marginTop: 'auto',
              padding: '0.8rem 1.25rem',
              background: running ? 'rgba(255,255,255,0.1)' : 'linear-gradient(135deg, #f59e0b, #b45309)',
              color: running ? 'var(--text-secondary)' : '#000',
              fontWeight: 'bold',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
            }}
          >
            <ShieldAlert size={18} />
            {running ? 'Executando Virada de Ano...' : `Executar Virada de Ano (${closingYear} → ${newYear})`}
          </button>

          <button
            type="button"
            onClick={handleCleanupPending}
            disabled={running || cleaningPending}
            className="login-btn"
            style={{
              padding: '0.65rem 1rem',
              background: 'rgba(56, 189, 248, 0.14)',
              color: '#7dd3fc',
              fontWeight: 600,
              fontSize: '0.86rem',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.45rem',
            }}
          >
            <RotateCcw size={16} />
            {cleaningPending ? 'Processando...' : 'Zerar Pré-autorizados / Pendentes na Virada'}
          </button>

          {record?.lastRolledOverFrom && (
            <button
              type="button"
              onClick={handleRestoreClassesFromChest}
              disabled={running || cleaningPending}
              className="login-btn"
              style={{
                padding: '0.65rem 1rem',
                background: 'rgba(16, 185, 129, 0.14)',
                color: '#6ee7b7',
                fontWeight: 600,
                fontSize: '0.86rem',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.45rem',
              }}
            >
              <Archive size={16} />
              {`Corrigir Turmas pelo Baú ${record.lastRolledOverFrom}`}
            </button>
          )}
        </div>

        {/* Tabela de Promoção das Turmas */}
        <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--gold-primary)' }}>2. Mapeamento de Promoção das Turmas</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{promotions.length} séries</span>
          </div>

          {promotions.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>Nenhuma turma cadastrada neste Tenant.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {promotions.map(p => (
                <div
                  key={p.sourceClassId}
                  style={{
                    padding: '0.65rem 0.8rem',
                    borderRadius: '10px',
                    border: '1px solid var(--border-glass)',
                    background: 'rgba(0,0,0,0.2)',
                    display: 'grid',
                    gridTemplateColumns: '1fr auto 1fr',
                    alignItems: 'center',
                    gap: '0.6rem',
                  }}
                >
                  <div style={{ fontWeight: 'bold', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <CheckCircle2 size={14} color="var(--gold-primary)" /> {p.sourceClassName}
                  </div>
                  <ArrowRight size={16} color="var(--text-secondary)" />
                  <select
                    value={p.targetClassId || '__none__'}
                    onChange={e => updateTargetClass(p.sourceClassId, e.target.value === '__none__' ? '' : e.target.value)}
                    style={{
                      padding: '0.45rem 0.6rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-glass)',
                      background: 'rgba(0,0,0,0.45)',
                      color: p.targetClassId ? '#4ade80' : '#f87171',
                      fontSize: '0.85rem',
                      fontWeight: 'bold',
                    }}
                  >
                    <option value="__none__">Sem Turma (Formado / Saiu)</option>
                    {sortedClasses.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
