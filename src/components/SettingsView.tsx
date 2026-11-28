import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Smartphone,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import { testGeminiKey, type GeminiModelInfo } from '../services/gemini';
import { exportBackupJson, importBackupJson } from '../services/storage';
import { speakCoach } from '../services/voice';
import type {
  AudioCadence,
  CoachingDepth,
  GolferProfile,
  Handedness,
  UnitSystem,
} from '../types';

interface SettingsViewProps {
  apiKey: string;
  profile: GolferProfile;
  onSaveApiKey: (key: string) => Promise<void>;
  onSaveProfile: (profile: GolferProfile) => Promise<void>;
  onReloadAll: () => Promise<void>;
}

const DEFAULT_GEMINI_MODELS: GeminiModelInfo[] = [
  { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash (Free Tier · Recommended)' },
  { id: 'gemini-2.5-flash-lite', displayName: 'Gemini 2.5 Flash-Lite (Free Tier · Ultra-Fast)' },
  { id: 'gemini-3-flash-preview', displayName: 'Gemini 3 Flash Preview (Fast Next-Gen)' },
  { id: 'gemini-3.1-pro-preview', displayName: 'Gemini 3.1 Pro Preview (Paid Billing Only)' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  apiKey,
  profile,
  onSaveApiKey,
  onSaveProfile,
  onReloadAll,
}) => {
  const [keyDraft, setKeyDraft] = useState(apiKey);
  const [testingKey, setTestingKey] = useState(false);
  const [liveModels, setLiveModels] = useState<GeminiModelInfo[]>([]);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  const modelOptions = React.useMemo(() => {
    const merged = [...liveModels];
    for (const m of DEFAULT_GEMINI_MODELS) {
      if (!merged.some((x) => x.id === m.id)) merged.push(m);
    }
    if (profile.geminiModel && !merged.some((x) => x.id === profile.geminiModel)) {
      merged.unshift({ id: profile.geminiModel, displayName: profile.geminiModel });
    }
    return merged;
  }, [liveModels, profile.geminiModel]);

  const updateField = <K extends keyof GolferProfile>(
    field: K,
    value: GolferProfile[K]
  ) => {
    onSaveProfile({ ...profile, [field]: value });
  };

  const handleSaveKey = async () => {
    await onSaveApiKey(keyDraft);
    setTestResult({ ok: true, message: 'API key saved locally on this device.' });
  };

  const handleTestKey = async () => {
    if (!keyDraft.trim()) {
      setTestResult({ ok: false, message: 'Enter a Gemini API key first.' });
      return;
    }
    setTestingKey(true);
    setTestResult(null);
    await onSaveApiKey(keyDraft);
    const res = await testGeminiKey(keyDraft.trim(), profile.geminiModel);
    if (res.models && res.models.length > 0) {
      setLiveModels(res.models);
    }
    if (res.ok && res.recommendedModel) {
      updateField('geminiModel', res.recommendedModel);
    }
    setTestResult({ ok: res.ok, message: res.message });
    setTestingKey(false);
  };

  const handleClubCarryChange = (id: string, carry: number) => {
    const next = profile.clubs.map((c) =>
      c.id === id ? { ...c, targetCarry: carry } : c
    );
    updateField('clubs', next);
  };

  const handleExport = async () => {
    const json = await exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `simcoach-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice('Backup JSON downloaded.');
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      const res = await importBackupJson(text);
      await onReloadAll();
      setBackupNotice(`Restored ${res.sessions} sessions & ${res.shots} shots.`);
    } catch {
      setBackupNotice('Invalid backup JSON file.');
    }
  };

  const distUnit = profile.units === 'metric' ? 'm' : 'yd';

  return (
    <div className="view-stack">
      <header className="view-header">
        <h1>Coach &amp; Settings</h1>
        <p className="muted-sm">
          Stored 100% locally on your Nothing Phone (2) — no account or cloud server needed.
        </p>
      </header>

      <div className="settings-grid">
      {/* Gemini API Key */}
      <section className="card">
        <div className="row-gap-sm card-title-row">
          <KeyRound size={17} className="accent-green" />
          <h3>Google Gemini API Key</h3>
        </div>
        <p className="muted-sm">
          Used directly from your phone to read TrackMan screens and coach your swings.
          Get a free key at{' '}
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
            className="inline-link"
          >
            Google AI Studio <ExternalLink size={12} />
          </a>
          .
        </p>

        <div className="key-row">
          <input
            type="password"
            placeholder="AIzaSy…"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            autoComplete="off"
          />
          <button className="btn-secondary" onClick={handleSaveKey}>
            Save
          </button>
          <button
            className="btn-primary"
            disabled={testingKey}
            onClick={handleTestKey}
          >
            {testingKey ? 'Testing…' : 'Test'}
          </button>
        </div>

        <label className="field-label">
          Gemini Model {liveModels.length > 0 ? `(${liveModels.length} live models loaded)` : ''}
          <select
            value={profile.geminiModel}
            onChange={(e) => updateField('geminiModel', e.target.value)}
          >
            {modelOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName} ({m.id})
              </option>
            ))}
          </select>
        </label>

        {testResult && (
          <div className={`test-result ${testResult.ok ? 'ok' : 'fail'}`}>
            {testResult.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
            <span>{testResult.message}</span>
          </div>
        )}
      </section>

      {/* Golfer Profile & Coaching Style */}
      <section className="card">
        <h3>Golfer Profile &amp; Coaching</h3>

        <div className="two-col">
          <label className="field-label">
            Handedness
            <select
              value={profile.handedness}
              onChange={(e) =>
                updateField('handedness', e.target.value as Handedness)
              }
            >
              <option value="right">Right-handed</option>
              <option value="left">Left-handed</option>
            </select>
          </label>

          <label className="field-label">
            Handicap
            <input
              type="text"
              value={profile.handicap}
              onChange={(e) => updateField('handicap', e.target.value)}
              placeholder="e.g. 14"
            />
          </label>
        </div>

        <label className="field-label">
          Common Miss / Goal
          <input
            type="text"
            value={profile.commonMiss}
            onChange={(e) => updateField('commonMiss', e.target.value)}
            placeholder="e.g. Slice with driver, want tighter 7-iron dispersion"
          />
        </label>

        <div className="two-col">
          <label className="field-label">
            Coaching Style
            <select
              value={profile.coachingDepth}
              onChange={(e) =>
                updateField('coachingDepth', e.target.value as CoachingDepth)
              }
            >
              <option value="practical">Practical (Feel-First)</option>
              <option value="technical">Technical (TrackMan D-Plane)</option>
              <option value="beginner">Beginner (Simple &amp; Clear)</option>
            </select>
          </label>

          <label className="field-label">
            Fallback Units (auto-read from TrackMan live)
            <select
              value={profile.units}
              onChange={(e) => updateField('units', e.target.value as UnitSystem)}
            >
              <option value="metric">Meters / km/h</option>
              <option value="imperial">Yards / mph</option>
            </select>
          </label>
        </div>
      </section>

      {/* Bay Audio & Auto-Trigger Timing */}
      <section className="card">
        <div className="row-between card-title-row">
          <h3>Bay Audio &amp; Camera Trigger</h3>
          <button
            className="btn-ghost"
            onClick={() =>
              speakCoach(
                'SimCoach audio ready. Smooth tempo on the next swing.',
                profile.voiceRate
              )
            }
          >
            <Volume2 size={14} />
            Test Voice
          </button>
        </div>

        <div className="two-col">
          <label className="field-label">
            Default Audio Cadence
            <select
              value={profile.audioCadence}
              onChange={(e) =>
                updateField('audioCadence', e.target.value as AudioCadence)
              }
            >
              <option value="smart">Smart (Misses, patterns &amp; new holes)</option>
              <option value="always">Speak after every shot</option>
              <option value="silent">Silent bay (visual only)</option>
            </select>
          </label>

          <label className="field-label">
            Voice Speed ({profile.voiceRate.toFixed(2)}x)
            <input
              type="range"
              min="0.85"
              max="1.3"
              step="0.05"
              value={profile.voiceRate}
              onChange={(e) => updateField('voiceRate', parseFloat(e.target.value))}
            />
          </label>
        </div>

        <div className="two-col">
          <label className="field-label">
            Settle Wait ({profile.settleSeconds.toFixed(1)}s)
            <input
              type="range"
              min="0.8"
              max="3.0"
              step="0.1"
              value={profile.settleSeconds}
              onChange={(e) =>
                updateField('settleSeconds', parseFloat(e.target.value))
              }
            />
          </label>

          <label className="field-label">
            Cooldown ({profile.cooldownSeconds}s)
            <input
              type="range"
              min="2"
              max="12"
              step="1"
              value={profile.cooldownSeconds}
              onChange={(e) =>
                updateField('cooldownSeconds', parseInt(e.target.value, 10))
              }
            />
          </label>
        </div>
      </section>

      {/* Stock Club Bag */}
      <section className="card">
        <h3>Stock Club Bag ({distUnit} carry)</h3>
        <p className="muted-sm">
          Used by the Virtual Course caddie to recommend clubs into wind and elevation.
        </p>
        <div className="bag-grid">
          {profile.clubs.map((club) => (
            <label key={club.id} className="bag-item">
              <span>{club.shortName}</span>
              <input
                type="number"
                value={club.targetCarry}
                onChange={(e) =>
                  handleClubCarryChange(
                    club.id,
                    Math.max(20, parseInt(e.target.value, 10) || 0)
                  )
                }
              />
            </label>
          ))}
        </div>
      </section>

      {/* Nothing Phone 2 Install Guide */}
      <section className="card">
        <div className="row-gap-sm card-title-row">
          <Smartphone size={17} className="accent-green" />
          <h3>Install on Nothing Phone (2)</h3>
        </div>
        <ol className="steps-list">
          <li>
            Deploy the built <code>dist/</code> folder to free HTTPS hosting (GitHub
            Pages, Cloudflare Pages, or Vercel).
          </li>
          <li>
            Open the HTTPS URL in <strong>Chrome</strong> on your Nothing Phone (2).
          </li>
          <li>
            Tap Chrome menu <strong>⋮ → Install app</strong> (or Add to Home screen) so it
            runs full-screen and registers in Android Share for TrackMan screenshots.
          </li>
          <li>
            At the work simulator: sign into TrackMan with the TrackMan Golf app QR code as
            normal, prop your phone facing the bay screen, frame the bottom tiles with{' '}
            <strong>ROI Box</strong>, and swing!
          </li>
        </ol>
      </section>

      {/* Local Data Backup */}
      <section className="card">
        <h3>Local Data Backup</h3>
        <div className="two-col">
          <button className="btn-secondary" onClick={handleExport}>
            <Download size={15} />
            Export JSON
          </button>
          <label className="btn-secondary file-btn">
            <Upload size={15} />
            Restore JSON
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImport(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {backupNotice && <p className="muted-xs mt-sm">{backupNotice}</p>}
      </section>
      </div>
    </div>
  );
};
