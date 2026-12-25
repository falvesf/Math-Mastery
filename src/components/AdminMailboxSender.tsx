import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Mail, Send, Trash2, Gift, Search, ChevronDown, Check, Package, Users, X } from 'lucide-react';
import { sendMailboxMessage, type MailboxAttachmentItem } from '../lib/mailbox';
import { useDialog } from '../contexts/DialogContext';
import { RARITY_COLORS } from './ItemTooltip';
import ItemIcon from './ItemIcon';
import SkinBuffIcon from './SkinBuffIcon';
import { resolveClassEntry, resolveClassName, getClassBadgeStyle } from '../lib/classResolution';

export interface MailboxStoreItemOption {
  id: string;
  title: string;
  imageUrl?: string;
  type?: string;
  rarity?: string;
  itemCategory?: string;
  gameEffect?: string;
  minecraftHeadValue?: string;
  unlockedSkinId?: string;
  buffDurationDays?: number;
  gameModelUrl?: string;
  modelTextureUrl?: string;
  avatarPart?: string;
  backColor?: string;
  isGlobal?: boolean;
  tenantId?: string | null;
  importedFromId?: string;
}

interface AdminMailboxSenderProps {
  tenantId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  classes: { id: string; name: string; color?: string }[];
  students: { uid: string; name: string; characterName?: string; classId?: string; role?: string }[];
  storeItems: MailboxStoreItemOption[];
}

const RARITY_ORDER: Record<string, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  mestre: 4,
  legendary: 5,
};

const RARITY_LABELS: Record<string, string> = {
  common: 'Comum',
  uncommon: 'Incomum',
  rare: 'Raro',
  epic: 'Épico',
  mestre: 'Mestre',
  legendary: 'Lendário',
};

const TYPE_GROUPS: { key: string; label: string }[] = [
  { key: 'equippable', label: '⚔️ Equipáveis' },
  { key: 'consumable', label: '🧪 Consumíveis' },
  { key: 'material', label: '🪨 Materiais & Forja' },
  { key: 'ranch', label: '🐾 Rancho & Pets' },
  { key: 'other', label: '📦 Outros / Licenças' },
];

function classifyItemGroup(item: MailboxStoreItemOption): string {
  const t = String(item.type || '').toLowerCase();
  const eff = String(item.gameEffect || '').toLowerCase();
  const cat = String(item.itemCategory || '').toLowerCase();
  const title = String(item.title || '').toLowerCase();

  if (t === 'ranch' || (eff.startsWith('ranch') && eff !== 'ranch_license')) return 'ranch';
  if (
    t === 'equippable' ||
    ['weapon', 'armor', 'shield', 'helmet', 'boots', 'legs', 'chestplate', 'tool', 'pickaxe'].includes(cat)
  ) {
    return 'equippable';
  }
  if (['forge_material', 'forge_scroll', 'break_material', 'fuse_material'].includes(eff) || cat === 'material') {
    return 'material';
  }
  if (eff.includes('bazar') || eff === 'ranch_license' || title.includes('licença') || title.includes('caixa de presente')) {
    return 'other';
  }
  if (t === 'consumable') return 'consumable';
  if (t === 'other' || cat === 'none' || !t) return 'material';
  return 'other';
}

export default function AdminMailboxSender({
  tenantId,
  senderId,
  senderName,
  senderRole,
  classes,
  students,
  storeItems,
}: AdminMailboxSenderProps) {
  const { showToast } = useDialog();
  const [targetType, setTargetType] = useState<'all' | 'class' | 'user'>('all');
  const [targetClass, setTargetClass] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [studentPickerOpen, setStudentPickerOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState<string>('all');
  const studentPickerRef = useRef<HTMLDivElement>(null);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [coins, setCoins] = useState('');
  const [xp, setXp] = useState('');
  const [items, setItems] = useState<MailboxAttachmentItem[]>([]);
  const [sending, setSending] = useState(false);

  // Organized multi-select item picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [rarityFilter, setRarityFilter] = useState<string>('all');
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
      if (studentPickerRef.current && !studentPickerRef.current.contains(e.target as Node)) {
        setStudentPickerOpen(false);
      }
    };
    if (pickerOpen || studentPickerOpen) document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [pickerOpen, studentPickerOpen]);

  // Deduplica itens da loja (prioriza cópia local do tenant sobre cópia global/duplicada)
  const dedupedStoreItems = useMemo(() => {
    const byKey = new Map<string, MailboxStoreItemOption>();
    const sorted = [...storeItems].sort((a, b) => {
      const aLocal = a.tenantId === tenantId ? 0 : 1;
      const bLocal = b.tenantId === tenantId ? 0 : 1;
      return aLocal - bLocal;
    });
    for (const it of sorted) {
      const key = `${(it.title || '').trim().toLowerCase()}|${(it.type || '').toLowerCase()}|${(it.rarity || 'common').toLowerCase()}`;
      if (!byKey.has(key)) {
        byKey.set(key, it);
      }
    }
    return Array.from(byKey.values());
  }, [storeItems, tenantId]);

  const selectedStudentSet = useMemo(() => new Set(selectedStudentIds), [selectedStudentIds]);

  const groupedStudentsByClass = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    const onlyStudents = students.filter(s => !s.role || s.role === 'student');
    const byClass = new Map<string, typeof onlyStudents>();

    for (const s of onlyStudents) {
      const cls = resolveClassName(s.classId, classes) || 'Sem Turma';
      if (studentClassFilter !== 'all' && cls !== studentClassFilter) continue;
      if (q) {
        const match =
          (s.name || '').toLowerCase().includes(q) ||
          (s.characterName || '').toLowerCase().includes(q) ||
          cls.toLowerCase().includes(q);
        if (!match) continue;
      }
      if (!byClass.has(cls)) byClass.set(cls, []);
      byClass.get(cls)!.push(s);
    }

    const orderedClassNames = [
      ...classes.map(c => c.name).filter(name => byClass.has(name)),
      ...Array.from(byClass.keys())
        .filter(name => !classes.some(c => c.name === name) && name !== 'Sem Turma')
        .sort((a, b) => a.localeCompare(b, 'pt-BR')),
      ...(byClass.has('Sem Turma') ? ['Sem Turma'] : []),
    ];

    return orderedClassNames.map(clsName => ({
      className: clsName,
      classObj: resolveClassEntry(clsName, classes),
      students: (byClass.get(clsName) || []).sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', 'pt-BR')
      ),
    }));
  }, [students, classes, studentSearch, studentClassFilter]);

  const selectedIds = useMemo(() => new Set(items.map(i => i.itemId)), [items]);

  const groupedFilteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    const filtered = dedupedStoreItems.filter(it => {
      const grp = classifyItemGroup(it);
      const rar = (it.rarity || 'common').toLowerCase();
      if (typeFilter !== 'all' && grp !== typeFilter) return false;
      if (rarityFilter !== 'all' && rar !== rarityFilter) return false;
      if (!q) return true;
      const rLabel = (RARITY_LABELS[rar] || rar).toLowerCase();
      const gLabel = (TYPE_GROUPS.find(g => g.key === grp)?.label || grp).toLowerCase();
      return (
        (it.title || '').toLowerCase().includes(q) ||
        rLabel.includes(q) ||
        gLabel.includes(q)
      );
    });

    const groups: { key: string; label: string; items: MailboxStoreItemOption[] }[] = [];
    for (const g of TYPE_GROUPS) {
      const inGroup = filtered
        .filter(it => classifyItemGroup(it) === g.key)
        .sort((a, b) => {
          const ra = RARITY_ORDER[(a.rarity || 'common').toLowerCase()] ?? 0;
          const rb = RARITY_ORDER[(b.rarity || 'common').toLowerCase()] ?? 0;
          if (ra !== rb) return ra - rb;
          return (a.title || '').localeCompare(b.title || '', 'pt-BR');
        });
      if (inGroup.length > 0) {
        groups.push({ key: g.key, label: g.label, items: inGroup });
      }
    }
    return groups;
  }, [dedupedStoreItems, itemSearch, typeFilter, rarityFilter]);

  const toggleItemSelection = (it: MailboxStoreItemOption) => {
    if (selectedIds.has(it.id)) {
      setItems(prev => prev.filter(x => x.itemId !== it.id));
    } else {
      setItems(prev => [
        ...prev,
        { itemId: it.id, title: it.title, imageUrl: it.imageUrl, quantity: 1 },
      ]);
    }
  };

  const toggleStudentSelection = (uid: string) => {
    setSelectedStudentIds(prev =>
      prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
    );
  };

  const updateItemQuantity = (itemId: string, qty: number) => {
    const safeQty = Math.max(1, Math.min(99, Math.floor(qty) || 1));
    setItems(prev => prev.map(x => (x.itemId === itemId ? { ...x, quantity: safeQty } : x)));
  };

  const handleSend = async () => {
    if (!title.trim() || !body.trim()) {
      showToast('Informe título e mensagem.', 'error');
      return;
    }
    if (targetType === 'class' && !targetClass) {
      showToast('Selecione a turma destinatária.', 'error');
      return;
    }
    if (targetType === 'user' && selectedStudentIds.length === 0) {
      showToast('Selecione pelo menos um aluno.', 'error');
      return;
    }
    setSending(true);
    try {
      const c = Math.max(0, Math.floor(Number(coins) || 0));
      const x = Math.max(0, Math.floor(Number(xp) || 0));
      const attachments =
        c > 0 || x > 0 || items.length > 0
          ? { coins: c || undefined, xp: x || undefined, items: items.length > 0 ? items : undefined }
          : undefined;
      const sType = senderRole === 'teacher' ? 'teacher' : 'admin';
      const sName = `${senderName} (${senderRole === 'teacher' ? 'Professor' : 'Administração'})`;

      if (targetType === 'user') {
        const results = await Promise.all(
          selectedStudentIds.map(uid =>
            sendMailboxMessage({
              tenantId,
              senderType: sType,
              senderName: sName,
              senderId,
              targetType: 'user',
              targetValue: uid,
              title: title.trim(),
              body: body.trim(),
              attachments,
            })
          )
        );
        const failed = results.find(r => !r.ok);
        if (!failed) {
          showToast(`Mensagem enviada para ${selectedStudentIds.length} aluno(s)!`, 'success');
          setTitle('');
          setBody('');
          setCoins('');
          setXp('');
          setItems([]);
          setSelectedStudentIds([]);
        } else {
          showToast(failed.error || 'Erro ao enviar mensagem.', 'error');
        }
      } else {
        const res = await sendMailboxMessage({
          tenantId,
          senderType: sType,
          senderName: sName,
          senderId,
          targetType,
          targetValue: targetType === 'all' ? undefined : targetClass,
          title: title.trim(),
          body: body.trim(),
          attachments,
        });
        if (res.ok) {
          showToast('Mensagem enviada para o Correio dos alunos!', 'success');
          setTitle('');
          setBody('');
          setCoins('');
          setXp('');
          setItems([]);
        } else {
          showToast(res.error || 'Erro ao enviar mensagem.', 'error');
        }
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Mail size={20} color="var(--gold-primary)" />
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--text-primary)' }}>Correio Geral / Caixa de Mensagens</h3>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Envie avisos e, opcionalmente, anexe moedas, XP ou itens da loja para os alunos resgatarem.
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem', alignItems: 'start' }}>
        <div>
          <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>Destinatários</label>
          <select
            value={targetType}
            onChange={e => {
              setTargetType(e.target.value as any);
              setTargetClass('');
              setSelectedStudentIds([]);
            }}
            style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
          >
            <option value="all">Todos os alunos da escola</option>
            <option value="class">Uma turma específica</option>
            <option value="user">Selecionar aluno(s) específico(s)</option>
          </select>
        </div>

        {targetType === 'class' && (
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>Turma</label>
            <select
              value={targetClass}
              onChange={e => setTargetClass(e.target.value)}
              style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
            >
              <option value="">Selecione a turma...</option>
              {classes.map(c => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>
        )}

        {targetType === 'user' && (
          <div ref={studentPickerRef} style={{ position: 'relative' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
              Aluno(s) ({selectedStudentIds.length} selecionado{selectedStudentIds.length === 1 ? '' : 's'})
            </label>
            <button
              type="button"
              onClick={() => setStudentPickerOpen(o => !o)}
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: '8px',
                background: 'var(--bg-dark)',
                border: studentPickerOpen ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)',
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                fontSize: '0.85rem',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <Users size={15} color="var(--gold-primary)" />
                {selectedStudentIds.length > 0
                  ? `${selectedStudentIds.length} aluno(s) selecionado(s)`
                  : 'Buscar e selecionar alunos...'}
              </span>
              <ChevronDown size={15} style={{ transform: studentPickerOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0 }} />
            </button>

            {studentPickerOpen && (
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 'calc(100% + 6px)',
                  zIndex: 210,
                  background: 'var(--bg-dark)',
                  border: '1px solid var(--border-glass)',
                  borderRadius: '10px',
                  boxShadow: '0 16px 36px rgba(0,0,0,0.65)',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: '360px',
                }}
              >
                <div style={{ padding: '0.6rem', borderBottom: '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: '0.45rem', background: 'rgba(255,255,255,0.02)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.35rem 0.6rem', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border-glass)' }}>
                    <Search size={14} color="var(--text-secondary)" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={e => setStudentSearch(e.target.value)}
                      placeholder="Buscar por nome, apelido ou turma..."
                      style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-primary)', fontSize: '0.82rem' }}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setStudentClassFilter('all')}
                      style={{ padding: '0.18rem 0.5rem', borderRadius: '999px', border: '1px solid var(--border-glass)', background: studentClassFilter === 'all' ? 'var(--gold-primary)' : 'transparent', color: studentClassFilter === 'all' ? '#000' : 'var(--text-secondary)', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      Todas
                    </button>
                    {classes.map(c => {
                      const active = studentClassFilter === c.name;
                      const bStyle = getClassBadgeStyle(c.color, 'solid');
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setStudentClassFilter(c.name)}
                          style={{
                            padding: '0.18rem 0.55rem',
                            borderRadius: '999px',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            ...(active
                              ? bStyle
                              : {
                                  background: 'transparent',
                                  color: 'var(--text-secondary)',
                                  border: `1px solid ${c.color || 'var(--border-glass)'}`,
                                }),
                          }}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ overflowY: 'auto', flex: 1 }}>
                  {groupedStudentsByClass.length === 0 ? (
                    <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                      Nenhum aluno encontrado.
                    </div>
                  ) : (
                    groupedStudentsByClass.map(group => {
                      const badgeStyle = group.classObj?.color
                        ? getClassBadgeStyle(group.classObj.color, 'solid')
                        : { background: '#475569', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', textShadow: 'none' };
                      return (
                        <div key={group.className}>
                          <div style={{ padding: '0.38rem 0.7rem', background: 'rgba(255,255,255,0.04)', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'sticky', top: 0, backdropFilter: 'blur(6px)' }}>
                            <span style={{ ...badgeStyle, padding: '0.12rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                              {group.className}
                            </span>
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{group.students.length} aluno(s)</span>
                          </div>
                          {group.students.map(s => {
                            const isSel = selectedStudentSet.has(s.uid);
                            return (
                              <button
                                key={s.uid}
                                type="button"
                                onClick={() => toggleStudentSelection(s.uid)}
                                style={{
                                  width: '100%',
                                  padding: '0.45rem 0.7rem',
                                  background: isSel ? 'rgba(251, 191, 36, 0.12)' : 'transparent',
                                  border: 'none',
                                  borderBottom: '1px solid rgba(255,255,255,0.04)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.55rem',
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                <span
                                  style={{
                                    width: '17px',
                                    height: '17px',
                                    borderRadius: '4px',
                                    border: isSel ? 'none' : '1px solid var(--border-glass)',
                                    background: isSel ? 'var(--gold-primary)' : 'transparent',
                                    color: '#000',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                  }}
                                >
                                  {isSel && <Check size={12} strokeWidth={3} />}
                                </span>
                                <span style={{ flex: 1, fontSize: '0.83rem', color: 'var(--text-primary)', fontWeight: isSel ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {s.name}
                                  {s.characterName && (
                                    <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}> ({s.characterName})</span>
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {selectedStudentIds.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.45rem' }}>
                {selectedStudentIds.map(uid => {
                  const st = students.find(x => x.uid === uid);
                  if (!st) return null;
                  const clsObj = resolveClassEntry(st.classId, classes);
                  const bStyle = clsObj?.color ? getClassBadgeStyle(clsObj.color, 'solid') : { background: '#475569', color: '#fff', border: '1px solid var(--border-glass)' };
                  return (
                    <span key={uid} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.18rem 0.5rem', borderRadius: '999px', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border-glass)', fontSize: '0.74rem', color: 'var(--text-primary)' }}>
                      <span style={{ ...bStyle, padding: '0.05rem 0.4rem', borderRadius: '999px', fontSize: '0.66rem', fontWeight: 700 }}>
                        {clsObj?.name || st.classId || 'S/T'}
                      </span>
                      <span>{st.name}</span>
                      <button type="button" onClick={() => toggleStudentSelection(uid)} style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: 0, display: 'inline-flex' }}>
                        <X size={12} />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div>
        <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>Assunto / Título</label>
        <input
          type="text"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Ex: Aviso importante da semana ou Premiação especial"
          style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
        />
      </div>

      <div>
        <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>Mensagem</label>
        <textarea
          rows={4}
          value={body}
          onChange={e => setBody(e.target.value)}
          placeholder="Escreva a mensagem que aparecerá no Correio dos alunos..."
          style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', resize: 'vertical' }}
        />
      </div>

      <div style={{ padding: '0.9rem', borderRadius: '10px', background: 'rgba(251, 191, 36, 0.06)', border: '1px solid rgba(251, 191, 36, 0.25)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: 'var(--gold-primary)' }}>
          <Gift size={15} /> Anexos Opcionais (para resgate)
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.65rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Moedas</label>
            <input type="number" min={0} value={coins} onChange={e => setCoins(e.target.value)} placeholder="0" style={{ width: '100%', padding: '0.5rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>XP</label>
            <input type="number" min={0} value={xp} onChange={e => setXp(e.target.value)} placeholder="0" style={{ width: '100%', padding: '0.5rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
          </div>
        </div>

        {/* Seletor múltiplo organizado por Tipo e Raridade com ícones */}
        <div ref={pickerRef} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setPickerOpen(o => !o)}
            style={{
              width: '100%',
              padding: '0.6rem 0.8rem',
              borderRadius: '8px',
              background: 'var(--bg-dark)',
              border: pickerOpen ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
              fontSize: '0.86rem',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <Package size={16} color="var(--gold-primary)" />
              {items.length > 0
                ? `${items.length} item(ns) selecionado(s) — clique para adicionar ou remover`
                : 'Selecionar itens da loja (múltipla escolha por tipo e raridade)...'}
            </span>
            <ChevronDown size={16} style={{ transform: pickerOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
          </button>

          {pickerOpen && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: 'calc(100% + 6px)',
                zIndex: 200,
                background: 'var(--bg-dark)',
                border: '1px solid var(--border-glass)',
                borderRadius: '10px',
                boxShadow: '0 16px 36px rgba(0,0,0,0.65)',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                maxHeight: '380px',
              }}
            >
              {/* Busca + Filtros */}
              <div style={{ padding: '0.65rem', borderBottom: '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'rgba(255,255,255,0.02)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', padding: '0.4rem 0.65rem', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border-glass)' }}>
                  <Search size={15} color="var(--text-secondary)" />
                  <input
                    type="text"
                    value={itemSearch}
                    onChange={e => setItemSearch(e.target.value)}
                    placeholder="Buscar por nome, tipo ou raridade..."
                    style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-primary)', fontSize: '0.84rem' }}
                  />
                </div>
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setTypeFilter('all')}
                    style={{ padding: '0.2rem 0.55rem', borderRadius: '999px', border: '1px solid var(--border-glass)', background: typeFilter === 'all' ? 'var(--gold-primary)' : 'transparent', color: typeFilter === 'all' ? '#000' : 'var(--text-secondary)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Todos
                  </button>
                  {TYPE_GROUPS.map(g => (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => setTypeFilter(g.key)}
                      style={{ padding: '0.2rem 0.55rem', borderRadius: '999px', border: '1px solid var(--border-glass)', background: typeFilter === g.key ? 'var(--gold-primary)' : 'transparent', color: typeFilter === g.key ? '#000' : 'var(--text-secondary)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {g.label}
                    </button>
                  ))}
                  <select
                    value={rarityFilter}
                    onChange={e => setRarityFilter(e.target.value)}
                    style={{ marginLeft: 'auto', padding: '0.2rem 0.45rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: '0.74rem' }}
                  >
                    <option value="all">Todas raridades</option>
                    {Object.entries(RARITY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Lista agrupada */}
              <div style={{ overflowY: 'auto', flex: 1 }}>
                {groupedFilteredItems.length === 0 ? (
                  <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
                    Nenhum item encontrado com esses filtros.
                  </div>
                ) : (
                  groupedFilteredItems.map(group => (
                    <div key={group.key}>
                      <div style={{ padding: '0.4rem 0.75rem', background: 'rgba(255,255,255,0.04)', fontSize: '0.74rem', fontWeight: 800, color: 'var(--text-secondary)', borderBottom: '1px solid rgba(255,255,255,0.05)', position: 'sticky', top: 0, backdropFilter: 'blur(6px)' }}>
                        {group.label} ({group.items.length})
                      </div>
                      {group.items.map(it => {
                        const isSelected = selectedIds.has(it.id);
                        const rarKey = (it.rarity || 'common').toLowerCase();
                        const rColor = RARITY_COLORS[rarKey] || '#9ca3af';
                        const rLabel = RARITY_LABELS[rarKey] || 'Comum';
                        return (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => toggleItemSelection(it)}
                            style={{
                              width: '100%',
                              padding: '0.45rem 0.75rem',
                              background: isSelected ? 'rgba(251, 191, 36, 0.12)' : 'transparent',
                              border: 'none',
                              borderBottom: '1px solid rgba(255,255,255,0.04)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.6rem',
                              cursor: 'pointer',
                              textAlign: 'left',
                            }}
                          >
                            <span
                              style={{
                                width: '18px',
                                height: '18px',
                                borderRadius: '4px',
                                border: isSelected ? 'none' : '1px solid var(--border-glass)',
                                background: isSelected ? 'var(--gold-primary)' : 'transparent',
                                color: '#000',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {isSelected && <Check size={12} strokeWidth={3} />}
                            </span>
                            <div style={{ width: '28px', height: '28px', borderRadius: '6px', background: 'rgba(0,0,0,0.35)', border: `1px solid ${rColor}55`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' }}>
                              {it.gameEffect === 'unlock_skin' && it.unlockedSkinId ? (
                                <SkinBuffIcon skinUrl={it.unlockedSkinId} durationDays={it.buffDurationDays || 7} size={22} />
                              ) : (
                                <ItemIcon item={{ ...it, itemImageUrl: it.imageUrl, itemTitle: it.title }} size={24} />
                              )}
                            </div>
                            <span style={{ flex: 1, fontSize: '0.84rem', fontWeight: isSelected ? 700 : 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {it.title}
                            </span>
                            <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: '6px', background: `${rColor}22`, color: rColor, border: `1px solid ${rColor}55`, flexShrink: 0 }}>
                              {rLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Itens selecionados com ajuste individual de quantidade */}
        {items.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {items.map(it => {
              const storeMeta = dedupedStoreItems.find(s => s.id === it.itemId);
              const rColor = RARITY_COLORS[(storeMeta?.rarity || 'common').toLowerCase()] || '#9ca3af';
              return (
                <div key={it.itemId} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.28rem 0.55rem', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: `1px solid ${rColor}66`, fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                  {storeMeta?.gameEffect === 'unlock_skin' && storeMeta?.unlockedSkinId ? (
                    <SkinBuffIcon skinUrl={storeMeta.unlockedSkinId} durationDays={storeMeta.buffDurationDays || 7} size={18} />
                  ) : storeMeta ? (
                    <ItemIcon item={{ ...storeMeta, itemImageUrl: storeMeta.imageUrl, itemTitle: storeMeta.title }} size={18} />
                  ) : (
                    it.imageUrl && <img src={it.imageUrl} alt={it.title} style={{ width: '18px', height: '18px', objectFit: 'contain' }} />
                  )}
                  <span>{it.title}</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={it.quantity}
                    onChange={e => updateItemQuantity(it.itemId, Number(e.target.value))}
                    style={{ width: '44px', padding: '0.1rem 0.25rem', borderRadius: '4px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: '0.76rem', textAlign: 'center' }}
                    title="Quantidade"
                  />
                  <button type="button" onClick={() => setItems(prev => prev.filter(x => x.itemId !== it.itemId))} style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: 0 }} title="Remover">
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={handleSend}
        disabled={sending}
        className="login-btn"
        style={{
          alignSelf: 'flex-start',
          padding: '0.65rem 1.3rem',
          background: 'var(--gold-primary)',
          color: 'var(--text-on-gold, #000)',
          border: 'none',
          fontWeight: 800,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.45rem',
        }}
      >
        <Send size={16} /> {sending ? 'Enviando...' : 'Enviar Mensagem'}
      </button>
    </div>
  );
}
