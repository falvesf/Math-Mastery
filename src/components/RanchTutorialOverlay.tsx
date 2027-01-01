import { useEffect, useLayoutEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, HelpCircle, Sparkles, X } from 'lucide-react';

export interface RanchTourStep {
  id: string;
  targetId?: string;
  title: string;
  description: string;
  tip?: string;
  interactiveHint?: string;
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'center';
  section?: 'ranch' | 'crops' | 'overview';
}

export const RANCH_TOUR_STEPS: RanchTourStep[] = [
  {
    id: 'welcome',
    targetId: 'tour-ranch-3d',
    section: 'ranch',
    placement: 'bottom',
    title: '🏡 Bem-vindo(a) ao seu Rancho 3D!',
    description:
      'Este é o seu Rancho vivo! Tudo aqui é interativo diretamente no cenário 3D: clique em um Animal para ver suas necessidades e cuidar dele, clique em qualquer Objeto (Cocho, Bebedouro, Bomba d\'Água, Palha, Composteira, Horta, Armazém) para abrir suas ações, reparar seu HP ou evoluir de nível, clique na Porteira para abrir/fechar, clique no seu Avatar para ver Humor/Roupa/Terras, e clique no vazio para fechar!',
    tip: 'Arraste com o botão direito (ou toque) para girar a câmera, use WASD/Setas para percorrer toda a terra e scroll para dar zoom.',
    interactiveHint: 'Experimente girar a cena ou clicar em um animal/objeto e clique em "Próximo".',
  },
  {
    id: 'classifieds',
    targetId: 'tour-classifieds',
    section: 'ranch',
    placement: 'bottom',
    title: '🧑‍🌾 Classificados, Cuidador(a) & Horário',
    description:
      'Precisa de ajuda? Nos Classificados você contrata cuidadores por diária recorrente! Eles cuidam dos bichos, limpam o curral, enchem os cochos, regam e colhem sua horta guardando tudo no Armazém. Depois de contratado, o nome e o horário de expediente (05h30–19h30) ficam aqui no topo e você pode clicar nele ou no avatar 3D do cuidador para ver detalhes!',
    tip: 'Leia a carta em 1ª pessoa e os traços de cada candidato: cuidadores desajeitados podem até se ferir ou atrasar no expediente!',
  },
  {
    id: 'agro',
    section: 'ranch',
    placement: 'center',
    title: '📈 Bolsa Agro exclusiva no Banco!',
    description:
      'Como você já tem um Rancho ativo, foi desbloqueada uma guia exclusiva "🌾 Bolsa Agro" dentro do Banco do Aluno! Lá você vê os gráficos completos dos fundos agrícolas e pecuários e investe suas moedas conforme a estação e o clima.',
  },
  {
    id: 'farm-panel',
    targetId: 'tour-farm-panel',
    section: 'crops',
    placement: 'top',
    title: '🌱 Horta Externa, Composteira & Armazém',
    description:
      'Clique diretamente na Horta ou no Armazém dentro do cenário 3D para abrir este painel completo! Prepare cada lote individualmente (**Arar → Plantar Semente → Regar → Adubar**), respeitando a estação real do ano. Você também pode clicar na Composteira 3D para transformar fezes/restos em Adubo e adubar os lotes direto dali!',
    tip: 'Colha a partir de 80% antes que a janela expire e estrague! Plantas de chão precisam ser aradas de novo após colher; árvores continuam de pé dando novas safras.',
  },
  {
    id: 'status-strip',
    targetId: 'tour-status-strip',
    section: 'ranch',
    placement: 'bottom',
    title: '⏱️ Painel Limpo, Relógio, Estação & Integridade (HP)',
    description:
      'A barra mantém visível apenas o essencial: horário oficial de Brasília, estação do ano, clima (chuva/seca), níveis dos cochos/água/palha e seus materiais (🪵🪨🌿🌾). Todas as estruturas expostas ao tempo têm barra de Integridade (HP): clique em qualquer objeto no 3D para ver a descrição, reparar antes que chegue a 0 HP ou evoluir até o Nv.3!',
    tip: 'Você precisa ter Cocho de Comida, Bebedouro e Palha instalados para domesticar animais. À noite (após 20h00), clique na porta da casa no 3D caso precise chamar seu avatar (cuidado: interromper o sono pesa no Humor!).',
  },
  {
    id: 'pet-list',
    targetId: 'tour-pet-list',
    section: 'ranch',
    placement: 'right',
    title: '🐾 Gestão dos Animais',
    description:
      'Na lista de animais você confere nível, idade, genética e estado de humor. Tanto no 3D quanto em Tela Cheia, as barras de necessidades e os botões de cuidado só aparecem quando você clica explicitamente em um animal ativo — mantendo a visão do rancho sempre limpa!',
  },
  {
    id: 'pet-bars',
    targetId: 'tour-pet-bars',
    section: 'ranch',
    placement: 'right',
    title: '📊 Necessidades, Estresse & Surto (Fúria)',
    description:
      'Fique de olho nas barras (com setinhas estilo The Sims < em vermelho ao cair e > em verde ao subir). Se os animais passarem fome, sede, solidão ou ficarem muito estressados com palha seca, eles podem entrar em SURTO, golpear cercas e objetos reduzindo o HP deles — e até quebrar o cercado para fugir!',
    tip: 'Evite insistir em alimentar/dar água/banho quando a barra já estiver cheia — isso diminui o Relacionamento.',
  },
  {
    id: 'pet-actions',
    targetId: 'tour-pet-actions',
    section: 'ranch',
    placement: 'top',
    title: '🎬 Cuidar na Prática, Treinar & Equipar',
    description:
      'Clique no animal no 3D para abrir suas ações exclusivas: "Alimentar" oferece comida na mão, "Dar água" guia ao bebedouro, "Interagir" conversa/brinca e "Dar banho" liga a mangueira! Em "Treinar" você responde desafios matemáticos, e "Equipar" leva o pet como companheiro nas missões!',
  },
  {
    id: 'pet-right',
    targetId: 'tour-pet-right',
    section: 'ranch',
    placement: 'left',
    title: '🧶 Produção, Reprodução, Bazar & Skin 3D',
    description:
      'Aqui você coleta itens produzidos pelos animais (lã, leite, refinos), cruza casais férteis na Maternidade para gerar filhotes com herança genética, anuncia pets no Bazar e personaliza a cor da pelagem e acessórios 3D!',
    tip: 'Você pode abrir este tutorial novamente a qualquer momento clicando no botão "Tutorial" no topo do Rancho.',
  },
];

interface Props {
  isOpen: boolean;
  stepIdx: number;
  onStepChange: (nextIdx: number) => void;
  onCloseTemporary: () => void;
  onDismissForever: () => void;
  onSyncSection?: (section: 'ranch' | 'crops' | 'overview') => void;
}

export default function RanchTutorialOverlay({
  isOpen,
  stepIdx,
  onStepChange,
  onCloseTemporary,
  onDismissForever,
  onSyncSection,
}: Props) {
  const [dontShowAgain, setDontShowAgain] = useState(true);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);

  const safeIdx = Math.max(0, Math.min(RANCH_TOUR_STEPS.length - 1, stepIdx));
  const step = RANCH_TOUR_STEPS[safeIdx];

  useEffect(() => {
    if (!isOpen || !step?.section) return;
    onSyncSection?.(step.section);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, safeIdx]);

  const measureTarget = () => {
    if (!isOpen || !step) {
      setRect(null);
      return;
    }
    const el = document.querySelector(`[data-tour-id="${step.targetId}"]`) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) {
      setRect(null);
      return;
    }
    const pad = 6;
    setRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: Math.min(window.innerHeight - 8, r.height + pad * 2),
    });
  };

  useLayoutEffect(() => {
    if (!isOpen || !step) return;
    const el = document.querySelector(`[data-tour-id="${step.targetId}"]`) as HTMLElement | null;
    if (el) {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      } catch { /* noop */ }
    }
    measureTarget();
    const t1 = window.setTimeout(measureTarget, 120);
    const t2 = window.setTimeout(measureTarget, 340);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, safeIdx]);

  if (!isOpen || !step) return null;

  const isLast = safeIdx === RANCH_TOUR_STEPS.length - 1;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cardW = Math.min(410, vw - 24);
  const cardEstH = 290;

  let cardTop = Math.max(16, (vh - cardEstH) / 2);
  let cardLeft = Math.max(12, (vw - cardW) / 2);

  if (rect) {
    const place = step.placement || 'bottom';
    if (place === 'bottom') {
      const below = rect.top + rect.height + 14;
      if (below + cardEstH < vh - 12) {
        cardTop = below;
        cardLeft = Math.max(12, Math.min(vw - cardW - 12, rect.left + rect.width / 2 - cardW / 2));
      } else {
        cardTop = Math.max(12, rect.top - cardEstH - 14);
        cardLeft = Math.max(12, Math.min(vw - cardW - 12, rect.left + rect.width / 2 - cardW / 2));
      }
    } else if (place === 'top') {
      const above = rect.top - cardEstH - 14;
      if (above >= 12) {
        cardTop = above;
      } else {
        cardTop = Math.min(vh - cardEstH - 12, rect.top + rect.height + 14);
      }
      cardLeft = Math.max(12, Math.min(vw - cardW - 12, rect.left + rect.width / 2 - cardW / 2));
    } else if (place === 'right') {
      const rightX = rect.left + rect.width + 14;
      if (rightX + cardW < vw - 12) {
        cardLeft = rightX;
        cardTop = Math.max(12, Math.min(vh - cardEstH - 12, rect.top));
      } else {
        cardLeft = Math.max(12, Math.min(vw - cardW - 12, rect.left));
        cardTop = rect.top + rect.height + 12 < vh - cardEstH ? rect.top + rect.height + 12 : Math.max(12, rect.top - cardEstH - 12);
      }
    } else if (place === 'left') {
      const leftX = rect.left - cardW - 14;
      if (leftX >= 12) {
        cardLeft = leftX;
        cardTop = Math.max(12, Math.min(vh - cardEstH - 12, rect.top));
      } else {
        cardLeft = Math.max(12, Math.min(vw - cardW - 12, rect.left));
        cardTop = rect.top + rect.height + 12 < vh - cardEstH ? rect.top + rect.height + 12 : Math.max(12, rect.top - cardEstH - 12);
      }
    }
  }

  const handleFinish = () => {
    if (dontShowAgain) onDismissForever();
    else onCloseTemporary();
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1500, pointerEvents: 'none' }}>
      {/* Destaque iluminado sobre o elemento real (permite clicar no botão destacado!) */}
      {rect ? (
        <div
          style={{
            position: 'fixed',
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            borderRadius: 12,
            border: '2px solid #facc15',
            boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.72), 0 0 24px rgba(250, 204, 21, 0.55)',
            transition: 'all 0.25s ease',
            pointerEvents: 'none',
          }}
        />
      ) : (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.72)', pointerEvents: 'none' }} />
      )}

      {/* Cartão interativo do tutorial */}
      <div
        onClick={e => e.stopPropagation()}
        style={{
          position: 'fixed',
          top: cardTop,
          left: cardLeft,
          width: cardW,
          pointerEvents: 'auto',
          background: 'linear-gradient(155deg, rgba(15, 23, 42, 0.98), rgba(30, 41, 59, 0.98))',
          border: '1px solid rgba(250, 204, 21, 0.55)',
          borderRadius: 16,
          padding: '14px 16px',
          boxShadow: '0 22px 55px rgba(0, 0, 0, 0.85)',
          color: '#f8fafc',
          transition: 'top 0.25s ease, left 0.25s ease',
          display: 'flex',
          flexDirection: 'column',
          gap: 9,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span
            style={{
              fontSize: '0.7rem',
              fontWeight: 800,
              padding: '0.16rem 0.55rem',
              borderRadius: 999,
              background: 'rgba(250, 204, 21, 0.16)',
              border: '1px solid rgba(250, 204, 21, 0.45)',
              color: '#fde047',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Sparkles size={12} /> Guia do Rancho • Passo {safeIdx + 1} de {RANCH_TOUR_STEPS.length}
          </span>
          <button
            type="button"
            onClick={() => (dontShowAgain ? onDismissForever() : onCloseTemporary())}
            title="Fechar tutorial"
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 2 }}
          >
            <X size={17} />
          </button>
        </div>

        <h4 style={{ margin: 0, fontSize: '0.98rem', color: '#ffffff', lineHeight: 1.3 }}>{step.title}</h4>

        <p style={{ margin: 0, fontSize: '0.82rem', color: '#cbd5e1', lineHeight: 1.48 }}>{step.description}</p>

        {step.tip && (
          <div style={{ fontSize: '0.75rem', color: '#86efac', background: 'rgba(34, 197, 94, 0.1)', border: '1px solid rgba(34, 197, 94, 0.3)', borderRadius: 9, padding: '6px 9px', lineHeight: 1.4 }}>
            💡 <b>Dica:</b> {step.tip}
          </div>
        )}

        {step.interactiveHint && (
          <div style={{ fontSize: '0.73rem', color: '#7dd3fc', display: 'flex', alignItems: 'center', gap: 5 }}>
            <HelpCircle size={13} /> <span>{step.interactiveHint}</span>
          </div>
        )}

        {/* Indicador visual de progresso */}
        <div style={{ display: 'flex', gap: 3, marginTop: 2 }}>
          {RANCH_TOUR_STEPS.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onStepChange(idx)}
              title={`Ir para passo ${idx + 1}: ${st.title}`}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 999,
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                background: idx === safeIdx ? '#facc15' : idx < safeIdx ? 'rgba(34, 197, 94, 0.65)' : 'rgba(148, 163, 184, 0.25)',
              }}
            />
          ))}
        </div>

        {/* Opção explícita de não exibir mais + botões de navegação */}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', color: '#94a3b8', cursor: 'pointer', userSelect: 'none' }}>
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={e => setDontShowAgain(e.target.checked)}
            style={{ accentColor: '#facc15', cursor: 'pointer' }}
          />
          <span>Não exibir automaticamente ao entrar no Rancho novamente</span>
        </label>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 }}>
          <button
            type="button"
            onClick={() => (dontShowAgain ? onDismissForever() : onCloseTemporary())}
            style={{
              padding: '0.35rem 0.65rem',
              borderRadius: 8,
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(148, 163, 184, 0.28)',
              color: '#cbd5e1',
              fontSize: '0.75rem',
              cursor: 'pointer',
            }}
          >
            Pular tutorial
          </button>

          <div style={{ display: 'flex', gap: 6 }}>
            {safeIdx > 0 && (
              <button
                type="button"
                onClick={() => onStepChange(safeIdx - 1)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 3,
                  padding: '0.36rem 0.68rem', borderRadius: 8,
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(148, 163, 184, 0.3)',
                  color: '#f8fafc', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer',
                }}
              >
                <ChevronLeft size={14} /> Anterior
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? handleFinish() : onStepChange(safeIdx + 1))}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                padding: '0.36rem 0.85rem', borderRadius: 8,
                background: isLast ? '#22c55e' : '#facc15',
                border: 'none',
                color: '#0f172a', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer',
              }}
            >
              {isLast ? 'Concluir! 🎉' : <>Próximo <ChevronRight size={14} /></>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
