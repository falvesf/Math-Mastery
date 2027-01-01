import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Bot, GripHorizontal, HelpCircle, Loader2, Minimize2, Send, Trash2, Users, X } from 'lucide-react';
import * as THREE from 'skinview3d/node_modules/three';
import { GLTFLoader } from 'skinview3d/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import AvatarCharacter, { type AvatarConfig } from './AvatarCharacter';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { askSystemAssistant, dispatchAssistantAction, type AssistantMessage } from '../lib/systemAssistantAi';

type AssistantPersona = 'alex' | 'steve';

const PERSONA_STORAGE_KEY = 'math_mastery_assistant_persona';
const OPEN_STORAGE_KEY = 'math_mastery_assistant_open';
const POS_STORAGE_KEY = 'math_mastery_assistant_pos_v1';

const DEFAULT_QUICK_PROMPTS = [
  'Como funciona o Banco e o Cartão?',
  'Dicas de investimento em MTC',
  'Como funciona Forja e Transmutação?',
  'Quais são os modos de Missão?',
];

function getContextualPrompts(pathname: string, activeSection: string): { label: string; prompts: string[] } {
  if (pathname.startsWith('/arcade')) {
    return {
      label: 'Modo Arcade',
      prompts: [
        'Quanto de moeda ganho ao zerar o Arcade?',
        'Como funcionam as fases e chefes do Arcade?',
        'Onde vejo minhas estatísticas do Arcade?',
      ],
    };
  }
  if (pathname.startsWith('/quest/') || pathname.startsWith('/live-quest')) {
    return {
      label: 'Missão RPG',
      prompts: [
        'Como funcionam os ataques e adds no RPG?',
        'Como dropar itens e materiais dos monstros?',
        'O que acontece se eu errar uma questão?',
      ],
    };
  }
  if (pathname.startsWith('/pvp')) {
    return {
      label: 'Arena PvP',
      prompts: [
        'Como funcionam os duelos e apostas no PvP?',
        'Meus equipamentos e adds contam no PvP?',
      ],
    };
  }
  if (pathname.startsWith('/game/')) {
    return {
      label: 'Jogos & Desafios',
      prompts: [
        'Como funciona a premiação do Monopoly?',
        'Como funcionam os Cubos Mágicos e Xadrez?',
        'Meu progresso é salvo se eu recarregar a página?',
      ],
    };
  }

  const sectionMap: Record<string, { label: string; prompts: string[] }> = {
    quests: {
      label: 'Central de Missões',
      prompts: [
        'Quais são os modos de Missão e premiações?',
        'Quanto ganho no Arcade e no Monopoly?',
        'Onde vejo minhas vitórias, derrotas e participações?',
      ],
    },
    ranch: {
      label: 'Rancho / Fazenda',
      prompts: [
        'Como cuidar dos bichos, cochos e palha?',
        'Como construir cercas, casa e expandir hectares?',
        'Como funciona a Horta, sementes e adubo?',
        'Como contratar um Cuidador nos Classificados?',
      ],
    },
    profile: {
      label: 'Meu Perfil & Mochila',
      prompts: [
        'Como aumentar os slots da minha Mochila?',
        'Como funciona o Baú de Lembranças?',
        'Onde vejo a soma total dos meus Adds?',
        'Como funciona a edição e troca de sexo?',
      ],
    },
    ranking_class: {
      label: 'Ranking da Turma',
      prompts: [
        'Como subir mais rápido no Ranking?',
        'Como funcionam as Patentes e cores de turma?',
      ],
    },
    ranking_general: {
      label: 'Ranking Geral',
      prompts: [
        'Como funciona o Ranking Geral?',
        'O que desbloqueia ao subir de Patente?',
      ],
    },
    store: {
      label: 'Mercado & Loja',
      prompts: [
        'Como pagar usando o Cartão do Banco na Loja?',
        'O que posso vender no Bazar?',
        'Por que vejo o saldo do Banco antes de Bronze I?',
      ],
    },
    forge: {
      label: 'Forja & Transmutação',
      prompts: [
        'Como evoluir equipamentos de +0 até +9?',
        'Como funciona a Transmutação de armas?',
        'Os Adds antigos são herdados na transmutação?',
        'Para que servem os Pergaminhos de Forja?',
      ],
    },
    bank: {
      label: 'Banco & Cartões',
      prompts: [
        'Como desbloquear e usar meu Cartão?',
        'Como funciona a Cripto MTC e mineração?',
        'Como funcionam as faturas e parcelas?',
        'Como subir o nível da minha conta?',
      ],
    },
    'admin:users': {
      label: 'Gerenciamento de Usuários',
      prompts: [
        'Como alternar alunos rápido entre turmas da mesma série?',
        'Como redefinir senha ou editar dados de um usuário?',
        'Como funciona o suporte/acesso como usuário?',
      ],
    },
    'admin:config': {
      label: 'Avaliação (Pesos & XP)',
      prompts: [
        'Como funciona o cálculo Nota × Peso = XP Final?',
        'Como adicionar ou editar um critério de Avaliação?',
        'Como a Avaliação se conecta à Planilha de Notas?',
      ],
    },
    'admin:gradebook': {
      label: 'Planilha de Notas',
      prompts: [
        'Como lançar e acompanhar notas na Planilha?',
        'Como as notas são convertidas em XP automaticamente?',
      ],
    },
    'admin:roles': {
      label: 'Hierarquias',
      prompts: [
        'Como funcionam as permissões e Hierarquias?',
        'Quem pode editar cargos no Painel Master?',
      ],
    },
    'admin:banks': {
      label: 'Hub de Bancos do Sistema',
      prompts: [
        'O que gerencio no Banco de Itens e Banco de Questões?',
        'Como funciona o Banco de Áudio & Forja?',
        'O que configurar no Banco de Monstros & 3D e Falas?',
      ],
    },
    'admin:ranks': {
      label: 'Patentes',
      prompts: [
        'Como configurar XP e limites de atributos das Patentes?',
        'Quais recursos desbloqueiam em cada patente?',
      ],
    },
    'admin:gala': {
      label: 'Premiação / Gala',
      prompts: [
        'Como funciona a apresentação de Gala e premiação?',
        'Como exportar o resultado da Gala?',
      ],
    },
    'admin:tenants': {
      label: 'Escolas / Tenants',
      prompts: [
        'Como gerenciar escolas (tenants) no Painel Master?',
      ],
    },
    'admin:mailbox': {
      label: 'Correio Geral',
      prompts: [
        'Como enviar mensagens com itens, moedas ou XP?',
        'Como buscar e selecionar alunos por turma?',
      ],
    },
    'admin:speeches': {
      label: 'Falas',
      prompts: [
        'Como configurar as Falas dos personagens e combate?',
      ],
    },
    'admin:classes': {
      label: 'Turmas',
      prompts: [
        'Como alternar alunos entre turmas da mesma série?',
        'O que acontece ao renomear uma turma?',
      ],
    },
    'admin:rollover': {
      label: 'Virada de Ano',
      prompts: [
        'O que acontece com alunos e staff na Virada de Ano?',
        'Como funciona o Baú de Lembranças e missões antigas?',
      ],
    },
    'admin:approvals': {
      label: 'Solicitações',
      prompts: [
        'Como aprovar ou recusar solicitações pendentes?',
      ],
    },
    'admin:entities': {
      label: 'Entidades 3D',
      prompts: [
        'Como configurar monstros e modelos .glb em Entidades 3D?',
      ],
    },
    'admin:scenarios': {
      label: 'Cenários',
      prompts: [
        'Como calibrar cenários e moldes 3D?',
      ],
    },
    'admin:quests': {
      label: 'Missões (Admin)',
      prompts: [
        'Como criar e configurar missões e recompensas?',
      ],
    },
    'admin:store': {
      label: 'Catálogo de Itens',
      prompts: [
        'Como cadastrar itens, raridades e adds na Loja?',
      ],
    },
    'admin:economy': {
      label: 'Economia',
      prompts: [
        'Como equilibrar moedas, drops e preços do sistema?',
      ],
    },
  };

  return sectionMap[activeSection] || { label: 'Math Mastery', prompts: DEFAULT_QUICK_PROMPTS };
}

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
  // Suporta tanto [[action:ID|Rótulo]] quanto [Rótulo](#action:ID) e **negrito**
  const tokenRegex = /(\[\[action:[a-z0-9_]+\|[^\]]+\]\]|\[[^\]]+\]\(#action:[a-z0-9_]+\)|\*\*[^*]+\*\*)/gi;
  return lines.map((line, lineIdx) => {
    const parts = line.split(tokenRegex);
    return (
      <React.Fragment key={lineIdx}>
        {parts.map((part, i) => {
          if (part.startsWith('[[action:') && part.endsWith(']]')) {
            const inner = part.slice(9, -2);
            const sepIdx = inner.indexOf('|');
            if (sepIdx > 0) {
              const actionId = inner.slice(0, sepIdx).trim();
              const label = inner.slice(sepIdx + 1).trim();
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => dispatchAssistantAction(actionId)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    margin: '0.18rem 0.22rem 0.1rem 0',
                    padding: '0.18rem 0.52rem',
                    borderRadius: '999px',
                    border: '1px solid var(--gold-primary, #38bdf8)',
                    background: 'rgba(56, 189, 248, 0.18)',
                    color: 'var(--text-primary, #e0f2fe)',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    verticalAlign: 'middle',
                  }}
                >
                  <span>{label}</span>
                  <span style={{ opacity: 0.8 }}>↗</span>
                </button>
              );
            }
          }
          const mdMatch = part.match(/^\[([^\]]+)\]\(#action:([a-z0-9_]+)\)$/i);
          if (mdMatch) {
            const label = mdMatch[1].trim();
            const actionId = mdMatch[2].trim();
            return (
              <button
                key={i}
                type="button"
                onClick={() => dispatchAssistantAction(actionId)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  margin: '0.18rem 0.22rem 0.1rem 0',
                  padding: '0.18rem 0.52rem',
                  borderRadius: '999px',
                  border: '1px solid var(--gold-primary, #38bdf8)',
                  background: 'rgba(56, 189, 248, 0.18)',
                  color: 'var(--text-primary, #e0f2fe)',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  verticalAlign: 'middle',
                }}
              >
                <span>{label}</span>
                <span style={{ opacity: 0.8 }}>↗</span>
              </button>
            );
          }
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

interface AnchorOffset {
  right: number;
  bottom: number;
}

function GlbAssistantAvatar({
  url,
  size = 96,
  isTalking = false,
  onError,
}: {
  url: string;
  size?: number;
  isTalking?: boolean;
  onError: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef<Record<string, THREE.AnimationAction>>({});
  const onErrorRef = useRef(onError);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 100);

    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    scene.add(ambient);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 0.9);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1.15);
    dir.position.set(2.5, 4, 3.5);
    scene.add(dir);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const loader = new GLTFLoader();
    const clock = new THREE.Clock();

    loader.load(
      url,
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;
        model.traverse((obj: any) => {
          if (obj.isMesh) {
            obj.frustumCulled = false;
            if (obj.material) {
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              mats.forEach((m: any) => {
                if (m.map) {
                  m.map.magFilter = THREE.NearestFilter;
                  m.map.minFilter = THREE.NearestFilter;
                  m.map.needsUpdate = true;
                }
                m.needsUpdate = true;
              });
            }
          }
        });

        rootGroup.add(model);
        rootGroup.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(model);
        const boxSize = new THREE.Vector3();
        const boxCenter = new THREE.Vector3();
        box.getSize(boxSize);
        box.getCenter(boxCenter);

        const maxDim = Math.max(boxSize.x, boxSize.y, boxSize.z, 0.001);
        const targetHeight = 1.65;
        const scale = targetHeight / maxDim;
        model.scale.setScalar(scale);

        // Centraliza em X/Z e apoia os pés em y = 0
        model.position.set(
          -boxCenter.x * scale,
          -box.min.y * scale,
          -boxCenter.z * scale
        );

        const scaledHeight = boxSize.y * scale;
        camera.position.set(0.28, scaledHeight * 0.55, 2.75);
        camera.lookAt(0, scaledHeight * 0.48, 0);

        if (gltf.animations && gltf.animations.length > 0) {
          const mixer = new THREE.AnimationMixer(model);
          mixerRef.current = mixer;
          const map: Record<string, THREE.AnimationAction> = {};
          gltf.animations.forEach((clip) => {
            map[clip.name] = mixer.clipAction(clip);
          });
          actionsRef.current = map;

          const idleClip =
            gltf.animations.find(a => /idle/i.test(a.name)) || gltf.animations[0];
          if (idleClip) {
            map[idleClip.name]?.reset().play();
          }
        }
      },
      undefined,
      (err) => {
        console.warn('[VirtualAssistant] Falha ao carregar GLB, usando avatar nativo:', err);
        if (!disposed) onErrorRef.current();
      }
    );

    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (mixerRef.current) mixerRef.current.update(dt);
      // Leve balanço sutil para dar vida mesmo se o modelo estiver em idle
      rootGroup.rotation.y = Math.sin(clock.elapsedTime * 1.1) * 0.12 - 0.18;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      mixerRef.current?.stopAllAction();
      mixerRef.current = null;
      actionsRef.current = {};
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [url, size]);

  // Alterna animação quando estiver pensando/falando
  useEffect(() => {
    const actions = actionsRef.current;
    const keys = Object.keys(actions);
    if (keys.length === 0) return;
    const idleKey = keys.find(k => /idle/i.test(k)) || keys[0];
    const activeKey = keys.find(k => /(jump|walk|run)/i.test(k)) || idleKey;
    const target = isTalking ? actions[activeKey] : actions[idleKey];
    if (!target) return;
    Object.values(actions).forEach(a => {
      if (a !== target) a.fadeOut(0.2);
    });
    target.reset().fadeIn(0.2).play();
  }, [isTalking]);

  return (
    <div
      ref={hostRef}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        flexShrink: 0,
        pointerEvents: 'none',
      }}
    />
  );
}

const DEFAULT_OFFSET: AnchorOffset = { right: 20, bottom: 92 };

function clampOffset(offset: AnchorOffset, isOpen: boolean): AnchorOffset {
  if (typeof window === 'undefined') return offset;
  const maxRight = Math.max(12, window.innerWidth - (isOpen ? 330 : 52));
  const maxBottom = Math.max(12, window.innerHeight - (isOpen ? 420 : 52));
  return {
    right: Math.min(Math.max(10, offset.right), maxRight),
    bottom: Math.min(Math.max(12, offset.bottom), maxBottom),
  };
}

export default function VirtualAssistant() {
  const { currentUser, userData, updateUserDataLocally } = useAuth();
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

  const [offset, setOffset] = useState<AnchorOffset>(() => {
    try {
      const dbPos = (userData?.inventoryPreferences as any)?.assistantPos;
      if (typeof dbPos?.right === 'number' && typeof dbPos?.bottom === 'number') {
        return dbPos;
      }
      const key = userData?.uid ? `${POS_STORAGE_KEY}_${userData.uid}` : POS_STORAGE_KEY;
      const raw = localStorage.getItem(key) || localStorage.getItem(POS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.right === 'number' && typeof parsed?.bottom === 'number') {
          return parsed;
        }
      }
    } catch {}
    return DEFAULT_OFFSET;
  });

  // Sincroniza posição salva do banco/localStorage quando o usuário entra no sistema
  useEffect(() => {
    if (!userData?.uid) return;
    const dbPos = (userData.inventoryPreferences as any)?.assistantPos;
    if (typeof dbPos?.right === 'number' && typeof dbPos?.bottom === 'number') {
      setOffset(dbPos);
      try {
        localStorage.setItem(`${POS_STORAGE_KEY}_${userData.uid}`, JSON.stringify(dbPos));
      } catch {}
      return;
    }
    try {
      const raw = localStorage.getItem(`${POS_STORAGE_KEY}_${userData.uid}`) || localStorage.getItem(POS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.right === 'number' && typeof parsed?.bottom === 'number') {
          setOffset(parsed);
        }
      }
    } catch {}
  }, [userData?.uid, (userData?.inventoryPreferences as any)?.assistantPos]);

  const [resolvedGlbUrls, setResolvedGlbUrls] = useState<Partial<Record<AssistantPersona, string>>>({});
  const [activeSection, setActiveSection] = useState<string>(() => {
    try {
      return (window as any).__MM_ASSISTANT_SECTION__ || '';
    } catch {
      return '';
    }
  });
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isTalking, setIsTalking] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startRight: number;
    startBottom: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const base = import.meta.env.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const probePersona = async (p: AssistantPersona) => {
      const candidates = [
        `${normalizedBase}models/mojavatar_${p}.glb`,
        `${normalizedBase}mojavatar_${p}.glb`,
      ];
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

  const [, setViewportTick] = useState(0);
  useEffect(() => {
    const onResize = () => setViewportTick(t => t + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onCtx = (ev: Event) => {
      const sec = (ev as CustomEvent)?.detail?.section;
      if (typeof sec === 'string') setActiveSection(sec);
    };
    window.addEventListener('mm-assistant-context', onCtx);
    return () => window.removeEventListener('mm-assistant-context', onCtx);
  }, []);

  const contextual = useMemo(
    () => getContextualPrompts(location.pathname, activeSection),
    [location.pathname, activeSection]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, isOpen]);

  const saveOffsetForUser = useCallback((pos: AnchorOffset) => {
    try {
      if (userData?.uid) {
        localStorage.setItem(`${POS_STORAGE_KEY}_${userData.uid}`, JSON.stringify(pos));
      }
      localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(pos));
    } catch {}
    if (userData?.uid) {
      const newPrefs = { ...(userData.inventoryPreferences || {}), assistantPos: pos };
      updateUserDataLocally({ inventoryPreferences: newPrefs });
      Promise.resolve(
        supabase.from('users').update({ inventory_preferences: newPrefs }).eq('id', userData.uid)
      ).catch(() => {});
    }
  }, [userData?.uid, userData?.inventoryPreferences, updateUserDataLocally]);

  const startDrag = useCallback((e: React.PointerEvent) => {
    // Não inicia drag ao clicar em botões dentro do header
    if ((e.target as HTMLElement)?.closest('button')) return;
    e.preventDefault();
    const baseOffset = clampOffset(offset, isOpen);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startRight: baseOffset.right,
      startBottom: baseOffset.bottom,
      moved: false,
    };
    let latestPos = baseOffset;

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const dx = ev.clientX - dragRef.current.startX;
      const dy = ev.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragRef.current.moved = true;
      }
      latestPos = clampOffset(
        {
          right: dragRef.current.startRight - dx,
          bottom: dragRef.current.startBottom - dy,
        },
        isOpen
      );
      setOffset(latestPos);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragRef.current?.moved) {
        saveOffsetForUser(latestPos);
      }
      setTimeout(() => {
        dragRef.current = null;
      }, 20);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, [offset, isOpen, saveOffsetForUser]);

  const avatarConfig = useMemo<AvatarConfig>(() => {
    return BASE_PERSONA_CONFIGS[persona];
  }, [persona]);

  if (!currentUser || !userData) return null;
  if (userData.role === 'pending_teacher' || userData.role === 'pending_student') return null;
  if (location.pathname.startsWith('/gala')) return null;

  const personaLabel = persona === 'alex' ? 'Alex' : 'Steve';
  const renderOffset = clampOffset(offset, isOpen);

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
        activeSection: contextual.label,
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

  // Estado minimizado: botão redondo, translúcido, quase transparente, com "?" e arrastável
  if (!isOpen) {
    return (
      <div
        onPointerDown={startDrag}
        onClick={() => {
          if (!dragRef.current?.moved) setIsOpen(true);
        }}
        title={`Ajuda IA • ${contextual.label} (arraste para mover)`}
        style={{
          position: 'fixed',
          bottom: `${renderOffset.bottom}px`,
          right: `${renderOffset.right}px`,
          zIndex: 99990,
          width: '40px',
          height: '40px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '50%',
          background: 'var(--bg-panel, rgba(15, 23, 42, 0.22))',
          color: 'var(--text-primary, rgba(241, 245, 249, 0.85))',
          border: '1px solid var(--border-glass, rgba(148, 163, 184, 0.3))',
          boxShadow: 'var(--shadow-glass, 0 2px 10px rgba(0, 0, 0, 0.14))',
          cursor: 'grab',
          backdropFilter: 'blur(6px)',
          userSelect: 'none',
          touchAction: 'none',
          opacity: 0.72,
          transition: 'opacity 0.15s ease, border-color 0.15s ease, background 0.15s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = '0.98';
          e.currentTarget.style.borderColor = 'var(--gold-primary, rgba(16, 185, 129, 0.65))';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.opacity = '0.72';
          e.currentTarget.style.borderColor = 'var(--border-glass, rgba(148, 163, 184, 0.3))';
        }}
      >
        <HelpCircle size={20} strokeWidth={2.2} />
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        bottom: `${renderOffset.bottom}px`,
        right: `${renderOffset.right}px`,
        zIndex: 99990,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        pointerEvents: 'none',
        maxWidth: 'calc(100vw - 20px)',
      }}
    >
      {/* BALÃO DE MENSAGEM DISCRETO E ARRASTÁVEL ACIMA DA CABEÇA */}
      <div
        className="glass-panel"
        style={{
          pointerEvents: 'auto',
          position: 'relative',
          width: 'min(325px, calc(100vw - 24px))',
          maxHeight: 'min(380px, 55vh)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '14px',
          border: '1px solid var(--border-glass, rgba(148, 163, 184, 0.28))',
          boxShadow: 'var(--shadow-glass, 0 10px 28px rgba(0, 0, 0, 0.32))',
          overflow: 'visible',
          marginBottom: '8px',
          background: 'var(--bg-panel, rgba(15, 23, 42, 0.92))',
          color: 'var(--text-primary, #f8fafc)',
          backdropFilter: 'blur(12px)',
        }}
      >
        {/* Cabeçalho arrastável */}
        <div
          onPointerDown={startDrag}
          title="Arraste para mover a janela"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.4rem',
            padding: '0.5rem 0.7rem',
            borderBottom: '1px solid var(--border-glass, rgba(148, 163, 184, 0.16))',
            background: 'var(--bg-card, rgba(148, 163, 184, 0.08))',
            borderTopLeftRadius: '14px',
            borderTopRightRadius: '14px',
            cursor: 'grab',
            userSelect: 'none',
            touchAction: 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.38rem', minWidth: 0 }}>
            <GripHorizontal size={14} style={{ color: 'var(--text-secondary, #94a3b8)', flexShrink: 0 }} />
            <Bot size={15} style={{ color: 'var(--gold-primary, #34d399)', flexShrink: 0 }} />
            <span style={{ fontSize: '0.78rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {personaLabel} • Assistente
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
            <button
              type="button"
              onClick={() => setPersona(p => (p === 'alex' ? 'steve' : 'alex'))}
              title={`Trocar para ${persona === 'alex' ? 'Steve' : 'Alex'}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.22rem',
                padding: '0.2rem 0.42rem',
                fontSize: '0.68rem',
                borderRadius: '7px',
                border: '1px solid var(--border-glass, rgba(148, 163, 184, 0.25))',
                background: 'var(--bg-card, rgba(148, 163, 184, 0.1))',
                color: 'var(--text-primary, #f8fafc)',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              <Users size={11} />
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
                  width: '24px',
                  height: '24px',
                  borderRadius: '7px',
                  border: '1px solid rgba(148, 163, 184, 0.2)',
                  background: 'transparent',
                  color: 'var(--text-secondary, #94a3b8)',
                  cursor: 'pointer',
                }}
              >
                <Trash2 size={12} />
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
                width: '24px',
                height: '24px',
                borderRadius: '7px',
                border: '1px solid rgba(148, 163, 184, 0.2)',
                background: 'transparent',
                color: 'var(--text-secondary, #94a3b8)',
                cursor: 'pointer',
              }}
            >
              <Minimize2 size={12} />
            </button>
          </div>
        </div>

        {/* Corpo das mensagens */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '0.65rem 0.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
            fontSize: '0.78rem',
            lineHeight: 1.42,
          }}
        >
          {messages.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div
                style={{
                  padding: '0.55rem 0.65rem',
                  borderRadius: '10px',
                  background: 'var(--bg-card, rgba(16, 185, 129, 0.09))',
                  border: '1px solid var(--border-glass, rgba(16, 185, 129, 0.22))',
                  color: 'var(--text-primary, #f8fafc)',
                }}
              >
                Olá{userData.name ? `, ${userData.name.split(' ')[0]}` : ''}! Você está em <strong>{contextual.label}</strong>. Clique em uma sugestão abaixo ou pergunte qualquer coisa sobre o sistema:
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                {contextual.prompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => handleSend(qp)}
                    style={{
                      fontSize: '0.68rem',
                      padding: '0.26rem 0.5rem',
                      borderRadius: '999px',
                      border: '1px solid var(--border-glass, rgba(148, 163, 184, 0.28))',
                      background: 'var(--bg-card, rgba(148, 163, 184, 0.08))',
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
                    padding: '0.48rem 0.68rem',
                    borderRadius: isUser ? '12px 12px 3px 12px' : '12px 12px 12px 3px',
                    background: isUser
                      ? 'var(--gold-primary, #2563eb)'
                      : 'var(--bg-card, rgba(148, 163, 184, 0.12))',
                    color: isUser ? 'var(--text-on-gold, #ffffff)' : 'var(--text-primary, #f1f5f9)',
                    border: isUser ? 'none' : '1px solid var(--border-glass, rgba(148, 163, 184, 0.18))',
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
                gap: '0.35rem',
                padding: '0.4rem 0.6rem',
                borderRadius: '10px',
                background: 'rgba(148, 163, 184, 0.12)',
                fontSize: '0.72rem',
                color: 'var(--text-secondary, #94a3b8)',
              }}
            >
              <Loader2 size={13} className="animate-spin" />
              <span>Pensando...</span>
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
            gap: '0.35rem',
            padding: '0.45rem 0.6rem',
            borderTop: '1px solid var(--border-glass, rgba(148, 163, 184, 0.16))',
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Digite sua dúvida..."
            disabled={loading}
            style={{
              flex: 1,
              padding: '0.4rem 0.6rem',
              borderRadius: '8px',
              border: '1px solid var(--border-glass, rgba(148, 163, 184, 0.25))',
              background: 'var(--bg-card, rgba(15, 23, 42, 0.08))',
              color: 'var(--text-primary, #f8fafc)',
              fontSize: '0.76rem',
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
              width: '30px',
              height: '30px',
              borderRadius: '8px',
              border: 'none',
              background: input.trim() && !loading ? 'var(--gold-primary, #10b981)' : 'var(--bg-card, rgba(148, 163, 184, 0.2))',
              color: input.trim() && !loading ? 'var(--text-on-gold, #ffffff)' : 'var(--text-secondary, #94a3b8)',
              cursor: input.trim() && !loading ? 'pointer' : 'not-allowed',
              flexShrink: 0,
            }}
          >
            <Send size={13} />
          </button>
        </form>

        {/* Pontinha do balão apontando para a cabeça do personagem */}
        <div
          style={{
            position: 'absolute',
            bottom: '-7px',
            right: '38px',
            width: '14px',
            height: '14px',
            transform: 'rotate(45deg)',
            background: 'var(--bg-panel, rgba(15, 23, 42, 0.92))',
            borderRight: '1px solid var(--border-glass, rgba(148, 163, 184, 0.28))',
            borderBottom: '1px solid var(--border-glass, rgba(148, 163, 184, 0.28))',
          }}
        />
      </div>

      {/* PERSONAGEM 3D COMPACTO ABAIXO DO BALÃO */}
      <div
        style={{
          pointerEvents: 'auto',
          position: 'relative',
          display: 'flex',
          alignItems: 'flex-end',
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
            top: '2px',
            right: '0px',
            zIndex: 2,
            width: '18px',
            height: '18px',
            borderRadius: '999px',
            border: '1px solid var(--border-glass, rgba(255,255,255,0.2))',
            background: 'var(--bg-panel, rgba(15, 23, 42, 0.72))',
            color: 'var(--text-primary, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={10} />
        </button>
        {resolvedGlbUrls[persona] ? (
          <GlbAssistantAvatar
            url={resolvedGlbUrls[persona]!}
            size={96}
            isTalking={loading || isTalking}
            onError={() => setResolvedGlbUrls(prev => {
              const next = { ...prev };
              delete next[persona];
              return next;
            })}
          />
        ) : (
          <AvatarCharacter
            config={avatarConfig}
            animation={loading || isTalking ? 'victory' : 'idle'}
            size={92}
            interactive={false}
            role={personaLabel}
          />
        )}
      </div>
    </div>
  );
}
