import type { Chess } from "chess.js";
import { Board, palette } from "../board.ts";
import { icon } from "../icons.ts";
import { play } from "../sound.ts";
import { canUseFullEngine, mainEngine, prefersFullEngine, upgradeMainEngine, watchMainEngine, type MainEngineState } from "../lib/engine.ts";
import { newChess, playUci, resultOf } from "../lib/game.ts";
import { store, type PlayState } from "../lib/store.ts";
import type { GameRecord, Result, Side } from "../lib/types.ts";
import { newId, openAnalysis, today } from "../open.ts";
import { Sheet } from "../sheet.ts";
import { choices, fill, h, type View } from "../ui.ts";

export function playView(): View {
  const settings = store.playSettings();
  let full = settings.full ?? prefersFullEngine;
  let game: PlayState | null = store.play();
  let chess: Chess = newChess();
  let finished: GameRecord | null = null;
  let thinking = false;
  let turnTicket = 0;
  let engineInfo: MainEngineState | null = null;

  const sheet = new Sheet();
  const panel = h("div", { class: "panel" });
  const orb = h("div", { class: "orb", "aria-hidden": "true" }, h("span", { class: "man black knight" }));
  const engineLine = h("p", { class: "engine-line", role: "status" });
  const status = h("p", { class: "turn", role: "status" });
  const board = new Board({
    label: "Bota karşı oyun tahtası",
    onMove: (uci) => {
      const move = playUci(chess, uci);
      // Önce konum çizilir: çizim, süren animasyonları (devrilen şah gibi) sıfırlar.
      advance();
      board.perform(move, { dropped: true });
    },
  });

  if (game) {
    try {
      game.moves.forEach((uci) => playUci(chess, uci));
    } catch {
      game = null;
      chess = newChess();
      store.setPlay(null);
    }
  }

  const unwatch = watchMainEngine((state) => {
    engineInfo = state;
    drawEngine();
  });
  void mainEngine().catch(() => (engineLine.textContent = "Motor başlatılamadı. Sayfayı yenile ya da güncel bir tarayıcı kullan."));

  function drawEngine(): void {
    if (!engineInfo) return;
    const { kind, threads, download, error } = engineInfo;
    const name = kind === "tam" ? "Tam motor" : kind === "hafif" ? "Hafif motor" : "Motor hazırlanıyor";
    const parts = [kind ? `${name} çalışıyor, ${threads} çekirdek.` : `${name}…`];
    if (download !== null) parts.push(`Tam motor iniyor: yüzde ${Math.floor(download * 100)}. İnince kendiliğinden devreye girer.`);
    if (error) parts.push(error);
    engineLine.textContent = parts.join(" ");
  }

  function start(): void {
    const chosen = settings.side === "rastgele" ? (Math.random() < 0.5 ? "w" : "b") : settings.side;
    store.setPlaySettings({ ...settings, full });
    chess = newChess();
    finished = null;
    game = { id: newId(), moves: [], side: chosen, seconds: settings.seconds };
    store.setPlay(game);
    void mainEngine().then((engine) => engine.newGame());
    if (full) void upgradeMainEngine();
    board.setOrientation(chosen);
    drawPanel();
    draw();
    board.intro();
    // Bot, taşlar yerine oturmadan hamle yapmasın.
    const ticket = ++turnTicket;
    setTimeout(() => ticket === turnTicket && advance(), 1100);
  }

  function advance(): void {
    if (!game) return;
    game.moves = chess.history({ verbose: true }).map((move) => move.lan);
    store.setPlay(game);
    const over = resultOf(chess);
    if (over) return finish(over.result, over.reason);
    draw();
    if (chess.turn() !== game.side) void botMove();
  }

  async function botMove(): Promise<void> {
    if (!game) return;
    const ticket = ++turnTicket;
    thinking = true;
    draw();
    try {
      const engine = await mainEngine();
      const result = await engine.search({ moves: game.moves, turn: chess.turn(), movetime: game.seconds * 1000 });
      if (ticket !== turnTicket || !result) return;
      thinking = false;
      const move = playUci(chess, result.bestmove);
      advance();
      board.perform(move);
    } catch {
      if (ticket !== turnTicket) return;
      thinking = false;
      draw();
      fill(status, "Motor yanıt vermedi. ", h("button", { type: "button", class: "button ghost", onclick: () => void botMove() }, "Yeniden dene"));
    }
  }

  function finish(result: Result, reason: string): void {
    if (!game) return;
    turnTicket++;
    thinking = false;
    const you = { name: "Sen" };
    const bot = { name: "Stockfish 19" };
    finished = {
      id: game.id,
      source: "bot",
      moves: game.moves,
      white: game.side === "w" ? you : bot,
      black: game.side === "w" ? bot : you,
      result,
      userSide: game.side,
      date: today(),
      ending: reason,
    };
    if (game.moves.length) store.saveGame(finished);
    store.setPlay(null);
    drawPanel();
    draw();
    const won = result !== "1/2-1/2" && (result === "1-0") === (game.side === "w");
    play(result === "1/2-1/2" ? "draw" : won ? "win" : "lose", 0.75);
    if (won) board.celebrate();
  }

  const over = () => finished !== null;

  function draw(): void {
    const moves = chess.history({ verbose: true });
    const yourTurn = !!game && !over() && chess.turn() === game.side && !thinking;
    board.show({ fen: chess.fen(), lastMove: moves.at(-1), movable: yourTurn ? game!.side : null });
    sheet.update(moves, moves.length);
    if (finished && game) {
      const outcome = finished.result === "1/2-1/2" ? "Berabere" : (finished.result === "1-0") === (game.side === "w") ? "Kazandın" : "Kaybettin";
      status.textContent = `${outcome}. ${finished.ending}.`;
    } else if (game) status.textContent = thinking ? "Düşünüyor…" : yourTurn ? (chess.isCheck() ? "Şah! Sıra sende." : "Sıra sende.") : "";
    else status.textContent = "";

    // Işık yalnızca sırayı ve sonucu anlatır; motorun değerlendirmesini ele vermez.
    orb.classList.toggle("busy", thinking);
    if (finished && game) {
      const drawn = finished.result === "1/2-1/2";
      const won = (finished.result === "1-0") === (game.side === "w");
      board.mood(drawn ? palette.gold : won ? palette.good : palette.bad, 1);
    } else if (thinking) board.mood(palette.think, 0.9, true);
    else if (game && chess.isCheck()) board.mood(palette.bad, 1);
    else board.mood(palette.calm, 0.7);
  }

  const botCard = () => h("div", { class: "with-orb" }, orb, h("div", null, h("strong", null, "Stockfish 19"), status));

  function drawPanel(): void {
    if (!game || finished) {
      const setup = [
        choices("Rengin", [{ value: "w", label: "Beyaz" }, { value: "b", label: "Siyah" }, { value: "rastgele", label: "Rastgele" }], settings.side, (value) => (settings.side = value as Side | "rastgele")),
        choices("Botun hamle başına süresi", [{ value: 1, label: "1 sn" }, { value: 3, label: "3 sn" }, { value: 10, label: "10 sn" }], settings.seconds, (value) => (settings.seconds = value)),
        canUseFullEngine &&
          h(
            "label",
            { class: "check" },
            h("input", { type: "checkbox", checked: full, onchange: (event: Event) => (full = (event.target as HTMLInputElement).checked) }),
            h("span", null, "Tam motoru kullan", h("small", null, `İlk seferde ${Math.round(__FULL_ENGINE_BYTES__ / 1e6)} MB iner. İnene kadar bot hafif motorla oynar; o da her insandan güçlü.`)),
          ),
        h("button", { type: "button", class: `button wide ${finished ? "ghost" : "gold"}`, onclick: start }, finished ? "Yeni oyun başlat" : "Oyunu başlat"),
      ];
      fill(
        panel,
        finished
          ? [
              botCard(),
              finished.moves.length > 1 && h("button", { type: "button", class: "button gold wide", onclick: () => openAnalysis(finished!) }, "Bu maçı analiz et"),
              sheet.el,
              h("div", { class: "setup" }, setup),
            ]
          : [h("div", { class: "panel-intro with-orb" }, orb, h("div", null, h("h1", null, "Stockfish 19'a karşı oyna"), h("p", null, "Güç sınırı yok, geri alma yok. Bulabildiği en iyi hamleyi oynar."))), h("div", { class: "setup" }, setup)],
        engineLine,
      );
      return;
    }
    const resign = h("button", {
      type: "button",
      class: "button ghost",
      onclick: () => {
        if (resign.dataset.sure) return finish(game!.side === "w" ? "0-1" : "1-0", "Terk ettin");
        resign.dataset.sure = "1";
        resign.textContent = "Emin misin? Terk et";
        setTimeout(() => {
          delete resign.dataset.sure;
          resign.textContent = "Terk et";
        }, 3000);
      },
    }, "Terk et");
    fill(panel, botCard(), sheet.el, h("div", { class: "button-row" }, resign, h("button", { type: "button", class: "step", "aria-label": "Tahtayı çevir", title: "Tahtayı çevir", onclick: () => board.flip() }, icon("flip"))), engineLine);
  }

  drawPanel();
  if (game) {
    board.setOrientation(game.side);
    if (full) void upgradeMainEngine();
    advance();
  } else draw();

  const el = h("div", { class: "arena" }, h("div", { class: "stage" }, board.el), panel);
  return {
    el,
    title: "Bota karşı",
    entered: () => {
      if (!game) board.intro(true);
    },
    destroy: () => {
      turnTicket++;
      unwatch();
      board.destroy();
      void mainEngine().then((engine) => engine.stop());
    },
  };
}
