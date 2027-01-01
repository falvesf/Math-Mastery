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
      'Este é o seu Rancho vivo! Aqui seus animais domesticados caminham, comem, bebem água, dormem, brincam e convivem com o seu avatar em tempo real, seguindo o horário real de Brasília (dia e noite).',
    tip: 'Arraste a cena 3D com o mouse (ou dedo) para girar a câmera e use a rodinha do mouse para aproximar ou afastar. Clique em qualquer animal para selecioná-lo!',
    interactiveHint: 'Experimente girar um pouco o Rancho 3D ou clique em "Próximo".',
  },
  {
    id: 'camera-tabs',
    targetId: 'tour-camera-tabs',
    section: 'ranch',
    placement: 'bottom',
    title: '🎥 Visões da Câmera: Cercado, Horta e Geral',
    description:
      'Use estes 3 botões no topo para mover a câmera rapidamente entre o Cercado dos animais (🏠 Cercado), a área de plantações (🌱 Horta) ou a visão completa de toda a fazenda (🗺️ Geral).',
    interactiveHint: 'Clique em qualquer um dos botões de visão acima ou em "Próximo".',
  },
  {
    id: 'classifieds',
    targetId: 'tour-classifieds',
    section: 'ranch',
    placement: 'bottom',
    title: '📰 Classificados — Contrate um(a) Cuidador(a)',
    description:
      'Precisa de ajuda? Nos Classificados você contrata cuidadores por hora ou por diária recorrente! Eles cuidam dos bichos, limpam o curral, enchem os cochos, regam e até colhem sua horta guardando tudo no Armazém — mesmo enquanto você estiver offline.',
    tip: 'Leia os traços de cada candidato antes de contratar: cuidadores dedicados são ótimos, mas os desajeitados podem até levar mordidas e precisar de licença médica com substituto!',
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
    id: 'horta-btn',
    targetId: 'tour-horta-btn',
    section: 'crops',
    placement: 'bottom',
    title: '🌱 Horta Externa & Colheitas',
    description:
      'Este botão abre e fecha o painel da sua Horta Externa. Lá ficam seus canteiros, sementes compradas ou achadas em labirintos, o nível de Habilidade Agrícola, o Adubo Orgânico e o seu Armazém (Estoque) de colheitas.',
    interactiveHint: 'Veja como o painel da Horta abriu logo abaixo!',
  },
  {
    id: 'farm-panel',
    targetId: 'tour-farm-panel',
    section: 'crops',
    placement: 'top',
    title: '🌾 Plantar, Adubar, Colher & Armazém',
    description:
      'Cada canteiro funciona individualmente: clique em "⛏️ Arar", escolha uma semente compatível com a estação atual, clique em "🌱 Plantar", depois em "💧 Regar" e "♻️ Adubar". A partir de 80% já dá para "🧺 Colher" antes que estrague!',
    tip: 'Plantas de chão voltam a precisar arar após colher; já as árvores frutíferas continuam plantadas para novas safras! Tudo que você colhe vai para o Armazém para alimentar os bichos ou vender na Loja/Bazar.',
  },
  {
    id: 'outfit-fullscreen',
    targetId: 'tour-outfit',
    section: 'ranch',
    placement: 'bottom',
    title: '🧑‍🌾 Roupa da Roça, Rotina & Tela Cheia',
    description:
      'Alterne entre roupa da roça (🧑‍🌾) e roupa comum (👕). À noite (após 20h) e na hora do almoço seu avatar descansa; pedidos feitos fora do expediente entram na Fila para ele fazer assim que voltar ao trabalho! Ao lado há o botão de Tela Cheia.',
  },
  {
    id: 'status-strip',
    targetId: 'tour-status-strip',
    section: 'ranch',
    placement: 'bottom',
    title: '🏗️ Estruturas, Relógio, Estação & Clima',
    description:
      'Aqui você acompanha o horário oficial, estação do ano, chuva/seca e o nível de todas as estruturas que comprar na Loja Oficial (guia Rancho): Cocho de Comida, Bebedouro, Bomba d\'Água, Palha, Cercado, Estação de Banho, Horta, Silo/Armazém, Composteira e Ninho/Maternidade.',
    tip: 'Você precisa ter pelo menos Cocho de Comida, Bebedouro e Palha instalados no Rancho para conseguir domesticar animais nas missões!',
  },
  {
    id: 'refill-actions',
    targetId: 'tour-refill-actions',
    section: 'ranch',
    placement: 'bottom',
    title: '🚰 Bomba d\'Água, Encher Cochos & Instalar Itens',
    description:
      'Use os botões rápidos desta barra sempre que precisar: "🍽️ Encher Cocho" (com ração/colheita), "🚰 Encher Bebedouro (Bomba d\'Água)" (usando a bomba que você instalou!), "🌾 Trocar Palha" quando ela ficar velha e seca, ou clique nos itens novos comprados na Loja para instalá-los no Rancho.',
    tip: 'Se você já instalou a Bomba d\'Água, também pode clicar diretamente nela dentro do cenário 3D para mandar seu avatar bombear água e encher o bebedouro!',
  },
  {
    id: 'pet-list',
    targetId: 'tour-pet-list',
    section: 'ranch',
    placement: 'right',
    title: '🐾 Lista dos seus Animais',
    description:
      'Aqui aparecem todos os seus animais do Rancho com nível, idade, ícones de humor (😠 irritado, 😢 triste, 🏃 risco de fuga), filhotes órfãos e mães amamentando. Clique em qualquer um para ver os detalhes e cuidar dele.',
  },
  {
    id: 'pet-bars',
    targetId: 'tour-pet-bars',
    section: 'ranch',
    placement: 'right',
    title: '📊 Necessidades, Estresse & Relacionamento',
    description:
      'Fique de olho nas barras: Relacionamento, Fome, Sede, Interação, Energia, Higiene, Fisiológico e Estresse. Se faltarem comida, água ou carinho por muito tempo, você receberá avisos dos vizinhos na Caixa de Correio e o bicho pode fugir!',
    tip: 'Evite insistir quando o animal recusar comida/água estando com a barra cheia — isso reduz o Relacionamento!',
  },
  {
    id: 'pet-actions',
    targetId: 'tour-pet-actions',
    section: 'ranch',
    placement: 'top',
    title: '🎬 Cuidar na Prática, Treinar & Equipar Companheiro',
    description:
      'Cada ação ganha vida no 3D: "Alimentar" oferece comida na mão, "Dar água" guia o pet até o bebedouro, "Interagir" conversa/brinca e "Dar banho" liga a mangueira! Em "Treinar" você responde desafios de matemática para desbloquear habilidades, e "Equipar" faz o pet acompanhar você nas missões e coletar drops!',
  },
  {
    id: 'pet-right',
    targetId: 'tour-pet-right',
    section: 'ranch',
    placement: 'left',
    title: '🧶 Produção, Reprodução, Bazar & Visual 3D',
    description:
      'Na coluna da direita você coleta itens produzidos pelos animais (lã, leite, esterco), cruza casais férteis no Ninho/Maternidade para gerar filhotes com herança genética, anuncia pets no Bazar e personaliza a cor da pelagem e acessórios 3D sob medida!',
    tip: 'Você pode abrir este tutorial novamente a qualquer momento clicando no botão "📖 Tutorial" no topo do Rancho.',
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
