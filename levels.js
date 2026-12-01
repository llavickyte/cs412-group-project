// Samuel Landis | November 30 2026
// Level data. The ground is at y = 0 and the camera looks toward -z
// The sun slides on the plane z = SUN_Z and the constellation slots sit on the plane z = SLOT_Z

const SUN_Z = -8;
const SLOT_Z = -7;
// Where each restored constellation shines in later levels (and where its flock waits in the Sky level)
const SKY_POS = { hearth: [-6, 6.4], well: [6.3, 6.4], twins: [-6.4, 2.2], kite: [6.4, 2.4] };
const SUN_BOUNDS = { xMin: -8.5, xMax: 8.5, yMin: -2, yMax: 7.5 };

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Rolling dunes that stay flat in the middle of the play area
function dunes(flatRadius = 6, amp = 1) {
  return (x, z) => {
    const base = 0.55 * Math.sin(0.32 * x + 0.21 * z) + 0.35 * Math.sin(0.53 * z - 0.4 * x + 1.3) + 0.18 * Math.sin(1.1 * x + 0.7 * z);
    const r = Math.hypot(x, z * 1.2);
    const ripple = 0.025 * Math.sin(3.1 * x + 1.7 * z);
    return amp * (base + 0.75) * smoothstep(flatRadius, flatRadius + 7, r) + ripple;
  };
}
const flatGround = () => 0.1;

const box = (model, extra = {}) => ({ mesh: "cube", tex: "stone", model, occluder: true, obstacle: true, half: 1, ...extra });
const rock = (t, r) => ({ mesh: "sphere", tex: "stone", model: TRS(t, 0, [r, r * 0.8, r]), occluder: true, obstacle: true, half: 1 });

// Constellations: vertices in roughly [-1, 1], edges between them.
// Slots are sampled along the edges; the sky plane mapping is center + scale.
const CONSTELLATIONS = {
  hearth: { name: "The Hearth", verts: [[-1, -0.75], [1, -0.75], [0, 0.95]], edges: [[0, 1], [1, 2], [2, 0]] },
  well: { name: "The Well", verts: [[0, 1], [0.85, 0.05], [0, -0.95], [-0.85, 0.05]], edges: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 1]] },
  twins: {
    name: "The Twins", verts: [[-1, 0.85], [-1, -0.85], [0, 0], [1, 0.85], [1, -0.85]],
    edges: [[0, 1], [1, 2], [2, 0], [3, 4], [4, 2], [2, 3]]
  },
  kite: {
    name: "The Kite", verts: [[0, 1], [0.62, 0.25], [0, -0.35], [-0.62, 0.25], [0.25, -0.75], [-0.1, -1.05]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 0], [2, 4], [4, 5]]
  },
  crown: (() => {
    // five-pointed star outline: the Keeper's Crown
    const verts = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 === 0 ? 1 : 0.42;
      verts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const edges = verts.map((_, i) => [i, (i + 1) % 10]);
    return { name: "The Keeper's Crown", verts, edges };
  })()
};

const LEVELS = [
  {
    name: "Desert",
    hint: "Drag the sun across the sky. Hold its light on the pyramid for about 2 seconds to break the seal, then lead the stars. "
      + "Press N, or drag the sun below the horizon, to bring the night. Press R to reset level. Use W, S, and the arrow keys to alter your perspective",
    story: "The Hearth burns again. Somewhere a shepherd looks up and finds the way home.",
    camera: { target: [0, 2.4, -3], dist: 13, yaw: 0, pitch: 0.1 },
    sunStart: [-5.5, 0.3],   // a low, dim sun: lift it into the sky
    ground: dunes(6.5, 1.1),
    groundTex: "sand",
    constellation: { shape: "hearth", center: [0.5, 5.2], scale: [2.6, 1.7] },
    build() {
      return {
        objects: [rock([3.5, 0.1, 1.5], 0.45), rock([-3.8, 0.1, 0.5], 0.35)],
        pyramids: [{ pos: [0, 0, -1], size: 1.5, boids: 20 }]
      };
    }
  },
  {
    name: "Oasis",
    hint: "One pyramid hides under a stone shelf where the sun cannot reach. Bounce the light off the water instead: the sun's reflection must slip under the shelf. Careful, the water also lures the stars away.",
    story: "The Well fills with stars. Travelers at the oasis no longer drink in the dark.",
    camera: { target: [0.5, 1.6, -1.5], dist: 12.5, yaw: -0.1, pitch: 0.4 },
    sunStart: [4, 1.2],
    ground: dunes(7, 1),
    groundTex: "sand",
    water: { cx: 1.5, cz: -1.8, r: 2.9, y: 0.03, center: [1.5, 0.6, -1.8], radius: 4.2 },   // a round pond; center / radius = how far it pulls the stars
    constellation: { shape: "well", center: [-0.5, 5.0], scale: [2.3, 1.9] },
    build() {
      return {
        objects: [
          box(TRS([1.5, 1.3, -5.2], 0, [4, 1.5, 0.3])),         // back wall: blocks low direct light
          box(TRS([1.5, 1.4, 1.2], 0, [1.4, 0.15, 1.8])),       // stone shelf over the hidden pyramid
          box(TRS([0.1, 0.63, 1.2], 0, [0.1, 0.63, 1.8])),      // left side wall under the shelf
          box(TRS([2.9, 0.63, 1.2], 0, [0.1, 0.63, 1.8])),      // right side wall under the shelf
          rock([-6, 0.1, 2], 0.5)
        ],
        pyramids: [
          { pos: [-4.5, 0, -0.5], size: 1.3, boids: 16 },
          { pos: [1.5, 0, 1.8], size: 0.8, boids: 16, emitDir: [0, 0.2, 1] }
        ]
      };
    }
  },
  {
    name: "Canyon",
    hint: "The canyon walls cast long shadows and the central ridge splits the flock in two. Open pyramid I first, then II. Keep both halves of the flock close to the sun.",
    story: "The Twins shine over the canyon, one above each wall, neither alone again.",
    camera: { target: [0, 3, -3], dist: 11.5, yaw: 0, pitch: 0.12 },
    sunStart: [-5, 4.5],
    ground: flatGround,
    groundTex: "sand",
    constellation: { shape: "twins", center: [0, 5.6], scale: [2.2, 1.35] },
    build() {
      // The original canyon test scene, lifted so its floor sits at y = 0
      const lift = m => multiply(translate(0, 2, 0), m);
      const t = translate;
      const objects = [
        box(lift(multiply(t(-3.75, 0, 0), scale(1, 4, 5)))),
        box(lift(multiply(t(3.75, 0, 0), scale(1, 4, 5)))),
        box(lift(multiply(t(-4, 0, 0), multiply(rotateY(0.2), scale(1, 3, 2))))),
        box(lift(multiply(t(4, 0, 0), multiply(rotateY(0.2), scale(1, 3, 2))))),
        box(lift(multiply(t(-4, -1, -0.25), multiply(multiply(rotateY(-0.3), rotateX(0.25)), scale(1, 1, 2))))),
        box(lift(multiply(t(4, -1, -1), multiply(multiply(rotateY(-0.3), rotateX(0.25)), scale(1, 1, 2))))),
        box(lift(multiply(t(-3, -1, 1), multiply(scale(0.5, 1, 3.5), rotateZ(0.75))))),
        box(lift(multiply(t(3, -1, 1), multiply(scale(0.5, 1, 3.5), rotateZ(0.75))))),
        box(lift(multiply(t(-3, 2, -1), multiply(scale(0.5, 1, 3.5), rotateZ(0.75))))),
        box(lift(multiply(t(3, 2, -1), multiply(scale(0.5, 1, 3.5), rotateZ(0.75))))),
        box(lift(multiply(t(-3.85, 0, -10), scale(1, 4, 5)))),
        box(lift(multiply(t(3.85, 0, -10), scale(1, 4, 5)))),
        box(lift(multiply(t(-4.1, 0, -10), multiply(rotateY(0.2), scale(1, 3, 2))))),
        box(lift(multiply(t(4.1, 0, -10), multiply(rotateY(0.2), scale(1, 3, 2))))),
        box(lift(multiply(t(-4.1, -1, -10.25), multiply(multiply(rotateY(-0.3), rotateX(0.25)), scale(1, 1, 2))))),
        box(lift(multiply(t(4.1, -1, -11), multiply(multiply(rotateY(-0.3), rotateX(0.25)), scale(1, 1, 2))))),
        box(lift(multiply(t(-3.1, -1, -9), multiply(scale(0.5, 1, 3.5), rotateZ(0.75))))),
        box(lift(multiply(t(3.1, -1, -9), multiply(scale(0.5, 1, 3.5), rotateZ(0.75))))),
        box(lift(multiply(t(-3.1, 2, -11), multiply(scale(0.5, 1, 3.5), rotateZ(0.75))))),
        box(lift(multiply(t(3, 2, -11), multiply(scale(0.5, 1, 3.5), rotateZ(0.75))))),
        { mesh: "sphere", tex: "stone", model: lift(multiply(t(0, -1, 0), scale(0.5, 0.5, 0.5))), occluder: true, obstacle: true, half: 1 },
        box(lift(multiply(t(0, -1.5, 0), scale(0.5, 0.5, 0.5)))),
        box(lift(multiply(t(0, -3, 0), scale(5, 1, 5))), { obstacle: false, occluder: false, texScale: [3, 3] }),
        box(TRS([0, 1.7, -2.7], 0, [0.3, 1.7, 2.0]))   // new central ridge that splits the flock
      ];
      return {
        objects,
        pyramids: [
          { pos: [-1.5, 0, 0], size: 1, boids: 18, order: 0 },
          { pos: [1.5, 0, 0], size: 1, boids: 18, order: 1 }
        ]
      };
    }
  },
  {
    name: "Storm",
    hint: "Storm clouds swallow the sunlight and the wind scatters the flock. Hold the sun still to burn a gap in the clouds; moving it stirs the air. Open both pyramids.",
    story: "Through the storm the Kite rises. The wind remembers it was once a guide.",
    camera: { target: [0, 2.4, -3], dist: 13, yaw: 0.08, pitch: 0.1 },
    sunStart: [-9, 0.5],
    ground: dunes(6, 1.3),
    groundTex: "sand",
    storm: true,
    driftingStars: true,   // stars float up toward the middle of the sky; the sun has to collect them
    constellation: { shape: "kite", center: [0, 5.0], scale: [2.4, 1.8] },
    build() {
      return {
        objects: [rock([0, 0.1, -0.5], 0.6), rock([-1.2, 0.05, 1.8], 0.35)],
        pyramids: [
          { pos: [-3.2, 0, -1.5], size: 1.25, boids: 18 },
          { pos: [3.2, 0, 0], size: 1.25, boids: 18 }
        ]
      };
    }
  },
  {
    name: "Sky",
    hint: "Every flock you freed is coming back. Sweep the sun close to each wandering flock to gather it, then bring the night for the last constellation.",
    story: "Every star is home. The keeper rests, and the night is no longer empty.",
    camera: { target: [0, 3.6, -3], dist: 12, yaw: 0, pitch: -0.02 },
    sunStart: [0, 4],
    ground: dunes(5, 0.9),
    groundTex: "sand",
    finale: true,
    constellation: { shape: "crown", center: [0, 5.6], scale: [3.2, 2.7] },
    build() {
      return {
        objects: [],
        pyramids: [],
        flocks: [
          { name: "Hearth", home: [...SKY_POS.hearth, SLOT_Z], n: 20 },
          { name: "Well", home: [...SKY_POS.well, SLOT_Z], n: 20 },
          { name: "Twins", home: [...SKY_POS.twins, SLOT_Z], n: 20 },
          { name: "Kite", home: [...SKY_POS.kite, SLOT_Z], n: 20 }
        ]
      };
    }
  }
];

// Sample n slot positions along a constellation's edges (vertices first)
function buildSlots(spec, n) {
  const shape = CONSTELLATIONS[spec.shape];
  const toWorld = ([x, y]) => [spec.center[0] + x * spec.scale[0], spec.center[1] + y * spec.scale[1], SLOT_Z];
  const verts = shape.verts.map(toWorld);
  const slots = verts.slice(0, n).map(v => v.slice());
  let remaining = n - slots.length;
  const lens = shape.edges.map(([a, b]) => v3dist(verts[a], verts[b]));
  const total = lens.reduce((s, l) => s + l, 0);
  // largest-remainder allocation of interior points to edges
  const raw = lens.map(l => remaining * l / total);
  const alloc = raw.map(Math.floor);
  let left = remaining - alloc.reduce((s, a) => s + a, 0);
  raw.map((r, i) => [r - alloc[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => alloc[i]++);
  shape.edges.forEach(([a, b], i) => {
    for (let k = 1; k <= alloc[i]; k++) {
      const t = k / (alloc[i] + 1);
      slots.push(v3add(verts[a], v3scale(v3sub(verts[b], verts[a]), t)));
    }
  });
  return { slots, verts, edges: shape.edges, name: shape.name };
}
