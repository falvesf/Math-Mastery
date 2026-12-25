import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Bot, Loader2, Send, Sparkles, Trash2, Users, X, Minimize2 } from 'lucide-react';
import AvatarCharacter, { type AvatarConfig } from './AvatarCharacter';
import { useAuth } from '../contexts/AuthContext';
import { askSystemAssistant, type AssistantMessage } from '../lib/systemAssistantAi';

type AssistantPersona = 'alex' | 'steve';

const PERSONA_STORAGE_KEY = 'math_mastery_assistant_persona';
const OPEN_STORAGE_KEY = 'math_mastery_assistant_open';

const QUICK_PROMPTS = [
  'Como funciona o Banco e o Cartão?',
  'Dicas de investimento em MTC',
  'Como funciona Forja e Transmutação?',
  'Quais são os modos de Missão?',
];

const BASE_PERSONA_CONFIGS: Record<AssistantPersona, AvatarConfig> = {
  alex: {
    gender: 'female',
    skinColor: '#f3c6a5',
    hairColor: '#c25e28',
    hairStyle: 'long',
    eyeColor: '#2e8b57',
    eyeStyle: 'normal',
    mouthStyle: 'smile',
    shirtColor: '#22c55e',
    pantsColor: '#5c4033',
    clothingStyle: 't-shirt',
    shoeStyle: 'boots',
    shoeColor: '#3f2e21',
    glasses: 'thin',
    glassesColor: '#fbbf24',
    customZoom: 1.05,
  },
  steve: {
    gender: 'male',
    skinColor: '#d99b72',
    hairColor: '#3b2417',
    hairStyle: 'short',
    eyeColor: '#3b82f6',
    eyeStyle: 'normal',
    mouthStyle: 'smile',
    shirtColor: '#06b6d4',
    pantsColor: '#3730a3',
    clothingStyle: 't-shirt',
    shoeStyle: 'sneakers',
    shoeColor: '#475569',
    facialHair: 'none',
    customZoom: 1.05,
  },
};

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <React.Fragment key={lineIdx}>
        {parts.map((part, i) => {
          if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
              <strong key={i} style={{ color: 'var(--gold-primary, #fbbf24)' }}>
                {part.slice(2, -2)}
              </strong>
            );
          }
          return <React.Fragment key={i}>{part}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export default function VirtualAssistant() {
  const { currentUser, userData } = useAuth();
  const location = useLocation();

  const [isOpen, setIsOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(OPEN_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [persona, setPersona] = useState<AssistantPersona>(() => {
    try {
      const saved = localStorage.getItem(PERSONA_STORAGE_KEY);
      return saved === 'steve' ? 'steve' : 'alex';
    } catch {
      return 'alex';
    }
  });

  // Detecta automaticamente se mojavatar_alex.glb / mojavatar_steve.glb existem em public/ ou public/models/
  const [resolvedGlbUrls, setResolvedGlbUrls] = useState<Partial<Record<AssistantPersona, string>>>({});
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isTalking, setIsTalking] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const probePersona = async (p: AssistantPersona) => {
      const candidates = [`/mojavatar_${p}.glb`, `/models/mojavatar_${p}.glb`];
      for (const url of candidates) {
        try {
          const res = await fetch(url, { method: 'HEAD' });
          const contentType = res.headers.get('content-type') || '';
          if (res.ok && !contentType.includes('text/html')) {
            if (active) {
              setResolvedGlbUrls(prev => ({ ...prev, [p]: url }));
            }
            return;
          }
        } catch {
          // ignora e tenta próximo caminho
        }
      }
    };
    probePersona('alex');
    probePersona('steve');
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_STORAGE_KEY, String(isOpen));
    } catch {}
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 120);
    }
  }, [isOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(PERSONA_STORAGE_KEY, persona);
    } catch {}
  }, [persona]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, isOpen]);

  const avatarConfig = useMemo<AvatarConfig>(() => {
    const base = BASE_PERSONA_CONFIGS[persona];
    const glb = resolvedGlbUrls[persona];
    return glb ? { ...base, customModelUrl: glb } : base;
  }, [persona, resolvedGlbUrls]);

  // Só exibe quando autenticado e fora de telas de espera ou apresentação em telão
  if (!currentUser || !userData) return null;
  if (userData.role === 'pending_teacher' || userData.role === 'pending_student') return null;
  if (location.pathname.startsWith('/gala')) return null;

  const personaLabel = persona === 'alex' ? 'Alex' : 'Steve';

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || loading) return;

    const userMsg: AssistantMessage = { role: 'user', content: text };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!customText) setInput('');
    setLoading(true);
    setIsTalking(true);

    try {
      const reply = await askSystemAssistant(text, messages, {
        name: userData.name || userData.characterName || undefined,
        role: userData.role,
        coins: typeof userData.coins === 'number' ? userData.coins : undefined,
        currentPath: location.pathname,
      });
      setMessages(prev => [...prev, { role: 'assistant', content: reply }]);
    } catch {
      setMessages(prev => [
        ...prev,
        { role: 'assistant', content: 'Ops! Tive um probleminha ao buscar a resposta agora. Tente perguntar novamente em instantes.' }
      ]);
    } finally {
      setLoading(false);
      setTimeout(() => setIsTalking(false), 1800);
    }
  };

  // Estado minimizado: botão discreto no canto inferior direito que não atrapalha a tela
  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        title={`Chamar ${personaLabel} (Assistente Virtual IA)`}
        style={{
          position: 'fixed',
          bottom: '16px',
          right: '16px',
          zIndex: 99990,
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0.55rem 0.95rem',
          borderRadius: '999px',
          background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.95), rgba(14, 165, 233, 0.95))',
          color: '#ffffff',
          border: '1px solid rgba(255,255,255,0.28)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
          cursor: 'pointer',
          fontWeight: 700,
          fontSize: '0.82rem',
          backdropFilter: 'blur(8px)',
          transition: 'transform 0.15s ease, box-shadow 0.15s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'translateY(-2px) scale(1.03)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'translateY(0) scale(1)';
        }}
      >
        <Sparkles size={16} />
        <span>Assistente {personaLabel}</span>
      </button>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '10px',
        right: '14px',
        zIndex: 99990,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        pointerEvents: 'none',
        maxWidth: 'calc(100vw - 24px)',
      }}
    >
      {/* BALÃO DE MENSAGEM ACIMA DA CABEÇA DO PERSONAGEM */}
      <div
        className="glass-panel"
        style={{
          pointerEvents: 'auto',
          position: 'relative',
          width: 'min(365px, calc(100vw - 28px))',
          maxHeight: 'min(440px, 62vh)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '18px',
          border: '1px solid rgba(16, 185, 129, 0.45)',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
          overflow: 'visible',
          marginBottom: '10px',
          background: 'var(--panel-bg, rgba(15, 23, 42, 0.96))',
          color: 'var(--text-primary, #f8fafc)',
          backdropFilter: 'blur(14px)',
        }}
      >
        {/* Cabeçalho do balão */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
            padding: '0.65rem 0.85rem',
            borderBottom: '1px solid rgba(148, 163, 184, 0.2)',
            background: 'linear-gradient(90deg, rgba(16,185,129,0.16), rgba(14,165,233,0.12))',
            borderTopLeftRadius: '18px',
            borderTopRightRadius: '18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
            <Bot size={17} color="#10b981" />
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
              <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                {personaLabel} • Guia Math Mastery
              </span>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary, #94a3b8)' }}>
                IA treinada em todo o sistema
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            <button
              type="button"
              onClick={() => setPersona(p => (p === 'alex' ? 'steve' : 'alex'))}
              title={`Trocar personagem para ${persona === 'alex' ? 'Steve' : 'Alex'}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                padding: '0.25rem 0.45rem',
                fontSize: '0.7rem',
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                background: 'rgba(148, 163, 184, 0.12)',
                color: 'var(--text-primary, #f8fafc)',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              <Users size={12} />
              <span>{persona === 'alex' ? 'Steve' : 'Alex'}</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                title="Limpar conversa"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '26px',
                  height: '26px',
                  borderRadius: '8px',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  background: 'transparent',
                  color: 'var(--text-secondary, #94a3b8)',
                  cursor: 'pointer',
                }}
              >
                <Trash2 size={13} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsOpen(false)}
              title="Ocultar assistente"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '26px',
                height: '26px',
                borderRadius: '8px',
                border: '1px solid rgba(148, 163, 184, 0.25)',
                background: 'transparent',
                color: 'var(--text-secondary, #94a3b8)',
                cursor: 'pointer',
              }}
            >
              <Minimize2 size={13} />
            </button>
          </div>
        </div>

        {/* Corpo das mensagens */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '0.75rem 0.85rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
            fontSize: '0.82rem',
            lineHeight: 1.45,
          }}
        >
          {messages.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <div
                style={{
                  padding: '0.65rem 0.75rem',
                  borderRadius: '12px',
                  background: 'rgba(16, 185, 129, 0.12)',
                  border: '1px solid rgba(16, 185, 129, 0.28)',
                }}
              >
                Olá{userData.name ? `, ${userData.name.split(' ')[0]}` : ''}! Eu sou <strong>{personaLabel}</strong>. Pode me perguntar sobre o <strong>Banco, Cartões, MTC, Missões, Mercado, Forja, Transmutação, Mochila, Turmas, Notas, Hierarquias ou Entidades 3D</strong>!
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => handleSend(qp)}
                    style={{
                      fontSize: '0.72rem',
                      padding: '0.32rem 0.58rem',
                      borderRadius: '999px',
                      border: '1px solid rgba(16, 185, 129, 0.35)',
                      background: 'rgba(16, 185, 129, 0.08)',
                      color: 'var(--text-primary, #e2e8f0)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    {qp}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={idx}
                  style={{
                    alignSelf: isUser ? 'flex-end' : 'flex-start',
                    maxWidth: '90%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                    background: isUser
                      ? 'linear-gradient(135deg, #0284c7, #2563eb)'
                      : 'rgba(148, 163, 184, 0.14)',
                    color: isUser ? '#ffffff' : 'var(--text-primary, #f1f5f9)',
                    border: isUser ? 'none' : '1px solid rgba(148, 163, 184, 0.22)',
                    wordBreak: 'break-word',
                  }}
                >
                  {isUser ? msg.content : renderFormattedText(msg.content)}
                </div>
              );
            })
          )}

          {loading && (
            <div
              style={{
                alignSelf: 'flex-start',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.45rem 0.7rem',
                borderRadius: '12px',
                background: 'rgba(148, 163, 184, 0.14)',
                fontSize: '0.76rem',
                color: 'var(--text-secondary, #94a3b8)',
              }}
            >
              <Loader2 size={14} className="animate-spin" />
              <span>{personaLabel} está pensando...</span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Barra de pergunta */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            padding: '0.55rem 0.7rem',
            borderTop: '1px solid rgba(148, 163, 184, 0.2)',
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Pergunte sobre qualquer função..."
            disabled={loading}
            style={{
              flex: 1,
              padding: '0.48rem 0.7rem',
              borderRadius: '10px',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              background: 'rgba(15, 23, 42, 0.08)',
              color: 'var(--text-primary, #f8fafc)',
              fontSize: '0.8rem',
              outline: 'none',
            }}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            title="Enviar pergunta"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '34px',
              height: '34px',
              borderRadius: '10px',
              border: 'none',
              background: input.trim() && !loading ? '#10b981' : 'rgba(148, 163, 184, 0.25)',
              color: '#ffffff',
              cursor: input.trim() && !loading ? 'pointer' : 'not-allowed',
              flexShrink: 0,
            }}
          >
            <Send size={15} />
          </button>
        </form>

        {/* Pontinha do balão apontando para a cabeça do personagem */}
        <div
          style={{
            position: 'absolute',
            bottom: '-8px',
            right: '46px',
            width: '16px',
            height: '16px',
            transform: 'rotate(45deg)',
            background: 'var(--panel-bg, rgba(15, 23, 42, 0.96))',
            borderRight: '1px solid rgba(16, 185, 129, 0.45)',
            borderBottom: '1px solid rgba(16, 185, 129, 0.45)',
          }}
        />
      </div>

      {/* PERSONAGEM 3D ABAIXO DO BALÃO */}
      <div
        style={{
          pointerEvents: 'auto',
          position: 'relative',
          display: 'flex',
          alignItems: 'flex-end',
          gap: '0.25rem',
          cursor: 'pointer',
        }}
        onClick={() => setIsOpen(false)}
        title="Clique para ocultar o assistente"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsOpen(false);
          }}
          title="Ocultar assistente"
          style={{
            position: 'absolute',
            top: '4px',
            right: '2px',
            zIndex: 2,
            width: '20px',
            height: '20px',
            borderRadius: '999px',
            border: '1px solid rgba(255,255,255,0.25)',
            background: 'rgba(15, 23, 42, 0.78)',
            color: '#e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={11} />
        </button>
        <AvatarCharacter
          config={avatarConfig}
          animation={loading || isTalking ? 'victory' : 'idle'}
          size={112}
          interactive={false}
          role={personaLabel}
        />
      </div>
    </div>
  );
}
