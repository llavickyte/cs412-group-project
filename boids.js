// Samuel Landis | November 30 2026
// Star boids: separation, alignment and cohesion, plus seeking the sun, a weaker pull toward water,
// wind, and obstacle avoidance. At night each boid flies to a constellation slot
// Modes: follow (freed star), wander (waiting to be gathered), night (flying to its slot),
// settled (in its slot), lost (faded out)

const BOID = {
  maxSpeed: 6.4,   // a little faster than the sun (6.5 units/s), so the flock can keep up
  maxForce: 11,
  neighborRadius: 1.3,
  separationRadius: 0.45,
  wSeparation: 1.9,
  wAlignment: 0.7,
  wCohesion: 0.55,
  wSeek: 1.35,
  wWater: 1.1,
  wAvoid: 6,
  settleDistance: 0.14,
  gatherRadius: 2.6,
  bounds: { x: 17, yMin: -0.6, yMax: 14, zMin: -15, zMax: 11 }
};

let nextBoidId = 0;

class Flock {
  constructor() { this.boids = []; }

  reset() { this.boids = []; }

  makeBoid(pos, vel, flockId, mode) {
    return {
      id: nextBoidId++, pos: pos.slice(), vel: vel.slice(), flockId, mode,
      age: 0, stray: 0, fade: 1, energy: 1, slot: -1, phase: Math.random() * Math.PI * 2,
      orbit: 0.5 + Math.random() * 0.9, twinkle: Math.random() * 10, home: null
    };
  }

  // Stars burst out of an opened pyramid's apex
  // drift = true (Storm): the stars do not follow the sun; they float up toward the middle of the sky
  // and wait there until the sun comes close and collects them
  spawnBurst(origin, n, flockId, emitDir = [0, 1, 0], drift = false) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 2.5;
      const vel = v3add(v3scale(emitDir, 3 + Math.random() * 2), [Math.cos(a) * s * 0.6, Math.random() * 1.5, Math.sin(a) * s * 0.6]);
      const pos = v3add(origin, [(Math.random() - 0.5) * 0.3, Math.random() * 0.2, (Math.random() - 0.5) * 0.3]);
      const b = this.makeBoid(pos, vel, flockId, drift ? "wander" : "follow");
      if (drift) b.home = origin.slice();
      this.boids.push(b);
    }
  }

  // Sky level: a flock that circles its home until the sun gathers it
  spawnWandering(home, n, flockId) {
    for (let i = 0; i < n; i++) {
      const pos = v3add(home, [(Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.8]);
      const b = this.makeBoid(pos, [Math.random() - 0.5, Math.random() - 0.5, 0], flockId, "wander");
      b.home = home;
      this.boids.push(b);
    }
  }

  count(mode) { return this.boids.reduce((n, b) => n + (b.mode === mode ? 1 : 0), 0); }

  // Assign every surviving star to a constellation slot (greedy, nearest first)
  beginNight(slots) {
    const flying = [];
    for (const b of this.boids) {
      if (b.mode === "follow") { b.mode = "night"; flying.push(b); }
      else if (b.mode === "wander") { b.mode = "lost"; b.unclaimed = true; }   // ungathered stars fade away
    }
    const pairs = [];
    flying.forEach((b, bi) => slots.forEach((s, si) => pairs.push([v3dist(b.pos, s), bi, si])));
    pairs.sort((a, b) => a[0] - b[0]);
    const usedB = new Set(), usedS = new Set();
    for (const [, bi, si] of pairs) {
      if (usedB.has(bi) || usedS.has(si)) continue;
      usedB.add(bi); usedS.add(si);
      flying[bi].slot = si;
    }
    for (const b of flying) if (b.slot < 0) { b.mode = "lost"; }
  }

  seek(b, target, speedScale = 1) {
    const desired = v3sub(target, b.pos);
    const d = v3len(desired);
    const speed = BOID.maxSpeed * speedScale * Math.min(1, d / 1.2);
    return v3limit(v3sub(v3scale(v3norm(desired), speed), b.vel), BOID.maxForce);
  }

  // Push out of any obstacle box (boxes are unit cubes under a model matrix)
  avoid(b, obstacles) {
    let acc = [0, 0, 0];
    for (const o of obstacles) {
      const l = transformPoint(o.inv, b.pos);
      const h = o.half, margin = 0.35;
      let best = Infinity, axis = -1;
      let inside = true;
      for (let k = 0; k < 3; k++) {
        const m = margin / o.axisLen[k];
        const pen = (h + m) - Math.abs(l[k]);
        if (pen <= 0) { inside = false; break; }
        const world = pen * o.axisLen[k];
        if (world < best) { best = world; axis = k; }
      }
      if (!inside) continue;
      const col = [o.model[axis * 4], o.model[axis * 4 + 1], o.model[axis * 4 + 2]];
      const dir = v3scale(v3norm(col), Math.sign(l[axis]) || 1);
      acc = v3add(acc, v3scale(dir, BOID.wAvoid * (1 + best / margin) * 2));
      // deep inside the solid: move out directly
      if (Math.abs(l[axis]) < h) b.pos = v3add(b.pos, v3scale(dir, Math.min(best, 0.2)));
    }
    return acc;
  }

  update(dt, ctx) {
    const { attractor, time, obstacles, groundHeight, water, windAt, slots } = ctx;
    const active = this.boids.filter(b => b.mode === "follow" || b.mode === "wander" || b.mode === "night");

    for (const b of this.boids) {
      b.age += dt;
      b.twinkle += dt;
      if (b.mode === "lost") {
        if (b.fade <= 0) continue;
        b.fade -= dt * 1.2;
        b.vel = v3scale(b.vel, 0.97);
        b.vel[1] -= dt * 1.5;
        b.pos = v3add(b.pos, v3scale(b.vel, dt));
        continue;
      }
      if (b.mode === "settled") continue;

      let acc = [0, 0, 0];

      // --- Flocking with neighbours in the same mode
      let sep = [0, 0, 0], ali = [0, 0, 0], coh = [0, 0, 0], n = 0;
      for (const o of active) {
        if (o === b || o.mode !== b.mode) continue;
        if (b.mode === "wander" && o.flockId !== b.flockId) continue;
        const d = v3dist(b.pos, o.pos);
        if (d > BOID.neighborRadius || d === 0) continue;
        if (d < BOID.separationRadius) sep = v3add(sep, v3scale(v3sub(b.pos, o.pos), 1 / (d * d)));
        ali = v3add(ali, o.vel);
        coh = v3add(coh, o.pos);
        n++;
      }
      const night = b.mode === "night";
      if (v3len(sep) > 0) acc = v3add(acc, v3scale(v3limit(sep, BOID.maxForce), BOID.wSeparation * (night ? 0.25 : 1)));
      if (n > 0 && !night) {
        ali = v3scale(ali, 1 / n);
        acc = v3add(acc, v3scale(v3limit(v3sub(ali, b.vel), BOID.maxForce), BOID.wAlignment));
        coh = v3scale(coh, 1 / n);
        acc = v3add(acc, v3scale(this.seek(b, coh, 0.8), BOID.wCohesion));
      }

      // --- Goals
      if (b.mode === "follow") {
        if (b.age > 0.5) {
          const ph = b.phase + time * 1.3;
          const target = v3add(attractor, [Math.cos(ph) * b.orbit, Math.sin(ph) * b.orbit * 0.7, Math.sin(ph * 0.7) * 0.4]);
          acc = v3add(acc, v3scale(this.seek(b, target), BOID.wSeek * (1 + 0.15 * v3dist(b.pos, attractor))));   // stragglers pull harder
        }
        if (water) {
          const d = v3dist(b.pos, water.center);
          if (d < water.radius) acc = v3add(acc, v3scale(this.seek(b, water.center, 0.9), BOID.wWater * (1 - d / water.radius) + 0.25));
        }
        // stars can never be lost: one that drifts past the edge of the world is pulled back to the sun
        const B = BOID.bounds;
        if (Math.abs(b.pos[0]) > B.x || b.pos[1] < B.yMin || b.pos[1] > B.yMax || b.pos[2] < B.zMin || b.pos[2] > B.zMax) acc = v3add(acc, v3scale(this.seek(b, attractor), 6));
      } else if (b.mode === "wander") {
        if (b.drift !== false && ctx.driftTo) b.home = v3add(b.home, v3scale(v3norm(v3sub(ctx.driftTo, b.home)), Math.min(0.5 * dt, v3dist(ctx.driftTo, b.home))));   // slowly rise toward the middle of the sky
        const ph = b.phase + time * 0.8;
        const target = v3add(b.home, [Math.cos(ph) * 1.1, Math.sin(ph * 1.3) * 0.6, Math.sin(ph) * 0.3]);
        acc = v3add(acc, v3scale(this.seek(b, target, 0.5), 1));
        if (attractor && v3dist(b.pos, attractor) < BOID.gatherRadius) {
          // gathering one star pulls in its whole flock
          for (const o of this.boids) if (o.mode === "wander" && o.flockId === b.flockId) { o.mode = "follow"; o.stray = 0; o.age = 1; }
          if (ctx.onGather) ctx.onGather(b.flockId);
        }
      } else if (night) {
        const s = slots[b.slot];
        acc = v3add(acc, v3scale(this.seek(b, s, 1.1), 2.2));
        if (v3dist(b.pos, s) < BOID.settleDistance) {
          b.mode = "settled"; b.pos = s.slice(); b.vel = [0, 0, 0]; b.settleTime = time;
          continue;
        }
      }

      // --- Environment
      acc = v3add(acc, this.avoid(b, obstacles));
      const gh = groundHeight(b.pos[0], b.pos[2]) + 0.45;
      if (b.pos[1] < gh) acc[1] += (gh - b.pos[1]) * 25 + 4;
      if (windAt && !night) acc = v3add(acc, windAt(b.pos));

      b.vel = v3limit(v3add(b.vel, v3scale(acc, dt)), BOID.maxSpeed * (night ? 1.25 : 1));
      b.pos = v3add(b.pos, v3scale(b.vel, dt));
    }
  }
}
