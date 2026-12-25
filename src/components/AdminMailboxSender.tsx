import React, { useState } from 'react';
import { Mail, Send, Plus, Trash2, Gift } from 'lucide-react';
import { sendMailboxMessage, type MailboxAttachmentItem } from '../lib/mailbox';
import { useDialog } from '../contexts/DialogContext';

interface AdminMailboxSenderProps {
  tenantId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  classes: { id: string; name: string }[];
  students: { uid: string; name: string; characterName?: string; classId?: string; role?: string }[];
  storeItems: { id: string; title: string; imageUrl?: string }[];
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
  const [targetValue, setTargetValue] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [coins, setCoins] = useState('');
  const [xp, setXp] = useState('');
  const [items, setItems] = useState<MailboxAttachmentItem[]>([]);
  const [pickedItemId, setPickedItemId] = useState('');
  const [pickedQty, setPickedQty] = useState(1);
  const [sending, setSending] = useState(false);

  const handleAddItem = () => {
    if (!pickedItemId) return;
    const found = storeItems.find(i => i.id === pickedItemId);
    if (!found) return;
    setItems(prev => [...prev, { itemId: found.id, title: found.title, imageUrl: found.imageUrl, quantity: Math.max(1, pickedQty) }]);
    setPickedItemId('');
    setPickedQty(1);
  };

  const handleSend = async () => {
    if (!title.trim() || !body.trim()) {
      showToast('Informe título e mensagem.', 'error');
      return;
    }
    if ((targetType === 'class' || targetType === 'user') && !targetValue) {
      showToast('Selecione o destinatário.', 'error');
      return;
    }
    setSending(true);
    try {
      const c = Math.max(0, Math.floor(Number(coins) || 0));
      const x = Math.max(0, Math.floor(Number(xp) || 0));
      const attachments = c > 0 || x > 0 || items.length > 0 ? { coins: c || undefined, xp: x || undefined, items: items.length > 0 ? items : undefined } : undefined;
      const res = await sendMailboxMessage({
        tenantId,
        senderType: senderRole === 'teacher' ? 'teacher' : 'admin',
        senderName: `${senderName} (${senderRole === 'teacher' ? 'Professor' : 'Administração'})`,
        senderId,
        targetType,
        targetValue: targetType === 'all' ? undefined : targetValue,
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
        <div>
          <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>Destinatários</label>
          <select
            value={targetType}
            onChange={e => { setTargetType(e.target.value as any); setTargetValue(''); }}
            style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
          >
            <option value="all">Todos os alunos da escola</option>
            <option value="class">Uma turma específica</option>
            <option value="user">Um aluno específico</option>
          </select>
        </div>

        {targetType === 'class' && (
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>Turma</label>
            <select
              value={targetValue}
              onChange={e => setTargetValue(e.target.value)}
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
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>Aluno</label>
            <select
              value={targetValue}
              onChange={e => setTargetValue(e.target.value)}
              style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
            >
              <option value="">Selecione o aluno...</option>
              {students
                .filter(s => !s.role || s.role === 'student')
                .map(s => (
                  <option key={s.uid} value={s.uid}>{s.characterName || s.name} ({s.classId || 'Sem Turma'})</option>
                ))}
            </select>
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

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            value={pickedItemId}
            onChange={e => setPickedItemId(e.target.value)}
            style={{ flex: 1, minWidth: '200px', padding: '0.5rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
          >
            <option value="">Anexar item da loja (opcional)...</option>
            {storeItems.map(it => (
              <option key={it.id} value={it.id}>{it.title}</option>
            ))}
          </select>
          <input type="number" min={1} max={99} value={pickedQty} onChange={e => setPickedQty(Number(e.target.value) || 1)} style={{ width: '70px', padding: '0.5rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
          <button type="button" onClick={handleAddItem} className="login-btn" style={{ padding: '0.5rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', border: '1px solid var(--border-glass)' }}>
            <Plus size={15} /> Anexar
          </button>
        </div>

        {items.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {items.map((it, idx) => (
              <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.25rem 0.6rem', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border-glass)', fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                {it.quantity}x {it.title}
                <button type="button" onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))} style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: 0 }}><Trash2 size={13} /></button>
              </span>
            ))}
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
