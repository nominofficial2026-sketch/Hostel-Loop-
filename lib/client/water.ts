/**
 * A strip of water seen from the side, as columns `dx` px apart. Each column has a height and a
 * speed and pulls on its neighbours (the 1-D wave equation), so swells travel, meet, add up,
 * bounce off the sides and die away. Gusts of wind of random strength keep it alive; a slow,
 * uneven tide lifts and lowers all of it.
 */
export const WATER_HIGH = 135; // px a crest can climb above the calm line
export const WATER_LOW = 50; // px a trough can sink below it

const SPEED = 165; // px/s, how fast a swell travels
const SETTLE = 0.32; // how quickly the water calms, per second
const LEVEL = 0.25; // pull back towards the calm line
const GRAVITY = 520; // px/s², for drops
const STEP = 1 / 60;

interface Gust { x: number; dir: 1 | -1; width: number; force: number; left: number }
interface Drop { x: number; y: number; vx: number; vy: number }

export class Water {
  private y: Float64Array;
  private v: Float64Array;
  private gusts: Gust[] = [];
  private nextGust = 0;
  private time = 0;
  private spare = 0;
  drops: Drop[] = [];

  constructor(readonly columns: number, private readonly dx: number, private readonly random: () => number = Math.random) {
    this.y = new Float64Array(columns);
    this.v = new Float64Array(columns);
  }

  /** px above (+) or below (−) the calm line; always within −WATER_LOW … WATER_HIGH. */
  height(i: number): number {
    const s = this.y[i] + this.tide();
    // Real crests are narrow and tall, troughs wide and shallow.
    return s > 0 ? WATER_HIGH * Math.tanh((s * 1.25) / WATER_HIGH) : -WATER_LOW * Math.tanh((-s * 0.8) / WATER_LOW);
  }

  advance(seconds: number) {
    this.spare += Math.min(seconds, 0.1); // after a pause, carry on instead of catching up
    while (this.spare >= STEP) {
      this.spare -= STEP;
      this.step();
    }
  }

  /** Something touches the water at `x` px: positive pushes up, negative down (px/s). */
  push(x: number, speed: number, width = 40) {
    for (let i = 0; i < this.columns; i++) this.v[i] += speed * Math.exp(-(((i * this.dx - x) / width) ** 2));
  }

  private tide() {
    const t = this.time;
    return 16 * Math.sin(t * 0.37) + 12 * Math.sin(t * 0.23 + 1.7) + 7 * Math.sin(t * 0.83 + 0.6);
  }

  private between(a: number, b: number) {
    return a + this.random() * (b - a);
  }

  private step() {
    const { y, v, columns: n, dx } = this;
    this.time += STEP;
    if (this.time >= this.nextGust) {
      this.nextGust = this.time + this.between(1.1, 3.6);
      const big = this.random() < 0.3;
      this.gusts.push({ x: this.between(-0.1, 1.1) * n * dx, dir: this.random() < 0.5 ? 1 : -1, width: this.between(55, 130), force: big ? this.between(190, 270) : this.between(50, 130), left: this.between(1, 2.2) });
    }
    const pull = (SPEED / dx) ** 2;
    for (let i = 0; i < n; i++) {
      const l = y[Math.max(0, i - 1)];
      const r = y[Math.min(n - 1, i + 1)];
      let a = pull * (l + r - 2 * y[i]) - LEVEL * y[i] - SETTLE * v[i];
      for (const g of this.gusts) a += g.force * Math.exp(-(((i * dx - g.x) / g.width) ** 2));
      v[i] += a * STEP;
    }
    for (const g of this.gusts) {
      g.x += g.dir * SPEED * STEP; // the wind runs along with its own swell, so the swell builds
      g.left -= STEP;
    }
    this.gusts = this.gusts.filter((g) => g.left > 0);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += y[i] += v[i] * STEP;
    const mean = sum / n;
    for (let i = 0; i < n; i++) y[i] -= mean; // no water is added: what rises here sinks there

    // A tall crest that is still climbing fast throws a few drops, which fall back in and ripple.
    const i = Math.floor(this.random() * n);
    if (this.drops.length < 14 && v[i] > 70 && this.height(i) > 45 && this.random() < 0.5) {
      this.drops.push({ x: i * dx, y: this.height(i), vx: this.between(-50, 50), vy: this.between(110, 200) });
    }
    this.drops = this.drops.filter((d) => {
      d.vy -= GRAVITY * STEP;
      d.x += d.vx * STEP;
      d.y += d.vy * STEP;
      const at = Math.round(d.x / dx);
      if (at < 0 || at >= n) return false;
      if (d.vy > 0 || d.y > this.height(at)) return true;
      this.push(d.x, -22, 18);
      return false;
    });
  }
}
