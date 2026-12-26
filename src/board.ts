import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Dests, Key, PieceNode } from "@lichess-org/chessground/types";
import { Chess, type Move, type Square } from "chess.js";
import { calm, Fx } from "./fx.ts";
import { grades, type Grade } from "./lib/analysis.ts";
import type { Side } from "./lib/types.ts";
import { play } from "./sound.ts";
import { h } from "./ui.ts";

const color = (side: Side) => (side === "w" ? "white" : "black");
const brush = (key: string, value: string, opacity = 0.88, lineWidth = 12) => ({ key, color: value, opacity, lineWidth });

export const palette = {
  calm: "#5f82ff",
  think: "#a06bff",
  good: "#34d9a8",
  bad: "#ff5a6e",
  gold: "#ffc24b",
  light: "#eef2ff",
  dark: "#3a4680",
};

/** chessground taşı yumuşak kaydırırken ses ve efekt, taş yerine varınca gelsin. */
const glide = 200;
/** Taşların ağırlığı; konma sesini kalınlaştırır. */
const heft = { p: 0, n: 0.35, b: 0.4, r: 0.6, q: 0.85, k: 1 };

export interface BoardPosition {
  fen: string;
  lastMove?: Pick<Move, "from" | "to">;
  /** Hangi taraf taş oynatabilir? "turn" sırası gelen taraf demektir. */
  movable?: Side | "turn" | null;
  arrows?: { uci: string; tone: "good" | "bad" }[];
  badge?: { square: string; grade: Grade };
}

export class Board {
  readonly el = h("div", { class: "board" });
  private readonly felt = h("div", { class: "felt" });
  private readonly surface = h("div", { class: "surface" });
  private readonly fx: Fx;
  private readonly api: Api;
  private position: BoardPosition = { fen: new Chess().fen() };
  private chess = new Chess();
  private readonly onMove: (uci: string) => void;
  private readonly resize: ResizeObserver;

  private performedAt = 0;
  private pending = 0;
  private fallen: Animation | undefined;

  constructor(options: { orientation?: Side; label?: string; tilted?: boolean; onMove?: (uci: string) => void }) {
    this.onMove = options.onMove ?? (() => {});
    this.felt.append(this.surface);
    this.fx = new Fx(this.felt);
    this.el.append(h("div", { class: "aura" }), this.felt);
    this.el.setAttribute("role", "group");
    this.el.setAttribute("aria-label", options.label ?? "Satranç tahtası");
    this.api = Chessground(this.surface, {
      orientation: color(options.orientation ?? "w"),
      coordinates: true,
      animation: { enabled: !calm.matches, duration: glide },
      movable: { free: false, showDests: true, events: { after: (from, to) => this.moved(from, to) } },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      drawable: {
        enabled: true,
        brushes: {
          good: brush("g", palette.good),
          bad: brush("b", palette.bad),
          green: brush("dg", palette.gold, 0.8),
          red: brush("dr", palette.bad, 0.8),
          blue: brush("db", palette.calm, 0.8),
          yellow: brush("dy", palette.gold, 0.8),
        },
      },
    });
    if (options.tilted) {
      // 3B eğimde ekrandaki kutu tahtanın gerçek ölçüsünden büyük çıkar ve taşlar karelerden kayar.
      const squares = this.surface.querySelector<HTMLElement>("cg-board")!;
      squares.getBoundingClientRect = () => new DOMRect(0, 0, squares.offsetWidth, squares.offsetHeight);
    }
    // Oklar kare ölçüsüyle çizilir; tahta ekrana girip ölçü alana kadar bekletilir.
    this.resize = new ResizeObserver(() => this.drawShapes());
    this.resize.observe(this.surface);
  }

  show(position: BoardPosition): void {
    this.closePromotion();
    this.settle();
    this.position = position;
    this.chess = new Chess(position.fen);
    const turn = this.chess.turn();
    const mover = position.movable === "turn" ? turn : position.movable;
    this.api.set({
      fen: position.fen,
      turnColor: color(turn),
      lastMove: position.lastMove ? [position.lastMove.from as Key, position.lastMove.to as Key] : [],
      check: this.chess.isCheck() ? color(turn) : false,
      movable: { color: mover ? color(mover) : undefined, dests: mover === turn ? this.destinations() : new Map() },
      drawable: { shapes: [] },
    });
    // Boş dizi chessground'un önceki vurguyu silmesi için ayrıca atanmalı.
    if (!position.lastMove) this.api.state.lastMove = undefined;
    this.drawShapes();
  }

  // --- Işık, ses, efekt ----------------------------------------------------

  /** Tahtanın altından vuran ışık. */
  mood(value: string, power = 0.6, pulsing = false): void {
    this.el.style.setProperty("--aura", value);
    this.el.style.setProperty("--aura-power", String(power));
    this.el.classList.toggle("pulsing", pulsing);
  }

  /** Oynanan hamlenin sesi ve efekti. `dropped`: taşı kullanıcı kendi bıraktı, kayma animasyonu yok. */
  perform(move: Move, { grade, silent = false, dropped = false }: { grade?: Grade; silent?: boolean; dropped?: boolean } = {}): void {
    // Ok tuşu basılı tutulduğunda efektler ve sesler üst üste binmesin.
    const now = performance.now();
    const rushed = now - this.performedAt < 180;
    this.performedAt = now;
    if (rushed) {
      this.fx.clear();
      if (!silent) play("tick");
      return;
    }

    const delay = dropped || calm.matches ? 0 : (glide * 0.75) / 1000;
    const [x, y] = this.center(move.to);
    const touch = { heft: heft[move.promotion ?? move.piece], x: x / 8, y: y / 8 };
    const mate = move.san.endsWith("#");
    const check = mate || move.san.endsWith("+");
    const sound = (name: Parameters<typeof play>[0]) => silent || play(name, delay, touch);

    sound(move.promotion ? "promote" : check ? "check" : move.captured ? "capture" : move.san.startsWith("O-O") ? "castle" : "move");
    // Efekt yalnızca olağan dışı anlarda: sıradan hamlede taşın kendi hareketi yeter.
    if (move.captured) this.fx.burst(x, y, move.color === "w" ? [palette.dark, "#7f8fd6"] : [palette.light, "#c4d0f5"], 7, { delay, speed: 2.4, gravity: 4, life: 0.4, size: 0.08 });
    if (check) {
      const [kx, ky] = this.center(this.kingSquare(move.after));
      this.fx.ring(kx, ky, palette.bad, { delay, to: mate ? 1.3 : 0.9, width: 0.06, life: mate ? 0.8 : 0.5 });
      if (mate) this.pending = window.setTimeout(() => this.topple(move.color === "w" ? "b" : "w"), delay * 1000 + 200);
    }
    if (grade) this.reactTo(grade, x, y, delay + 0.16, silent);
  }

  private reactTo(grade: Grade, x: number, y: number, delay: number, silent: boolean): void {
    const cue = ({ dahiyane: "brilliant", harika: "great", hata: "mistake", kacan: "mistake", vahim: "blunder" } as const)[grade as "dahiyane"];
    if (cue && !silent) play(cue, delay);
    if (grade !== "dahiyane" && grade !== "harika") return;
    const { color: tint } = grades[grade];
    this.fx.ring(x, y, tint, { delay, to: 1.2, width: 0.06, life: 0.7 });
    if (grade === "dahiyane") this.fx.burst(x, y, [tint, "#ffffff"], 12, { delay, speed: 3.2, gravity: 0.5, life: 0.7, size: 0.07 });
  }

  /** Taşlar tahtaya sırayla iner. */
  intro(silent = false): void {
    if (!silent) play("start");
    if (calm.matches) return;
    for (const piece of this.surface.querySelectorAll<PieceNode>("cg-board piece")) {
      const [x, y] = this.center(piece.cgKey);
      const delay = Math.min(y, 8 - y) * 30 + x * 8;
      piece.animate([{ transform: "translateY(-14%)" }, { transform: "translateY(0)" }], { duration: 260, delay, easing: "ease-out", fill: "backwards", composite: "add" });
      piece.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay, fill: "backwards" });
    }
  }

  celebrate(): void {
    this.fx.confetti([palette.gold, "#ffffff", palette.good]);
  }

  /** Konum değişince bekleyen animasyon iptal olur, devrilmiş şah doğrulur. */
  private settle(): void {
    clearTimeout(this.pending);
    this.fallen?.cancel();
    this.fallen = undefined;
  }

  private topple(side: Side): void {
    if (calm.matches) return;
    const king = this.surface.querySelector<HTMLElement>(`cg-board piece.king.${color(side)}`);
    this.fallen = king?.animate(
      [{ transform: "rotate(0)" }, { transform: "translate(12%, 10%) rotate(80deg)" }],
      { duration: 700, easing: "cubic-bezier(.6,0,.4,1)", fill: "forwards", composite: "add" },
    );
  }

  /** Kare merkezinin, görünen yöne göre sol üstten uzaklığı. */
  private center(square: string): [number, number] {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    return this.orientation === "w" ? [file + 0.5, 7.5 - rank] : [7.5 - file, rank + 0.5];
  }

  private kingSquare(fen: string): string {
    const chess = new Chess(fen);
    return chess.findPiece({ type: "k", color: chess.turn() })[0]!;
  }

  // --- Yön ve kapanış ------------------------------------------------------

  flip(): void {
    this.api.toggleOrientation();
    this.show(this.position);
  }

  get orientation(): Side {
    return this.api.state.orientation === "white" ? "w" : "b";
  }

  setOrientation(side: Side): void {
    if (this.orientation !== side) this.flip();
  }

  destroy(): void {
    this.resize.disconnect();
    this.fx.destroy();
    this.api.destroy();
  }

  private drawShapes(): void {
    if (this.surface.clientWidth > 0) this.api.setAutoShapes(this.shapes());
  }

  private shapes(): DrawShape[] {
    const { arrows = [], badge } = this.position;
    const shapes: DrawShape[] = arrows.map(({ uci, tone }) => ({ orig: uci.slice(0, 2) as Key, dest: uci.slice(2, 4) as Key, brush: tone }));
    if (badge && grades[badge.grade].mark) shapes.push({ orig: badge.square as Key, customSvg: { html: badgeSvg(badge.grade) } });
    return shapes;
  }

  private destinations(): Dests {
    const dests: Dests = new Map();
    for (const { from, to } of this.chess.moves({ verbose: true })) {
      const list = dests.get(from as Key);
      if (list) list.push(to as Key);
      else dests.set(from as Key, [to as Key]);
    }
    return dests;
  }

  private moved(from: string, to: string): void {
    const piece = this.chess.get(from as Square);
    if (piece?.type === "p" && (to[1] === "8" || to[1] === "1")) this.askPromotion(from, to, piece.color);
    else this.onMove(from + to);
  }

  private askPromotion(from: string, to: string, side: Side): void {
    const [x, y] = this.center(to);
    const fromTop = y < 4;
    const roles = [["q", "queen", "Vezir"], ["n", "knight", "At"], ["r", "rook", "Kale"], ["b", "bishop", "Fil"]] as const;
    const buttons = roles.map(([letter, role, name]) =>
      h("button", { type: "button", "aria-label": name, onclick: () => (this.closePromotion(), this.onMove(from + to + letter)) }, h("span", { class: `man ${color(side)} ${role}` })),
    );
    const cancel = () => this.show(this.position);
    const dialog = h(
      "div",
      { class: "promotion", onclick: (event: Event) => event.target === dialog && cancel(), onkeydown: (event: KeyboardEvent) => event.key === "Escape" && cancel() },
      h("div", { class: "promotion-list", role: "group", "aria-label": "Terfi taşı", style: `left:${(x - 0.5) * 12.5}%;${fromTop ? "top:0" : "bottom:0"}` }, fromTop ? buttons : [...buttons].reverse()),
    );
    this.felt.append(dialog);
    buttons[0]!.focus();
  }

  private closePromotion(): void {
    this.felt.querySelector(".promotion")?.remove();
  }
}

function badgeSvg(grade: Grade): string {
  const { mark, color: tint } = grades[grade];
  return `<g class="badge-pop"><circle cx="85" cy="15" r="23" fill="${tint}" stroke="#0d1122" stroke-width="4"/><text x="85" y="16" text-anchor="middle" dominant-baseline="central" font-family="Onest Variable, sans-serif" font-weight="900" font-size="27" fill="#0d1122">${mark}</text></g>`;
}

const pieceRoles: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/** Listeler için etkileşimsiz küçük diyagram. */
export function miniBoard(fen: string, side: Side): HTMLElement {
  const board = h("div", { class: "mini", "aria-hidden": "true" });
  fen.split(" ")[0]!.split("/").forEach((row, y) => {
    let x = 0;
    for (const char of row) {
      if (/\d/.test(char)) {
        x += Number(char);
        continue;
      }
      const [left, top] = side === "w" ? [x, y] : [7 - x, 7 - y];
      const tone = char === char.toUpperCase() ? "white" : "black";
      board.append(h("span", { class: `man ${tone} ${pieceRoles[char.toLowerCase()]}`, style: `left:${left * 12.5}%;top:${top * 12.5}%` }));
      x++;
    }
  });
  return board;
}
