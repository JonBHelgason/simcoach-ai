import type {
  SessionRecord,
  ShotRecord,
  TrackManMetrics,
  TrainingPlan,
} from '../types';

export interface HandoffPayload {
  kind: 'session' | 'plan';
  session?: SessionRecord;
  shots?: ShotRecord[];
  activePlan?: TrainingPlan;
}

// Compact wire representation to keep QR codes crisp and easy to scan
interface WireShot {
  id: string;
  ts: number;
  m: 'r' | 'c';
  q: 'g' | 's' | 't' | 'x';
  h: string;
  tp?: string;
  d?: string;
  // Compact metrics
  cl?: string;
  du?: 'm' | 'yd';
  su?: 'mph' | 'km/h' | 'm/s';
  cy?: number;
  tot?: number;
  bs?: number;
  cs?: number;
  sf?: number;
  la?: number;
  ld?: number;
  cp?: number;
  fa?: number;
  fp?: number;
  aa?: number;
  sr?: number;
  st?: number;
  ax?: number;
}

interface WirePayload {
  v: 1;
  k: 's' | 'p';
  sess?: {
    id: string;
    ti: string;
    m: 'r' | 'c';
    sa: number;
    ea?: number;
    db?: SessionRecord['debrief'];
  };
  sh?: WireShot[];
  pl?: TrainingPlan;
}

const QUALITY_TO_WIRE: Record<ShotRecord['shotQuality'], WireShot['q']> = {
  great: 'g',
  solid: 's',
  tweak: 't',
  miss: 'x',
};

const WIRE_TO_QUALITY: Record<WireShot['q'], ShotRecord['shotQuality']> = {
  g: 'great',
  s: 'solid',
  t: 'tweak',
  x: 'miss',
};

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function compressString(text: string): Promise<string> {
  const rawBytes = new TextEncoder().encode(text);
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(rawBytes);
    writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return 'z_' + toBase64Url(new Uint8Array(buf));
  }
  return 'p_' + toBase64Url(rawBytes);
}

async function decompressString(encoded: string): Promise<string> {
  const mode = encoded.slice(0, 2);
  const body = encoded.slice(2);
  const bytes = fromBase64Url(body);
  if (mode === 'z_' && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(bytes as unknown as BufferSource);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder().decode(buf);
  }
  return new TextDecoder().decode(bytes);
}

function packShot(s: ShotRecord, includeText: boolean): WireShot {
  const m = s.metrics;
  const w: WireShot = {
    id: s.id,
    ts: s.timestamp,
    m: s.mode === 'course' ? 'c' : 'r',
    q: QUALITY_TO_WIRE[s.shotQuality] || 's',
    h: s.headline.slice(0, 48),
  };
  if (includeText && s.tip) w.tp = s.tip.slice(0, 160);
  if (includeText && s.drillOrAdjust) w.d = s.drillOrAdjust.slice(0, 80);
  if (m.club) w.cl = m.club;
  if (m.distanceUnit) w.du = m.distanceUnit;
  if (m.speedUnit) w.su = m.speedUnit;
  if (m.carry != null) w.cy = m.carry;
  if (m.total != null) w.tot = m.total;
  if (m.ballSpeed != null) w.bs = m.ballSpeed;
  if (m.clubSpeed != null) w.cs = m.clubSpeed;
  if (m.smashFactor != null) w.sf = m.smashFactor;
  if (m.launchAngle != null) w.la = m.launchAngle;
  if (m.launchDirection != null) w.ld = m.launchDirection;
  if (m.clubPath != null) w.cp = m.clubPath;
  if (m.faceAngle != null) w.fa = m.faceAngle;
  if (m.faceToPath != null) w.fp = m.faceToPath;
  if (m.attackAngle != null) w.aa = m.attackAngle;
  if (m.spinRate != null) w.sr = m.spinRate;
  if (m.sideTotal != null) w.st = m.sideTotal;
  if (m.apex != null) w.ax = m.apex;
  return w;
}

function unpackShot(w: WireShot, sessionId: string): ShotRecord {
  const metrics: TrackManMetrics = {};
  if (w.cl) metrics.club = w.cl;
  if (w.du) metrics.distanceUnit = w.du;
  if (w.su) metrics.speedUnit = w.su;
  if (w.cy != null) metrics.carry = w.cy;
  if (w.tot != null) metrics.total = w.tot;
  if (w.bs != null) metrics.ballSpeed = w.bs;
  if (w.cs != null) metrics.clubSpeed = w.cs;
  if (w.sf != null) metrics.smashFactor = w.sf;
  if (w.la != null) metrics.launchAngle = w.la;
  if (w.ld != null) metrics.launchDirection = w.ld;
  if (w.cp != null) metrics.clubPath = w.cp;
  if (w.fa != null) metrics.faceAngle = w.fa;
  if (w.fp != null) metrics.faceToPath = w.fp;
  if (w.aa != null) metrics.attackAngle = w.aa;
  if (w.sr != null) metrics.spinRate = w.sr;
  if (w.st != null) metrics.sideTotal = w.st;
  if (w.ax != null) metrics.apex = w.ax;

  return {
    id: w.id,
    sessionId,
    timestamp: w.ts,
    mode: w.m === 'c' ? 'course' : 'range',
    source: 'camera',
    screenType: w.m === 'c' ? 'course_shot' : 'range_shot',
    metrics,
    shotQuality: WIRE_TO_QUALITY[w.q] || 'solid',
    headline: w.h || 'TrackMan Shot',
    tip: w.tp || 'Synced via QR handoff from TrackMan PC.',
    drillOrAdjust: w.d,
  };
}

const MAX_QR_URL_CHARS = 2100;

export interface EncodedHandoff {
  url: string;
  shotsIncluded: number;
  totalShots: number;
  trimmedText: boolean;
  truncatedShots: boolean;
}

/**
 * Encodes a session + shots + optional active Training Plan into a compact compressed URL
 * that fits comfortably in a scannable QR code.
 */
export async function encodeHandoffUrl(
  payload: HandoffPayload,
  baseUrl?: string
): Promise<EncodedHandoff> {
  const originBase =
    baseUrl ||
    `${window.location.origin}${window.location.pathname}`.replace(/#.*$/, '');

  const allShots = (payload.shots || []).filter(
    (s) => s.screenType !== 'non_shot'
  );

  const build = async (shots: ShotRecord[], includeText: boolean, includePlan: boolean) => {
    const wire: WirePayload = {
      v: 1,
      k: payload.kind === 'plan' ? 'p' : 's',
    };
    if (payload.session) {
      wire.sess = {
        id: payload.session.id,
        ti: payload.session.title,
        m: payload.session.mode === 'course' ? 'c' : 'r',
        sa: payload.session.startedAt,
        ea: payload.session.endedAt,
        db: includeText ? payload.session.debrief : undefined,
      };
      wire.sh = shots.map((s) => packShot(s, includeText));
    }
    if (includePlan && payload.activePlan) {
      wire.pl = payload.activePlan;
    }
    const encoded = await compressString(JSON.stringify(wire));
    return `${originBase}#handoff=${encoded}`;
  };

  // Pass 1: Full fidelity (all shots + coaching text + active plan)
  let url = await build(allShots, true, true);
  if (url.length <= MAX_QR_URL_CHARS) {
    return {
      url,
      shotsIncluded: allShots.length,
      totalShots: allShots.length,
      trimmedText: false,
      truncatedShots: false,
    };
  }

  // Pass 2: Trim per-shot prose tips to preserve 100% of numeric metrics + active plan
  url = await build(allShots, false, true);
  if (url.length <= MAX_QR_URL_CHARS) {
    return {
      url,
      shotsIncluded: allShots.length,
      totalShots: allShots.length,
      trimmedText: true,
      truncatedShots: false,
    };
  }

  // Pass 3: Keep most recent shots that fit comfortably inside QR scan limit
  let count = Math.min(allShots.length, 45);
  while (count > 5) {
    url = await build(allShots.slice(-count), false, count <= 30);
    if (url.length <= MAX_QR_URL_CHARS) break;
    count = Math.max(5, count - 6);
  }

  return {
    url,
    shotsIncluded: count,
    totalShots: allShots.length,
    trimmedText: true,
    truncatedShots: count < allShots.length,
  };
}

export async function decodeHandoffHash(
  hash: string
): Promise<HandoffPayload | null> {
  const match = hash.match(/handoff=([A-Za-z0-9_-]+)/);
  if (!match) return null;

  try {
    const json = await decompressString(match[1]);
    const wire = JSON.parse(json) as WirePayload;
    if (!wire || wire.v !== 1) return null;

    const result: HandoffPayload = {
      kind: wire.k === 'p' ? 'plan' : 'session',
    };

    if (wire.sess) {
      const shots = (wire.sh || []).map((w) => unpackShot(w, wire.sess!.id));
      result.session = {
        id: wire.sess.id,
        title: wire.sess.ti,
        mode: wire.sess.m === 'c' ? 'course' : 'range',
        startedAt: wire.sess.sa,
        endedAt: wire.sess.ea ?? wire.sess.sa,
        shotCount: shots.length,
        debrief: wire.sess.db,
      };
      result.shots = shots;
    }

    if (wire.pl) {
      result.activePlan = wire.pl;
    }

    return result;
  } catch {
    return null;
  }
}
