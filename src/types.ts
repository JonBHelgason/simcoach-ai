export type SimMode = 'range' | 'course';
export type AudioCadence = 'smart' | 'always' | 'silent';
export type CoachingDepth = 'beginner' | 'practical' | 'technical';
export type UnitSystem = 'imperial' | 'metric';
export type Handedness = 'right' | 'left';
export type ShotQuality = 'great' | 'solid' | 'tweak' | 'miss';
export type ShotSource = 'camera' | 'screenshot' | 'csv' | 'demo';

export interface ClubSpec {
  id: string;
  name: string;
  shortName: string;
  targetCarry: number; // stored in current preferred distance unit (yd or m)
}

export interface GolferProfile {
  name: string;
  handedness: Handedness;
  handicap: string;
  commonMiss: string;
  units: UnitSystem;
  coachingDepth: CoachingDepth;
  audioCadence: AudioCadence;
  voiceRate: number;
  settleSeconds: number;
  cooldownSeconds: number;
  geminiModel: string;
  clubs: ClubSpec[];
}

export interface RoiRect {
  // Normalized 0..1 coordinates relative to the camera frame
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RoiPresets {
  range: RoiRect;
  course: RoiRect;
}

export interface TrackManMetrics {
  club?: string;
  distanceUnit?: 'm' | 'yd';
  speedUnit?: 'mph' | 'km/h' | 'm/s';
  carry?: number;
  total?: number;
  ballSpeed?: number;
  clubSpeed?: number;
  smashFactor?: number;
  launchAngle?: number;
  launchDirection?: number;
  clubPath?: number;
  faceAngle?: number;
  faceToPath?: number;
  attackAngle?: number;
  spinRate?: number;
  spinAxis?: number;
  sideTotal?: number; // negative = left, positive = right
  apex?: number;
}

export interface CourseContext {
  hole?: number;
  par?: number;
  distanceToPin?: number;
  distanceUnit?: 'm' | 'yd';
  elevation?: string;
  wind?: string;
  lie?: string;
  hazards?: string;
  recommendedClub?: string;
  aimStrategy?: string;
}

export interface CoachFeedback {
  detected: boolean;
  screenType: 'range_shot' | 'course_shot' | 'course_setup' | 'non_shot';
  shotQuality: ShotQuality;
  shouldSpeak: boolean;
  headline: string;
  tip: string;
  drillOrAdjust?: string;
  patternNote?: string;
  metrics: TrackManMetrics;
  courseContext?: CourseContext;
}

export interface ShotRecord {
  id: string;
  sessionId: string;
  timestamp: number;
  mode: SimMode;
  source: ShotSource;
  screenType: CoachFeedback['screenType'];
  metrics: TrackManMetrics;
  courseContext?: CourseContext;
  shotQuality: ShotQuality;
  headline: string;
  tip: string;
  drillOrAdjust?: string;
  patternNote?: string;
}

export interface SessionDebrief {
  generatedAt: number;
  summary: string;
  strengths: string[];
  primaryLeak: string;
  drills: string[];
  gappingNotes: string;
}

export interface SessionRecord {
  id: string;
  title: string;
  mode: SimMode;
  startedAt: number;
  endedAt?: number;
  shotCount: number;
  debrief?: SessionDebrief;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'coach';
  text: string;
  timestamp: number;
}

export type MonitorStatus =
  | 'off'
  | 'starting'
  | 'watching'
  | 'motion'
  | 'settling'
  | 'analyzing'
  | 'cooldown'
  | 'error';

export type SessionCategory = 'serious' | 'warmup' | 'game' | 'other';

export interface SessionClassification {
  category: SessionCategory;
  seriousness: number; // 0..1
  isImprovementAttempt: boolean;
  reason: string;
  durationMinutes: number | null;
}

export interface DeliveryFinding {
  skillArea: 'driving' | 'approach' | 'gapping';
  metric: string;
  value: number;
  unit: string;
  inWindow: boolean | null;
  detail: string;
}

export interface RankedLeak {
  rank: number;
  skillArea: 'driving' | 'approach' | 'gapping';
  severity: number; // 0..1
  headline: string;
  basis: string;
  categoryKey:
    | 'driver-launch'
    | 'dispersion-irons'
    | 'start-line-face-control'
    | 'strike-low-point'
    | 'gapping';
}

export type DrillWhere = 'range' | 'home' | 'course';

export interface DrillItem {
  id: string;
  name: string;
  category: string;
  where: DrillWhere;
  fixes: string;
  whatToDo: string;
  targetGoal: string;
  videoUrl?: string;
}

export interface PlanTarget {
  metric: 'clubPath' | 'faceToPath' | 'smashFactor' | 'attackAngle' | 'spinRate' | 'dispersion';
  label: string;
  min?: number;
  max?: number;
  unit: string;
  baseline?: number;
}

export interface PlanBlock {
  name: string;
  where: DrillWhere;
  club?: string;
  reps: string;
  detail: string;
  goal: string;
  videoUrl?: string;
}

export interface PlanVerification {
  verifiedAt: number;
  sessionId: string;
  sessionTitle: string;
  shotsEvaluated: number;
  status: 'passed' | 'improving' | 'needs_work' | 'insufficient_data';
  summary: string;
  checks: Array<{
    label: string;
    baseline?: string;
    current: string;
    target: string;
    passed: boolean;
  }>;
}

export interface TrainingPlan {
  id: string;
  createdAt: number;
  status: 'pending' | 'done';
  completedAt?: number;
  title: string;
  targetClub: string;
  focus: string[];
  diagnosis: string;
  targets: PlanTarget[];
  blocks: PlanBlock[];
  lastVerification?: PlanVerification;
}

export interface GripCheckResult {
  checkedAt: number;
  views: { up: boolean; down: boolean };
  inHand: 'fingers' | 'palm' | 'unclear';
  knuckles: string;
  leadV: string;
  trailV: string;
  read: 'too_weak' | 'neutral' | 'too_strong' | 'unclear';
  verdict: 'pass' | 'adjust' | 'retake';
  cue: string;
}
