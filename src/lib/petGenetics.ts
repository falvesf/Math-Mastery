import type { PetAppearance } from './petCustomization';
import { WILD_COAT_COLORS } from './petCustomization';

export type PetInjuryKind =
  | 'scratch_flank'
  | 'bite_scar'
  | 'missing_eye_left'
  | 'missing_eye_right'
  | 'missing_leg'
  | 'broken_horn'
  | 'torn_ear';

export type PetInjuryOutcome = 'debilitated' | 'hardened';

export interface PetInjury {
  id: string;
  kind: PetInjuryKind;
  label: string;
  cause: string;
  outcome: PetInjuryOutcome;
  legIndex?: number; // 0: fr-left, 1: fr-right, 2: bk-left, 3: bk-right
  occurredAt: string;
  levelBonus?: number;
  statDelta?: {
    hpPct?: number;
    attackPct?: number;
    defensePct?: number;
    evasionDelta?: number;
    critDelta?: number;
    speedPct?: number;
  };
}

export type PetLineageTier = 'common' | 'vigorous' | 'rare' | 'noble';
export type PetLifeStage = 'baby' | 'juvenile' | 'adult' | 'mature' | 'elder';

export interface PetGeneProfile {
  hp: number;
  attack: number;
  defense: number;
  evasion: number;
  crit: number;
  speed: number;
}

export interface PetGenetics {
  sizeScale: number; // ~0.85 .. 1.17 variação natural adulta
  genes: PetGeneProfile;
  qualityPct: number; // ~85 .. 130
  lineageTier: PetLineageTier;
  traitTags: string[];
  bornAt: string;
  maturityDays: number;
  lifespanDays: number;
  infertile?: boolean;
  generation?: number;
  parents?: { fatherName?: string; motherName?: string; fatherId?: string; motherId?: string };
  fosterMotherId?: string | null;
  fosterRejections?: Record<string, string>;
  hasBredOnce?: boolean;
}

export interface PetLifeState {
  ageDays: number;
  stage: PetLifeStage;
  stageLabel: string;
  stageEmoji: string;
  isDependentBaby: boolean;
  dependencyDays: number;
  growthFactor: number; // 0.40 (recém-nascido) .. 1.00 (adulto)
  sizeScale: number; // porte genético adulto
  visualScale: number; // sizeScale * growthFactor
  vigorPct: number; // 0..100
  energyDrainMult: number;
  paceMult: number;
  canBreed: boolean;
  infertileReason: string | null;
  nearEndOfLife: boolean;
  shouldDieOfOldAge: boolean;
  hasMissingLeg: boolean;
  injuries: PetInjury[];
  genetics: PetGenetics;
}

export const DEFAULT_DEPENDENCY_DAYS = 3;
export const DEFAULT_MATURITY_DAYS = 6;
export const DEFAULT_LIFESPAN_DAYS = 54;
const DAY_MS = 86400000;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

function randNormal(mean = 0, std = 1): number {
  const u1 = Math.max(1e-6, Math.random());
  const u2 = Math.max(1e-6, Math.random());
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z * std;
}

function hasHornsSpecies(speciesName?: string | null): boolean {
  const s = (speciesName || '').toLowerCase();
  return /rena|reindeer|cervo|veado|vaca|boi|touro|cow|bull|cabra|bode|goat|carneiro|ram|búfalo|bufalo/.test(s);
}

export function computeQualityAndTier(genes: PetGeneProfile, sizeScale: number): { qualityPct: number; lineageTier: PetLineageTier; traitTags: string[] } {
  const avg = (genes.hp + genes.attack + genes.defense + genes.evasion + genes.crit + genes.speed) / 6;
  const qualityPct = Math.round(clamp(avg * 100, 78, 138));
  let lineageTier: PetLineageTier = 'common';
  if (qualityPct >= 118) lineageTier = 'noble';
  else if (qualityPct >= 110) lineageTier = 'rare';
  else if (qualityPct >= 104) lineageTier = 'vigorous';

  const traitTags: string[] = [];
  if (genes.hp >= 1.1) traitTags.push('Robusto');
  if (genes.attack >= 1.1) traitTags.push('Feroz');
  if (genes.defense >= 1.1) traitTags.push('Casca Grossa');
  if (genes.evasion >= 1.12) traitTags.push('Esquivo');
  if (genes.speed >= 1.1) traitTags.push('Veloz');
  if (genes.crit >= 1.12) traitTags.push('Preciso');
  if (sizeScale >= 1.09) traitTags.push('Porte Grande');
  else if (sizeScale <= 0.91) traitTags.push('Porte Compacto');
  if (traitTags.length === 0) {
    if (qualityPct < 94) traitTags.push('Frágil');
    else traitTags.push('Equilibrado');
  }
  return { qualityPct, lineageTier, traitTags: traitTags.slice(0, 3) };
}

export function lineageLabel(tier?: PetLineageTier): { label: string; color: string } {
  switch (tier) {
    case 'noble': return { label: 'Linhagem Nobre', color: '#fbbf24' };
    case 'rare': return { label: 'Linhagem Rara', color: '#c084fc' };
    case 'vigorous': return { label: 'Vigoroso', color: '#34d399' };
    default: return { label: 'Comum', color: '#94a3b8' };
  }
}

export function buildInjuryEntry(params: {
  kind: PetInjuryKind;
  outcome: PetInjuryOutcome;
  cause?: string;
  nowIso?: string;
  legIndex?: number;
}): PetInjury {
  const { kind, outcome, cause, nowIso = new Date().toISOString(), legIndex } = params;
  const isHard = outcome === 'hardened';
  const id = `inj_${kind}_${Math.random().toString(36).slice(2, 7)}`;

  switch (kind) {
    case 'missing_leg':
      return {
        id, kind, outcome, occurredAt: nowIso,
        legIndex: legIndex ?? Math.floor(Math.random() * 4),
        label: isHard ? 'Sem uma pata (Adaptado)' : 'Sem uma pata (Mancando)',
        cause: cause || 'Perdeu uma pata tentando escapar de um monstro maior na natureza',
        levelBonus: isHard ? 2 : 0,
        statDelta: isHard
          ? { speedPct: -0.08, attackPct: 0.14, defensePct: 0.12, hpPct: 0.08 }
          : { speedPct: -0.24, evasionDelta: -4, hpPct: -0.10 },
      };
    case 'missing_eye_left':
    case 'missing_eye_right':
      return {
        id, kind, outcome, occurredAt: nowIso,
        label: kind === 'missing_eye_left' ? 'Sem olho esquerdo' : 'Sem olho direito',
        cause: cause || 'Atingido no rosto em disputa territorial selvagem',
        levelBonus: isHard ? 2 : 0,
        statDelta: isHard
          ? { critDelta: 5, attackPct: 0.12, hpPct: 0.10 }
          : { critDelta: -3, evasionDelta: -4, attackPct: -0.10 },
      };
    case 'broken_horn':
      return {
        id, kind, outcome, occurredAt: nowIso,
        label: 'Chifre / Galhada quebrada',
        cause: cause || 'Chifre partido ao defender território contra predadores',
        levelBonus: isHard ? 1 : 0,
        statDelta: isHard
          ? { defensePct: 0.14, attackPct: 0.08 }
          : { attackPct: -0.12, defensePct: -0.08 },
      };
    case 'torn_ear':
      return {
        id, kind, outcome, occurredAt: nowIso,
        label: 'Orelha rasgada',
        cause: cause || 'Marcas antigas de emboscada na mata',
        levelBonus: isHard ? 1 : 0,
        statDelta: isHard
          ? { evasionDelta: 3, speedPct: 0.05 }
          : { evasionDelta: -2, hpPct: -0.06 },
      };
    case 'bite_scar':
      return {
        id, kind, outcome, occurredAt: nowIso,
        label: 'Cicatriz profunda de mordida',
        cause: cause || 'Sobreviveu à mordida de um monstro feroz',
        levelBonus: isHard ? 2 : 0,
        statDelta: isHard
          ? { hpPct: 0.18, defensePct: 0.12 }
          : { hpPct: -0.16, speedPct: -0.10 },
      };
    case 'scratch_flank':
    default:
      return {
        id, kind: 'scratch_flank', outcome, occurredAt: nowIso,
        label: 'Arranhões profundos no flanco',
        cause: cause || 'Ferido por garras durante fuga na vida selvagem',
        levelBonus: isHard ? 1 : 0,
        statDelta: isHard
          ? { attackPct: 0.10, hpPct: 0.08 }
          : { hpPct: -0.10, defensePct: -0.08 },
      };
  }
}

export function pickRandomInjuryKind(speciesName?: string | null): PetInjuryKind {
  const pool: PetInjuryKind[] = [
    'scratch_flank',
    'bite_scar',
    'missing_eye_left',
    'missing_eye_right',
    'missing_leg',
    'torn_ear',
  ];
  if (hasHornsSpecies(speciesName)) pool.push('broken_horn', 'broken_horn');
  return pool[Math.floor(Math.random() * pool.length)];
}

export interface WildAnimalGenome {
  appearance: PetAppearance & { injuries?: PetInjury[] };
  genetics: PetGenetics;
  injuries: PetInjury[];
  level: number;
  hp: number;
  attack: number;
  defense: number;
  evasion: number;
  critChance: number;
  speed: number;
  attackSpeed: number;
  initialAgeDays: number;
  visualScale: number; // sizeScale * growthFactor
  isDebilitated: boolean;
  isHardened: boolean;
}

export function rollWildAnimalGenome(opts: {
  speciesName?: string | null;
  speciesCfg?: any;
  nowMs?: number;
  strayPet?: any;
}): WildAnimalGenome {
  const nowMs = opts.nowMs ?? Date.now();
  const st = opts.speciesCfg?.stats || {};

  // Se for um pet fugido reencontrado, preserva sua genética e aparência exatas
  if (opts.strayPet) {
    const p = opts.strayPet;
    const life = computePetLifeState(p, nowMs);
    const injuries = life.injuries;
    const app: PetAppearance & { injuries?: PetInjury[] } = {
      ...(p.stats?.appearance || {}),
      ...(injuries.length ? { injuries } : {}),
    };
    return {
      appearance: app,
      genetics: life.genetics,
      injuries,
      level: Number(p.level) || 1,
      hp: Number(p.stats?.hp) || 60,
      attack: Number(p.stats?.attack) || 10,
      defense: Number(p.stats?.defense) || 5,
      evasion: Number(p.stats?.evasion) || 2,
      critChance: Number(p.stats?.critChance) || 5,
      speed: Number(p.stats?.speed) || 1,
      attackSpeed: Number(p.stats?.attackSpeed) || 1,
      initialAgeDays: life.ageDays,
      visualScale: life.visualScale,
      isDebilitated: injuries.some(i => i.outcome === 'debilitated'),
      isHardened: injuries.some(i => i.outcome === 'hardened'),
    };
  }

  // Idade natural na selva (jovens na natureza já são desmamados >= 3.1d para não nascerem órfãos ao domar)
  const ageRoll = Math.random();
  let initialAgeDays = 10;
  if (ageRoll < 0.16) initialAgeDays = round2(3.1 + Math.random() * 2.3); // jovem em crescimento
  else if (ageRoll < 0.64) initialAgeDays = round2(6 + Math.random() * 18); // adulto
  else if (ageRoll < 0.88) initialAgeDays = round2(24 + Math.random() * 14); // maduro
  else initialAgeDays = round2(38 + Math.random() * 10); // idoso

  // Pequena variação natural de tamanho adulto (nada exagerado: ~0.86 a 1.16)
  const sizeScale = round2(clamp(randNormal(1.0, 0.065), 0.86, 1.16));

  // Qualidade da linhagem: maioria comum, minoria vigorosa/rara/nobre
  const rarityRoll = Math.random();
  const baseMean = rarityRoll < 0.015 ? 1.17 : rarityRoll < 0.06 ? 1.11 : rarityRoll < 0.18 ? 1.05 : 0.99;
  const genes: PetGeneProfile = {
    hp: round2(clamp(randNormal(baseMean, 0.075), 0.82, 1.32)),
    attack: round2(clamp(randNormal(baseMean, 0.08), 0.80, 1.34)),
    defense: round2(clamp(randNormal(baseMean, 0.08), 0.80, 1.34)),
    evasion: round2(clamp(randNormal(baseMean, 0.09), 0.78, 1.38)),
    crit: round2(clamp(randNormal(baseMean, 0.085), 0.80, 1.36)),
    speed: round2(clamp(randNormal(baseMean, 0.065), 0.84, 1.24)),
  };

  // Correlaciona porte levemente com robustez/agilidade (porte maior -> +HP/-um pouco de evasão; compacto -> +agilidade)
  if (sizeScale >= 1.08) {
    genes.hp = round2(clamp(genes.hp * 1.05, 0.82, 1.35));
    genes.evasion = round2(clamp(genes.evasion * 0.96, 0.75, 1.35));
  } else if (sizeScale <= 0.92) {
    genes.evasion = round2(clamp(genes.evasion * 1.06, 0.80, 1.38));
    genes.speed = round2(clamp(genes.speed * 1.04, 0.84, 1.26));
  }

  const maturityDays = DEFAULT_MATURITY_DAYS;
  const lifespanDays = Math.round(clamp(DEFAULT_LIFESPAN_DAYS + randNormal(0, 4), 46, 64));
  const { qualityPct, lineageTier, traitTags } = computeQualityAndTier(genes, sizeScale);

  const infertile = initialAgeDays >= lifespanDays * 0.80 || Math.random() < 0.04;
  const bornAt = new Date(nowMs - initialAgeDays * DAY_MS).toISOString();

  // Cicatrizes / partes perdidas na natureza (RimWorld): mais comum conforme idade
  const injuryChance = initialAgeDays < 6 ? 0.07 : initialAgeDays < 24 ? 0.20 : 0.34;
  const injuries: PetInjury[] = [];
  if (Math.random() < injuryChance) {
    const k1 = pickRandomInjuryKind(opts.speciesName);
    const outcome1: PetInjuryOutcome = Math.random() < 0.42 ? 'hardened' : 'debilitated';
    injuries.push(buildInjuryEntry({
      kind: k1,
      outcome: outcome1,
      nowIso: new Date(nowMs - Math.max(0.2, Math.random() * Math.max(1, initialAgeDays - 0.5)) * DAY_MS).toISOString(),
    }));
    if (initialAgeDays >= 32 && Math.random() < 0.22) {
      let k2 = pickRandomInjuryKind(opts.speciesName);
      if (k2 === k1) k2 = 'scratch_flank';
      injuries.push(buildInjuryEntry({ kind: k2, outcome: Math.random() < 0.45 ? 'hardened' : 'debilitated' }));
    }
  }

  const coatColor = WILD_COAT_COLORS[Math.floor(Math.random() * WILD_COAT_COLORS.length)];
  const gender: 'male' | 'female' = Math.random() < 0.5 ? 'male' : 'female';
  const appearance: PetAppearance & { injuries?: PetInjury[] } = {
    gender,
    coatColor,
    accessory: 'none',
    ...(injuries.length ? { injuries } : {}),
  };

  const genetics: PetGenetics = {
    sizeScale,
    genes,
    qualityPct,
    lineageTier,
    traitTags,
    bornAt,
    maturityDays,
    lifespanDays,
    infertile,
    generation: 1,
  };

  const growthFactor = initialAgeDays < maturityDays ? 0.40 + 0.60 * (initialAgeDays / maturityDays) : 1;
  const baseLevel = Number(st.level ?? opts.speciesCfg?.level ?? 1) || 1;
  const injuryLevelBonus = injuries.reduce((acc, inj) => acc + (inj.levelBonus || 0), 0);
  const matureAgeBonus = initialAgeDays >= 30 && injuries.some(i => i.outcome === 'hardened') ? 1 : 0;
  const level = Math.max(1, baseLevel + injuryLevelBonus + matureAgeBonus);

  let hpMult = genes.hp * (0.62 + 0.38 * growthFactor);
  let atkMult = genes.attack * (0.65 + 0.35 * growthFactor);
  let defMult = genes.defense;
  let spdMult = genes.speed * (initialAgeDays >= lifespanDays * 0.78 ? 0.86 : 1);
  let evaDelta = 0;
  let critDelta = 0;

  for (const inj of injuries) {
    hpMult += inj.statDelta?.hpPct || 0;
    atkMult += inj.statDelta?.attackPct || 0;
    defMult += inj.statDelta?.defensePct || 0;
    spdMult += inj.statDelta?.speedPct || 0;
    evaDelta += inj.statDelta?.evasionDelta || 0;
    critDelta += inj.statDelta?.critDelta || 0;
  }

  const baseHp = Number(st.hp) > 0 ? Number(st.hp) : Math.max(40, Math.round(40 + baseLevel * 35));
  const baseAtk = Number(st.attack) > 0 ? Number(st.attack) : (8 + baseLevel * 4);
  const baseDef = Number(st.defense) > 0 ? Number(st.defense) : (5 + Math.floor(Math.random() * 10));
  const baseEva = Number(st.evasion) >= 0 && st.evasion !== undefined ? Number(st.evasion) : (2 + Math.floor(Math.random() * 6));
  const baseCrit = Number(st.critChance) > 0 ? Number(st.critChance) : 5;
  const baseSpd = Number(st.speed) > 0 ? Number(st.speed) : 1;
  const baseAtkSpd = Number(st.attackSpeed) > 0 ? Number(st.attackSpeed) : 1;

  const hp = Math.max(18, Math.round(baseHp * Math.max(0.45, hpMult)));
  const attack = Math.max(3, Math.round(baseAtk * Math.max(0.45, atkMult)));
  const defense = Math.max(0, Math.round(baseDef * Math.max(0.4, defMult)));
  const evasion = Math.max(0, Math.min(45, Math.round(baseEva * genes.evasion + evaDelta)));
  const critChance = Math.max(1, Math.min(55, Math.round(baseCrit * genes.crit + critDelta)));
  const speed = round2(Math.max(0.55, Math.min(2.2, baseSpd * Math.max(0.55, spdMult))));

  return {
    appearance,
    genetics,
    injuries,
    level,
    hp,
    attack,
    defense,
    evasion,
    critChance,
    speed,
    attackSpeed: baseAtkSpd,
    initialAgeDays,
    visualScale: round2(sizeScale * growthFactor),
    isDebilitated: injuries.some(i => i.outcome === 'debilitated'),
    isHardened: injuries.some(i => i.outcome === 'hardened'),
  };
}

/**
 * Inflige cicatrização dinâmica (RimWorld) quando um animal sobrevive a golpes pesados na natureza.
 */
export function maybeInflictScenarioInjury(speciesName?: string | null, alreadyHasInjuries = 0, cause = 'Ferido em confronto contra um monstro no cenário'): PetInjury | null {
  if (alreadyHasInjuries >= 2) return null;
  if (Math.random() > 0.24) return null;
  const kind = pickRandomInjuryKind(speciesName);
  const outcome: PetInjuryOutcome = Math.random() < 0.42 ? 'hardened' : 'debilitated';
  return buildInjuryEntry({ kind, outcome, cause });
}

/** Garante que qualquer pet (mesmo legado antes desta atualização) possua genética determinística válida. */
export function ensurePetGenetics(pet: any, nowMs = Date.now()): PetGenetics {
  const existing = pet?.stats?.genetics as PetGenetics | undefined;
  if (existing && typeof existing.sizeScale === 'number' && existing.bornAt && existing.genes) {
    return existing;
  }
  let h = 0;
  const seed = String(pet?.id || pet?.species_name || 'pet');
  for (let i = 0; i < seed.length; i++) h = ((h * 31) + seed.charCodeAt(i)) >>> 0;
  const r = (salt: number) => {
    const x = Math.sin(h + salt * 97.13) * 10000;
    return x - Math.floor(x);
  };
  const sizeScale = round2(0.92 + r(1) * 0.16);
  const genes: PetGeneProfile = {
    hp: round2(0.92 + r(2) * 0.16),
    attack: round2(0.92 + r(3) * 0.16),
    defense: round2(0.92 + r(4) * 0.16),
    evasion: round2(0.92 + r(5) * 0.16),
    crit: round2(0.92 + r(6) * 0.16),
    speed: round2(0.94 + r(7) * 0.12),
  };
  const { qualityPct, lineageTier, traitTags } = computeQualityAndTier(genes, sizeScale);
  const createdMs = pet?.created_at ? new Date(pet.created_at).getTime() : (nowMs - 8 * DAY_MS);
  // Pets antigos criados antes da feature entram já adultos (8 dias extras) para não encolherem de surpresa
  const bornAt = new Date(Math.min(createdMs, nowMs - 8 * DAY_MS) - Math.floor(r(8) * 6) * DAY_MS).toISOString();
  return {
    sizeScale,
    genes,
    qualityPct,
    lineageTier,
    traitTags,
    bornAt,
    maturityDays: DEFAULT_MATURITY_DAYS,
    lifespanDays: DEFAULT_LIFESPAN_DAYS,
    infertile: false,
    generation: 1,
  };
}

export function computePetLifeState(pet: any, nowMs = Date.now()): PetLifeState {
  const genetics = ensurePetGenetics(pet, nowMs);
  const maturityDays = genetics.maturityDays || DEFAULT_MATURITY_DAYS;
  const lifespanDays = genetics.lifespanDays || DEFAULT_LIFESPAN_DAYS;
  const bornMs = new Date(genetics.bornAt).getTime();
  const ageDays = Math.max(0, round2((nowMs - (Number.isFinite(bornMs) ? bornMs : nowMs)) / DAY_MS));

  // Filhotes nascem com ~40% da estatura adulta e crescem aos poucos a cada dia até atingir a maturidade
  const growthFactor = ageDays < maturityDays
    ? round2(0.40 + 0.60 * clamp(ageDays / maturityDays, 0, 1))
    : 1;
  const sizeScale = clamp(Number(genetics.sizeScale) || 1, 0.78, 1.25);
  const visualScale = round2(sizeScale * growthFactor);

  const dependencyDays = DEFAULT_DEPENDENCY_DAYS;
  const isDependentBaby = ageDays < dependencyDays;

  let stage: PetLifeStage = 'adult';
  let stageLabel = 'Adulto';
  let stageEmoji = '💪';
  if (isDependentBaby) {
    stage = 'baby'; stageLabel = 'Filhote (Dependente)'; stageEmoji = '🍼';
  } else if (ageDays < maturityDays) {
    stage = 'juvenile'; stageLabel = 'Jovem'; stageEmoji = '🌱';
  } else if (ageDays < lifespanDays * 0.58) {
    stage = 'adult'; stageLabel = 'Adulto'; stageEmoji = '💪';
  } else if (ageDays < lifespanDays * 0.78) {
    stage = 'mature'; stageLabel = 'Maduro'; stageEmoji = '🎖️';
  } else {
    stage = 'elder'; stageLabel = 'Idoso'; stageEmoji = '🕯️';
  }

  let vigorPct = 100;
  if (stage === 'baby') vigorPct = 76;
  else if (stage === 'juvenile') vigorPct = 88;
  else if (stage === 'adult') vigorPct = 100;
  else if (stage === 'mature') vigorPct = 88;
  else {
    const elderSpan = Math.max(1, lifespanDays * 0.22);
    const intoElder = clamp((ageDays - lifespanDays * 0.78) / elderSpan, 0, 1);
    vigorPct = Math.round(78 - intoElder * 32); // 78% -> 46%
  }

  const injuries: PetInjury[] = Array.isArray(pet?.stats?.injuries)
    ? pet.stats.injuries
    : (Array.isArray(pet?.stats?.appearance?.injuries) ? pet.stats.appearance.injuries : []);
  const hasMissingLeg = injuries.some(i => i.kind === 'missing_leg');
  const hasDebilitatedLeg = injuries.some(i => i.kind === 'missing_leg' && i.outcome === 'debilitated');

  const energyDrainMult = stage === 'elder' ? 1.38 : stage === 'mature' ? 1.12 : stage === 'baby' ? 1.15 : 1.0;
  const paceMult = round2((stage === 'elder' ? 0.78 : stage === 'baby' ? 0.92 : 1.0) * (hasDebilitatedLeg ? 0.76 : hasMissingLeg ? 0.90 : 1.0));

  const infertileAge = lifespanDays * 0.78;
  let infertileReason: string | null = null;
  if (ageDays < maturityDays) {
    const falta = Math.max(0.1, maturityDays - ageDays).toFixed(1).replace('.', ',');
    infertileReason = `Ainda em crescimento (${stageLabel} — maturidade em ${falta}d)`;
  } else if (genetics.infertile) {
    infertileReason = 'Infértil (condição natural ou idade avançada)';
  } else if (ageDays >= infertileAge) {
    infertileReason = `Infértil (idade avançada: ${Math.floor(ageDays)}d)`;
  }

  const nearEndOfLife = ageDays >= lifespanDays * 0.90;
  const shouldDieOfOldAge = ageDays >= lifespanDays + 2 && !pet?.equipped && pet?.state === 'ranch';

  return {
    ageDays,
    stage,
    stageLabel,
    stageEmoji,
    isDependentBaby,
    dependencyDays,
    growthFactor,
    sizeScale,
    visualScale,
    vigorPct,
    energyDrainMult,
    paceMult,
    canBreed: !infertileReason,
    infertileReason,
    nearEndOfLife,
    shouldDieOfOldAge,
    hasMissingLeg,
    injuries,
    genetics,
  };
}

function getGenderForPet(pet: any): 'male' | 'female' {
  const g = pet?.stats?.appearance?.gender;
  if (g === 'male' || g === 'female') return g;
  let sum = 0;
  const s = String(pet?.id || '');
  for (let i = 0; i < s.length; i++) sum += s.charCodeAt(i);
  return sum % 2 === 0 ? 'male' : 'female';
}

/** Retorna a mãe (biológica ou adotiva) atualmente ativa e viva no rancho cuidando do filhote. */
export function getActiveMotherForBaby(babyPet: any, allPets: any[], nowMs = Date.now()): any | null {
  const life = computePetLifeState(babyPet, nowMs);
  if (!life.isDependentBaby) return null;
  const g = life.genetics;
  const momId = g.fosterMotherId || g.parents?.motherId;
  if (!momId) return null;
  const mom = allPets.find(p =>
    String(p.id) === String(momId) &&
    p.state === 'ranch' &&
    !p.equipped
  );
  if (mom) return mom;
  if (g.fosterMotherId && g.parents?.motherId && g.parents.motherId !== g.fosterMotherId) {
    return allPets.find(p =>
      String(p.id) === String(g.parents!.motherId) &&
      p.state === 'ranch' &&
      !p.equipped
    ) || null;
  }
  return null;
}

/** Lista todos os filhotes ainda dependentes que pertencem / estão sob cuidados desta fêmea. */
export function getDependentBabiesForMother(motherPet: any, allPets: any[], nowMs = Date.now()): any[] {
  if (!motherPet?.id) return [];
  return allPets.filter(p => {
    if (p.id === motherPet.id || p.state === 'dead' || p.state === 'ran_away') return false;
    const life = computePetLifeState(p, nowMs);
    if (!life.isDependentBaby) return false;
    const activeMom = getActiveMotherForBaby(p, allPets, nowMs);
    return activeMom ? String(activeMom.id) === String(motherPet.id) : false;
  });
}

/**
 * Avalia a probabilidade de uma fêmea da mesma espécie aceitar amamentar um filhote órfão.
 * Fêmeas muito novas/inexperientes tendem a rejeitar; fêmeas experientes/mais velhas e bem cuidadas têm mais chance.
 */
export function evaluateFosterMotherCandidate(
  femalePet: any,
  babyPet: any,
  needs?: { hunger?: number; thirst?: number; interaction?: number },
  nowMs = Date.now()
): { eligible: boolean; blockedReason?: string; chancePct: number; label: string; reasons: string[] } {
  const fLife = computePetLifeState(femalePet, nowMs);
  if (getGenderForPet(femalePet) !== 'female') {
    return { eligible: false, blockedReason: 'Apenas fêmeas podem amamentar.', chancePct: 0, label: 'Incompatível', reasons: [] };
  }
  if ((femalePet.species_name || '').toLowerCase() !== (babyPet.species_name || '').toLowerCase()) {
    return { eligible: false, blockedReason: 'Precisa ser da mesma espécie.', chancePct: 0, label: 'Incompatível', reasons: [] };
  }
  if (femalePet.state !== 'ranch' || femalePet.equipped || femalePet.stats?.bazarListing?.forSale) {
    return { eligible: false, blockedReason: 'Fêmea indisponível no rancho.', chancePct: 0, label: 'Indisponível', reasons: [] };
  }
  const matDays = fLife.genetics.maturityDays || DEFAULT_MATURITY_DAYS;
  if (fLife.ageDays < matDays) {
    return { eligible: false, blockedReason: 'Fêmea ainda não atingiu a maturidade.', chancePct: 0, label: 'Muito jovem', reasons: [] };
  }

  const rejIso = babyPet?.stats?.genetics?.fosterRejections?.[femalePet.id];
  if (rejIso && (nowMs - new Date(rejIso).getTime()) < 6 * 3600000) {
    return { eligible: false, blockedReason: 'Rejeitou recentemente (aguarde algumas horas ou tente outra fêmea).', chancePct: 0, label: 'Rejeitou há pouco', reasons: [] };
  }

  let chance = 24;
  const reasons: string[] = [];

  // Experiência materna prévia
  const hasBredBefore = Boolean(fLife.genetics.hasBredOnce || femalePet?.stats?.lastBredAt);
  if (hasBredBefore) {
    chance += 28;
    reasons.push('Experiência materna (+28%)');
  } else {
    chance -= 6;
    reasons.push('Sem experiência prévia (-6%)');
  }

  // Idade da fêmea: muito jovem tende a rejeitar; madura/mais velha acolhe melhor (idosas muito frágeis têm limite físico)
  if (fLife.ageDays < matDays + 5) {
    chance -= 12;
    reasons.push('Muito jovem/inexperiente (-12%)');
  } else if (fLife.stage === 'mature') {
    chance += 18;
    reasons.push('Idade madura e protetora (+18%)');
  } else if (fLife.stage === 'elder') {
    chance += 10;
    reasons.push('Experiência de vida, porém vigor reduzido (+10%)');
  } else {
    chance += 8;
    reasons.push('Adulta estável (+8%)');
  }

  // Relacionamento e bem-estar atual
  const rel = Number(femalePet.relationship ?? 1);
  if (rel >= 4) { chance += 16; reasons.push('Muito dócil/confiante (+16%)'); }
  else if (rel >= 3) { chance += 10; reasons.push('Bom relacionamento (+10%)'); }
  else if (rel <= 1) { chance -= 14; reasons.push('Pouco dócil/arisca (-14%)'); }

  const h = needs?.hunger ?? femalePet.hunger ?? 80;
  const t = needs?.thirst ?? femalePet.thirst ?? 80;
  if (h >= 60 && t >= 60) { chance += 8; reasons.push('Bem alimentada (+8%)'); }
  else if (h < 30 || t < 30) { chance -= 18; reasons.push('Com fome ou sede (-18%)'); }

  if (fLife.injuries.some(i => i.outcome === 'debilitated')) {
    chance -= 10;
    reasons.push('Debilitada (-10%)');
  }

  const finalPct = Math.round(clamp(chance, 8, 92));
  const label = finalPct >= 68 ? 'Alta chance' : finalPct >= 42 ? 'Chance moderada' : 'Arriscado (inexperiente)';
  return { eligible: true, chancePct: finalPct, label, reasons };
}

/** Garante que `appearance` leve também as cicatrizes/injúrias para que qualquer miniatura ou 3D reflita o corpo real do pet. */
export function resolvePetVisualAppearance(pet: any): (PetAppearance & { injuries?: PetInjury[] }) | null {
  const baseApp = pet?.stats?.appearance || null;
  const injuries: PetInjury[] = Array.isArray(pet?.stats?.injuries)
    ? pet.stats.injuries
    : (Array.isArray(baseApp?.injuries) ? baseApp.injuries : []);
  if (!baseApp && injuries.length === 0) return null;
  return {
    ...(baseApp || {}),
    ...(injuries.length ? { injuries } : {}),
  };
}

/** Herança genética para reprodução no Rancho: herda porte, pelagem e atributos de Pai e Mãe, nascendo pequeno (age 0). */
export function breedPetGenetics(params: {
  parentA: any;
  parentB: any;
  nowMs?: number;
}): {
  coatColor: string | null;
  genetics: PetGenetics;
  stats: { hp: number; attack: number; defense: number; evasion: number; critChance: number; speed: number; attackSpeed: number };
  summary: string;
} {
  const nowMs = params.nowMs ?? Date.now();
  const lifeA = computePetLifeState(params.parentA, nowMs);
  const lifeB = computePetLifeState(params.parentB, nowMs);
  const gA = lifeA.genetics;
  const gB = lifeB.genetics;

  const coatA = params.parentA?.stats?.appearance?.coatColor ?? null;
  const coatB = params.parentB?.stats?.appearance?.coatColor ?? null;
  const coatRoll = Math.random();
  const coatColor = coatRoll < 0.45
    ? coatA
    : coatRoll < 0.90
      ? coatB
      : WILD_COAT_COLORS[Math.floor(Math.random() * WILD_COAT_COLORS.length)];

  // Tamanho herdado (puxa do pai, da mãe, ou média equilibrada com leve variação)
  const sizeRoll = Math.random();
  const baseSize = sizeRoll < 0.35
    ? gA.sizeScale
    : sizeRoll < 0.70
      ? gB.sizeScale
      : (gA.sizeScale + gB.sizeScale) / 2;
  const sizeScale = round2(clamp(baseSize + (Math.random() - 0.5) * 0.05, 0.84, 1.18));

  const inheritGene = (a: number, b: number) => {
    const r = Math.random();
    const chosen = r < 0.36 ? a : r < 0.72 ? b : (a + b) / 2;
    const mut = Math.random() < 0.14 ? 0.03 + Math.random() * 0.04 : (Math.random() - 0.46) * 0.05;
    return round2(clamp(chosen + mut, 0.82, 1.40));
  };

  const genes: PetGeneProfile = {
    hp: inheritGene(gA.genes.hp, gB.genes.hp),
    attack: inheritGene(gA.genes.attack, gB.genes.attack),
    defense: inheritGene(gA.genes.defense, gB.genes.defense),
    evasion: inheritGene(gA.genes.evasion, gB.genes.evasion),
    crit: inheritGene(gA.genes.crit, gB.genes.crit),
    speed: inheritGene(gA.genes.speed, gB.genes.speed),
  };

  const { qualityPct, lineageTier, traitTags } = computeQualityAndTier(genes, sizeScale);
  const generation = Math.max(gA.generation || 1, gB.generation || 1) + 1;
  const lifespanDays = Math.round(clamp((gA.lifespanDays + gB.lifespanDays) / 2 + (Math.random() - 0.45) * 4, 48, 66));

  const parentAGender = getGenderForPet(params.parentA);
  const motherObj = parentAGender === 'female' ? params.parentA : params.parentB;
  const fatherObj = parentAGender === 'female' ? params.parentB : params.parentA;

  const genetics: PetGenetics = {
    sizeScale,
    genes,
    qualityPct,
    lineageTier,
    traitTags,
    bornAt: new Date(nowMs).toISOString(), // nasce agora -> ageDays = 0 -> growthFactor = 0.40!
    maturityDays: Math.round((gA.maturityDays + gB.maturityDays) / 2) || DEFAULT_MATURITY_DAYS,
    lifespanDays,
    infertile: Math.random() < 0.03,
    generation,
    parents: {
      fatherName: fatherObj?.name || fatherObj?.species_name || 'Pai',
      motherName: motherObj?.name || motherObj?.species_name || 'Mãe',
      fatherId: fatherObj?.id,
      motherId: motherObj?.id,
    },
  };

  const stA = params.parentA?.stats || {};
  const stB = params.parentB?.stats || {};
  const avgStat = (k: string, defVal: number) => ((Number(stA[k]) || defVal) + (Number(stB[k]) || defVal)) / 2;

  const stats = {
    hp: Math.max(25, Math.round(avgStat('hp', 60) * (genes.hp / Math.max(0.7, (gA.genes.hp + gB.genes.hp) / 2)))),
    attack: Math.max(5, Math.round(avgStat('attack', 10) * (genes.attack / Math.max(0.7, (gA.genes.attack + gB.genes.attack) / 2)))),
    defense: Math.max(2, Math.round(avgStat('defense', 5) * (genes.defense / Math.max(0.7, (gA.genes.defense + gB.genes.defense) / 2)))),
    evasion: Math.max(1, Math.min(45, Math.round(avgStat('evasion', 3) * (genes.evasion / Math.max(0.7, (gA.genes.evasion + gB.genes.evasion) / 2))))),
    critChance: Math.max(2, Math.min(55, Math.round(avgStat('critChance', 5) * (genes.crit / Math.max(0.7, (gA.genes.crit + gB.genes.crit) / 2))))),
    speed: round2(Math.max(0.6, Math.min(2.2, avgStat('speed', 1) * (genes.speed / Math.max(0.7, (gA.genes.speed + gB.genes.speed) / 2))))),
    attackSpeed: round2(avgStat('attackSpeed', 1)),
  };

  const tierInfo = lineageLabel(lineageTier);
  const summary = `G${generation} · ${tierInfo.label} (${qualityPct}%) · Porte ${(sizeScale * 100).toFixed(0)}%`;

  return { coatColor, genetics, stats, summary };
}

export function formatPetAgeShort(ageDays: number): string {
  if (ageDays < 1) {
    const hrs = Math.max(1, Math.floor(ageDays * 24));
    return `${hrs}h`;
  }
  const d = Math.floor(ageDays);
  return d === 1 ? '1 dia' : `${d} dias`;
}
