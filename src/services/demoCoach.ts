import type {
  CoachFeedback,
  CourseContext,
  GolferProfile,
  SessionDebrief,
  ShotRecord,
  SimMode,
  TrackManMetrics,
} from '../types';

export interface DemoShotScenario {
  mode: SimMode;
  screenType: CoachFeedback['screenType'];
  metrics: TrackManMetrics;
  courseContext?: CourseContext;
  trajectoryCurve: number; // -1 left hook, +1 right slice
  label: string;
}

export const DEMO_SCENARIOS: DemoShotScenario[] = [
  {
    mode: 'range',
    screenType: 'range_shot',
    label: '7-Iron · Out-to-In Pull-Fade',
    trajectoryCurve: 0.45,
    metrics: {
      club: '7 Iron',
      carry: 147,
      total: 154,
      ballSpeed: 111.4,
      clubSpeed: 84.2,
      smashFactor: 1.32,
      launchAngle: 17.8,
      clubPath: -4.2,
      faceAngle: -0.6,
      faceToPath: 3.6,
      attackAngle: -3.4,
      spinRate: 6840,
      sideTotal: 14,
      apex: 89,
    },
  },
  {
    mode: 'range',
    screenType: 'range_shot',
    label: '7-Iron · Striped Center Strike',
    trajectoryCurve: -0.08,
    metrics: {
      club: '7 Iron',
      carry: 159,
      total: 166,
      ballSpeed: 116.8,
      clubSpeed: 85.1,
      smashFactor: 1.37,
      launchAngle: 16.4,
      clubPath: 1.1,
      faceAngle: 0.2,
      faceToPath: -0.9,
      attackAngle: -4.1,
      spinRate: 6420,
      sideTotal: -2,
      apex: 94,
    },
  },
  {
    mode: 'range',
    screenType: 'range_shot',
    label: 'Driver · High-Spin Slice (Steep AoA)',
    trajectoryCurve: 0.85,
    metrics: {
      club: 'Driver',
      carry: 214,
      total: 226,
      ballSpeed: 143.2,
      clubSpeed: 101.4,
      smashFactor: 1.41,
      launchAngle: 10.6,
      clubPath: -5.1,
      faceAngle: 1.8,
      faceToPath: 6.9,
      attackAngle: -2.4,
      spinRate: 3680,
      sideTotal: 34,
      apex: 97,
    },
  },
  {
    mode: 'range',
    screenType: 'range_shot',
    label: 'Driver · Neutralized Draw',
    trajectoryCurve: -0.22,
    metrics: {
      club: 'Driver',
      carry: 244,
      total: 267,
      ballSpeed: 151.6,
      clubSpeed: 102.3,
      smashFactor: 1.48,
      launchAngle: 13.1,
      clubPath: 2.3,
      faceAngle: 0.9,
      faceToPath: -1.4,
      attackAngle: 2.6,
      spinRate: 2340,
      sideTotal: -5,
      apex: 102,
    },
  },
  {
    mode: 'course',
    screenType: 'course_setup',
    label: 'Hole 7 · Par 4 Approach (154yd Into Wind)',
    trajectoryCurve: 0,
    metrics: {},
    courseContext: {
      hole: 7,
      par: 4,
      distanceToPin: 154,
      elevation: '+14 ft uphill',
      wind: '11 mph headwind',
      lie: 'Fairway (100%)',
      hazards: 'Water short-right, bunker left',
    },
  },
  {
    mode: 'course',
    screenType: 'course_shot',
    label: 'Hole 7 · 6-Iron Approach to 11 ft',
    trajectoryCurve: 0.12,
    metrics: {
      club: '6 Iron',
      carry: 165,
      total: 169,
      ballSpeed: 121.0,
      clubSpeed: 88.2,
      smashFactor: 1.37,
      launchAngle: 14.9,
      clubPath: 0.8,
      faceAngle: 0.5,
      faceToPath: -0.3,
      attackAngle: -3.8,
      spinRate: 5750,
      sideTotal: -3,
    },
    courseContext: {
      hole: 7,
      par: 4,
      distanceToPin: 154,
      elevation: '+14 ft uphill',
      wind: '11 mph headwind',
      lie: 'Fairway',
    },
  },
  {
    mode: 'course',
    screenType: 'course_setup',
    label: 'Hole 12 · Par 3 (176yd Light Rough / Tailwind)',
    trajectoryCurve: 0,
    metrics: {},
    courseContext: {
      hole: 12,
      par: 3,
      distanceToPin: 176,
      elevation: '-10 ft downhill',
      wind: '8 mph helping left-to-right',
      lie: 'Tee Box',
      hazards: 'Deep bunker long-right',
    },
  },
];

/**
 * Draws a realistic TrackMan Performance Studio (TPS) screen onto a canvas
 * so users can test ROI calibration, pixel-diff auto-trigger, and even real Gemini OCR at home!
 */
export function renderDemoTrackManScreen(
  canvas: HTMLCanvasElement,
  scenario: DemoShotScenario,
  shotIndex: number,
  units: GolferProfile['units']
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const distUnit = units === 'metric' ? 'm' : 'yds';
  const speedUnit = units === 'metric' ? 'km/h' : 'mph';

  // Sky / range backdrop
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.52);
  sky.addColorStop(0, '#0d1b2a');
  sky.addColorStop(1, '#264653');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H * 0.52);

  // Fairway / range turf
  const turf = ctx.createLinearGradient(0, H * 0.45, 0, H);
  turf.addColorStop(0, '#1b4332');
  turf.addColorStop(0.55, '#143124');
  turf.addColorStop(1, '#09110d');
  ctx.fillStyle = turf;
  ctx.fillRect(0, H * 0.45, W, H * 0.55);

  // Fairway perspective lines
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W * 0.5, H * 0.46);
  ctx.lineTo(W * 0.12, H * 0.72);
  ctx.moveTo(W * 0.5, H * 0.46);
  ctx.lineTo(W * 0.88, H * 0.72);
  ctx.stroke();

  // Top TrackMan HUD bar
  ctx.fillStyle = 'rgba(8, 12, 14, 0.86)';
  ctx.fillRect(0, 0, W, H * 0.11);

  // TrackMan Orange Accent
  ctx.fillStyle = '#f97316';
  ctx.fillRect(16, 12, 6, H * 0.11 - 24);

  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(H * 0.036)}px system-ui, sans-serif`;
  ctx.fillText(
    scenario.mode === 'range'
      ? `TRACKMAN RANGE · SHOT #${shotIndex + 1}`
      : `TRACKMAN VIRTUAL GOLF · HOLE ${scenario.courseContext?.hole ?? 1} (PAR ${scenario.courseContext?.par ?? 4})`,
    32,
    H * 0.068
  );

  // Right HUD pill
  const rightLabel =
    scenario.metrics.club ||
    (scenario.courseContext?.distanceToPin
      ? `${scenario.courseContext.distanceToPin} ${distUnit} TO PIN`
      : 'READY');
  ctx.fillStyle = '#f97316';
  ctx.font = `bold ${Math.round(H * 0.034)}px system-ui, sans-serif`;
  const textW = ctx.measureText(rightLabel).width;
  ctx.fillText(rightLabel, W - textW - 22, H * 0.068);

  // Virtual Course context panel (top-left below header)
  if (scenario.courseContext) {
    const cc = scenario.courseContext;
    ctx.fillStyle = 'rgba(10, 14, 18, 0.84)';
    ctx.fillRect(18, H * 0.14, W * 0.43, H * 0.36);
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, H * 0.14, W * 0.43, H * 0.36);

    ctx.fillStyle = '#f97316';
    ctx.font = `bold ${Math.round(H * 0.055)}px system-ui, sans-serif`;
    ctx.fillText(
      `${cc.distanceToPin ?? '--'} ${distUnit}`,
      32,
      H * 0.22
    );

    ctx.fillStyle = '#e5e7eb';
    ctx.font = `600 ${Math.round(H * 0.03)}px system-ui, sans-serif`;
    const lines = [
      cc.elevation ? `Elev: ${cc.elevation}` : null,
      cc.wind ? `Wind: ${cc.wind}` : null,
      cc.lie ? `Lie: ${cc.lie}` : null,
      cc.hazards ? `Hazard: ${cc.hazards}` : null,
    ].filter(Boolean) as string[];
    lines.forEach((line, idx) => {
      ctx.fillText(line, 32, H * (0.28 + idx * 0.058));
    });
  }

  // Ball tracer arc if it's a shot
  if (scenario.screenType !== 'course_setup') {
    const startX = W * 0.5;
    const startY = H * 0.63;
    const endX = W * (0.5 + scenario.trajectoryCurve * 0.28);
    const endY = H * 0.47;
    const ctrlX = W * (0.5 + scenario.trajectoryCurve * 0.06);
    const ctrlY = H * 0.16;

    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(endX, endY, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bottom TrackMan TPS Data Tiles Strip (where ROI box naturally sits!)
  const tileTop = H * 0.69;
  const tileH = H * 0.24;
  ctx.fillStyle = 'rgba(7, 10, 12, 0.92)';
  ctx.fillRect(W * 0.05, tileTop, W * 0.9, tileH);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(W * 0.05, tileTop, W * 0.9, tileH);

  const m = scenario.metrics;
  const tiles: Array<{ label: string; value: string; unit: string }> =
    scenario.screenType === 'course_setup'
      ? [
          { label: 'TO PIN', value: `${scenario.courseContext?.distanceToPin ?? '--'}`, unit: distUnit },
          { label: 'ELEVATION', value: scenario.courseContext?.elevation?.split(' ')[0] || '0', unit: 'ft' },
          { label: 'WIND', value: scenario.courseContext?.wind?.split(' ')[0] || '0', unit: speedUnit },
          { label: 'LIE', value: scenario.courseContext?.lie?.split(' ')[0] || 'FWY', unit: '' },
          { label: 'PAR', value: `${scenario.courseContext?.par ?? 4}`, unit: `H${scenario.courseContext?.hole ?? 1}` },
        ]
      : [
          { label: 'CARRY', value: m.carry != null ? `${m.carry}` : '--', unit: distUnit },
          { label: 'BALL SPD', value: m.ballSpeed != null ? `${m.ballSpeed}` : '--', unit: speedUnit },
          { label: 'SMASH', value: m.smashFactor != null ? `${m.smashFactor.toFixed(2)}` : '--', unit: '' },
          { label: 'CLUB PATH', value: m.clubPath != null ? `${m.clubPath > 0 ? '+' : ''}${m.clubPath}°` : '--', unit: 'deg' },
          { label: 'FACE ANG', value: m.faceAngle != null ? `${m.faceAngle > 0 ? '+' : ''}${m.faceAngle}°` : '--', unit: 'deg' },
          { label: 'SPIN RATE', value: m.spinRate != null ? `${m.spinRate}` : '--', unit: 'rpm' },
        ];

  const colW = (W * 0.9) / tiles.length;
  tiles.forEach((tile, idx) => {
    const x = W * 0.05 + idx * colW;
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.moveTo(x, tileTop + 10);
      ctx.lineTo(x, tileTop + tileH - 10);
      ctx.stroke();
    }
    ctx.fillStyle = '#9ca3af';
    ctx.font = `700 ${Math.round(H * 0.025)}px system-ui, sans-serif`;
    ctx.fillText(tile.label, x + 12, tileTop + tileH * 0.28);

    ctx.fillStyle = idx === 0 ? '#f97316' : '#ffffff';
    ctx.font = `800 ${Math.round(H * 0.062)}px system-ui, sans-serif`;
    ctx.fillText(tile.value, x + 12, tileTop + tileH * 0.72);

    if (tile.unit) {
      ctx.fillStyle = '#6b7280';
      ctx.font = `600 ${Math.round(H * 0.022)}px system-ui, sans-serif`;
      ctx.fillText(tile.unit, x + 12, tileTop + tileH * 0.9);
    }
  });
}

/**
 * Local physics-based coach used when running Demo Mode without a Gemini API key
 * (or as an instant fallback for imported CSVs when offline).
 */
export function buildOfflineCoachFeedback(
  scenario: DemoShotScenario,
  profile: GolferProfile,
  recentShots: ShotRecord[]
): CoachFeedback {
  const m = scenario.metrics;
  const distUnit = profile.units === 'metric' ? 'm' : 'yd';

  if (scenario.screenType === 'course_setup' && scenario.courseContext) {
    const cc = scenario.courseContext;
    const dist = cc.distanceToPin ?? 150;
    const isHeadwind = /head/i.test(cc.wind || '');
    const isUphill = /\+/.test(cc.elevation || '');
    const playingDist = Math.round(dist + (isHeadwind ? 10 : -5) + (isUphill ? 5 : -3));
    const club =
      profile.clubs.reduce((best, c) =>
        Math.abs(c.targetCarry - playingDist) < Math.abs(best.targetCarry - playingDist)
          ? c
          : best
      ) || profile.clubs[5];

    return {
      detected: true,
      screenType: 'course_setup',
      shotQuality: 'solid',
      shouldSpeak: true,
      headline: `Hole ${cc.hole ?? '?'} · Plays ~${playingDist}${distUnit}`,
      tip: `With ${cc.wind || 'light wind'} and ${cc.elevation || 'flat terrain'}, this plays closer to ${playingDist} ${distUnit}. Take a smooth ${club.name} and favor the left-center of the green away from the hazard.`,
      drillOrAdjust: `Recommended: ${club.name} · Smooth 85% swing`,
      metrics: {},
      courseContext: {
        ...cc,
        recommendedClub: club.name,
        aimStrategy: 'Aim left-center of green to take water/bunker out of play',
      },
    };
  }

  const f2p = m.faceToPath ?? (m.faceAngle != null && m.clubPath != null ? Number((m.faceAngle - m.clubPath).toFixed(1)) : 0);
  const path = m.clubPath ?? 0;
  const smash = m.smashFactor ?? 1.35;
  const isDriver = /driver|dr/i.test(m.club || '');

  // Check multi-shot out-to-in pattern
  const recentOutToIn = recentShots
    .slice(-3)
    .filter((s) => (s.metrics.clubPath ?? 0) <= -3).length;

  if (Math.abs(f2p) >= 3.2) {
    const slicing = f2p > 0;
    const isTechnical = profile.coachingDepth === 'technical';
    const isBeginner = profile.coachingDepth === 'beginner';

    let tip = '';
    if (isBeginner) {
      tip = slicing
        ? 'That ball curved right because the clubface stayed slightly open. Let your arms release smoothly through the ball toward the target.'
        : 'That one turned left quickly. Keep your grip light and finish balanced toward the target.';
    } else if (isTechnical) {
      tip = `Club path was ${path > 0 ? '+' : ''}${path}° with Face-to-Path at ${f2p > 0 ? '+' : ''}${f2p}° (${m.spinRate ?? 'high'} rpm). Neutralize path toward -1° to +2° and keep face-to-path under 2°${isDriver && (m.attackAngle ?? 0) < 0 ? `; raise AoA from ${m.attackAngle}° into +2°` : ''}.`;
    } else {
      tip = slicing
        ? `Path swung ${Math.abs(path).toFixed(1)}° across it with an open face, causing the right curve. On the next one, feel your back stay facing the target a split second longer and swing out toward 1 o'clock.`
        : `Face closed down ${Math.abs(f2p).toFixed(1)}° relative to your path. Hold your finish slightly higher and feel the lead hand keep moving through the target.`;
    }

    return {
      detected: true,
      screenType: scenario.screenType,
      shotQuality: Math.abs(f2p) >= 5 ? 'miss' : 'tweak',
      shouldSpeak: true,
      headline: slicing
        ? `${m.club || 'Shot'} · ${Math.abs(f2p) >= 5 ? 'Slice' : 'Pull-Fade'} (${f2p > 0 ? '+' : ''}${f2p}° F2P)`
        : `${m.club || 'Shot'} · Left Curve (${f2p}° F2P)`,
      tip,
      drillOrAdjust: slicing
        ? isDriver
          ? 'Tee slightly higher · Swing out to 1 o’clock'
          : 'Feel trail elbow tucking in · Swing to right-center'
        : 'Lighter grip pressure · Rotate chest through impact',
      patternNote:
        recentOutToIn >= 2
          ? `${recentOutToIn + 1} straight swings with an out-to-in path`
          : undefined,
      metrics: m,
      courseContext: scenario.courseContext,
    };
  }

  return {
    detected: true,
    screenType: scenario.screenType,
    shotQuality: smash >= (isDriver ? 1.46 : 1.36) ? 'great' : 'solid',
    shouldSpeak: false, // Smart cadence stays quiet on striped shots!
    headline: `${m.club || 'Shot'} · Striped (${m.carry ?? '--'}${distUnit})`,
    tip: `Great strike — ${m.carry ?? '--'} ${distUnit} carry with a ${smash.toFixed(2)} smash factor and tight face-to-path (${f2p > 0 ? '+' : ''}${f2p}°). Bank that tempo and repeat it.`,
    drillOrAdjust: 'Keep the exact same tempo & setup',
    metrics: m,
    courseContext: scenario.courseContext,
  };
}

export function buildOfflineDebrief(
  shots: ShotRecord[],
  profile: GolferProfile
): SessionDebrief {
  const valid = shots.filter((s) => s.metrics.carry != null);
  const paths = valid.map((s) => s.metrics.clubPath).filter((v): v is number => v != null);
  const avgPath = paths.length
    ? Number((paths.reduce((a, b) => a + b, 0) / paths.length).toFixed(1))
    : 0;
  const f2ps = valid.map((s) => s.metrics.faceToPath).filter((v): v is number => v != null);
  const avgF2P = f2ps.length
    ? Number((f2ps.reduce((a, b) => a + b, 0) / f2ps.length).toFixed(1))
    : 0;

  return {
    generatedAt: Date.now(),
    summary: `Logged ${shots.length} shots (${valid.length} with carry metrics). Average club path was ${avgPath > 0 ? '+' : ''}${avgPath}° with average face-to-path of ${avgF2P > 0 ? '+' : ''}${avgF2P}°. Add your free Gemini API key in Settings for full AI-personalized debriefs.`,
    strengths: [
      `Consistent practice volume (${shots.length} tracked shots)`,
      valid.some((s) => s.shotQuality === 'great')
        ? 'You produced flush center strikes when path neutralized'
        : 'Solid baseline data collected for trend tracking',
    ],
    primaryLeak:
      avgF2P > 2
        ? `Open face-to-path (+${avgF2P}° avg) creating fade/slice dispersion and spin loss.`
        : avgF2P < -2
          ? `Closed face-to-path (${avgF2P}° avg) pulling shots left.`
          : 'Distance dispersion between center strikes and off-center hits.',
    drills: [
      'Gate Path Drill: Aim for 5 consecutive TrackMan shots with Club Path between -1.5° and +2.5°.',
      'Stock Tempo Ladder: Hit 3 shots each with PW, 7i, and Driver focusing on Smash Factor above target.',
    ],
    gappingNotes: `Units set to ${profile.units === 'metric' ? 'meters' : 'yards'}. Check the Club Trends tab to compare your real sim carries against your stock bag.`,
  };
}
