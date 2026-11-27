import type {
  DeliveryFinding,
  GolferProfile,
  Handedness,
  PlanVerification,
  RankedLeak,
  SessionClassification,
  SessionRecord,
  ShotRecord,
  TrainingPlan,
  UnitSystem,
} from '../types';
import { matchDrillsForLeak } from '../data/drillLibrary';

// Thresholds inspired by bjornj12/golf-coach deterministic core (MIT)
const WARMUP_MAX_STROKES = 8;
const WARMUP_MAX_MINUTES = 5;
const FULL_STROKES = 35;
const FULL_MINUTES = 25;
const FULL_CLUBS = 4;

// Reference efficiency windows
const DRIVER_SPIN_WINDOW: [number, number] = [2000, 2800];
const DRIVER_AOA_WINDOW: [number, number] = [1.5, 5.0];

// Lateral dispersion sigma bands (in meters; auto-scaled for yards)
const DISPERSION_BAND_METERS = {
  driving: [15, 45] as [number, number],
  approach: [8, 25] as [number, number],
};

function avg(nums: number[], digits = 1): number | undefined {
  if (nums.length === 0) return undefined;
  return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(digits));
}

function stdDev(nums: number[]): number | undefined {
  if (nums.length < 2) return undefined;
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance = nums.reduce((acc, x) => acc + (x - mean) ** 2, 0) / nums.length;
  return Number(Math.sqrt(variance).toFixed(1));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Normalizes TrackMan OCR, CSV, and user bag club names into one canonical display name
 * (e.g., "7i", "7Iron", "IRON7", "7 iron" -> "7 Iron").
 */
export function canonicalClubName(raw?: string): string {
  if (!raw) return 'Unspecified';
  const s = raw.trim().toUpperCase().replace(/[\s\-_]/g, '');
  if (!s) return 'Unspecified';

  if (s === 'DR' || s.includes('DRIVER') || s === '1W' || s === 'WOOD1') return 'Driver';
  if (s.includes('PUTTER') || s === 'PT') return 'Putter';
  if (s === 'PW' || s.includes('PITCHING')) return 'Pitching Wedge';
  if (s === 'GW' || s === 'AW' || s.includes('GAP') || s.includes('APPROACH') || s.includes('50')) {
    return 'Gap Wedge';
  }
  if (s === 'SW' || s.includes('SAND') || s.includes('56')) return 'Sand Wedge';
  if (s === 'LW' || s.includes('LOB') || s.includes('60')) return 'Lob Wedge';

  const loft = s.match(/^(?:WEDGE)?(48|50|52|54|56|58|60)°?$/);
  if (loft) return `${loft[1]}° Wedge`;

  const wood = s.match(/^(?:WOOD(\d)|(\d)W|(\d)WOOD)$/);
  if (wood) return `${wood[1] || wood[2] || wood[3]} Wood`;

  const hybrid = s.match(/^(?:HYBRID(\d)|(\d)H|(\d)HYBRID)$/);
  if (hybrid) return `${hybrid[1] || hybrid[2] || hybrid[3]} Hybrid`;

  const iron = s.match(/^(?:IRON(\d)|(\d)I|(\d)IRON)$/);
  if (iron) return `${iron[1] || iron[2] || iron[3]} Iron`;

  return raw.trim();
}

export function isDriverClub(club?: string): boolean {
  const c = canonicalClubName(club).toLowerCase();
  return c === 'driver';
}

export function isApproachClub(club?: string): boolean {
  const c = canonicalClubName(club).toLowerCase();
  return (
    c.includes('iron') ||
    c.includes('wedge') ||
    c.includes('hybrid')
  );
}

/**
 * Classifies a session as game / serious practice / warmup / other.
 * Prevents short 5-ball warm-ups from distorting long-term improvement stats.
 */
export function classifySession(
  session: SessionRecord,
  shots: ShotRecord[]
): SessionClassification {
  if (session.mode === 'course') {
    return {
      category: 'game',
      seriousness: 1,
      isImprovementAttempt: false,
      reason: 'Virtual course play (scored as a round, not mechanical range work)',
      durationMinutes: null,
    };
  }

  const valid = shots.filter(
    (s) => s.screenType !== 'course_setup' && s.screenType !== 'non_shot'
  );
  const n = valid.length;
  if (n === 0) {
    return {
      category: 'other',
      seriousness: 0,
      isImprovementAttempt: false,
      reason: 'No tracked shots recorded',
      durationMinutes: null,
    };
  }

  let durationMinutes: number | null = null;
  if (valid.length >= 2) {
    const times = valid.map((s) => s.timestamp);
    const spanMs = Math.max(...times) - Math.min(...times);
    // CSV imports often stamp synthetic 1s gaps — treat <=30s synthetic spans as unknown duration
    if (spanMs > 30_000) {
      durationMinutes = Math.round(spanMs / 60_000);
    }
  }

  const clubs = new Set(valid.map((s) => canonicalClubName(s.metrics.club)));
  const sStrokes = Math.min(n / FULL_STROKES, 1);
  const sMinutes = Math.min((durationMinutes ?? 0) / FULL_MINUTES, 1);
  const sClubs = Math.min(clubs.size / FULL_CLUBS, 1);
  const seriousness = Number((0.55 * sStrokes + 0.25 * sMinutes + 0.2 * sClubs).toFixed(2));

  if (n < WARMUP_MAX_STROKES || (durationMinutes !== null && durationMinutes < WARMUP_MAX_MINUTES && n < 12)) {
    return {
      category: 'warmup',
      seriousness,
      isImprovementAttempt: false,
      reason: `${n} shots${durationMinutes != null ? ` in ${durationMinutes}m` : ''} — warm-up / quick check`,
      durationMinutes,
    };
  }

  return {
    category: 'serious',
    seriousness,
    isImprovementAttempt: true,
    reason: `${n} shots across ${clubs.size} club${clubs.size === 1 ? '' : 's'} — serious practice`,
    durationMinutes,
  };
}

/**
 * Computes factual TrackMan delivery findings against reference efficiency windows.
 */
export function computeDeliveryFindings(
  shots: ShotRecord[],
  handedness: Handedness
): DeliveryFinding[] {
  const findings: DeliveryFinding[] = [];
  const driverShots = shots.filter(
    (s) => s.screenType !== 'course_setup' && isDriverClub(s.metrics.club)
  );
  const rhSign = handedness === 'right' ? 1 : -1;

  if (driverShots.length > 0) {
    const paths = driverShots
      .map((s) => s.metrics.clubPath)
      .filter((v): v is number => v != null);
    const avgPath = avg(paths);
    if (avgPath != null) {
      const dir =
        avgPath * rhSign > 0.5
          ? 'in-to-out'
          : avgPath * rhSign < -0.5
            ? 'out-to-in'
            : 'neutral';
      findings.push({
        skillArea: 'driving',
        metric: 'club_path',
        value: avgPath,
        unit: '°',
        inWindow: Math.abs(avgPath) <= 2.5,
        detail: `${Math.abs(avgPath)}° ${dir}`,
      });
    }

    const f2ps = driverShots
      .map((s) =>
        s.metrics.faceToPath ??
        (s.metrics.faceAngle != null && s.metrics.clubPath != null
          ? Number((s.metrics.faceAngle - s.metrics.clubPath).toFixed(1))
          : undefined)
      )
      .filter((v): v is number => v != null);
    const avgF2P = avg(f2ps);
    if (avgF2P != null) {
      const rel =
        avgF2P * rhSign > 0.5
          ? 'open to path (fade/slice)'
          : avgF2P * rhSign < -0.5
            ? 'closed to path (draw/hook)'
            : 'square to path';
      findings.push({
        skillArea: 'driving',
        metric: 'face_to_path',
        value: avgF2P,
        unit: '°',
        inWindow: Math.abs(avgF2P) <= 2.0,
        detail: `${Math.abs(avgF2P)}° ${rel}`,
      });
    }

    const spins = driverShots
      .map((s) => s.metrics.spinRate)
      .filter((v): v is number => v != null);
    const avgSpin = avg(spins, 0);
    if (avgSpin != null) {
      const [lo, hi] = DRIVER_SPIN_WINDOW;
      const inWindow = avgSpin >= lo && avgSpin <= hi;
      findings.push({
        skillArea: 'driving',
        metric: 'spin_rate',
        value: avgSpin,
        unit: 'rpm',
        inWindow,
        detail:
          avgSpin > hi
            ? `${avgSpin - hi} rpm above ${lo}–${hi} window`
            : avgSpin < lo
              ? `${lo - avgSpin} rpm below ${lo}–${hi} window`
              : `in ${lo}–${hi} rpm window`,
      });
    }

    const aoas = driverShots
      .map((s) => s.metrics.attackAngle)
      .filter((v): v is number => v != null);
    const avgAoA = avg(aoas);
    if (avgAoA != null) {
      const [lo, hi] = DRIVER_AOA_WINDOW;
      findings.push({
        skillArea: 'driving',
        metric: 'attack_angle',
        value: avgAoA,
        unit: '°',
        inWindow: avgAoA >= lo && avgAoA <= hi,
        detail:
          avgAoA < lo
            ? `hitting down/level (below +${lo}° to +${hi}° up-attack window)`
            : avgAoA > hi
              ? `above +${hi}° window`
              : `in +${lo}° to +${hi}° window`,
      });
    }
  }

  return findings;
}

/**
 * Deterministically ranks the golfer's biggest stroke leaks across all tracked shots.
 */
export function rankBiggestLeaks(
  shots: ShotRecord[],
  handedness: Handedness,
  units: UnitSystem
): RankedLeak[] {
  const valid = shots.filter(
    (s) => s.screenType !== 'course_setup' && s.screenType !== 'non_shot'
  );
  if (valid.length === 0) return [];

  const distUnit = units === 'metric' ? 'm' : 'yd';
  const unitFactor = units === 'metric' ? 1 : 1.0936;
  const leaks: Omit<RankedLeak, 'rank'>[] = [];

  // 1. Driving leak (lateral dispersion sigma OR driver F2P / spin inefficiency)
  const driverShots = valid.filter((s) => isDriverClub(s.metrics.club));
  if (driverShots.length >= 2) {
    const sides = driverShots
      .map((s) => s.metrics.sideTotal)
      .filter((v): v is number => v != null);
    const f2ps = driverShots
      .map((s) => s.metrics.faceToPath)
      .filter((v): v is number => v != null);
    const spins = driverShots
      .map((s) => s.metrics.spinRate)
      .filter((v): v is number => v != null);

    const sideSigma = stdDev(sides);
    const absSideAvg = avg(sides.map((v) => Math.abs(v)));
    const absF2PAvg = avg(f2ps.map((v) => Math.abs(v)));
    const avgSpin = avg(spins, 0);

    const [lo, hi] = [
      DISPERSION_BAND_METERS.driving[0] * unitFactor,
      DISPERSION_BAND_METERS.driving[1] * unitFactor,
    ];
    const dispSeverity =
      sideSigma != null
        ? clamp01((Math.max(sideSigma, absSideAvg ?? 0) - lo) / (hi - lo))
        : 0;
    const f2pSeverity = absF2PAvg != null ? clamp01((absF2PAvg - 1.8) / 5.5) : 0;
    const spinSeverity = avgSpin != null && avgSpin > 2800 ? clamp01((avgSpin - 2800) / 1400) : 0;

    const severity = Number(Math.max(dispSeverity, f2pSeverity, spinSeverity).toFixed(2));
    if (severity > 0.12) {
      const isSpinLed = spinSeverity >= f2pSeverity && (avgSpin ?? 0) > 3000;
      leaks.push({
        skillArea: 'driving',
        severity,
        categoryKey: isSpinLed ? 'driver-launch' : 'start-line-face-control',
        headline: isSpinLed
          ? `Driver high spin (${avgSpin} rpm) robbing carry`
          : `Driver lateral dispersion (${absSideAvg ?? sideSigma ?? '--'}${distUnit} off-line)`,
        basis: [
          absF2PAvg != null ? `Avg |Face-to-Path| ${absF2PAvg}°` : null,
          avgSpin != null ? `Avg Spin ${avgSpin} rpm` : null,
          sideSigma != null ? `σ ${sideSigma}${distUnit}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      });
    }
  }

  // 2. Approach / Iron dispersion & strike leak
  const approachShots = valid.filter((s) => isApproachClub(s.metrics.club));
  if (approachShots.length >= 2) {
    const sides = approachShots
      .map((s) => s.metrics.sideTotal)
      .filter((v): v is number => v != null);
    const f2ps = approachShots
      .map((s) => s.metrics.faceToPath)
      .filter((v): v is number => v != null);
    const smashes = approachShots
      .map((s) => s.metrics.smashFactor)
      .filter((v): v is number => v != null);

    const sideSigma = stdDev(sides);
    const absSideAvg = avg(sides.map((v) => Math.abs(v)));
    const absF2PAvg = avg(f2ps.map((v) => Math.abs(v)));
    const avgSmash = avg(smashes, 2);

    const [lo, hi] = [
      DISPERSION_BAND_METERS.approach[0] * unitFactor,
      DISPERSION_BAND_METERS.approach[1] * unitFactor,
    ];
    const dispSeverity =
      sideSigma != null
        ? clamp01((Math.max(sideSigma, absSideAvg ?? 0) - lo) / (hi - lo))
        : 0;
    const f2pSeverity = absF2PAvg != null ? clamp01((absF2PAvg - 1.6) / 4.5) : 0;
    const strikeSeverity = avgSmash != null && avgSmash < 1.33 ? clamp01((1.35 - avgSmash) / 0.14) : 0;

    const severity = Number(Math.max(dispSeverity, f2pSeverity, strikeSeverity).toFixed(2));
    if (severity > 0.12) {
      const isStrikeLed = strikeSeverity > dispSeverity && strikeSeverity > f2pSeverity;
      leaks.push({
        skillArea: 'approach',
        severity,
        categoryKey: isStrikeLed ? 'strike-low-point' : 'dispersion-irons',
        headline: isStrikeLed
          ? `Iron contact quality (avg smash ${avgSmash?.toFixed(2)})`
          : `Approach spread (${absSideAvg ?? sideSigma ?? '--'}${distUnit} off-line)`,
        basis: [
          absF2PAvg != null ? `Avg |Face-to-Path| ${absF2PAvg}°` : null,
          avgSmash != null ? `Avg Smash ${avgSmash.toFixed(2)}` : null,
          sideSigma != null ? `σ ${sideSigma}${distUnit}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      });
    }
  }

  // 3. Bag Gapping check (overlaps < 9m or holes > 20m across adjacent clubs with >=2 shots)
  const carryByClub = new Map<string, number[]>();
  for (const s of valid) {
    if (s.metrics.carry == null || !s.metrics.club) continue;
    const c = canonicalClubName(s.metrics.club);
    const arr = carryByClub.get(c) || [];
    arr.push(s.metrics.carry);
    carryByClub.set(c, arr);
  }
  const clubAvgs = Array.from(carryByClub.entries())
    .filter(([, vals]) => vals.length >= 2)
    .map(([club, vals]) => ({ club, carry: avg(vals)! }))
    .sort((a, b) => b.carry - a.carry);

  const overlapFloor = 8.5 * unitFactor;
  for (let i = 0; i < clubAvgs.length - 1; i++) {
    const gap = Number((clubAvgs[i].carry - clubAvgs[i + 1].carry).toFixed(1));
    if (gap < overlapFloor) {
      leaks.push({
        skillArea: 'gapping',
        severity: 0.42,
        categoryKey: 'gapping',
        headline: `Club overlap: ${clubAvgs[i].club} & ${clubAvgs[i + 1].club} (${gap}${distUnit} apart)`,
        basis: `${clubAvgs[i].club} ${clubAvgs[i].carry}${distUnit} vs ${clubAvgs[i + 1].club} ${clubAvgs[i + 1].carry}${distUnit}`,
      });
      break;
    }
  }

  // Ensure handedness-aware delivery note is accounted for if no dispersion data existed yet
  if (leaks.length === 0 && valid.length >= 2) {
    const findings = computeDeliveryFindings(valid, handedness);
    const worst = findings.find((f) => f.inWindow === false);
    if (worst) {
      leaks.push({
        skillArea: worst.skillArea,
        severity: 0.55,
        categoryKey:
          worst.metric === 'spin_rate' || worst.metric === 'attack_angle'
            ? 'driver-launch'
            : 'start-line-face-control',
        headline: `Driver ${worst.metric.replace(/_/g, ' ')}: ${worst.value}${worst.unit}`,
        basis: worst.detail,
      });
    }
  }

  return leaks
    .sort((a, b) => b.severity - a.severity)
    .map((l, idx) => ({ ...l, rank: idx + 1 }));
}

/**
 * Builds a deterministic next-bay Training Plan from the #1 ranked leak (works 100% offline,
 * or serves as structured baseline enhanced by Gemini).
 */
export function buildDeterministicTrainingPlan(
  allShots: ShotRecord[],
  profile: GolferProfile
): TrainingPlan {
  const leaks = rankBiggestLeaks(allShots, profile.handedness, profile.units);
  const top = leaks[0];
  const now = Date.now();

  const categoryKey = top?.categoryKey || 'start-line-face-control';
  const targetClub =
    top?.skillArea === 'driving'
      ? 'Driver'
      : top?.skillArea === 'approach'
        ? '7 Iron'
        : '7 Iron';

  const { bayDrill, homeDrill, courseDrill } = matchDrillsForLeak(categoryKey);

  // Compute baseline values on targetClub from recent shots
  const targetShots = allShots.filter(
    (s) => canonicalClubName(s.metrics.club).toLowerCase() === targetClub.toLowerCase()
  );
  const baseF2P = avg(
    targetShots
      .map((s) => s.metrics.faceToPath)
      .filter((v): v is number => v != null)
      .map((v) => Math.abs(v))
  );
  const basePath = avg(
    targetShots
      .map((s) => s.metrics.clubPath)
      .filter((v): v is number => v != null)
  );
  const baseSpin = avg(
    targetShots
      .map((s) => s.metrics.spinRate)
      .filter((v): v is number => v != null),
    0
  );
  const baseSmash = avg(
    targetShots
      .map((s) => s.metrics.smashFactor)
      .filter((v): v is number => v != null),
    2
  );

  const targets: TrainingPlan['targets'] =
    targetClub === 'Driver'
      ? [
          {
            metric: 'faceToPath',
            label: 'Face-to-Path',
            min: -2.0,
            max: 2.0,
            unit: '°',
            baseline: baseF2P,
          },
          {
            metric: 'spinRate',
            label: 'Driver Spin',
            min: 2000,
            max: 2800,
            unit: ' rpm',
            baseline: baseSpin,
          },
          {
            metric: 'clubPath',
            label: 'Club Path',
            min: -2.0,
            max: 3.0,
            unit: '°',
            baseline: basePath,
          },
        ]
      : [
          {
            metric: 'faceToPath',
            label: 'Face-to-Path',
            min: -1.8,
            max: 1.8,
            unit: '°',
            baseline: baseF2P,
          },
          {
            metric: 'clubPath',
            label: 'Club Path',
            min: -2.0,
            max: 2.5,
            unit: '°',
            baseline: basePath,
          },
          {
            metric: 'smashFactor',
            label: 'Iron Smash',
            min: 1.34,
            max: 1.44,
            unit: '',
            baseline: baseSmash,
          },
        ];

  return {
    id: `plan_${now}`,
    createdAt: now,
    status: 'pending',
    title: top ? `Fix #1 Leak: ${top.headline}` : 'Neutral Path & Face Control Plan',
    targetClub,
    focus: top ? [top.skillArea, top.categoryKey] : ['approach', 'start-line-face-control'],
    diagnosis: top
      ? `${top.headline} — ${top.basis}.`
      : 'Build a repeatable start-line and tight face-to-path window in your next bay session.',
    targets,
    blocks: [
      {
        name: bayDrill.name,
        where: 'range',
        club: targetClub,
        reps: '15 balls (reset every shot)',
        detail: bayDrill.whatToDo,
        goal: bayDrill.targetGoal,
        videoUrl: bayDrill.videoUrl,
      },
      {
        name: homeDrill.name,
        where: 'home',
        club: targetClub,
        reps: '15–20 slow reps tonight (no ball)',
        detail: homeDrill.whatToDo,
        goal: homeDrill.targetGoal,
        videoUrl: homeDrill.videoUrl,
      },
      {
        name: courseDrill.name,
        where: 'course',
        reps: 'Next 9 simulated holes',
        detail: courseDrill.whatToDo,
        goal: courseDrill.targetGoal,
      },
    ],
  };
}

/**
 * Automatically grades a saved TrainingPlan against a TrackMan session!
 */
export function verifyPlanAgainstSession(
  plan: TrainingPlan,
  session: SessionRecord,
  sessionShots: ShotRecord[]
): PlanVerification {
  const targetCanon = canonicalClubName(plan.targetClub).toLowerCase();
  const matching = sessionShots.filter(
    (s) =>
      s.screenType !== 'course_setup' &&
      s.screenType !== 'non_shot' &&
      canonicalClubName(s.metrics.club).toLowerCase() === targetCanon
  );

  // If no exact club match, fall back to all valid shots in session when >=3 shots exist
  const pool =
    matching.length >= 2
      ? matching
      : sessionShots.filter(
          (s) => s.screenType !== 'course_setup' && s.screenType !== 'non_shot'
        );

  if (pool.length < 2) {
    return {
      verifiedAt: Date.now(),
      sessionId: session.id,
      sessionTitle: session.title,
      shotsEvaluated: pool.length,
      status: 'insufficient_data',
      summary: `Need at least 2 ${plan.targetClub} shots in a session to grade this plan.`,
      checks: [],
    };
  }

  const checks: PlanVerification['checks'] = [];
  let passCount = 0;

  for (const t of plan.targets) {
    let values: number[] = [];
    if (t.metric === 'clubPath') {
      values = pool.map((s) => s.metrics.clubPath).filter((v): v is number => v != null);
    } else if (t.metric === 'faceToPath') {
      values = pool.map((s) => s.metrics.faceToPath).filter((v): v is number => v != null);
    } else if (t.metric === 'smashFactor') {
      values = pool.map((s) => s.metrics.smashFactor).filter((v): v is number => v != null);
    } else if (t.metric === 'attackAngle') {
      values = pool.map((s) => s.metrics.attackAngle).filter((v): v is number => v != null);
    } else if (t.metric === 'spinRate') {
      values = pool.map((s) => s.metrics.spinRate).filter((v): v is number => v != null);
    } else if (t.metric === 'dispersion') {
      values = pool
        .map((s) => s.metrics.sideTotal)
        .filter((v): v is number => v != null)
        .map((v) => Math.abs(v));
    }

    if (values.length === 0) continue;
    const digits = t.metric === 'smashFactor' ? 2 : t.metric === 'spinRate' ? 0 : 1;
    const cur = avg(values, digits)!;
    const passed =
      (t.min == null || cur >= t.min) && (t.max == null || cur <= t.max);
    if (passed) passCount++;

    const targetStr =
      t.min != null && t.max != null
        ? `${t.min} to ${t.max}${t.unit}`
        : t.min != null
          ? `≥ ${t.min}${t.unit}`
          : `≤ ${t.max}${t.unit}`;

    checks.push({
      label: t.label,
      baseline: t.baseline != null ? `${t.baseline}${t.unit}` : undefined,
      current: `${cur > 0 && t.unit === '°' ? '+' : ''}${cur}${t.unit}`,
      target: targetStr,
      passed,
    });
  }

  const total = checks.length;
  const status: PlanVerification['status'] =
    total === 0
      ? 'insufficient_data'
      : passCount === total
        ? 'passed'
        : passCount >= Math.ceil(total / 2)
          ? 'improving'
          : 'needs_work';

  const summary =
    status === 'passed'
      ? `Plan crushed! Hit all ${passCount}/${total} TrackMan targets across ${pool.length} ${matching.length >= 2 ? plan.targetClub : ''} shots.`
      : status === 'improving'
        ? `Solid progress — met ${passCount}/${total} TrackMan targets across ${pool.length} shots. One more bay session will lock it in.`
        : status === 'needs_work'
          ? `Met ${passCount}/${total} targets across ${pool.length} shots. Rehearse the at-home no-ball drill before your next session.`
          : 'Not enough matching TrackMan delivery metrics in this session to grade.';

  return {
    verifiedAt: Date.now(),
    sessionId: session.id,
    sessionTitle: session.title,
    shotsEvaluated: pool.length,
    status,
    summary,
    checks,
  };
}
