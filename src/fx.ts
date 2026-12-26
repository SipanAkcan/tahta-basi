/** Tahtanın üstünde duran saydam tuval: halka, parçacık ve konfeti. Boşta hiç çizim yapmaz. */

export const calm = matchMedia("(prefers-reduced-motion: reduce)");

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  spin: number;
  age: number;
  life: number;
  gravity: number;
  color: string;
  square: boolean;
}

interface Ring {
  x: number;
  y: number;
  from: number;
  to: number;
  width: number;
  age: number;
  life: number;
  color: string;
}

/** Tuval, taşan efektler için tahtadan her yönde bu oranda büyüktür. */
const overflow = 0.25;

export class Fx {
  readonly canvas = document.createElement("canvas");
  private readonly host: HTMLElement;
  private readonly brush: CanvasRenderingContext2D;
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private last = 0;
  private frame = 0;

  constructor(host: HTMLElement) {
    this.host = host;
    this.canvas.className = "fx";
    this.canvas.setAttribute("aria-hidden", "true");
    this.brush = this.canvas.getContext("2d")!;
    host.append(this.canvas);
  }

  /** x ve y tahtanın sol üstünden kare cinsinden (0-8). */
  ring(x: number, y: number, color: string, { from = 0.2, to = 0.95, width = 0.09, life = 0.5, delay = 0 } = {}): void {
    if (calm.matches) return;
    this.rings.push({ x, y, from, to, width, life, color, age: -delay });
    this.wake();
  }

  burst(x: number, y: number, colors: string[], count: number, { speed = 5, life = 0.7, gravity = 9, size = 0.13, delay = 0 } = {}): void {
    if (calm.matches) return;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const pace = speed * (0.25 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * pace,
        vy: Math.sin(angle) * pace - speed * 0.25,
        size: size * (0.4 + Math.random() * 0.8),
        spin: (Math.random() - 0.5) * 12,
        age: -delay,
        life: life * (0.6 + Math.random() * 0.6),
        gravity,
        color: colors[i % colors.length]!,
        square: i % 3 !== 0,
      });
    }
    this.wake();
  }

  confetti(colors: string[]): void {
    for (const x of [1.5, 6.5]) this.burst(x, 7.8, colors, 18, { speed: 11, life: 1.5, gravity: 10, size: 0.13 });
  }

  /** Süren efektleri siler; sıradaki kare tuvali temizleyip durur. */
  clear(): void {
    this.particles = [];
    this.rings = [];
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.clear();
  }

  private wake(): void {
    if (this.frame) return;
    const box = this.host.clientWidth * (1 + overflow * 2);
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = this.canvas.height = Math.round(box * ratio);
    this.last = performance.now();
    this.frame = requestAnimationFrame((now) => this.draw(now));
  }

  private draw(now: number): void {
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    const { brush, canvas } = this;
    const cell = canvas.width / (8 * (1 + overflow * 2));
    const origin = canvas.width * (overflow / (1 + overflow * 2));
    brush.setTransform(1, 0, 0, 1, 0, 0);
    brush.clearRect(0, 0, canvas.width, canvas.height);
    brush.setTransform(cell, 0, 0, cell, origin, origin);

    this.rings = this.rings.filter((ring) => (ring.age += dt) < ring.life);
    for (const ring of this.rings) {
      if (ring.age < 0) continue;
      const t = ring.age / ring.life;
      const eased = 1 - (1 - t) ** 3;
      brush.globalAlpha = 1 - t;
      brush.strokeStyle = ring.color;
      brush.lineWidth = ring.width * (1 - t * 0.7);
      brush.beginPath();
      brush.arc(ring.x, ring.y, ring.from + (ring.to - ring.from) * eased, 0, Math.PI * 2);
      brush.stroke();
    }

    this.particles = this.particles.filter((dot) => (dot.age += dt) < dot.life);
    for (const dot of this.particles) {
      if (dot.age < 0) continue;
      dot.vy += dot.gravity * dt;
      dot.vx *= 1 - 1.6 * dt;
      dot.x += dot.vx * dt;
      dot.y += dot.vy * dt;
      const left = 1 - dot.age / dot.life;
      brush.globalAlpha = Math.min(1, left * 2);
      brush.fillStyle = dot.color;
      if (dot.square) {
        brush.save();
        brush.translate(dot.x, dot.y);
        brush.rotate(dot.spin * dot.age);
        brush.fillRect(-dot.size / 2, -dot.size / 3, dot.size, dot.size * 0.66);
        brush.restore();
      } else {
        brush.beginPath();
        brush.arc(dot.x, dot.y, (dot.size / 2) * (0.4 + left * 0.6), 0, Math.PI * 2);
        brush.fill();
      }
    }

    if (this.rings.length || this.particles.length) this.frame = requestAnimationFrame((next) => this.draw(next));
    else {
      this.frame = 0;
      brush.setTransform(1, 0, 0, 1, 0, 0);
      brush.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
}
