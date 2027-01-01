import { supabase } from './supabase';
import type { AvatarConfig } from '../components/AvatarCharacter';
import type { HumanInjury, HumanInjuryKind } from './petCustomization';
import type { CaretakerPersonalityKind } from './ranchSpeech';
import { getGrokConfig } from './aiConfig';
import { getBrasiliaAsLocalDate, getBrasiliaParts, getRealUtcMs } from './serverTime';
import { computeTenantEconomyHealth, type TenantEconomyHealth } from './bank';
import { computePet, fetchPets, fetchRanch, fetchRanchItems, savePet, upsertRanch, withHistory } from './pets';
import { computePetLifeState, getActiveMotherForBaby } from './petGenetics';
import {
  computeAwakeHoursBetween,
  computeCropProgress,
  computeLiveFoodLevel,
  farmingSkillFromXp,
  harvestCropSlotToStock,
  loadRanchFarmState,
  recordRanchHistoryEvent,
  saveRanchFarmState,
  withdrawStockToInventory,
  type CropPlotSlot,
} from './ranchCrops';
import { describeWeather, getCurrentSeasonInfo, loadOrSyncTenantWeather } from './ranchWeather';

export type CaretakerTraitId =
  | 'dedicado'
  | 'pontual'
  | 'carinhoso'
  | 'mao_boa'
  | 'caprichoso'
  | 'habilidoso'
  | 'observador'
  | 'energico'
  | 'paciente'
  | 'metodico'
  | 'preguicoso'
  | 'atrasado'
  | 'impaciente'
  | 'enrolado'
  | 'esquecido'
  | 'desajeitado'
  | 'distraido'
  | 'lento'
  | 'brusco'
  | 'desorganizado';

export interface CaretakerTraitInfo {
  id: CaretakerTraitId;
  label: string;
  positive: boolean;
  description: string;
}

/** Pares estritamente opostos — nunca podem coexistir no mesmo cuidador. */
export const OPPOSITE_TRAIT_MAP: Record<CaretakerTraitId, CaretakerTraitId> = {
  dedicado: 'preguicoso',
  preguicoso: 'dedicado',
  pontual: 'atrasado',
  atrasado: 'pontual',
  carinhoso: 'impaciente',
  impaciente: 'carinhoso',
  caprichoso: 'enrolado',
  enrolado: 'caprichoso',
  mao_boa: 'esquecido',
  esquecido: 'mao_boa',
  habilidoso: 'desajeitado',
  desajeitado: 'habilidoso',
  observador: 'distraido',
  distraido: 'observador',
  energico: 'lento',
  lento: 'energico',
  paciente: 'brusco',
  brusco: 'paciente',
  metodico: 'desorganizado',
  desorganizado: 'metodico',
};

export const CARETAKER_TRAITS: Record<CaretakerTraitId, CaretakerTraitInfo> = {
  dedicado: { id: 'dedicado', label: '🌟 Dedicado(a)', positive: true, description: 'Age rápido e atende necessidades urgentes sem perder tempo.' },
  pontual: { id: 'pontual', label: '⏰ Pontual', positive: true, description: 'Chega bem cedo (05h30–05h45) e fica até os bichos dormirem.' },
  carinhoso: { id: 'carinhoso', label: '💛 Carinhoso(a)', positive: true, description: 'Acalma animais estressados e cuida muito bem de filhotes órfãos.' },
  mao_boa: { id: 'mao_boa', label: '🌱 Mão Boa', positive: true, description: 'Rega as hortas plantadas e ajuda no adubo com frequência.' },
  caprichoso: { id: 'caprichoso', label: '🧹 Caprichoso(a)', positive: true, description: 'Mantém cochos, palha e curral sempre limpos.' },
  habilidoso: { id: 'habilidoso', label: '🛠️ Habilidoso(a)', positive: true, description: 'Maneja animais agitados com destreza, evitando mordidas e acidentes.' },
  observador: { id: 'observador', label: '🔭 Observador(a)', positive: true, description: 'Percebe fome, sede e sujeira bem cedo antes de virar emergência.' },
  energico: { id: 'energico', label: '⚡ Enérgico(a)', positive: true, description: 'Caminha rápido entre o curral, a bomba e os canteiros.' },
  paciente: { id: 'paciente', label: '🧘 Paciente', positive: true, description: 'Transmite calma para animais ariscos e reduz risco de mordidas.' },
  metodico: { id: 'metodico', label: '📋 Metódico(a)', positive: true, description: 'Segue toda a rotina do rancho em sequência sem pular etapas.' },
  enrolado: { id: 'enrolado', label: '🐌 Enrolado(a)', positive: false, description: 'Anda devagar, faz rodeios e demora para concluir tarefas.' },
  esquecido: { id: 'esquecido', label: '🤯 Esquecido(a)', positive: false, description: 'Às vezes esquece de dar água/comida ou deixa tarefas pela metade.' },
  atrasado: { id: 'atrasado', label: '⌚ Atrasado(a)', positive: false, description: 'Costuma chegar atrasado (06h30+) e sair antes do fim do expediente.' },
  preguicoso: { id: 'preguicoso', label: '🥱 Preguiçoso(a)', positive: false, description: 'Para bastante para descansar e demora para reagir a urgências.' },
  impaciente: { id: 'impaciente', label: '😤 Impaciente', positive: false, description: 'Irrita os bichos facilmente e dá menos atenção emocional.' },
  desajeitado: { id: 'desajeitado', label: '🤕 Desajeitado(a)', positive: false, description: 'Esbarra nos bichos ao cuidar e corre maior risco de ser mordido(a).' },
  distraido: { id: 'distraido', label: '🦋 Distraído(a)', positive: false, description: 'Perde o foco com facilidade e demora para perceber bichos com fome.' },
  lento: { id: 'lento', label: '🐢 Passo Lento', positive: false, description: 'Desloca-se devagar pelo rancho e rende menos por hora.' },
  brusco: { id: 'brusco', label: '💢 Brusco(a)', positive: false, description: 'Movimentos ríspidos que assustam animais sensíveis ao cuidar.' },
  desorganizado: { id: 'desorganizado', label: '🌀 Desorganizado(a)', positive: false, description: 'Mistura a ordem das tarefas e às vezes deixa serviço incompleto.' },
};

export interface CaretakerContract {
  hiredByUserId: string;
  hiredByUserName: string;
  mode: 'hourly' | 'daily_recurring';
  hoursBooked?: number;
  paidCoins: number;
  hiredAt: string;
  expiresAt: string | null;
  startsDayKey?: string;
  lastChargedDayKey: string;
  lastCareSyncAt?: string;
  introduced?: boolean;
}

export interface CaretakerMedicalLeave {
  reason: string;
  animalName: string;
  injury: HumanInjury;
  startedAt: string;
  endsAt: string;
  returnChancePct: number;
  substituteNpc: RanchCaretakerNpc;
  subIntroduced?: boolean;
}

export interface RanchCaretakerNpc {
  id: string;
  name: string;
  gender: 'male' | 'female';
  avatarConfig: AvatarConfig & { caretakerInjuries?: HumanInjury[] };
  bio: string;
  personality?: CaretakerPersonalityKind;
  pitchVersion?: number;
  aiProfileDayKey?: string;
  dailyKey: string;
  traits: CaretakerTraitId[];
  hourlyRate: number;
  dailyRate: number;
  contract: CaretakerContract | null;
  injuries?: HumanInjury[];
  medicalLeave?: CaretakerMedicalLeave | null;
  retired?: boolean;
}

export const CARETAKER_PERSONALITIES: Record<
  CaretakerPersonalityKind,
  { label: string; badgeBg: string; badgeColor: string; borderColor: string; walkPaceMult: number }
> = {
  culto: { label: '🎓 Formal / Culto', badgeBg: '#dbeafe', badgeColor: '#1e3a8a', borderColor: '#93c5fd', walkPaceMult: 1.04 },
  simples: { label: '🌾 Simples da Roça', badgeBg: '#fef3c7', badgeColor: '#78350f', borderColor: '#fcd34d', walkPaceMult: 0.98 },
  alegre: { label: '😄 Alegre / Expansivo', badgeBg: '#dcfce7', badgeColor: '#166534', borderColor: '#86efac', walkPaceMult: 1.12 },
  recatado: { label: '🤫 Recatado / Discreto', badgeBg: '#f3f4f6', badgeColor: '#374151', borderColor: '#d1d5db', walkPaceMult: 0.92 },
  piadista: { label: '🤡 Piadista / Brincalhão', badgeBg: '#fae8ff', badgeColor: '#86198f', borderColor: '#e879f9', walkPaceMult: 1.03 },
  resmungao: { label: '😒 Resmungão / Rabugento', badgeBg: '#fee2e2', badgeColor: '#991b1b', borderColor: '#fca5a5', walkPaceMult: 0.88 },
};

const PERSONALITY_KINDS: CaretakerPersonalityKind[] = ['culto', 'simples', 'alegre', 'recatado', 'piadista', 'resmungao'];

export function pickCaretakerPersonality(id: string, extraSalt = ''): CaretakerPersonalityKind {
  const numMatch = id.match(/\d+/);
  const baseIdx = numMatch ? (Math.max(0, parseInt(numMatch[0], 10) - 1) % PERSONALITY_KINDS.length) : 0;
  const seed = hashSeed(`${id}_pers_${extraSalt}`);
  const jitter = extraSalt ? Math.floor(seededRand(seed, 3) * PERSONALITY_KINDS.length) : 0;
  return PERSONALITY_KINDS[(baseIdx + jitter) % PERSONALITY_KINDS.length];
}

export function buildCaretakerAvatarConfig(
  id: string,
  gender: 'male' | 'female',
  personality: CaretakerPersonalityKind,
  extraSalt = '',
  existing?: AvatarConfig & { caretakerInjuries?: HumanInjury[] }
): AvatarConfig & { caretakerInjuries?: HumanInjury[] } {
  const avatarSeed = hashSeed(`${id}_${extraSalt}_${personality}`);
  const pickAv = <T,>(arr: T[], s: number) => arr[Math.floor(seededRand(avatarSeed, s) * arr.length) % arr.length];

  const paletteByPers: Record<CaretakerPersonalityKind, {
    shirts: string[];
    pants: string[];
    stylesM: AvatarConfig['clothingStyle'][];
    stylesF: AvatarConfig['clothingStyle'][];
    mouths: NonNullable<AvatarConfig['mouthStyle']>[];
    eyes: NonNullable<AvatarConfig['eyeStyle']>[];
    glasses: NonNullable<AvatarConfig['glasses']>[];
  }> = {
    culto: {
      shirts: ['#1e293b', '#1e3a8a', '#312e81', '#f8fafc', '#334155'],
      pants: ['#0f172a', '#1e293b', '#3f3f46', '#451a03'],
      stylesM: ['suit', 'pants-shirt'],
      stylesF: ['suit', 'dress', 'pants-shirt'],
      mouths: ['smile'],
      eyes: ['classic'],
      glasses: ['classic', 'thin'],
    },
    simples: {
      shirts: ['#b45309', '#4d7c0f', '#d97706', '#9a3412', '#15803d'],
      pants: ['#1d4ed8', '#1e40af', '#78350f', '#365314'],
      stylesM: ['overalls', 't-shirt'],
      stylesF: ['overalls', 'dress', 't-shirt'],
      mouths: ['smile'],
      eyes: ['classic'],
      glasses: ['none'],
    },
    alegre: {
      shirts: ['#eab308', '#22c55e', '#06b6d4', '#ec4899', '#f97316'],
      pants: ['#2563eb', '#0d9488', '#ea580c', '#ca8a04'],
      stylesM: ['t-shirt', 'overalls', 'tank-top'],
      stylesF: ['dress', 'crop-top', 't-shirt'],
      mouths: ['smile', 'teeth'],
      eyes: ['cute'],
      glasses: ['none', 'round'],
    },
    recatado: {
      shirts: ['#cbd5e1', '#94a3b8', '#a7f3d0', '#ddd6fe', '#e2e8f0'],
      pants: ['#475569', '#64748b', '#334155', '#52525b'],
      stylesM: ['pants-shirt', 't-shirt'],
      stylesF: ['dress', 'pants-shirt'],
      mouths: ['smile'],
      eyes: ['dot', 'classic'],
      glasses: ['none', 'thin'],
    },
    piadista: {
      shirts: ['#a855f7', '#f59e0b', '#ef4444', '#14b8a6', '#e11d48'],
      pants: ['#4338ca', '#b45309', '#0f766e', '#7c2d12'],
      stylesM: ['t-shirt', 'tank-top', 'overalls'],
      stylesF: ['crop-top', 't-shirt', 'skirt', 'overalls'],
      mouths: ['tongue', 'teeth'],
      eyes: ['cute', 'classic'],
      glasses: ['sunglasses', 'round', 'none'],
    },
    resmungao: {
      shirts: ['#3f3f46', '#451a03', '#334155', '#7f1d1d', '#27272a'],
      pants: ['#18181b', '#27272a', '#450a0a', '#1e293b'],
      stylesM: ['pants-shirt', 't-shirt'],
      stylesF: ['pants-shirt', 't-shirt', 'dress'],
      mouths: ['sad'],
      eyes: ['tired'],
      glasses: ['none', 'classic'],
    },
  };

  const p = paletteByPers[personality];
  return {
    gender,
    skinColor: existing?.skinColor || pickAv(SKIN_COLORS, 1),
    hairColor: existing?.hairColor || pickAv(HAIR_COLORS, 2),
    hairStyle: existing?.hairStyle || (gender === 'female' ? pickAv(HAIR_STYLES_F, 3) : pickAv(HAIR_STYLES_M, 3)),
    eyeColor: existing?.eyeColor || pickAv(EYE_COLORS, 4),
    eyeStyle: pickAv(p.eyes, 12),
    mouthStyle: pickAv(p.mouths, 13),
    glasses: pickAv(p.glasses, 14),
    facialHair: existing?.facialHair ?? (gender === 'male' && seededRand(avatarSeed, 5) < 0.45 ? (personality === 'resmungao' ? 'beard' : 'mustache') : 'none'),
    shirtColor: pickAv(p.shirts, 6),
    pantsColor: pickAv(p.pants, 7),
    clothingStyle: gender === 'female' ? pickAv(p.stylesF, 8) : pickAv(p.stylesM, 8),
    caretakerInjuries: existing?.caretakerInjuries || [],
  };
}

/**
 * Resume todos os atributos/traços do cuidador em UMA única palavra classificatória,
 * evitando confusão visual entre "Expediente" e "Experiente".
 */
export function getCaretakerOverallClassification(
  npc: Pick<RanchCaretakerNpc, 'gender' | 'traits'>
): { word: string; bg: string; color: string; border: string; tooltip: string } {
  const traits = Array.isArray(npc.traits) ? npc.traits : [];
  let pos = 0;
  let neg = 0;
  for (const tid of traits) {
    const tr = CARETAKER_TRAITS[tid];
    if (!tr) continue;
    if (tr.positive) pos += 1;
    else neg += 1;
  }
  const net = pos - neg;
  const fem = npc.gender === 'female';
  if (pos >= 3 && neg === 0) {
    return { word: 'Exemplar', bg: '#d1fae5', color: '#065f46', border: '#34d399', tooltip: `${pos} qualidades e nenhum defeito (${traits.length} traços).` };
  }
  if (net >= 1) {
    return { word: 'Experiente', bg: '#dcfce7', color: '#166534', border: '#4ade80', tooltip: `Mais qualidades (${pos}) do que falhas (${neg}).` };
  }
  if (net === 0) {
    return { word: fem ? 'Mediana' : 'Mediano', bg: '#fef3c7', color: '#92400e', border: '#fbbf24', tooltip: `Equilíbrio entre qualidades (${pos}) e falhas (${neg}).` };
  }
  if (net === -1) {
    return { word: 'Iniciante', bg: '#ffedd5', color: '#9a3412', border: '#fb923c', tooltip: `Mais falhas (${neg}) do que qualidades (${pos}).` };
  }
  return { word: fem ? 'Atrapalhada' : 'Atrapalhado', bg: '#fee2e2', color: '#991b1b', border: '#f87171', tooltip: `Perfil arriscado com várias falhas (${neg}) no trabalho.` };
}

/**
 * Garante carta/currículo completo em 1ª pessoa inclusive para cuidadores contratados antes da versão com currículo.
 */
export function resolveCaretakerCurriculumBio(npc: RanchCaretakerNpc, nowMs = getRealUtcMs()): string {
  const existing = (npc.bio || '').trim();
  const st = getCaretakerWorkStatus(npc, nowMs);
  if (existing.length >= 115) return existing;
  return buildCaretakerSelfPitch(
    npc.id,
    npc.gender,
    st.personality,
    npc.traits,
    npc.dailyKey || getBrasiliaDayKey(nowMs),
    'legacy_cv'
  );
}

export function buildCaretakerSelfPitch(
  id: string,
  gender: 'male' | 'female',
  personality: CaretakerPersonalityKind,
  traits: CaretakerTraitId[],
  dayKey: string,
  extraSalt = ''
): string {
  const seed = hashSeed(`${id}_${dayKey}_${extraSalt}_${personality}_pitch_v2`);
  const idSeed = hashSeed(`${id}_identity_quirk`);
  const pick = <T,>(arr: T[], s: number) => arr[Math.floor(seededRand(seed, s) * arr.length) % arr.length];
  const pickById = <T,>(arr: T[], s: number) => arr[Math.floor(seededRand(idSeed, s) * arr.length) % arr.length];
  const fem = gender === 'female';
  const oa = fem ? 'a' : 'o';

  const openers: Record<CaretakerPersonalityKind, string[]> = {
    culto: [
      `Prezado(a) proprietário(a), apresento minha candidatura para atuar no manejo diário dos animais e das hortas de seu rancho.`,
      `Com experiência prática em propriedades rurais, coloco-me à disposição para zelar pelo rebanho, pelos cochos e pelo bom andamento do sítio.`,
      `Procuro colocação em um rancho bem administrado, onde responsabilidade técnica, higiene no curral e atenção aos animais façam a diferença.`,
    ],
    simples: [
      `Óia patrão, tô precisano dum serviço na lida dos bixo. Num tenhu muito istudo nas letra não, mas sei pegá no batente!`,
      `Bom dia sinhô! Nasci e mi criei na roça, nóis intende de criação e terra melhor qui muita genti de diploma.`,
      `Tô à percura de trabaio num rancho bão! Num sei iscrevê bunito não, mai cuido dos bichinho cum coração.`,
    ],
    alegre: [
      `Oii!! 🌟 Que alegria imensa poder cuidar do seu rancho! Eu simplesmente AMO animais, plantinhas e um bom dia de sol!!`,
      `Olá, futuro(a) chefe!! 😄 Tô super animad${oa} pra deixar seus bichos felizes e o curral brilhando de alegria!!`,
      `Eiii!! Me contrata vai!! 🥳 Prometo muita energia boa, sorriso no rosto e carinho sem fim pros bichinhos!`,
    ],
    recatado: [
      `Olá... com licença. Procuro um trabalho tranquilo no curral. Não falo muito, prefiro trabalhar quietinh${oa}.`,
      `Boa tarde... Se precisar de alguém discret${oa} e calm${oa} para cuidar do rancho em paz, estou disponível.`,
      `Desculpe o incômodo... Deixo meu nome aqui caso queira alguém sossegad${oa} cuidando dos animais.`,
    ],
    piadista: [
      `Atenção RH do rancho! 🤡 Contrata eu que seus bichos nunca mais ficam de "boi na linha" — só de risada no pasto!`,
      `Currículo oficial: 10 anos conversando com vaca e até hoje nenhuma reclamou do meu humor! 😂 Vamos fechar negócio?`,
      `Procurando emprego onde o chefe não seja "cavalo" comigo... brincadeira! 😜 Prometo animar o curral todo!`,
    ],
    resmungao: [
      `Olha, já vou logo avisando: tô aqui pra trabalhar e receber minha diária, sem papo furado nem sorrisinho falso.`,
      `Preciso de diária, então mandei esse papel aí. Faço o serviço do meu jeito e não gosto que fiquem no meu pé.`,
      `Muita frescura nesses classificados... Se quer alguém que faça o trabalho sem enrolar conversa fiada, me chama logo.`,
    ],
  };

  // Particularidade fixa daquele(a) cidadão(ã) (experiência de vida / costume pessoal no trabalho)
  const personalQuirks: Record<CaretakerPersonalityKind, string[]> = {
    culto: [
      `Trabalhei seis anos em uma fazenda leiteira organizando escalas de alimentação.`,
      `Fiz curso técnico agrícola e costumo manter um caderno de anotações sobre cada animal.`,
      `Aprendi desde jovem a regular bombas d'água manuais e a fazer compostagem de qualidade.`,
      `Tenho grande apreço pela criação de ovelhas e sempre confiro a qualidade da palha logo cedo.`,
      `Fui responsável pela horta comunitária do distrito antes de buscar trabalho em rancho particular.`,
    ],
    simples: [
      `Aprendi a tirá leite e cuidá de cria nova lá no sítio du meu avô desde criancinha.`,
      `Sempre levo minha garrafinha térmica de café coado pra aguentá u sol du meio-dia.`,
      `Costumo assoviá umas moda antiga enquanto varro o curral — até os bicho já conhece!`,
      `Sei consertá tábua de cerca frouxa e ajustá bebedouro cum arame se precisá.`,
      `Nasci vendo meu pai plantá milho e cenoura, então conheço terra boa só pelo chêro.`,
    ],
    alegre: [
      `Já criei até cabritinho mamando na mamadeira e inventei apelido carinhoso pra todos eles! 🐐`,
      `Adoro levar um lanchinho na mochila e cumprimentar cada animal pelo nome toda manhã!`,
      `Antes de trabalhar em rancho eu ajudava na horta da escola e fazia festa em cada colheita!`,
      `Tenho um caderninho colorido onde marco o humor e as comidas preferidas de cada bicho! ✨`,
      `Sempre canto música animada na hora de regar os canteiros — juro que ajuda a crescer! 🌱`,
    ],
    recatado: [
      `Antigamente ajudava minha tia no galinheiro em silêncio e os bichos nunca se assustavam comigo.`,
      `Gosto de trabalhar olhando de perto, observando cada detalhe em paz sem barulho.`,
      `Trago sempre minha própria marmita e fico em um cantinho discreto na hora do almoço.`,
      `Aprendi a cuidar de hortas pequenas no quintal de casa, com bastante calma.`,
      `Sempre guardo todas as ferramentas no mesmo lugar antes de ir embora.`,
    ],
    piadista: [
      `Já ganhei prêmio imaginário de melhor ${fem ? 'imitadora' : 'imitador'} de bode da região (ninguém concorreu 😂).`,
      `Dizem que eu batizo até as enxadas do galpão — a minha favorita se chama "Dona Cova"!`,
      `Trabalhei um mês num sítio onde a vaca fugia todo dia — virei praticamente maratonista!`,
      `Tenho o recorde da cidade de carregar dois baldes d'água contando história sem derramar... quase tudo!`,
      `Aprendi a podar árvore frutífera rindo de mim mesm${oa} quando a maçã caía na cabeça! 🍎`,
    ],
    resmungao: [
      `Já lidei com tudo quanto é animal teimoso nessa região por mais de dez anos.`,
      `Não uso frescura nenhuma: pego na pá, na enxada e no balde e resolvo com firmeza.`,
      `Trabalhei anos em sítio grande onde exigiam tudo pronto sem dar condição boa.`,
      `Conheço doença de planta só de bater o olho, porque já cansei de ver gente fazer errado.`,
      `Prefiro ficar sozinh${oa} no meu canto do curral ouvindo rádio velho do que em rodinha.`,
    ],
  };

  // Múltiplas variações por traço em cada personalidade para não repetir frases entre candidatos
  const traitLines: Record<CaretakerPersonalityKind, Record<CaretakerTraitId, string[]>> = {
    culto: {
      dedicado: [`Executo minhas atribuições com zelo e sem adiar urgências.`, `Quando algum animal precisa de ajuda imediata, atuo sem hesitação.`],
      pontual: [`Prezo por chegar logo cedo e cumprir integralmente o horário combinado.`, `Tenho o hábito de iniciar o expediente antes mesmo das primeiras demandas.`],
      carinhoso: [`Dedico atenção especial aos filhotes e animais que precisam de cuidado mais próximo.`, `Trato os animais sensíveis com paciência e afeição.`],
      mao_boa: [`Tenho sólido conhecimento prático no preparo do solo, adubação e rega das hortas.`, `Acompanho de perto o desenvolvimento de cada canteiro plantado.`],
      caprichoso: [`Mantenho cochos, bebedouros e a cama de palha sempre bem higienizados.`, `Não deixo sujeira acumular no curral nem ao redor das áreas de alimentação.`],
      habilidoso: [`Possuo firmeza e técnica para manejar animais agitados sem acidentes.`, `Lido com bichos de temperamento difícil com segurança e precisão.`],
      observador: [`Identifico rapidamente quando o estoque, a água ou algum animal começa a precisar de reforço.`, `Fico atent${oa} aos pequenos sinais de fome, sede ou desgaste na palha.`],
      energico: [`Tenho ótima disposição física para percorrer todo o rancho em ritmo ágil.`, `Cumpro os trajetos entre bomba, armazém e curral com bastante dinamismo.`],
      paciente: [`Mantenho a serenidade mesmo diante de animais assustados, reduzindo o risco de mordidas.`, `Respeito o tempo de adaptação dos bichos sem movimentos bruscos.`],
      metodico: [`Sigo uma sequência organizada para que nenhuma rotina diária fique para trás.`, `Gosto de verificar etapa por etapa: limpeza, cochos, bichos e hortas.`],
      preguicoso: [`No entanto, preciso de pausas frequentes ao longo do dia para recuperar o fôlego.`, `Prefiro manter um ritmo mais brando e fazer descansos prolongados no expediente.`],
      atrasado: [`Admito, porém, certa dificuldade para acordar muito cedo, chegando após o início da manhã.`, `Costumo iniciar um pouco mais tarde que os demais e encerrar antes se necessário.`],
      impaciente: [`Confesso que animais muito teimosos acabam testando minha paciência com facilidade.`, `Em dias corridos, acabo dando menos atenção emocional do que deveria.`],
      enrolado: [`Costumo trabalhar num ritmo mais pausado, o que às vezes atrasa a entrega das tarefas.`, `Gasto bastante tempo avaliando detalhes antes de concluir cada serviço.`],
      esquecido: [`Reconheço que, quando há muitas frentes abertas, acabo deixando alguma pendência passar.`, `Preciso me policiar para não esquecer de reabastecer um cocho no meio do dia.`],
      desajeitado: [`Sou bem-intencionad${oa}, mas às vezes esbarro nos animais em espaços mais apertados.`, `Falta-me um pouco de jeito manual próximo a bichos mais ariscos.`],
      distraido: [`De vez em quando me desconcentro observando a paisagem e noto tarde algumas urgências.`, `Quando me distraio com uma tarefa, demoro para perceber outros pedidos no rancho.`],
      lento: [`Caminho sem pressa pelos corredores do rancho, o que reduz um pouco meu rendimento diário.`, `Faço meus trajetos devagar para não me desgastar.`],
      brusco: [`Minha abordagem direta e firme pode assustar animais mais ariscos no primeiro contato.`, `Por vezes ajo de forma ríspida ao tentar conter bichos inquietos.`],
      desorganizado: [`Nem sempre sigo a melhor ordem entre curral e horta, deixando etapas fora de sequência.`, `Acabo misturando a rotina quando surgem tarefas simultâneas.`],
    },
    simples: {
      dedicado: [`Nóis trabaia firme du começo ao fim sem fazê corpo mole não!`, `Vendo bicho precisano de ajuda, eu corro na hora sem fica enrolano!`],
      pontual: [`Antes du galo cantá eu já tô de pé na portêra isperano!`, `Chego cedinho quandu o orvalho ainda tá nu pasto e só saio de noitinha.`],
      carinhoso: [`Tenho mão mansa pros filhotinho órfão e bicho assustado, eles adora nóis.`, `Converso manso cum cada bichim e cuido deles cumo se fosse da família.`],
      mao_boa: [`Tudo qui eu pranto na terra vinga, até cabo de enxada se dexá!`, `Os canteiro fica verdinho na minha mão porque num deixo faltá água e adubo.`],
      caprichoso: [`Num suporto vê bosta no chão nem cocho sujo, limpo tudim rapidinho!`, `Palha e curral cumigo fica tudo asseado e benfeito.`],
      habilidoso: [`Sei lidá cum bicho brabo sem deixá eles mordê eu.`, `Tenho as manha pra segurá bicho agitado sem machucá ninguém.`],
      observador: [`Só de oiá pro cocho de longe eu já sei quando vai fartá água ou cumida!`, `Tenho olho vivo pra notá logo quando um bicho tá tristinho.`],
      energico: [`Minhas perna num para quieta, vô da bomba pro curral num pé só!`, `Tô sempre com força total pra puxá balde e limpá tudo depressa.`],
      paciente: [`Cuma paciência da roça, até o bicho mais arisco fica mansim perto de mim.`, `Num assusto os animal não, vô chegandu devagarim até eles confiá.`],
      metodico: [`Faço tudim na ordem certa: primeiro o curral, depois os cocho e por fim a horta.`, `Gosto de conferi cada cantim du sítio todo dia sem pulá nada.`],
      preguicoso: [`Só vô avisano qui depois do armoço bate uma moleza e eu descanso um tiquim na sombra.`, `Num gosto muito de correria não, paro várias veiz pra tomar um fôlego.`],
      atrasado: [`Meu relógio num gosta muito das 5h da matina não, chego quando o sol já tá alto.`, `Às veiz perco a hora de manhã e saio mais sedo antes de iscurecê.`],
      impaciente: [`Se o bicho ficá teimano muito eu perco a paciência e já vô ralhando cum ele.`, `Num tenho muita paciência pra bicho manhoso que fica empacando o caminho.`],
      enrolado: [`Faço as coisa bem devagarim no meu tempo, se apressá eu me imbanana ${fem ? 'toda' : 'todo'}.`, `Dou umas vorta grande no rancho e acabo demorano mais pra terminá.`],
      esquecido: [`Às veiz a memória faia e eu isqueço u qui ia fazê no meio do caminho...`, `Num vo menti: de vez em quandu isqueço de inchê algum cocho.`],
      desajeitado: [`${fem ? 'Sou meio estabanada' : 'Sou meio trombadão'}, às veiz isbarro nas cerca e os bixo mi dá uns mordidão kkk.`, `Tenho mão pesada e sem querê acabo tropeçando perto dos animal.`],
      distraido: [`Se eu vê um passarim bonito já perco a conta du qui tava fazeno no curral!`, `Às veiz fico pensando na vida e nem reparo que a água du cocho já secô.`],
      lento: [`Nóis anda devagar igual tartaruga mansa, mai chega lá!`, `Tenho passo curtinho, então levo mais tempo pra cruzá a lavoura.`],
      brusco: [`Eu já chego pegando forte nos bicho e às veiz eles se assusta cum meu jeito.`, `Meu jeito seco de chegá acaba espantano animal mais medroso.`],
      desorganizado: [`Vô fazeno uma coisa, começo outra na horta e misturo tudo na cabeça!`, `Num sou muito de seguí lista não, vô fazeno u qui aparece na frente.`],
    },
    alegre: {
      dedicado: [`Faço tudo voando porque trabalhar ao ar livre me dá MUITA disposição!!`, `Comigo aqui não tem tempo ruim: urgência dos bichos é resolvida na hora!`],
      pontual: [`Acordo pulando da cama cedinho pra não perder nenhum minuto com a bicharada!`, `Antes mesmo do sol nascer forte já estou na porteira dando bom dia!`],
      carinhoso: [`Dou abraço, cafuné e converso com todos eles como se fossem da família! 🥰`, `Filhotinho triste comigo ganha colo e carinho até sorrir de volta!`],
      mao_boa: [`Canto pras plantinhas crescerem lindas e rego tudinho com muito amor!`, `As hortas ficam radiantes comigo cuidando da terra e da água todo dia!`],
      caprichoso: [`Deixo o curral cheirosinho e a palha fofinha igual cama de hotel!`, `Adoro ver cocho brilhando e tudo limpinho pros animais!`],
      habilidoso: [`Tenho jogo de cintura de sobra com bicho agitado, ninguém sai machucado!`, `Lido super bem até com os bichos mais arteiros sem levar mordida!`],
      observador: [`Tenho olho de águia pra perceber rapidinho se faltou água, palha ou carinho!`, `Sempre reparo quando um animal está quietinho demais e vou ajudar logo!`],
      energico: [`Energia mil!! Vou da horta pro cercado quase correndo de tão animad${oa}!! ⚡`, `Carrego balde cheio rapidinho e não canso fácil não!!`],
      paciente: [`Dou todo o tempo do mundo pros bichos tímidos chegarem perto sem susto! 🌸`, `Com sorriso e calma, até o bicho mais brabo relaxa comigo!`],
      metodico: [`Faço meu roteiro certinho todo dia pra não esquecer nenhum cantinho do rancho! 📋`, `Organizo minha rotina bonitinha: limpeza, cochos, mimos e plantações!`],
      preguicoso: [`Confesso que às vezes paro pra tomar um solzinho gostoso e tiro uns cochilos hihi!`, `Quando bate o cansaço eu dou aquela pausa longa olhando as nuvens!`],
      atrasado: [`Só peço perdão porque minha cama me abraça forte de manhã e chego um pouquinho depois!`, `Às vezes me atraso na saída de casa ou vou embora mais cedo pra curtir a tarde!`],
      impaciente: [`Quando um bicho fica empacando muito eu confesso que dou uma apressada nele, ups!`, `Na empolgação acabo perdendo a paciência se algum animal demora demais!`],
      enrolado: [`Eu me empolgo tanto batendo papo com os bichos que acabo demorando o dobro hihi!`, `Faço mil rodeios curtindo a paisagem antes de terminar o serviço!`],
      esquecido: [`Minha cabeça vive pensando em festa, aí às vezes esqueço alguma tarefa no meio!`, `Ups! Às vezes saio cantando e esqueço de encher o bebedouro até lembrar depois!`],
      desajeitado: [`Sou meio atrapalhad${oa} de tão animad${oa}, então direto tropeço no balde!`, `Na pressa de fazer carinho acabo esbarrando nos bichos e levando uns beliscões!`],
      distraido: [`Qualquer borboleta bonita já me faz perder a concentração por uns minutos kkk! 🦋`, `Me distraio fácil admirando o rancho e demoro a ver que a comida baixou!`],
      lento: [`Gosto de andar bem devagarinho curtindo cada passo pelo sítio, sem correria!`, `Meu passo é bem calminho, então não espere velocidade olímpica hihi!`],
      brusco: [`Às vezes chego animad${oa} demais falando alto e assusto os bichinhos sem querer!`, `Meus movimentos meio secos acabam deixando animais ariscos meio tensos!`],
      desorganizado: [`Começo regando a horta, pulo pro banho e deixo metade da palha no caminho kkk!`, `Não sou lá muito fã de seguir roteiro fixo, faço tudo na improvisação!`],
    },
    recatado: {
      dedicado: [`Cumpro minhas obrigações em silêncio e não deixo nenhum animal desamparado.`, `Mesmo falando pouco, trabalho firme o dia inteiro sem perder o ritmo.`],
      pontual: [`Chego sempre bem cedo, antes de o movimento começar.`, `Cumpro todo o expediente à risca, do amanhecer até os bichos dormirem.`],
      carinhoso: [`Animais assustados se sentem seguros com minha presença calma e voz baixa.`, `Cuido dos filhotes com delicadeza e atenção tranquila.`],
      mao_boa: [`Cuido dos canteiros com calma, sempre atent${oa} à rega e à terra.`, `Minhas mãos tratam bem das mudas e das plantas sem pressa.`],
      caprichoso: [`Mantenho cada canto limpo e organizado em silêncio.`, `Não descanso enquanto a palha e os cochos não estiverem bem arrumados.`],
      habilidoso: [`Movimentos suaves evitam sustos e mordidas dos bichos.`, `Consigo acalmar e cuidar de animais agitados sem alarde.`],
      observador: [`Por falar pouco, reparo muito rápido quando falta comida, água ou limpeza.`, `Observo todos os animais de perto e noto qualquer mudança logo cedo.`],
      energico: [`Apesar do jeito tímido, ando rápido e dou conta de tudo sem enrolar.`, `Tenho bom ritmo de caminhada entre a bomba e o curral.`],
      paciente: [`Espero o tempo de cada animal sem forçar ninguém.`, `Minha calma natural ajuda até os bichos mais medrosos a aceitarem cuidado.`],
      metodico: [`Sigo minha lista discreta passo a passo para nada faltar no fim do dia.`, `Tenho uma rotina certinha de tarefas e raramente pulo alguma.`],
      preguicoso: [`Confesso que canso rápido e preciso sentar um pouco nos intervalos...`, `Às vezes fico quietinh${oa} descansando mais tempo que o ideal.`],
      atrasado: [`Às vezes demoro a sair de casa pela manhã e acabo saindo antes de anoitecer...`, `Tenho dificuldade de pegar o ônibus cedo e posso chegar após as 06h30.`],
      impaciente: [`Quando fico sobrecarregad${oa} acabo respondendo seco aos bichos... desculpe.`, `Em dias difíceis perco a paciência quando o animal não coopera.`],
      enrolado: [`Sou um pouco devagar para decidir por onde começar...`, `Faço tudo bem devagar e às vezes me enrolo na duração das tarefas.`],
      esquecido: [`Quando tem muita coisa acontecendo junto eu me atrapalho e esqueço algo...`, `Às vezes fico preocupad${oa} e esqueço uma parte do serviço.`],
      desajeitado: [`Fico nervos${oa} perto de animais grandes e acabo esbarrando neles sem querer...`, `Tropeço um pouco quando preciso lidar com vários bichos juntos.`],
      distraido: [`Fico perdid${oa} em meus pensamentos e demoro para perceber cochos vazios...`, `Às vezes me distraio e passo reto por uma planta precisando de água.`],
      lento: [`Caminho bem devagarinho pelo rancho para não fazer barulho.`, `Meu passo é muito calmo e leva tempo entre a horta e o cercado.`],
      brusco: [`Quando me assusto acabo fazendo movimentos secos que deixam os bichos ariscos.`, `Sou meio diret${oa} ao segurar os animais e às vezes eles estranham.`],
      desorganizado: [`Fico sem jeito quando acumulam tarefas e acabo trocando a ordem de tudo...`, `Tenho dificuldade em manter uma sequência certa no curral.`],
    },
    piadista: {
      dedicado: [`Sou tão ligad${oa} no 220v que até o trator pede folga perto de mim! ⚡`, `Quando bicho precisa de mim, nem café quente me segura na cadeira!`],
      pontual: [`Chego antes mesmo do galo lembrar onde deixou o despertador! 🐓`, `Pontualidade de relógio suíço — só troquei o queijo pela enxada!`],
      carinhoso: [`Faço tanto chamego nos bichinhos que até o porco já pede abraço!`, `Com os filhotes eu viro babá profissional com direito a historinha! 😄`],
      mao_boa: [`Comigo na horta, até cenoura cresce dando risada da terra fértil! 🥕`, `Minhas plantas ficam tão felizes que quase aplaudem quando pego o regador!`],
      caprichoso: [`Curral limpo igual cozinha de vó no domingo de festa!`, `Não deixo sujeira no chão nem por decreto municipal! 😂`],
      habilidoso: [`Esquiva melhor que goleiro de final — nenhum bicho morde meu calcanhar!`, `Tenho mãos ágeis pra lidar com bicho esquentado sem virar manchete!`],
      observador: [`Percebo cocho secando antes mesmo da primeira gota acabar! 🔭`, `Olho de detetive rural: nada escapa da minha vista!`],
      energico: [`Ando no modo turbo pelo rancho — quase precisa de radar na porteira! ⚡`, `Vou da bomba ao curral num piscar de olhos!`],
      paciente: [`Calma zen de monge... que também conta piada pro boi! 🧘😂`, `Espero o bicho ficar de boa sem estresse nem correria!`],
      metodico: [`Planilha mental em dia: limpo, alimento, rego e ainda faço graça no horário! 📋`, `Tudo na sequência certinha, igual receita de bolo!`],
      preguicoso: [`Meu lema é: "trabalho não mata, mas por via das dúvidas eu descanso bastante!" 😂`, `Bateu um solzinho gostoso, já procuro a sombra mais VIP do curral!`],
      atrasado: [`Meu despertador tem botão de "só mais 5 minutinhos"... que dura 40 minutos!`, `Chego no horário de verão próprio — tarde e saio antes de esfriar! 😅`],
      impaciente: [`Se o bicho ficar me encarando torto eu já perco a linha rapidinho!`, `Tenho pavio curto quando um animal resolve bancar a estátua no caminho!`],
      enrolado: [`Eu vou buscar o balde, paro pra contar história pro bode, e lá se vai a hora!`, `Faço tanto zigue-zague pelo rancho que pareço turismo rural!`],
      esquecido: [`Dizem que tenho memória de peixinho dourado — pera, o que eu ia escrever? 🤔`, `Às vezes vou até o cocho e esqueço se era comida ou água!`],
      desajeitado: [`Tenho dois pés esquerdos! Já tropecei no balde tentando pular poça kkk.`, `Esbarro até no vento — os bichos já ficam de olho no meu equilíbrio!`],
      distraido: [`Vi uma nuvem em formato de ovelha e já esqueci de olhar a horta! 😂`, `Me distraio fácil procurando piada nova no formato das pedras!`],
      lento: [`Modo economia de energia ativado: ando em câmera lenta estilosa! 🐢`, `Correr só se o leão estiver atrás — no rancho eu passeio devagar!`],
      brusco: [`Às vezes chego dando tapinha pesado achando graça e o bicho não curte muito!`, `Falo alto e mexo rápido demais — acabo assustando bicho tímido sem querer.`],
      desorganizado: [`Organização não é meu forte: começo tudo ao mesmo tempo e vira carnaval! 🤡`, `Meu plano do dia muda a cada dez minutos — surpresa garantida!`],
    },
    resmungao: {
      dedicado: [`Não enrolo no serviço. Se é pra fazer, faço logo pra ninguém me encher o saco.`, `Quando falta algo urgente eu resolvo na hora pra não ouvir reclamação.`],
      pontual: [`Chego na hora certa e detesto quem fica dormindo até tarde.`, `Não falto nem atraso — prefiro terminar meu dia limpo e ir embora na hora.`],
      carinhoso: [`Não sou de papo com gente, mas com os bichos eu até tenho coração mole.`, `Filhote pequeno merece cuidado direito, senão fico de mau humor com quem larga.`],
      mao_boa: [`Pelo menos planta não reclama nem responde: eu rego, adubo e pronto.`, `Sei fazer horta crescer direito, melhor que muita gente falante por aí.`],
      caprichoso: [`Odeio sujeira. Deixo essa porcaria toda limpa porque bagunça me tira do sério.`, `Curral imundo e cocho sujo me dão gastura — limpo tudo logo.`],
      habilidoso: [`Bicho nenhum me faz de bobo, seguro firme e resolvo sem drama.`, `Sei mexer com animal bravo sem precisar chamar reforço nem tomar mordida.`],
      observador: [`Bato o olho e já vejo onde tá faltando água ou limpeza antes que piore.`, `Não deixo erro passar despercebido no cercado nem na plantação.`],
      energico: [`Ando rápido pra acabar o serviço logo e ficar em paz.`, `Não gosto de passo mole — resolvo os trajetos tudo de uma vez.`],
      paciente: [`Por incrível que pareça, tenho paciência de sobra com bicho assustado — com gente nem tanto.`, `Não dou susto nos animais, faço meu serviço quiet${oa} sem confusão.`],
      metodico: [`Faço tudo na minha ordem certa e odeio quando mudam as coisas do lugar.`, `Sigo minha rotina inteira do começo ao fim pra não ter retrabalho.`],
      preguicoso: [`E não vem me cobrar correria não, porque nesse sol quente eu paro pra descansar mesmo.`, `Tô velh${oa} pra correr o dia inteiro — descanso várias vezes no expediente.`],
      atrasado: [`Acordar antes das 6h é humilhação. Chego mais tarde e saio quando der meu horário.`, `Madrugada foi feita pra dormir, não pra ficar olhando cerca.`],
      impaciente: [`Se animal empacar na minha frente eu já fico irritad${oa} na hora.`, `Não tenho paciência pra mimo nem pra bicho manhoso demais.`],
      enrolado: [`Tudo aqui leva tempo, se quiser rápido faz você mesmo.`, `Não me apressa que faço no meu ritmo e dou as voltas que achar preciso.`],
      esquecido: [`Com tanta tarefa chata pra lembrar de cabeça, alguma coisa eu vou esquecer mesmo.`, `Se ninguém anotar nada, esqueço metade dos recados até o almoço.`],
      desajeitado: [`Esses cercados são apertados demais, direto esbarro nesses bichos.`, `Já aviso que sou meio sem jeito com balde perto de animal grande.`],
      distraido: [`Fico pensando nos meus problemas e só vejo que secou a água bem depois.`, `Não espere que eu note tudo na hora — às vezes passo direto mesmo.`],
      lento: [`Ando devagar porque minhas costas não aguentam correria nenhuma.`, `Cada passo é no meu tempo, quem tiver com pressa que corra.`],
      brusco: [`Não fico fazendo voz fina pra bicho não — pego firme e eles que se acostumem.`, `Chego logo segurando forte e às vezes eles se assustam comigo mesmo.`],
      desorganizado: [`Faço o que der na telha primeiro e não sigo ordem nenhuma de gerente.`, `Misturo tarefa de horta com curral mesmo, importante é sair vivo no fim do dia.`],
    },
  };

  const closings: Record<CaretakerPersonalityKind, string[]> = {
    culto: [`Aguardo seu contato caso tenha interesse.`, `Fico à disposição para iniciar as atividades no rancho.`],
    simples: [`Qualqué coisa chama nóis!`, `Fico isperano sua resposta, sinhô!`],
    alegre: [`Bora ser parceiros de rancho!! ✨`, `Vai ser incrível trabalhar com você!!`],
    recatado: [`Se puder me considerar, agradeço...`, `Fico no aguardo, sem querer apressar.`],
    piadista: [`Mande um sinal de fumaça ou clique aí! 😄`, `Prometo não cobrar extra pelas piadas!`],
    resmungao: [`Vai contratar ou vai ficar só olhando?`, `Tá dado o recado. Você que decide.`],
  };

  const map = traitLines[personality];
  const parts: string[] = [
    pick(openers[personality], 1),
    pickById(personalQuirks[personality], 2),
  ];
  traits.forEach((tid, idx) => {
    const arr = map[tid];
    if (arr && arr.length > 0) {
      const tSeed = hashSeed(`${id}_${tid}_${dayKey}`);
      parts.push(arr[Math.floor(seededRand(tSeed, 3 + idx) * arr.length) % arr.length]);
    }
  });
  parts.push(pick(closings[personality], 9));
  return parts.join(' ');
}

interface PoolDoc {
  npcs: RanchCaretakerNpc[];
  lastDailyRollKey: string;
  lastEconomyTier?: string;
  pendingNotices?: Record<string, string[]>;
}

const COLLECTION = 'ranch_caretakers_pool';

const MALE_NAMES = [
  'Seu Sebastião', 'Zé do Curral', 'Tião Campeiro', 'Chico Lida',
  'Tonho Vaqueiro', 'Bento Roceiro', 'Damião Sítio', 'Valdir Capataz',
  'Gerson Fazenda', 'Mané Tropeiro', 'Joaquim Pasto', 'Antônio Sementes',
  'Pedro Campo', 'Raimundo Porteiras', 'Adão Rancho', 'Geraldo Arado',
  'Vicente Curral', 'Lauro Colheita', 'Oswaldo Lavoura', 'Silas Boiada',
];
const FEMALE_NAMES = [
  'Dona Aparecida', 'Clarice Roça', 'Rosa Leiteira', 'Marlene Sementes',
  'Lúcia Fazenda', 'Tereza Curral', 'Cida Campeira', 'Neide Horta',
  'Zulmira Campo', 'Vanda Rancho', 'Francisca Pasto', 'Benedita Lida',
  'Helena Colheita', 'Sônia Capataz', 'Marta Pomar', 'Rute Lavoura',
  'Beatriz Estábulo', 'Joana Sertão', 'Conceição Grãos', 'Irani Fazenda',
];
const RURAL_SURNAMES = ['Silva', 'Santos', 'Oliveira', 'Costa', 'Ferreira', 'Pereira', 'Ribeiro', 'Almeida', 'Mendes'];

function pickDistinctRuralName(gender: 'male' | 'female', used: Set<string>, index: number): string {
  const baseList = gender === 'male' ? MALE_NAMES : FEMALE_NAMES;
  const direct = baseList.find(nm => !used.has(nm));
  if (direct) return direct;
  const first = baseList[index % baseList.length].split(' ')[0];
  for (const sur of RURAL_SURNAMES) {
    const combo = `${first} ${sur}`;
    if (!used.has(combo)) return combo;
  }
  return `${first} R. #${index + 1}`;
}

const SKIN_COLORS = ['#ffcc99', '#f1c27d', '#e0ac69', '#8d5524', '#c68642', '#3d2c23'];
const HAIR_COLORS = ['#111827', '#4a3000', '#8a4000', '#d97706', '#9ca3af', '#e5e7eb'];
const EYE_COLORS = ['#111827', '#4a3000', '#2563eb', '#15803d'];
const HAIR_STYLES_M = ['short', 'spiky', 'bald', 'messy'];
const HAIR_STYLES_F = ['long', 'ponytail', 'short', 'messy'];

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed: number, salt: number): number {
  const x = Math.sin(seed + salt * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function getBrasiliaDayKey(nowMs = getRealUtcMs()): string {
  const d = getBrasiliaParts(nowMs);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

export function getTomorrowBrasiliaDayKey(nowMs = getRealUtcMs()): string {
  const d = getBrasiliaParts(nowMs);
  return getBrasiliaDayKey(Date.UTC(d.year, d.month - 1, d.day + 1, 15, 0, 0));
}

/** Garante que nenhum traço oposto coexista e limita a 4 traços. */
export function sanitizeTraits(rawTraits: CaretakerTraitId[]): CaretakerTraitId[] {
  const clean: CaretakerTraitId[] = [];
  for (const t of rawTraits) {
    if (!CARETAKER_TRAITS[t]) continue;
    if (clean.includes(t)) continue;
    const opp = OPPOSITE_TRAIT_MAP[t];
    if (opp && clean.includes(opp)) continue;
    clean.push(t);
    if (clean.length >= 4) break;
  }
  return clean;
}

function rollDailyTraitsAndRates(
  npcId: string,
  dayKey: string,
  extraSalt = '',
  positiveChance = 0.54,
  rateMultiplier = 1.0
): { traits: CaretakerTraitId[]; hourlyRate: number; dailyRate: number } {
  const seed = hashSeed(`${npcId}_${dayKey}_roll_v2_${extraSalt}`);
  const r = (s: number) => seededRand(seed, s);
  const posPool: CaretakerTraitId[] = [
    'dedicado', 'pontual', 'carinhoso', 'mao_boa', 'caprichoso',
    'habilidoso', 'observador', 'energico', 'paciente', 'metodico',
  ];
  const negPool: CaretakerTraitId[] = [
    'preguicoso', 'atrasado', 'impaciente', 'enrolado', 'esquecido',
    'desajeitado', 'distraido', 'lento', 'brusco', 'desorganizado',
  ];

  const targetCount = 2 + Math.floor(r(1) * 3); // 2, 3 ou 4 traços mistos
  const archetype = r(2);
  const picked: CaretakerTraitId[] = [];

  const tryPush = (candidate: CaretakerTraitId) => {
    if (picked.includes(candidate)) return false;
    const opp = OPPOSITE_TRAIT_MAP[candidate];
    if (opp && picked.includes(opp)) return false;
    picked.push(candidate);
    return true;
  };

  // Probabilidade modulada pela economia do tenant (economia fraca => menos capacitados; aquecida => mais capacitados)
  const clampP = (v: number) => Math.max(0.14, Math.min(0.88, v));
  const pBias = archetype < 0.34
    ? clampP(positiveChance + 0.16)
    : archetype < 0.72
      ? clampP(positiveChance)
      : clampP(positiveChance - 0.18);

  for (let step = 0; step < 32 && picked.length < targetCount; step++) {
    const pickPos = r(10 + step) < pBias;
    const pool = pickPos ? posPool : negPool;
    const cand = pool[Math.floor(r(40 + step) * pool.length) % pool.length];
    tryPush(cand);
  }

  const traits = sanitizeTraits(picked);
  const posCount = traits.filter(t => CARETAKER_TRAITS[t].positive).length;
  const negCount = traits.length - posCount;
  const baseHr = (16 + posCount * 5 - negCount * 3 + Math.round((r(99) - 0.35) * 12)) * rateMultiplier;
  const hourlyRate = Math.max(8, Math.min(48, Math.round(baseHr)));
  const dailyRate = Math.max(55, Math.round(hourlyRate * (7.2 + r(101) * 1.4)));

  return { traits, hourlyRate, dailyRate };
}

export function generateCaretakerNpc(
  id: string,
  gender: 'male' | 'female',
  name: string,
  dayKey: string,
  extraSalt = '',
  positiveChance = 0.54,
  rateMultiplier = 1.0
): RanchCaretakerNpc {
  const personality = pickCaretakerPersonality(id, extraSalt);
  const avatarConfig = buildCaretakerAvatarConfig(id, gender, personality, extraSalt);
  const rolled = rollDailyTraitsAndRates(id, dayKey, extraSalt, positiveChance, rateMultiplier);
  const bio = buildCaretakerSelfPitch(id, gender, personality, rolled.traits, dayKey, extraSalt);

  return {
    id,
    name,
    gender,
    avatarConfig,
    bio,
    personality,
    pitchVersion: 3,
    dailyKey: dayKey,
    traits: rolled.traits,
    hourlyRate: rolled.hourlyRate,
    dailyRate: rolled.dailyRate,
    contract: null,
    injuries: [],
    medicalLeave: null,
    retired: false,
  };
}

function createInitialPool(dayKey: string, economy?: TenantEconomyHealth): PoolDoc {
  const npcs: RanchCaretakerNpc[] = [];
  const count = economy?.targetCaretakerPoolSize || 9;
  const posChance = economy?.positiveTraitChance ?? 0.54;
  const rateMult = economy?.rateMultiplier ?? 1.0;
  for (let i = 0; i < count; i++) {
    const gender: 'male' | 'female' = i % 2 === 0 ? 'male' : 'female';
    const nameList = gender === 'male' ? MALE_NAMES : FEMALE_NAMES;
    const suffix = Math.floor(i / 2) >= nameList.length ? ` ${Math.floor(i / (nameList.length * 2)) + 2}` : '';
    const name = `${nameList[Math.floor(i / 2) % nameList.length]}${suffix}`;
    npcs.push(generateCaretakerNpc(`caretaker_${i + 1}`, gender, name, dayKey, '', posChance, rateMult));
  }
  return { npcs, lastDailyRollKey: dayKey, lastEconomyTier: economy?.tier || 'balanced', pendingNotices: {} };
}

function isContractExpired(c: CaretakerContract | null, nowMs: number): boolean {
  if (!c) return true;
  if (c.startsDayKey && getBrasiliaDayKey(nowMs) < c.startsDayKey) {
    return false;
  }
  if (c.mode === 'hourly' && c.expiresAt) {
    return nowMs >= new Date(c.expiresAt).getTime();
  }
  // Contratos recorrentes (daily_recurring) permanecem ativos todos os dias até o jogador dispensar ou ficar sem moedas na renovação.
  return false;
}

async function savePool(docId: string, tenantId: string | null, pool: PoolDoc): Promise<void> {
  try {
    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();

    if (existing?.id) {
      await supabase.from('system_collections').update({ data: pool, tenant_id: tenantId }).eq('id', existing.id);
    } else {
      await supabase.from('system_collections').insert({
        collection_name: COLLECTION,
        doc_id: docId,
        tenant_id: tenantId,
        data: pool,
      });
    }
  } catch { /* noop */ }
}

/** Retorna quem realmente está trabalhando hoje no Rancho (o substituto se o titular estiver de licença médica). */
export function resolveWorkingCaretakerNpc(primary: RanchCaretakerNpc | null | undefined): RanchCaretakerNpc | null {
  if (!primary) return null;
  if (primary.medicalLeave?.substituteNpc) {
    return primary.medicalLeave.substituteNpc;
  }
  return primary;
}

/** Carrega o pool do tenant, resolve licenças médicas concluídas, recicla contratos e atualiza traços/preços diários. */
export async function loadTenantCaretakersPool(
  tenantId?: string | null,
  nowMs = getRealUtcMs(),
  economyOpt?: TenantEconomyHealth
): Promise<PoolDoc & { economy?: TenantEconomyHealth }> {
  const docId = tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  const economy = economyOpt ?? await computeTenantEconomyHealth(tenantId);
  let pool: PoolDoc;
  let dirty = false;

  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();
    if (data?.data && Array.isArray((data.data as any).npcs)) {
      pool = data.data as PoolDoc;
    } else {
      pool = createInitialPool(dayKey, economy);
      dirty = true;
    }
  } catch {
    pool = createInitialPool(dayKey, economy);
  }

  if (!pool.pendingNotices) pool.pendingNotices = {};
  const economyTierChanged = pool.lastEconomyTier !== economy.tier;

  pool.npcs = pool.npcs.map(npc => {
    let nextNpc: RanchCaretakerNpc = { ...npc, traits: sanitizeTraits(npc.traits || []) };
    if (nextNpc.traits.length !== (npc.traits || []).length) dirty = true;
    if (!nextNpc.personality || nextNpc.pitchVersion !== 3) {
      const personality = nextNpc.personality || pickCaretakerPersonality(nextNpc.id);
      const rolledUpgrade = (!nextNpc.contract && !nextNpc.retired && nextNpc.pitchVersion !== 3)
        ? rollDailyTraitsAndRates(nextNpc.id, nextNpc.dailyKey || dayKey, '', economy.positiveTraitChance, economy.rateMultiplier)
        : null;
      const traitsFinal = rolledUpgrade ? rolledUpgrade.traits : nextNpc.traits;
      nextNpc = {
        ...nextNpc,
        ...(rolledUpgrade || {}),
        personality,
        pitchVersion: 3,
        aiProfileDayKey: undefined,
        avatarConfig: nextNpc.personality
          ? nextNpc.avatarConfig
          : buildCaretakerAvatarConfig(nextNpc.id, nextNpc.gender, personality, '', nextNpc.avatarConfig),
        bio: buildCaretakerSelfPitch(nextNpc.id, nextNpc.gender, personality, traitsFinal, nextNpc.dailyKey || dayKey),
      };
      dirty = true;
    }

    // Resolve fim de licença médica
    if (nextNpc.medicalLeave && nowMs >= new Date(nextNpc.medicalLeave.endsAt).getTime()) {
      const leave = nextNpc.medicalLeave;
      const ownerId = nextNpc.contract?.hiredByUserId || null;
      const recovered = Math.random() * 100 < leave.returnChancePct;
      if (recovered) {
        const returnedNpc: RanchCaretakerNpc = {
          ...nextNpc,
          medicalLeave: null,
        };
        if (ownerId) {
          pool.pendingNotices![ownerId] = [
            ...(pool.pendingNotices![ownerId] || []),
            `🩺 ${nextNpc.name} se recuperou da lesão (${leave.injury.label}) e reassumiu seu posto! ${leave.substituteNpc.name} encerrou a substituição.`,
          ];
          if (tenantId) {
            import('./mailbox').then(({ sendMailboxMessage }) => {
              sendMailboxMessage({
                tenantId,
                senderType: 'admin',
                senderName: 'Diário Rural (Cuidadores)',
                targetType: 'user',
                targetValue: ownerId,
                title: `🩺 ${nextNpc.name} voltou da licença médica ao seu Rancho!`,
                body:
                  `Boas notícias sobre o seu Rancho!\n\n` +
                  `• Quem voltou: ${nextNpc.name} já se recuperou do afastamento ("${leave.injury.label}") e retomou hoje os cuidados com seus animais e com a horta.\n` +
                  `• Quem estava substituindo: O(A) substituto(a) ${leave.substituteNpc.name} encerrou o trabalho temporário e voltou para os Classificados.\n\n` +
                  `Seu contrato recorrente continua funcionando normalmente dentro do valor já combinado!`,
                dedupeKey: `caretaker_return_${ownerId}_${leave.startedAt}`,
              }).catch(() => {});
            }).catch(() => {});
          }
        }
        nextNpc = returnedNpc;
      } else {
        // Não conseguiu retornar devido à gravidade da sequela -> substituto assume em definitivo!
        const sub = {
          ...leave.substituteNpc,
          contract: nextNpc.contract,
          medicalLeave: null,
          retired: false,
        };
        if (ownerId) {
          pool.pendingNotices![ownerId] = [
            ...(pool.pendingNotices![ownerId] || []),
            `📰 Devido à gravidade de "${leave.injury.label}", ${nextNpc.name} se afastou definitivamente. ${sub.name} assumiu a vaga de vez no seu Rancho!`,
          ];
          if (tenantId) {
            import('./mailbox').then(({ sendMailboxMessage }) => {
              sendMailboxMessage({
                tenantId,
                senderType: 'admin',
                senderName: 'Diário Rural (Cuidadores)',
                targetType: 'user',
                targetValue: ownerId,
                title: `📰 ${nextNpc.name} se afastou de vez — ${sub.name} agora é seu cuidador!`,
                body:
                  `Temos uma atualização importante sobre os cuidadores do seu Rancho:\n\n` +
                  `• O que aconteceu: Por conta da gravidade de "${leave.injury.label}" (${leave.reason}), ${nextNpc.name} não conseguiu retornar ao serviço e precisou se aposentar do trabalho no curral.\n` +
                  `• Quem assumiu o lugar: O(A) substituto(a) ${sub.name}, que já estava cobrindo a licença no seu rancho, gostou dos seus bichos e assumiu a vaga em definitivo!\n\n` +
                  `Você pode ver os traços e o novo valor da diária de ${sub.name} abrindo o Rancho → Classificados.`,
                dedupeKey: `caretaker_perm_${ownerId}_${leave.startedAt}`,
              }).catch(() => {});
            }).catch(() => {});
          }
        }
        nextNpc = sub;
      }
      dirty = true;
    }

    if (nextNpc.contract && isContractExpired(nextNpc.contract, nowMs)) {
      nextNpc.contract = null;
      nextNpc.medicalLeave = null;
      dirty = true;
    }
    if (!nextNpc.retired && !nextNpc.contract && (nextNpc.dailyKey !== dayKey || economyTierChanged)) {
      const rolled = rollDailyTraitsAndRates(nextNpc.id, dayKey, '', economy.positiveTraitChance, economy.rateMultiplier);
      const pers = nextNpc.personality || pickCaretakerPersonality(nextNpc.id);
      nextNpc = {
        ...nextNpc,
        dailyKey: dayKey,
        personality: pers,
        pitchVersion: 3,
        aiProfileDayKey: undefined,
        ...rolled,
        bio: buildCaretakerSelfPitch(nextNpc.id, nextNpc.gender, pers, rolled.traits, dayKey),
      };
      dirty = true;
    }
    return nextNpc;
  });

  // Ajusta a oferta de trabalhadores do tenant conforme a economia local E o total de ranchos ativos:
  // Economia aquecida abre mais vagas e atrai profissionais capacitados; recessão retrai o mercado!
  const targetPool = economy.targetCaretakerPoolSize;
  const usedNames = new Set(pool.npcs.map(n => n.name));
  while (pool.npcs.filter(n => !n.retired).length < targetPool && pool.npcs.length < targetPool && pool.npcs.length < 90) {
    const idx = pool.npcs.length;
    const g: 'male' | 'female' = idx % 2 === 0 ? 'male' : 'female';
    const candName = pickDistinctRuralName(g, usedNames, idx);
    usedNames.add(candName);
    pool.npcs.push(generateCaretakerNpc(`caretaker_${idx + 1}`, g, candName, dayKey, '', economy.positiveTraitChance, economy.rateMultiplier));
    dirty = true;
  }

  let activeCount = pool.npcs.filter(n => !n.retired).length;
  if (activeCount < targetPool) {
    for (let i = 0; i < pool.npcs.length && activeCount < targetPool; i++) {
      if (pool.npcs[i].retired && !pool.npcs[i].id.startsWith('sub_')) {
        const rolled = rollDailyTraitsAndRates(pool.npcs[i].id, dayKey, '', economy.positiveTraitChance, economy.rateMultiplier);
        pool.npcs[i] = { ...pool.npcs[i], retired: false, dailyKey: dayKey, ...rolled };
        activeCount += 1;
        dirty = true;
      }
    }
    while (activeCount < targetPool && pool.npcs.length < 90) {
      const idx = pool.npcs.length;
      const g: 'male' | 'female' = idx % 2 === 0 ? 'male' : 'female';
      const candName = pickDistinctRuralName(g, usedNames, idx);
      usedNames.add(candName);
      pool.npcs.push(generateCaretakerNpc(`caretaker_${idx + 1}`, g, candName, dayKey, '', economy.positiveTraitChance, economy.rateMultiplier));
      activeCount += 1;
      dirty = true;
    }
  } else if (activeCount > targetPool) {
    for (let i = pool.npcs.length - 1; i >= 0 && activeCount > targetPool; i--) {
      if (!pool.npcs[i].retired && !pool.npcs[i].contract) {
        pool.npcs[i] = { ...pool.npcs[i], retired: true };
        activeCount -= 1;
        dirty = true;
      }
    }
  }

  if (pool.lastDailyRollKey !== dayKey || economyTierChanged) {
    pool.lastDailyRollKey = dayKey;
    pool.lastEconomyTier = economy.tier;
    dirty = true;
  }

  if (dirty) {
    await savePool(docId, tenantId || null, pool);
  }
  return { ...pool, economy };
}

export async function syncPlayerActiveCaretaker(params: {
  studentId: string;
  tenantId?: string | null;
  nowMs?: number;
  runOfflineCare?: boolean;
}): Promise<{ caretaker: RanchCaretakerNpc | null; autoRenewMsg?: string }> {
  const { studentId, tenantId, runOfflineCare = true } = params;
  const nowMs = params.nowMs ?? getRealUtcMs();
  if (!studentId) return { caretaker: null };

  const docId = tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(tenantId, nowMs);

  const msgs: string[] = [...(pool.pendingNotices?.[studentId] || [])];
  if (msgs.length > 0 && pool.pendingNotices) {
    delete pool.pendingNotices[studentId];
    await savePool(docId, tenantId || null, pool);
  }

  const idx = pool.npcs.findIndex(n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(studentId));
  if (idx < 0) return { caretaker: null, autoRenewMsg: msgs.join(' ') || undefined };

  let npc = pool.npcs[idx];
  let contract = npc.contract!;
  const startsFuture = Boolean(contract.startsDayKey && dayKey < contract.startsDayKey);

  if (!startsFuture && contract.mode === 'daily_recurring' && contract.lastChargedDayKey !== dayKey) {
    const activePricingNpc = npc.medicalLeave?.substituteNpc || npc;
    const cost = activePricingNpc.dailyRate;
    const { data: uRow } = await supabase.from('users').select('coins').eq('id', studentId).maybeSingle();
    const curCoins = Number(uRow?.coins || 0);
    if (curCoins >= cost) {
      await supabase.from('users').update({ coins: curCoins - cost }).eq('id', studentId);
      contract = { ...contract, lastChargedDayKey: dayKey, paidCoins: contract.paidCoins + cost };
      npc = { ...npc, contract };
      pool.npcs[idx] = npc;
      await savePool(docId, tenantId || null, pool);
      msgs.push(`📰 Renovação diária (${activePricingNpc.name}): -${cost} moedas para o expediente de hoje.`);
      recordRanchHistoryEvent(studentId, tenantId || null, {
        category: 'caretaker',
        severity: 'info',
        text: `Diária de ${activePricingNpc.name} renovada automaticamente (-${cost} moedas).`,
      }).catch(() => {});
    } else {
      pool.npcs[idx] = { ...npc, contract: null, medicalLeave: null };
      await savePool(docId, tenantId || null, pool);
      const outMsg = `⚠️ Sem moedas suficientes (${cost}m) para manter a diária recorrente de ${activePricingNpc.name} hoje — contrato encerrado.`;
      msgs.push(outMsg);
      recordRanchHistoryEvent(studentId, tenantId || null, {
        category: 'caretaker',
        severity: 'warning',
        text: `Contrato de ${activePricingNpc.name} encerrado por falta de moedas (precisava de ${cost}m).`,
      }).catch(() => {});
      if (tenantId) {
        import('./mailbox').then(({ sendMailboxMessage }) => {
          sendMailboxMessage({
            tenantId,
            senderType: 'admin',
            senderName: 'Diário Rural (Classificados)',
            targetType: 'user',
            targetValue: studentId,
            title: `📰 Contrato de ${activePricingNpc.name} encerrado por falta de moedas`,
            body:
              `Olá! Tentamos renovar hoje a diária recorrente do(a) cuidador(a) ${activePricingNpc.name}, que custa ${cost} moedas.\n\n` +
              `• Motivo: Seu saldo atual era de ${curCoins} moedas (faltaram ${cost - curCoins} moedas).\n` +
              `• Situação atual: ${activePricingNpc.name} encerrou o expediente e voltou para os Classificados. Sem cuidador, você precisará alimentar e dar água aos animais e colher a horta por conta própria até contratar outro(a)!`,
            dedupeKey: `caretaker_no_coins_${studentId}_${dayKey}`,
          }).catch(() => {});
        }).catch(() => {});
      }
      return { caretaker: null, autoRenewMsg: msgs.join(' ') };
    }
  }

  if (runOfflineCare && !startsFuture) {
    const sim = await simulateOfflineCaretakerCare({
      studentId,
      tenantId: tenantId || null,
      caretaker: npc,
      nowMs,
    });
    if (sim.updatedCaretaker) npc = sim.updatedCaretaker;
    if (sim.summary.length > 0) {
      msgs.push(...sim.summary);
      recordRanchHistoryEvent(studentId, tenantId || null, {
        category: 'caretaker',
        severity: 'info',
        text: sim.summary.join(' · '),
      }).catch(() => {});
    }
  }

  return { caretaker: npc, autoRenewMsg: msgs.join(' ') || undefined };
}

/**
 * Executa o cuidado autônomo do cuidador enquanto o jogador esteve ausente/offline:
 * abastece cocho (Estoque/mochila), bebedouro (Bomba d'água instalada ou Loja Oficial + entrega),
 * rega horta e mantém necessidades dos bichos conforme os traços do cuidador.
 */
export async function simulateOfflineCaretakerCare(params: {
  studentId: string;
  tenantId: string | null;
  caretaker: RanchCaretakerNpc;
  nowMs?: number;
}): Promise<{ updatedCaretaker: RanchCaretakerNpc; summary: string[] }> {
  const { studentId, tenantId } = params;
  let caretaker = params.caretaker;
  const nowMs = params.nowMs ?? getRealUtcMs();
  const contract = caretaker.contract;
  if (!contract || isContractExpired(contract, nowMs)) {
    return { updatedCaretaker: caretaker, summary: [] };
  }
  if (contract.startsDayKey && getBrasiliaDayKey(nowMs) < contract.startsDayKey) {
    return { updatedCaretaker: caretaker, summary: [] };
  }

  const lastSyncMs = Date.parse(contract.lastCareSyncAt || contract.hiredAt || '');
  const safeLastMs = Number.isFinite(lastSyncMs) && lastSyncMs <= nowMs ? lastSyncMs : nowMs;
  const elapsedHours = Math.max(0, (nowMs - safeLastMs) / 3600000);
  if (elapsedHours < 0.15) {
    return { updatedCaretaker: caretaker, summary: [] };
  }

  const docId = tenantId || 'global';
  const nowIso = new Date(nowMs).toISOString();
  const cSt = getCaretakerWorkStatus(caretaker, nowMs);
  const awakeSinceLast = computeAwakeHoursBetween(new Date(safeLastMs).toISOString(), nowMs);
  if (!cSt.onDuty && awakeSinceLast < 0.2) {
    // Durante a madrugada/noite fora do expediente do cuidador e com bichos dormindo, não mexe nos cochos nem cobra água!
    return { updatedCaretaker: caretaker, summary: [] };
  }
  const working = resolveWorkingCaretakerNpc(caretaker) || caretaker;
  const summary: string[] = [];

  // Confiabilidade baseada nos traços do cuidador
  let reliability = 0.78;
  if (cSt.hasPositiveMajority) reliability += 0.16;
  if (working.traits.includes('dedicado')) reliability += 0.12;
  if (working.traits.includes('caprichoso')) reliability += 0.08;
  if (working.traits.includes('preguicoso')) reliability -= 0.24;
  if (working.traits.includes('esquecido')) reliability -= 0.2;
  if (working.traits.includes('enrolado')) reliability -= 0.14;
  reliability = Math.max(0.28, Math.min(1, reliability));

  try {
    const [pets, ranchRow, ranchItems, farmState, weatherRes] = await Promise.all([
      fetchPets(studentId),
      fetchRanch(studentId),
      fetchRanchItems(studentId),
      loadRanchFarmState(studentId),
      loadOrSyncTenantWeather(tenantId).catch(() => null),
    ]);

    const curSeason = getCurrentSeasonInfo(getBrasiliaAsLocalDate(nowMs));
    const curWeatherDesc = weatherRes ? describeWeather(weatherRes, curSeason, nowMs) : null;
    const ranchPets = pets.filter(p => !p.equipped && p.state === 'ranch');
    const hasFood = ranchItems.some(r => r.kind === 'food_trough' && (r.level || 1) > 0);
    const hasWater = ranchItems.some(r => r.kind === 'water_trough' && (r.level || 1) > 0);
    const hasWaterPump = ranchItems.some(r => r.kind === 'water_pump' && (r.level || 1) > 0);
    const hasHorta = ranchItems.some(r => r.kind === 'horta_plot' && (r.level || 1) > 0);
    const hasStock = ranchItems.some(r => r.kind === 'harvest_stock' && (r.level || 1) > 0);
    const hasCompost = ranchItems.some(r => r.kind === 'composter' && (r.level || 1) > 0);
    const hortaLvl = ranchItems.filter(r => r.kind === 'horta_plot').reduce((m, r) => Math.max(m, r.level), 0);
    const hortaSlotsCount = hortaLvl >= 3 ? 12 : hortaLvl === 2 ? 8 : hortaLvl === 1 ? 4 : 0;

    // Chance rara de acidente/mordida OU doença por chuva forte durante trabalho offline
    if (!caretaker.medicalLeave && elapsedHours >= 4) {
      if (ranchPets.length > 0 && cSt.biteRiskMult > 1.1) {
        const offlineBiteProb = Math.min(0.14, 0.02 * cSt.biteRiskMult * Math.min(3, elapsedHours / 8));
        if (Math.random() < offlineBiteProb) {
          const victimPet = ranchPets[Math.floor(Math.random() * ranchPets.length)];
          const acc = await reportCaretakerBiteAccident({
            tenantId,
            studentId,
            animalName: victimPet.name || victimPet.species_name || 'animal',
            nowMs,
          });
          if (acc.caretaker) caretaker = acc.caretaker;
          if (acc.message) summary.push(acc.message);
        }
      } else if (elapsedHours >= 10 && (weatherRes?.condition === 'storm' || weatherRes?.condition === 'rain') && Math.random() < 0.04) {
        const ill = await reportCaretakerIllnessLeave({
          tenantId,
          studentId,
          reason: 'Pegou uma gripe forte trabalhando na chuva e no vento do rancho',
          nowMs,
        });
        if (ill.caretaker) caretaker = ill.caretaker;
        if (ill.message) summary.push(ill.message);
      }
    }

    const activeWorker = resolveWorkingCaretakerNpc(caretaker) || working;
    let nextFarm = { ...farmState };
    let farmDirty = false;
    const fLevel = farmingSkillFromXp(nextFarm.farmingXp).level;

    // 0) Colheita autônoma das plantações prontas (evita perder safras offline e alimenta o Armazém/Estoque!)
    if (hasHorta && hortaSlotsCount > 0) {
      const harvestedItemsSummary: string[] = [];
      const nextSlots = [...(nextFarm.slots || [])];
      let curStock = [...(nextFarm.harvestStock || [])];
      let xpAdd = 0;
      let spoiledNow = 0;

      for (let i = 0; i < Math.min(hortaSlotsCount, nextSlots.length); i++) {
        const s = nextSlots[i];
        if (!s || s.state !== 'planted') continue;
        const effSlot = curWeatherDesc?.autoWaters ? { ...s, watered: true } : s;
        const prog = computeCropProgress(effSlot, fLevel, nowMs, curSeason.growthMult, curWeatherDesc?.growthMult ?? 1);

        if (prog.isSpoiled) {
          spoiledNow += 1;
          nextSlots[i] = {
            index: s.index,
            state: 'tilled',
            soilQuality: Math.max(0.75, Number((s.soilQuality || 1).toFixed(2))),
            watered: false,
            fertilized: false,
          };
          farmDirty = true;
          continue;
        }

        const shouldHarvest = prog.isSpoiling || prog.isMature || (prog.canHarvest && (reliability >= 0.7 || Math.random() < reliability));
        if (prog.canHarvest && shouldHarvest) {
          const harv = await harvestCropSlotToStock({
            state: { ...nextFarm, harvestStock: curStock },
            slot: effSlot,
            farmingLevel: fLevel,
            progress: prog,
          });
          if (!harv.error && harv.quantity > 0) {
            if (hasStock) {
              curStock = harv.nextStock;
            } else {
              const entry = harv.nextStock.find(e => e.itemId === s.itemId || e.itemTitle === harv.itemTitle) || harv.nextStock[harv.nextStock.length - 1];
              if (entry) await withdrawStockToInventory({ studentId, tenantId, entry, qty: harv.quantity });
            }
            const isTree = s.plantVisualType === 'tree';
            const postSlot: CropPlotSlot = isTree
              ? {
                  ...s,
                  state: 'planted',
                  treeEstablished: true,
                  plantedAt: nowIso,
                  watered: Boolean(curWeatherDesc?.autoWaters),
                  wateredAt: undefined,
                  fertilized: false,
                  soilQuality: Number(Math.max(0.75, Math.min(0.85, (s.soilQuality || 1) - 0.3)).toFixed(2)),
                }
              : {
                  index: s.index,
                  state: 'raw',
                  soilQuality: 0.9,
                  watered: false,
                  fertilized: false,
                };
            nextSlots[i] = postSlot;
            xpAdd += 20;
            farmDirty = true;
            harvestedItemsSummary.push(`${harv.quantity}x ${harv.itemTitle}`);
          }
        }
      }

      if (harvestedItemsSummary.length > 0 || spoiledNow > 0) {
        nextFarm = {
          ...nextFarm,
          slots: nextSlots,
          harvestStock: curStock,
          farmingXp: (nextFarm.farmingXp || 0) + xpAdd,
          spoiledCount: (nextFarm.spoiledCount || 0) + (hasCompost ? spoiledNow : 0),
        };
      }
      if (spoiledNow > 0) {
        summary.push(
          `🧹 ${activeWorker.name} limpou ${spoiledNow} planta(s) apodrecida(s) da horta${hasCompost ? ' e levou para a Composteira' : ''}.`
        );
      }
      if (harvestedItemsSummary.length > 0) {
        summary.push(
          `🧺 ${activeWorker.name} colheu ${harvestedItemsSummary.join(', ')} e guardou no ${hasStock ? 'Armazém (Estoque)' : 'sua Mochila'} antes que estragasse!`
        );
      }
    }

    let curFood = computeLiveFoodLevel(nextFarm.foodLevel, nextFarm.foodUpdatedAt, ranchPets.length, nowMs);

    // -1) Se o jogador deixou a porteira aberta, o cuidador recolhe os animais e tranca a porteira!
    if (nextFarm.gateOpen) {
      nextFarm = { ...nextFarm, gateOpen: false, gateUpdatedAt: nowIso };
      farmDirty = true;
      summary.push(`🚪 ${activeWorker.name} encontrou a porteira aberta, recolheu ${ranchPets.length === 1 ? 'o animal' : 'os animais'} para o cercado e fechou a porteira para evitar fugas!`);
    }

    // 1) Reposição de comida no cocho (usa Estoque de colheita — inclusive o que o cuidador acabou de colher — ou mochila)
    if (hasFood && (curFood < 52 + cSt.needThresholdBonus * 0.5 || (elapsedHours >= 6 && curFood < 72))) {
      const actsToday = reliability >= 0.48 || curFood < 20;
      if (actsToday) {
        const neededUnits = Math.min(2, Math.max(1, Math.ceil((90 - curFood) / 36)));
        let usedUnits = 0;
        const usedNames: string[] = [];
        const nextStock = [...(nextFarm.harvestStock || [])];
        while (usedUnits < neededUnits && nextStock.length > 0) {
          usedNames.push(nextStock[0].itemTitle);
          nextStock[0] = { ...nextStock[0], quantity: nextStock[0].quantity - 1 };
          if (nextStock[0].quantity <= 0) nextStock.shift();
          usedUnits += 1;
        }
        if (usedUnits < neededUnits) {
          const { data: invRows } = await supabase.from('user_items').select('*').eq('student_id', studentId);
          const itemIds = Array.from(new Set((invRows || []).map((r: any) => r.item_id).filter(Boolean)));
          if (itemIds.length > 0) {
            const { data: stRows } = await supabase.from('store_items').select('id, title, data').in('id', itemIds);
            const feedSet = new Set(
              (stRows || [])
                .filter((s: any) => s.data?.gameEffect === 'pet_feed' || s.data?.consumableAnimPreset === 'eat_food')
                .map((s: any) => String(s.id))
            );
            for (const row of (invRows || [])) {
              if (usedUnits >= neededUnits) break;
              if (!feedSet.has(String(row.item_id)) || row.data?.gameEffect === 'ranch_seed') continue;
              const q = Number(row.data?.quantity) || 1;
              const take = Math.min(q, neededUnits - usedUnits);
              const matchedTitle = (stRows || []).find((s: any) => String(s.id) === String(row.item_id))?.title || 'ração';
              usedNames.push(matchedTitle);
              if (q - take <= 0) await supabase.from('user_items').delete().eq('id', row.id);
              else await supabase.from('user_items').update({ data: { ...row.data, quantity: q - take } }).eq('id', row.id);
              usedUnits += take;
            }
          }
        }
        if (usedUnits > 0) {
          curFood = Math.min(100, curFood + usedUnits * 38);
          nextFarm = { ...nextFarm, harvestStock: nextStock, foodLevel: curFood, foodUpdatedAt: nowIso };
          farmDirty = true;
          summary.push(`🍽️ ${activeWorker.name} abasteceu o cocho de comida usando ${usedUnits}x (${Array.from(new Set(usedNames)).join(', ')}) e deixou em ${Math.round(curFood)}%.`);
        } else if (curFood <= 10) {
          const warnMsg = `⚠️ ${activeWorker.name} tentou repor a comida dos bichos enquanto você esteve fora, mas o Armazém (Estoque) e a sua mochila estão sem alimentos!`;
          summary.push(warnMsg);
          if (tenantId) {
            const dayKey = getBrasiliaDayKey(nowMs);
            import('./mailbox').then(({ sendMailboxMessage }) => {
              sendMailboxMessage({
                tenantId,
                senderType: 'admin',
                senderName: `${activeWorker.name} (Cuidador do Rancho)`,
                targetType: 'user',
                targetValue: studentId,
                title: `🥣 ${activeWorker.name}: Acabou a comida no Armazém e na Mochila!`,
                body:
                  `Olá! Aqui é ${activeWorker.name}, seu(sua) cuidador(a).\n\n` +
                  `Fui encher o cocho dos seus animais hoje, mas percebi que o Armazém de Colheitas e a sua Mochila estão vazios, sem nenhum alimento disponível.\n\n` +
                  `• Como resolver: compre ração/alimentos na Loja Oficial ou colha algo na sua Horta para que eu possa continuar alimentando os bichos!`,
                dedupeKey: `caretaker_no_food_${studentId}_${dayKey}`,
              }).catch(() => {});
            }).catch(() => {});
          }
        }
      }
    }

    // 2) Reposição de água no bebedouro (Bomba d'Água instalada ou Loja Oficial + entrega)
    let curWater = 100;
    if (ranchRow) {
      const awakeHrs = computeAwakeHoursBetween(ranchRow.water_updated_at, nowMs);
      const rate = ranchPets.length > 0 ? (100 / 28) * Math.max(0.5, Math.min(2.5, ranchPets.length * 0.65)) : 0;
      curWater = Math.max(0, Math.min(100, (Number(ranchRow.water_level) ?? 100) - rate * awakeHrs));
    }
    if (hasWater && (curWater < (hasWaterPump ? 55 + cSt.needThresholdBonus * 0.5 : 15))) {
      if (hasWaterPump) {
        curWater = 100;
        await upsertRanch(studentId, tenantId, { water_level: 100, water_updated_at: nowIso });
        summary.push(`🚰 ${activeWorker.name} encheu o bebedouro usando a Bomba d'Água do rancho enquanto você esteve fora.`);
      } else {
        let storeWaterPrice = 35;
        try {
          const { data: cat } = tenantId
            ? await supabase.from('store_items').select('title, price, data').eq('tenant_id', tenantId)
            : await supabase.from('store_items').select('title, price, data');
          const wRow = (cat || []).find((r: any) => {
            const d = r.data || {};
            const nm = `${r.title || ''} ${d.title || ''}`;
            if (d.ranchKind === 'water_pump' || /bomba/i.test(nm)) return false;
            return d.ranchKind === 'water_refill' || /\b(água|agua|balde d'água|galão)\b/i.test(nm);
          });
          if (wRow) {
            const wp = Number((wRow as any).price ?? (wRow as any).data?.price ?? (wRow as any).data?.cost ?? 0);
            if (wp > 0) storeWaterPrice = wp;
          }
        } catch { /* noop */ }
        const totalCost = Math.max(10, storeWaterPrice) + 15;
        const { data: uRow } = await supabase.from('users').select('coins').eq('id', studentId).maybeSingle();
        const curCoins = Number(uRow?.coins || 0);
        if (curCoins >= totalCost) {
          await supabase.from('users').update({ coins: curCoins - totalCost }).eq('id', studentId);
          curWater = 100;
          await upsertRanch(studentId, tenantId, { water_level: 100, water_updated_at: nowIso });
          summary.push(`💧 ${activeWorker.name} trouxe água da Loja Oficial (-${totalCost}m) para não deixar os bichos sem água!`);
        } else {
          summary.push(`⚠️ Bebedouro secou enquanto você esteve fora e faltaram ${totalCost}m para ${activeWorker.name} buscar água!`);
          if (tenantId) {
            const dayKey = getBrasiliaDayKey(nowMs);
            import('./mailbox').then(({ sendMailboxMessage }) => {
              sendMailboxMessage({
                tenantId,
                senderType: 'admin',
                senderName: `${activeWorker.name} (Cuidador do Rancho)`,
                targetType: 'user',
                targetValue: studentId,
                title: `💧 ${activeWorker.name}: O Bebedouro secou e faltaram moedas para buscar água!`,
                body:
                  `Olá! Aqui é ${activeWorker.name}, seu(sua) cuidador(a).\n\n` +
                  `O bebedouro do seu Rancho ficou vazio e você ainda não tem uma Bomba d'Água instalada. Tentei comprar água na Loja Oficial (${storeWaterPrice}m + 15m de entrega = ${totalCost} moedas), mas seu saldo atual era de ${curCoins} moedas.\n\n` +
                  `• Dica: instale uma Bomba d'Água (Loja → Rancho) para bombear água diretamente no rancho sempre que precisar!`,
                dedupeKey: `caretaker_no_water_${studentId}_${dayKey}`,
              }).catch(() => {});
            }).catch(() => {});
          }
        }
      }
    }

    // 3) Rega de plantações na Horta
    if (hasHorta && hortaSlotsCount > 0) {
      let wateredCount = 0;
      const nextSlots = (nextFarm.slots || []).map((s, idx) => {
        if (idx < hortaSlotsCount && s.state === 'planted' && !s.watered && Math.random() < reliability) {
          wateredCount += 1;
          return { ...s, watered: true, wateredAt: nowIso };
        }
        return s;
      });
      if (wateredCount > 0) {
        nextFarm = { ...nextFarm, slots: nextSlots };
        farmDirty = true;
        summary.push(`🌱 ${activeWorker.name} regou ${wateredCount} canteiro(s) da sua Horta!`);
      }
    }

    // 4) Cuidado direto dos animais (fome, sede, carinho, higiene e órfãos)
    let caredPets = 0;
    let foodUsedForPets = 0;
    let waterUsedForPets = 0;
    for (const pet of ranchPets) {
      const life = computePetLifeState(pet, nowMs);
      const activeMom = life.isDependentBaby ? getActiveMotherForBaby(pet, pets, nowMs) : null;
      const isOrphan = life.isDependentBaby && !activeMom;
      if (life.isDependentBaby && !isOrphan) continue;

      const c = computePet(pet, nowMs);
      const floor = cSt.hasPositiveMajority ? 78 : Math.round(45 + reliability * 25);
      const skipThisPet = !cSt.hasPositiveMajority && Math.random() > reliability;
      if (skipThisPet) continue;

      let nextH = c.hunger;
      let nextT = c.thirst;
      let nextI = c.interaction;
      let changed = false;

      if (c.hunger < floor && (isOrphan || (hasFood && curFood > 1) || (nextFarm.harvestStock || []).length > 0)) {
        if (!isOrphan && (!hasFood || curFood <= 1) && (nextFarm.harvestStock || []).length > 0) {
          const stk = [...nextFarm.harvestStock];
          stk[0] = { ...stk[0], quantity: stk[0].quantity - 1 };
          if (stk[0].quantity <= 0) stk.shift();
          nextFarm = { ...nextFarm, harvestStock: stk };
          farmDirty = true;
        } else if (!isOrphan) {
          foodUsedForPets += 1.5;
        }
        nextH = Math.min(100, Math.max(c.hunger, floor + (cSt.hasPositiveMajority ? 8 : 0)));
        changed = true;
      }
      if (c.thirst < floor && (isOrphan || (hasWater && curWater > 1))) {
        nextT = Math.min(100, Math.max(c.thirst, floor + (cSt.hasPositiveMajority ? 8 : 0)));
        if (!isOrphan) waterUsedForPets += 1.5;
        changed = true;
      }
      if (c.interaction < floor) {
        nextI = Math.min(100, Math.max(c.interaction, floor));
        changed = true;
      }

      if (changed) {
        caredPets += 1;
        const nextStats = {
          ...(pet.stats || {}),
          hygiene: Math.max((pet.stats as any)?.hygiene ?? 90, cSt.hasPositiveMajority ? 82 : 65),
          stress: Math.max(0, ((pet.stats as any)?.stress ?? 0) - 25),
        };
        const updatedPet = withHistory(
          {
            ...pet,
            hunger: nextH,
            thirst: nextT,
            interaction: nextI,
            hunger_updated_at: nowIso,
            thirst_updated_at: nowIso,
            interaction_updated_at: nowIso,
            stats: nextStats,
          },
          'record',
          `${activeWorker.name} cuidou durante sua ausência.`
        );
        await savePet(updatedPet).catch(() => {});
      }
    }

    if (foodUsedForPets > 0) {
      nextFarm = { ...nextFarm, foodLevel: Math.max(0, curFood - foodUsedForPets), foodUpdatedAt: nowIso };
      farmDirty = true;
    }
    if (waterUsedForPets > 0 && ranchRow) {
      await upsertRanch(studentId, tenantId, { water_level: Math.max(0, curWater - waterUsedForPets), water_updated_at: nowIso });
    }
    if (farmDirty) {
      await saveRanchFarmState(studentId, tenantId, nextFarm);
    }
    if (caredPets > 0) {
      summary.push(`🐾 ${activeWorker.name} cuidou de ${caredPets} animal(is) enquanto você esteve fora!`);
    }

    // Salva carimbo lastCareSyncAt atualizado
    const poolAfter = await loadTenantCaretakersPool(tenantId, nowMs);
    const pIdx = poolAfter.npcs.findIndex(n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(studentId));
    if (pIdx >= 0 && poolAfter.npcs[pIdx].contract) {
      poolAfter.npcs[pIdx] = {
        ...poolAfter.npcs[pIdx],
        contract: { ...poolAfter.npcs[pIdx].contract!, lastCareSyncAt: nowIso },
      };
      caretaker = poolAfter.npcs[pIdx];
      await savePool(docId, tenantId, poolAfter);
    }
  } catch {
    /* noop */
  }

  return { updatedCaretaker: caretaker, summary };
}

/** Leitura somente-visualização do cuidador ativo de outro dono (para visitantes em tempo real, sem debitar moedas). */
export async function fetchOwnerActiveCaretaker(params: {
  studentId: string;
  tenantId?: string | null;
  nowMs?: number;
}): Promise<RanchCaretakerNpc | null> {
  const { studentId, tenantId } = params;
  const nowMs = params.nowMs ?? getRealUtcMs();
  if (!studentId) return null;
  const docId = tenantId || 'global';
  try {
    const { data } = await supabase
      .from('system_collections')
      .select('data')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', docId)
      .maybeSingle();
    const list: RanchCaretakerNpc[] = Array.isArray((data as any)?.data?.npcs) ? (data as any).data.npcs : [];
    const npc = list.find(
      n => !n.retired && n.contract && !isContractExpired(n.contract, nowMs) && String(n.contract.hiredByUserId) === String(studentId)
    );
    return npc || null;
  } catch {
    return null;
  }
}

const AI_PERSONALITY_STYLE_HINT: Record<CaretakerPersonalityKind, string> = {
  culto: 'Português culto, educado e profissional focado em manejo rural, nutrição animal, horta e organização (NUNCA mencione vocabulário, gramática ou modo de falar).',
  simples: 'Português simples da roça com sotaque caipira autêntico, gírias rurais e alguns erros naturais de escrita/concordância (ex.: "nóis", "tô", "bichim", "num", "isqueço"), mas fácil de ler.',
  alegre: 'Muito alegre, caloroso(a), empolgado(a) com o campo e com os animais, usando pontos de exclamação e entusiasmo genuíno.',
  recatado: 'Tímido(a), discreto(a), educado(a) e econômico(a) nas palavras, preferindo trabalhar em silêncio e sem alarde.',
  piadista: 'Divertido(a), bem-humorado(a), faz piadas e trocadilhos leves de fazenda enquanto fala dos próprios defeitos e qualidades.',
  resmungao: 'Direto(a), rabugento(a), sem papas na língua e impaciente com enrolação, assumindo suas manias sem tentar agradar.',
};

const aiAttemptedToday = new Set<string>();

/**
 * Usa a IA interna (Groq) como opção complementar para diversificar parte dos perfis dos cuidadores
 * (especialmente quando o universo de candidatos cresce ou nos classificados do dia), mantendo alguns
 * perfis clássicos cadastrados intactos e persistindo o resultado no pool do tenant por dia.
 */
async function enrichCaretakerOffersWithAI(params: {
  offers: RanchCaretakerNpc[];
  pool: PoolDoc;
  docId: string;
  tenantId: string | null;
  dayKey: string;
}): Promise<RanchCaretakerNpc[]> {
  const { offers, pool, docId, tenantId, dayKey } = params;
  if (offers.length === 0) return offers;

  // Mantém cuidadores clássicos cadastrados (ex.: o primeiro perfil clássico do dia) intactos para agilidade e consistência;
  // aciona a IA para diversificar os demais candidatos do dia e principalmente novos perfis quando o universo crescer (> 8).
  const toEnrich = offers.filter((npc, idx) => {
    if (npc.contract || npc.retired) return false;
    if (npc.aiProfileDayKey === dayKey) return false;
    const matchNum = npc.id.match(/^caretaker_(\d+)$/);
    const numId = matchNum ? parseInt(matchNum[1], 10) : 999;
    const isClassicRegistered = numId >= 1 && numId <= 8;
    if (isClassicRegistered && idx === 0 && offers.length > 1) return false;
    const attemptKey = `${docId}_${dayKey}_${npc.id}`;
    if (aiAttemptedToday.has(attemptKey)) return false;
    return true;
  });

  if (toEnrich.length === 0) return offers;

  const cfg = await getGrokConfig();
  if (!cfg?.apiKey) return offers;

  toEnrich.forEach(n => aiAttemptedToday.add(`${docId}_${dayKey}_${n.id}`));

  const existingNames = new Set(pool.npcs.map(n => n.name));
  const payload = toEnrich.map(npc => {
    const pers = npc.personality || pickCaretakerPersonality(npc.id);
    const hasGenericSuffix = /\sR\.\s*#\d+$/.test(npc.name);
    return {
      id: npc.id,
      nomeAtual: npc.name,
      precisaNovoNomeRural: hasGenericSuffix,
      genero: npc.gender === 'female' ? 'feminino' : 'masculino',
      personalidade: pers,
      guiaDeEstilo: AI_PERSONALITY_STYLE_HINT[pers],
      tracos: (npc.traits || []).map(tid => ({
        nome: CARETAKER_TRAITS[tid]?.label || tid,
        efeitoReal: CARETAKER_TRAITS[tid]?.description || tid,
        positivo: Boolean(CARETAKER_TRAITS[tid]?.positive),
      })),
    };
  });

  const sysPrompt =
    'Você cria anúncios de emprego realistas em 1ª pessoa para um jornal rural educativo brasileiro (treino de RH para estudantes em ambiente escolar familiar tradicional). ' +
    'Escreva cada carta como um cidadão real diferente, com história de vida única no campo (costumes, experiências anteriores, manias), ' +
    'seguindo exatamente a personalidade e revelando (com sinceridade, humor ou tentativa sutil de disfarce) TODOS os traços positivos e negativos informados. ' +
    'REGRA DE GÊNERO: Respeite 100% o sexo biológico informado (masculino ou feminino) em TODA a fala e concordância em 1ª pessoa — mulher usa apenas termos femininos ("estabanada", "atrasada", "quietinha", "sozinha", "velha", "animada", "toda") e homem usa apenas termos masculinos ("trombadão", "atrasado", "quietinho", "sozinho", "velho", "animado", "todo"), sem ambiguidade de gênero ou temas afetivos/sexuais. ' +
    'PROIBIDO repetir aberturas ou clichês entre candidatos. PROIBIDO usar a palavra "grátis". ' +
    'Para o perfil "culto", fale apenas de manejo rural, animais e horta em português formal, SEM elogiar o próprio vocabulário. ' +
    'Responda APENAS com um array JSON válido no formato [{"id":"...","bio":"...","name":"opcional"}].';

  const userPrompt =
    `Crie cartas de apresentação curtas (3 a 4 frases naturais, 40 a 75 palavras) em 1ª pessoa para os candidatos abaixo. ` +
    `Só preencha "name" com um nome rural brasileiro criativo (diferente de ${Array.from(existingNames).slice(0, 24).join(', ')}) quando "precisaNovoNomeRural" for true.\n` +
    JSON.stringify(payload);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5800);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || 'qwen/qwen3.8-27b',
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.88,
        max_tokens: 1400,
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return offers;

    const json = await res.json();
    let raw = String(json?.choices?.[0]?.message?.content || '').trim();
    raw = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) raw = fence[1].trim();
    const arrMatch = raw.match(/\[[\s\S]*\]/);
    if (!arrMatch) return offers;

    const parsed = JSON.parse(arrMatch[0]);
    if (!Array.isArray(parsed)) return offers;

    const byId = new Map<string, { bio?: string; name?: string }>();
    for (const item of parsed) {
      if (item && typeof item.id === 'string') {
        byId.set(item.id, item);
      }
    }

    let updatedAny = false;
    const enrichedOffers = offers.map(o => {
      const gen = byId.get(o.id);
      if (!gen || typeof gen.bio !== 'string') return o;
      const cleanBio = gen.bio.replace(/^["“]+|["”]+$/g, '').replace(/\bgr[aá]tis\b/gi, 'sem custo adicional').trim();
      if (cleanBio.length < 28) return o;
      let nextName = o.name;
      if (/\sR\.\s*#\d+$/.test(o.name) && typeof gen.name === 'string') {
        const candName = gen.name.trim().slice(0, 32);
        if (candName.length >= 4 && !existingNames.has(candName)) {
          existingNames.add(candName);
          nextName = candName;
        }
      }
      const nextNpc: RanchCaretakerNpc = {
        ...o,
        name: nextName,
        bio: cleanBio,
        aiProfileDayKey: dayKey,
      };
      const poolIdx = pool.npcs.findIndex(p => p.id === o.id);
      if (poolIdx >= 0 && !pool.npcs[poolIdx].contract) {
        pool.npcs[poolIdx] = nextNpc;
        updatedAny = true;
      }
      return nextNpc;
    });

    if (updatedAny) {
      await savePool(docId, tenantId, pool);
    }
    return enrichedOffers;
  } catch {
    clearTimeout(timer);
    return offers;
  }
}

export async function fetchDailyNewspaperClassifieds(params: {
  studentId: string;
  tenantId?: string | null;
  nowMs?: number;
}): Promise<{ offers: RanchCaretakerNpc[]; totalAvailable: number; totalPool: number; economy: TenantEconomyHealth }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const dayKey = getBrasiliaDayKey(nowMs);
  const docId = params.tenantId || 'global';
  const economy = await computeTenantEconomyHealth(params.tenantId);
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs, economy);
  const activePool = pool.npcs.filter(n => !n.retired);
  const available = activePool.filter(n => !n.contract);
  const limit = Math.max(1, economy.dailyOffersLimit || 3);

  if (available.length <= limit) {
    const offersWithAi = await enrichCaretakerOffersWithAI({
      offers: available,
      pool,
      docId,
      tenantId: params.tenantId || null,
      dayKey,
    });
    return { offers: offersWithAi, totalAvailable: available.length, totalPool: activePool.length, economy };
  }

  const userSeed = hashSeed(`${params.studentId}_${dayKey}_news`);
  const candidates = available.map((npc, idx) => ({
    npc,
    tie: seededRand(userSeed, idx + 1 + hashSeed(npc.id)),
  }));

  // Seleção gulosa diversa: evita repetir traços e personalidades entre os candidatos exibidos no jornal do dia
  const chosen: RanchCaretakerNpc[] = [];
  const usedTraits = new Set<CaretakerTraitId>();
  const usedPers = new Set<CaretakerPersonalityKind>();
  const remaining = [...candidates];

  while (chosen.length < limit && remaining.length > 0) {
    remaining.sort((a, b) => {
      const aTraitOverlap = (a.npc.traits || []).filter(t => usedTraits.has(t)).length;
      const bTraitOverlap = (b.npc.traits || []).filter(t => usedTraits.has(t)).length;
      const aPersDup = usedPers.has(a.npc.personality || pickCaretakerPersonality(a.npc.id)) ? 1 : 0;
      const bPersDup = usedPers.has(b.npc.personality || pickCaretakerPersonality(b.npc.id)) ? 1 : 0;
      const scoreA = aTraitOverlap * 10 + aPersDup * 6 + a.tie;
      const scoreB = bTraitOverlap * 10 + bPersDup * 6 + b.tie;
      return scoreA - scoreB;
    });
    const next = remaining.shift()!.npc;
    chosen.push(next);
    (next.traits || []).forEach(t => usedTraits.add(t));
    usedPers.add(next.personality || pickCaretakerPersonality(next.id));
  }

  const offersWithAi = await enrichCaretakerOffersWithAI({
    offers: chosen,
    pool,
    docId,
    tenantId: params.tenantId || null,
    dayKey,
  });

  return {
    offers: offersWithAi,
    totalAvailable: available.length,
    totalPool: activePool.length,
    economy,
  };
}

export async function hireCaretaker(params: {
  tenantId?: string | null;
  caretakerId: string;
  studentId: string;
  studentName: string;
  mode: 'hourly' | 'daily_recurring';
  hours?: number;
  nowMs?: number;
}): Promise<{ ok: boolean; caretaker?: RanchCaretakerNpc; message: string; newBalance?: number }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);

  const alreadyMine = pool.npcs.find(n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(params.studentId));
  if (alreadyMine) {
    return { ok: false, message: `Você já contratou ${alreadyMine.name}. Demita primeiro se quiser trocar.` };
  }

  const idx = pool.npcs.findIndex(n => !n.retired && n.id === params.caretakerId);
  if (idx < 0) return { ok: false, message: 'Cuidador não encontrado.' };
  const target = pool.npcs[idx];
  if (target.contract && !isContractExpired(target.contract, nowMs)) {
    return { ok: false, message: `${target.name} já foi contratado(a) por outro jogador!` };
  }

  const hrs = Math.max(1, Math.min(12, Math.round(params.hours || 2)));
  const cost = params.mode === 'hourly' ? target.hourlyRate * hrs : target.dailyRate;

  const { data: uRow } = await supabase.from('users').select('coins').eq('id', params.studentId).maybeSingle();
  const curCoins = Number(uRow?.coins || 0);
  if (curCoins < cost) {
    return { ok: false, message: `Moedas insuficientes! Precisa de ${cost} moedas (você tem ${curCoins}).` };
  }

  const newBalance = curCoins - cost;
  const { error: coinErr } = await supabase.from('users').update({ coins: newBalance }).eq('id', params.studentId);
  if (coinErr) return { ok: false, message: `Erro ao debitar moedas: ${coinErr.message}` };

  const todayStatus = getCaretakerWorkStatus({ ...target, contract: null }, nowMs);
  const br = getBrasiliaParts(nowMs);
  const afterShiftToday = br.minuteOfDay >= todayStatus.shiftEndMin;
  const tomorrowKey = getTomorrowBrasiliaDayKey(nowMs);
  const tomorrowNoon = Date.UTC(br.year, br.month - 1, br.day + 1, 15, 0, 0);
  const tomorrowStatus = afterShiftToday ? getCaretakerWorkStatus({ ...target, contract: null }, tomorrowNoon) : null;
  const tomorrowShiftStartMs = tomorrowStatus
    ? Date.UTC(br.year, br.month - 1, br.day + 1, 3, 0, 0) + tomorrowStatus.shiftStartMin * 60000
    : nowMs;

  const updatedNpc: RanchCaretakerNpc = {
    ...target,
    medicalLeave: null,
    contract: {
      hiredByUserId: params.studentId,
      hiredByUserName: params.studentName || 'Jogador',
      mode: params.mode,
      ...(params.mode === 'hourly' ? { hoursBooked: hrs } : {}),
      paidCoins: cost,
      hiredAt: new Date(nowMs).toISOString(),
      expiresAt: params.mode === 'hourly'
        ? new Date((afterShiftToday ? tomorrowShiftStartMs : nowMs) + hrs * 3600000).toISOString()
        : null,
      ...(afterShiftToday ? { startsDayKey: tomorrowKey } : {}),
      lastChargedDayKey: afterShiftToday ? tomorrowKey : dayKey,
      lastCareSyncAt: new Date(afterShiftToday ? tomorrowShiftStartMs : nowMs).toISOString(),
      introduced: false,
    },
  };
  pool.npcs[idx] = updatedNpc;
  await savePool(docId, params.tenantId || null, pool);

  const hireLogText = afterShiftToday
    ? `Contratado(a) cuidador(a) ${updatedNpc.name} (${params.mode === 'hourly' ? `${hrs}h` : 'diária recorrente'}, -${cost} moedas). Contratado após o expediente (${todayStatus.departureStr}) — 1º expediente inicia amanhã às ${tomorrowStatus?.arrivalStr || '05h30'}.`
    : `Contratado(a) cuidador(a) ${updatedNpc.name} (${params.mode === 'hourly' ? `${hrs}h` : 'diária recorrente'}, -${cost} moedas) para iniciar hoje.`;
  recordRanchHistoryEvent(params.studentId, params.tenantId || null, {
    category: 'caretaker',
    severity: 'info',
    text: hireLogText,
  }).catch(() => {});

  return {
    ok: true,
    caretaker: updatedNpc,
    newBalance,
    message: afterShiftToday
      ? `📰 ${updatedNpc.name} contratado(a)! Expediente de hoje já encerrou (${todayStatus.departureStr}): 1º dia de trabalho já pago para iniciar amanhã às ${tomorrowStatus?.arrivalStr || '05h30'} (-${cost} moedas).`
      : params.mode === 'hourly'
        ? `📰 ${updatedNpc.name} contratado(a) por ${hrs}h (-${cost} moedas)!`
        : `📰 ${updatedNpc.name} contratado(a) em diária recorrente (-${cost} moedas hoje)!`,
  };
}

export async function dismissCaretaker(params: {
  tenantId?: string | null;
  caretakerId: string;
  studentId: string;
  nowMs?: number;
}): Promise<{ ok: boolean; message: string }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);
  const idx = pool.npcs.findIndex(n => !n.retired && n.id === params.caretakerId && String(n.contract?.hiredByUserId) === String(params.studentId));
  if (idx < 0) return { ok: false, message: 'Cuidador não encontrado no seu contrato.' };
  const name = pool.npcs[idx].name;
  pool.npcs[idx] = { ...pool.npcs[idx], contract: null, medicalLeave: null };
  await savePool(docId, params.tenantId || null, pool);
  recordRanchHistoryEvent(params.studentId, params.tenantId || null, {
    category: 'caretaker',
    severity: 'info',
    text: `Cuidador(a) ${name} foi dispensado(a) do Rancho.`,
  }).catch(() => {});
  return { ok: true, message: `👋 ${name} foi dispensado(a) e voltou ao mercado de classificados (valor já pago não é reembolsado).` };
}

function buildHumanInjury(kind: HumanInjuryKind, animalName: string, nowMs: number): HumanInjury {
  const nowIso = new Date(nowMs).toISOString();
  const id = `h_inj_${kind}_${Math.random().toString(36).slice(2, 6)}`;
  switch (kind) {
    case 'missing_eye':
      return { id, kind, severity: 'severe', label: 'Perdeu um olho (Tapa-olho)', cause: `Atingido no rosto ao tentar conter ${animalName}`, occurredAt: nowIso };
    case 'missing_hand':
      return { id, kind, severity: 'severe', label: 'Perdeu a mão direita', cause: `Mordida severa de ${animalName} durante o manejo`, occurredAt: nowIso };
    case 'missing_leg':
      return { id, kind, severity: 'severe', label: 'Lesão grave na perna (Prótese)', cause: `Investida violenta de ${animalName} no curral`, occurredAt: nowIso };
    case 'bite_arm':
      return { id, kind, severity: 'moderate', label: 'Mordida profunda no braço', cause: `Mordido por ${animalName} ao se descuidar`, occurredAt: nowIso };
    case 'torn_ear':
      return { id, kind, severity: 'moderate', label: 'Orelha mordida (Curativo)', cause: `Mordida lateral de ${animalName}`, occurredAt: nowIso };
    case 'scratch_face':
    default:
      return { id, kind: 'scratch_face', severity: 'light', label: 'Cicatriz no rosto', cause: `Arranhado por ${animalName} durante o trato`, occurredAt: nowIso };
  }
}

/**
 * Registra mordida/acidente de trabalho com cuidador: gera cicatriz/perda de membro e, se moderado/grave,
 * coloca em licença médica temporária com um cuidador substituto gerado pelo sistema (que pode assumir de vez!).
 */
export async function reportCaretakerBiteAccident(params: {
  tenantId?: string | null;
  studentId: string;
  animalName: string;
  nowMs?: number;
}): Promise<{ caretaker: RanchCaretakerNpc | null; message: string; wentOnLeave: boolean }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);

  const idx = pool.npcs.findIndex(n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(params.studentId));
  if (idx < 0) return { caretaker: null, message: '', wentOnLeave: false };

  const primary = pool.npcs[idx];
  const activeWorker = resolveWorkingCaretakerNpc(primary)!;
  const existingKinds = new Set((activeWorker.injuries || []).map(i => i.kind));

  const kindsPool: HumanInjuryKind[] = ['scratch_face', 'bite_arm', 'torn_ear', 'missing_eye', 'missing_hand', 'missing_leg'];
  const availKinds = kindsPool.filter(k => !existingKinds.has(k));
  const pickedKind = (availKinds.length ? availKinds : ['bite_arm', 'scratch_face'] as HumanInjuryKind[])[
    Math.floor(Math.random() * (availKinds.length || 2))
  ];
  const injury = buildHumanInjury(pickedKind, params.animalName, nowMs);

  const nextInjuries = [...(activeWorker.injuries || []), injury];
  const nextAvatar = { ...activeWorker.avatarConfig, caretakerInjuries: nextInjuries };

  // Se já estava um substituto trabalhando e ele também se machuca, apenas registra a cicatriz no substituto
  if (primary.medicalLeave?.substituteNpc) {
    const updatedSub: RanchCaretakerNpc = {
      ...activeWorker,
      injuries: nextInjuries,
      avatarConfig: nextAvatar,
    };
    const nextPrimary: RanchCaretakerNpc = {
      ...primary,
      medicalLeave: { ...primary.medicalLeave, substituteNpc: updatedSub },
    };
    pool.npcs[idx] = nextPrimary;
    await savePool(docId, params.tenantId || null, pool);
    return {
      caretaker: nextPrimary,
      wentOnLeave: false,
      message: `🩹 ${updatedSub.name} (substituto) foi ferido por ${params.animalName} (${injury.label}), mas seguiu no posto!`,
    };
  }

  // Titular se machucou!
  const updatedPrimary: RanchCaretakerNpc = {
    ...primary,
    injuries: nextInjuries,
    avatarConfig: nextAvatar,
  };

  if (injury.severity === 'light') {
    pool.npcs[idx] = updatedPrimary;
    await savePool(docId, params.tenantId || null, pool);
    return {
      caretaker: updatedPrimary,
      wentOnLeave: false,
      message: `🩹 ${updatedPrimary.name} se descuidou e levou um arranhão de ${params.animalName} (${injury.label}), mas continuou trabalhando!`,
    };
  }

  // Moderada ou grave -> entra de licença médica e sistema gera substituto temporário!
  const leaveDays = injury.severity === 'severe' ? (2 + Math.random() * 1.5) : (1 + Math.random());
  const returnChancePct = injury.severity === 'severe' ? Math.round(35 + Math.random() * 20) : Math.round(75 + Math.random() * 15);
  const subGender: 'male' | 'female' = Math.random() < 0.5 ? 'male' : 'female';
  const usedNames = new Set(pool.npcs.map(n => n.name));
  const namePool = subGender === 'male' ? MALE_NAMES : FEMALE_NAMES;
  const subName = namePool.find(nm => !usedNames.has(nm)) || `${subGender === 'male' ? 'Substituto' : 'Substituta'} ${Math.floor(Math.random() * 90 + 10)}`;
  const salt = `${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
  const substituteNpc = generateCaretakerNpc(`sub_${Date.now()}`, subGender, subName, dayKey, salt);
  substituteNpc.bio = `Substituto(a) temporário(a) cobrindo a licença médica de ${updatedPrimary.name}.`;

  updatedPrimary.medicalLeave = {
    reason: injury.cause,
    animalName: params.animalName,
    injury,
    startedAt: new Date(nowMs).toISOString(),
    endsAt: new Date(nowMs + leaveDays * 86400000).toISOString(),
    returnChancePct,
    substituteNpc,
    subIntroduced: false,
  };

  pool.npcs[idx] = updatedPrimary;
  await savePool(docId, params.tenantId || null, pool);
  recordRanchHistoryEvent(params.studentId, params.tenantId || null, {
    category: 'caretaker',
    severity: 'warning',
    petName: params.animalName,
    text: `Acidente de trabalho: ${updatedPrimary.name} sofreu "${injury.label}" com ${params.animalName} e entrou de licença médica. ${substituteNpc.name} assumiu temporariamente.`,
  }).catch(() => {});
  if (params.tenantId) {
    import('./mailbox').then(({ sendMailboxMessage }) => {
      sendMailboxMessage({
        tenantId: params.tenantId!,
        senderType: 'admin',
        senderName: 'Enfermaria do Rancho',
        targetType: 'user',
        targetValue: params.studentId,
        title: `🚑 ${updatedPrimary.name} entrou de licença médica — ${substituteNpc.name} assumiu no lugar`,
        body:
          `Aviso importante sobre o seu Rancho!\n\n` +
          `• O que aconteceu: Enquanto cuidava de ${params.animalName}, o(a) cuidador(a) ${updatedPrimary.name} sofreu "${injury.label}" (${injury.cause}) e precisou sair de licença médica por cerca de ${Math.ceil(leaveDays)} dia(s).\n` +
          `• Quem está trabalhando agora: Para que seus animais e a horta não fiquem sem cuidados, o(a) cuidador(a) substituto(a) ${substituteNpc.name} assumiu temporariamente o trabalho pelo mesmo contrato já contratado até ${updatedPrimary.name} se recuperar.\n` +
          `• Gravidade: ${injury.severity === 'severe' ? 'Grave — existe risco de afastamento definitivo e de o(a) substituto(a) ficar no lugar.' : 'Moderada — boas chances de retorno após o descanso.'}`,
        dedupeKey: `caretaker_leave_${params.studentId}_${nowMs}`,
      }).catch(() => {});
    }).catch(() => {});
  }
  return {
    caretaker: updatedPrimary,
    wentOnLeave: true,
    message: `🚑 ${updatedPrimary.name} sofreu "${injury.label}" com ${params.animalName} e entrou de licença médica! ${substituteNpc.name} assumiu temporariamente em seu lugar.`,
  };
}

/**
 * Registra licença médica por doença/indisposição (ex.: gripe por chuva forte) com substituto imediato e aviso no Correio.
 */
export async function reportCaretakerIllnessLeave(params: {
  tenantId?: string | null;
  studentId: string;
  reason: string;
  nowMs?: number;
}): Promise<{ caretaker: RanchCaretakerNpc | null; message: string }> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const dayKey = getBrasiliaDayKey(nowMs);
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);

  const idx = pool.npcs.findIndex(n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(params.studentId));
  if (idx < 0) return { caretaker: null, message: '' };
  const primary = pool.npcs[idx];
  if (primary.medicalLeave) return { caretaker: primary, message: '' };

  const leaveDays = 1 + Math.random();
  const subGender: 'male' | 'female' = Math.random() < 0.5 ? 'male' : 'female';
  const usedNames = new Set(pool.npcs.map(n => n.name));
  const namePool = subGender === 'male' ? MALE_NAMES : FEMALE_NAMES;
  const subName = namePool.find(nm => !usedNames.has(nm)) || `${subGender === 'male' ? 'Substituto' : 'Substituta'} ${Math.floor(Math.random() * 90 + 10)}`;
  const substituteNpc = generateCaretakerNpc(`sub_ill_${Date.now()}`, subGender, subName, dayKey, `${nowMs}`);
  substituteNpc.bio = `Substituto(a) temporário(a) cobrindo a licença médica de ${primary.name}.`;

  const illInjury: HumanInjury = {
    id: `h_ill_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'scratch_face',
    severity: 'moderate',
    label: 'Indisposição / Gripe forte',
    cause: params.reason,
    occurredAt: new Date(nowMs).toISOString(),
  };

  const updatedPrimary: RanchCaretakerNpc = {
    ...primary,
    medicalLeave: {
      reason: params.reason,
      animalName: 'Clima do Rancho',
      injury: illInjury,
      startedAt: new Date(nowMs).toISOString(),
      endsAt: new Date(nowMs + leaveDays * 86400000).toISOString(),
      returnChancePct: 94,
      substituteNpc,
      subIntroduced: false,
    },
  };

  pool.npcs[idx] = updatedPrimary;
  await savePool(docId, params.tenantId || null, pool);
  recordRanchHistoryEvent(params.studentId, params.tenantId || null, {
    category: 'caretaker',
    severity: 'warning',
    text: `${updatedPrimary.name} entrou de licença médica (${params.reason}). ${substituteNpc.name} assumiu temporariamente.`,
  }).catch(() => {});
  if (params.tenantId) {
    import('./mailbox').then(({ sendMailboxMessage }) => {
      sendMailboxMessage({
        tenantId: params.tenantId!,
        senderType: 'admin',
        senderName: 'Enfermaria do Rancho',
        targetType: 'user',
        targetValue: params.studentId,
        title: `🤒 ${updatedPrimary.name} ficou doente e ${substituteNpc.name} está no lugar!`,
        body:
          `Aviso importante sobre o seu Rancho!\n\n` +
          `• O que aconteceu: ${updatedPrimary.name} acabou ficando doente (${params.reason}) e precisou ficar de repouso médico por cerca de ${Math.ceil(leaveDays)} dia(s).\n` +
          `• Quem está trabalhando agora: O(A) substituto(a) ${substituteNpc.name} já assumiu o posto no seu Rancho temporariamente para não deixar seus animais e plantações sem cuidados!`,
        dedupeKey: `caretaker_ill_${params.studentId}_${nowMs}`,
      }).catch(() => {});
    }).catch(() => {});
  }
  return {
    caretaker: updatedPrimary,
    message: `🤒 ${updatedPrimary.name} ficou doente (${params.reason}) e precisou de repouso! ${substituteNpc.name} assumiu temporariamente em seu lugar.`,
  };
}

export function isCaretakerIntroduced(npc: RanchCaretakerNpc | null | undefined): boolean {
  if (!npc || !npc.contract) return true;
  if (npc.medicalLeave?.substituteNpc) {
    return npc.medicalLeave.subIntroduced === true;
  }
  return npc.contract.introduced === true;
}

export async function markCaretakerIntroduced(params: {
  tenantId?: string | null;
  studentId: string;
  nowMs?: number;
}): Promise<RanchCaretakerNpc | null> {
  const nowMs = params.nowMs ?? getRealUtcMs();
  const docId = params.tenantId || 'global';
  const pool = await loadTenantCaretakersPool(params.tenantId, nowMs);
  const idx = pool.npcs.findIndex(
    n => !n.retired && n.contract && String(n.contract.hiredByUserId) === String(params.studentId)
  );
  if (idx < 0) return null;
  const npc = pool.npcs[idx];
  const updated: RanchCaretakerNpc = {
    ...npc,
    contract: npc.contract ? { ...npc.contract, introduced: true } : npc.contract,
    medicalLeave: npc.medicalLeave ? { ...npc.medicalLeave, subIntroduced: true } : npc.medicalLeave,
  };
  pool.npcs[idx] = updated;
  await savePool(docId, params.tenantId || null, pool);
  return updated;
}

export interface CaretakerWorkStatus {
  onDuty: boolean;
  startsTomorrow: boolean;
  shiftStartMin: number;
  shiftEndMin: number;
  arrivalStr: string;
  departureStr: string;
  speedMult: number;
  walkPaceMult: number;
  personality: CaretakerPersonalityKind;
  personalityLabel: string;
  skipChance: number;
  careBonusMult: number;
  biteRiskMult: number;
  needThresholdBonus: number;
  hasPositiveMajority: boolean;
  isLazy: boolean;
  isLateType: boolean;
  hasMissingLeg: boolean;
  statusNote: string;
}

export function getCaretakerWorkStatus(npc: RanchCaretakerNpc, nowMs = getRealUtcMs()): CaretakerWorkStatus {
  const working = resolveWorkingCaretakerNpc(npc) || npc;
  const br = getBrasiliaParts(nowMs);
  const curMin = br.minuteOfDay;
  const curDayKey = getBrasiliaDayKey(nowMs);
  const seed = hashSeed(`${working.id}_${curDayKey}_sched`);

  const has = (t: CaretakerTraitId) => working.traits.includes(t);
  const isLateType = has('atrasado') || has('preguicoso');
  const isPunctual = has('pontual') || has('dedicado');
  const hasMissingLeg = Boolean((working.injuries || []).some(i => i.kind === 'missing_leg'));

  let shiftStartMin = 330 + Math.floor(seededRand(seed, 1) * 30);
  let shiftEndMin = 19 * 60 + 30;

  if (isPunctual && !isLateType) {
    shiftStartMin = 330 + Math.floor(seededRand(seed, 2) * 15);
  }
  if (has('atrasado')) {
    shiftStartMin += 38 + Math.floor(seededRand(seed, 3) * 42);
    shiftEndMin -= 25 + Math.floor(seededRand(seed, 4) * 35);
  } else if (has('preguicoso')) {
    shiftStartMin += 20 + Math.floor(seededRand(seed, 5) * 28);
    shiftEndMin -= 15 + Math.floor(seededRand(seed, 6) * 25);
  }

  const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}h${String(m % 60).padStart(2, '0')}`;
  const expired = isContractExpired(npc.contract, nowMs);
  const startsTomorrow = Boolean(npc.contract?.startsDayKey && curDayKey < npc.contract.startsDayKey);
  const tomorrowArrival = startsTomorrow
    ? getCaretakerWorkStatus({ ...npc, contract: null }, Date.UTC(br.year, br.month - 1, br.day + 1, 15, 0, 0)).arrivalStr
    : fmt(shiftStartMin);
  const inHours = !expired && !startsTomorrow && curMin >= shiftStartMin && curMin < shiftEndMin;

  const personality = working.personality || pickCaretakerPersonality(working.id);
  const persMeta = CARETAKER_PERSONALITIES[personality] || CARETAKER_PERSONALITIES.simples;

  let speedMult = 1.0;
  if (has('dedicado')) speedMult += 0.22;
  if (has('energico')) speedMult += 0.18;
  if (has('enrolado')) speedMult -= 0.24;
  if (has('preguicoso')) speedMult -= 0.18;
  if (has('lento')) speedMult -= 0.22;
  if (has('desorganizado')) speedMult -= 0.10;
  if (hasMissingLeg) speedMult -= 0.18;
  speedMult = Math.max(0.50, Math.min(1.42, speedMult * persMeta.walkPaceMult));

  let skipChance = 0.06;
  if (has('esquecido')) skipChance += 0.30;
  if (has('preguicoso')) skipChance += 0.20;
  if (has('enrolado')) skipChance += 0.12;
  if (has('distraido')) skipChance += 0.14;
  if (has('desorganizado')) skipChance += 0.18;
  if (has('observador')) skipChance -= 0.03;
  if (has('metodico')) skipChance -= 0.05;
  if (has('dedicado')) skipChance = 0.0;
  skipChance = Math.max(0, Math.min(0.62, skipChance));

  let careBonusMult = 1.0;
  if (has('carinhoso') || has('dedicado')) careBonusMult += 0.22;
  if (has('paciente')) careBonusMult += 0.14;
  if (has('impaciente')) careBonusMult -= 0.22;
  if (has('brusco')) careBonusMult -= 0.12;
  if (has('habilidoso')) careBonusMult += 0.1;

  let biteRiskMult = 1.0;
  if (has('desajeitado')) biteRiskMult += 1.4;
  if (has('brusco')) biteRiskMult += 0.85;
  if (has('impaciente')) biteRiskMult += 0.6;
  if (has('enrolado')) biteRiskMult += 0.4;
  if (has('habilidoso')) biteRiskMult *= 0.25;
  if (has('paciente')) biteRiskMult *= 0.45;
  if (has('carinhoso')) biteRiskMult *= 0.6;

  let needThresholdBonus = 0;
  if (has('dedicado')) needThresholdBonus += 14;
  if (has('observador')) needThresholdBonus += 12;
  if (has('caprichoso')) needThresholdBonus += 10;
  if (has('carinhoso')) needThresholdBonus += 8;
  if (has('mao_boa')) needThresholdBonus += 8;
  if (has('metodico')) needThresholdBonus += 8;
  if (has('pontual')) needThresholdBonus += 4;
  if (has('habilidoso')) needThresholdBonus += 5;
  if (has('preguicoso')) needThresholdBonus -= 12;
  if (has('distraido')) needThresholdBonus -= 10;
  if (has('esquecido')) needThresholdBonus -= 10;
  if (has('enrolado')) needThresholdBonus -= 8;
  needThresholdBonus = Math.max(-18, Math.min(28, needThresholdBonus));

  const positiveCount = working.traits.filter(t => CARETAKER_TRAITS[t]?.positive).length;
  const negativeCount = working.traits.length - positiveCount;
  const hasPositiveMajority = positiveCount > negativeCount;

  const baseNote = expired
    ? 'Contrato encerrado'
    : startsTomorrow
      ? `1º expediente amanhã às ${tomorrowArrival} (já pago)`
      : inHours
        ? `Em serviço (${fmt(shiftStartMin)}–${fmt(shiftEndMin)})`
        : curMin < shiftStartMin
          ? `Chega às ${fmt(shiftStartMin)}`
          : `Saiu às ${fmt(shiftEndMin)} (bichos dormindo)`;

  const statusNote = npc.medicalLeave
    ? `${npc.name} em licença · Substituto(a): ${working.name} (${baseNote})`
    : baseNote;

  return {
    onDuty: inHours,
    startsTomorrow,
    shiftStartMin,
    shiftEndMin,
    arrivalStr: fmt(shiftStartMin),
    departureStr: fmt(shiftEndMin),
    speedMult,
    walkPaceMult: persMeta.walkPaceMult,
    personality,
    personalityLabel: persMeta.label,
    skipChance,
    careBonusMult,
    biteRiskMult,
    needThresholdBonus,
    hasPositiveMajority,
    isLazy: has('preguicoso') || has('enrolado'),
    isLateType,
    hasMissingLeg,
    statusNote,
  };
}
