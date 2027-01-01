import { getGrokConfig } from './aiConfig';

export type OwnerGender = 'male' | 'female';

export function ownerBossTerm(ownerGender: OwnerGender = 'male'): string {
  return ownerGender === 'female' ? 'patroa' : 'patrão';
}

export interface MorningWakeStep {
  text: string;
  duration: number;
  kind: 'stretch' | 'bathroom' | 'brush' | 'wash' | 'dress' | 'mood';
}

let cachedAiMorningLine: { key: string; text: string } | null = null;
let aiMorningInFlight = false;
const cachedAiOwnerThoughts: Record<'house' | 'land' | 'reply', { text: string; at: number } | null> = {
  house: null,
  land: null,
  reply: null,
};
let aiOwnerThoughtInFlight = false;

export function prefetchAiOwnerThought(params: {
  kind: 'house' | 'land' | 'reply';
  ownerGender: OwnerGender;
  moodScore: number;
  hectares?: number;
  caretakerName?: string;
}) {
  const cur = cachedAiOwnerThoughts[params.kind];
  if (aiOwnerThoughtInFlight || (cur && Date.now() - cur.at < 90000)) return;
  aiOwnerThoughtInFlight = true;
  (async () => {
    try {
      const cfg = await getGrokConfig();
      if (!cfg?.apiKey) return;
      const who = params.ownerGender === 'female' ? 'uma dona de rancho' : 'um dono de rancho';
      const tone = params.moodScore < 0 ? 'meio cansado e pensativo' : 'tranquilo e animado';
      const topic =
        params.kind === 'house'
          ? `descansando dentro da casinha do rancho`
          : params.kind === 'land'
            ? `caminhando pelo terreno de ${params.hectares ?? 0.5} ha pensando em expandir e melhorar a fazenda`
            : `respondendo cordialmente ao cuidador ${params.caretakerName || ''}`;
      const prompt =
        `Gere UMA frase curta (máx 46 caracteres, português BR, 1 emoji) para ${who} (${tone}) ${topic}. Apenas a frase.`;
      const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model: cfg.model || 'llama-3.1-8b-instant',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.9,
          max_tokens: 35,
        }),
      });
      if (!resp.ok) return;
      const json = await resp.json();
      const raw = String(json?.choices?.[0]?.message?.content || '').replace(/^["'«]|["'»]$/g, '').trim();
      if (raw && raw.length <= 68) {
        cachedAiOwnerThoughts[params.kind] = { text: raw, at: Date.now() };
      }
    } catch {
      /* fallback local */
    } finally {
      aiOwnerThoughtInFlight = false;
    }
  })();
}

export function pickOwnerHouseActivity(moodScore: number, ownerGender: OwnerGender = 'male'): string {
  const ai = cachedAiOwnerThoughts.house;
  if (ai && Date.now() - ai.at < 120000 && Math.random() < 0.55) {
    cachedAiOwnerThoughts.house = null;
    return ai.text;
  }
  const pool = moodScore < 0
    ? [
        '☕ Tomando um café quieto na sala...',
        '📒 Conferindo os gastos e lucros do rancho...',
        '🛋️ Descansando a cabeça no sofá...',
        '🍵 Preparando um chá de ervas...',
        '🪟 Olhando a paisagem pela janela...',
        '🧮 Fazendo contas para o próximo mês...',
      ]
    : [
        '🍳 Preparando um lanchinho na cozinha!',
        '🎸 Tocando uma moda no violão 🎶',
        '📒 Planejando melhorias para o rancho!',
        '🧹 Dando uma ajeitada na sala...',
        '🧰 Organizando ferramentas e sementes!',
        '🍰 Fazendo um bolo caseiro pro café! 😋',
        '📊 Anotando ideias de lucro e finanças!',
        '🪴 Cuidando dos vasinhos da janela...',
        ownerGender === 'female' ? '📖 Lendo um bom livro no sofá 🛋️' : '📻 Ouvindo música calma no rádio',
        ownerGender === 'female' ? '✉️ Escrevendo recados na escrivaninha ✍️' : '♟️ Treinando umas jogadas de xadrez 🧠',
      ];
  return pool[Math.floor(Math.random() * pool.length)];
}

export function pickOwnerLandSurveyLine(hectares: number, moodScore: number): string {
  const ai = cachedAiOwnerThoughts.land;
  if (ai && Date.now() - ai.at < 120000 && Math.random() < 0.55) {
    cachedAiOwnerThoughts.land = null;
    return ai.text;
  }
  const pool = moodScore < 0
    ? [
        `📐 Medindo esses ${hectares} ha... passo a passo.`,
        '🌳 Pensando onde plantar mais sem gastar muito...',
        '🗺️ Planejando quando expandir esse terreno...',
        '🌬️ Respirando ar puro fora da rotina...',
      ]
    : [
        `📐 Será que cabe um novo pasto pra cá?`,
        `🌳 Esse cantinho ficaria lindo com pomar!`,
        `🗺️ De olho pra expandir além de ${hectares} ha! ✨`,
        '🌱 Pensando em novas plantações por aqui!',
        '🏗️ Imaginando o rancho todo evoluído! 💡',
        '☀️ Que vista linda desse pedaço da fazenda!',
        '🧭 Conferindo os limites do terreno no horizonte...',
        '💰 Calculando onde investir as próximas moedas!',
      ];
  return pool[Math.floor(Math.random() * pool.length)];
}

export function pickOwnerReplyToCaretaker(caretakerName: string, moodScore: number, caretakerSaid: string): string {
  const ai = cachedAiOwnerThoughts.reply;
  if (ai && Date.now() - ai.at < 120000 && Math.random() < 0.4) {
    cachedAiOwnerThoughts.reply = null;
    return ai.text;
  }
  const lower = (caretakerSaid || '').toLowerCase();
  if (moodScore < -10) {
    return [
      `Valeu, ${caretakerName}... 😐`,
      'Certo, continua aí que já volto. 😮‍💨',
      'Beleza, obrigado pelo aviso.',
    ][Math.floor(Math.random() * 3)];
  }
  if (/sosseg|ordem|confere|tudo/i.test(lower)) {
    return [
      `Ótimo, ${caretakerName}! Obrigado! 👍`,
      `Show, ${caretakerName}! Vou ver a horta! 🌱`,
      `Beleza! Qualquer coisa me chama! 😊`,
    ][Math.floor(Math.random() * 3)];
  }
  if (/cocô|sujeira|limp|palha|banho|cocho|água|horta/i.test(lower)) {
    return [
      `Isso aí, ${caretakerName}, capricha! 👏`,
      `Muito obrigado pela ajuda, ${caretakerName}! 💚`,
      `Excelente iniciativa! Valeu! ✨`,
    ][Math.floor(Math.random() * 3)];
  }
  return [
    `Tudo certo por aqui, ${caretakerName}! 😊`,
    `Valeu, ${caretakerName}! Bom trabalho! 👍`,
    `Que bom! Se precisar estou por perto! 🏡`,
  ][Math.floor(Math.random() * 3)];
}

export function getCachedAiMorningLine(moodScore: number): string | null {
  const bucket = moodScore >= 10 ? 'good' : moodScore < 0 ? 'bad' : 'neutral';
  if (cachedAiMorningLine && cachedAiMorningLine.key === bucket) {
    return cachedAiMorningLine.text;
  }
  return null;
}

/**
 * Prefetch não-bloqueante via IA (Groq) para gerar uma fala matinal única ao acordar conforme o humor do avatar.
 * Mantém fallback imediato offline caso não haja chave ou falhe.
 */
export function prefetchAiMorningSpeech(params: {
  moodScore: number;
  ownerGender: OwnerGender;
  petsCount: number;
  hasRooster: boolean;
}) {
  if (aiMorningInFlight) return;
  const bucket = params.moodScore >= 10 ? 'good' : params.moodScore < 0 ? 'bad' : 'neutral';
  if (cachedAiMorningLine?.key === bucket) return;
  aiMorningInFlight = true;
  (async () => {
    try {
      const cfg = await getGrokConfig();
      if (!cfg?.apiKey) return;
      const moodDesc =
        params.moodScore >= 15
          ? 'muito animado, feliz e descansado'
          : params.moodScore >= 0
            ? 'tranquilo e disposto'
            : params.moodScore >= -20
              ? 'meio cansado, resmungão e mal-humorado'
              : 'muito irritado, exausto e rabugento';
      const who = params.ownerGender === 'female' ? 'uma fazendeira' : 'um fazendeiro';
      const prompt =
        `Gere UMA única fala curta (máximo 52 caracteres, em português do Brasil, com 1 emoji no final) para ${who} acabando de acordar no rancho (${params.petsCount} animais${params.hasRooster ? ', galo cantou' : ''}), sentindo-se ${moodDesc}. Responda apenas a frase, sem aspas.`;
      const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model || 'llama-3.1-8b-instant',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.9,
          max_tokens: 40,
        }),
      });
      if (!resp.ok) return;
      const json = await resp.json();
      const raw = String(json?.choices?.[0]?.message?.content || '').replace(/^["'«]|["'»]$/g, '').trim();
      if (raw && raw.length <= 72) {
        cachedAiMorningLine = { key: bucket, text: raw };
      }
    } catch {
      /* fallback local automático */
    } finally {
      aiMorningInFlight = false;
    }
  })();
}

/**
 * Monta uma sequência realista, variada e sensível ao humor do jogador ao acordar dentro da casa
 * (de pijama: espreguiça, levanta devagar, faz higiene em ordem aleatória e só assobia/dá bom dia se estiver de bom humor).
 */
export function buildMorningWakeSequence(moodScore: number, ownerGender: OwnerGender = 'male'): MorningWakeStep[] {
  const isF = ownerGender === 'female';
  const oa = isF ? 'a' : 'o';
  const steps: MorningWakeStep[] = [
    {
      kind: 'stretch',
      text: moodScore < 0 ? '🥱 Que preguiça... já amanheceu?' : '🥱 *Espreguiçando devagar...*',
      duration: 2.3 + Math.random() * 0.9,
    },
  ];

  // Rotina de higiene matinal em ordem e presença aleatória para nunca parecer robótico
  const middlePool: MorningWakeStep[] = [
    { kind: 'bathroom', text: '🚽 Dando uma passada no banheiro...', duration: 2.4 + Math.random() * 0.8 },
    { kind: 'brush', text: '🪥 Escovando os dentes...', duration: 2.4 + Math.random() * 0.7 },
    { kind: 'wash', text: '💦 Lavando o rosto pra despertar!', duration: 2.1 + Math.random() * 0.7 },
  ];
  for (let i = middlePool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = middlePool[i];
    middlePool[i] = middlePool[j];
    middlePool[j] = tmp;
  }
  const takeCount = Math.random() < 0.3 ? 2 : 3;
  steps.push(...middlePool.slice(0, takeCount));

  steps.push({
    kind: 'dress',
    text: '👕 Trocando o pijama...',
    duration: 2.0 + Math.random() * 0.6,
  });

  const aiLine = getCachedAiMorningLine(moodScore);
  if (moodScore >= 0) {
    const happyPool = [
      '🎶 *Assobiando uma canção alegre!*',
      `🎵 *Cantarolando animad${oa} pra lida!*`,
      '☀️ Que manhã linda lá fora! 🎶',
    ];
    steps.push({
      kind: 'mood',
      text: aiLine || happyPool[Math.floor(Math.random() * happyPool.length)],
      duration: 2.2,
    });
  } else {
    const grumpyPool = [
      `😒 Acordei atravessad${oa} hoje...`,
      `😮‍💨 Dormi mal demais... que sono!`,
      `😠 Nem vem com bom dia hoje...`,
    ];
    steps.push({
      kind: 'mood',
      text: aiLine || grumpyPool[Math.floor(Math.random() * grumpyPool.length)],
      duration: 2.3,
    });
  }

  return steps;
}

export interface SpeechPetRef {
  name?: string | null;
  speciesName?: string | null;
  hasCustomName?: boolean;
  gender?: 'male' | 'female';
}

export interface CaretakerSpeechContext {
  pet?: SpeechPetRef | null;
  pets?: SpeechPetRef[];
  familiarity?: number; // 0..1: cresce com os dias de trabalho e com cada cuidado direto ao animal
  traits?: string[];
  ownerNearAndLooking?: boolean; // verdadeiro apenas quando o avatar do jogador está fora de casa, próximo e olhando
}

export function petGenderTerms(pet?: SpeechPetRef | null) {
  const isF = pet?.gender === 'female';
  const hasCustom = Boolean(pet?.hasCustomName && pet?.name && pet.name.trim());
  const custom = hasCustom ? pet!.name!.trim() : '';
  const spClean = (pet?.speciesName || '').trim();
  const spWord = spClean ? spClean.toLowerCase() : (isF ? 'animalzinho' : 'animalzinho');
  return {
    isFemale: isF,
    hasCustomName: hasCustom,
    speciesWord: spWord,
    // Nome próprio quando batizado; caso contrário, usa espécie ou termo carinhoso respeitando gênero
    callName: hasCustom ? custom : (isF ? 'amiguinha' : 'amiguinho'),
    directName: hasCustom ? custom : (spClean || (isF ? 'amiguinha' : 'amiguinho')),
    subjectWithArticle: hasCustom ? `${isF ? 'a' : 'o'} ${custom}` : (isF ? 'essa amiguinha' : 'esse amigão'),
    ofTarget: hasCustom ? `${isF ? 'da' : 'do'} ${custom}` : (isF ? 'dela' : 'dele'),
    toTarget: hasCustom ? `${isF ? 'pra' : 'pro'} ${custom}` : (isF ? 'pra você, amiguinha' : 'pra você, amigão'),
    pronoun: isF ? 'ela' : 'ele',
    cuteAdj: isF ? 'fofinha' : 'fofinho',
    smartAdj: isF ? 'esperta' : 'esperto',
    littleAdj: isF ? 'pequena' : 'pequeno',
  };
}

export function pickFarmerGreeting(
  livingPets: SpeechPetRef[],
  hasRoosterLive: boolean,
  afterWake: boolean,
  moodScore = 10
): string {
  if (moodScore < -10) {
    const grumps = [
      'Dia difícil já começando... 😮‍💨',
      'Vamos logo ver o que tem pra fazer... 😒',
      'Sem clima pra conversa fiada hoje... 😠',
    ];
    return grumps[Math.floor(Math.random() * grumps.length)];
  }
  if (moodScore < 0) {
    return 'Olha o dia aí... hora de dar um jeito no rancho. 😐';
  }
  const cnt = livingPets.length;
  if (cnt === 0) {
    return hasRoosterLive && afterWake ? 'Bom dia! O galo já cantou! 🐓☀️' : 'Bom dia! Dia lindo no rancho! ☀️';
  }
  if (cnt === 1) {
    const t = petGenderTerms(livingPets[0]);
    if (hasRoosterLive && afterWake) {
      return `Bom dia! O galo cantou, hora de cuidar ${t.ofTarget}! 🐓☀️`;
    }
    return `Bom dia! Hora de cuidar ${t.ofTarget}! ☀️`;
  }
  return hasRoosterLive && afterWake
    ? 'Bom dia! O galo cantou, bora cuidar dos bichos! 🐓☀️'
    : 'Bom dia! Hora de cuidar dos bichos! ☀️';
}

export function pickFarmerWatchPhrase(livingPets: SpeechPetRef[]): string {
  if (livingPets.length === 0) return 'Cafezinho olhando o rancho ☕🌿';
  if (livingPets.length === 1) {
    const t = petGenderTerms(livingPets[0]);
    return `Cafezinho olhando ${t.subjectWithArticle} ☕💚`;
  }
  return 'Cafezinho olhando os bichos ☕💚';
}

export function pickFarmerAffectionLine(pet: SpeechPetRef, isSleepingHours: boolean, visitorName?: string | null): string {
  const t = petGenderTerms(pet);
  if (visitorName) {
    const pool = [
      `Bem-vindo, ${visitorName}! 🤠`,
      `Olha como ${t.pronoun} é ${t.smartAdj}!`,
      'Fique à vontade no rancho! 💚',
    ];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  if (isSleepingHours) {
    const pool = [
      `Boa noite, ${t.callName}! 🌙`,
      `Dorme bem, ${t.callName}! 💤`,
    ];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  const pool = [
    `Que ${t.cuteAdj}! 💚`,
    `Carinho ${t.toTarget}! 💚`,
    `Estou aqui, ${t.callName}! 🐾`,
    `Você é demais, ${t.callName}! 🐾`,
  ];
  return pool[Math.floor(Math.random() * pool.length)];
}

export type CaretakerPersonalityKind = 'culto' | 'simples' | 'alegre' | 'recatado' | 'piadista' | 'resmungao';

export function computeCaretakerBaselineFamiliarity(
  hiredAtIso?: string | null,
  traits: string[] = [],
  nowMs = Date.now()
): number {
  const hiredMs = hiredAtIso ? Date.parse(hiredAtIso) : NaN;
  const elapsedHours = Number.isFinite(hiredMs) && hiredMs <= nowMs ? (nowMs - hiredMs) / 3600000 : 0;
  let base = 0.16;
  if (elapsedHours >= 72) base = 0.92;
  else if (elapsedHours >= 24) base = 0.50 + ((elapsedHours - 24) / 48) * 0.34;
  else if (elapsedHours >= 2) base = 0.24 + ((elapsedHours - 2) / 22) * 0.26;

  if (traits.includes('carinhoso') || traits.includes('observador') || traits.includes('paciente')) base += 0.10;
  if (traits.includes('esquecido') || traits.includes('distraido')) base -= 0.10;
  if (traits.includes('resmungao') || traits.includes('impaciente') || traits.includes('brusco')) base -= 0.06;
  return Math.max(0.12, Math.min(0.95, base));
}

function familiarityTier(fam = 0.5, traits: string[] = []): 'novice' | 'acquainted' | 'close' {
  const eff = fam + (traits.includes('esquecido') || traits.includes('distraido') ? -0.08 : 0);
  if (eff < 0.38) return 'novice';
  if (eff < 0.72) return 'acquainted';
  return 'close';
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function pickCaretakerIntroPetLine(
  pet: SpeechPetRef,
  personality: CaretakerPersonalityKind = 'simples',
  gender: 'male' | 'female' = 'male',
  traits: string[] = []
): string {
  const t = petGenderTerms(pet);
  const name = t.directName;
  const oa = gender === 'female' ? 'a' : 'o';
  const caring = traits.includes('carinhoso') || traits.includes('paciente');
  const forgetful = traits.includes('esquecido') || traits.includes('distraido');
  switch (personality) {
    case 'culto':
      return forgetful
        ? `Prazer em conhecê-${t.isFemale ? 'la' : 'lo'}, ${name}... vou anotar bem esse nome! 🤝`
        : `Muito prazer, ${name}! Será uma honra zelar pelo seu bem-estar. 🤗`;
    case 'simples':
      return caring
        ? `Ô meu Deus, prazerão ${name}! Vô tratá d'ocê com todo carinho! 💛`
        : `Prazer, ${name}! Vamo sê grande amig${oa} aqui nu rancho! 🤝`;
    case 'alegre':
      return `Oiêê, ${name}!! Que fofura você é, já adorei te conhecer!! 🤗✨`;
    case 'recatado':
      return `Olá, ${name}... prazer em te conhecer, vou cuidar de você direitinho... 💚`;
    case 'piadista':
      return forgetful
        ? `Prazer, ${name}! Prometo tentar não trocar seu nome até o almoço! 😂🤝`
        : gender === 'female'
          ? `E aí, ${name}! Muito prazer, sou sua nova cuidadora VIP! 😎🐾`
          : `E aí, ${name}! Muito prazer, sou seu novo mordomo VIP! 😎🐾`;
    case 'resmungao':
      return caring
        ? `Oi, ${name}. Não se assuste com minha cara séria, eu cuido bem. 🙂`
        : `Oi, ${name}... só não apronta comigo que a gente se entende! 😒🤝`;
  }
}

export function pickCaretakerBathStageLine(
  stage: 'lead' | 'scrub' | 'return',
  pet: SpeechPetRef,
  personality: CaretakerPersonalityKind = 'simples',
  gender: 'male' | 'female' = 'male',
  ctx?: CaretakerSpeechContext
): string {
  const t = petGenderTerms(pet);
  const name = t.directName;
  const oa = gender === 'female' ? 'a' : 'o';
  const traits = ctx?.traits || [];
  const tier = familiarityTier(ctx?.familiarity ?? 0.5, traits);
  const caring = traits.includes('carinhoso') || traits.includes('paciente');

  if (stage === 'lead') {
    if (tier === 'novice') {
      switch (personality) {
        case 'culto': return `Venha comigo até a estação de banho, ${name}, por gentileza. 🛁`;
        case 'simples': return `Vem cá cumigo, ${name}... é por aqui u banho! 🛁`;
        case 'alegre': return `Bora pro banho comigo, ${name}!! Vai ser bem rapidinho!! 🛁✨`;
        case 'recatado': return `Vem devagarinho comigo até o banho, ${name}... 🛁`;
        case 'piadista': return `Me acompanha até a ducha, ${name}, sem tentar fugir! 😂🛁`;
        case 'resmungao': return `Vem logo pro banho, ${name}, sem empacar no caminho! 🛁😒`;
      }
    }
    switch (personality) {
      case 'culto': return `Acompanhando ${t.subjectWithArticle} até a estação de higienização. 🛁`;
      case 'simples': return `Bora lá tomá um banho bão, ${name}! 🛁`;
      case 'alegre': return `Passeio pro spa de espuma com ${t.subjectWithArticle}!! 🛁🎉`;
      case 'recatado': return `Levando ${t.subjectWithArticle} calmamente para o banho... 🛁`;
      case 'piadista': return `Escolta oficial d${t.isFemale ? 'a' : 'o'} ${name} pro banho! 😎🛁`;
      case 'resmungao': return `Anda, ${name}, você já sabe o caminho do banho... 🛁`;
    }
  }

  if (stage === 'scrub') {
    if (tier === 'novice') {
      switch (personality) {
        case 'culto': return `Higienizando ${t.hasCustomName ? name : t.subjectWithArticle} com bastante cautela. 🫧`;
        case 'simples': return `Calma, ${name}, essa aguinha tá gostosa né? 🫧`;
        case 'alegre': return `Esfregando ${name} com muita espuma e alegria!! 🫧😄`;
        case 'recatado': return `Lavando você bem devagar pra não assustar, ${name}... prometo ser bem cuidados${oa}. 🫧`;
        case 'piadista': return `Tô aprendendo seu ponto de cócegas ainda, ${name}! 😂🫧`;
        case 'resmungao': return `Fica quiet${t.isFemale ? 'a' : 'o'} no banho, ${name}, tô lavando direito! 🫧`;
      }
    }
    if (tier === 'close') {
      switch (personality) {
        case 'culto': return caring ? `Banho suave e atencioso em nossa querida companhia, ${name}. 🫧💛` : `${name} sempre colabora lindamente no banho! 🫧✨`;
        case 'simples': return `Óia como ${name} já gosta dessa espuminha! Que lindeza! 🫧💛`;
        case 'alegre': return `${name}, você fica ainda mais ${t.cuteAdj} limpinh${t.isFemale ? 'a' : 'o'}!! 🫧💖`;
        case 'recatado': return `Prontinho, ${name}... você já confia no meu banho né? 🫧💚`;
        case 'piadista': return `Banho 5 estrelas pra celebridade ${name}! 😂🫧✨`;
        case 'resmungao': return `Até que você já fica comportad${t.isFemale ? 'a' : 'o'} no banho, ${name}... 🫧🙂`;
      }
    }
    return pickRandom([
      `Esfregando e deixando ${t.subjectWithArticle} cheiros${t.isFemale ? 'a' : 'o'}! 🫧`,
      `Bastante espuma pra cuidar de ${name}! 🫧🛁`,
    ]);
  }

  // return
  switch (personality) {
    case 'culto': return `Reconduzindo ${name}, agora limpo(a), de volta ao cercado. 🏡`;
    case 'simples': return `Vortando com ${t.subjectWithArticle} tudo cheirosinho pro cercado! 🏡✨`;
    case 'alegre': return `${name} limpinh${t.isFemale ? 'a' : 'o'} e feliz voltando pra casa!! 🏡💛`;
    case 'recatado': return `Pronto, ${name}... de volta ao cercado bem sequinho. 🏡💚`;
    case 'piadista': return `Devolvendo ${name} zero bala pro cercado! 😎🏡`;
    case 'resmungao': return `Pronto, ${name}, limpinho. Agora de volta pro cercado! 🏡`;
  }
}

export function pickCaretakerMorningLine(
  livingPets: SpeechPetRef[],
  isLate: boolean,
  personality: CaretakerPersonalityKind = 'simples',
  gender: 'male' | 'female' = 'male',
  familiarity = 0.5,
  ownerNearAndLooking = false
): string {
  const cnt = livingPets.length;
  const one = cnt === 1 ? petGenderTerms(livingPets[0]) : null;
  const samplePet = cnt > 0 ? petGenderTerms(livingPets[Math.floor(Math.random() * cnt)]) : null;
  const oa = gender === 'female' ? 'a' : 'o';
  const tier = familiarityTier(familiarity);
  if (isLate) {
    switch (personality) {
      case 'culto': return ownerNearAndLooking ? 'Peço desculpas pelo breve atraso desta manhã. Já estou iniciando os trabalhos.' : 'Um breve atraso hoje... já vou iniciar os trabalhos. 📋';
      case 'simples': return 'Vixe, atrasei um tiquim hoje, mais já cheguei na lida! 😅';
      case 'alegre': return 'Bom diaaa!! Corri igual foguete pra chegar logo!! 😅☀️';
      case 'recatado': return `Desculpe o atraso... já vou começar quietinh${oa}.`;
      case 'piadista': return ownerNearAndLooking ? 'O galo botou no soneca hoje, chefia! Cheguei! 😂' : 'O galo botou no soneca hoje! Mas cheguei! 😂';
      case 'resmungao': return 'Trânsito na porteira logo cedo... tô aqui, né.';
    }
  }
  if (tier === 'close' && samplePet?.hasCustomName && cnt >= 1) {
    switch (personality) {
      case 'culto': return `Bom dia! Já vou logo cumprimentar ${samplePet.subjectWithArticle} e conferir o plantel. ☀️`;
      case 'simples': return `Bão dia! Será que ${samplePet.subjectWithArticle} já acordou com fomi hoje? ☀️💛`;
      case 'alegre': return `Bom diaaa!! Cadê ${samplePet.subjectWithArticle} pra ganhar o primeiro carinho do dia?! ☀️💖`;
      case 'recatado': return `Bom dia... já vim ver como ${samplePet.subjectWithArticle} passou a noite. 💚`;
      case 'piadista': return `Bom dia, ${samplePet.callName}!! Dormiu melhor que eu, né? 😂☀️`;
      case 'resmungao': return `Bom dia, ${samplePet.callName}... vê se não aprontou enquanto eu dormia! ☀️🙂`;
    }
  }
  switch (personality) {
    case 'culto':
      return one ? `Bom dia. Já estou a postos para cuidar ${one.ofTarget} com atenção. ☀️` : 'Bom dia. Tudo organizado para o manejo de hoje. ☀️';
    case 'simples':
      return one ? `Bão dia! Vô lá oiá ${one.subjectWithArticle} logo cedo! ☀️` : 'Bão dia! Bora trabaiá e oiá os bicho tudo! ☀️';
    case 'alegre':
      return one ? `Bom diaaa!! Que alegria cuidar ${one.ofTarget} hoje!! ✨☀️` : 'Bom diaaa!! Mais um dia maravilhoso no rancho!! 🌟☀️';
    case 'recatado':
      return one ? `Bom dia... com licença, vou cuidar ${one.ofTarget}.` : 'Bom dia... já cheguei e vou começar o serviço.';
    case 'piadista':
      return one ? `Acorda ${one.callName}, que o serviço não paga boleto! 😂☀️` : 'Bom dia turma! O café já acabou ou ainda sobra pro peão? ☕😄';
    case 'resmungao':
      return one ? `Já de pé... vamos ver como está ${one.subjectWithArticle}.` : 'Mais um dia longo no curral... vamos lá então.';
  }
}

export function pickCaretakerNightLine(
  livingPets: SpeechPetRef[],
  isLate: boolean,
  personality: CaretakerPersonalityKind = 'simples',
  gender: 'male' | 'female' = 'male',
  ownerGender: OwnerGender = 'male',
  familiarity = 0.5,
  ownerNearAndLooking = false
): string {
  const one = livingPets.length === 1 ? petGenderTerms(livingPets[0]) : null;
  const anyNamed = livingPets.find(p => p.hasCustomName) ? petGenderTerms(livingPets.find(p => p.hasCustomName)) : one;
  const oa = gender === 'female' ? 'a' : 'o';
  const boss = ownerBossTerm(ownerGender);
  const tier = familiarityTier(familiarity);
  if (isLate) {
    switch (personality) {
      case 'culto': return ownerNearAndLooking ? 'Preciso encerrar meu expediente um pouco mais cedo hoje. Até breve. 👋' : 'Encerrando o expediente um pouco antes hoje. Até amanhã. 👋';
      case 'simples': return ownerNearAndLooking ? `Vô indo mais cedo hoje, ${boss}! Inté amanhã! 👋` : 'Vô indo mais cedo hoje... inté amanhã pros bicho! 👋';
      case 'alegre': return 'Indo mais cedo hoje, mas amanhã tô de volta com tudo! 👋✨';
      case 'recatado': return 'Com licença... preciso sair um pouco antes hoje. 👋';
      case 'piadista': return ownerNearAndLooking ? 'Bati o ponto e saí de fininho! Até amanhã, chefe! 👋😄' : 'Bati o ponto e saí de fininho! Até amanhã! 👋😄';
      case 'resmungao': return `Chega por hoje, tô exaust${oa}. Fui! 👋`;
    }
  }
  switch (personality) {
    case 'culto':
      return one
        ? (ownerNearAndLooking ? `${one.hasCustomName ? one.callName : 'O animal'} já está descansando. Tenha uma boa noite. 🌙` : `${one.hasCustomName ? one.callName : 'O animal'} já repousa tranquilo. Hora de recolher. 🌙`)
        : (tier === 'close' && anyNamed && ownerNearAndLooking ? `${anyNamed.callName} e os demais já repousam. Boa noite, ${boss}. 🌙` : 'Animais recolhidos para o descanso noturno. Até amanhã. 🌙');
    case 'simples':
      return one
        ? (ownerNearAndLooking ? `Uai, ${one.hasCustomName ? one.callName : 'u bichim'} já drumiu! Inté amanhã, ${boss}! 🌙` : `Uai, ${one.hasCustomName ? one.callName : 'u bichim'} já drumiu! Vô pra casa! 🌙`)
        : (tier !== 'novice' && anyNamed ? `${anyNamed.callName} e a turma já tão drumindo! Inté amanhã! 🌙` : 'Os bicho tudo drumindo já! Vô pra casa, inté! 🌙');
    case 'alegre':
      return one ? `Bons sonhos, ${one.hasCustomName ? one.callName : 'fofura'}!! Até amanhã!! 🌙✨` : (tier !== 'novice' && anyNamed ? `Boa noite, ${anyNamed.callName} e turminha linda!! Até amanhã!! 🌙💖` : 'Bichinhos dormindo em paz! Até amanhã!! 🌙💖');
    case 'recatado':
      return anyNamed && tier !== 'novice' ? `Boa noite, ${anyNamed.callName}... bom descanso pra turma toda. 🌙` : 'Já estão dormindo... hora de ir embora quietinh' + oa + '. 🌙';
    case 'piadista':
      return one && one.hasCustomName ? `Desligando o Wi-Fi da palha porque ${one.subjectWithArticle} já roncou! 🌙😂` : 'Fechando a boate rural porque a bicharada já roncou! 🌙😂';
    case 'resmungao':
      return tier === 'close' && anyNamed ? `Dorme bem, ${anyNamed.callName}... amanhã tem mais serviço. 🌙` : 'Finalmente foram dormir. Até amanhã... se eu aguentar voltar. 🌙';
  }
}

export function isCaretakerSpeechDirectedToOwner(text?: string | null): boolean {
  if (!text) return false;
  return /patr[aã]o|patroa|chefe|chefia|qualquer novidade|tenha uma boa noite|prazer, .*sou|muito prazer, .*sô|posso ajudar|tudo certo por aí|merecia aumento|ronda rural concluída|com licença\.\.\. tudo/i.test(text);
}

let lastIdleLinePicked = '';
function pickIdleFrom(pool: string[]): string {
  const candidates = pool.length > 1 ? pool.filter(s => s !== lastIdleLinePicked) : pool;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  lastIdleLinePicked = chosen;
  return chosen;
}

export function pickCaretakerTaskLine(
  task: 'clean_poop' | 'refill_food' | 'fetch_water_pump' | 'fetch_water_store' | 'feed_pet' | 'water_pet' | 'bath_pet' | 'interact_pet' | 'harvest_crop' | 'clear_spoiled' | 'tidy_hay' | 'water_crop' | 'idle' | 'forgot' | 'greet' | 'arriving_horizon',
  personality: CaretakerPersonalityKind = 'simples',
  targetLabel = '',
  gender: 'male' | 'female' = 'male',
  ownerGender: OwnerGender = 'male',
  ctx?: CaretakerSpeechContext
): string {
  const oa = gender === 'female' ? 'a' : 'o';
  const boss = ownerBossTerm(ownerGender);
  const traits = ctx?.traits || [];
  const tier = familiarityTier(ctx?.familiarity ?? 0.5, traits);
  const pet = ctx?.pet;
  const tPet = pet ? petGenderTerms(pet) : null;
  const pName = tPet ? tPet.directName : targetLabel;
  const pSubj = tPet ? tPet.subjectWithArticle : targetLabel;
  const pOf = tPet ? tPet.ofTarget : targetLabel;
  const caring = traits.includes('carinhoso') || traits.includes('paciente');
  const forgetful = traits.includes('esquecido') || traits.includes('distraido');
  const samplePetObj = ctx?.pets && ctx.pets.length > 0 ? ctx.pets[Math.floor(Math.random() * ctx.pets.length)] : null;
  const sampleTerm = samplePetObj ? petGenderTerms(samplePetObj) : null;
  const mentionNamedPet = Boolean(sampleTerm && (sampleTerm.hasCustomName || ctx?.pets?.length === 1) && (tier !== 'novice' || Math.random() < 0.35));

  // Falas específicas quando está lidando diretamente com UM animal individual (comida, água, banho, carinho)
  if (tPet && (task === 'feed_pet' || task === 'water_pet' || task === 'bath_pet' || task === 'interact_pet')) {
    if (tier === 'novice') {
      const nov: Record<CaretakerPersonalityKind, Record<'feed_pet' | 'water_pet' | 'bath_pet' | 'interact_pet', string[]>> = {
        culto: {
          feed_pet: [
            `Com licença, ${pName}... ainda estou decorando os gostos de cada um. Hora de comer! 🍖`,
            forgetful ? `Como era mesmo... ah, ${pName}! Trouxe uma refeição para você. 🍖` : `Trouxe alimento fresco para você, ${pName}. 🍖`,
          ],
          water_pet: [
            `Aqui está água limpa, ${pName}. Aceita um pouco? 💧`,
            `Vim trazer água fresca para ${tPet.hasCustomName ? pName : pSubj}. 💧`,
          ],
          bath_pet: [
            `Com licença, ${pName}... é nosso primeiro banho juntos, vamos com calma! 🛁`,
            `Preciso cuidar da higiene ${pOf}... espero que goste do banho! 🛁`,
          ],
          interact_pet: [
            `Prazer em conviver mais com você, ${pName}! 💛`,
            caring ? `Aos poucos vou te conhecendo melhor, ${pName}. 💚` : `Estou tentando fazer amizade com você, ${pName}. 💛`,
          ],
        },
        simples: {
          feed_pet: [
            forgetful ? `Uai, cê é ${pSubj}, num é? Trouxe cumidinha procê! 🍖` : `Vem cá, ${pName}, ainda tô pegando o jeito com vocês! Toma um rangão! 🍖`,
            `Ô ${pName}, óia a bóia fresquinha chegando! 🍖`,
          ],
          water_pet: [
            `Óia a aguinha gelada, ${pName}! Tô aprendendo seu jeito ainda! 💧`,
            `Bebe aqui cumigo, ${pName}, pra ficá forte! 💧`,
          ],
          bath_pet: [
            `Vamos lá tomá banho, ${pName}? Prometo num jogá água nos zóio! 🛁😅`,
            `Calma comigo, ${pName}, que nóis ainda tá se conhecendo nu banho! 🛁`,
          ],
          interact_pet: [
            `Oi ${pName}! Agora já tô gravando seu nome direitinho! 💛`,
            `Vem cá ganhá um cafuné de amigo novo, ${pName}! 💚`,
          ],
        },
        alegre: {
          feed_pet: [
            `Oi ${pName}!! Acabei de chegar, mas já trouxe um lanchinho pra você!! 🍖😄`,
            `Hora de comer, ${pName}!! Tô amando cuidar de você!! 🍖✨`,
          ],
          water_pet: [
            `Água fresquinha chegando pra você, ${pName}!! Bora hidratar!! 💧😄`,
            `Oi ${pName}!! Vamos beber aguinha juntos pra virar melhores amigos!! 💧💛`,
          ],
          bath_pet: [
            `Ebaaa ${pName}!! Nosso primeiro banho de espuma juntos!! 🛁🫧`,
            `Vem pro banho, ${pName}, vai ser super divertido!! 🛁😄`,
          ],
          interact_pet: [
            `Oiê ${pName}!! Quero ser seu amig${oa} número 1 no rancho!! 💖🐾`,
            `Tô gravando tudo que você gosta, ${pName}!! 🥰💛`,
          ],
        },
        recatado: {
          feed_pet: [
            `Oi, ${pName}... ainda estamos nos conhecendo, mas trouxe comida pra você. 🍖`,
            `Com licença, ${pName}... espero que goste desse alimento. 🍖`,
          ],
          water_pet: [
            `Trouxe um pouco de água, ${pName}... pode beber sem pressa. 💧`,
            `Oi, ${pName}... tá com sede? Trouxe água limpa. 💧`,
          ],
          bath_pet: [
            `Oi, ${pName}... vou te dar um banho bem devagarinho pra você confiar em mim. 🛁`,
            `Com licença, ${pName}... hora do banho, prometo ser bem cuidados${oa}. 🛁`,
          ],
          interact_pet: [
            `Oi, ${pName}... tô chegando aos pouquinhos pra gente virar amigo. 💚`,
            `Gosto de ver você calm${tPet.isFemale ? 'a' : 'o'} assim, ${pName}... 💛`,
          ],
        },
        piadista: {
          feed_pet: [
            forgetful ? `Deixa eu conferir a listinha... ${pName}! Seu pedido chegou! 😂🍖` : `Garçom novo na área, ${pName}! Hora do rango! 😂🍖`,
            `Servindo ${pSubj} no primeiro dia de contrato! Caprichei no prato! 😎🍖`,
          ],
          water_pet: [
            `Drink de água pura pra ${pName}! Ainda tô decorando a mesa de vocês! 😂💧`,
            `Hidrata aí, ${pName}, que o expediente mal começou! 😄💧`,
          ],
          bath_pet: [
            `Inaugurando o salão de beleza com ${pName}! Sem reclamação no SAC! 🤣🛁`,
            `Calma ${pName}, eu li o manual de como dar banho ontem à noite! 😂🛁`,
          ],
          interact_pet: [
            `E aí, ${pName}! Já posso me considerar da família ou ainda tô no período de experiência? 😂💛`,
            `Batendo um papo sério com ${pSubj} aqui! 😎🐾`,
          ],
        },
        resmungao: {
          feed_pet: [
            forgetful ? `Qual era o nome mesmo... ah, ${pName}. Toma essa comida logo! 🍖` : `Ó, ${pName}, ainda tô me acostumando aqui... come aí! 🍖`,
            `Cheguei agora e ${pName} já tá com fome... tá, pega aqui. 🍖😒`,
          ],
          water_pet: [
            `Bebe água aí, ${pName}, não me faz carregar balde à toa! 💧`,
            `Ó, ${pName}, água fresca. Vamos nos entendendo aos poucos. 💧`,
          ],
          bath_pet: [
            `Olha, ${pName}, não me dá coice que é meu primeiro banho em você! 🛁😒`,
            `Bora pro banho, ${pName}... colabora comigo que acabo rápido! 🛁`,
          ],
          interact_pet: [
            `Ei, ${pName}... tá bom, um carinho rápido pra gente se conhecer. 💛`,
            `Não olha feio não, ${pName}, tô tentando ser simpátic${oa}! 🙂`,
          ],
        },
      };
      return pickRandom(nov[personality][task]);
    }

    if (tier === 'close') {
      const cls: Record<CaretakerPersonalityKind, Record<'feed_pet' | 'water_pet' | 'bath_pet' | 'interact_pet', string[]>> = {
        culto: {
          feed_pet: [
            `Para nossa querida companhia, ${pName}, uma refeição caprichada! 🍖💛`,
            `${pName} já sabe que na minha mão nunca falta comida boa! 🍖✨`,
          ],
          water_pet: [
            `Água sempre fresquinha para você, ${pName}, meu amigo fiel! 💧💛`,
            `Sei exatamente quando ${pSubj} sente sede. Beba à vontade! 💧`,
          ],
          bath_pet: [
            `${pName} é um exemplo de elegância! Vamos renovar esse brilho no banho! 🛁✨`,
            `Sempre um prazer cuidar do banho d${tPet.isFemale ? 'a nossa' : 'o nosso'} estimad${tPet.isFemale ? 'a' : 'o'} ${pName}. 🛁`,
          ],
          interact_pet: [
            `Que vínculo bonito construímos, ${pName}! Sempre bom conversar contigo. 💚`,
            `${pName}, você traz muita paz e alegria para este rancho! 💛✨`,
          ],
        },
        simples: {
          feed_pet: [
            `Óia ${pName}, meu xodó! Trouxe a melhor cumida d'ocê! 🍖💛`,
            `Chega mais, ${pName}! Cê já sabe que cumigo é mesa farta! 🍖🤠`,
          ],
          water_pet: [
            `Bebe uma aguinha fresquinha, ${pName}, cê merece demais! 💧💛`,
            `Já conheço esse seu oiar de sede, ${pName}! Toma aqui! 💧`,
          ],
          bath_pet: [
            `Bora pro nosso banho de lei, ${pName}! Cê até abana di alegria! 🛁💛`,
            `Hora de ficá lind${tPet.isFemale ? 'a' : 'o'} e cheiros${tPet.isFemale ? 'a' : 'o'}, ${pName} meu bem! 🛁✨`,
          ],
          interact_pet: [
            `Ô ${pName}, ocê já é de casa igual eu! Vem cá ganhá abraço! 🤗💛`,
            `Conversá cum ${pSubj} é a melhor parte du meu dia! 💚🌾`,
          ],
        },
        alegre: {
          feed_pet: [
            `${pName}!! Seu prato preferido chegando com muito amor!! 🍖💖`,
            `Eu já sei de cor sua hora da fome, ${pName}!! Bom apetite!! 🍖😄`,
          ],
          water_pet: [
            `Água geladinha pro meu amorzão ${pName}!! 💧💖✨`,
            `Vem matar a sede com seu amigão de todo dia, ${pName}!! 💧😄`,
          ],
          bath_pet: [
            `Dia de spa especial pra minha estrela ${pName}!! Bora brilhar!! 🛁🌟`,
            `${pName} já até corre feliz quando vê minha esponja!! 🛁🫧💖`,
          ],
          interact_pet: [
            `${pName}, você alegra o rancho inteiro!! Que saudade eu tava!! 💖🎉`,
            `Melhor amizade do mundo inteiro é com ${pSubj}!! 🥰🐾`,
          ],
        },
        recatado: {
          feed_pet: [
            `Trouxe sua comida preferida, ${pName}... já conheço bem seu jeitinho. 🍖💚`,
            `Come tranquilo, ${pName}, tô sempre aqui cuidando de você. 🍖`,
          ],
          water_pet: [
            `Aqui está sua aguinha, ${pName}... sei que você gosta dela bem fresca. 💧💚`,
            `Bebe bem, ${pName}, fico feliz só de te ver bem. 💧`,
          ],
          bath_pet: [
            `Vamos lá pro banho, ${pName}... você já sabe que eu cuido com todo jeitinho. 🛁💚`,
            `Hora de ficar limpinh${tPet.isFemale ? 'a' : 'o'}, ${pName}... confia em mim sempre. 🛁`,
          ],
          interact_pet: [
            `Você já virou grande companheir${tPet.isFemale ? 'a' : 'o'}, ${pName}... 💚`,
            `Adoro passar esse tempinho quieto com você, ${pName}... 💛`,
          ],
        },
        piadista: {
          feed_pet: [
            `${pName}, cliente VIP da casa! Garçom já sabe o seu pedido de cor! 😂🍖`,
            `Chegou o banquete do meu parça ${pName}! Sem gorjeta hoje! 😎🍖`,
          ],
          water_pet: [
            `Água mineral do rancho pro meu amig${tPet.isFemale ? 'a' : 'o'} ${pName}! 😂💧`,
            `Já sei até a temperatura que ${pSubj} gosta! Bebe aí! 😎💧`,
          ],
          bath_pet: [
            `Sessão VIP no lava-jato exclusivo d${tPet.isFemale ? 'a' : 'o'} ${pName}! 🤣🛁✨`,
            `${pName}, mais um banho pra manter essa fama de galã do rancho! 😎🛁`,
          ],
          interact_pet: [
            `${pName} já dá até risada das minhas piadas, né?! 😂💛`,
            `Dupla imbatível: eu e ${pSubj} mandando ver no rancho! 🤩🐾`,
          ],
        },
        resmungao: {
          feed_pet: [
            `Tá bom, ${pName}... já sei que você não sossega sem esse rango! Pega aí. 🍖🙂`,
            `Só pra você saber, ${pName}, eu capricho mais na sua comida do que na minha! 🍖`,
          ],
          water_pet: [
            `Toma sua água, ${pName}... até parece que eu ia deixar você com sede! 💧🙂`,
            `Bebe logo, ${pName}. Já conheço sua cara quando quer água! 💧`,
          ],
          bath_pet: [
            `Vem pro banho, ${pName}... eu reclamo mas gosto de ver você limpinh${tPet.isFemale ? 'a' : 'o'}. 🛁🙂`,
            `Só não espirra água em mim dessa vez, ${pName}! 😅🛁`,
          ],
          interact_pet: [
            `Tá vendo, ${pName}? Nem tô resmungando com você hoje... gosto de você! 💛🙂`,
            `Vem cá, ${pName}, você é o bicho que menos me dá dor de cabeça aqui! 💚`,
          ],
        },
      };
      return pickRandom(cls[personality][task]);
    }

    // tier === 'acquainted' (já conhece os bichos e chama pelo nome naturalmente!)
    const acq: Record<CaretakerPersonalityKind, Record<'feed_pet' | 'water_pet' | 'bath_pet' | 'interact_pet', string[]>> = {
      culto: {
        feed_pet: [
          `Alimentando ${pName} com o devido cuidado e carinho. 🍖`,
          `Hora de uma refeição nutritiva para você, ${pName}! 🍖`,
        ],
        water_pet: [
          `Trazendo água bem limpa para ${tPet.hasCustomName ? pName : pSubj}. 💧`,
          `Hidrate-se bem agora, ${pName}! 💧`,
        ],
        bath_pet: [
          `Levando ${pName} para um banho caprichado e relaxante. 🛁`,
          `Vamos cuidar da sua higiene com atenção, ${pName}! 🛁`,
        ],
        interact_pet: [
          `Dando atenção especial para ${tPet.hasCustomName ? pName : pSubj}. 💛`,
          `Conversar com você deixa o trabalho bem mais leve, ${pName}! 💚`,
        ],
      },
      simples: {
        feed_pet: [
          `Ô ${pName}, vem cumê uma ração fresquinha cumigo! 🍖`,
          `Toma aqui sua cumida, ${pName}, bem caprichada! 🍖`,
        ],
        water_pet: [
          `Vem bebê uma aguinha boa, ${pName}! 💧`,
          `Tô trazendo água na medida procê, ${pName}! 💧`,
        ],
        bath_pet: [
          `Hora du banho, ${pName}! Vamo ficá nos trinques! 🛁`,
          `Bora ali fora lavá esse pelo bunito, ${pName}! 🛁`,
        ],
        interact_pet: [
          `Oiá qui lindeza qui é ${pName}! Merece carinho! 💛`,
          `Gosto demais de prosa boa cum ocê, ${pName}! 💚`,
        ],
      },
      alegre: {
        feed_pet: [
          `Hora do lanchinho especial pra você, ${pName}!! 🍖😄`,
          `Olha a comida gostosa chegando, ${pName}!! 🍖✨`,
        ],
        water_pet: [
          `Água geladinha e fresquinha pra ${pName}!! 💧✨`,
          `Vamos matar essa sede rapidinho, ${pName}!! 💧😄`,
        ],
        bath_pet: [
          `Bora pro banho de espuma bem divertido, ${pName}!! 🛁🫧`,
          `Preparando aquele banhão top pra ${pName}!! 🛁🎉`,
        ],
        interact_pet: [
          `Abraço e carinho de montão pra você, ${pName}!! 💖🐾`,
          `Você tá radiante hoje, ${pName}!! Adoro cuidar de você!! 🌟💛`,
        ],
      },
      recatado: {
        feed_pet: [
          `Aqui está sua comidinha bem servida, ${pName}... 🍖`,
          `Pode comer tranquilo, ${pName}, já cuidei de tudo. 🍖💚`,
        ],
        water_pet: [
          `Vamos beber água quietinhos, ${pName}... 💧`,
          `Trouxe água fresquinha pra você, ${pName}... 💧💚`,
        ],
        bath_pet: [
          `Com licença, ${pName}, vou te levar com carinho pro banho... 🛁`,
          `Vamos dar um banho calmo em você, ${pName}... 🛁`,
        ],
        interact_pet: [
          `Fazendo um carinho bem tranquilo em ${pName}... 💚`,
          `Você merece toda atenção do mundo, ${pName}... 💛`,
        ],
      },
      piadista: {
        feed_pet: [
          `Menu degustação chegando na mesa d${tPet.isFemale ? 'a' : 'o'} ${pName}! 🍖😎`,
          `Comida de chef pronta pra você, ${pName}! 😂🍖`,
        ],
        water_pet: [
          `Drink sem gelo e no capricho pra ${pName}! 💧😂`,
          `Refresco direto da fonte pra você, ${pName}! 😎💧`,
        ],
        bath_pet: [
          `Spa de luxo e bolhas esperando por ${pName}! 🛁🤣`,
          `Hora do brilho máximo no visual d${tPet.isFemale ? 'a' : 'o'} ${pName}! 😎🛁`,
        ],
        interact_pet: [
          `Contando uma piada boa pra alegrar ${pName}! 😜💛`,
          `Bora bater um papo cabeça, ${pName}! 😂🐾`,
        ],
      },
      resmungao: {
        feed_pet: [
          `Toma aqui sua comida no capricho, ${pName}! 🍖`,
          `Não reclama da demora não, ${pName}, come direito! 🍖🙂`,
        ],
        water_pet: [
          `Bebe essa água fresquinha, ${pName}, trouxe pra você! 💧`,
          `Hidrata direito aí, ${pName}! 💧😮‍💨`,
        ],
        bath_pet: [
          `Vem pro banho, ${pName}, quero ver você limpinh${tPet.isFemale ? 'a' : 'o'}! 🛁`,
          `Hora de tirar essa poeira toda, ${pName}! 🛁`,
        ],
        interact_pet: [
          `Tá bom, ${pName}, hoje você mereceu um carinho caprichado! 💛`,
          `Gosto do seu jeito tranquilo, ${pName}... bem melhor que outros por aí! 🙂`,
        ],
      },
    };
    return pickRandom(acq[personality][task]);
  }

  switch (personality) {
    case 'culto': {
      if (task === 'idle') {
        const soloPool = [
          'Tudo verificado e em ordem no rancho. ✅',
          'Rotina estável por aqui. Sigo acompanhando tudo. 🌾',
          'Conferindo cercas, cochos e plantações em silêncio. 📋',
          '🎵 *assobiando uma melodia clássica*...',
          mentionNamedPet && sampleTerm
            ? `Observo que ${sampleTerm.subjectWithArticle} está bem tranquil${sampleTerm.isFemale ? 'a' : 'o'} hoje. 🌿`
            : 'Os animais estão tranquilos neste momento. 🌿',
        ];
        const directedPool = [
          `Cercado, cochos e plantações vistoriados, ${boss}. 📋`,
          `Tudo em perfeita ordem até agora, ${boss}. ✅`,
        ];
        return pickIdleFrom(ctx?.ownerNearAndLooking ? [...directedPool, ...soloPool] : soloPool);
      }
      const m: Record<string, string> = {
        clean_poop: 'Fazendo a limpeza completa do curral para o bem-estar de todos. 🧹',
        refill_food: mentionNamedPet && sampleTerm
          ? `Reabastecendo o cocho com ração fresca para ${sampleTerm.subjectWithArticle}! 🍽️`
          : 'Reabastecendo o cocho com ração fresca. 🍽️',
        fetch_water_pump: 'Bombeando água limpa para manter todos bem hidratados. 🚰',
        fetch_water_store: 'Buscando reposição de água na loja para o rancho. 🏪',
        feed_pet: `Alimentando ${pName} com o devido cuidado. 🍖`,
        water_pet: `Levando água limpa para ${pName}. 💧`,
        bath_pet: `Levando ${pName} para um banho caprichado. 🛁`,
        interact_pet: `Dando atenção e carinho para ${pName}. 💛`,
        harvest_crop: `Realizando a colheita de ${targetLabel}. 🧺`,
        clear_spoiled: 'Retirando o que estragou para manter a horta saudável. ♻️',
        tidy_hay: 'Organizando a cama de palha para o conforto dos animais. 🌾',
        water_crop: `Irrigando o canteiro ${targetLabel}. 🌱`,
        forgot: 'Com licença... acabei perdendo a concentração por um momento. 🤔',
        greet: `Muito prazer, ${boss}, sou ${targetLabel}. Conte com meu trabalho! 🤝`,
        arriving_horizon: 'Apresentando-me ao trabalho conforme combinado. 📰',
      };
      return m[task] || 'Tudo em ordem no rancho. ✅';
    }
    case 'simples': {
      if (task === 'idle') {
        const soloPool = [
          'Dando uma espiada na cerca e nos cochos! 👀',
          '🎵 *assobiando uma moda antiga*... 🎶',
          'Vento bão hoje no rancho, tudo nos conforme! 🌿',
          'Vô conferir se as tábuas da cerca tão firmes... 🪵',
          mentionNamedPet && sampleTerm
            ? `Óia ${sampleTerm.subjectWithArticle} ali bem susegad${sampleTerm.isFemale ? 'a' : 'o'}! 🌿💛`
            : 'Nada fora du lugar pur aqui... segue u serviço! 🌾',
        ];
        const directedPool = [
          `Tudo sossegado por aqui hoje, ${boss}! ✅`,
          `Qualquer novidade eu chamo, ${boss}! 🤠`,
        ];
        return pickIdleFrom(ctx?.ownerNearAndLooking ? [...directedPool, ...soloPool] : soloPool);
      }
      const m: Record<string, string> = {
        clean_poop: 'Lá vai eu tirá esses cocô pra deixá tudo limpinho! 🧹',
        refill_food: mentionNamedPet && sampleTerm
          ? `Bora incher esse côcho pra ${sampleTerm.directName} cumê bem! 🍽️`
          : 'Bora incher esse côcho prus bicho num passá fomi! 🍽️',
        fetch_water_pump: 'Puxando água fresquinha na bomba! 🚰',
        fetch_water_store: 'Correndo lá na venda buscá água! 🏪',
        feed_pet: `Ô ${pName}, vem cumê cumigo! 🍖`,
        water_pet: `Vem bebê uma aguinha, ${pName}! 💧`,
        bath_pet: `Hora du banho, ${pName}, vamo lá fora! 🛁`,
        interact_pet: `Oiá qui lindeza qui é ${pName}! 💛`,
        harvest_crop: `Óia quanta coisa boa pra cuiê (${targetLabel})! 🧺`,
        clear_spoiled: 'Ihh, estragô tudo aqui... vô limpá! 🧹',
        tidy_hay: 'Afofando a paia prus bicho drumi macio! 🌾',
        water_crop: `Jugando água nu ${targetLabel} pra crecê bunito! 🌱`,
        forgot: 'Uai... u qui mesmo qui eu ia fazê? Esquici! 🤯',
        greet: `Opa, ${boss}! Eu sô ${targetLabel}, muito prazê! 🤝`,
        arriving_horizon: 'Vindo da cidade pro serviço! 📰🚶',
      };
      return m[task] || `Tudo sossegado, ${boss}! ✅`;
    }
    case 'alegre': {
      if (task === 'idle') {
        const soloPool = [
          'Tudo brilhando e feliz por aqui!! ✅🌟',
          '🎵 *cantarolando e assobiando alegre*... 🎶',
          mentionNamedPet && sampleTerm
            ? `${sampleTerm.directName} tá adorando esse solzinho bom no rancho!! 💖🐾`
            : 'Dando uma voltinha pra conferir cada cantinho!! 🌿✨',
          'Bichinhos bem cuidados, que paz gostosa!! 🎉🐾',
        ];
        const directedPool = [
          `Olha que dia maravilhoso, ${boss}!! ☀️💛`,
          `Tudo indo super bem por aqui, ${boss}!! ✨😊`,
        ];
        return pickIdleFrom(ctx?.ownerNearAndLooking ? [...directedPool, ...soloPool] : soloPool);
      }
      const m: Record<string, string> = {
        clean_poop: 'Curral limpinho em 3, 2, 1!! 🧹✨',
        refill_food: mentionNamedPet && sampleTerm
          ? `Comida gostosa chegando no cocho pra ${sampleTerm.directName}!! 🍽️🎉`
          : 'Comida gostosa chegando no cocho!! 🍽️🎉',
        fetch_water_pump: 'Água fresquinha na bomba, que beleza!! 🚰💙',
        fetch_water_store: 'Indo buscar água na loja com energia total!! 🏪✨',
        feed_pet: `Hora do lanchinho especial pra ${pName}!! 🍖😄`,
        water_pet: `Água geladinha pra ${pName}!! 💧✨`,
        bath_pet: `Bora pro banho de espuma, ${pName}!! 🛁🫧`,
        interact_pet: `Abraço e carinho de montão pra ${pName}!! 💖🐾`,
        harvest_crop: `Ebaa!! Hora de colher ${targetLabel}!! 🧺🌟`,
        clear_spoiled: 'Bora deixar esse canteiro novinho em folha! 🧹✨',
        tidy_hay: 'Palha fofinha e cheirosa chegando!! 🌾💛',
        water_crop: `Regando ${targetLabel} pra ficar lindão!! 🌱💧`,
        forgot: 'Hihi, me distraí com tanta beleza! O que era mesmo? 😅',
        greet: `Oiêê, ${boss}!! Eu sou ${targetLabel}, que felicidade!! 🤗`,
        arriving_horizon: `Chegando super animad${oa} pro trabalho!! 📰🏃`,
      };
      return m[task] || 'Tudo lindo por aqui!! 🌟';
    }
    case 'recatado': {
      if (task === 'idle') {
        const soloPool = [
          'Tudo calmo e em ordem... ✅',
          '🎵 *assobiando bem baixinho*...',
          mentionNamedPet && sampleTerm
            ? `Fico feliz vendo ${sampleTerm.subjectWithArticle} bem tranquil${sampleTerm.isFemale ? 'a' : 'o'}... 💚`
            : 'Silêncio bom pelo sítio hoje... 🌿',
          'Conferindo os cantinhos sem pressa... 💚',
        ];
        const directedPool = [
          `Só conferindo o movimento com calma, ${boss}... 👀`,
          `Tudo tranquilo por aqui hoje, ${boss}... 💚`,
        ];
        return pickIdleFrom(ctx?.ownerNearAndLooking ? [...directedPool, ...soloPool] : soloPool);
      }
      const m: Record<string, string> = {
        clean_poop: 'Limpando devagarinho aqui... 🧹',
        refill_food: mentionNamedPet && sampleTerm
          ? `Colocando comida no cocho pra ${sampleTerm.directName} sem fazer barulho... 🍽️`
          : 'Colocando comida no cocho sem fazer barulho... 🍽️',
        fetch_water_pump: 'Pegando água ali na bomba... 🚰',
        fetch_water_store: 'Vou buscar água rapidinho na loja... 🏪',
        feed_pet: `Aqui está sua comidinha, ${pName}... 🍖`,
        water_pet: `Vamos beber água quietinhos, ${pName}... 💧`,
        bath_pet: `Com licença, vou levar ${pName} pro banho... 🛁`,
        interact_pet: `Fazendo um carinho calmo em ${pName}... 💚`,
        harvest_crop: `Colhendo ${targetLabel} com cuidado... 🧺`,
        clear_spoiled: 'Retirando o que estragou sem tumulto... 🧹',
        tidy_hay: 'Arrumando a palha devagar... 🌾',
        water_crop: `Regando ${targetLabel} em silêncio... 🌱`,
        forgot: 'Ah... acho que esqueci o que estava fazendo... 😳',
        greet: `Olá, ${boss}... meu nome é ${targetLabel}, muito prazer. 🤝`,
        arriving_horizon: 'Chegando devagarinho pelo caminho... 🚶',
      };
      return m[task] || 'Tudo calmo e em ordem... ✅';
    }
    case 'piadista': {
      if (task === 'idle') {
        const soloPool = [
          '🎵 *assobiando tema de filme de faroeste*... 🤠🎶',
          mentionNamedPet && sampleTerm
            ? `Se ${sampleTerm.subjectWithArticle} tivesse crachá, já era sócio do rancho! 😂🐾`
            : 'Se eu ficar olhando pra horta será que cresce mais rápido? 🤣🌱',
          'Zero bagunça detectada no perímetro! 🕵️‍♂️✅',
          'Patrulhando o curral igual xerife sem estrela... 😎',
        ];
        const directedPool = [
          `Ronda rural concluída sem multas, ${boss}! 😎📋`,
          `Tudo nos trinques por aqui, ${boss}! Merecia aumento, hein? 😂✅`,
        ];
        return pickIdleFrom(ctx?.ownerNearAndLooking ? [...directedPool, ...soloPool] : soloPool);
      }
      const m: Record<string, string> = {
        clean_poop: `Serviço de ${boss}? Não, serviço de pá mesmo! 😂🧹`,
        refill_food: mentionNamedPet && sampleTerm
          ? `Restaurante aberto! Já tô chamando ${sampleTerm.subjectWithArticle}! 🍽️😄`
          : 'Restaurante do Rancho aberto, sirvam-se! 🍽️😄',
        fetch_water_pump: 'Malhando o bíceps aqui na bomba! 💪🚰',
        fetch_water_store: 'Delivery de balde saindo da Loja! 🏪😂',
        feed_pet: `Menu degustação chegando pra ${pName}! 🍖😎`,
        water_pet: `Drink sem gelo pra ${pName}! 💧😂`,
        bath_pet: `Spa de luxo e bolhas pra ${pName}! 🛁🤣`,
        interact_pet: `Contando uma piada pra ${pName}! 😜💛`,
        harvest_crop: `Colhendo o lucro da firma (${targetLabel})! 🧺🤑`,
        clear_spoiled: 'Esse pé aqui já passou da validade faz tempo! 😂🧹',
        tidy_hay: 'Arrumando o colchão 5 estrelas! 🌾😎',
        water_crop: `Dando um gole d'água pra ${targetLabel}! 🌱😂`,
        forgot: 'Ih, deu tela azul no meu cérebro agora! 🤯😂',
        greet: `E aí ${boss}! ${targetLabel} na área! 😎🤝`,
        arriving_horizon: 'Chegando igual entrega expressa! 📰😂',
      };
      return m[task] || 'Tudo nos trinques! ✅';
    }
    case 'resmungao': {
      if (task === 'idle') {
        const soloPool = [
          'Por enquanto ninguém me deu mais trabalho... ✅😒',
          mentionNamedPet && sampleTerm
            ? `Pelo menos ${sampleTerm.subjectWithArticle} tá quiet${sampleTerm.isFemale ? 'a' : 'o'} agora... 🙂`
            : 'Pelo menos nada quebrou nesses últimos minutos... 😒',
          'Vigiando a cerca pra nenhum bicho inventar moda. 👀😒',
          'Sol quente danado... bora continuar a ronda. 😮‍💨',
        ];
        const directedPool = [
          `Sol quente, ${boss}... só fazendo a ronda por aqui. 😮‍💨`,
          `Tudo em pé ainda, ${boss}... por enquanto. 😒`,
        ];
        return pickIdleFrom(ctx?.ownerNearAndLooking ? [...directedPool, ...soloPool] : soloPool);
      }
      const m: Record<string, string> = {
        clean_poop: 'Aff, de novo sujeira pra todo lado... 😒🧹',
        refill_food: 'Carregando comida pesada pra esse cocho... 🍽️😮‍💨',
        fetch_water_pump: 'Essa bomba dura enferruja o braço da gente... 🚰😤',
        fetch_water_store: 'Tenho cara de carregador de balde agora... 🏪😒',
        feed_pet: `Come logo, ${pName}, não tenho o dia todo! 🍖😒`,
        water_pet: `Bebe essa água de uma vez, ${pName}... 💧😮‍💨`,
        bath_pet: `Vem logo pro banho, ${pName}, tô cansad${oa}! 🛁😤`,
        interact_pet: `Tá bom, tá bom, um carinho pra você, ${pName}... 💛`,
        harvest_crop: `Colhendo ${targetLabel}... minhas costas já doem... 🧺😮‍💨`,
        clear_spoiled: 'Deixaram apodrecer e sobra pra mim limpar... 😤🧹',
        tidy_hay: 'Espalham essa palha toda hora... 🌾😒',
        water_crop: `Carregando água até pra planta (${targetLabel})... 🌱😮‍💨`,
        forgot: 'Droga... tanta coisa na cabeça que esqueci! 😠',
        greet: `Hmph. Sou ${targetLabel}. Onde está o trabalho, ${boss}? 😒`,
        arriving_horizon: 'Estrada longa e empoeirada até aqui... 🚶😒',
      };
      return m[task] || 'Fazendo a ronda... 😒';
    }
  }
}

export function formatAnimalsCountPhrase(livingPets: SpeechPetRef[], singularVerb: string, pluralVerb: string): string {
  if (livingPets.length === 1) {
    const t = petGenderTerms(livingPets[0]);
    return `${t.subjectWithArticle} ${singularVerb}`;
  }
  return `Os animais ${pluralVerb}`;
}
