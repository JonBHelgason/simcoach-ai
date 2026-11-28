import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crop,
  Flag,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Target,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  isScreenCaptureSupported,
  useCameraMonitor,
  type CapturedFrames,
  type CaptureSource,
} from '../hooks/useCameraMonitor';
import {
  buildOfflineCoachFeedback,
  DEMO_SCENARIOS,
  renderDemoTrackManScreen,
} from '../services/demoCoach';
import { analyzeTrackManFrame, askCoachQuestion } from '../services/gemini';
import {
  createVoiceListener,
  isSttSupported,
  speakCoach,
  stopSpeaking,
} from '../services/voice';
import type {
  AudioCadence,
  ChatMessage,
  CoachFeedback,
  CourseContext,
  GolferProfile,
  RoiPresets,
  RoiRect,
  SessionRecord,
  ShotRecord,
  SimMode,
  TrainingPlan,
} from '../types';
import { RoiOverlay } from './RoiOverlay';
import { ShotVisualizer } from './ShotVisualizer';

interface BayViewProps {
  apiKey: string;
  profile: GolferProfile;
  roiPresets: RoiPresets;
  activeSession: SessionRecord | null;
  sessionShots: ShotRecord[];
  activePlan: TrainingPlan | null;
  onStartSession: (mode: SimMode) => Promise<SessionRecord>;
  onEndSession: () => Promise<void>;
  onRecordShot: (shot: ShotRecord) => Promise<void>;
  onUpdateRoi: (mode: SimMode, roi: RoiRect) => void;
  onUpdateAudioCadence: (cadence: AudioCadence) => void;
  onOpenSettings: () => void;
  onOpenPlan: () => void;
}

function fmtSigned(n?: number, suffix = '°'): string {
  if (n == null) return '--';
  return `${n > 0 ? '+' : ''}${n}${suffix}`;
}

export const BayView: React.FC<BayViewProps> = ({
  apiKey,
  profile,
  roiPresets,
  activeSession,
  sessionShots,
  activePlan,
  onStartSession,
  onEndSession,
  onRecordShot,
  onUpdateRoi,
  onUpdateAudioCadence,
  onOpenSettings,
  onOpenPlan,
}) => {
  const canCaptureScreen = useMemo(() => isScreenCaptureSupported(), []);
  const [mode, setMode] = useState<SimMode>(activeSession?.mode ?? 'range');
  const [sessionActive, setSessionActive] = useState<boolean>(Boolean(activeSession));
  const [sourceMode, setSourceMode] = useState<CaptureSource>(() =>
    apiKey ? (isScreenCaptureSupported() ? 'screen' : 'camera') : 'demo'
  );
  const demoMode = sourceMode === 'demo';
  const [demoUseGemini, setDemoUseGemini] = useState<boolean>(false);
  const [demoIdx, setDemoIdx] = useState<number>(0);
  const [autoTrigger, setAutoTrigger] = useState<boolean>(true);
  const [clubOverride, setClubOverride] = useState<string>('');
  const [editingRoi, setEditingRoi] = useState<boolean>(false);
  const [compactCamera, setCompactCamera] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<CoachFeedback | null>(null);

  // Q&A state
  const [qaOpen, setQaOpen] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [qaInput, setQaInput] = useState<string>('');
  const [qaBusy, setQaBusy] = useState<boolean>(false);
  const [listening, setListening] = useState<boolean>(false);
  const [liveTranscript, setLiveTranscript] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const listenerRef = useRef<{ start: () => void; stop: () => void } | null>(null);
  const activeSessionRef = useRef<SessionRecord | null>(activeSession);
  activeSessionRef.current = activeSession;
  const sessionShotsRef = useRef<ShotRecord[]>(sessionShots);
  sessionShotsRef.current = sessionShots;

  const filteredDemoScenarios = useMemo(
    () => DEMO_SCENARIOS.filter((s) => s.mode === mode),
    [mode]
  );

  const currentDemoScenario =
    filteredDemoScenarios[demoIdx % filteredDemoScenarios.length] ||
    DEMO_SCENARIOS[0];

  // Keep local session mode synced if an active session already exists
  useEffect(() => {
    if (activeSession) {
      setSessionActive(true);
      setMode(activeSession.mode);
    }
  }, [activeSession]);

  // Draw demo TrackMan screen whenever in demoMode
  useEffect(() => {
    if (!demoMode || !demoCanvasRef.current) return;
    renderDemoTrackManScreen(
      demoCanvasRef.current,
      currentDemoScenario,
      demoIdx,
      profile.units
    );
  }, [demoMode, currentDemoScenario, demoIdx, profile.units, sessionActive]);

  const currentRoi = roiPresets[mode];
  const fallbackDistUnit = profile.units === 'metric' ? 'm' : 'yd';
  const fallbackSpeedUnit = profile.units === 'metric' ? 'km/h' : 'mph';

  const maybeSpeak = useCallback(
    (feedback: CoachFeedback) => {
      if (profile.audioCadence === 'silent') return;
      if (profile.audioCadence === 'smart' && !feedback.shouldSpeak) return;
      const speechText = feedback.drillOrAdjust
        ? `${feedback.tip} ${feedback.drillOrAdjust}`
        : feedback.tip;
      speakCoach(speechText, profile.voiceRate);
    },
    [profile.audioCadence, profile.voiceRate]
  );

  const handleCapturedFrames = useCallback(
    async (frames: CapturedFrames) => {
      if (isAnalyzing) return;
      setIsAnalyzing(true);
      setStatusNotice(null);

      try {
        let session = activeSessionRef.current;
        if (!session) {
          session = await onStartSession(mode);
          activeSessionRef.current = session;
          setSessionActive(true);
        }

        let feedback: CoachFeedback;

        if (demoMode && (!apiKey || !demoUseGemini)) {
          // Instant realistic physics coach in Demo Mode when no API key is used
          await new Promise((r) => setTimeout(r, 420));
          feedback = buildOfflineCoachFeedback(
            currentDemoScenario,
            profile,
            sessionShotsRef.current
          );
        } else {
          if (!apiKey) {
            setStatusNotice(
              'Add your Gemini API key in Settings (or switch to Demo Screen to test offline).'
            );
            setIsAnalyzing(false);
            return;
          }
          feedback = await analyzeTrackManFrame({
            apiKey,
            model: profile.geminiModel,
            fullFrameBase64: frames.fullFrameBase64,
            roiCropBase64: frames.roiCropBase64,
            mode,
            profile,
            recentShots: sessionShotsRef.current,
            clubOverride: clubOverride || undefined,
          });
        }

        setLastFeedback(feedback);

        if (!feedback.detected || feedback.screenType === 'non_shot') {
          setStatusNotice(
            'No TrackMan shot numbers detected in frame — adjust the green ROI box over the data tiles.'
          );
          return;
        }

        const record: ShotRecord = {
          id: `shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sessionId: session.id,
          timestamp: Date.now(),
          mode,
          source: demoMode ? 'demo' : 'camera',
          screenType: feedback.screenType,
          metrics: feedback.metrics,
          courseContext: feedback.courseContext,
          shotQuality: feedback.shotQuality,
          headline: feedback.headline,
          tip: feedback.tip,
          drillOrAdjust: feedback.drillOrAdjust,
          patternNote: feedback.patternNote,
        };

        await onRecordShot(record);
        maybeSpeak(feedback);
      } catch (err) {
        setStatusNotice(
          err instanceof Error ? err.message : 'Failed to analyze TrackMan screen.'
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [
      isAnalyzing,
      onStartSession,
      mode,
      demoMode,
      apiKey,
      demoUseGemini,
      currentDemoScenario,
      profile,
      onRecordShot,
      maybeSpeak,
      clubOverride,
    ]
  );

  const monitor = useCameraMonitor({
    enabled: sessionActive,
    sourceMode,
    autoTrigger: autoTrigger && !editingRoi,
    roi: currentRoi,
    settleSeconds: profile.settleSeconds,
    cooldownSeconds: profile.cooldownSeconds,
    videoRef,
    demoCanvasRef,
    isAnalyzing,
    onCapture: handleCapturedFrames,
    onStreamEnded: () => {
      setSessionActive(false);
      setStatusNotice('TrackMan window capture stopped.');
    },
  });

  const handleToggleSession = async () => {
    if (sessionActive) {
      stopSpeaking();
      setSessionActive(false);
      setEditingRoi(false);
      if (activeSession) {
        await onEndSession();
      }
      setStatusNotice('Session saved to History.');
    } else {
      await onStartSession(mode);
      setSessionActive(true);
      setStatusNotice(null);
    }
  };

  const cycleAudioCadence = () => {
    const order: AudioCadence[] = ['smart', 'always', 'silent'];
    const next = order[(order.indexOf(profile.audioCadence) + 1) % order.length];
    if (next === 'silent') stopSpeaking();
    onUpdateAudioCadence(next);
  };

  const handleModeSwitch = (nextMode: SimMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setDemoIdx(0);
    monitor.resetBaseline();
  };

  const handleSimulateNextShot = () => {
    setDemoIdx((prev) => prev + 1);
  };

  const sendQaQuestion = useCallback(
    async (questionText: string) => {
      const trimmed = questionText.trim();
      if (!trimmed || qaBusy) return;

      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setQaInput('');
      setQaBusy(true);
      setQaOpen(true);

      try {
        const latestCourse: CourseContext | undefined =
          lastFeedback?.courseContext ||
          sessionShotsRef.current
            .slice()
            .reverse()
            .find((s) => s.courseContext)?.courseContext;

        let answerText = '';
        if (!apiKey) {
          // Offline helpful response
          const lastShot = sessionShotsRef.current[sessionShotsRef.current.length - 1];
          if (lastShot?.metrics.clubPath != null) {
            answerText = `Based on your last ${lastShot.metrics.club || 'shot'} (path ${fmtSigned(lastShot.metrics.clubPath)}, face ${fmtSigned(lastShot.metrics.faceAngle)}), focus on matching your clubface to your path on the next swing. Add your Gemini API key in Settings for full live AI Q&A.`;
          } else {
            answerText =
              'Add your free Gemini API key in Settings to unlock full conversational AI caddie Q&A for your swing and course strategy.';
          }
        } else {
          const res = await askCoachQuestion({
            apiKey,
            model: profile.geminiModel,
            question: trimmed,
            mode,
            profile,
            recentShots: sessionShotsRef.current,
            currentCourse: latestCourse,
            history: messages,
          });
          answerText = res.detail
            ? `${res.spokenAnswer}\n\n${res.detail}`
            : res.spokenAnswer;
          if (profile.audioCadence !== 'silent') {
            speakCoach(res.spokenAnswer, profile.voiceRate);
          }
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `c_${Date.now()}`,
            role: 'coach',
            text: answerText,
            timestamp: Date.now(),
          },
        ]);
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'coach',
            text:
              err instanceof Error
                ? err.message
                : 'Sorry, could not reach the AI coach.',
            timestamp: Date.now(),
          },
        ]);
      } finally {
        setQaBusy(false);
      }
    },
    [apiKey, lastFeedback, messages, mode, profile, qaBusy]
  );

  const toggleVoiceQa = () => {
    if (listening) {
      listenerRef.current?.stop();
      setListening(false);
      return;
    }

    if (!isSttSupported()) {
      setQaOpen(true);
      setStatusNotice('Voice recognition not supported in this browser — type below.');
      return;
    }

    const listener = createVoiceListener({
      onTranscript: (text, isFinal) => {
        setLiveTranscript(text);
        if (isFinal && text) {
          setListening(false);
          setLiveTranscript('');
          sendQaQuestion(text);
        }
      },
      onError: (msg) => {
        setStatusNotice(msg);
        setListening(false);
        setLiveTranscript('');
      },
      onEnd: () => {
        setListening(false);
      },
    });

    if (listener) {
      listenerRef.current = listener;
      setListening(true);
      setLiveTranscript('Listening… ask your coach');
      listener.start();
    }
  };

  const latestShot = sessionShots[sessionShots.length - 1];
  const displayFeedback: CoachFeedback | null =
    lastFeedback ||
    (latestShot
      ? {
          detected: true,
          screenType: latestShot.screenType,
          shotQuality: latestShot.shotQuality,
          shouldSpeak: false,
          headline: latestShot.headline,
          tip: latestShot.tip,
          drillOrAdjust: latestShot.drillOrAdjust,
          patternNote: latestShot.patternNote,
          metrics: latestShot.metrics,
          courseContext: latestShot.courseContext,
        }
      : null);

  const displayDistUnit =
    displayFeedback?.metrics.distanceUnit ??
    displayFeedback?.courseContext?.distanceUnit ??
    fallbackDistUnit;
  const displaySpeedUnit =
    displayFeedback?.metrics.speedUnit ?? fallbackSpeedUnit;

  const statusLabel: Record<typeof monitor.status, string> = {
    off: 'Standby',
    starting: 'Starting cam…',
    watching: autoTrigger ? 'Watching tiles' : 'Manual snap',
    motion: 'Shot flying…',
    settling: `Settling ${Math.round(monitor.settleProgress * 100)}%`,
    analyzing: 'Coach reading…',
    cooldown: 'Ready soon',
    error: 'Camera blocked',
  };

  const audioBadge =
    profile.audioCadence === 'smart'
      ? { label: 'Smart Audio', icon: Volume2, cls: 'pill-green' }
      : profile.audioCadence === 'always'
        ? { label: 'Speak All', icon: Volume2, cls: 'pill-blue' }
        : { label: 'Silent Bay', icon: VolumeX, cls: 'pill-muted' };

  const AudioIcon = audioBadge.icon;

  return (
    <div className="view-stack bay-view">
      {/* Top Control Strip */}
      <div className="bay-top-bar">
        <div className="row-gap-sm">
          <div className="segmented">
            <button
              className={mode === 'range' ? 'active' : ''}
              onClick={() => handleModeSwitch('range')}
            >
              <Target size={15} />
              Range
            </button>
            <button
              className={mode === 'course' ? 'active' : ''}
              onClick={() => handleModeSwitch('course')}
            >
              <Flag size={15} />
              Course
            </button>
          </div>

          <select
            className="club-select"
            value={clubOverride}
            onChange={(e) => setClubOverride(e.target.value)}
            title="Auto reads the TrackMan club icon on screen, or pick a club manually"
          >
            <option value="">Club: Auto (TrackMan)</option>
            {profile.clubs.map((c) => (
              <option key={c.id} value={c.name}>
                Club: {c.name}
              </option>
            ))}
          </select>
        </div>

        <button
          className={`pill-btn ${audioBadge.cls}`}
          onClick={cycleAudioCadence}
          title="Tap to cycle: Smart Audio → Speak All → Silent Bay"
        >
          <AudioIcon size={15} />
          <span>{audioBadge.label}</span>
        </button>
      </div>

      {/* API Key Banner (non-blocking) */}
      {!apiKey && (
        <div className="info-banner">
          <div>
            <strong>Demo Mode active</strong> — add your free Gemini API key for live
            TrackMan camera OCR &amp; AI coaching.
          </div>
          <button className="btn-link" onClick={onOpenSettings}>
            Add Key
          </button>
        </div>
      )}

      {/* Active Training Plan Strip */}
      {activePlan && (
        <div className="plan-bay-strip" onClick={onOpenPlan}>
          <div>
            <span className="plan-bay-eyebrow">TODAY&apos;S TARGET · {activePlan.targetClub.toUpperCase()}</span>
            <div className="plan-bay-text">
              {activePlan.blocks[0]?.goal || activePlan.title}
            </div>
          </div>
          <span className="btn-link">Plan →</span>
        </div>
      )}

      <div className="bay-cockpit">
        <div className="bay-col-left">
      {/* Camera / TrackMan Window Viewport */}
      <section className={`viewport-card ${compactCamera ? 'is-compact' : ''}`}>
        <div className="viewport-header">
          <div className="status-group">
            <span className={`status-dot dot-${monitor.status}`} />
            <span className="status-text">{statusLabel[monitor.status]}</span>
            {monitor.wakeLockActive && (
              <span className="mini-chip">AWAKE</span>
            )}
            {sessionActive && (
              <span className="mini-chip">{sessionShots.length} shots</span>
            )}
          </div>

          <div className="viewport-actions">
            <div className="source-pills">
              {canCaptureScreen && (
                <button
                  className={sourceMode === 'screen' ? 'on' : ''}
                  onClick={() => {
                    setSourceMode('screen');
                    monitor.resetBaseline();
                  }}
                  title="Capture TrackMan Performance Studio window directly (lossless PC mode)"
                >
                  PC Win
                </button>
              )}
              <button
                className={sourceMode === 'camera' ? 'on' : ''}
                onClick={() => {
                  setSourceMode('camera');
                  monitor.resetBaseline();
                }}
                title="Use rear camera pointed at simulator screen"
              >
                Cam
              </button>
              <button
                className={sourceMode === 'demo' ? 'on' : ''}
                onClick={() => {
                  setSourceMode('demo');
                  monitor.resetBaseline();
                }}
                title="Built-in TrackMan test screen"
              >
                Test
              </button>
            </div>
            <button
              className="icon-btn"
              onClick={() => setCompactCamera((c) => !c)}
              title={compactCamera ? 'Expand viewfinder' : 'Compact viewfinder'}
            >
              {compactCamera ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
            </button>
          </div>
        </div>

        {!compactCamera && (
          <div className="viewport-stage">
            {demoMode ? (
              <canvas
                ref={demoCanvasRef}
                width={960}
                height={540}
                className="stage-media"
              />
            ) : (
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="stage-media"
              />
            )}

            {!sessionActive && sourceMode === 'screen' && (
              <div className="stage-overlay-msg">
                <Monitor size={30} className="accent-green" />
                <p>
                  <strong>1-Click PC Window Capture</strong> — select your TrackMan
                  Performance Studio window or projector monitor for lossless shot reading.
                </p>
                <button
                  className="btn-primary"
                  onClick={handleToggleSession}
                >
                  <Monitor size={16} />
                  Capture TrackMan Window
                </button>
              </div>
            )}

            {!sessionActive && sourceMode === 'camera' && (
              <div className="stage-overlay-msg">
                <Camera size={28} />
                <p>Prop your Nothing Phone (2) facing the TrackMan screen, then tap Start Session.</p>
              </div>
            )}

            {monitor.errorMsg && !demoMode && (
              <div className="stage-overlay-msg is-error">
                <p>{monitor.errorMsg}</p>
                <div className="row-gap-sm">
                  {sourceMode === 'screen' && (
                    <button
                      className="btn-primary"
                      onClick={monitor.repickWindow}
                    >
                      Pick Window Again
                    </button>
                  )}
                  <button
                    className="btn-secondary"
                    onClick={() => setSourceMode('demo')}
                  >
                    Switch to Test Screen
                  </button>
                </div>
              </div>
            )}

            {(sessionActive || demoMode) && (
              <RoiOverlay
                roi={currentRoi}
                editable={editingRoi}
                status={monitor.status}
                settleProgress={monitor.settleProgress}
                onChange={(next) => onUpdateRoi(mode, next)}
                onChangeEnd={monitor.resetBaseline}
              />
            )}
          </div>
        )}

        {/* Camera Toolbar */}
        <div className="viewport-toolbar">
          <button
            className={`btn-session ${sessionActive ? 'is-live' : ''}`}
            onClick={handleToggleSession}
          >
            {sessionActive ? <Square size={15} /> : sourceMode === 'screen' ? <Monitor size={15} /> : <Play size={15} />}
            {sessionActive
              ? 'End Session'
              : sourceMode === 'screen'
                ? 'Capture TPS'
                : 'Start Session'}
          </button>

          {sessionActive && sourceMode === 'screen' && (
            <button
              className="btn-ghost"
              onClick={monitor.repickWindow}
              title={monitor.streamLabel ? `Capturing: ${monitor.streamLabel}` : 'Switch captured window'}
            >
              <RefreshCw size={14} />
              Window
            </button>
          )}

          <button
            className={`btn-ghost ${editingRoi ? 'is-active' : ''}`}
            onClick={() => {
              setCompactCamera(false);
              setEditingRoi((e) => !e);
            }}
          >
            <Crop size={15} />
            {editingRoi ? 'Done Box' : 'ROI Box'}
          </button>

          <button
            className={`btn-ghost ${autoTrigger ? 'is-active' : ''}`}
            onClick={() => setAutoTrigger((a) => !a)}
          >
            <Zap size={15} />
            {autoTrigger ? 'Auto' : 'Manual'}
          </button>

          {demoMode && (
            <button
              className="btn-accent-sm"
              onClick={handleSimulateNextShot}
              title="Render next sample TrackMan screen so the ROI auto-detector triggers"
            >
              Sim Shot →
            </button>
          )}
        </div>

        {demoMode && apiKey && (
          <label className="demo-gemini-row">
            <input
              type="checkbox"
              checked={demoUseGemini}
              onChange={(e) => setDemoUseGemini(e.target.checked)}
            />
            <span>Send Test Screen snapshots to real Gemini Vision API</span>
          </label>
        )}
      </section>

      {statusNotice && <div className="notice-pill">{statusNotice}</div>}

      {/* Primary Bay Action Bar */}
      <div className="bay-dock">
        <button
          className="btn-snap"
          disabled={isAnalyzing}
          onClick={() => {
            if (!sessionActive) {
              onStartSession(mode).then(() => {
                setSessionActive(true);
                setTimeout(() => monitor.manualSnap(), 80);
              });
            } else {
              monitor.manualSnap();
            }
          }}
        >
          <Camera size={20} />
          <span>{isAnalyzing ? 'Reading…' : 'Snap Shot'}</span>
        </button>

        <button
          className={`btn-mic ${listening ? 'is-listening' : ''}`}
          onClick={toggleVoiceQa}
        >
          {listening ? <MicOff size={20} /> : <Mic size={20} />}
          <span>{listening ? 'Stop Mic' : 'Ask Coach'}</span>
        </button>

        <button
          className={`btn-chat-toggle ${qaOpen ? 'is-open' : ''}`}
          onClick={() => setQaOpen((o) => !o)}
          title="Open Q&A chat"
        >
          <MessageSquare size={20} />
        </button>
      </div>

      {liveTranscript && <div className="transcript-pill">{liveTranscript}</div>}

      {/* Expandable Voice/Text Q&A Drawer */}
      {qaOpen && (
        <section className="qa-panel">
          <div className="qa-header">
            <span>Ask Coach / Caddie</span>
            <div className="qa-quick-chips">
              <button onClick={() => sendQaQuestion('Why did my last shot miss?')}>
                Why the miss?
              </button>
              <button onClick={() => sendQaQuestion('Give me one quick drill for the next 5 balls')}>
                5-ball drill
              </button>
              <button onClick={() => sendQaQuestion('What club should I hit here?')}>
                Club choice?
              </button>
            </div>
          </div>

          <div className="qa-messages">
            {messages.length === 0 ? (
              <p className="muted-sm">
                Ask anything hands-free via Mic or type below (e.g., “Should I play a punch 6-iron into this wind?”).
              </p>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`qa-bubble ${m.role}`}>
                  {m.text}
                </div>
              ))
            )}
            {qaBusy && <div className="qa-bubble coach">Thinking…</div>}
          </div>

          <form
            className="qa-form"
            onSubmit={(e) => {
              e.preventDefault();
              sendQaQuestion(qaInput);
            }}
          >
            <input
              type="text"
              placeholder="Ask your coach or caddie…"
              value={qaInput}
              onChange={(e) => setQaInput(e.target.value)}
            />
            <button type="submit" disabled={qaBusy || !qaInput.trim()}>
              <Send size={16} />
            </button>
          </form>
        </section>
      )}
        </div>

        <div className="bay-col-right">
      {/* Huge Glanceable Coach Card */}
      <section
        className={`coach-card quality-${displayFeedback?.shotQuality ?? 'idle'}`}
      >
        <div className="coach-card-top">
          <div className="coach-eyebrow">
            <Sparkles size={14} />
            <span>
              {displayFeedback
                ? displayFeedback.screenType === 'course_setup'
                  ? 'CADDIE READ'
                  : `${mode === 'course' ? 'COURSE' : 'RANGE'} COACH · SHOT #${sessionShots.length}`
                : 'SIMCOACH READY'}
            </span>
          </div>
          {displayFeedback?.metrics.club && (
            <span className="club-badge">{displayFeedback.metrics.club}</span>
          )}
        </div>

        {displayFeedback ? (
          <>
            <h2 className="coach-headline">{displayFeedback.headline}</h2>
            <p className="coach-tip">{displayFeedback.tip}</p>

            {displayFeedback.drillOrAdjust && (
              <div className="coach-cue">
                <CheckCircle2 size={15} />
                <span>{displayFeedback.drillOrAdjust}</span>
              </div>
            )}

            {displayFeedback.patternNote && (
              <div className="coach-pattern">Pattern: {displayFeedback.patternNote}</div>
            )}

            {/* Virtual Course Context Strip */}
            {displayFeedback.courseContext && (
              <div className="course-strip">
                {displayFeedback.courseContext.hole != null && (
                  <span>Hole {displayFeedback.courseContext.hole}</span>
                )}
                {displayFeedback.courseContext.distanceToPin != null && (
                  <span>
                    {displayFeedback.courseContext.distanceToPin} {displayDistUnit}
                  </span>
                )}
                {displayFeedback.courseContext.wind && (
                  <span>{displayFeedback.courseContext.wind}</span>
                )}
                {displayFeedback.courseContext.elevation && (
                  <span>{displayFeedback.courseContext.elevation}</span>
                )}
                {displayFeedback.courseContext.recommendedClub && (
                  <span className="rec-club">
                    Club: {displayFeedback.courseContext.recommendedClub}
                  </span>
                )}
              </div>
            )}

            {/* TrackMan Metrics Strip */}
            {displayFeedback.screenType !== 'course_setup' && (
              <>
                <ShotVisualizer
                  metrics={displayFeedback.metrics}
                  sessionShots={sessionShots}
                  handedness={profile.handedness}
                  units={profile.units}
                />

                <div className="metrics-grid">
                <div className="metric-tile primary">
                  <span className="m-lbl">CARRY</span>
                  <span className="m-val">
                    {displayFeedback.metrics.carry ?? '--'}
                    <small>{displayDistUnit}</small>
                  </span>
                </div>
                <div className="metric-tile">
                  <span className="m-lbl">PATH</span>
                  <span className="m-val">
                    {fmtSigned(displayFeedback.metrics.clubPath)}
                  </span>
                </div>
                <div className="metric-tile">
                  <span className="m-lbl">FACE</span>
                  <span className="m-val">
                    {fmtSigned(displayFeedback.metrics.faceAngle)}
                  </span>
                </div>
                <div className="metric-tile">
                  <span className="m-lbl">F2P</span>
                  <span className="m-val">
                    {fmtSigned(displayFeedback.metrics.faceToPath)}
                  </span>
                </div>
                <div className="metric-tile">
                  <span className="m-lbl">SMASH</span>
                  <span className="m-val">
                    {displayFeedback.metrics.smashFactor != null
                      ? displayFeedback.metrics.smashFactor.toFixed(2)
                      : '--'}
                  </span>
                </div>
                <div className="metric-tile">
                  <span className="m-lbl">SPIN</span>
                  <span className="m-val">
                    {displayFeedback.metrics.spinRate ?? '--'}
                  </span>
                </div>
                <div className="metric-tile">
                  <span className="m-lbl">BALL SPD</span>
                  <span className="m-val">
                    {displayFeedback.metrics.ballSpeed ?? '--'}
                    <small>{displaySpeedUnit}</small>
                  </span>
                </div>
                <div className="metric-tile">
                  <span className="m-lbl">AoA</span>
                  <span className="m-val">
                    {fmtSigned(displayFeedback.metrics.attackAngle)}
                  </span>
                </div>
              </div>
              </>
            )}
          </>
        ) : (
          <div className="coach-empty">
            <p>
              {sourceMode === 'screen'
                ? 'Click "Capture TrackMan Window" and select your TrackMan Performance Studio window or projector monitor — zero camera needed.'
                : demoMode
                  ? 'Tap "Start Session" then "Sim Shot →" (or "Snap Shot") to test live auto-capture and AI coaching right now.'
                  : 'Point your phone at the TrackMan screen, frame the data tiles with ROI Box, and hit Start Session.'}
            </p>
          </div>
        )}
      </section>
        </div>
      </div>
    </div>
  );
};
