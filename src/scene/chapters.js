import * as THREE from 'three';

/**
 * Narrative chapter definitions synchronized across scroll anchors,
 * bottom-right editorial callouts, camera choreography, and top-right index.
 */
export const CHAPTERS = [
  { id: '01', slug: 'chapter-01', selector: '.intro', title: 'The arrival', start: 0.00, end: 0.21, anchor: 0.00 },
  { id: '02', slug: 'chapter-02', selector: '.origin', title: 'The origin', start: 0.16, end: 0.41, anchor: 0.28 },
  { id: '03', slug: 'chapter-03', selector: '.power', title: 'The engine', start: 0.36, end: 0.62, anchor: 0.49 },
  { id: '04', slug: 'chapter-04', selector: '.presence', title: 'The presence', start: 0.57, end: 0.82, anchor: 0.70 },
  { id: '05', slug: 'chapter-05', selector: '.legacy', title: 'The legacy', start: 0.77, end: 1.00, anchor: 1.00 },
];

/**
 * Timestamped camera waypoints forming a C1-continuous centripetal spline.
 * Look targets are calibrated against actual GLB vertices so the BMW M4 sits
 * centered horizontally (~50% viewport X) in every chapter beat while leaving
 * clean open margin for the bottom-right story block and bottom-left dock.
 *   01: Hero 3/4 establishing shot
 *   02: Sweeping side profile highlighting the two-door coupe silhouette
 *   03: Low, dramatic front-quarter push toward the S58 hood & kidney grille
 *   04: Focused headlight signature angle as the Angel Eye DRLs flare
 *   05: Wide heroic rear-3/4 pull-back with balanced negative space
 */
const KEYFRAMES = [
  { t: 0.00, pos: [5.15, 1.50, 6.15], look: [0.00, 0.62, 0.34], fov: 35.0 },
  { t: 0.14, pos: [7.65, 1.42, 4.10], look: [0.00, 0.62, 0.16], fov: 35.0 },
  { t: 0.28, pos: [8.95, 1.32, 1.25], look: [0.00, 0.62, 0.00], fov: 35.0 },
  { t: 0.39, pos: [6.75, 1.08, 4.75], look: [-0.04, 0.61, 0.32], fov: 34.7 },
  { t: 0.49, pos: [3.65, 0.96, 6.45], look: [-0.08, 0.60, 0.48], fov: 34.5 },
  { t: 0.60, pos: [0.65, 0.96, 6.65], look: [0.08, 0.61, 0.48], fov: 34.2 },
  { t: 0.70, pos: [-1.85, 1.02, 6.55], look: [0.22, 0.62, 0.45], fov: 34.0 },
  { t: 0.80, pos: [-7.15, 1.34, 3.80], look: [0.10, 0.62, 0.14], fov: 35.0 },
  { t: 0.89, pos: [-8.75, 1.64, -1.75], look: [0.03, 0.62, -0.14], fov: 35.8 },
  { t: 1.00, pos: [-6.05, 2.00, -6.85], look: [0.00, 0.62, -0.34], fov: 36.5 },
];

export function createCameraRig() {
  const posCurve = new THREE.CatmullRomCurve3(
    KEYFRAMES.map((k) => new THREE.Vector3(...k.pos)),
    false,
    'centripetal',
  );
  const lookCurve = new THREE.CatmullRomCurve3(
    KEYFRAMES.map((k) => new THREE.Vector3(...k.look)),
    false,
    'centripetal',
  );
  const lastIndex = KEYFRAMES.length - 1;

  function sample(progress, outPos, outLook) {
    const t = THREE.MathUtils.clamp(progress, 0, 1);
    let seg = lastIndex - 1;
    for (let i = 0; i < lastIndex; i++) {
      if (t <= KEYFRAMES[i + 1].t) {
        seg = i;
        break;
      }
    }
    const a = KEYFRAMES[seg];
    const b = KEYFRAMES[seg + 1];
    const local = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    const u = (seg + local) / lastIndex;
    posCurve.getPoint(u, outPos);
    lookCurve.getPoint(u, outLook);
    const smoothLocal = local * local * (3 - 2 * local);
    return THREE.MathUtils.lerp(a.fov, b.fov, smoothLocal);
  }

  return { sample };
}

export function getActiveChapterIndex(progress) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < CHAPTERS.length; i++) {
    const dist = Math.abs(progress - CHAPTERS[i].anchor);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * Returns [0..1] lighting flare envelopes for Chapter 04 (The presence).
 * Rear tail stays gently elevated through the sweep out into Chapter 05 so the
 * crimson signature shines as the car turns away.
 */
export function getPresenceFlare(progress) {
  const frontIn = THREE.MathUtils.smoothstep(progress, 0.56, 0.67);
  const frontOut = 1 - THREE.MathUtils.smoothstep(progress, 0.74, 0.84);
  const rearIn = THREE.MathUtils.smoothstep(progress, 0.56, 0.68);
  const rearOut = 1 - THREE.MathUtils.smoothstep(progress, 0.84, 0.96);
  return {
    front: frontIn * frontOut,
    rear: rearIn * rearOut,
  };
}
