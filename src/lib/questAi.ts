import { supabase } from './supabase';
import type { MissionGameMode } from './gameModes';
import { getGrokConfig } from './aiConfig';

/**
 * Gera a descrição da missão usando a IA (Groq). Regras:
 *  - SÓ entra em cena se o campo "Descrição (Lore da Missão)" estiver vazio.
 *  - O texto gerado é PERSISTIDO (system_collections: ai_quest_flavors/<questId>),
 *    para não ser regenerado/sobrescrito a cada carregamento.
 *  - Sem IA disponível/falha → retorna vazio (nada de texto de fallback).
 */

const STORE = 'ai_quest_flavors';

const cache = new Map<string, string>();

export async function getStoredFlavor(questId: string): Promise<string | null> {
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', STORE)
      .eq('doc_id', questId)
      .limit(1);
    return data?.[0]?.data?.text || null;
  } catch (e) { return null; }
}

async function saveStoredFlavor(questId: string, text: string) {
  try {
    // Garante uma única linha (remove duplicatas antigas) e grava
    await supabase.from('system_collections').delete().eq('collection_name', STORE).eq('doc_id', questId);
    await supabase.from('system_collections').insert({ collection_name: STORE, doc_id: questId, tenant_id: null, data: { text } });
  } catch (e) { /* ignore */ }
}

const MODE_PROMPT_CONTEXT: Record<MissionGameMode, string> = {
  rpg: 'épica de RPG e pedagógica sobre uma batalha de matemática',
  arcade: 'empolgante sobre uma fase de ação 3D estilo Arcade Beat Em Up enfrentando ondas de monstros e chefes',
  chess: 'estratégica sobre uma partida de Xadrez 3D em busca do Xeque-Mate (NÃO mencione arena de contas ou perguntas)',
  rubik: 'desafiadora sobre resolver o Cubo Mágico 3D (3x3, 2x2 ou Pyraminx) no menor tempo possível (NÃO mencione batalha ou perguntas)',
  board: 'envolvente sobre uma partida de Banco Imobiliário 3D com dados, propriedades e estratégia financeira (NÃO mencione arena ou perguntas)',
};

export async function fetchAiQuestFlavor(
  questId: string,
  title: string,
  description?: string,
  gameMode: MissionGameMode = 'rpg'
): Promise<string> {
  // Se o professor preencheu a descrição, ela prevalece — a IA não entra em cena.
  if (description && description.trim()) return description.trim();

  const cacheKey = gameMode === 'rpg' ? questId : `${questId}_${gameMode}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey)!;

  // Texto já gerado anteriormente? Reutiliza (não regenera).
  const stored = await getStoredFlavor(cacheKey);
  if (stored) {
    cache.set(cacheKey, stored);
    return stored;
  }

  const cfg = await getGrokConfig();
  console.log('[questAi]', title, '| mode:', gameMode, '| chave?', !!cfg?.apiKey, '| modelo:', cfg?.model);
  if (cfg?.apiKey) {
    const modeDesc = MODE_PROMPT_CONTEXT[gameMode] || MODE_PROMPT_CONTEXT.rpg;
    const userPrompt = `Escreva UMA frase curta (máximo 15 palavras), ${modeDesc}, com o título "${title}". Não use aspas nem emojis.`;

    for (const model of [cfg.model || 'qwen/qwen3.8-27b', 'qwen/qwen3.8-27b', 'groq/compound-mini']) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: 'Você escreve frases curtas e coerentes com o modo de jogo da missão escolar, em português brasileiro.' },
              { role: 'user', content: userPrompt },
            ],
            max_tokens: 200,
            temperature: 0.8,
          }),
        });
        if (res.ok) {
          const json = await res.json();
          const msg = json?.choices?.[0]?.message || {};
          const text = (msg.content || '').trim();
          console.log('[questAi] Groq OK (', model, '):', JSON.stringify(text).slice(0, 200));
          if (text) {
            cache.set(cacheKey, text);
            await saveStoredFlavor(cacheKey, text); // persiste para não regenerar
            return text;
          }
        } else {
          const errBody = await res.text().catch(() => '');
          console.log('[questAi] erro Groq (', model, '):', res.status, errBody.slice(0, 200));
        }
      } catch (e) { console.log('[questAi] exceção (', model, '):', e); }
    }
  }

  // Sem IA disponível/falhou: retorna vazio (sem fallback)
  cache.set(cacheKey, '');
  return '';
}

const IMPATIENT_FALLBACKS: { match: RegExp; lines: string[] }[] = [
  { match: /slime|gosma/i, lines: ['Glub glub... tô derretendo de esperar!', 'Bloop! Vai jogar hoje ou amanhã?'] },
  { match: /golem|pedra/i, lines: ['PEDRA... NÃO TEM... PRESSA... MAS JOGA LOGO!', 'CRACK... MINHAS JUNTAS TÃO TRAVANDO!'] },
  { match: /esqueleto|skeleton/i, lines: ['Meus ossos já tão enferrujando, joga aí!', 'Clack clack! Eu não tenho o dia todo!'] },
  { match: /drag[aã]o|dragon/i, lines: ['Grrr... meu fogo vai apagar de tanto esperar!', 'Mexa logo essa peça, humano!'] },
];

/**
 * Gera uma fala curta e impaciente na personalidade/linguagem do monstro quando o jogador demora a jogar.
 */
export async function fetchAiImpatientLine(monsterName: string): Promise<string> {
  try {
    const cfg = await getGrokConfig();
    if (cfg?.apiKey) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model || 'qwen/qwen3.8-27b',
          messages: [
            {
              role: 'system',
              content:
                'Você interpreta personagens/monstros de um jogo escolar de Xadrez 3D. Responda com UMA frase bem curta (máximo 10 palavras), divertida e impaciente porque o adversário está demorando para jogar, usando o jeito de falar do personagem.',
            },
            {
              role: 'user',
              content: `Personagem: "${monsterName}". O jogador está demorando muito para mover uma peça. Diga algo curto e impaciente no estilo desse personagem (sem aspas).`,
            },
          ],
          max_tokens: 80,
          temperature: 0.9,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const text = (json?.choices?.[0]?.message?.content || '').trim();
        if (text) return text.replace(/^["']|["']$/g, '').slice(0, 75);
      }
    }
  } catch { /* fallback below */ }

  for (const entry of IMPATIENT_FALLBACKS) {
    if (entry.match.test(monsterName)) {
      return entry.lines[Math.floor(Math.random() * entry.lines.length)];
    }
  }
  const generic = [
    `${monsterName}: Vamos logo, eu não tenho o dia todo!`,
    `${monsterName}: Ei! Vai jogar ou vai ficar só olhando?`,
    `${monsterName}: Tic-tac... minha vez está esperando!`,
  ];
  return generic[Math.floor(Math.random() * generic.length)];
}