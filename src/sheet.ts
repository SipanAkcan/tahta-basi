import type { Move } from "chess.js";
import { calm } from "./fx.ts";
import { grades, type Grade, type MoveReview } from "./lib/analysis.ts";
import { figurine } from "./lib/game.ts";
import { fill, h } from "./ui.ts";

export function gradeMark(grade: Grade): HTMLElement | null {
  const { mark, color, label } = grades[grade];
  return mark ? h("span", { class: "mark", style: `--tint:${color}`, title: label, "aria-label": label }, mark) : null;
}

/** Hamle listesi: numara, Beyaz, Siyah. */
export class Sheet {
  readonly el = h("div", { class: "sheet" });
  private readonly body = h("div", { class: "sheet-body", tabindex: "0", role: "group", "aria-label": "Hamleler" });
  private cells: HTMLElement[] = [];
  private readonly onSelect?: (ply: number) => void;

  constructor(onSelect?: (ply: number) => void) {
    this.onSelect = onSelect;
    this.el.append(this.body);
  }

  update(moves: Move[], current: number, reviews: (MoveReview | undefined)[] = []): void {
    this.cells = [];
    const rows: HTMLElement[] = [];
    let row: HTMLElement | null = null;
    moves.forEach((move, i) => {
      if (move.color === "w" || !row) {
        row = h("div", { class: "sheet-row" }, h("span", { class: "no" }, move.before.split(" ")[5]));
        if (move.color === "b") row.append(h("span", { class: "gap" }, "…"));
        rows.push(row);
      }
      const review = reviews[i];
      const content = [h("span", { class: "san" }, figurine(move.san)), review && gradeMark(review.grade)];
      const marked = review && grades[review.grade].tone !== "plain" && review.grade !== "eniyi";
      const props = { class: `cell${marked ? " marked" : ""}`, style: marked ? `--tint:${grades[review.grade].color}` : "" };
      const cell = this.onSelect
        ? h("button", { ...props, type: "button", onclick: () => this.onSelect!(i + 1) }, content)
        : h("span", props, content);
      this.cells.push(cell);
      row.append(cell);
    });
    fill(this.body, rows.length ? rows : h("p", { class: "sheet-empty" }, "Hamleler burada sıralanacak."));
    this.select(current);
  }

  select(ply: number): void {
    this.cells.forEach((cell, i) => {
      cell.classList.toggle("now", i === ply - 1);
      if (i === ply - 1) cell.setAttribute("aria-current", "true");
      else cell.removeAttribute("aria-current");
    });
    const cell = this.cells[ply - 1];
    if (!cell) return void (this.body.scrollTop = 0);
    // Yalnızca kâğıdın içini kaydır; sayfa yerinden oynamasın.
    const top = cell.offsetTop - this.body.offsetTop;
    if (top < this.body.scrollTop + 32 || top > this.body.scrollTop + this.body.clientHeight - 64) {
      this.body.scrollTo({ top: top - this.body.clientHeight / 2, behavior: calm.matches ? "auto" : "smooth" });
    }
  }
}
