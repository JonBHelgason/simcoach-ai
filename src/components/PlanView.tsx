import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Flame,
  Hand,
  Home,
  QrCode,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { DRILL_LIBRARY } from '../data/drillLibrary';
import { analyzeGripCheck } from '../services/gemini';
import type {
  DrillWhere,
  GolferProfile,
  GripCheckResult,
  SessionRecord,
  ShotRecord,
  TrainingPlan,
} from '../types';
import {
  buildDeterministicTrainingPlan,
  classifySession,
  computeDeliveryFindings,
  rankBiggestLeaks,
  verifyPlanAgainstSession,
} from '../utils/golfAnalytics';

interface PlanViewProps {
  apiKey: string;
  profile: GolferProfile;
  sessions: SessionRecord[];
  allShots: ShotRecord[];
  plans: TrainingPlan[];
  gripCheck: GripCheckResult | null;
  onSavePlan: (plan: TrainingPlan) => Promise<void>;
  onUpdatePlan: (plan: TrainingPlan) => Promise<void>;
  onDeletePlan: (planId: string) => Promise<void>;
  onSaveGripCheck: (check: GripCheckResult) => Promise<void>;
  onOpenSettings: () => void;
  onSharePlanQr: (plan: TrainingPlan) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      resolve(str.split(',')[1] || '');
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const PlanView: React.FC<PlanViewProps> = ({
  apiKey,
  profile,
  sessions,
  allShots,
  plans,
  gripCheck,
  onSavePlan,
  onUpdatePlan,
  onDeletePlan,
  onSaveGripCheck,
  onOpenSettings,
  onSharePlanQr,
}) => {
  const [subTab, setSubTab] = useState<'plan' | 'grip' | 'drills'>('plan');
  const [drillFilter, setDrillFilter] = useState<DrillWhere>('range');

  // Grip check state
  const [upFile, setUpFile] = useState<File | null>(null);
  const [downFile, setDownFile] = useState<File | null>(null);
  const [upPreview, setUpPreview] = useState<string | null>(null);
  const [downPreview, setDownPreview] = useState<string | null>(null);
  const [gripBusy, setGripBusy] = useState(false);
  const [gripError, setGripError] = useState<string | null>(null);

  const activePlan = useMemo(
    () => plans.find((p) => p.status === 'pending') ?? null,
    [plans]
  );

  const completedPlans = useMemo(
    () => plans.filter((p) => p.status === 'done'),
    [plans]
  );

  const leaks = useMemo(
    () => rankBiggestLeaks(allShots, profile.handedness, profile.units),
    [allShots, profile.handedness, profile.units]
  );

  const deliveryFindings = useMemo(
    () => computeDeliveryFindings(allShots, profile.handedness),
    [allShots, profile.handedness]
  );

  const habitCounts = useMemo(() => {
    let serious = 0;
    let warmup = 0;
    let game = 0;
    for (const sess of sessions.slice(0, 15)) {
      const sShots = allShots.filter((s) => s.sessionId === sess.id);
      const cls = classifySession(sess, sShots);
      if (cls.category === 'serious') serious++;
      else if (cls.category === 'warmup') warmup++;
      else if (cls.category === 'game') game++;
    }
    return { serious, warmup, game };
  }, [sessions, allShots]);

  const handleGeneratePlan = async () => {
    const plan = buildDeterministicTrainingPlan(allShots, profile);
    await onSavePlan(plan);
  };

  const handleVerifyActivePlan = async () => {
    if (!activePlan || sessions.length === 0) return;
    const latestSession = sessions[0];
    const sShots = allShots.filter((s) => s.sessionId === latestSession.id);
    const verification = verifyPlanAgainstSession(activePlan, latestSession, sShots);
    await onUpdatePlan({ ...activePlan, lastVerification: verification });
  };

  const handleCompletePlan = async () => {
    if (!activePlan) return;
    await onUpdatePlan({
      ...activePlan,
      status: 'done',
      completedAt: Date.now(),
    });
  };

  const handlePickGripPhoto = (kind: 'up' | 'down', file: File) => {
    const url = URL.createObjectURL(file);
    if (kind === 'up') {
      if (upPreview) URL.revokeObjectURL(upPreview);
      setUpFile(file);
      setUpPreview(url);
    } else {
      if (downPreview) URL.revokeObjectURL(downPreview);
      setDownFile(file);
      setDownPreview(url);
    }
    setGripError(null);
  };

  const handleRunGripCheck = async () => {
    if (!upFile && !downFile) {
      setGripError('Attach at least one photo — ideally both Club UP and Club DOWN.');
      return;
    }
    if (!apiKey) {
      setGripError('Add your Gemini API key in Coach Settings to run Vision Grip Check.');
      return;
    }
    setGripBusy(true);
    setGripError(null);
    try {
      const [upB64, downB64] = await Promise.all([
        upFile ? fileToBase64(upFile) : Promise.resolve(undefined),
        downFile ? fileToBase64(downFile) : Promise.resolve(undefined),
      ]);
      const result = await analyzeGripCheck({
        apiKey,
        model: profile.geminiModel,
        clubUpBase64: upB64,
        clubUpMime: upFile?.type,
        clubDownBase64: downB64,
        clubDownMime: downFile?.type,
        profile,
        targetContext: activePlan
          ? `${activePlan.title} (${activePlan.diagnosis})`
          : undefined,
      });
      await onSaveGripCheck(result);
    } catch (err) {
      setGripError(
        err instanceof Error ? err.message : 'Failed to analyze grip photos.'
      );
    } finally {
      setGripBusy(false);
    }
  };

  const filteredDrills = useMemo(
    () => DRILL_LIBRARY.filter((d) => d.where === drillFilter),
    [drillFilter]
  );

  return (
    <div className="view-stack">
      <header className="view-header row-between">
        <div>
          <h1>Training Plan</h1>
          <p className="muted-sm">
            Leaks ranked · Plans graded · Grip checked
          </p>
        </div>

        <div className="segmented">
          <button
            className={subTab === 'plan' ? 'active' : ''}
            onClick={() => setSubTab('plan')}
          >
            <Target size={14} />
            Plan
          </button>
          <button
            className={subTab === 'grip' ? 'active' : ''}
            onClick={() => setSubTab('grip')}
          >
            <Hand size={14} />
            Grip
          </button>
          <button
            className={subTab === 'drills' ? 'active' : ''}
            onClick={() => setSubTab('drills')}
          >
            <Home size={14} />
            Drills
          </button>
        </div>
      </header>

      {subTab === 'plan' && (
        <div className="plan-desktop-grid">
          <div className="plan-col">
          {/* Practice Habit Reality Check */}
          <section className="card habit-card">
            <div className="row-between">
              <span className="viz-title">RECENT PRACTICE HABIT</span>
              <span className="muted-xs">Warm-ups (&lt;8 shots) don&apos;t skew stats</span>
            </div>
            <div className="habit-grid">
              <div className="habit-box">
                <strong className="accent-green">{habitCounts.serious}</strong>
                <span>Serious Bay</span>
              </div>
              <div className="habit-box">
                <strong className="accent-amber">{habitCounts.warmup}</strong>
                <span>Warm-Ups</span>
              </div>
              <div className="habit-box">
                <strong className="accent-blue">{habitCounts.game}</strong>
                <span>Course Play</span>
              </div>
            </div>
          </section>

          {/* Deterministic Ranked Biggest Leaks */}
          <section className="card">
            <div className="row-between card-title-row">
              <div className="row-gap-sm">
                <Flame size={16} className="accent-amber" />
                <h3>Biggest Stroke Leaks</h3>
              </div>
              <span className="mini-chip">DETERMINISTIC</span>
            </div>

            {leaks.length === 0 ? (
              <p className="muted-sm">
                Log at least 2 shots in Bay or Import the sample CSV to rank your biggest
                leaks and launch-window gaps.
              </p>
            ) : (
              <div className="leak-list">
                {leaks.map((l) => (
                  <div key={`${l.rank}_${l.headline}`} className="leak-item">
                    <div className="row-between">
                      <strong>
                        #{l.rank} {l.headline}
                      </strong>
                      <span
                        className={`viz-bar-pill ${l.severity >= 0.6 ? 'no' : 'ok'}`}
                      >
                        {Math.round(l.severity * 100)}% impact
                      </span>
                    </div>
                    <p className="muted-xs">{l.basis}</p>
                    <div className="leak-bar-bg">
                      <div
                        className="leak-bar-fill"
                        style={{ width: `${Math.max(10, l.severity * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {deliveryFindings.length > 0 && (
              <div className="delivery-chips">
                {deliveryFindings.map((f) => (
                  <span
                    key={f.metric}
                    className={`delivery-chip ${
                      f.inWindow === true
                        ? 'ok'
                        : f.inWindow === false
                          ? 'out'
                          : ''
                    }`}
                  >
                    <strong>{f.metric.replace(/_/g, ' ')}:</strong> {f.value}
                    {f.unit} ({f.detail})
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Grip Gate Reminder */}
          {!gripCheck && (
            <div className="info-banner">
              <div>
                <strong>Coach&apos;s Gate:</strong> Run a 2-photo Grip Check before
                rebuilding your path so we don&apos;t fight a weak/strong grip.
              </div>
              <button className="btn-link" onClick={() => setSubTab('grip')}>
                Check Grip
              </button>
            </div>
          )}
          </div>

          <div className="plan-col">
          {/* Active Saved Training Plan */}
          <section className="card plan-card">
            <div className="row-between card-title-row">
              <div className="row-gap-sm">
                <ClipboardCheck size={17} className="accent-green" />
                <h3>Next Bay Training Plan</h3>
              </div>
              {activePlan && (
                <div className="row-gap-sm">
                  <button
                    className="icon-btn"
                    title="Send plan to phone (QR code)"
                    onClick={() => onSharePlanQr(activePlan)}
                  >
                    <QrCode size={16} className="accent-green" />
                  </button>
                  <button
                    className="icon-btn danger"
                    title="Delete plan"
                    onClick={() => onDeletePlan(activePlan.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </div>

            {activePlan ? (
              <>
                <div className="plan-title">{activePlan.title}</div>
                <p className="muted-sm">{activePlan.diagnosis}</p>

                {/* Measurable TrackMan Targets */}
                <div className="plan-targets">
                  {activePlan.targets.map((t) => (
                    <div key={t.metric} className="plan-target-chip">
                      <span>{t.label}</span>
                      <strong>
                        {t.min != null && t.max != null
                          ? `${t.min} to ${t.max}${t.unit}`
                          : t.min != null
                            ? `≥ ${t.min}${t.unit}`
                            : `≤ ${t.max}${t.unit}`}
                      </strong>
                    </div>
                  ))}
                </div>

                {/* Blocks: Bay + At-Home + Course */}
                <div className="plan-blocks">
                  {activePlan.blocks.map((b, idx) => (
                    <div key={idx} className={`plan-block where-${b.where}`}>
                      <div className="row-between">
                        <strong>{b.name}</strong>
                        <span className="mini-chip">
                          {b.where === 'range'
                            ? 'BAY'
                            : b.where === 'home'
                              ? 'AT HOME · NO BALL'
                              : 'COURSE'}
                        </span>
                      </div>
                      <span className="muted-xs">
                        {b.club ? `${b.club} · ` : ''}
                        {b.reps}
                      </span>
                      <p className="block-detail">{b.detail}</p>
                      <div className="row-between">
                        <span className="block-goal">Goal: {b.goal}</span>
                        {b.videoUrl && (
                          <a
                            href={b.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-link"
                          >
                            Video <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Automated Verification Report */}
                {activePlan.lastVerification && (
                  <div
                    className={`verify-box status-${activePlan.lastVerification.status}`}
                  >
                    <div className="row-between">
                      <strong>
                        Grade vs {activePlan.lastVerification.sessionTitle}
                      </strong>
                      <span className="mini-chip">
                        {activePlan.lastVerification.status.replace('_', ' ').toUpperCase()}
                      </span>
                    </div>
                    <p>{activePlan.lastVerification.summary}</p>
                    {activePlan.lastVerification.checks.length > 0 && (
                      <div className="verify-checks">
                        {activePlan.lastVerification.checks.map((c) => (
                          <div key={c.label} className="verify-row">
                            <span>{c.label}</span>
                            <span>
                              {c.baseline ? `${c.baseline} → ` : ''}
                              <strong>{c.current}</strong> (goal {c.target}){' '}
                              {c.passed ? '✓' : '✗'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="two-col mt-sm">
                  <button
                    className="btn-primary"
                    disabled={sessions.length === 0}
                    onClick={handleVerifyActivePlan}
                  >
                    <Award size={15} />
                    Grade Latest Session
                  </button>
                  <button className="btn-secondary" onClick={handleCompletePlan}>
                    <CheckCircle2 size={15} />
                    Mark Plan Done
                  </button>
                </div>
              </>
            ) : (
              <div className="empty-plan">
                <p className="muted-sm">
                  Generate a focused TrackMan session + at-home no-ball routine directly
                  from your #1 ranked leak. It will appear as your live target in the Bay
                  tab and auto-grade your progress.
                </p>
                <button
                  className="btn-primary full-w mt-sm"
                  onClick={handleGeneratePlan}
                >
                  <Sparkles size={16} />
                  Create Next Bay Plan from #1 Leak
                </button>
              </div>
            )}
          </section>

          {completedPlans.length > 0 && (
            <section className="card">
              <h3>Completed Plans ({completedPlans.length})</h3>
              <div className="completed-list">
                {completedPlans.slice(0, 5).map((p) => (
                  <div key={p.id} className="row-between completed-row">
                    <span>{p.title}</span>
                    <span className="accent-green">DONE</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          </div>
        </div>
      )}

      {subTab === 'grip' && (
        <section className="card">
          <div className="row-gap-sm card-title-row">
            <Hand size={17} className="accent-green" />
            <h3>Two-Photo Grip Check</h3>
          </div>
          <p className="muted-sm">
            The grip is the first link in face control. Snap or upload both face-forward
            views on your Nothing Phone (2) — Gemini grades only what is clearly visible.
          </p>

          <div className="import-grid mt-sm">
            <label className="grip-upload-box">
              {upPreview ? (
                <img src={upPreview} alt="Club UP grip" className="grip-thumb" />
              ) : (
                <>
                  <Camera size={22} className="accent-green" />
                  <strong>1. Club UP</strong>
                  <span className="muted-xs">
                    Shaft vertical at chest height (fingers vs. palm)
                  </span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handlePickGripPhoto('up', f);
                }}
              />
            </label>

            <label className="grip-upload-box">
              {downPreview ? (
                <img src={downPreview} alt="Club DOWN grip" className="grip-thumb" />
              ) : (
                <>
                  <Camera size={22} className="accent-blue" />
                  <strong>2. Club DOWN</strong>
                  <span className="muted-xs">
                    Normal address at hand height (knuckles &amp; V&apos;s)
                  </span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handlePickGripPhoto('down', f);
                }}
              />
            </label>
          </div>

          <button
            className="btn-primary full-w mt-sm"
            disabled={gripBusy || (!upFile && !downFile)}
            onClick={handleRunGripCheck}
          >
            <Sparkles size={16} />
            {gripBusy ? 'Grading Grip with Gemini…' : 'Grade My Grip'}
          </button>

          {gripError && (
            <div className="error-box mt-sm">
              <span>{gripError}</span>
              {!apiKey && (
                <button className="btn-link" onClick={onOpenSettings}>
                  Add Key
                </button>
              )}
            </div>
          )}

          {gripCheck && (
            <div className={`grip-result verdict-${gripCheck.verdict}`}>
              <div className="row-between">
                <strong>
                  Grip Read: {gripCheck.read.replace('_', ' ').toUpperCase()}
                </strong>
                <span className="mini-chip">
                  {gripCheck.verdict.toUpperCase()}
                </span>
              </div>
              <div className="grip-grid">
                <div>
                  <span className="m-lbl">VIEWS</span>
                  <span>
                    UP {gripCheck.views.up ? '✓' : '✗'} · DOWN{' '}
                    {gripCheck.views.down ? '✓' : '✗'}
                  </span>
                </div>
                <div>
                  <span className="m-lbl">IN HAND</span>
                  <span>{gripCheck.inHand}</span>
                </div>
                <div>
                  <span className="m-lbl">KNUCKLES</span>
                  <span>{gripCheck.knuckles}</span>
                </div>
                <div>
                  <span className="m-lbl">LEAD V</span>
                  <span>{gripCheck.leadV}</span>
                </div>
                <div>
                  <span className="m-lbl">TRAIL V</span>
                  <span>{gripCheck.trailV}</span>
                </div>
              </div>
              <div className="coach-cue mt-sm">
                <AlertTriangle size={15} />
                <span>{gripCheck.cue}</span>
              </div>
            </div>
          )}
        </section>
      )}

      {subTab === 'drills' && (
        <>
          <div className="segmented full-seg">
            <button
              className={drillFilter === 'range' ? 'active' : ''}
              onClick={() => setDrillFilter('range')}
            >
              Bay Drills
            </button>
            <button
              className={drillFilter === 'home' ? 'active' : ''}
              onClick={() => setDrillFilter('home')}
            >
              At-Home (No Ball)
            </button>
            <button
              className={drillFilter === 'course' ? 'active' : ''}
              onClick={() => setDrillFilter('course')}
            >
              Course Strategy
            </button>
          </div>

          <div className="drill-list">
            {filteredDrills.map((d) => (
              <article key={d.id} className="card drill-card">
                <div className="row-between">
                  <strong>{d.name}</strong>
                  {d.videoUrl && (
                    <a
                      href={d.videoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-link"
                    >
                      YouTube <ExternalLink size={12} />
                    </a>
                  )}
                </div>
                <span className="muted-xs">Fixes: {d.fixes}</span>
                <p className="block-detail">{d.whatToDo}</p>
                <div className="block-goal">Target: {d.targetGoal}</div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
