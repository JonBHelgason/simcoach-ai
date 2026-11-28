import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  History,
  QrCode,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { buildOfflineDebrief } from '../services/demoCoach';
import { generateSessionDebrief } from '../services/gemini';
import type {
  GolferProfile,
  SessionDebrief,
  SessionRecord,
  ShotRecord,
  TrackManMetrics,
} from '../types';
import { computeClubTrends } from '../utils/trackmanCsv';
import { classifySession } from '../utils/golfAnalytics';
import { ShotVisualizer } from './ShotVisualizer';

function averageSessionMetrics(shots: ShotRecord[]): TrackManMetrics | null {
  const valid = shots.filter(
    (s) => s.screenType !== 'course_setup' && s.screenType !== 'non_shot'
  );
  if (valid.length === 0) return null;
  const mean = (vals: number[], digits = 1) =>
    vals.length
      ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(digits))
      : undefined;

  const pick = (fn: (m: TrackManMetrics) => number | undefined) =>
    valid.map((s) => fn(s.metrics)).filter((v): v is number => v != null);

  const avgPath = mean(pick((m) => m.clubPath));
  const avgFace = mean(pick((m) => m.faceAngle));
  const avgF2P =
    mean(pick((m) => m.faceToPath)) ??
    (avgFace != null && avgPath != null
      ? Number((avgFace - avgPath).toFixed(1))
      : undefined);

  return {
    club: valid[valid.length - 1].metrics.club,
    carry: mean(pick((m) => m.carry)),
    total: mean(pick((m) => m.total)),
    ballSpeed: mean(pick((m) => m.ballSpeed)),
    smashFactor: mean(pick((m) => m.smashFactor), 2),
    clubPath: avgPath,
    faceAngle: avgFace,
    faceToPath: avgF2P,
    attackAngle: mean(pick((m) => m.attackAngle)),
    spinRate: mean(pick((m) => m.spinRate), 0),
    sideTotal: mean(pick((m) => m.sideTotal)),
  };
}

interface HistoryViewProps {
  apiKey: string;
  profile: GolferProfile;
  sessions: SessionRecord[];
  allShots: ShotRecord[];
  onSaveDebrief: (sessionId: string, debrief: SessionDebrief) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onShareSessionQr: (session: SessionRecord, shots: ShotRecord[]) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  apiKey,
  profile,
  sessions,
  allShots,
  onSaveDebrief,
  onDeleteSession,
  onShareSessionQr,
}) => {
  const [subTab, setSubTab] = useState<'sessions' | 'trends'>('sessions');
  const [expandedId, setExpandedId] = useState<string | null>(
    sessions[0]?.id ?? null
  );
  const [debriefingId, setDebriefingId] = useState<string | null>(null);
  const [debriefErr, setDebriefErr] = useState<string | null>(null);

  const distUnit = profile.units === 'metric' ? 'm' : 'yd';

  const shotsBySession = useMemo(() => {
    const map = new Map<string, ShotRecord[]>();
    for (const s of allShots) {
      const list = map.get(s.sessionId) || [];
      list.push(s);
      map.set(s.sessionId, list);
    }
    map.forEach((list) => list.sort((a, b) => a.timestamp - b.timestamp));
    return map;
  }, [allShots]);

  const clubTrends = useMemo(
    () => computeClubTrends(allShots, profile.handedness),
    [allShots, profile.handedness]
  );

  const clubBaselineText = useMemo(
    () =>
      clubTrends
        .map(
          (c) =>
            `${c.club} (${c.count} shots): Avg Carry ${c.avgCarry ?? '-'}${distUnit}, Smash ${c.avgSmash ?? '-'}, Path ${c.avgPath ?? '-'}°, F2P ${c.avgFaceToPath ?? '-'}° (${c.tendency})`
        )
        .join('\n'),
    [clubTrends, distUnit]
  );

  const handleGenerateDebrief = async (session: SessionRecord) => {
    const shots = shotsBySession.get(session.id) || [];
    if (shots.length === 0) return;

    setDebriefingId(session.id);
    setDebriefErr(null);
    try {
      const debrief = apiKey
        ? await generateSessionDebrief({
            apiKey,
            model: profile.geminiModel,
            session,
            shots,
            clubBaseline: clubBaselineText,
            profile,
          })
        : buildOfflineDebrief(shots, profile);
      await onSaveDebrief(session.id, debrief);
    } catch (err) {
      setDebriefErr(
        err instanceof Error ? err.message : 'Failed to generate AI debrief.'
      );
    } finally {
      setDebriefingId(null);
    }
  };

  return (
    <div className="view-stack">
      <header className="view-header row-between">
        <div>
          <h1>History &amp; Trends</h1>
          <p className="muted-sm">
            {sessions.length} sessions · {allShots.length} shots stored locally
          </p>
        </div>

        <div className="segmented">
          <button
            className={subTab === 'sessions' ? 'active' : ''}
            onClick={() => setSubTab('sessions')}
          >
            <History size={14} />
            Sessions
          </button>
          <button
            className={subTab === 'trends' ? 'active' : ''}
            onClick={() => setSubTab('trends')}
          >
            <BarChart3 size={14} />
            Clubs
          </button>
        </div>
      </header>

      {debriefErr && <div className="error-box">{debriefErr}</div>}

      {subTab === 'sessions' ? (
        sessions.length === 0 ? (
          <div className="card empty-state">
            <p>
              No simulator sessions logged yet. Start a live session in the{' '}
              <strong>Bay</strong> tab or load the sample CSV in <strong>Import</strong>.
            </p>
          </div>
        ) : (
          <div className="session-list">
            {sessions.map((session) => {
              const shots = shotsBySession.get(session.id) || [];
              const cls = classifySession(session, shots);
              const isOpen = expandedId === session.id;
              const dateStr = new Date(session.startedAt).toLocaleDateString(
                undefined,
                { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
              );

              return (
                <article key={session.id} className="card session-card">
                  <div
                    className="session-head"
                    onClick={() => setExpandedId(isOpen ? null : session.id)}
                  >
                    <div>
                      <div className="row-gap-sm">
                        <strong>{session.title}</strong>
                        <span className={`mini-chip chip-${cls.category}`}>
                          {cls.category === 'serious'
                            ? 'SERIOUS'
                            : cls.category === 'warmup'
                              ? 'WARM-UP'
                              : cls.category === 'game'
                                ? 'COURSE'
                                : 'OTHER'}
                        </span>
                      </div>
                      <span className="muted-xs">
                        {dateStr} · {shots.length} shots
                      </span>
                    </div>
                    <div className="row-gap-sm">
                      <button
                        className="icon-btn"
                        title="Send session to phone (QR code)"
                        onClick={(e) => {
                          e.stopPropagation();
                          onShareSessionQr(session, shots);
                        }}
                      >
                        <QrCode size={16} className="accent-green" />
                      </button>
                      <button
                        className="icon-btn danger"
                        title="Delete session"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSession(session.id);
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                      {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </div>
                  </div>

                  {isOpen && (
                    <div className="session-body">
                      {/* Session Visual Dispersion & Avg D-Plane */}
                      {(() => {
                        const avgMetrics = averageSessionMetrics(shots);
                        return avgMetrics ? (
                          <ShotVisualizer
                            metrics={avgMetrics}
                            sessionShots={shots}
                            handedness={profile.handedness}
                            units={profile.units}
                            compact
                          />
                        ) : null;
                      })()}

                      {/* AI Post-Session Debrief */}
                      {session.debrief ? (
                        <div className="debrief-box">
                          <div className="debrief-title">
                            <Sparkles size={15} className="accent-green" />
                            <span>AI Coach Debrief</span>
                          </div>
                          <p>{session.debrief.summary}</p>
                          {session.debrief.strengths.length > 0 && (
                            <div className="debrief-sec">
                              <strong>Strengths</strong>
                              <ul>
                                {session.debrief.strengths.map((st, idx) => (
                                  <li key={idx}>{st}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <div className="debrief-sec">
                            <strong>#1 Leak to Fix</strong>
                            <p>{session.debrief.primaryLeak}</p>
                          </div>
                          {session.debrief.drills.length > 0 && (
                            <div className="debrief-sec">
                              <strong>Next Bay Drills</strong>
                              <ul>
                                {session.debrief.drills.map((d, idx) => (
                                  <li key={idx}>{d}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <div className="debrief-sec">
                            <strong>Gapping Note</strong>
                            <p>{session.debrief.gappingNotes}</p>
                          </div>
                        </div>
                      ) : (
                        <button
                          className="btn-primary full-w"
                          disabled={debriefingId === session.id || shots.length === 0}
                          onClick={() => handleGenerateDebrief(session)}
                        >
                          <Sparkles size={16} />
                          {debriefingId === session.id
                            ? 'Generating Coach Debrief…'
                            : apiKey
                              ? 'Generate Gemini Session Debrief'
                              : 'Generate Offline Debrief'}
                        </button>
                      )}

                      {/* Shot Table */}
                      {shots.length > 0 && (
                        <div className="table-scroll">
                          <table className="shot-table">
                            <thead>
                              <tr>
                                <th>#</th>
                                <th>Club</th>
                                <th>Carry</th>
                                <th>Path</th>
                                <th>F2P</th>
                                <th>Smash</th>
                                <th>Coach Note</th>
                              </tr>
                            </thead>
                            <tbody>
                              {shots.map((s, idx) => (
                                <tr key={s.id}>
                                  <td>{idx + 1}</td>
                                  <td>{s.metrics.club || '—'}</td>
                                  <td>
                                    {s.metrics.carry != null
                                      ? `${s.metrics.carry}${s.metrics.distanceUnit ?? distUnit}`
                                      : '—'}
                                  </td>
                                  <td>
                                    {s.metrics.clubPath != null
                                      ? `${s.metrics.clubPath > 0 ? '+' : ''}${s.metrics.clubPath}°`
                                      : '—'}
                                  </td>
                                  <td>
                                    {s.metrics.faceToPath != null
                                      ? `${s.metrics.faceToPath > 0 ? '+' : ''}${s.metrics.faceToPath}°`
                                      : '—'}
                                  </td>
                                  <td>{s.metrics.smashFactor?.toFixed(2) ?? '—'}</td>
                                  <td className="note-cell">{s.headline}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : (
        /* Multi-Session Club Bag & Trends */
        <div className="trends-list">
          {clubTrends.length === 0 ? (
            <div className="card empty-state">
              <p>Log shots across your sessions to build automatic club gapping and swing tendencies.</p>
            </div>
          ) : (
            clubTrends.map((c) => {
              const bagMatch = profile.clubs.find(
                (b) =>
                  b.name.toLowerCase() === c.club.toLowerCase() ||
                  b.shortName.toLowerCase() === c.club.toLowerCase()
              );
              const carryDelta =
                bagMatch && c.avgCarry != null
                  ? Number((c.avgCarry - bagMatch.targetCarry).toFixed(1))
                  : null;

              return (
                <article key={c.club} className="card trend-card">
                  <div className="row-between">
                    <div>
                      <strong>{c.club}</strong>
                      <span className="muted-xs"> · {c.count} shots</span>
                    </div>
                    <span className="tendency-pill">{c.tendency}</span>
                  </div>

                  <div className="trend-metrics">
                    <div>
                      <span className="m-lbl">AVG CARRY</span>
                      <strong>
                        {c.avgCarry != null ? `${c.avgCarry} ${distUnit}` : '--'}
                      </strong>
                      {carryDelta != null && (
                        <small className={carryDelta >= 0 ? 'accent-green' : 'accent-amber'}>
                          {carryDelta >= 0 ? '+' : ''}
                          {carryDelta} vs bag
                        </small>
                      )}
                    </div>
                    <div>
                      <span className="m-lbl">SMASH</span>
                      <strong>{c.avgSmash ?? '--'}</strong>
                    </div>
                    <div>
                      <span className="m-lbl">AVG PATH</span>
                      <strong>
                        {c.avgPath != null
                          ? `${c.avgPath > 0 ? '+' : ''}${c.avgPath}°`
                          : '--'}
                      </strong>
                    </div>
                    <div>
                      <span className="m-lbl">AVG F2P</span>
                      <strong>
                        {c.avgFaceToPath != null
                          ? `${c.avgFaceToPath > 0 ? '+' : ''}${c.avgFaceToPath}°`
                          : '--'}
                      </strong>
                    </div>
                    <div>
                      <span className="m-lbl">SPIN</span>
                      <strong>{c.avgSpin ?? '--'}</strong>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
