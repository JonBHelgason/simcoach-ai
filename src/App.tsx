import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Crosshair, History, Settings, Upload } from 'lucide-react';
import { BayView } from './components/BayView';
import { HistoryView } from './components/HistoryView';
import { ImportView } from './components/ImportView';
import { PlanView } from './components/PlanView';
import { QrHandoffModal } from './components/QrHandoffModal';
import { SettingsView } from './components/SettingsView';
import {
  consumeSharedFile,
  DEFAULT_PROFILE,
  DEFAULT_ROI_PRESETS,
  deleteSession,
  loadAllShots,
  loadApiKey,
  loadGripCheck,
  loadProfile,
  loadRoiPresets,
  loadSessions,
  loadTrainingPlans,
  saveApiKey,
  saveGripCheck,
  saveProfile,
  saveRoiPresets,
  saveSession,
  saveShot,
  saveShotsBulk,
  saveTrainingPlans,
} from './services/storage';
import type {
  AudioCadence,
  GolferProfile,
  GripCheckResult,
  RoiPresets,
  RoiRect,
  SessionDebrief,
  SessionRecord,
  ShotRecord,
  SimMode,
  TrainingPlan,
} from './types';
import { verifyPlanAgainstSession } from './utils/golfAnalytics';
import { decodeHandoffHash, type HandoffPayload } from './utils/qrHandoff';

type Tab = 'bay' | 'plan' | 'import' | 'history' | 'settings';

export const App: React.FC = () => {
  const [tab, setTab] = useState<Tab>('bay');
  const [ready, setReady] = useState(false);

  const [apiKey, setApiKey] = useState('');
  const [profile, setProfile] = useState<GolferProfile>(DEFAULT_PROFILE);
  const [roiPresets, setRoiPresets] = useState<RoiPresets>(DEFAULT_ROI_PRESETS);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [allShots, setAllShots] = useState<ShotRecord[]>([]);
  const [plans, setPlans] = useState<TrainingPlan[]>([]);
  const [gripCheck, setGripCheck] = useState<GripCheckResult | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [pendingSharedFile, setPendingSharedFile] = useState<File | null>(null);
  const [qrPayload, setQrPayload] = useState<HandoffPayload | null>(null);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);

  const reloadAll = useCallback(async () => {
    const [k, p, r, sess, shots, savedPlans, savedGrip] = await Promise.all([
      loadApiKey(),
      loadProfile(),
      loadRoiPresets(),
      loadSessions(),
      loadAllShots(),
      loadTrainingPlans(),
      loadGripCheck(),
    ]);
    setApiKey(k);
    setProfile(p);
    setRoiPresets(r);
    setSessions(sess);
    setAllShots(shots);
    setPlans(savedPlans);
    setGripCheck(savedGrip);
    setReady(true);
  }, []);

  useEffect(() => {
    reloadAll();

    // Check if Android Web Share Target passed a TrackMan screenshot or CSV
    consumeSharedFile().then((file) => {
      if (file) {
        setPendingSharedFile(file);
        setTab('import');
      }
    });
  }, [reloadAll]);

  // Receive QR Code Handoff links (#handoff=...) on Nothing Phone (2)
  useEffect(() => {
    const processHash = async () => {
      if (!window.location.hash.includes('handoff=')) return;
      const decoded = await decodeHandoffHash(window.location.hash);
      if (!decoded) return;

      // Clear hash cleanly so refreshing doesn't re-trigger
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`
      );

      let parts: string[] = [];
      if (decoded.session) {
        await saveSession(decoded.session);
        if (decoded.shots && decoded.shots.length > 0) {
          await saveShotsBulk(decoded.shots);
          parts.push(`${decoded.shots.length} shots from "${decoded.session.title}"`);
        } else {
          parts.push(`"${decoded.session.title}"`);
        }
      }
      if (decoded.activePlan) {
        const existing = await loadTrainingPlans();
        const deduped = [
          decoded.activePlan,
          ...existing.filter((p) => p.id !== decoded.activePlan!.id),
        ];
        await saveTrainingPlans(deduped);
        parts.push('Active Training Plan');
      }

      await reloadAll();
      setSyncBanner(`Synced from TrackMan PC: ${parts.join(' + ')}!`);
      setTab(decoded.kind === 'plan' && !decoded.session ? 'plan' : 'history');
    };

    processHash();
    window.addEventListener('hashchange', processHash);
    return () => window.removeEventListener('hashchange', processHash);
  }, [reloadAll]);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? null;

  const sessionShots = activeSession
    ? allShots
        .filter((s) => s.sessionId === activeSession.id)
        .sort((a, b) => a.timestamp - b.timestamp)
    : [];

  const handleStartSession = async (mode: SimMode): Promise<SessionRecord> => {
    const now = Date.now();
    const label = new Date(now).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
    const session: SessionRecord = {
      id: `sess_${now}`,
      title: `${mode === 'course' ? 'Virtual Course' : 'Range Practice'} · ${label}`,
      mode,
      startedAt: now,
      shotCount: 0,
    };
    await saveSession(session);
    setSessions((prev) => [session, ...prev]);
    setActiveSessionId(session.id);
    return session;
  };

  const handleEndSession = async () => {
    if (!activeSession) return;
    const ended: SessionRecord = {
      ...activeSession,
      endedAt: Date.now(),
      shotCount: sessionShots.length,
    };
    await saveSession(ended);
    setSessions((prev) => prev.map((s) => (s.id === ended.id ? ended : s)));

    // Auto-grade active pending plan against this finished session
    const activePending = plans.find((p) => p.status === 'pending');
    let nextActivePlan = activePending ?? undefined;
    if (activePending && sessionShots.length >= 2) {
      const verification = verifyPlanAgainstSession(
        activePending,
        ended,
        sessionShots
      );
      nextActivePlan = { ...activePending, lastVerification: verification };
      const updatedPlans = plans.map((p) =>
        p.id === activePending.id ? nextActivePlan! : p
      );
      setPlans(updatedPlans);
      await saveTrainingPlans(updatedPlans);
    }

    // Pop up End-of-Session QR Code Handoff automatically when shots were logged
    if (sessionShots.length > 0) {
      setQrPayload({
        kind: 'session',
        session: ended,
        shots: sessionShots,
        activePlan: nextActivePlan,
      });
    }

    setActiveSessionId(null);
  };

  const handleSavePlan = async (plan: TrainingPlan) => {
    const next = [plan, ...plans];
    setPlans(next);
    await saveTrainingPlans(next);
  };

  const handleUpdatePlan = async (plan: TrainingPlan) => {
    const next = plans.map((p) => (p.id === plan.id ? plan : p));
    setPlans(next);
    await saveTrainingPlans(next);
  };

  const handleDeletePlan = async (planId: string) => {
    const next = plans.filter((p) => p.id !== planId);
    setPlans(next);
    await saveTrainingPlans(next);
  };

  const handleSaveGripCheck = async (check: GripCheckResult) => {
    setGripCheck(check);
    await saveGripCheck(check);
  };

  const activePlan = plans.find((p) => p.status === 'pending') ?? null;

  const handleRecordShot = async (shot: ShotRecord) => {
    await saveShot(shot);
    setAllShots((prev) => [shot, ...prev]);
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== shot.sessionId) return s;
        const updated = { ...s, shotCount: s.shotCount + 1 };
        saveSession(updated);
        return updated;
      })
    );
  };

  const handleCommitImport = async (
    session: SessionRecord,
    shots: ShotRecord[]
  ) => {
    await saveSession(session);
    await saveShotsBulk(shots);
    setSessions((prev) => [session, ...prev]);
    setAllShots((prev) => [...shots, ...prev]);
  };

  const handleSaveDebrief = async (
    sessionId: string,
    debrief: SessionDebrief
  ) => {
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return;
    const updated = { ...target, debrief };
    await saveSession(updated);
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? updated : s)));
  };

  const handleDeleteSession = async (sessionId: string) => {
    await deleteSession(sessionId);
    if (activeSessionId === sessionId) setActiveSessionId(null);
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    setAllShots((prev) => prev.filter((s) => s.sessionId !== sessionId));
  };

  const handleUpdateRoi = (mode: SimMode, roi: RoiRect) => {
    setRoiPresets((prev) => {
      const next = { ...prev, [mode]: roi };
      saveRoiPresets(next);
      return next;
    });
  };

  const handleSaveProfile = async (next: GolferProfile) => {
    setProfile(next);
    await saveProfile(next);
  };

  const handleUpdateAudioCadence = (cadence: AudioCadence) => {
    handleSaveProfile({ ...profile, audioCadence: cadence });
  };

  const handleSaveApiKey = async (key: string) => {
    const trimmed = key.trim();
    setApiKey(trimmed);
    await saveApiKey(trimmed);
  };

  if (!ready) {
    return (
      <div className="boot-screen">
        <div className="boot-logo">SIMCOACH</div>
        <p className="muted-sm">Loading local bay data…</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="brand-header">
        <div className="brand-left">
          <span className="brand-dot" />
          <span className="brand-name">SIMCOACH</span>
          <span className="brand-tag">TRACKMAN AI</span>
        </div>

        <nav className="desktop-nav" aria-label="Primary">
          <button
            className={tab === 'bay' ? 'active' : ''}
            onClick={() => setTab('bay')}
          >
            <Crosshair size={16} />
            <span>Bay</span>
            {activeSession && <span className="nav-live-dot" title="TrackMan session active" />}
          </button>
          <button
            className={tab === 'plan' ? 'active' : ''}
            onClick={() => setTab('plan')}
          >
            <ClipboardList size={16} />
            <span>Plan</span>
          </button>
          <button
            className={tab === 'import' ? 'active' : ''}
            onClick={() => setTab('import')}
          >
            <Upload size={16} />
            <span>Import</span>
          </button>
          <button
            className={tab === 'history' ? 'active' : ''}
            onClick={() => setTab('history')}
          >
            <History size={16} />
            <span>History</span>
          </button>
          <button
            className={tab === 'settings' ? 'active' : ''}
            onClick={() => setTab('settings')}
          >
            <Settings size={16} />
            <span>Coach</span>
          </button>
        </nav>

        <span className="brand-style-chip">{profile.coachingDepth}</span>
      </header>

      <main className="app-main">
        {syncBanner && (
          <div className="saved-banner sync-toast">
            <span>{syncBanner}</span>
            <button className="btn-link" onClick={() => setSyncBanner(null)}>
              Dismiss
            </button>
          </div>
        )}

        {/* Keep BayView mounted across tab switches so PC Window Share / Camera stream stays alive */}
        <div style={{ display: tab === 'bay' ? 'block' : 'none' }}>
          <BayView
            apiKey={apiKey}
            profile={profile}
            roiPresets={roiPresets}
            activeSession={activeSession}
            sessionShots={sessionShots}
            activePlan={activePlan}
            onStartSession={handleStartSession}
            onEndSession={handleEndSession}
            onRecordShot={handleRecordShot}
            onUpdateRoi={handleUpdateRoi}
            onUpdateAudioCadence={handleUpdateAudioCadence}
            onOpenSettings={() => setTab('settings')}
            onOpenPlan={() => setTab('plan')}
          />
        </div>

        {tab === 'plan' && (
          <PlanView
            apiKey={apiKey}
            profile={profile}
            sessions={sessions}
            allShots={allShots}
            plans={plans}
            gripCheck={gripCheck}
            onSavePlan={handleSavePlan}
            onUpdatePlan={handleUpdatePlan}
            onDeletePlan={handleDeletePlan}
            onSaveGripCheck={handleSaveGripCheck}
            onOpenSettings={() => setTab('settings')}
            onSharePlanQr={(plan) =>
              setQrPayload({ kind: 'plan', activePlan: plan })
            }
          />
        )}

        {tab === 'import' && (
          <ImportView
            apiKey={apiKey}
            profile={profile}
            pendingSharedFile={pendingSharedFile}
            onClearSharedFile={() => setPendingSharedFile(null)}
            onCommitImport={handleCommitImport}
            onOpenSettings={() => setTab('settings')}
            onGoToHistory={() => setTab('history')}
          />
        )}

        {tab === 'history' && (
          <HistoryView
            apiKey={apiKey}
            profile={profile}
            sessions={sessions}
            allShots={allShots}
            onSaveDebrief={handleSaveDebrief}
            onDeleteSession={handleDeleteSession}
            onShareSessionQr={(session, shots) =>
              setQrPayload({
                kind: 'session',
                session,
                shots,
                activePlan: activePlan ?? undefined,
              })
            }
          />
        )}

        {tab === 'settings' && (
          <SettingsView
            apiKey={apiKey}
            profile={profile}
            onSaveApiKey={handleSaveApiKey}
            onSaveProfile={handleSaveProfile}
            onReloadAll={reloadAll}
          />
        )}
      </main>

      <nav className="bottom-nav">
        <button
          className={tab === 'bay' ? 'active' : ''}
          onClick={() => setTab('bay')}
        >
          <Crosshair size={20} />
          <span>Bay</span>
        </button>
        <button
          className={tab === 'plan' ? 'active' : ''}
          onClick={() => setTab('plan')}
        >
          <ClipboardList size={20} />
          <span>Plan</span>
        </button>
        <button
          className={tab === 'import' ? 'active' : ''}
          onClick={() => setTab('import')}
        >
          <Upload size={20} />
          <span>Import</span>
        </button>
        <button
          className={tab === 'history' ? 'active' : ''}
          onClick={() => setTab('history')}
        >
          <History size={20} />
          <span>History</span>
        </button>
        <button
          className={tab === 'settings' ? 'active' : ''}
          onClick={() => setTab('settings')}
        >
          <Settings size={20} />
          <span>Coach</span>
        </button>
      </nav>
      <QrHandoffModal payload={qrPayload} onClose={() => setQrPayload(null)} />
    </div>
  );
};
