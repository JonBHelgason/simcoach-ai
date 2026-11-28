import type {
  ChatMessage,
  CoachFeedback,
  CourseContext,
  GolferProfile,
  GripCheckResult,
  SessionDebrief,
  SessionRecord,
  ShotRecord,
  SimMode,
  TrackManMetrics,
} from '../types';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface GeminiModelInfo {
  id: string;
  displayName: string;
}

export async function listAvailableGeminiModels(
  apiKey: string
): Promise<GeminiModelInfo[]> {
  const res = await fetch(
    `${GEMINI_BASE}?key=${encodeURIComponent(apiKey.trim())}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  const rawModels: Array<{
    name?: string;
    displayName?: string;
    supportedGenerationMethods?: string[];
  }> = Array.isArray(data?.models) ? data.models : [];

  return rawModels
    .filter(
      (m) =>
        m.name &&
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes('generateContent') &&
        /gemini/i.test(m.name) &&
        !/embedding|tts|imagen|veo|robotics|computer-use|audio-only/i.test(m.name)
    )
    .map((m) => ({
      id: m.name!.replace(/^models\//, ''),
      displayName: m.displayName || m.name!.replace(/^models\//, ''),
    }))
    .sort((a, b) => {
      // Prioritize newer Flash & Pro models at the top
      const score = (id: string) =>
        (/flash/i.test(id) ? 20 : /pro/i.test(id) ? 10 : 0) +
        (/gemini-3|gemini-4/i.test(id) ? 10 : /2\.5/i.test(id) ? 5 : 0) -
        (/lite/i.test(id) ? 2 : 0);
      return score(b.id) - score(a.id);
    });
}

interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

async function rawGeminiRequest(
  apiKey: string,
  model: string,
  parts: GeminiPart[],
  systemInstruction: string,
  temperature: number
): Promise<Response> {
  const endpoint = `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const body = {
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    generationConfig: {
      temperature,
      responseMimeType: 'application/json',
    },
  };

  return fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function callGeminiJson<T>(
  apiKey: string,
  model: string,
  parts: GeminiPart[],
  systemInstruction: string,
  temperature = 0.35,
  onModelFallback?: (workingModel: string) => void
): Promise<T> {
  let activeModel = model;
  let res = await rawGeminiRequest(
    apiKey,
    activeModel,
    parts,
    systemInstruction,
    temperature
  );

  // Auto-recover if the saved model was deprecated/retired OR has Free-Tier limit: 0 (e.g. Pro models on free keys)
  if (
    !res.ok &&
    (res.status === 404 || res.status === 400 || res.status === 403 || res.status === 429)
  ) {
    let errText = '';
    try {
      const clone = await res.clone().json();
      errText = clone?.error?.message || '';
    } catch {
      // ignore
    }
    const isModelUnavailable =
      /no longer available|not found|not supported|deprecated/i.test(errText);
    const isFreeTierZeroQuota =
      res.status === 429 && /limit:\s*0|free_tier/i.test(errText);

    if (isModelUnavailable || isFreeTierZeroQuota) {
      const candidates: string[] = [];
      // Always try fast Free-Tier Flash models first
      for (const preferred of [
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-3-flash-preview',
      ]) {
        if (preferred !== activeModel) candidates.push(preferred);
      }
      const liveModels = await listAvailableGeminiModels(apiKey);
      for (const m of liveModels) {
        if (
          m.id !== activeModel &&
          !candidates.includes(m.id) &&
          (!isFreeTierZeroQuota || /flash/i.test(m.id))
        ) {
          candidates.push(m.id);
        }
      }
      for (const fallback of candidates.slice(0, 4)) {
        const retry = await rawGeminiRequest(
          apiKey,
          fallback,
          parts,
          systemInstruction,
          temperature
        );
        if (retry.ok) {
          res = retry;
          activeModel = fallback;
          onModelFallback?.(fallback);
          break;
        }
      }
    }
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      detail = errJson?.error?.message || detail;
    } catch {
      // ignore
    }
    throw new Error(`Gemini API error (${activeModel}): ${detail}`);
  }

  const data = await res.json();
  const rawText: string | undefined =
    data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

export async function testGeminiKey(
  apiKey: string,
  model: string
): Promise<{ ok: boolean; message: string; models?: GeminiModelInfo[]; recommendedModel?: string }> {
  try {
    const models = await listAvailableGeminiModels(apiKey);
    const hasSelected = models.some((m) => m.id === model);
    let chosen = hasSelected ? model : models[0]?.id || 'gemini-2.5-flash';

    const res = await callGeminiJson<{ status: string }>(
      apiKey,
      chosen,
      [{ text: 'Reply with {"status":"ready"}' }],
      'Respond only with valid JSON.',
      0,
      (working) => {
        chosen = working;
      }
    );
    return {
      ok: Boolean(res?.status),
      models,
      recommendedModel: chosen !== model ? chosen : undefined,
      message:
        chosen !== model
          ? `Connected! Automatically switched to Free-Tier model: ${chosen}.`
          : `Connected to ${chosen} successfully.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Connection failed.',
    };
  }
}

function formatProfileContext(profile: GolferProfile): string {
  const distUnit = profile.units === 'metric' ? 'meters' : 'yards';
  const speedUnit = profile.units === 'metric' ? 'km/h' : 'mph';
  const bagStr = profile.clubs
    .map((c) => `${c.shortName}: ${c.targetCarry}${distUnit === 'meters' ? 'm' : 'yd'}`)
    .join(', ');

  const depthRules: Record<GolferProfile['coachingDepth'], string> = {
    beginner:
      'Use zero technical jargon. Focus on solid contact, simple setup/aim, and encouraging 1-sentence guidance.',
    practical:
      'Translate TrackMan D-plane numbers into ONE clear, actionable swing feel or caddie decision in 1–2 short spoken sentences. Mention at most 1–2 key numbers that explain the cause.',
    technical:
      'Speak like an elite TrackMan Level 2 coach. Reference exact D-plane relationships (club path, face angle, face-to-path, spin loft, attack angle, smash factor) with concrete numeric target windows.',
  };

  return `GOLFER PROFILE:
- Handedness: ${profile.handedness}-handed
- Handicap: ${profile.handicap}
- Known common miss: ${profile.commonMiss}
- Preferred units: ${distUnit} & ${speedUnit}
- Club bag stock carries: ${bagStr}
- Coaching style (${profile.coachingDepth}): ${depthRules[profile.coachingDepth]}`;
}

function summarizeRecentShots(recentShots: ShotRecord[]): string {
  if (recentShots.length === 0) return 'No prior shots in this session yet.';
  return recentShots
    .slice(-6)
    .map((s, idx) => {
      const m = s.metrics;
      const parts = [
        `#${idx + 1}`,
        m.club || 'Club?',
        m.carry != null ? `Carry ${m.carry}` : null,
        m.clubPath != null ? `Path ${m.clubPath > 0 ? '+' : ''}${m.clubPath}°` : null,
        m.faceAngle != null ? `Face ${m.faceAngle > 0 ? '+' : ''}${m.faceAngle}°` : null,
        m.faceToPath != null ? `F2P ${m.faceToPath > 0 ? '+' : ''}${m.faceToPath}°` : null,
        m.attackAngle != null ? `AoA ${m.attackAngle > 0 ? '+' : ''}${m.attackAngle}°` : null,
        m.spinRate != null ? `Spin ${m.spinRate}` : null,
        m.smashFactor != null ? `Smash ${m.smashFactor}` : null,
        m.sideTotal != null ? `Side ${m.sideTotal > 0 ? 'R' : 'L'}${Math.abs(m.sideTotal)}` : null,
      ].filter(Boolean);
      return parts.join(' | ');
    })
    .join('\n');
}

export async function analyzeTrackManFrame(params: {
  apiKey: string;
  model: string;
  fullFrameBase64: string;
  roiCropBase64?: string;
  mode: SimMode;
  profile: GolferProfile;
  recentShots: ShotRecord[];
  clubOverride?: string;
}): Promise<CoachFeedback> {
  const {
    apiKey,
    model,
    fullFrameBase64,
    roiCropBase64,
    mode,
    profile,
    recentShots,
    clubOverride,
  } = params;

  const systemInstruction = `You are SimCoach AI, an expert golf coach & tour caddie reading a live TrackMan simulator screen.
${formatProfileContext(profile)}

TRACKMAN D-PLANE RULES (for ${profile.handedness}-handed golfer):
- Ball starts ~75-85% where Face Angle points at impact; curve is governed by Face-to-Path (Face Angle minus Club Path).
- For a RIGHT-handed golfer: negative Club Path = out-to-in (left), positive = in-to-out (right). Positive Face-to-Path = fade/slice curve right; negative = draw/hook curve left.
- For a LEFT-handed golfer: signs invert for directional left/right misses — always keep left/right descriptions accurate for a ${profile.handedness}-handed player!
- Smash factor targets: Driver ~1.45-1.50, Mid-iron ~1.32-1.38, Wedge ~1.20-1.28.
- Driver attack angle ideally +1° to +4°; Irons ideally -2° to -5°.

TASK:
Analyze the attached TrackMan simulator screen image(s). Image 1 is the full screen (showing hole/wind/lie/trajectory, the selected club icon at the bottom-left like "8i"/"7i"/"Dr", target distance, and overhead green/dispersion view). If Image 2 is provided, it is a zoomed high-res crop of the TrackMan data tiles for exact OCR.
Current bay mode: ${mode === 'range' ? 'PRACTICE RANGE' : 'VIRTUAL COURSE'}.
${clubOverride ? `MANUAL CLUB OVERRIDE: The golfer explicitly selected "${clubOverride}" — use "${clubOverride}" as metrics.club even if TrackMan's UI icon says something else.` : 'CLUB DETECTION: Read the club from the TrackMan screen (e.g. bottom-left club icon badge like "8i", "7i", "PW", "Dr", or header label) and put it in metrics.club.'}

CRITICAL OCR & UNIT PARSING RULES:
- ALWAYS read the exact unit labels printed beneath each TrackMan number! TrackMan frequently mixes units (e.g., meters "m" for Carry/Total/Side AND "mph" for Club/Ball Speed).
- Populate "metrics.distanceUnit" as "m" or "yd" based strictly on what is printed on screen (never override with settings!).
- Populate "metrics.speedUnit" as "mph", "km/h", or "m/s" based strictly on what is printed on screen.
- In your headline and coaching tip, ALWAYS match the exact units shown on the TrackMan screen (e.g., if screen shows "108,4 m" and "89,8 mph", speak in meters for carry and mph for speed!).
- TrackMan frequently displays European comma decimals like "108,4", "1,33", "3,3°", "15,8L". Always convert commas to JSON decimal points (108.4, 1.33, 3.3, -15.8).
- SIDE values with "L" (e.g. "15,8L") MUST be NEGATIVE (-15.8); values with "R" (e.g. "12,2R") MUST be POSITIVE (+12.2).
- If Club Path / Face Angle tiles are NOT shown on screen, set them to null and still give awesome coaching using Carry, Side miss, Smash Factor, Attack Angle, Spin Rate, and Ball Speed! (For example, an iron with +3.3° positive attack angle and 4190 rpm spin indicates hitting up / thinning or flipping instead of compressing downward at -3° to -5°!).

Smart audio cadence ("shouldSpeak"):
- Set shouldSpeak=true if: it's a noticeable miss/tweak, a 2+ shot repeating pattern appears, smash factor indicates off-center contact, OR in Virtual Course mode a new hole/approach setup needs a caddie recommendation.
- Set shouldSpeak=false if it's a routine solid/great shot on the range with no urgent fix (still provide an encouraging short tip for the card!).

Return ONLY valid JSON matching this exact schema:
{
  "detected": boolean, // false if screen is blank, blurry, menu-only, or has neither shot metrics nor hole setup
  "screenType": "range_shot" | "course_shot" | "course_setup" | "non_shot",
  "shotQuality": "great" | "solid" | "tweak" | "miss",
  "shouldSpeak": boolean,
  "headline": string, // 3 to 6 words max, e.g. "Pull-Fade · Out-to-In Path" or "Hole 7 · 154m Into Wind"
  "tip": string, // 1 to 2 crisp spoken sentences tailored to coaching style, using screen units
  "drillOrAdjust": string, // optional short 1-line cue or club/aim callout
  "patternNote": string, // optional trend vs recent shots, e.g. "3rd straight shot with open face (+3.2° avg)" or ""
  "metrics": {
    "club": string | null,
    "distanceUnit": "m" | "yd" | null,
    "speedUnit": "mph" | "km/h" | "m/s" | null,
    "carry": number | null,
    "total": number | null,
    "ballSpeed": number | null,
    "clubSpeed": number | null,
    "smashFactor": number | null,
    "launchAngle": number | null,
    "launchDirection": number | null,
    "clubPath": number | null,
    "faceAngle": number | null,
    "faceToPath": number | null,
    "attackAngle": number | null,
    "spinRate": number | null,
    "spinAxis": number | null,
    "sideTotal": number | null, // negative for L (left), positive for R (right)
    "apex": number | null
  },
  "courseContext": {
    "hole": number | null,
    "par": number | null,
    "distanceToPin": number | null,
    "distanceUnit": "m" | "yd" | null,
    "elevation": string | null,
    "wind": string | null,
    "lie": string | null,
    "hazards": string | null,
    "recommendedClub": string | null,
    "aimStrategy": string | null
  }
}
Omit or set null for any metric not visibly displayed on the TrackMan screen — NEVER fabricate numbers.`;

  const parts: GeminiPart[] = [
    {
      text: `RECENT SHOTS IN THIS SESSION:\n${summarizeRecentShots(recentShots)}\n\nRead the attached TrackMan screen now and return structured JSON.`,
    },
    {
      inlineData: {
        mimeType: 'image/jpeg',
        data: fullFrameBase64,
      },
    },
  ];

  if (roiCropBase64) {
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: roiCropBase64,
      },
    });
  }

  const raw = await callGeminiJson<CoachFeedback>(
    apiKey,
    model,
    parts,
    systemInstruction,
    0.3
  );

  // Clean nulls -> undefined on metrics & normalize OCR-detected units
  const cleanedMetrics: TrackManMetrics = {};
  if (raw.metrics) {
    for (const [k, v] of Object.entries(raw.metrics)) {
      if (v !== null && v !== undefined && v !== '') {
        (cleanedMetrics as Record<string, unknown>)[k] = v;
      }
    }
  }
  if (typeof cleanedMetrics.distanceUnit === 'string') {
    const du = cleanedMetrics.distanceUnit.toLowerCase().trim();
    cleanedMetrics.distanceUnit =
      du === 'm' || du.startsWith('met') ? 'm' : du.startsWith('y') ? 'yd' : undefined;
  }
  if (typeof cleanedMetrics.speedUnit === 'string') {
    const su = cleanedMetrics.speedUnit.toLowerCase().trim();
    cleanedMetrics.speedUnit =
      su.includes('mph')
        ? 'mph'
        : su.includes('km') || su.includes('kph')
          ? 'km/h'
          : su.includes('m/s')
            ? 'm/s'
            : undefined;
  }
  if (clubOverride) {
    cleanedMetrics.club = clubOverride;
  }
  if (
    cleanedMetrics.faceToPath == null &&
    cleanedMetrics.faceAngle != null &&
    cleanedMetrics.clubPath != null
  ) {
    cleanedMetrics.faceToPath = Number(
      (cleanedMetrics.faceAngle - cleanedMetrics.clubPath).toFixed(1)
    );
  }

  let cleanedCourse: CourseContext | undefined;
  if (raw.courseContext) {
    const entries = Object.entries(raw.courseContext).filter(
      ([, v]) => v !== null && v !== undefined && v !== ''
    );
    if (entries.length > 0) {
      cleanedCourse = Object.fromEntries(entries) as CourseContext;
    }
  }

  return {
    detected: Boolean(raw.detected),
    screenType: raw.screenType || 'non_shot',
    shotQuality: raw.shotQuality || 'solid',
    shouldSpeak: Boolean(raw.shouldSpeak),
    headline: raw.headline || 'Shot Logged',
    tip: raw.tip || 'Solid swing. Keep your tempo smooth.',
    drillOrAdjust: raw.drillOrAdjust || undefined,
    patternNote: raw.patternNote || undefined,
    metrics: cleanedMetrics,
    courseContext: cleanedCourse,
  };
}

export async function analyzeTrackManScreenshot(params: {
  apiKey: string;
  model: string;
  imageBase64: string;
  mimeType: string;
  profile: GolferProfile;
}): Promise<{
  sessionTitle: string;
  mode: SimMode;
  shots: Array<{
    metrics: TrackManMetrics;
    shotQuality: CoachFeedback['shotQuality'];
    headline: string;
    tip: string;
  }>;
  summaryTip: string;
}> {
  const { apiKey, model, imageBase64, mimeType, profile } = params;

  const systemInstruction = `You extract golf shot data from TrackMan Golf mobile app screenshots or TrackMan simulator photos.
${formatProfileContext(profile)}

The screenshot may show:
- A single shot card from TrackMan Golf app
- A multi-row Shot History / Session Table from TrackMan Golf app or web portal
- A club average summary table

Extract every distinct shot row (or club average row if only averages are shown) accurately. Never invent missing numbers.
Return valid JSON:
{
  "sessionTitle": string,
  "mode": "range" | "course",
  "summaryTip": string, // 2-sentence overall coaching takeaway for this screenshot
  "shots": [
    {
      "metrics": {
        "club": string | null,
        "carry": number | null,
        "total": number | null,
        "ballSpeed": number | null,
        "clubSpeed": number | null,
        "smashFactor": number | null,
        "launchAngle": number | null,
        "clubPath": number | null,
        "faceAngle": number | null,
        "faceToPath": number | null,
        "attackAngle": number | null,
        "spinRate": number | null,
        "spinAxis": number | null,
        "sideTotal": number | null,
        "apex": number | null
      },
      "shotQuality": "great" | "solid" | "tweak" | "miss",
      "headline": string,
      "tip": string
    }
  ]
}`;

  const result = await callGeminiJson<{
    sessionTitle: string;
    mode: SimMode;
    summaryTip: string;
    shots: Array<{
      metrics: Record<string, unknown>;
      shotQuality: CoachFeedback['shotQuality'];
      headline: string;
      tip: string;
    }>;
  }>(
    apiKey,
    model,
    [
      { text: 'Extract all TrackMan shots and give coaching feedback in JSON.' },
      { inlineData: { mimeType, data: imageBase64 } },
    ],
    systemInstruction,
    0.25
  );

  return {
    sessionTitle: result.sessionTitle || 'Imported TrackMan Screenshot',
    mode: result.mode === 'course' ? 'course' : 'range',
    summaryTip: result.summaryTip || 'Imported shot data successfully.',
    shots: (result.shots || []).map((s) => {
      const m: TrackManMetrics = {};
      for (const [k, v] of Object.entries(s.metrics || {})) {
        if (v !== null && v !== undefined && v !== '') {
          (m as Record<string, unknown>)[k] = v;
        }
      }
      return {
        metrics: m,
        shotQuality: s.shotQuality || 'solid',
        headline: s.headline || 'TrackMan Shot',
        tip: s.tip || '',
      };
    }),
  };
}

export async function askCoachQuestion(params: {
  apiKey: string;
  model: string;
  question: string;
  mode: SimMode;
  profile: GolferProfile;
  recentShots: ShotRecord[];
  currentCourse?: CourseContext;
  history: ChatMessage[];
}): Promise<{ spokenAnswer: string; detail?: string }> {
  const {
    apiKey,
    model,
    question,
    mode,
    profile,
    recentShots,
    currentCourse,
    history,
  } = params;

  const systemInstruction = `You are SimCoach AI, standing right beside the golfer in their TrackMan simulator bay.
${formatProfileContext(profile)}

Answer their voice/text question directly, concisely, and practically so it sounds natural spoken aloud through earbuds.
Return ONLY valid JSON:
{
  "spokenAnswer": string, // 1 to 3 crisp sentences ideal for speech synthesis
  "detail": string // optional extra bullet/number context for reading on screen
}`;

  const courseStr = currentCourse
    ? `CURRENT HOLE CONTEXT: ${JSON.stringify(currentCourse)}`
    : 'No virtual hole active.';

  const convo = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Golfer' : 'Coach'}: ${m.text}`)
    .join('\n');

  const prompt = `MODE: ${mode}
${courseStr}
RECENT SHOTS:\n${summarizeRecentShots(recentShots)}
RECENT Q&A:\n${convo || 'None'}

GOLFER QUESTION: "${question}"`;

  return callGeminiJson<{ spokenAnswer: string; detail?: string }>(
    apiKey,
    model,
    [{ text: prompt }],
    systemInstruction,
    0.45
  );
}

export async function generateSessionDebrief(params: {
  apiKey: string;
  model: string;
  session: SessionRecord;
  shots: ShotRecord[];
  clubBaseline: string;
  profile: GolferProfile;
}): Promise<SessionDebrief> {
  const { apiKey, model, session, shots, clubBaseline, profile } = params;

  const systemInstruction = `You are SimCoach AI writing a punchy, high-value post-session TrackMan debrief.
${formatProfileContext(profile)}

Return ONLY valid JSON:
{
  "summary": string, // 2-3 sentence executive summary of the session
  "strengths": string[], // 2-3 crisp bullets of what worked well
  "primaryLeak": string, // the #1 swing or strategy pattern costing the most strokes/dispersion
  "drills": string[], // 2 concrete TrackMan simulator drills with numeric target goals for next bay session
  "gappingNotes": string // carry distance / gapping observation vs their club bag
}`;

  const shotLines = shots
    .slice(0, 60)
    .map((s, i) => {
      const m = s.metrics;
      return `${i + 1}. ${m.club || '?'} | Carry:${m.carry ?? '-'} | Tot:${m.total ?? '-'} | BS:${m.ballSpeed ?? '-'} | CS:${m.clubSpeed ?? '-'} | Smash:${m.smashFactor ?? '-'} | Path:${m.clubPath ?? '-'} | Face:${m.faceAngle ?? '-'} | AoA:${m.attackAngle ?? '-'} | Spin:${m.spinRate ?? '-'} | Side:${m.sideTotal ?? '-'}`;
    })
    .join('\n');

  const prompt = `SESSION: ${session.title} (${session.mode}, ${shots.length} shots)
HISTORICAL CLUB AVERAGES:\n${clubBaseline || 'Not enough historical data yet.'}
SESSION SHOTS:\n${shotLines}`;

  const raw = await callGeminiJson<Omit<SessionDebrief, 'generatedAt'>>(
    apiKey,
    model,
    [{ text: prompt }],
    systemInstruction,
    0.4
  );

  return {
    generatedAt: Date.now(),
    summary: raw.summary || 'Good work in the bay today.',
    strengths: Array.isArray(raw.strengths) ? raw.strengths : [],
    primaryLeak: raw.primaryLeak || 'Focus on consistent face control.',
    drills: Array.isArray(raw.drills) ? raw.drills : [],
    gappingNotes: raw.gappingNotes || 'Keep logging shots to dial in stock carries.',
  };
}

/**
 * Two-photo Grip Check adapted from bjornj12/golf-coach's grip-check skill:
 * View 1 = Club UP (held vertical at chest height: fingers vs palm, hands married).
 * View 2 = Club DOWN (address at hand height: lead-hand knuckle count & V directions).
 */
export async function analyzeGripCheck(params: {
  apiKey: string;
  model: string;
  clubUpBase64?: string;
  clubUpMime?: string;
  clubDownBase64?: string;
  clubDownMime?: string;
  profile: GolferProfile;
  targetContext?: string;
}): Promise<GripCheckResult> {
  const {
    apiKey,
    model,
    clubUpBase64,
    clubUpMime,
    clubDownBase64,
    clubDownMime,
    profile,
    targetContext,
  } = params;

  const systemInstruction = `You are a golf coach performing a strict two-view Grip Check for a ${profile.handedness}-handed golfer.
${targetContext ? `CURRENT PLAN CONTEXT: ${targetContext}` : ''}

RUBRIC:
- Club UP view (shaft vertical, hands at chest height) shows: club in fingers vs palm (shaft diagonal across fingers with heel pad on top vs across the palm), thumb placement, hands married.
- Club DOWN view (normal address, face-on at hand height) shows: lead-hand knuckles visible (under ~2 = weak, ~2 = neutral, 3+ = strong), Lead-hand V direction (chin = weak, trail shoulder = neutral-strong, outside trail shoulder = strong), Trail-hand V direction.
- CRITICAL RULE: Never guess a feature from a missing view! If a view wasn't supplied, write "not visible (view missing)" for its fields and set verdict to "retake".

Return ONLY valid JSON:
{
  "inHand": "fingers" | "palm" | "unclear",
  "knuckles": string, // e.g. "2 knuckles visible" or "not visible (Club DOWN missing)"
  "leadV": string, // e.g. "pointing at chin (weak side)" or "pointing at trail shoulder"
  "trailV": string, // e.g. "pointing at trail shoulder"
  "read": "too_weak" | "neutral" | "too_strong" | "unclear",
  "verdict": "pass" | "adjust" | "retake",
  "cue": string // ONE crisp sentence: the single grip change for the next rep (or confirm hold)
}`;

  const parts: GeminiPart[] = [
    {
      text: `Attached views: Club UP = ${clubUpBase64 ? 'YES' : 'MISSING'}, Club DOWN = ${clubDownBase64 ? 'YES' : 'MISSING'}. Grade only what is clearly visible and return JSON.`,
    },
  ];

  if (clubUpBase64) {
    parts.push({
      inlineData: {
        mimeType: clubUpMime || 'image/jpeg',
        data: clubUpBase64,
      },
    });
  }
  if (clubDownBase64) {
    parts.push({
      inlineData: {
        mimeType: clubDownMime || 'image/jpeg',
        data: clubDownBase64,
      },
    });
  }

  const raw = await callGeminiJson<Omit<GripCheckResult, 'checkedAt' | 'views'>>(
    apiKey,
    model,
    parts,
    systemInstruction,
    0.25
  );

  return {
    checkedAt: Date.now(),
    views: { up: Boolean(clubUpBase64), down: Boolean(clubDownBase64) },
    inHand: raw.inHand || 'unclear',
    knuckles: raw.knuckles || 'unclear',
    leadV: raw.leadV || 'unclear',
    trailV: raw.trailV || 'unclear',
    read: raw.read || 'unclear',
    verdict: raw.verdict || 'retake',
    cue: raw.cue || 'Retake both face-forward grip views in clear lighting.',
  };
}
