import type { DrillItem } from '../types';

/**
 * Curated drill library adapted from bjornj12/golf-coach (MIT License).
 * Includes TrackMan bay drills, at-home no-ball rehearsals, and on-course strategy rules,
 * using only vetted YouTube links (never fabricated URLs).
 */
export const DRILL_LIBRARY: DrillItem[] = [
  // --- TRACKMAN BAY / RANGE DRILLS ---
  {
    id: 'driver-tee-aoa-ladder',
    name: 'Tee Height + AoA Ladder',
    category: 'driver-launch',
    where: 'range',
    fixes: 'High driver spin (>2800 rpm), steep negative attack angle, low carry',
    whatToDo:
      'Tee ball half a ball above the crown, position inside lead heel, tilt spine slightly away. Hit 15 drives focusing on sweeping up through impact.',
    targetGoal: 'Attack Angle +1.5° to +4.5° · Spin 2000–2800 rpm',
    videoUrl: 'https://www.youtube.com/watch?v=iMK7tGhL68o',
  },
  {
    id: 'gate-alignment-face-control',
    name: 'Alignment-Stick Start-Line Gate',
    category: 'start-line-face-control',
    where: 'range',
    fixes: 'Open/closed clubface at impact, two-way misses, push-slice or pull-hook',
    whatToDo:
      'Imagine or place a narrow start-line gate ~30 cm ahead of the ball. Hit 12 shots with 7-iron or Driver starting every ball cleanly inside ±2° launch direction.',
    targetGoal: 'Face-to-Path within ±1.8° on 8 of 12 balls',
    videoUrl: 'https://www.youtube.com/watch?v=bTeL3PsGr7o',
  },
  {
    id: 'iron-dispersion-window',
    name: '7-Iron Dispersion Corridor',
    category: 'dispersion-irons',
    where: 'range',
    fixes: 'Wide lateral iron spread, inconsistent start line',
    whatToDo:
      'Pick one target flag on TrackMan Range. Hit 15 stock 7-irons at 85% smooth tempo, resetting grip and alignment between every single ball.',
    targetGoal: 'Lateral spread ≤ 12 yd/m · Club Path -2° to +2°',
    videoUrl: 'https://www.youtube.com/watch?v=bTeL3PsGr7o',
  },
  {
    id: 'towel-low-point-strike',
    name: 'Towel / Line Low-Point Strike',
    category: 'strike-low-point',
    where: 'range',
    fixes: 'Fat/thin iron contact, low smash factor (<1.32)',
    whatToDo:
      'Lay a flat towel or tape line 10 cm behind the ball on the mat. Make ball-first strikes without brushing the towel so low point stays ahead of the ball.',
    targetGoal: 'Iron Smash ≥ 1.35 · Attack Angle -2.5° to -5°',
    videoUrl: 'https://www.youtube.com/watch?v=yaOakJPu1rI',
  },
  {
    id: 'clock-ladder-wedges',
    name: 'Clock / Ladder Wedges',
    category: 'wedge-distance-control',
    where: 'range',
    fixes: 'Inconsistent scoring-zone wedge carries',
    whatToDo:
      'Pick 3 carry numbers (e.g. 50 / 70 / 90). Hit 5 balls to each number using 9-o’clock, 10-o’clock, and full swings; calibrate exact TrackMan carries.',
    targetGoal: 'Within ±5 yd/m of target carry on 11 of 15 shots',
    videoUrl: 'https://www.youtube.com/watch?v=ABeuttW6nyA',
  },
  {
    id: 'bag-gapping-check',
    name: 'Build-Your-Carries Gapping Check',
    category: 'gapping',
    where: 'range',
    fixes: 'Club carry overlaps (<9 m) or yardage gaps (>19 m)',
    whatToDo:
      'Hit 5 solid stock swings with every iron and wedge from LW up to 5-iron. Compare TrackMan averages against your saved Club Bag to spot overlap or holes.',
    targetGoal: 'Clean 10–15 yd/m carry spacing between adjacent clubs',
  },

  // --- AT-HOME / NO-BALL REHEARSALS ---
  {
    id: 'home-wall-fence-path',
    name: 'Wall / Fence Anti-OTT Rehearsal',
    category: 'at-home-no-ball',
    where: 'home',
    fixes: 'Over-the-top transition, out-to-in club path (slice / pull-fade)',
    whatToDo:
      'Stand with a wall or chair a clubhead’s width behind your trail shoulder along the target line. Make 20 slow-motion downswings missing the wall to train an inside delivery.',
    targetGoal: '20 slow reps daily · feel club drop inside before rotating',
    videoUrl: 'https://www.youtube.com/watch?v=3f0wlswCZFk',
  },
  {
    id: 'home-pump-and-drop',
    name: 'Pump-and-Drop Transition',
    category: 'at-home-no-ball',
    where: 'home',
    fixes: 'Steep downswing transition and high driver spin',
    whatToDo:
      'Swing to the top, pause, then pump hands down twice letting the trail elbow tuck in front of your hip while the shaft shallows — on rep 3 swing through to a balanced finish.',
    targetGoal: '15 pump-and-drop reps before your next work bay session',
    videoUrl: 'https://www.youtube.com/watch?v=3f0wlswCZFk',
  },
  {
    id: 'home-towel-trail-arm',
    name: 'Towel Under Trail Armpit',
    category: 'at-home-no-ball',
    where: 'home',
    fixes: 'Flying trail elbow, disconnected arms, out-to-in path',
    whatToDo:
      'Trap a small hand towel under your trail armpit and make 20 half-to-three-quarter swings keeping the towel pinned until past impact.',
    targetGoal: '20 connected reps · keep arms synced with chest turn',
    videoUrl: 'https://www.youtube.com/watch?v=3f0wlswCZFk',
  },
  {
    id: 'home-split-hands-release',
    name: 'Split-Hands Face Release',
    category: 'at-home-no-ball',
    where: 'home',
    fixes: 'Persistently open clubface (+Face-to-Path slice)',
    whatToDo:
      'Grip the club with your hands ~10 cm apart. Make 15 slow waist-to-waist swings feeling the trail forearm gently roll over so the toe points skyward at follow-through.',
    targetGoal: '15 slow reps in front of a mirror · check square face at impact',
  },

  // --- ON-COURSE / VIRTUAL GOLF STRATEGY ---
  {
    id: 'course-tee-club-rule',
    name: 'Dispersion-First Tee Club Rule',
    category: 'on-course-strategy',
    where: 'course',
    fixes: 'Penalty strokes and big numbers off the tee in Virtual Golf',
    whatToDo:
      'Whenever water or OB sits inside your driver dispersion corridor, club down to 3W/hybrid. Only pull driver where your stock miss stays playable.',
    targetGoal: '≥ 80% playable tee shots over 9 simulated holes',
  },
  {
    id: 'course-fat-side-aim',
    name: 'Aim to the Fat Side',
    category: 'on-course-strategy',
    where: 'course',
    fixes: 'Short-sided bunkers and water misses on approach shots',
    whatToDo:
      'Ignore tucked pins on Virtual Courses — aim center-green or favor the wide side away from trouble so your normal fade/draw curve works toward safety.',
    targetGoal: 'Fewer than 2 short-sided misses per 9 holes',
  },
  {
    id: 'course-no-hero-recovery',
    name: 'Avoid the Second Mistake',
    category: 'on-course-strategy',
    where: 'course',
    fixes: 'Double bogeys caused by low-percentage recovery attempts',
    whatToDo:
      'After a wild tee shot into heavy rough or trees, play the 100% punch-out to your favorite full wedge distance rather than forcing a hero shot.',
    targetGoal: '0 doubles caused by a failed recovery shot',
  },
];

export function matchDrillsForLeak(
  categoryKey: string
): { bayDrill: DrillItem; homeDrill: DrillItem; courseDrill: DrillItem } {
  const bayDrill =
    DRILL_LIBRARY.find((d) => d.where === 'range' && d.category === categoryKey) ||
    DRILL_LIBRARY.find((d) => d.where === 'range')!;
  const homeDrill =
    categoryKey === 'start-line-face-control'
      ? DRILL_LIBRARY.find((d) => d.id === 'home-split-hands-release')!
      : categoryKey === 'driver-launch'
        ? DRILL_LIBRARY.find((d) => d.id === 'home-pump-and-drop')!
        : DRILL_LIBRARY.find((d) => d.id === 'home-wall-fence-path')!;
  const courseDrill =
    categoryKey === 'driver-launch'
      ? DRILL_LIBRARY.find((d) => d.id === 'course-tee-club-rule')!
      : DRILL_LIBRARY.find((d) => d.id === 'course-fat-side-aim')!;
  return { bayDrill, homeDrill, courseDrill };
}
