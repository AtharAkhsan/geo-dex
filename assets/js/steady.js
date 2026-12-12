/*
 * Pose stabiliser for AR content anchored to a small, wide nameplate.
 *
 * MindAR locates the centre of such a plate to within a pixel, but its estimate of how
 * the plate is tilted jumps by several degrees per frame. MindAR's built-in filter treats
 * every matrix element alike, so it cannot smooth the tilt without also making the
 * position lag. Content hanging below the plate then visibly swings.
 *
 * Here the pose is split up and each part is smoothed according to how noisy it is:
 *   - direction to the plate and its centre: almost untouched, so it stays glued on
 *   - distance and in-plane roll: lightly smoothed
 *   - tilt: heavily smoothed, and measured relative to the viewing ray so that turning
 *     the phone (which changes the ray, not the tilt) causes no lag
 * step() runs once per rendered frame and glides between MindAR's slower updates.
 *
 * Matrices are column-major 4x4 arrays (three.js order) of rotation * uniform scale.
 */
(function (root) {
  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const gain = (hz, dt) => 1 - Math.exp(-TAU * hz * dt);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const unit = (v) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };

  // Columns of the smallest rotation that takes +z to the unit vector n.
  function swing([x, y, z]) {
    const k = 1 / (1 + Math.max(z, -0.999));
    return [
      [1 - x * x * k, -x * y * k, -x],
      [-x * y * k, 1 - y * y * k, -y],
      [x, y, z],
    ];
  }
  const apply = (m, v) => [0, 1, 2].map((i) => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]);
  const applyInverse = (m, v) => m.map((c) => c[0] * v[0] + c[1] * v[1] + c[2] * v[2]);

  // One Euro filter: steady when still, responsive when moving. Cutoffs in Hz.
  class Euro {
    constructor(minHz, beta, maxSpeed = Infinity) {
      Object.assign(this, { minHz, beta, maxSpeed, x: null, v: 0 });
    }
    next(x, dt) {
      if (this.x === null) return (this.x = x);
      const d = clamp(x - this.x, -this.maxSpeed * dt, this.maxSpeed * dt);
      this.v += gain(1.5, dt) * (d / dt - this.v);
      return (this.x += gain(this.minHz + this.beta * Math.abs(this.v), dt) * d);
    }
  }

  const TILT_HZ = 0.12; // lower = steadier, but slower to settle when walking around
  const TILT_OUTLIER = 0.15; // rad; larger disagreements are pulled in to this

  class PoseSteadier {
    constructor() {
      this.reset();
    }

    // keepTilt: the plate was only lost for a moment, so its tilt is still known.
    reset(keepTilt = false) {
      this.goal = null;
      this.now = null;
      this.t = 0;
      this.dirX = new Euro(2.5, 60);
      this.dirY = new Euro(2.5, 60);
      this.depth = new Euro(0.4, 2, 1.5);
      this.roll = new Euro(0.3, 2);
      if (keepTilt) return;
      this.n = 0;
      this.tilt = [0, 0];
    }

    // Feed one raw pose from the tracker. t in seconds.
    sample(m, t) {
      const dt = this.goal ? clamp(t - this.t, 0.001, 0.25) : 1 / 30;
      this.t = t;
      const scale = Math.hypot(m[0], m[1], m[2]);
      const p = [m[12], m[13], m[14]];
      const ray = swing(unit([-p[0], -p[1], -p[2]]));
      const normal = applyInverse(ray, unit([m[8], m[9], m[10]]));
      const right = applyInverse(ray, unit([m[0], m[1], m[2]]));
      const flat = applyInverse(swing(normal), right);

      // Running average over the first samples, then a slow low-pass.
      this.n += 1;
      const a = Math.max(gain(TILT_HZ, dt), 1 / this.n);
      const ex = normal[0] - this.tilt[0];
      const ey = normal[1] - this.tilt[1];
      const shrink = this.n > 8 ? Math.min(1, TILT_OUTLIER / (Math.hypot(ex, ey) || 1)) : 1;
      this.tilt = [this.tilt[0] + a * shrink * ex, this.tilt[1] + a * shrink * ey];

      const roll = Math.atan2(flat[1], flat[0]);
      const prevRoll = this.roll.x === null ? roll : this.roll.x;
      this.goal = [
        this.dirX.next(p[0] / -p[2], dt),
        this.dirY.next(p[1] / -p[2], dt),
        this.depth.next(Math.log(-p[2]), dt),
        this.roll.next(prevRoll + wrap(roll - prevRoll), dt),
        this.tilt[0],
        this.tilt[1],
      ];
      this.scale = scale;
      if (!this.now) this.now = this.goal.slice();
    }

    // Advance the displayed pose by dt seconds and write it into `out`.
    step(dt, out) {
      if (!this.now) return false;
      const a = 1 - Math.exp(-Math.min(dt, 0.1) / 0.04);
      for (let i = 0; i < 6; i++) this.now[i] += a * (this.goal[i] - this.now[i]);
      const [x, y, logDepth, roll, tx, ty] = this.now;
      const z = -Math.exp(logDepth);
      const p = [x * -z, y * -z, z];
      const ray = swing(unit([-p[0], -p[1], -p[2]]));
      const lean = swing([tx, ty, Math.sqrt(Math.max(0.05, 1 - tx * tx - ty * ty))]);
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      const cols = [[c, s, 0], [-s, c, 0], [0, 0, 1]].map((v) => apply(ray, apply(lean, v)));
      for (let j = 0; j < 3; j++) {
        for (let i = 0; i < 3; i++) out[j * 4 + i] = cols[j][i] * this.scale;
        out[j * 4 + 3] = 0;
      }
      out[12] = p[0];
      out[13] = p[1];
      out[14] = p[2];
      out[15] = 1;
      return true;
    }
  }

  root.PoseSteadier = PoseSteadier;
})(typeof window === "undefined" ? module.exports : window);
