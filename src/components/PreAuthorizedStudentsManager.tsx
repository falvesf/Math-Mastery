import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useTenant } from '../contexts/TenantContext';
import { useDialog } from '../contexts/DialogContext';
import { Plus, Trash2, Upload, Download, Loader2, Search, Users, Check, Clock, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import ImportStudentsModal from './ImportStudentsModal';
import { normalizeForComparison } from '../lib/nameValidation';

interface PreAuthorizedStudent {
  id: string;
  tenant_id: string;
  name: string;
  class_name: string;
  grade?: string;
  imported_from?: string;
  created_at?: string;
  rejected?: boolean;
}

interface ClassDef {
  id: string;
  name: string;
  color?: string;
}

export default function PreAuthorizedStudentsManager() {
  const { tenantId } = useTenant();
  const { showAlert, showConfirm } = useDialog();
  const [students, setStudents] = useState<PreAuthorizedStudent[]>([]);
  const [classes, setClasses] = useState<ClassDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterClass, setFilterClass] = useState('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'authorized' | 'waiting' | 'rejected'>('all');
  const [deepScanResult, setDeepScanResult] = useState<string | null>(null);
  const [authorizedUsers, setAuthorizedUsers] = useState<Array<{ normName: string; normRealName: string; rawName: string; classId: string; xp: number; hasAvatar: boolean; hasEntered: boolean }>>([]);
  const [authorizedNames, setAuthorizedNames] = useState<Set<string>>(new Set());

  // Form states for manual add
  const [newName, setNewName] = useState('');
  const [newClassName, setNewClassName] = useState('');

  useEffect(() => {
    fetchData();
  }, [tenantId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch pre-authorized students
      let studentsQuery = supabase.from('pre_authorized_students').select('*');
      if (tenantId) {
        studentsQuery = studentsQuery.eq('tenant_id', tenantId);
      } else {
        studentsQuery = studentsQuery.is('tenant_id', null);
      }
      const { data: studentsData, error: studentsError } = await studentsQuery.order('name');

      if (studentsError) throw studentsError;
      setStudents(studentsData || []);

      // Buscar alunos já cadastrados no sistema (autorizados) para a escola (incluindo character_name, avatar_config, turma e XP para pente fino)
      let usersQuery = supabase.from('users').select('*');
      if (tenantId) {
        const { data: memberRows } = await supabase.from('tenant_users').select('user_id').eq('tenant_id', tenantId);
        const memberIds = (memberRows || []).map((r: any) => r.user_id).filter(Boolean);
        usersQuery = memberIds.length > 0
          ? usersQuery.or(`tenant_id.eq.${tenantId},id.in.(${memberIds.join(',')})`)
          : usersQuery.eq('tenant_id', tenantId);
      } else {
        usersQuery = usersQuery.is('tenant_id', null);
      }
      const { data: usersData, error: usersError } = await usersQuery;
      if (usersError) {
        console.error('Erro ao buscar usuários para verificação de acesso:', usersError);
      }
      const names = new Set<string>();
      const parsedUsers: Array<{ normName: string; normRealName: string; rawName: string; classId: string; xp: number; hasAvatar: boolean; hasEntered: boolean }> = [];
      (usersData || []).forEach((u: any) => {
        const normName = u.name ? normalizeForComparison(u.name) : '';
        const realName = u.character_name || '';
        const normRealName = realName ? normalizeForComparison(realName) : '';
        if (normName) names.add(normName);
        if (normRealName) names.add(normRealName);
        const hasAvatar = Boolean(u.avatar_config && typeof u.avatar_config === 'object' && Object.keys(u.avatar_config).length > 0);
        const xp = Number(u.xp || 0);
        const hasEntered = hasAvatar || Boolean(u.last_login) || xp > 0;
        parsedUsers.push({
          normName,
          normRealName,
          rawName: realName ? `${u.name} (${realName})` : (u.name || ''),
          classId: String(u.class_id || ''),
          xp,
          hasAvatar,
          hasEntered,
        });
      });
      setAuthorizedNames(names);
      setAuthorizedUsers(parsedUsers);
      return { studentsList: studentsData || [], names, parsedUsers };

      // Fetch classes for this tenant
      let classesQuery = supabase.from('classes').select('*');
      if (tenantId) {
        classesQuery = classesQuery.or(`is_global.eq.true,tenant_id.eq.${tenantId}`);
      } else {
        classesQuery = classesQuery.is('tenant_id', null);
      }
      const { data: classesData, error: classesError } = await classesQuery.order('name');

      if (classesError) throw classesError;
      setClasses(classesData || []);
    } catch (err: any) {
      console.error('Erro ao carregar dados:', err);
      setStudents([]);
      setClasses([]);
      showAlert('Erro', 'Não foi possível carregar os dados. ' + (err?.message || ''));
    } finally {
      setLoading(false);
    }
  };

  const handleAddStudent = async () => {
    if (!newName.trim() || !newClassName.trim()) {
      showAlert('Erro', 'Preencha o nome e a turma do aluno.');
      return;
    }

    try {
      const { error } = await supabase.from('pre_authorized_students').insert({
        tenant_id: tenantId,
        name: newName.trim(),
        class_name: newClassName.trim(),
        imported_from: 'manual'
      });

      if (error) throw error;

      showAlert('Sucesso', `Aluno "${newName}" adicionado com sucesso!`);
      setNewName('');
      setNewClassName('');
      setShowAddModal(false);
      fetchData();
    } catch (err) {
      console.error('Erro ao adicionar aluno:', err);
      showAlert('Erro', 'Não foi possível adicionar o aluno.');
    }
  };

  const handleDeleteStudent = async (id: string, name: string) => {
    const confirmed = await showConfirm('Excluir Aluno', `Deseja excluir "${name}" da lista de pré-autorizados?`);
    if (!confirmed) return;

    try {
      const { error } = await supabase.from('pre_authorized_students').delete().eq('id', id);
      if (error) throw error;
      fetchData();
    } catch (err) {
      console.error('Erro ao excluir aluno:', err);
      showAlert('Erro', 'Não foi possível excluir o aluno.');
    }
  };

  const handleImportComplete = () => {
    setShowImportModal(false);
    fetchData();
  };

  const levenshtein = (a: string, b: string): number => {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
    for (let j = 1; j <= b.length; j++) {
      let prev = dp[0];
      dp[0] = j;
      for (let i = 1; i <= a.length; i++) {
        const temp = dp[i];
        dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
        prev = temp;
      }
    }
    return dp[a.length];
  };

  const findMatchedUser = (student: PreAuthorizedStudent, usersList = authorizedUsers) => {
    const norm = normalizeForComparison(student.name);
    const exact = usersList.find(u => u.normName === norm || (u.normRealName && u.normRealName === norm));
    if (exact) return { user: exact, fuzzy: false };
    // Pente fino: busca por erro de digitação (até 2 letras) ou primeiro+último nome compatível
    const parts = norm.split(/\s+/).filter(Boolean);
    const first = parts[0] || '';
    const last = parts.length > 1 ? parts[parts.length - 1] : '';
    const fuzzy = usersList.find(u => {
      const candidates = [u.normName, u.normRealName].filter(Boolean);
      return candidates.some(cand => {
        if (levenshtein(norm, cand) <= 2) return true;
        if (first.length >= 3 && last.length >= 3) {
          const cParts = cand.split(/\s+/).filter(Boolean);
          const cFirst = cParts[0] || '';
          const cLast = cParts.length > 1 ? cParts[cParts.length - 1] : '';
          return levenshtein(first, cFirst) <= 1 && levenshtein(last, cLast) <= 1;
        }
        return false;
      });
    });
    return fuzzy ? { user: fuzzy, fuzzy: true } : null;
  };

  const getStudentStatus = (student: PreAuthorizedStudent): 'rejected' | 'authorized' | 'waiting' => {
    if (student.rejected) return 'rejected';
    if (authorizedNames.has(normalizeForComparison(student.name)) || findMatchedUser(student)) return 'authorized';
    return 'waiting';
  };

  const baseFilteredStudents = students.filter(s => {
    const matchesSearch = !searchQuery || s.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesClass = filterClass === 'all' || s.class_name === filterClass;
    return matchesSearch && matchesClass;
  });

  const statusCounts = {
    all: baseFilteredStudents.length,
    authorized: baseFilteredStudents.filter(s => getStudentStatus(s) === 'authorized').length,
    waiting: baseFilteredStudents.filter(s => getStudentStatus(s) === 'waiting').length,
    rejected: baseFilteredStudents.filter(s => getStudentStatus(s) === 'rejected').length,
  };

  const filteredStudents = baseFilteredStudents.filter(s => {
    if (filterStatus === 'all') return true;
    return getStudentStatus(s) === filterStatus;
  });

  const uniqueClasses = [...new Set(students.map(s => s.class_name))].sort();

  const handleExportFiltered = () => {
    if (filteredStudents.length === 0) {
      showAlert('Lista vazia', 'Não há alunos no filtro atual para exportar.');
      return;
    }

    const statusLabelMap: Record<'authorized' | 'waiting' | 'rejected', string> = {
      authorized: 'Já autorizado',
      waiting: 'Aguardando primeiro acesso',
      rejected: 'Recusado',
    };

    const sorted = [...filteredStudents].sort((a, b) => {
      const clsCmp = (a.class_name || '').localeCompare(b.class_name || '', 'pt-BR', { numeric: true });
      if (clsCmp !== 0) return clsCmp;
      return (a.name || '').localeCompare(b.name || '', 'pt-BR');
    });

    const rows = sorted.map((student, idx) => {
      const status = getStudentStatus(student);
      const match = findMatchedUser(student);
      return {
        'Nº': idx + 1,
        'Nome do Aluno': student.name,
        'Turma': student.class_name || '-',
        'Status': statusLabelMap[status],
        'Conta no Sistema': match ? match.user.rawName : '-',
        'XP Atual': match ? match.user.xp : 0,
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 36 },
      { wch: 14 },
      { wch: 26 },
      { wch: 34 },
      { wch: 12 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Alunos');

    const statusSlug =
      filterStatus === 'waiting' ? 'Aguardando_Primeiro_Acesso'
      : filterStatus === 'authorized' ? 'Ja_Autorizados'
      : filterStatus === 'rejected' ? 'Recusados'
      : 'Todos';
    const classSlug = (filterClass === 'all' ? 'Todas_Turmas' : filterClass).replace(/[^a-zA-Z0-9_-]+/g, '_');
    XLSX.writeFile(wb, `Alunos_${statusSlug}_${classSlug}.xlsx`);
  };

  const runDeepScan = async () => {
    const fresh = await fetchData();
    const list = (fresh?.studentsList || students).filter(s => {
      const matchesSearch = !searchQuery || s.name.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesClass = filterClass === 'all' || s.class_name === filterClass;
      return matchesSearch && matchesClass;
    });
    const namesSet = fresh?.names || authorizedNames;
    const usersList = fresh?.parsedUsers || authorizedUsers;
    let authCount = 0;
    let waitingCount = 0;
    let rejectedCount = 0;
    let fuzzyHits = 0;
    let avatarConfirmed = 0;
    list.forEach(s => {
      if (s.rejected) {
        rejectedCount++;
        return;
      }
      const norm = normalizeForComparison(s.name);
      const match = findMatchedUser(s, usersList);
      if (namesSet.has(norm) || match) {
        authCount++;
        if (!namesSet.has(norm) && match?.fuzzy) fuzzyHits++;
        if (match?.user.hasAvatar) avatarConfirmed++;
      } else {
        waitingCount++;
      }
    });
    setDeepScanResult(
      `Pente fino concluído (${filterClass === 'all' ? 'Todas as turmas' : filterClass}): ${authCount} autorizado(s) (${avatarConfirmed} com avatar criado/modificado, ${fuzzyHits} recuperado(s) por grafia parecida), ${waitingCount} realmente sem primeiro acesso, ${rejectedCount} recusado(s).`
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.2rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Users size={20} color="var(--gold-primary)" /> Alunos Pré-autorizados
          </h3>
          <p style={{ margin: '0.25rem 0 0 0', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
            Alunos nesta lista terão acesso automático ao sistema.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            onClick={() => setShowImportModal(true)}
            style={{ padding: '0.5rem 1rem', background: 'rgba(59, 130, 246, 0.2)', color: '#3b82f6', border: '1px solid rgba(59, 130, 246, 0.3)', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}
          >
            <Upload size={16} /> Importar CSV/XLSX
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            style={{ padding: '0.5rem 1rem', background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000)', border: 'none', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 'bold' }}
          >
            <Plus size={16} /> Adicionar Aluno
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '200px', position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Buscar por nome..."
            style={{ width: '100%', padding: '0.5rem 0.75rem 0.5rem 2rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
          />
        </div>
        <select
          value={filterClass}
          onChange={e => setFilterClass(e.target.value)}
          style={{ padding: '0.5rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
        >
          <option value="all">Todas as Turmas</option>
          {uniqueClasses.map(cls => (
            <option key={cls} value={cls}>{cls}</option>
          ))}
        </select>
      </div>

      {/* Legenda clicável (filtra por status obedecendo a turma selecionada) + Pente Fino */}
      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.8rem' }}>
        <button
          type="button"
          onClick={() => setFilterStatus('all')}
          style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.35rem 0.7rem', borderRadius: '999px', border: filterStatus === 'all' ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)', background: filterStatus === 'all' ? 'rgba(239,189,57,0.16)' : 'rgba(255,255,255,0.03)', color: filterStatus === 'all' ? '#EFBD39' : 'var(--text-secondary)', cursor: 'pointer', fontWeight: filterStatus === 'all' ? 'bold' : 'normal' }}
        >
          Todos ({statusCounts.all})
        </button>
        <button
          type="button"
          onClick={() => setFilterStatus(prev => prev === 'authorized' ? 'all' : 'authorized')}
          style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.35rem 0.7rem', borderRadius: '999px', border: filterStatus === 'authorized' ? '1px solid #10b981' : '1px solid var(--border-glass)', background: filterStatus === 'authorized' ? 'rgba(16,185,129,0.18)' : 'rgba(255,255,255,0.03)', color: filterStatus === 'authorized' ? '#34d399' : 'var(--text-secondary)', cursor: 'pointer', fontWeight: filterStatus === 'authorized' ? 'bold' : 'normal' }}
        >
          <Check size={15} color="#10b981" /> Já autorizado ({statusCounts.authorized})
        </button>
        <button
          type="button"
          onClick={() => setFilterStatus(prev => prev === 'waiting' ? 'all' : 'waiting')}
          style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.35rem 0.7rem', borderRadius: '999px', border: filterStatus === 'waiting' ? '1px solid #f59e0b' : '1px solid var(--border-glass)', background: filterStatus === 'waiting' ? 'rgba(245,158,11,0.18)' : 'rgba(255,255,255,0.03)', color: filterStatus === 'waiting' ? '#fbbf24' : 'var(--text-secondary)', cursor: 'pointer', fontWeight: filterStatus === 'waiting' ? 'bold' : 'normal' }}
        >
          <Clock size={15} color="#f59e0b" /> Aguardando primeiro acesso ({statusCounts.waiting})
        </button>
        <button
          type="button"
          onClick={() => setFilterStatus(prev => prev === 'rejected' ? 'all' : 'rejected')}
          style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.35rem 0.7rem', borderRadius: '999px', border: filterStatus === 'rejected' ? '1px solid #ef4444' : '1px solid var(--border-glass)', background: filterStatus === 'rejected' ? 'rgba(239,68,68,0.18)' : 'rgba(255,255,255,0.03)', color: filterStatus === 'rejected' ? '#f87171' : 'var(--text-secondary)', cursor: 'pointer', fontWeight: filterStatus === 'rejected' ? 'bold' : 'normal' }}
        >
          <X size={15} color="#ef4444" /> Recusado ({statusCounts.rejected})
        </button>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleExportFiltered}
            disabled={filteredStudents.length === 0}
            title="Exportar a lista filtrada atual em Excel (XLSX) para enviar ao professor"
            style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.38rem 0.8rem', borderRadius: '8px', border: '1px solid rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.14)', color: '#6ee7b7', cursor: filteredStudents.length === 0 ? 'not-allowed' : 'pointer', fontWeight: 'bold', opacity: filteredStudents.length === 0 ? 0.5 : 1 }}
          >
            <Download size={14} /> Exportar XLSX ({filteredStudents.length})
          </button>
          <button
            type="button"
            onClick={runDeepScan}
            style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.38rem 0.8rem', borderRadius: '8px', border: '1px solid rgba(56,189,248,0.45)', background: 'rgba(56,189,248,0.14)', color: '#7dd3fc', cursor: 'pointer', fontWeight: 'bold' }}
          >
            <Search size={14} /> Passar Pente Fino
          </button>
        </div>
      </div>

      {deepScanResult && (
        <div style={{ padding: '0.6rem 0.9rem', borderRadius: '8px', border: '1px solid rgba(56,189,248,0.4)', background: 'rgba(56,189,248,0.1)', color: '#bae6fd', fontSize: '0.82rem' }}>
          {deepScanResult}
        </div>
      )}

      {/* Lista de alunos */}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '2rem' }}>
          <Loader2 className="spin" size={32} color="var(--gold-primary)" />
        </div>
      ) : filteredStudents.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
          <Users size={48} style={{ opacity: 0.3, marginBottom: '1rem' }} />
          <p>Nenhum aluno pré-autorizado encontrado.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {filteredStudents.map(student => (
            <div
              key={student.id}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem 1rem', background: 'rgba(0,0,0,0.2)', borderRadius: '8px', border: '1px solid var(--border-glass)' }}
            >
              <div>
                {(() => {
                  const status = getStudentStatus(student);
                  if (status === 'authorized') {
                    return <span title="Aluno já autorizado/cadastrado" style={{ marginRight: '0.5rem', verticalAlign: 'middle', display: 'inline-flex' }}><Check size={18} color="#10b981" /></span>;
                  }
                  if (status === 'rejected') {
                    return <span title="Aluno foi recusado" style={{ marginRight: '0.5rem', verticalAlign: 'middle', display: 'inline-flex' }}><X size={18} color="#ef4444" /></span>;
                  }
                  return <span title="Aguardando primeiro acesso" style={{ marginRight: '0.5rem', verticalAlign: 'middle', display: 'inline-flex' }}><Clock size={18} color="#f59e0b" /></span>;
                })()}
                <span style={{ fontWeight: 'bold', color: 'var(--text-primary)' }}>{student.name}</span>
                <span style={{ marginLeft: '1rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  {student.class_name}
                </span>
                {(() => {
                  const match = findMatchedUser(student);
                  if (match?.fuzzy) {
                    return (
                      <span style={{ marginLeft: '0.75rem', fontSize: '0.75rem', color: '#34d399', background: 'rgba(16,185,129,0.12)', padding: '0.15rem 0.5rem', borderRadius: '6px' }}>
                        ✓ Conta encontrada: {match.user.rawName} ({match.user.xp.toLocaleString('pt-BR')} XP)
                      </span>
                    );
                  }
                  return null;
                })()}
              </div>
              <button
                onClick={() => handleDeleteStudent(student.id, student.name)}
                style={{ background: 'transparent', border: 'none', color: 'var(--accent-red)', cursor: 'pointer', padding: '0.25rem' }}
                title="Excluir"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Modal de importação */}
      {showImportModal && (
        <ImportStudentsModal
          tenantId={tenantId!}
          onClose={() => setShowImportModal(false)}
          onComplete={handleImportComplete}
        />
      )}

      {/* Modal de adição manual */}
      {showAddModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10001 }}>
          <div className="glass-panel" style={{ width: '400px', maxWidth: '90vw', padding: '2rem', animation: 'slideUp 0.3s ease-out' }}>
            <h3 style={{ margin: '0 0 1.5rem 0', fontSize: '1.2rem', color: 'var(--text-primary)' }}>
              Adicionar Aluno
            </h3>
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Nome Completo</label>
              <input
                type="text"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="Nome do aluno"
                style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
              />
            </div>
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Turma</label>
              <select
                value={newClassName}
                onChange={e => setNewClassName(e.target.value)}
                style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
              >
                <option value="">Selecione uma turma</option>
                {classes.map(cls => (
                  <option key={cls.id} value={cls.name}>{cls.name}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <button
                onClick={() => setShowAddModal(false)}
                style={{ flex: 1, padding: '0.75rem', background: 'transparent', border: '1px solid var(--border-glass)', borderRadius: '8px', color: 'var(--text-secondary)', cursor: 'pointer' }}
              >
                Cancelar
              </button>
              <button
                onClick={handleAddStudent}
                style={{ flex: 1, padding: '0.75rem', background: 'var(--gold-primary)', border: 'none', borderRadius: '8px', color: 'var(--text-on-gold, #000)', cursor: 'pointer', fontWeight: 'bold' }}
              >
                Adicionar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
