/**
 * Interactive contour-field motion for the landing hero map.
 *
 * The static SVG topography (washes and contour lines) is sampled into
 * lightweight polylines at runtime. Pointer movement "plucks" the field: each
 * line bends along its local normal with a damped sine whose phase travels
 * along the line, so terrain and color bands ripple like plucked strings.
 * A faint ring marks each pluck.
 */

export const TERRAIN_WIDTH = 680;
export const TERRAIN_HEIGHT = 450;

const MAX_PLUCKS = 8;
const PLUCK_DECAY = 1.45;
const PLUCK_OMEGA = 8.6;
const PLUCK_WAVE = 0.03;
const PLUCK_SIGMA = 160;
const PLUCK_RADIUS = 128;
const PLUCK_GAIN = 2.2;
const MAX_LIFT = 11;
const BAND_RESPONSE = 0.8;
const HOVER_RADIUS = 74;
const HOVER_BASE = 1.5;
const HOVER_WAVE = 1.3;
const HOVER_OMEGA = 4.2;
const AMBIENT_GAIN = 0.5;
const RING_LIFE = 1.4;

type Cubic = readonly [number, number, number, number, number, number, number, number];

type Strand = {
  kind: 'band' | 'line';
  xs: Float32Array;
  ys: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  color: string;
};

type Pluck = {
  x: number;
  y: number;
  born: number;
  strength: number;
  weight: Float32Array;
};

type Ring = {
  x: number;
  y: number;
  born: number;
  strength: number;
};

export type TerrainBand = {
  d: string;
  fill: string;
  opacity: number;
};

const TOKEN = /[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g;

/** Convert compact SVG path data into cubic segments (M, L, H, V, C, S and Z). */
function parseCubics(data: string) {
  const tokens = data.match(TOKEN) ?? [];
  const cubics: Cubic[] = [];
  let i = 0;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let command = '';
  let lastC2x = 0;
  let lastC2y = 0;
  let cubicBefore = false;

  const number = () => Number(tokens[i++]);
  const lineTo = (nextX: number, nextY: number) => {
    const dx = nextX - x;
    const dy = nextY - y;
    cubics.push([x, y, x + dx / 3, y + dy / 3, x + dx * 2 / 3, y + dy * 2 / 3, nextX, nextY]);
    x = nextX;
    y = nextY;
  };
  const cubicTo = (c1x: number, c1y: number, c2x: number, c2y: number, nextX: number, nextY: number) => {
    cubics.push([x, y, c1x, c1y, c2x, c2y, nextX, nextY]);
    lastC2x = c2x;
    lastC2y = c2y;
    x = nextX;
    y = nextY;
  };

  while (i < tokens.length) {
    const token = tokens[i];
    if (/^[a-zA-Z]$/.test(token)) {
      command = token;
      i += 1;
      if (command === 'Z' || command === 'z') {
        lineTo(startX, startY);
        cubicBefore = false;
      }
      continue;
    }

    const relative = command === command.toLowerCase();
    const originX = x;
    const originY = y;

    if (command === 'M' || command === 'm') {
      const nextX = number() + (relative ? originX : 0);
      const nextY = number() + (relative ? originY : 0);
      x = nextX;
      y = nextY;
      startX = nextX;
      startY = nextY;
      command = relative ? 'l' : 'L';
      cubicBefore = false;
    } else if (command === 'L' || command === 'l') {
      lineTo(number() + (relative ? originX : 0), number() + (relative ? originY : 0));
      cubicBefore = false;
    } else if (command === 'H' || command === 'h') {
      lineTo(number() + (relative ? originX : 0), y);
      cubicBefore = false;
    } else if (command === 'V' || command === 'v') {
      lineTo(x, number() + (relative ? originY : 0));
      cubicBefore = false;
    } else if (command === 'C' || command === 'c') {
      const c1x = number() + (relative ? originX : 0);
      const c1y = number() + (relative ? originY : 0);
      const c2x = number() + (relative ? originX : 0);
      const c2y = number() + (relative ? originY : 0);
      cubicTo(c1x, c1y, c2x, c2y, number() + (relative ? originX : 0), number() + (relative ? originY : 0));
      cubicBefore = true;
    } else if (command === 'S' || command === 's') {
      const c1x = cubicBefore ? 2 * x - lastC2x : x;
      const c1y = cubicBefore ? 2 * y - lastC2y : y;
      const c2x = number() + (relative ? originX : 0);
      const c2y = number() + (relative ? originY : 0);
      cubicTo(c1x, c1y, c2x, c2y, number() + (relative ? originX : 0), number() + (relative ? originY : 0));
      cubicBefore = true;
    } else {
      i += 1;
    }
  }
  return cubics;
}

/** Sample a cubic at roughly even spacing and append to the strand buffers. */
function sampleCubic(cubic: Cubic, xs: number[], ys: number[], first: boolean, spacing: number) {
  const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = cubic;
  if (first) {
    xs.push(x0);
    ys.push(y0);
  }
  const rough = Math.hypot(c1x - x0, c1y - y0) + Math.hypot(c2x - c1x, c2y - c1y) + Math.hypot(x1 - c2x, y1 - c2y);
  const steps = Math.max(3, Math.min(22, Math.ceil(rough / spacing)));
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    const inv = 1 - t;
    xs.push(inv * inv * inv * x0 + 3 * inv * inv * t * c1x + 3 * inv * t * t * c2x + t * t * t * x1);
    ys.push(inv * inv * inv * y0 + 3 * inv * inv * t * c1y + 3 * inv * t * t * c2y + t * t * t * y1);
  }
}

function rgba(hex: string, opacity: number) {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
}

function buildStrand(
  data: string,
  options: { kind: 'band' | 'line'; color: string; spacing: number },
): Strand {
  const xs: number[] = [];
  const ys: number[] = [];
  const cubics = parseCubics(data);
  cubics.forEach((cubic, index) => sampleCubic(cubic, xs, ys, index === 0, options.spacing));

  const count = xs.length;
  const nx = new Float32Array(count);
  const ny = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const prev = Math.max(0, i - 1);
    const next = Math.min(count - 1, i + 1);
    const tx = xs[next] - xs[prev];
    const ty = ys[next] - ys[prev];
    const length = Math.hypot(tx, ty) || 1;
    nx[i] = -ty / length;
    ny[i] = tx / length;
  }

  return {
    kind: options.kind,
    xs: Float32Array.from(xs),
    ys: Float32Array.from(ys),
    nx,
    ny,
    color: options.color,
  };
}

export class TerrainMotion {
  private readonly strands: Strand[];
  private readonly bandCount: number;
  private readonly offsets: number[] = [];
  private readonly plucks: Pluck[] = [];
  private readonly rings: Ring[] = [];
  private pointer: { x: number; y: number } | null = null;
  private hover = 0;
  private clock = 0;
  private buffer: Float32Array;

  constructor({
    contours,
    bands,
    margins = [],
  }: {
    contours: readonly string[];
    bands: readonly TerrainBand[];
    margins?: readonly string[];
  }) {
    this.strands = [
      ...bands.map((band) => buildStrand(band.d, {
        kind: 'band',
        color: rgba(band.fill, band.opacity),
        spacing: 7,
      })),
      ...contours.map((path, index) => buildStrand(path, {
        kind: 'line',
        color: `rgba(105, 130, 104, ${0.58 * (index % 3 === 1 ? 0.62 : 1)})`,
        spacing: 4.5,
      })),
      // Corner spill survey lines: same brown ink as the static SVG (0.58 group × 0.56 path opacity).
      ...margins.map((path) => buildStrand(path, {
        kind: 'line',
        color: 'rgba(142, 127, 99, .3248)',
        spacing: 4.5,
      })),
    ];
    this.bandCount = bands.length;
    let cursor = 0;
    this.strands.forEach((strand, index) => {
      this.offsets[index] = cursor;
      cursor += strand.xs.length;
    });
    this.buffer = new Float32Array(cursor * 2);
  }

  /** Mark the pointer so nearby strands hum gently while it stays on the map. */
  aim(x: number, y: number) {
    this.pointer = { x, y };
  }

  release() {
    this.pointer = null;
  }

  /** Release a damped wave from the given point. Strength is roughly a pluck amplitude. */
  poke(x: number, y: number, strength: number) {
    if (this.plucks.length >= MAX_PLUCKS) this.plucks.shift();
    const weight = new Float32Array(this.strands.length);
    this.strands.forEach((strand, index) => {
      let best = Infinity;
      const { xs, ys } = strand;
      for (let i = 0; i < xs.length; i += 1) {
        const dx = xs[i] - x;
        const dy = ys[i] - y;
        const distance = dx * dx + dy * dy;
        if (distance < best) best = distance;
      }
      const radius = strand.kind === 'band' ? 176 : PLUCK_RADIUS;
      const sigma = strand.kind === 'band' ? 54 : 46;
      const distance = Math.sqrt(best);
      weight[index] = distance < radius ? Math.exp(-(distance * distance) / (2 * sigma * sigma)) : 0;
    });
    this.plucks.push({ x, y, born: this.clock, strength, weight });
    this.rings.push({ x, y, born: this.clock, strength });
    if (this.rings.length > 16) this.rings.shift();
  }

  reset() {
    this.plucks.length = 0;
    this.rings.length = 0;
    this.pointer = null;
    this.hover = 0;
    this.clock = 0;
  }

  tick(dt: number) {
    this.clock += dt;
    while (this.plucks.length && this.clock - this.plucks[0].born > 3.4) this.plucks.shift();
    while (this.rings.length && this.clock - this.rings[0].born > RING_LIFE + 0.25) this.rings.shift();
    const target = this.pointer ? 1 : 0;
    const ease = Math.min(1, dt * 4.5);
    this.hover += (target - this.hover) * ease;
    if (this.hover < 0.001) this.hover = 0;
  }

  paint(ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, Math.ceil(width * dpr), Math.ceil(height * dpr));
    if (width <= 0 || height <= 0) return;

    const scale = Math.max(width / TERRAIN_WIDTH, height / TERRAIN_HEIGHT);
    const offsetX = (width - TERRAIN_WIDTH * scale) / 2;
    const offsetY = (height - TERRAIN_HEIGHT * scale) / 2;
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, offsetX * dpr, offsetY * dpr);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const { clock, plucks, pointer, buffer, offsets } = this;
    const amplitudes: number[] = [];

    const drawStrand = (strand: Strand, index: number) => {
      const { xs, ys, nx, ny } = strand;
      const count = xs.length;
      const offset = offsets[index];
      const response = strand.kind === 'band' ? BAND_RESPONSE : 1;
      const hoverRadius = strand.kind === 'band' ? 96 : HOVER_RADIUS;

      amplitudes.length = plucks.length;
      for (let p = 0; p < plucks.length; p += 1) {
        const pluck = plucks[p];
        const age = clock - pluck.born;
        amplitudes[p] = age < 0 ? 0
          : pluck.strength * PLUCK_GAIN * response * pluck.weight[index] * Math.exp(-age * PLUCK_DECAY);
      }

      ctx.beginPath();
      for (let i = 0; i < count; i += 1) {
        const x = xs[i];
        const y = ys[i];
        let lift = AMBIENT_GAIN * response * Math.sin(clock * 0.42 + (x * 0.8 + y * 1.35) * 0.014);

        for (let p = 0; p < plucks.length; p += 1) {
          const amplitude = amplitudes[p];
          if (amplitude < 0.01) continue;
          const pdx = x - plucks[p].x;
          const pdy = y - plucks[p].y;
          const distance = Math.sqrt(pdx * pdx + pdy * pdy);
          const spread = Math.exp(-(distance * distance) / (2 * PLUCK_SIGMA * PLUCK_SIGMA));
          if (spread < 0.01) continue;
          lift += amplitude * spread * Math.sin(clock * PLUCK_OMEGA - distance * PLUCK_WAVE);
        }

        if (this.hover > 0.001 && pointer) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          const near = Math.exp(-(distance * distance) / (2 * hoverRadius * hoverRadius));
          if (near > 0.01) {
            lift += this.hover * response * near
              * (HOVER_BASE + HOVER_WAVE * Math.sin(clock * HOVER_OMEGA - distance * 0.035));
          }
        }

        if (lift > MAX_LIFT) lift = MAX_LIFT;
        else if (lift < -MAX_LIFT) lift = -MAX_LIFT;

        const px = x + nx[i] * lift;
        const py = y + ny[i] * lift;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
        buffer[(offset + i) * 2] = px;
        buffer[(offset + i) * 2 + 1] = py;
      }

      if (strand.kind === 'band') {
        ctx.fillStyle = strand.color;
        ctx.fill();
      } else {
        ctx.strokeStyle = strand.color;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    };

    this.strands.forEach((strand, index) => {
      if (strand.kind === 'band') drawStrand(strand, index);
    });

    // Warm wash between the color bands and the contour lines, matching the static SVG.
    const washX = TERRAIN_WIDTH * 0.38;
    const washY = TERRAIN_HEIGHT * 0.36;
    ctx.save();
    ctx.translate(washX, washY);
    ctx.scale(1, TERRAIN_HEIGHT / TERRAIN_WIDTH);
    ctx.translate(-washX, -washY);
    const wash = ctx.createRadialGradient(washX, washY, 0, washX, washY, TERRAIN_WIDTH * 0.54);
    wash.addColorStop(0, 'rgba(245, 227, 216, .58)');
    wash.addColorStop(0.6, 'rgba(237, 220, 201, .18)');
    wash.addColorStop(1, 'rgba(237, 220, 201, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(-1000, -1000, 3000, 3000);
    ctx.restore();

    this.strands.forEach((strand, index) => {
      if (strand.kind === 'line') drawStrand(strand, index);
    });

    // Keep a soft halo of emphasis right under the pointer without recoloring whole lines.
    if (pointer && this.hover > 0.02) {
      const emphasis = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 94);
      emphasis.addColorStop(0, 'rgba(76, 96, 73, .3)');
      emphasis.addColorStop(0.55, 'rgba(76, 96, 73, .16)');
      emphasis.addColorStop(1, 'rgba(76, 96, 73, 0)');
      ctx.strokeStyle = emphasis;
      ctx.lineWidth = 1.1;
      for (let index = this.bandCount; index < this.strands.length; index += 1) {
        const offset = offsets[index];
        const count = this.strands[index].xs.length;
        ctx.beginPath();
        for (let i = 0; i < count; i += 1) {
          const px = buffer[(offset + i) * 2];
          const py = buffer[(offset + i) * 2 + 1];
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }

    // Expanding survey rings mark each pluck.
    for (const ring of this.rings) {
      const age = clock - ring.born;
      if (age < 0 || age > RING_LIFE) continue;
      const progress = age / RING_LIFE;
      const fade = (1 - progress) * (1 - progress);
      const presence = Math.min(1, ring.strength / 2.4);
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, 5 + progress * 82, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(93, 115, 92, ${0.23 * fade * presence})`;
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, 1.7, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(179, 34, 42, ${0.36 * fade})`;
      ctx.fill();
    }
  }
}
