import type { ShotRecord, TrackManMetrics } from '../types';
import { canonicalClubName } from './golfAnalytics';

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseNumeric(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim();
  if (!cleaned || cleaned === '-' || cleaned === '--') return undefined;

  // Handle TrackMan directional suffix/prefix like "12.4 L", "8.2 R", "L 4.1"
  const dirMatch = cleaned.match(/^([LR])?\s*([+-]?\d+(?:\.\d+)?)\s*([LR])?$/i);
  if (dirMatch) {
    const val = parseFloat(dirMatch[2]);
    if (Number.isNaN(val)) return undefined;
    const dir = (dirMatch[1] || dirMatch[3] || '').toUpperCase();
    if (dir === 'L') return -Math.abs(val);
    if (dir === 'R') return Math.abs(val);
    return val;
  }

  const num = parseFloat(cleaned.replace(/[^0-9.+-]/g, ''));
  return Number.isNaN(num) ? undefined : num;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const HEADER_MAP: Record<string, keyof TrackManMetrics> = {
  club: 'club',
  clubtype: 'club',
  clubname: 'club',
  carry: 'carry',
  carryflat: 'carry',
  carrydistance: 'carry',
  total: 'total',
  totaldistance: 'total',
  ballspeed: 'ballSpeed',
  clubspeed: 'clubSpeed',
  clubheadspeed: 'clubSpeed',
  smashfactor: 'smashFactor',
  smash: 'smashFactor',
  launchangle: 'launchAngle',
  launchdir: 'launchDirection',
  launchdirection: 'launchDirection',
  clubpath: 'clubPath',
  faceangle: 'faceAngle',
  facetopath: 'faceToPath',
  attackangle: 'attackAngle',
  angleofattack: 'attackAngle',
  spinrate: 'spinRate',
  spin: 'spinRate',
  spinaxis: 'spinAxis',
  side: 'sideTotal',
  sidetotal: 'sideTotal',
  carryside: 'sideTotal',
  offline: 'sideTotal',
  height: 'apex',
  maxheight: 'apex',
  apex: 'apex',
};

export interface ParsedCsvResult {
  shots: TrackManMetrics[];
  detectedColumns: string[];
  skippedRows: number;
}

export function parseTrackManCsv(csvText: string): ParsedCsvResult {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { shots: [], detectedColumns: [], skippedRows: 0 };
  }

  // Detect delimiter from first 5 lines
  const sample = lines.slice(0, 5).join('\n');
  const commaCount = (sample.match(/,/g) || []).length;
  const semiCount = (sample.match(/;/g) || []).length;
  const tabCount = (sample.match(/\t/g) || []).length;
  const delimiter =
    tabCount > commaCount && tabCount > semiCount
      ? '\t'
      : semiCount > commaCount
        ? ';'
        : ',';

  // TrackMan TPS CSVs sometimes have metadata lines before the actual header row
  let headerIdx = -1;
  let colMap = new Map<number, keyof TrackManMetrics>();
  let detectedColumns: string[] = [];

  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    const candidate = new Map<number, keyof TrackManMetrics>();
    const names: string[] = [];
    cells.forEach((cell, idx) => {
      const mapped = HEADER_MAP[normalizeHeader(cell)];
      if (mapped && !Array.from(candidate.values()).includes(mapped)) {
        candidate.set(idx, mapped);
        names.push(cell);
      }
    });
    if (candidate.size >= 2) {
      headerIdx = i;
      colMap = candidate;
      detectedColumns = names;
      break;
    }
  }

  if (headerIdx === -1) {
    return { shots: [], detectedColumns: [], skippedRows: lines.length };
  }

  const shots: TrackManMetrics[] = [];
  let skippedRows = 0;

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    // Skip unit rows (e.g., "[yds]", "mph", "deg", "rpm") or "Average" / "Std. Dev." summary rows
    const joined = cells.join(' ').toLowerCase();
    if (
      /^(average|avg|std\.?\s*dev|consistency|min|max)\b/i.test(cells[0] || '') ||
      /\b(mph|rpm|deg|yds|meters|km\/h)\b/.test(joined) && !/\d/.test(joined)
    ) {
      skippedRows++;
      continue;
    }

    const metrics: TrackManMetrics = {};
    let numericCount = 0;

    colMap.forEach((field, colIdx) => {
      const raw = cells[colIdx];
      if (!raw) return;
      if (field === 'club') {
        metrics.club = raw.trim();
      } else {
        const val = parseNumeric(raw);
        if (val !== undefined) {
          (metrics as Record<string, number>)[field] = val;
          numericCount++;
        }
      }
    });

    if (numericCount >= 2) {
      if (
        metrics.faceToPath == null &&
        metrics.faceAngle != null &&
        metrics.clubPath != null
      ) {
        metrics.faceToPath = Number((metrics.faceAngle - metrics.clubPath).toFixed(1));
      }
      shots.push(metrics);
    } else {
      skippedRows++;
    }
  }

  return { shots, detectedColumns, skippedRows };
}

export interface ClubTrendStat {
  club: string;
  count: number;
  avgCarry?: number;
  avgTotal?: number;
  avgBallSpeed?: number;
  avgSmash?: number;
  avgPath?: number;
  avgFace?: number;
  avgFaceToPath?: number;
  avgSpin?: number;
  avgSide?: number;
  tendency: string;
}

function avg(nums: number[]): number | undefined {
  if (nums.length === 0) return undefined;
  return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1));
}

export function computeClubTrends(
  shots: ShotRecord[],
  handedness: 'right' | 'left'
): ClubTrendStat[] {
  const grouped = new Map<string, ShotRecord[]>();
  for (const s of shots) {
    if (s.screenType === 'course_setup' || s.screenType === 'non_shot') continue;
    const club = canonicalClubName(s.metrics.club);
    const list = grouped.get(club) || [];
    list.push(s);
    grouped.set(club, list);
  }

  const stats: ClubTrendStat[] = [];
  grouped.forEach((list, club) => {
    const carries = list.map((s) => s.metrics.carry).filter((v): v is number => v != null);
    const totals = list.map((s) => s.metrics.total).filter((v): v is number => v != null);
    const bs = list.map((s) => s.metrics.ballSpeed).filter((v): v is number => v != null);
    const smash = list.map((s) => s.metrics.smashFactor).filter((v): v is number => v != null);
    const path = list.map((s) => s.metrics.clubPath).filter((v): v is number => v != null);
    const face = list.map((s) => s.metrics.faceAngle).filter((v): v is number => v != null);
    const f2p = list.map((s) => s.metrics.faceToPath).filter((v): v is number => v != null);
    const spin = list.map((s) => s.metrics.spinRate).filter((v): v is number => v != null);
    const side = list.map((s) => s.metrics.sideTotal).filter((v): v is number => v != null);

    const avgF2P = avg(f2p);
    const avgPath = avg(path);
    const avgSide = avg(side);

    let tendency = 'Balanced flight';
    const sign = handedness === 'right' ? 1 : -1;
    if (avgF2P != null && Math.abs(avgF2P) >= 2.2) {
      tendency =
        avgF2P * sign > 0 ? 'Fade / Slice curve' : 'Draw / Hook curve';
    } else if (avgPath != null && Math.abs(avgPath) >= 2.5) {
      tendency = avgPath * sign < 0 ? 'Out-to-In path' : 'In-to-Out path';
    } else if (avgSide != null && Math.abs(avgSide) >= 10) {
      tendency = avgSide > 0 ? 'Misses right' : 'Misses left';
    }

    stats.push({
      club,
      count: list.length,
      avgCarry: avg(carries),
      avgTotal: avg(totals),
      avgBallSpeed: avg(bs),
      avgSmash:
        smash.length > 0
          ? Number((smash.reduce((a, b) => a + b, 0) / smash.length).toFixed(2))
          : undefined,
      avgPath,
      avgFace: avg(face),
      avgFaceToPath: avgF2P,
      avgSpin: spin.length > 0 ? Math.round(spin.reduce((a, b) => a + b, 0) / spin.length) : undefined,
      avgSide,
      tendency,
    });
  });

  return stats.sort((a, b) => (b.avgCarry ?? 0) - (a.avgCarry ?? 0));
}
