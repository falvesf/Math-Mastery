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

export interface SavedLiveExtra {
  energy: number;
  hygiene: number;
  bladder: number;
  hungerDrop: number;
  thirstDrop: number;
  interDrop: number;
}

export interface RanchSessionSnapshot {
  savedAt: number;
  pets: Record<string, SavedPetActorState>;
  farmer?: SavedFarmerState | null;
  poops: { x: number; z: number }[];
  hayMessy: boolean;
  liveExtra: Record<string, SavedLiveExtra>;
  taskQueue?: any[];
}

const sessionStore = new Map<string, RanchSessionSnapshot>();

export function getRanchSession(studentId?: string | null): RanchSessionSnapshot | null {
  if (!studentId) return null;
  return sessionStore.get(studentId) || null;
}

export function saveRanchSession(studentId: string, patch: Partial<RanchSessionSnapshot>) {
  if (!studentId) return;
  const prev = sessionStore.get(studentId) || {
    savedAt: Date.now(),
    pets: {},
    farmer: null,
    poops: [],
    hayMessy: false,
    liveExtra: {},
  };
  sessionStore.set(studentId, {
    ...prev,
    ...patch,
    savedAt: Date.now(),
  });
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
