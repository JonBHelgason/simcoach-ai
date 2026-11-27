import React, { useEffect, useState } from 'react';
import {
  Check,
  FileSpreadsheet,
  Image as ImageIcon,
  Share2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { analyzeTrackManScreenshot } from '../services/gemini';
import type {
  GolferProfile,
  SessionRecord,
  ShotRecord,
  SimMode,
  TrackManMetrics,
} from '../types';
import { parseTrackManCsv } from '../utils/trackmanCsv';

interface ImportViewProps {
  apiKey: string;
  profile: GolferProfile;
  pendingSharedFile: File | null;
  onClearSharedFile: () => void;
  onCommitImport: (session: SessionRecord, shots: ShotRecord[]) => Promise<void>;
  onOpenSettings: () => void;
  onGoToHistory: () => void;
}

interface PreviewShot {
  metrics: TrackManMetrics;
  shotQuality: ShotRecord['shotQuality'];
  headline: string;
  tip: string;
}

const SAMPLE_TRACKMAN_CSV = `Club,Carry,Total,Ball Speed,Club Speed,Smash Factor,Launch Angle,Club Path,Face Angle,Attack Angle,Spin Rate,Side
Driver,228.4,246.1,146.2,100.8,1.45,11.4,-3.8,1.1,-1.5,3180,22.4 R
Driver,239.2,261.5,149.8,101.6,1.47,12.8,-0.9,0.4,1.8,2490,4.2 R
Driver,219.0,233.4,142.1,100.4,1.42,10.2,-4.7,1.9,-2.2,3540,31.0 R
7 Iron,153.6,161.0,114.2,84.0,1.36,17.2,-2.4,-0.3,-3.6,6580,6.5 R
7 Iron,158.1,165.4,116.5,84.8,1.37,16.5,0.6,0.2,-4.0,6410,1.8 L
7 Iron,146.9,154.2,110.8,83.9,1.32,18.1,-3.9,0.5,-2.9,6920,14.2 R
PW,121.4,125.0,96.4,76.8,1.26,24.8,-1.1,-0.2,-4.8,8640,2.4 L`;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const ImportView: React.FC<ImportViewProps> = ({
  apiKey,
  profile,
  pendingSharedFile,
  onClearSharedFile,
  onCommitImport,
  onOpenSettings,
  onGoToHistory,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionTitle, setSessionTitle] = useState('');
  const [mode, setMode] = useState<SimMode>('range');
  const [source, setSource] = useState<'csv' | 'screenshot'>('csv');
  const [summaryTip, setSummaryTip] = useState('');
  const [previewShots, setPreviewShots] = useState<PreviewShot[]>([]);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const handleFile = async (file: File) => {
    setError(null);
    setSavedSuccess(false);
    setPreviewShots([]);

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.csv') || file.type === 'text/csv' || file.type === 'text/plain') {
      const text = await file.text();
      processCsvText(text, file.name.replace(/\.csv$/i, ''));
      return;
    }

    if (file.type.startsWith('image/')) {
      if (!apiKey) {
        setError(
          'Extracting TrackMan screenshots requires your Gemini API key. Add it in Settings first.'
        );
        return;
      }
      setBusy(true);
      try {
        const base64 = await fileToBase64(file);
        const extracted = await analyzeTrackManScreenshot({
          apiKey,
          model: profile.geminiModel,
          imageBase64: base64,
          mimeType: file.type || 'image/jpeg',
          profile,
        });
        setSource('screenshot');
        setSessionTitle(extracted.sessionTitle);
        setMode(extracted.mode);
        setSummaryTip(extracted.summaryTip);
        setPreviewShots(extracted.shots);
        if (extracted.shots.length === 0) {
          setError('No shot data rows were found in that screenshot.');
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to parse TrackMan screenshot.'
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    setError('Unsupported file type. Upload a TrackMan .csv export or screenshot image.');
  };

  const processCsvText = (csvText: string, titleHint: string) => {
    const parsed = parseTrackManCsv(csvText);
    if (parsed.shots.length === 0) {
      setError(
        'Could not find TrackMan shot columns (Carry, Ball Speed, Club Path, etc.) in that CSV.'
      );
      return;
    }

    const mapped: PreviewShot[] = parsed.shots.map((m) => {
      const f2p = m.faceToPath ?? 0;
      const quality: ShotRecord['shotQuality'] =
        Math.abs(f2p) >= 5 ? 'miss' : Math.abs(f2p) >= 2.8 ? 'tweak' : 'solid';
      return {
        metrics: m,
        shotQuality: quality,
        headline: `${m.club || 'Shot'} · ${m.carry ?? '--'} ${profile.units === 'metric' ? 'm' : 'yd'}`,
        tip:
          m.clubPath != null && m.faceToPath != null
            ? `Path ${m.clubPath > 0 ? '+' : ''}${m.clubPath}°, Face-to-Path ${m.faceToPath > 0 ? '+' : ''}${m.faceToPath}°. Open History after saving to run a full Gemini AI debrief.`
            : 'Imported from TrackMan CSV.',
      };
    });

    setSource('csv');
    setSessionTitle(titleHint || 'TrackMan CSV Session');
    setMode('range');
    setSummaryTip(
      `Parsed ${mapped.length} shots (${parsed.detectedColumns.slice(0, 6).join(', ')}). Save this session to run a full Gemini AI debrief & update your Club Trends.`
    );
    setPreviewShots(mapped);
  };

  useEffect(() => {
    if (!pendingSharedFile) return;
    handleFile(pendingSharedFile);
    onClearSharedFile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSharedFile]);

  const handleSaveSession = async () => {
    if (previewShots.length === 0) return;
    const now = Date.now();
    const sessionId = `sess_${now}`;
    const session: SessionRecord = {
      id: sessionId,
      title: sessionTitle.trim() || 'Imported TrackMan Session',
      mode,
      startedAt: now,
      endedAt: now,
      shotCount: previewShots.length,
    };

    const records: ShotRecord[] = previewShots.map((p, idx) => ({
      id: `shot_${now}_${idx}`,
      sessionId,
      timestamp: now + idx * 1000,
      mode,
      source,
      screenType: mode === 'course' ? 'course_shot' : 'range_shot',
      metrics: p.metrics,
      shotQuality: p.shotQuality,
      headline: p.headline,
      tip: p.tip,
    }));

    await onCommitImport(session, records);
    setSavedSuccess(true);
  };

  const distUnit = profile.units === 'metric' ? 'm' : 'yd';

  return (
    <div className="view-stack">
      <header className="view-header">
        <h1>Import TrackMan Data</h1>
        <p className="muted-sm">
          Share screenshots straight from the TrackMan Golf app or upload TrackMan CSV
          session exports.
        </p>
      </header>

      {/* Android Share tip */}
      <div className="card tip-card">
        <div className="row-gap">
          <Share2 size={18} className="accent-green" />
          <div>
            <strong>Nothing Phone (2) Quick Share</strong>
            <p className="muted-sm">
              Once installed to your home screen, take a screenshot inside the TrackMan
              Golf app and tap <em>Share → SimCoach</em> to extract every shot here
              automatically.
            </p>
          </div>
        </div>
      </div>

      {/* Upload cards */}
      <div className="import-grid">
        <label className="upload-box">
          <ImageIcon size={24} className="accent-green" />
          <strong>TrackMan Screenshot</strong>
          <span className="muted-xs">Single shot or session table (Gemini Vision)</span>
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />
        </label>

        <label className="upload-box">
          <FileSpreadsheet size={24} className="accent-blue" />
          <strong>TrackMan CSV Export</strong>
          <span className="muted-xs">TPS or TrackPull .csv (works offline)</span>
          <input
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      <button
        className="btn-secondary full-w"
        onClick={() => processCsvText(SAMPLE_TRACKMAN_CSV, 'Sample Lunch Bay Session')}
      >
        <Upload size={16} />
        Load Sample TrackMan CSV (7 shots)
      </button>

      {busy && (
        <div className="card loading-card">
          <Sparkles size={18} className="spin-pulse accent-green" />
          <span>Gemini is reading your TrackMan screenshot…</span>
        </div>
      )}

      {error && (
        <div className="error-box">
          <span>{error}</span>
          {!apiKey && (
            <button className="btn-link" onClick={onOpenSettings}>
              Open Settings
            </button>
          )}
        </div>
      )}

      {previewShots.length > 0 && (
        <section className="card">
          <div className="card-head-row">
            <h3>Preview ({previewShots.length} shots)</h3>
            <span className="mini-chip">{source.toUpperCase()}</span>
          </div>

          <label className="field-label">
            Session Title
            <input
              type="text"
              value={sessionTitle}
              onChange={(e) => setSessionTitle(e.target.value)}
            />
          </label>

          {summaryTip && <p className="summary-note">{summaryTip}</p>}

          <div className="table-scroll">
            <table className="shot-table">
              <thead>
                <tr>
                  <th>Club</th>
                  <th>Carry</th>
                  <th>Smash</th>
                  <th>Path</th>
                  <th>Face</th>
                  <th>Spin</th>
                </tr>
              </thead>
              <tbody>
                {previewShots.map((s, idx) => (
                  <tr key={idx}>
                    <td>{s.metrics.club || '—'}</td>
                    <td>
                      {s.metrics.carry != null ? `${s.metrics.carry}${distUnit}` : '—'}
                    </td>
                    <td>{s.metrics.smashFactor?.toFixed(2) ?? '—'}</td>
                    <td>
                      {s.metrics.clubPath != null
                        ? `${s.metrics.clubPath > 0 ? '+' : ''}${s.metrics.clubPath}°`
                        : '—'}
                    </td>
                    <td>
                      {s.metrics.faceAngle != null
                        ? `${s.metrics.faceAngle > 0 ? '+' : ''}${s.metrics.faceAngle}°`
                        : '—'}
                    </td>
                    <td>{s.metrics.spinRate ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!savedSuccess ? (
            <button className="btn-primary full-w" onClick={handleSaveSession}>
              <Check size={17} />
              Save {previewShots.length} Shots to History
            </button>
          ) : (
            <div className="saved-banner">
              <span>Saved to your phone!</span>
              <button className="btn-link" onClick={onGoToHistory}>
                View &amp; Debrief →
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
