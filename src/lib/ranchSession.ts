export interface SavedPetActorState {
  id: string;
  x: number;
  z: number;
  yaw: number;
  mode: string;
  modeTimer: number;
  tx: number;
  tz: number;
}

export interface SavedFarmerState {
  x: number;
  z: number;
  yaw: number;
  mode: string;
  timer: number;
  tx: number;
  tz: number;
}

export interface SavedCaretakerState {
  id: string;
  dayKey: string;
  x: number;
  z: number;
  yaw: number;
  taskKind: string;
  taskTimer: number;
  tx: number;
  tz: number;
  targetPetId?: string;
  targetSlotIndex?: number;
  bathReturnAfter?: boolean;
  heldProp?: string;
  speechLine?: string;
  wasOnDuty: boolean;
  onboardPhase?: 'horizon_approach' | 'greeting_player' | 'introducing_pets' | 'planning_start' | 'done';
  didCheckOpenGate?: boolean;
}

export interface SavedLiveExtra {
  energy: number;
  hygiene: number;
  bladder: number;
  hungerDrop: number;
  thirstDrop: number;
  interDrop: number;
  stress?: number;
}

export interface RanchSessionSnapshot {
  savedAt: number;
  pets: Record<string, SavedPetActorState>;
  farmer?: SavedFarmerState | null;
  caretaker?: SavedCaretakerState | null;
  poops: { x: number; z: number }[];
  hayMessy: boolean;
  liveExtra: Record<string, SavedLiveExtra>;
  taskQueue?: any[];
  workOutfit?: boolean;
  autoSwappedCasual?: boolean;
  caretakerPetBond?: Record<string, number>;
}

const sessionStore = new Map<string, RanchSessionSnapshot>();

function sessionLsKey(studentId: string): string {
  return `math_mastery_ranch_session_${studentId}`;
}

export function getRanchSession(studentId?: string | null): RanchSessionSnapshot | null {
  if (!studentId) return null;
  const mem = sessionStore.get(studentId);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(sessionLsKey(studentId));
    if (raw) {
      const parsed = JSON.parse(raw) as RanchSessionSnapshot;
      if (parsed && typeof parsed === 'object') {
        sessionStore.set(studentId, parsed);
        return parsed;
      }
    }
  } catch { /* noop */ }
  return null;
}

export function saveRanchSession(studentId: string, patch: Partial<RanchSessionSnapshot>) {
  if (!studentId) return;
  const base = getRanchSession(studentId) || {
    savedAt: Date.now(),
    pets: {},
    farmer: null,
    poops: [],
    hayMessy: false,
    liveExtra: {},
  };
  const nextSnap: RanchSessionSnapshot = {
    ...base,
    ...patch,
    savedAt: Date.now(),
  };
  sessionStore.set(studentId, nextSnap);
  try {
    localStorage.setItem(sessionLsKey(studentId), JSON.stringify(nextSnap));
  } catch { /* noop */ }
}

/**
 * Avança as necessidades em segundo plano proporcionalmente ao tempo decorrido desde que o jogador fechou o rancho.
 */
export function getAdvancedLiveExtra(studentId?: string | null): Record<string, SavedLiveExtra> {
  const snap = getRanchSession(studentId);
  if (!snap) return {};
  const elapsedSec = Math.max(0, Math.min(3600, (Date.now() - snap.savedAt) / 1000));
  const ticks = elapsedSec / 3;
  const out: Record<string, SavedLiveExtra> = {};
  for (const [id, cur] of Object.entries(snap.liveExtra || {})) {
    out[id] = {
      energy: Math.max(5, cur.energy - ticks * 0.25),
      hygiene: Math.max(5, cur.hygiene - ticks * 0.15),
      bladder: Math.max(5, cur.bladder - ticks * 0.45),
      hungerDrop: Math.min(40, cur.hungerDrop + ticks * 0.06),
      thirstDrop: Math.min(40, cur.thirstDrop + ticks * 0.08),
      interDrop: Math.min(40, cur.interDrop + ticks * 0.05),
    };
  }
  return out;
}
