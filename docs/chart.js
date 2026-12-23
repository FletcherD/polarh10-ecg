import { now } from './time.js';

// Frames hold about 0.56 s of samples, so drawing this far behind the newest one keeps scrolling smooth.
const DELAY = 0.8;
const MAX_GAP = 0.05;
// Movement can saturate the sensor near 20 mV; such artifacts run off the chart instead of flattening the ECG.
const MAX_MV = 3;
const MIN_SPAN = 0.5;
const MAX_SPAN = 600;
const DRAG_THRESHOLD = 8;
const AXIS_HEIGHT = 22;
const GRID_STEPS = [[0.04, 0.2], [0.2, 1], [1, 5], [5, 30], [30, 120]]; // minor, major seconds
const LABEL_STEPS = [0.2, 0.5, 1, 2, 5, 10, 30, 60, 120, 300];

/**
 * Scrolling ECG trace. Pinch changes the time scale; dragging scrolls through the session and leaves live view.
 * Dispatches 'view' when `live` or `grid` changes.
 */
export class EcgChart extends EventTarget {
  #canvas;
  #count = 0;
  #times = new Float64Array(1 << 16);
  #mv = new Float32Array(1 << 16);
  #lag = null; // seconds between a sample being taken and arriving
  #live = true;
  #right = now();
  #span = null; // seconds across the chart
  #range = [-0.5, 1.5];
  #grid = '';
  #dirty = true;
  #pointers = new Map(); // id -> x
  #dragging = false;

  constructor(canvas) {
    super();
    this.#canvas = canvas;
    canvas.addEventListener('pointerdown', e => this.#down(e));
    canvas.addEventListener('pointermove', e => this.#move(e));
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, e => this.#up(e));
    new ResizeObserver(() => { this.#dirty = true; }).observe(canvas);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { this.#dirty = true; });
    const loop = () => { this.#draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  get live() { return this.#live; }

  set live(value) {
    if (value === this.#live) return;
    this.#live = value;
    this.#dirty = true;
    this.dispatchEvent(new Event('view'));
  }

  /** Time between grid lines, as text. */
  get grid() { return this.#grid; }

  /** Call when a new stream starts, so its arrival delay is measured afresh. */
  restart() {
    this.#lag = null;
    this.live = true;
  }

  push({ times, samples }) {
    const lag = now() - times.at(-1);
    this.#lag ??= lag;
    // Track the arrival times slowly so jitter doesn't make the scroll speed wobble.
    this.#lag += 0.05 * (lag - this.#lag);

    if (this.#count + samples.length > this.#times.length) {
      const grow = (old, Type) => { const next = new Type(old.length * 2); next.set(old); return next; };
      this.#times = grow(this.#times, Float64Array);
      this.#mv = grow(this.#mv, Float32Array);
    }
    samples.forEach((uv, i) => {
      this.#times[this.#count] = times[i];
      this.#mv[this.#count++] = uv / 1000;
    });
  }

  #down(event) {
    this.#canvas.setPointerCapture(event.pointerId);
    this.#pointers.set(event.pointerId, event.clientX);
    if (this.#pointers.size === 1) this.#dragging = false;
  }

  #move(event) {
    const before = this.#pointers.get(event.pointerId);
    if (before === undefined || !this.#count) return;
    const width = this.#canvas.clientWidth;

    if (this.#pointers.size === 1) {
      const dx = event.clientX - before;
      if (!this.#dragging && Math.abs(dx) < DRAG_THRESHOLD) return;
      this.#dragging = true;
      this.live = false;
      this.#right -= dx / width * this.#span;
    } else if (this.#pointers.size === 2) {
      this.#dragging = true;
      const [a, b] = this.#pointers.values();
      this.#pointers.set(event.pointerId, event.clientX);
      const [c, d] = this.#pointers.values();
      const left = this.#canvas.getBoundingClientRect().left;
      const fromRight = x => 1 - (x - left) / width;
      const anchor = this.#right - fromRight((a + b) / 2) * this.#span;
      const ratio = Math.max(20, Math.abs(a - b)) / Math.max(20, Math.abs(c - d));
      this.#span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, this.#span * ratio));
      if (!this.#live) this.#right = anchor + fromRight((c + d) / 2) * this.#span;
    }
    this.#pointers.set(event.pointerId, event.clientX);
    if (!this.#live) {
      const newest = this.#times[this.#count - 1];
      const oldest = Math.min(newest, this.#times[0] + this.#span / 2);
      this.#right = Math.min(newest, Math.max(oldest, this.#right));
    }
    this.#dirty = true;
  }

  #up(event) {
    this.#pointers.delete(event.pointerId);
  }

  /** Index of the first sample at or after t. */
  #indexAt(t) {
    let low = 0;
    let high = this.#count;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.#times[mid] < t) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  #draw() {
    if (this.#live && this.#lag !== null) this.#right = now() - this.#lag - DELAY;
    else if (!this.#dirty) return;
    this.#dirty = false;

    const canvas = this.#canvas;
    const { clientWidth: w, clientHeight: h } = canvas;
    const dpr = devicePixelRatio;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    this.#span ??= Math.min(6, Math.max(3, w / 130));
    const right = this.#right;
    const left = right - this.#span;
    const first = Math.max(0, this.#indexAt(left) - 1);
    const end = this.#indexAt(right);
    this.#scale(first, end);

    const plot = h - AXIS_HEIGHT;
    const [low, high] = this.#range;
    const x = t => (t - left) / this.#span * w;
    const y = mv => (high - mv) / (high - low) * plot;
    const css = getComputedStyle(canvas);
    const color = name => css.getPropertyValue(name);

    this.#drawGrid(ctx, { w, plot, left, right, low, high, x, y, color });

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, plot);
    ctx.clip();
    ctx.strokeStyle = color('--trace');
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    this.#drawTrace(ctx, first, end, this.#span / w, x, y);
    ctx.restore();
  }

  #drawGrid(ctx, { w, plot, left, right, low, high, x, y, color }) {
    const each = (step, from, to, visit) => {
      for (let i = Math.ceil(from / step); i * step <= to; i++) visit(i * step);
    };
    const lines = (style, timeStep, mvStep) => {
      ctx.strokeStyle = color(style);
      ctx.beginPath();
      each(timeStep, left, right, t => { ctx.moveTo(x(t), 0); ctx.lineTo(x(t), plot); });
      each(mvStep, low, high, mv => { ctx.moveTo(0, y(mv)); ctx.lineTo(w, y(mv)); });
      ctx.stroke();
    };
    const pixels = w / this.#span;
    const [minor, major] = GRID_STEPS.find(([step]) => step * pixels >= 4) ?? GRID_STEPS.at(-1);
    ctx.lineWidth = 1;
    lines('--grid-minor', minor, 0.1);
    lines('--grid-major', major, 0.5);

    const grid = major < 60 ? `${major} s` : `${major / 60} min`;
    if (grid !== this.#grid) {
      this.#grid = grid;
      this.dispatchEvent(new Event('view'));
    }

    ctx.font = '12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    each(0.5, low, high, mv => {
      if (y(mv) < 9 || y(mv) > plot - 9) return;
      const text = `${mv.toFixed(1)} mV`;
      ctx.fillStyle = color('--surface');
      ctx.fillRect(4, y(mv) - 9, ctx.measureText(text).width + 8, 18);
      ctx.fillStyle = color('--ink-2');
      ctx.fillText(text, 8, y(mv));
    });

    if (!this.#count) return;
    const step = LABEL_STEPS.find(s => s * pixels >= 80) ?? LABEL_STEPS.at(-1);
    ctx.textAlign = 'center';
    each(step, left, right, t => {
      if (x(t) < 32 || x(t) > w - 32) return;
      const tenths = Math.round(t * 10);
      const clock = new Date(tenths * 100).toLocaleTimeString([], { hour12: false });
      ctx.fillText(step < 1 ? `${clock}.${tenths % 10}` : clock, x(t), plot + AXIS_HEIGHT / 2);
    });
    ctx.textAlign = 'start';
  }

  /** Draws the lowest and highest sample of each pixel column, so zooming out never hides a heartbeat. */
  #drawTrace(ctx, first, end, secondsPerPixel, x, y) {
    const times = this.#times;
    const mv = this.#mv;
    ctx.beginPath();
    let i = first;
    while (i < end) {
      const column = Math.floor(times[i] / secondsPerPixel);
      const broken = i === first || times[i] - times[i - 1] > MAX_GAP;
      let min = i;
      let max = i;
      let j = i + 1;
      while (j < end && Math.floor(times[j] / secondsPerPixel) === column && times[j] - times[j - 1] <= MAX_GAP) {
        if (mv[j] < mv[min]) min = j;
        if (mv[j] > mv[max]) max = j;
        j++;
      }
      const a = Math.min(min, max);
      const b = Math.max(min, max);
      if (broken) ctx.moveTo(x(times[a]), y(mv[a]));
      else ctx.lineTo(x(times[a]), y(mv[a]));
      if (b !== a) ctx.lineTo(x(times[b]), y(mv[b]));
      i = j;
    }
    ctx.stroke();
  }

  #scale(first, end) {
    if (first >= end) return;
    let min = Infinity;
    let max = -Infinity;
    for (let i = first; i < end; i++) {
      min = Math.min(min, this.#mv[i]);
      max = Math.max(max, this.#mv[i]);
    }
    const target = [
      Math.max(-MAX_MV, Math.min(-0.5, Math.floor((min - 0.1) * 2) / 2)),
      Math.min(MAX_MV, Math.max(1, Math.ceil((max + 0.1) * 2) / 2)),
    ];
    this.#range = this.#range.map((v, i) => {
      if (Math.abs(target[i] - v) < 0.002) return target[i];
      this.#dirty = true;
      return v + (target[i] - v) * 0.1;
    });
  }
}
