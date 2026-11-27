import type {
  ClubSpec,
  GolferProfile,
  GripCheckResult,
  RoiPresets,
  SessionRecord,
  ShotRecord,
  TrainingPlan,
} from '../types';

const DB_NAME = 'simcoach-ai-db';
const DB_VERSION = 1;

export const DEFAULT_CLUBS: ClubSpec[] = [
  { id: 'dr', name: 'Driver', shortName: 'DR', targetCarry: 235 },
  { id: '3w', name: '3 Wood', shortName: '3W', targetCarry: 210 },
  { id: '4h', name: '4 Hybrid', shortName: '4H', targetCarry: 192 },
  { id: '5i', name: '5 Iron', shortName: '5i', targetCarry: 180 },
  { id: '6i', name: '6 Iron', shortName: '6i', targetCarry: 168 },
  { id: '7i', name: '7 Iron', shortName: '7i', targetCarry: 156 },
  { id: '8i', name: '8 Iron', shortName: '8i', targetCarry: 144 },
  { id: '9i', name: '9 Iron', shortName: '9i', targetCarry: 132 },
  { id: 'pw', name: 'Pitching Wedge', shortName: 'PW', targetCarry: 120 },
  { id: 'gw', name: 'Gap Wedge (50°)', shortName: 'GW', targetCarry: 105 },
  { id: 'sw', name: 'Sand Wedge (56°)', shortName: 'SW', targetCarry: 90 },
  { id: 'lw', name: 'Lob Wedge (60°)', shortName: 'LW', targetCarry: 72 },
];

export const DEFAULT_PROFILE: GolferProfile = {
  name: 'Golfer',
  handedness: 'right',
  handicap: '14',
  commonMiss: 'Fade / slice with driver, occasional thin iron',
  units: 'imperial',
  coachingDepth: 'practical',
  audioCadence: 'smart',
  voiceRate: 1.05,
  settleSeconds: 1.5,
  cooldownSeconds: 5,
  geminiModel: 'gemini-2.5-flash',
  clubs: DEFAULT_CLUBS,
};

export const DEFAULT_ROI_PRESETS: RoiPresets = {
  // Bottom TrackMan TPS data tile strip
  range: { x: 0.06, y: 0.68, w: 0.88, h: 0.25 },
  // Virtual Golf HUD tile area
  course: { x: 0.06, y: 0.66, w: 0.88, h: 0.27 },
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv');
      }
      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('startedAt', 'startedAt');
      }
      if (!db.objectStoreNames.contains('shots')) {
        const sh = db.createObjectStore('shots', { keyPath: 'id' });
        sh.createIndex('sessionId', 'sessionId');
        sh.createIndex('timestamp', 'timestamp');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadProfile(): Promise<GolferProfile> {
  const saved = await kvGet<Partial<GolferProfile>>('profile');
  if (!saved) return DEFAULT_PROFILE;
  // Auto-migrate retired Gemini 2.5 Pro model to active Gemini 3.1 Pro Preview
  const migratedModel =
    saved.geminiModel === 'gemini-2.5-pro'
      ? 'gemini-3.1-pro-preview'
      : saved.geminiModel || DEFAULT_PROFILE.geminiModel;
  return {
    ...DEFAULT_PROFILE,
    ...saved,
    geminiModel: migratedModel,
    clubs: saved.clubs && saved.clubs.length > 0 ? saved.clubs : DEFAULT_CLUBS,
  };
}

export async function saveProfile(profile: GolferProfile): Promise<void> {
  await kvSet('profile', profile);
}

export async function loadApiKey(): Promise<string> {
  return (await kvGet<string>('geminiApiKey')) ?? '';
}

export async function saveApiKey(key: string): Promise<void> {
  await kvSet('geminiApiKey', key.trim());
}

export async function loadRoiPresets(): Promise<RoiPresets> {
  const saved = await kvGet<Partial<RoiPresets>>('roiPresets');
  return {
    range: saved?.range ?? DEFAULT_ROI_PRESETS.range,
    course: saved?.course ?? DEFAULT_ROI_PRESETS.course,
  };
}

export async function saveRoiPresets(presets: RoiPresets): Promise<void> {
  await kvSet('roiPresets', presets);
}

export async function loadTrainingPlans(): Promise<TrainingPlan[]> {
  const list = await kvGet<TrainingPlan[]>('trainingPlans');
  return Array.isArray(list) ? list : [];
}

export async function saveTrainingPlans(plans: TrainingPlan[]): Promise<void> {
  await kvSet('trainingPlans', plans.slice(0, 50));
}

export async function loadGripCheck(): Promise<GripCheckResult | null> {
  return (await kvGet<GripCheckResult>('latestGripCheck')) ?? null;
}

export async function saveGripCheck(check: GripCheckResult): Promise<void> {
  await kvSet('latestGripCheck', check);
}

export async function loadSessions(): Promise<SessionRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readonly');
    const req = tx.objectStore('sessions').getAll();
    req.onsuccess = () => {
      const list = (req.result as SessionRecord[]).sort(
        (a, b) => b.startedAt - a.startedAt
      );
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveSession(session: SessionRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sessions', 'readwrite');
    tx.objectStore('sessions').put(session);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteSession(sessionId: string): Promise<void> {
  const db = await openDb();
  const shots = await loadShotsBySession(sessionId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['sessions', 'shots'], 'readwrite');
    tx.objectStore('sessions').delete(sessionId);
    const shotStore = tx.objectStore('shots');
    for (const s of shots) {
      shotStore.delete(s.id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadAllShots(): Promise<ShotRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('shots', 'readonly');
    const req = tx.objectStore('shots').getAll();
    req.onsuccess = () => {
      const list = (req.result as ShotRecord[]).sort(
        (a, b) => b.timestamp - a.timestamp
      );
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function loadShotsBySession(sessionId: string): Promise<ShotRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('shots', 'readonly');
    const idx = tx.objectStore('shots').index('sessionId');
    const req = idx.getAll(sessionId);
    req.onsuccess = () => {
      const list = (req.result as ShotRecord[]).sort(
        (a, b) => a.timestamp - b.timestamp
      );
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveShot(shot: ShotRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('shots', 'readwrite');
    tx.objectStore('shots').put(shot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveShotsBulk(shots: ShotRecord[]): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('shots', 'readwrite');
    const store = tx.objectStore('shots');
    for (const shot of shots) {
      store.put(shot);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteShot(shotId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('shots', 'readwrite');
    tx.objectStore('shots').delete(shotId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function exportBackupJson(): Promise<string> {
  const [profile, roiPresets, sessions, shots, trainingPlans, latestGripCheck] =
    await Promise.all([
      loadProfile(),
      loadRoiPresets(),
      loadSessions(),
      loadAllShots(),
      loadTrainingPlans(),
      loadGripCheck(),
    ]);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      version: 2,
      profile,
      roiPresets,
      sessions,
      shots,
      trainingPlans,
      latestGripCheck,
    },
    null,
    2
  );
}

export async function importBackupJson(raw: string): Promise<{
  sessions: number;
  shots: number;
}> {
  const data = JSON.parse(raw);
  if (data.profile) await saveProfile({ ...DEFAULT_PROFILE, ...data.profile });
  if (data.roiPresets) await saveRoiPresets(data.roiPresets);
  if (Array.isArray(data.trainingPlans)) await saveTrainingPlans(data.trainingPlans);
  if (data.latestGripCheck) await saveGripCheck(data.latestGripCheck);
  let sessionCount = 0;
  let shotCount = 0;
  if (Array.isArray(data.sessions)) {
    for (const s of data.sessions) {
      await saveSession(s);
      sessionCount++;
    }
  }
  if (Array.isArray(data.shots)) {
    await saveShotsBulk(data.shots);
    shotCount = data.shots.length;
  }
  return { sessions: sessionCount, shots: shotCount };
}

/**
 * Consume any file passed via Android Web Share Target (saved into Cache Storage by sw.js).
 */
export async function consumeSharedFile(): Promise<File | null> {
  if (!('caches' in window)) return null;
  try {
    const cache = await caches.open('simcoach-shared-v1');
    const response = await cache.match('/_shared_file');
    if (!response) return null;
    const blob = await response.blob();
    const rawName = response.headers.get('X-Shared-Filename') || 'trackman-share';
    const fileName = decodeURIComponent(rawName);
    await cache.delete('/_shared_file');
    return new File([blob], fileName, {
      type: response.headers.get('Content-Type') || blob.type,
    });
  } catch {
    return null;
  }
}
