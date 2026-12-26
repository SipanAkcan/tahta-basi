import type { Move } from "chess.js";
import { formatScore, grades, winChance, type MoveReview } from "./lib/analysis.ts";
import { numbered } from "./lib/game.ts";
import type { PositionEval } from "./lib/types.ts";
import { fill, h } from "./ui.ts";

const svgNs = "http://www.w3.org/2000/svg";

/** Kazanma şansı grafiği: açık alan Beyaz'ın payı. Üzerine gelince değeri gösterir, tıklayınca o hamleye gider. */
export class Graph {
  readonly el: HTMLElement;
  private readonly plot = h("div", { class: "plot" });
  private readonly svg = document.createElementNS(svgNs, "svg");
  private readonly dots = h("div", { class: "dots" });
  private readonly now = h("div", { class: "now-line" });
  private readonly hair = h("div", { class: "hair", hidden: true });
  private readonly tip = h("div", { class: "tip", hidden: true });
  private evals: (PositionEval | undefined)[] = [];
  private reviews: MoveReview[] = [];
  private readonly moves: Move[];

  constructor(moves: Move[], onSelect: (ply: number) => void) {
    this.moves = moves;
    this.svg.setAttribute("viewBox", `0 0 ${Math.max(1, moves.length)} 100`);
    this.svg.setAttribute("preserveAspectRatio", "none");
    this.plot.append(this.svg, h("div", { class: "mid" }), this.now, this.hair, this.dots, this.tip);
    this.plot.title = "Açık alan Beyaz'ın kazanma şansı. Tıklayınca o hamleye gidersin.";
    this.el = h("figure", { class: "graph" }, this.plot, h("figcaption", { class: "unseen" }, "Hamle hamle Beyaz'ın kazanma şansı. Aynı değerler hamle listesinden de görülebilir."));

    const plyAt = (event: PointerEvent) => {
      const box = this.plot.getBoundingClientRect();
      return Math.max(0, Math.min(moves.length, Math.round(((event.clientX - box.left) / box.width) * moves.length)));
    };
    this.plot.addEventListener("pointermove", (event) => this.hover(plyAt(event)));
    this.plot.addEventListener("pointerleave", () => (this.hair.hidden = this.tip.hidden = true));
    this.plot.addEventListener("click", (event) => onSelect(plyAt(event as PointerEvent)));
  }

  update(evals: (PositionEval | undefined)[], reviews: MoveReview[] = []): void {
    this.evals = evals;
    this.reviews = reviews;
    const heights = evals.map((item) => (item ? 100 - winChance(item.lines[0]!) : null));
    this.svg.replaceChildren();
    for (let start = 0; start < heights.length; start++) {
      if (heights[start] === null) continue;
      let end = start;
      while (end + 1 < heights.length && heights[end + 1] !== null) end++;
      const points = heights.slice(start, end + 1).map((y, i) => `L${start + i} ${y!.toFixed(2)}`);
      const path = document.createElementNS(svgNs, "path");
      path.setAttribute("d", `M${start} 100 ${points.join(" ")} L${end} 100Z`);
      this.svg.append(path);
      start = end;
    }
    fill(
      this.dots,
      reviews
        .filter((review) => grades[review.grade].weight >= 2 && heights[review.ply] !== null)
        .map((review) => h("span", { class: "dot", style: `--tint:${grades[review.grade].color};left:${this.x(review.ply)}%;top:${heights[review.ply]}%` })),
    );
  }

  /** Rapor hazır olunca grafiği soldan sağa açar. */
  reveal(): void {
    this.el.classList.remove("reveal");
    void this.el.offsetWidth;
    this.el.classList.add("reveal");
  }

  set scanning(on: boolean) {
    this.el.classList.toggle("scanning", on);
  }

  select(ply: number): void {
    this.now.style.left = `${this.x(ply)}%`;
  }

  private x(ply: number): number {
    return (ply / Math.max(1, this.moves.length)) * 100;
  }

  private hover(ply: number): void {
    const item = this.evals[ply];
    this.hair.hidden = this.tip.hidden = !item;
    if (!item) return;
    const move = this.moves[ply - 1];
    const review = this.reviews[ply - 1];
    this.hair.style.left = `${this.x(ply)}%`;
    this.tip.style.left = `${Math.max(12, Math.min(88, this.x(ply)))}%`;
    fill(
      this.tip,
      h("strong", null, formatScore(item.lines[0]!)),
      h("span", null, move ? numbered(move) : "Başlangıç"),
      review && h("span", null, grades[review.grade].label),
    );
  }
}
