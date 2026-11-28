import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Handedness, ShotRecord, TrackManMetrics, UnitSystem } from '../types';

interface ShotVisualizerProps {
  metrics: TrackManMetrics;
  sessionShots: ShotRecord[];
  handedness: Handedness;
  units: UnitSystem;
  compact?: boolean;
}

interface TargetBarSpec {
  label: string;
  value: number;
  unit: string;
  low: number;
  high: number;
  scaleMin: number;
  scaleMax: number;
  targetText: string;
  met: boolean;
}

function getClubCategory(club?: string): 'driver' | 'wedge' | 'iron' {
  const c = (club || '').toLowerCase();
  if (c.includes('driver') || c === 'dr' || c.includes('wood') || c.includes('3w')) {
    return 'driver';
  }
  if (
    c.includes('wedge') ||
    c === 'pw' ||
    c === 'gw' ||
    c === 'sw' ||
    c === 'lw' ||
    /\b(48|50|52|54|56|58|60)\b/.test(c)
  ) {
    return 'wedge';
  }
  return 'iron';
}

function buildTargetBars(m: TrackManMetrics): TargetBarSpec[] {
  const cat = getClubCategory(m.club);
  const bars: TargetBarSpec[] = [];

  if (m.clubPath != null) {
    const low = -2.0;
    const high = 2.5;
    bars.push({
      label: 'Club Path',
      value: m.clubPath,
      unit: '°',
      low,
      high,
      scaleMin: -8,
      scaleMax: 8,
      targetText: `${low}° to +${high}°`,
      met: m.clubPath >= low && m.clubPath <= high,
    });
  }

  const f2p =
    m.faceToPath ??
    (m.faceAngle != null && m.clubPath != null
      ? Number((m.faceAngle - m.clubPath).toFixed(1))
      : undefined);

  if (f2p != null) {
    const low = -1.8;
    const high = 1.8;
    bars.push({
      label: 'Face-to-Path',
      value: f2p,
      unit: '°',
      low,
      high,
      scaleMin: -8,
      scaleMax: 8,
      targetText: `±1.8°`,
      met: f2p >= low && f2p <= high,
    });
  }

  if (m.smashFactor != null) {
    const [low, high, min, max] =
      cat === 'driver'
        ? [1.45, 1.5, 1.28, 1.52]
        : cat === 'wedge'
          ? [1.2, 1.3, 1.05, 1.38]
          : [1.33, 1.4, 1.15, 1.45];
    bars.push({
      label: 'Smash Factor',
      value: m.smashFactor,
      unit: '',
      low,
      high,
      scaleMin: min,
      scaleMax: max,
      targetText: `${low.toFixed(2)}–${high.toFixed(2)}`,
      met: m.smashFactor >= low && m.smashFactor <= high,
    });
  }

  if (m.attackAngle != null) {
    const [low, high, min, max] =
      cat === 'driver'
        ? [1.5, 5.0, -5, 7]
        : cat === 'wedge'
          ? [-6.5, -3.0, -9, 2]
          : [-5.0, -2.0, -8, 3];
    bars.push({
      label: 'Attack Angle',
      value: m.attackAngle,
      unit: '°',
      low,
      high,
      scaleMin: min,
      scaleMax: max,
      targetText: `${low > 0 ? '+' : ''}${low}° to ${high > 0 ? '+' : ''}${high}°`,
      met: m.attackAngle >= low && m.attackAngle <= high,
    });
  }

  if (m.spinRate != null && cat !== 'wedge') {
    const [low, high, min, max] =
      cat === 'driver'
        ? [2000, 2800, 1200, 4600]
        : [5400, 7200, 3500, 9000];
    bars.push({
      label: 'Spin Rate',
      value: m.spinRate,
      unit: ' rpm',
      low,
      high,
      scaleMin: min,
      scaleMax: max,
      targetText: `${low}–${high}`,
      met: m.spinRate >= low && m.spinRate <= high,
    });
  }

  return bars;
}

function estimateShotGeometry(m: TrackManMetrics, handedness: Handedness) {
  const carry = m.carry ?? m.total ?? 155;
  const f2p =
    m.faceToPath ??
    (m.faceAngle != null && m.clubPath != null ? m.faceAngle - m.clubPath : 0);
  const path = m.clubPath ?? 0;
  const face = m.faceAngle ?? 0;

  // D-Plane start direction ~ 80% face + 20% path (degrees; positive = right)
  const startDeg =
    m.launchDirection != null ? m.launchDirection : 0.8 * face + 0.2 * path;
  const rhSign = handedness === 'right' ? 1 : -1;

  // Lateral endpoint in same units as carry (positive = right of target line)
  let side = m.sideTotal;
  if (side == null) {
    const startOffset = carry * Math.tan((startDeg * Math.PI) / 180);
    // Curve scales with face-to-path and carry distance
    const curveOffset = f2p * rhSign * (carry / 55);
    side = startOffset + curveOffset;
  }

  // Control point at mid-flight follows initial start direction so the Bezier visibly curves
  const midSide = (carry * 0.52) * Math.tan((startDeg * Math.PI) / 180);

  return { carry, side, midSide, startDeg, f2p, path, face };
}

export const ShotVisualizer: React.FC<ShotVisualizerProps> = ({
  metrics,
  sessionShots,
  handedness,
  units,
  compact = false,
}) => {
  const flightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dplaneCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);

  const distUnit = metrics.distanceUnit ?? (units === 'metric' ? 'm' : 'yd');
  const cat = getClubCategory(metrics.club);

  const targetBars = useMemo(() => buildTargetBars(metrics), [metrics]);

  // Filter session shots to same club (if club known) for dispersion corridor
  const relevantHistory = useMemo(() => {
    const valid = sessionShots.filter(
      (s) =>
        s.screenType !== 'course_setup' &&
        s.screenType !== 'non_shot' &&
        (s.metrics.carry != null || s.metrics.clubPath != null)
    );
    if (!metrics.club) return valid.slice(-12);
    const same = valid.filter(
      (s) =>
        s.metrics.club &&
        s.metrics.club.toLowerCase() === metrics.club!.toLowerCase()
    );
    return (same.length > 0 ? same : valid).slice(-12);
  }, [sessionShots, metrics.club]);

  // Compute dispersion corridor width across recent shots
  const corridorStats = useMemo(() => {
    const sides = relevantHistory.map(
      (s) => estimateShotGeometry(s.metrics, handedness).side
    );
    if (sides.length < 2) return null;
    const minS = Math.min(...sides);
    const maxS = Math.max(...sides);
    const span = Math.round(maxS - minS);
    return { minS, maxS, span, count: sides.length };
  }, [relevantHistory, handedness]);

  // Animate Top-Down Flight + D-Plane Impact Canvas
  useEffect(() => {
    const fCanvas = flightCanvasRef.current;
    const dCanvas = dplaneCanvasRef.current;
    if (!fCanvas || !dCanvas) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const setupCanvas = (canvas: HTMLCanvasElement) => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(160, Math.round(rect.width || 240));
      const h = Math.max(150, Math.round(rect.height || 200));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, w, h };
    };

    const primary = estimateShotGeometry(metrics, handedness);
    const historyGeoms = relevantHistory.map((s) =>
      estimateShotGeometry(s.metrics, handedness)
    );

    const maxCarry = Math.max(
      cat === 'driver' ? 260 : cat === 'wedge' ? 120 : 190,
      primary.carry * 1.15,
      ...historyGeoms.map((g) => g.carry * 1.12)
    );
    const maxLat = Math.max(
      cat === 'driver' ? 40 : 24,
      Math.abs(primary.side) * 1.35,
      ...historyGeoms.map((g) => Math.abs(g.side) * 1.25)
    );
    const targetHalfWidth = cat === 'driver' ? 16 : 9;

    const startTime = performance.now();
    const duration = 780;
    let rafId = 0;

    const drawFlight = (t: number) => {
      const { ctx, w, h } = setupCanvas(fCanvas);
      if (!ctx) return;

      // Dark radar background
      ctx.fillStyle = '#090d10';
      ctx.fillRect(0, 0, w, h);

      const padTop = 18;
      const padBot = 22;
      const originX = w / 2;
      const originY = h - padBot;
      const usableH = h - padTop - padBot;

      const toX = (lat: number) => originX + (lat / maxLat) * (w * 0.44);
      const toY = (dist: number) => originY - (dist / maxCarry) * usableH;

      // Target corridor (green safe cone)
      const corrLeft = toX(-targetHalfWidth);
      const corrRight = toX(targetHalfWidth);
      ctx.fillStyle = 'rgba(34, 197, 94, 0.08)';
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(corrLeft, padTop);
      ctx.lineTo(corrRight, padTop);
      ctx.closePath();
      ctx.fill();

      // Dispersion corridor band if >= 2 shots
      if (corridorStats && corridorStats.span >= 3) {
        const x1 = toX(corridorStats.minS);
        const x2 = toX(corridorStats.maxS);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
        ctx.fillRect(x1, padTop, Math.max(2, x2 - x1), usableH);
      }

      // Distance arc rings
      const step = maxCarry > 220 ? 100 : 50;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.fillStyle = '#64748b';
      ctx.font = '600 9px system-ui, sans-serif';
      for (let d = step; d < maxCarry; d += step) {
        const y = toY(d);
        ctx.beginPath();
        ctx.moveTo(10, y);
        ctx.lineTo(w - 10, y);
        ctx.stroke();
        ctx.fillText(`${d}${distUnit}`, 6, y - 3);
      }

      // Center target line
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(originX, padTop);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ghost tracers for prior session shots
      historyGeoms.forEach((g) => {
        const ex = toX(g.side);
        const ey = toY(g.carry);
        const cx = toX(g.midSide);
        const cy = toY(g.carry * 0.52);

        ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(originX, originY);
        ctx.quadraticCurveTo(cx, cy, ex, ey);
        ctx.stroke();

        ctx.fillStyle = 'rgba(245, 158, 11, 0.55)';
        ctx.beginPath();
        ctx.arc(ex, ey, 2.5, 0, Math.PI * 2);
        ctx.fill();
      });

      // Animated primary shot tracer
      const p0 = { x: originX, y: originY };
      const p1 = { x: toX(primary.midSide), y: toY(primary.carry * 0.52) };
      const p2 = { x: toX(primary.side), y: toY(primary.carry) };

      const absF2P = Math.abs(primary.f2p);
      const tracerColor =
        absF2P >= 4.5 ? '#ef4444' : absF2P >= 2.2 ? '#f59e0b' : '#22c55e';

      ctx.strokeStyle = tracerColor;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const steps = 36;
      const maxI = Math.max(1, Math.round(steps * t));
      let tipX = p0.x;
      let tipY = p0.y;
      for (let i = 0; i <= maxI; i++) {
        const u = i / steps;
        const inv = 1 - u;
        const bx = inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x;
        const by = inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y;
        if (i === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
        tipX = bx;
        tipY = by;
      }
      ctx.stroke();

      // Ball dot at tip
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Side landing label at completion
      if (t >= 0.95) {
        const sideAbs = Math.round(Math.abs(primary.side));
        const sideDir = primary.side > 1 ? 'R' : primary.side < -1 ? 'L' : 'CTR';
        const label =
          sideDir === 'CTR'
            ? `${Math.round(primary.carry)}${distUnit} · ON LINE`
            : `${Math.round(primary.carry)}${distUnit} · ${sideAbs}${distUnit} ${sideDir}`;
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 10px system-ui, sans-serif';
        const tw = ctx.measureText(label).width;
        const lx = Math.min(w - tw - 6, Math.max(6, tipX - tw / 2));
        const ly = Math.max(13, tipY - 9);
        ctx.fillText(label, lx, ly);
      }

      // Tee marker
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(originX, originY, 3, 0, Math.PI * 2);
      ctx.fill();
    };

    const hasClubDelivery =
      metrics.clubPath != null || metrics.faceAngle != null;

    const drawDPlane = (t: number) => {
      const { ctx, w, h } = setupCanvas(dCanvas);
      if (!ctx) return;

      ctx.fillStyle = '#090d10';
      ctx.fillRect(0, 0, w, h);

      if (!hasClubDelivery) {
        ctx.fillStyle = '#64748b';
        ctx.font = '700 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('NO PATH / FACE TILES', w / 2, h * 0.42);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 10px system-ui, sans-serif';
        ctx.fillText('Add Club Path & Face Angle', w / 2, h * 0.54);
        ctx.fillText('in TrackMan TPS tiles to', w / 2, h * 0.64);
        ctx.fillText('unlock live impact arrows', w / 2, h * 0.74);
        ctx.textAlign = 'start';
        return;
      }

      const cx = w / 2;
      const cy = h * 0.54;
      const len = Math.min(w, h) * 0.38;

      // Exaggerate small angles slightly (3.2x) so 3° vs 0° is immediately clear on a phone
      const visualMult = 3.2;
      const pathRad = ((primary.path * visualMult) * Math.PI) / 180;
      const faceRad = ((primary.face * visualMult) * Math.PI) / 180;

      // Target / ideal path line (vertical green dashed)
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, cy + len);
      ctx.lineTo(cx, cy - len);
      ctx.stroke();
      ctx.setLineDash([]);

      // Target label at top
      ctx.fillStyle = '#22c55e';
      ctx.font = '700 9px system-ui, sans-serif';
      ctx.fillText('TARGET', cx - 18, 13);

      // Shaded wedge between Club Path & Face Angle (Face-to-Path!)
      const f2p = primary.f2p;
      if (Math.abs(f2p) >= 0.4) {
        const a1 = -Math.PI / 2 + pathRad;
        const a2 = -Math.PI / 2 + faceRad;
        ctx.fillStyle =
          Math.abs(f2p) >= 3
            ? 'rgba(239, 68, 68, 0.22)'
            : 'rgba(245, 158, 11, 0.22)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, len * 0.72, Math.min(a1, a2), Math.max(a1, a2));
        ctx.closePath();
        ctx.fill();
      }

      // Club Path line + arrow (red/amber/sky)
      const pxStart = cx - Math.sin(pathRad) * len;
      const pyStart = cy + Math.cos(pathRad) * len;
      const pxEnd = cx + Math.sin(pathRad) * len;
      const pyEnd = cy - Math.cos(pathRad) * len;

      const pathColor =
        Math.abs(primary.path) >= 3.5
          ? '#ef4444'
          : Math.abs(primary.path) >= 2
            ? '#f59e0b'
            : '#38bdf8';

      ctx.strokeStyle = pathColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(pxStart, pyStart);
      ctx.lineTo(pxEnd, pyEnd);
      ctx.stroke();

      // Path arrowhead
      const headLen = 9;
      const ang = Math.atan2(pyEnd - pyStart, pxEnd - pxStart);
      ctx.fillStyle = pathColor;
      ctx.beginPath();
      ctx.moveTo(pxEnd, pyEnd);
      ctx.lineTo(
        pxEnd - headLen * Math.cos(ang - Math.PI / 6),
        pyEnd - headLen * Math.sin(ang - Math.PI / 6)
      );
      ctx.lineTo(
        pxEnd - headLen * Math.cos(ang + Math.PI / 6),
        pyEnd - headLen * Math.sin(ang + Math.PI / 6)
      );
      ctx.closePath();
      ctx.fill();

      // Face Angle normal vector (yellow)
      const fxEnd = cx + Math.sin(faceRad) * (len * 0.85);
      const fyEnd = cy - Math.cos(faceRad) * (len * 0.85);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(fxEnd, fyEnd);
      ctx.stroke();

      // Animated clubhead gliding along Club Path through impact
      const swingPos = -0.7 + t * 1.15; // glides from behind ball past impact
      const chX = cx + Math.sin(pathRad) * (len * swingPos);
      const chY = cy - Math.cos(pathRad) * (len * swingPos);
      ctx.save();
      ctx.translate(chX, chY);
      ctx.rotate(faceRad);
      // Clubhead body
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-14, -4, 28, 8);
      // Leading face edge highlighted yellow
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-14, -5, 28, 2.5);
      ctx.restore();

      // Golf ball at impact center
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Bottom crisp numeric summary
      const pathDir =
        primary.path < -0.5
          ? handedness === 'right'
            ? 'Out-In'
            : 'In-Out'
          : primary.path > 0.5
            ? handedness === 'right'
              ? 'In-Out'
              : 'Out-In'
            : 'Square';
      const f2pStr = `F2P ${f2p > 0 ? '+' : ''}${f2p.toFixed(1)}°`;
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.fillText(
        `Path ${primary.path > 0 ? '+' : ''}${primary.path.toFixed(1)}° (${pathDir})`,
        8,
        h - 18
      );
      ctx.fillStyle = '#facc15';
      ctx.fillText(
        `Face ${primary.face > 0 ? '+' : ''}${primary.face.toFixed(1)}° · ${f2pStr}`,
        8,
        h - 5
      );
    };

    const step = (now: number) => {
      const rawT = Math.min(1, (now - startTime) / duration);
      // Smooth ease-out cubic
      const eased = 1 - Math.pow(1 - rawT, 3);
      drawFlight(eased);
      drawDPlane(eased);
      if (rawT < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [metrics, relevantHistory, handedness, distUnit, cat, corridorStats, replayNonce]);

  return (
    <div className={`shot-viz ${compact ? 'is-compact' : ''}`}>
      <div className="viz-head">
        <span className="viz-title">BALL FLIGHT &amp; D-PLANE</span>
        <div className="row-gap-sm">
          {corridorStats && (
            <span className="viz-corridor-pill">
              Corridor: {corridorStats.span}
              {distUnit} ({corridorStats.count} shots)
            </span>
          )}
          <button
            className="viz-replay-btn"
            onClick={() => setReplayNonce((n) => n + 1)}
            title="Replay flight & clubhead animation"
          >
            <RotateCcw size={12} />
            Replay
          </button>
        </div>
      </div>

      {/* 2-up Side-by-Side Live Radar Panels */}
      <div className="viz-canvas-grid">
        <div className="viz-panel">
          <div className="viz-panel-lbl">TOP-DOWN FLIGHT</div>
          <canvas ref={flightCanvasRef} className="viz-canvas" />
          <div className="viz-legend">
            <span>
              <i style={{ background: '#22c55e' }} />
              safe zone
            </span>
            <span>
              <i style={{ background: '#38bdf8' }} />
              session
            </span>
          </div>
        </div>

        <div className="viz-panel">
          <div className="viz-panel-lbl">IMPACT D-PLANE</div>
          <canvas ref={dplaneCanvasRef} className="viz-canvas" />
          <div className="viz-legend">
            <span>
              <i style={{ background: '#ef4444' }} />
              path
            </span>
            <span>
              <i style={{ background: '#facc15' }} />
              face
            </span>
          </div>
        </div>
      </div>

      {/* Target Window Progress Bars */}
      {targetBars.length > 0 && (
        <div className="viz-bars">
          {targetBars.map((bar) => {
            const range = bar.scaleMax - bar.scaleMin;
            const zoneLeft = Math.max(
              0,
              Math.min(100, ((bar.low - bar.scaleMin) / range) * 100)
            );
            const zoneRight = Math.max(
              0,
              Math.min(100, ((bar.high - bar.scaleMin) / range) * 100)
            );
            const markerPct = Math.max(
              2,
              Math.min(98, ((bar.value - bar.scaleMin) / range) * 100)
            );

            return (
              <div key={bar.label} className="viz-bar-row">
                <div className="viz-bar-top">
                  <span className="viz-bar-lbl">{bar.label}</span>
                  <div className="row-gap-sm">
                    <span className="viz-bar-val">
                      {bar.unit === '°' && bar.value > 0 ? '+' : ''}
                      {bar.label === 'Smash Factor'
                        ? bar.value.toFixed(2)
                        : bar.value}
                      {bar.unit}
                    </span>
                    <span className={`viz-bar-pill ${bar.met ? 'ok' : 'no'}`}>
                      {bar.met ? 'IN ZONE' : bar.targetText}
                    </span>
                  </div>
                </div>
                <div className="viz-track">
                  <div
                    className="viz-zone"
                    style={{
                      left: `${zoneLeft}%`,
                      width: `${Math.max(4, zoneRight - zoneLeft)}%`,
                    }}
                  />
                  <div
                    className={`viz-marker ${bar.met ? 'ok' : 'no'}`}
                    style={{ left: `${markerPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
