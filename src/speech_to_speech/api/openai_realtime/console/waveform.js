// @ts-check
// Scrolling conversation waveform: one column every TICK_MS, newest on the right.
// The user's voice is drawn in the user colour, the agent's in the agent colour.

export const TICK_MS = 70;
const BAR = 2.5;
const GAP = 2.5;

export class Waveform {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas is not available");
    this.ctx = ctx;
    /** @type {{ user: number, agent: number }[]} */
    this.columns = [];
    this.capacity = 0;
    this.colors = { user: "#ffb35c", agent: "#5eead4", idle: "#303846" };
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  readColors() {
    const style = getComputedStyle(document.documentElement);
    this.colors = {
      user: style.getPropertyValue("--user").trim(),
      agent: style.getPropertyValue("--agent").trim(),
      idle: style.getPropertyValue("--border-strong").trim(),
    };
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = width;
    this.height = height;
    this.capacity = Math.ceil(width / (BAR + GAP)) + 1;
    this.readColors();
    this.draw();
  }

  /** @param {number} user @param {number} agent */
  push(user, agent) {
    this.columns.push({ user, agent });
    if (this.columns.length > this.capacity) this.columns.splice(0, this.columns.length - this.capacity);
  }

  clear() {
    this.columns = [];
    this.draw();
  }

  draw() {
    const { ctx, columns } = this;
    const width = this.width || 0;
    const height = this.height || 0;
    ctx.clearRect(0, 0, width, height);
    const mid = height / 2;
    const maxHalf = height * 0.38;
    const step = BAR + GAP;
    const count = columns.length;
    for (let i = 0; i < count; i++) {
      const column = columns[i];
      const x = width - (count - i) * step;
      if (x + BAR < 0) continue;
      // Older columns fade toward the left edge.
      ctx.globalAlpha = 0.18 + 0.82 * Math.min(1, (x + step * 6) / Math.max(1, width * 0.55));
      const level = Math.max(column.user, column.agent);
      if (level < 0.015) {
        ctx.fillStyle = this.colors.idle;
        roundRect(ctx, x, mid - 1.5, BAR, 3);
        continue;
      }
      if (column.user > 0.015) {
        const half = Math.max(1.5, column.user * maxHalf);
        ctx.fillStyle = this.colors.user;
        roundRect(ctx, x, mid - half, BAR, half * 2);
      }
      if (column.agent > 0.015) {
        const half = Math.max(1.5, column.agent * maxHalf);
        ctx.fillStyle = this.colors.agent;
        roundRect(ctx, x, mid - half, BAR, half * 2);
      }
    }
    ctx.globalAlpha = 1;
  }
}

/** @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y @param {number} w @param {number} h */
function roundRect(ctx, x, y, w, h) {
  const r = Math.min(w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
