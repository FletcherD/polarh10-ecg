import { now } from './time.js';

const DRAG_THRESHOLD = 8;
const AXIS_HEIGHT = 22;
const LABEL_STEPS = [0.2, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, 7200, 14400];

/**
 * Scrolling plot of one value over time, set up by a view from views.js. Pinch changes the time scale; dragging scrolls through the session and leaves live view.
 * Dispatches 'view' when `live` or `grid` changes.
 */
export class TimeChart extends EventTarget {
  #canvas;
  #view;
  #count = 0;
  #times = new Float64Array(1 << 16);
  #values = new Float32Array(1 << 16);
  #lag = null; // seconds between a sample being taken and arriving
  #live = true;
  #right = now();
  #span = null; // seconds across the chart
  #range;
  #grid = '';
  #dirty = true;
  #pointers = new Map(); // id -> x
  #dragging = false;

  constructor(canvas, view) {
    super();
    this.#view = view;
    this.#range = view.initialRange;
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

  /** Size of a large grid square, as text. */
  get grid() { return this.#grid; }

  /** Call when a new stream starts, so its arrival delay is measured afresh. */
  restart() {
    this.#lag = null;
    this.live = true;
  }

  push(times, values) {
    const lag = now() - times.at(-1);
    this.#lag ??= lag;
    // Track the arrival times slowly so jitter doesn't make the scroll speed wobble.
    this.#lag += 0.05 * (lag - this.#lag);

    if (this.#count + values.length > this.#times.length) {
      const grow = (old, Type) => { const next = new Type(old.length * 2); next.set(old); return next; };
      this.#times = grow(this.#times, Float64Array);
      this.#values = grow(this.#values, Float32Array);
    }
    values.forEach((value, i) => {
      this.#times[this.#count] = times[i];
      this.#values[this.#count++] = value;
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
      this.#span = Math.min(this.#view.maxSpan, Math.max(this.#view.minSpan, this.#span * ratio));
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
    if (!this.#canvas.clientWidth) return; // its tab is hidden
    if (this.#live && this.#lag !== null) this.#right = now() - this.#lag - this.#view.delay;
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

    this.#span ??= this.#view.span(w);
    const right = this.#right;
    const left = right - this.#span;
    const first = Math.max(0, this.#indexAt(left) - 1);
    const end = this.#indexAt(right);
    this.#scale(first, end);

    const plot = h - AXIS_HEIGHT;
    const [low, high] = this.#range;
    const x = t => (t - left) / this.#span * w;
    const y = value => (high - value) / (high - low) * plot;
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
    const lines = (style, timeStep, valueStep) => {
      ctx.strokeStyle = color(style);
      ctx.beginPath();
      each(timeStep, left, right, t => { ctx.moveTo(x(t), 0); ctx.lineTo(x(t), plot); });
      each(valueStep, low, high, value => { ctx.moveTo(0, y(value)); ctx.lineTo(w, y(value)); });
      ctx.stroke();
    };
    const pixels = w / this.#span;
    const { timeGrid, valueGrid, unit, digits } = this.#view;
    const [minor, major] = timeGrid.find(([step]) => step * pixels >= 4) ?? timeGrid.at(-1);
    ctx.lineWidth = 1;
    lines('--grid-minor', minor, valueGrid[0]);
    lines('--grid-major', major, valueGrid[1]);

    const time = major < 60 ? `${major} s` : major < 3600 ? `${major / 60} min` : `${major / 3600} h`;
    const grid = `${time} × ${valueGrid[1]} ${unit}`;
    if (grid !== this.#grid) {
      this.#grid = grid;
      this.dispatchEvent(new Event('view'));
    }

    ctx.font = '12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    each(valueGrid[1], low, high, value => {
      if (y(value) < 9 || y(value) > plot - 9) return;
      const text = `${value.toFixed(digits)} ${unit}`;
      ctx.fillStyle = color('--surface');
      ctx.fillRect(4, y(value) - 9, ctx.measureText(text).width + 8, 18);
      ctx.fillStyle = color('--ink-2');
      ctx.fillText(text, 8, y(value));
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

  /** Draws the lowest and highest sample of each pixel column, so zooming out never hides a spike. */
  #drawTrace(ctx, first, end, secondsPerPixel, x, y) {
    const times = this.#times;
    const values = this.#values;
    const { maxGap } = this.#view;
    ctx.beginPath();
    let i = first;
    while (i < end) {
      const column = Math.floor(times[i] / secondsPerPixel);
      const broken = i === first || times[i] - times[i - 1] > maxGap;
      let min = i;
      let max = i;
      let j = i + 1;
      while (j < end && Math.floor(times[j] / secondsPerPixel) === column && times[j] - times[j - 1] <= maxGap) {
        if (values[j] < values[min]) min = j;
        if (values[j] > values[max]) max = j;
        j++;
      }
      const a = Math.min(min, max);
      const b = Math.max(min, max);
      if (broken) ctx.moveTo(x(times[a]), y(values[a]));
      else ctx.lineTo(x(times[a]), y(values[a]));
      if (b !== a) ctx.lineTo(x(times[b]), y(values[b]));
      i = j;
    }
    ctx.stroke();
  }

  #scale(first, end) {
    if (first >= end) return;
    let min = Infinity;
    let max = -Infinity;
    for (let i = first; i < end; i++) {
      min = Math.min(min, this.#values[i]);
      max = Math.max(max, this.#values[i]);
    }
    const target = this.#view.range(min, max);
    this.#range = this.#range.map((v, i) => {
      if (Math.abs(target[i] - v) < this.#view.settled) return target[i];
      this.#dirty = true;
      return v + (target[i] - v) * 0.1;
    });
  }
}
