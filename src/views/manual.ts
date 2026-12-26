import type { Chess, Move } from "chess.js";
import { Board, palette } from "../board.ts";
import { icon } from "../icons.ts";
import { play } from "../sound.ts";
import { newChess, parsePgn, playUci, resultOf } from "../lib/game.ts";
import { store } from "../lib/store.ts";
import type { GameRecord, Result } from "../lib/types.ts";
import { newId, openAnalysis, today } from "../open.ts";
import { Sheet } from "../sheet.ts";
import { h, type View } from "../ui.ts";

export function manualView(): View {
  let chess: Chess = newChess();
  const draft = store.draft();
  try {
    draft.forEach((uci) => playUci(chess, uci));
  } catch {
    chess = newChess();
  }
  let moves: Move[] = chess.history({ verbose: true });

  const sheet = new Sheet();
  const board = new Board({
    label: "Maçı girdiğin tahta",
    onMove: (uci) => {
      const move = playUci(chess, uci);
      changed();
      board.perform(move, { dropped: true });
    },
  });
  const white = h("input", { type: "text", maxLength: 40, placeholder: "İsteğe bağlı" });
  const black = h("input", { type: "text", maxLength: 40, placeholder: "İsteğe bağlı" });
  const result = h("select", null, h("option", { value: "*" }, "Belirtilmedi"), h("option", { value: "1-0" }, "Beyaz kazandı"), h("option", { value: "0-1" }, "Siyah kazandı"), h("option", { value: "1/2-1/2" }, "Berabere"));
  const undo = h("button", { type: "button", class: "button ghost", onclick: () => (chess.undo(), changed(), play("move")) }, "Geri al");
  const clear = h("button", { type: "button", class: "button ghost", onclick: () => ((chess = newChess()), changed(), board.intro()) }, "Sıfırla");
  const analyze = h("button", { type: "button", class: "button gold wide", onclick: finish }, "Analiz et");
  const status = h("p", { class: "turn", role: "status" });

  function changed(): void {
    moves = chess.history({ verbose: true });
    store.setDraft(moves.map((move) => move.lan));
    draw();
  }

  function draw(): void {
    const over = resultOf(chess);
    board.show({ fen: chess.fen(), lastMove: moves.at(-1), movable: over ? null : "turn" });
    sheet.update(moves, moves.length);
    undo.disabled = clear.disabled = analyze.disabled = !moves.length;
    if (over) result.value = over.result;
    board.mood(over ? palette.gold : chess.isCheck() ? palette.bad : palette.calm, over ? 1 : 0.65);
    status.textContent = over ? `Oyun bitti: ${over.reason}.` : `Sıra ${chess.turn() === "w" ? "Beyaz'da" : "Siyah'ta"}.`;
  }

  function open(record: GameRecord): void {
    store.saveGame(record);
    openAnalysis(record);
  }

  function finish(): void {
    open({
      id: newId(),
      source: "elle",
      moves: moves.map((move) => move.lan),
      white: { name: white.value.trim() || "Beyaz" },
      black: { name: black.value.trim() || "Siyah" },
      result: result.value as Result,
      date: today(),
    });
    store.setDraft([]);
  }

  const pgn = h("textarea", { id: "pgn", rows: 5, spellcheck: false, placeholder: "1. e4 e5 2. Nf3 Nc6 …" });
  const pgnError = h("p", { class: "status error", role: "alert" });
  const pgnForm = h(
    "form",
    {
      class: "pgn",
      onsubmit: (event: Event) => {
        event.preventDefault();
        try {
          open({ ...parsePgn(pgn.value), id: newId(), source: "pgn" });
        } catch (error) {
          pgnError.textContent = (error as Error).message;
        }
      },
    },
    h("label", { for: "pgn", class: "unseen" }, "PGN metni"),
    pgn,
    pgnError,
    h("button", { type: "submit", class: "button ghost" }, "PGN'i analiz et"),
  );

  const el = h(
    "div",
    { class: "arena" },
    h(
      "div",
      { class: "stage" },
      board.el,
      h("div", { class: "under" }, status, h("div", { class: "button-row" }, undo, clear, h("button", { type: "button", class: "step", "aria-label": "Tahtayı çevir", title: "Tahtayı çevir", onclick: () => board.flip() }, icon("flip")))),
    ),
    h(
      "div",
      { class: "panel" },
      h("div", { class: "panel-intro" }, h("h1", null, "Maçı tahtada yeniden oyna"), h("p", null, "İki tarafın hamlelerini de sırayla sen oynat, bitince analiz et.")),
      h("div", { class: "names" }, h("label", null, h("span", null, "Beyaz"), white), h("label", null, h("span", null, "Siyah"), black), h("label", null, h("span", null, "Sonuç"), result)),
      sheet.el,
      analyze,
      h("details", { class: "pgn-box" }, h("summary", null, "Hamlelerin yazılı hâli var, PGN yapıştıracağım"), pgnForm),
    ),
  );
  draw();
  return { el, title: "Elle gir", entered: () => moves.length === 0 && board.intro(true), destroy: () => board.destroy() };
}
