import { Chess, type Move } from "chess.js";
import { Board, palette } from "../board.ts";
import { Graph } from "../graph.ts";
import { advice, buildReport, formatScore, grades, phaseNames, terminalEval, winChance, type Grade, type Phase, type Report } from "../lib/analysis.ts";
import { evaluatePositions, mainEngine, type SearchRequest } from "../lib/engine.ts";
import { expand, figurine, formatClock, lineToMoves, newChess, numbered, sideName, toPgn, toUci } from "../lib/game.ts";
import { findOpening, loadOpenings } from "../lib/openings.ts";
import { store } from "../lib/store.ts";
import type { GameRecord, Line, PositionEval, Side } from "../lib/types.ts";
import { gradeMark, Sheet } from "../sheet.ts";
import { icon, type IconName } from "../icons.ts";
import { play as playSound } from "../sound.ts";
import { choices, countUp, fill, h, perFrame, toast, type View } from "../ui.ts";

const depths = [
  { value: 14, label: "Hızlı" },
  { value: 18, label: "Standart" },
  { value: 22, label: "Derin" },
];
const liveDepth = 30;

/** Ana hattan ayrılan deneme: `from` hamlesinden sonraki konumdan başlar, `at` kaç hamlesinin oynandığıdır. */
interface Variation {
  from: number;
  moves: Move[];
  at: number;
}

export function analyzeView(record: GameRecord): View {
  const moves = expand(record);
  const startFen = moves[0]?.before ?? newChess(record.startFen).fen();
  const fens = [startFen, ...moves.map((move) => move.after)];
  const bottom: Side = record.userSide ?? "w";
  const reviewSide = record.userSide;

  let ply = 0;
  let variation: Variation | null = null;
  let evals: (PositionEval | undefined)[] = new Array(fens.length).fill(undefined);
  let report: Report | null = null;
  let depth = store.depth();
  let live = false;
  let liveResult: { fen: string; result: PositionEval } | null = null;
  let abort: AbortController | null = null;
  let failure: string | null = null;
  let alive = true;

  // --- Parçalar ---
  const board = new Board({ orientation: bottom, label: "Analiz tahtası", onMove: tryMove });
  const bar = h("div", { class: "eval-bar", "aria-hidden": "true" }, h("div", { class: "eval-white" }), h("span", { class: "eval-text" }));
  const players = { top: h("div", { class: "player" }), bottom: h("div", { class: "player" }) };
  const graph = new Graph(moves, go);
  const sheet = new Sheet(go);
  const note = h("section", { class: "note", "aria-live": "polite" });
  const lines = h("section", { class: "lines" });
  const summary = h("section", { class: "report" });

  const step = (label: string, name: IconName, onclick: () => void, extra = "") => h("button", { type: "button", class: `step ${extra}`, "aria-label": label, title: label, onclick }, icon(name));
  const reel = step("Maçı oynat", "play", () => (film ? stopFilm() : startFilm()), "reel");
  const controls = h(
    "div",
    { class: "steps" },
    step("Başa dön", "first", () => (stopFilm(), go(0))),
    step("Önceki hamle (sol ok)", "prev", () => (stopFilm(), back())),
    reel,
    step("Sonraki hamle (sağ ok)", "next", () => (stopFilm(), forward())),
    step("Sona git", "last", () => (stopFilm(), go(moves.length))),
    step("Tahtayı çevir", "flip", () => (board.flip(), draw())),
  );

  const tabs = { hamleler: h("button", { type: "button", role: "tab", onclick: () => openTab("hamleler") }, "Hamleler"), rapor: h("button", { type: "button", role: "tab", onclick: () => openTab("rapor") }, "Rapor") };
  const tabList = h("div", { class: "tabs", role: "tablist" }, tabs.hamleler, tabs.rapor);

  function openTab(name: keyof typeof tabs): void {
    tabList.dataset.on = name;
    for (const [key, button] of Object.entries(tabs)) button.setAttribute("aria-selected", String(key === name));
    sheet.el.hidden = name !== "hamleler";
    summary.hidden = name !== "rapor";
    if (name === "hamleler") sheet.select(variation ? variation.from : ply);
  }

  // --- Maçı film gibi oynatma ---
  let film = 0;
  function startFilm(): void {
    if (variation || ply >= moves.length) go(0);
    reel.replaceChildren(icon("pause"));
    reel.title = "Duraklat";
    const next = () => {
      go(ply + 1);
      if (ply >= moves.length) return stopFilm();
      // Önemli hamlelerde bir an dur ki okunabilsin.
      const review = report?.moves[ply - 1];
      film = window.setTimeout(next, review && grades[review.grade].weight >= 2 ? 2600 : 900);
    };
    film = window.setTimeout(next, 250);
  }
  function stopFilm(): void {
    clearTimeout(film);
    film = 0;
    reel.replaceChildren(icon("play"));
    reel.title = "Maçı oynat";
  }

  // --- Konum ---
  function shown() {
    if (!variation) return { fen: fens[ply]!, move: moves[ply - 1], path: moves.slice(0, ply) };
    const path = [...moves.slice(0, variation.from), ...variation.moves.slice(0, variation.at)];
    const move = variation.moves[variation.at - 1]!;
    return { fen: move.after, move, path };
  }

  function go(target: number): void {
    const from = variation ? -1 : ply;
    variation = null;
    ply = Math.max(0, Math.min(moves.length, target));
    draw();
    if (ply === from) return;
    // Geriye giderken yalnızca hafif bir tık; ileriye giderken hamlenin kendisi yaşansın.
    if (ply > from && ply > 0) board.perform(moves[ply - 1]!, { grade: report?.moves[ply - 1]?.grade });
    else playSound("tick");
  }

  function back(): void {
    if (!variation) return go(ply - 1);
    if (--variation.at === 0) return go(variation.from);
    draw();
    playSound("tick");
  }

  function forward(): void {
    if (!variation) return go(ply + 1);
    if (variation.at < variation.moves.length) {
      variation.at++;
      draw();
      board.perform(variation.moves[variation.at - 1]!);
    }
  }

  function tryMove(uci: string): void {
    stopFilm();
    if (!variation && moves[ply] && toUci(moves[ply]) === uci) return go(ply + 1);
    playLine([uci], 1);
  }

  /** Gösterilen konumdan sonrasına bir devam yolu ekler ve ilk `count` hamlesini oynar. */
  function playLine(pv: string[], count: number): void {
    const added = lineToMoves(shown().fen, pv);
    if (!added.length) return draw();
    const kept = variation ? variation.moves.slice(0, variation.at) : [];
    variation = { from: variation?.from ?? ply, moves: [...kept, ...added], at: kept.length + Math.min(count, added.length) };
    draw();
    board.perform(shown().move!, { dropped: pv.length === 1 });
  }

  // --- Çizim ---
  function currentEval(): PositionEval | undefined {
    const { fen } = shown();
    const deeper = liveResult?.fen === fen ? liveResult.result : undefined;
    if (variation) return terminalEval(new Chess(fen)) ?? deeper;
    const stored = evals[ply];
    return deeper && deeper.depth >= (stored?.depth ?? 0) && stored?.depth !== 0 ? deeper : stored;
  }

  function draw(): void {
    const { fen, move } = shown();
    const review = variation ? undefined : report?.moves[ply - 1];
    const bad = review && grades[review.grade].tone === "bad";
    const arrows: { uci: string; tone: "good" | "bad" }[] = [];
    if (bad) {
      const better = evals[ply - 1]?.lines[0]?.pv[0];
      const reply = evals[ply]?.lines[0]?.pv[0];
      if (better) arrows.push({ uci: better, tone: "good" });
      if (reply) arrows.push({ uci: reply, tone: "bad" });
    }
    board.show({ fen, lastMove: move, movable: "turn", arrows, badge: review && move ? { square: move.to, grade: review.grade } : undefined });
    sheet.select(variation ? variation.from : ply);
    graph.select(variation ? variation.from : ply);
    drawPlayers();
    drawNote();
    drawEval();
    updateLive();
  }

  function drawPlayers(): void {
    const at = variation ? variation.from : ply;
    for (const [slot, side] of [["bottom", board.orientation], ["top", board.orientation === "w" ? "b" : "w"]] as const) {
      const player = side === "w" ? record.white : record.black;
      let clock: number | null = null;
      for (let i = at - 1; i >= 0 && clock === null; i--) if (moves[i]!.color === side) clock = record.clocks?.[i] ?? null;
      fill(
        players[slot],
        h("span", { class: `chip ${side === "w" ? "light" : "dark"}`, "aria-label": sideName(side) }),
        h("strong", null, player.name),
        player.rating && h("span", { class: "rating" }, player.rating),
        clock !== null && h("span", { class: `clock${clock < 20 ? " low" : ""}` }, formatClock(clock)),
      );
    }
  }

  function drawEval(): void {
    const current = currentEval();
    const score = current?.lines[0];
    bar.classList.toggle("flipped", board.orientation === "b");
    const chance = score ? winChance(score) : 50;
    const own = board.orientation === "w" ? chance : 100 - chance;
    const share = Math.min(100, Math.abs(own - 50) * 2.4);
    board.mood(`color-mix(in oklab, ${own >= 50 ? palette.good : palette.bad} ${share.toFixed(0)}%, ${palette.calm})`, 0.55 + share / 250);
    bar.style.setProperty("--white", `${chance}%`);
    bar.classList.toggle("black-leads", chance < 50);
    bar.lastElementChild!.textContent = score ? formatScore(score) : "";
    drawLines(current);
  }

  function drawLines(current: PositionEval | undefined): void {
    const { fen } = shown();
    const over = new Chess(fen).isGameOver();
    const deeperButton = h("button", { type: "button", class: "button small", "aria-pressed": String(live), onclick: () => ((live = !live), updateLive(), drawEval()) }, live ? "Durdur" : "Daha derin bak");
    fill(
      lines,
      h("div", { class: "lines-head" }, h("h2", null, "Motorun önerileri"), current && !over && h("span", { class: "depth" }, `Derinlik ${current.depth}`), !over && !variation && deeperButton),
      over
        ? h("p", { class: "status" }, "Oyun bu konumda bitti.")
        : current?.lines.length
          ? h("ol", null, current.lines.map((line) => drawLine(fen, line)))
          : h("p", { class: "status" }, failure && !variation ? "Bu konum incelenemedi." : "Motor bu konumu inceliyor…"),
    );
  }

  function drawLine(fen: string, line: Line): HTMLElement {
    const played = lineToMoves(fen, line.pv.slice(0, 10));
    return h(
      "li",
      null,
      h("span", { class: `score ${winChance(line) >= 50 ? "light" : "dark"}` }, formatScore(line)),
      h(
        "span",
        { class: "pv" },
        played.map((move, i) =>
          h("button", { type: "button", onclick: () => playLine(line.pv.slice(0, 10), i + 1) }, i === 0 || move.color === "w" ? numbered(move) : figurine(move.san)),
        ),
      ),
    );
  }

  function drawNote(): void {
    note.className = "note";
    note.style.removeProperty("--tint");
    if (variation) {
      const { from, moves: tried, at } = variation;
      fill(
        note,
        h("h2", null, "Deneme varyantı"),
        h("p", { class: "tried" }, tried.map((move, i) => h("button", { type: "button", class: i === at - 1 ? "now" : "", onclick: () => (variation && (variation.at = i + 1), draw()) }, i === 0 || move.color === "w" ? numbered(move) : figurine(move.san)))),
        h("button", { type: "button", class: "button small", onclick: () => go(from) }, "Maça dön"),
      );
      return;
    }
    const move = moves[ply - 1];
    const review = report?.moves[ply - 1];
    if (!move) {
      fill(note, h("h2", null, report?.opening?.name ?? "Başlangıç konumu"), h("p", null, moves.length ? "Oynat düğmesine bas, maçı film gibi izle. İstediğin an taşı tutup kendi fikrini dene." : "Bu kayıtta hamle yok."));
      return;
    }
    if (!review) {
      fill(note, h("h2", null, numbered(move)), h("p", null, abort ? "Analiz bitince bu hamlenin yorumu burada görünecek." : "Bu hamle henüz incelenmedi."));
      return;
    }
    const info = grades[review.grade];
    note.classList.add("graded");
    note.style.setProperty("--tint", info.color);
    const bestLine = evals[ply - 1]?.lines[0]?.pv ?? [];
    const showBest = info.tone === "bad" && bestLine.length > 0;
    fill(
      note,
      h("h2", null, gradeMark(review.grade), h("span", null, numbered(move)), h("span", { class: "grade-name" }, info.label)),
      h("p", null, review.comment),
      showBest && h("p", { class: "legend" }, h("span", { class: "key good" }), "daha iyi hamle", h("span", { class: "key bad" }), "rakibin en iyi cevabı"),
      showBest &&
        h("button", {
          type: "button",
          class: "button small",
          onclick: () => {
            go(ply - 1);
            playLine(bestLine.slice(0, 8), 1);
          },
        }, "Doğru devamı tahtada gör"),
    );
  }

  function drawSummary(done = 0): void {
    if (failure) {
      fill(summary, h("p", { class: "status error", role: "alert" }, failure), h("button", { type: "button", class: "button paper", onclick: () => void analyze() }, "Yeniden dene"));
      return;
    }
    if (!report) {
      fill(
        summary,
        h("div", { class: "scan" }, h("strong", null, `%${Math.floor((done / fens.length) * 100)}`), h("progress", { max: fens.length, value: done, "aria-label": "Analiz ilerlemesi" }), h("p", { class: "status" }, `${fens.length} konumdan ${done} tanesi incelendi. Beklerken maçta gezinebilirsin.`)),
      );
      return;
    }
    const { sides, keyMoments } = report;
    const jump = (side: Side, grade: Grade) => {
      const found = report!.moves.filter((review) => review.side === side && review.grade === grade).map((review) => review.ply);
      go(found.find((value) => value > ply) ?? found[0]!);
    };
    const count = (side: Side, grade: Grade) => {
      const value = sides[side].counts[grade] ?? 0;
      return value ? h("button", { type: "button", class: "count", title: "Bu hamlelere git", onclick: () => jump(side, grade) }, value) : h("span", { class: "count zero" }, "0");
    };
    const gauge = (side: Side) => {
      const value = sides[side].accuracy;
      const number = h("strong", null, "–");
      if (value !== null) countUp(number, value, 1);
      const player = side === "w" ? record.white : record.black;
      return h("div", { class: "gauge", style: `--value:${value ?? 0};--tint:${value === null || value >= 80 ? palette.good : value >= 60 ? palette.gold : palette.bad}` }, h("div", { class: "dial" }, number), h("span", { class: "gauge-name" }, player.name));
    };
    const phaseRow = (phase: Phase) => {
      const value = (side: Side) => (sides[side].phases[phase] ? sides[side].phases[phase]!.accuracy.toFixed(0) : "–");
      return sides.w.phases[phase] || sides.b.phases[phase] ? h("tr", null, h("th", { scope: "row" }, phaseNames[phase]), h("td", null, value("w")), h("td", null, value("b"))) : null;
    };
    const tip = reviewSide ? advice(report, reviewSide) : null;
    const listed = (Object.keys(grades) as Grade[]).filter((grade) => grade !== "zorunlu" && ((sides.w.counts[grade] ?? 0) || (sides.b.counts[grade] ?? 0) || grades[grade].tone === "bad"));

    fill(
      summary,
      h("div", { class: "gauges" }, gauge("w"), h("span", { class: "gauge-label" }, "Doğruluk"), gauge("b")),
      tip && h("p", { class: "advice" }, tip),
      keyMoments.length > 0 &&
        h(
          "div",
          { class: "moments" },
          h("h2", null, "Dönüm noktaları"),
          h("div", { class: "moment-row" }, keyMoments.map((value) => h("button", { type: "button", class: "moment", onclick: () => go(value) }, gradeMark(report!.moves[value - 1]!.grade), numbered(moves[value - 1]!)))),
        ),
      h(
        "table",
        null,
        h("caption", { class: "unseen" }, "Hamle kaliteleri ve bölümlere göre doğruluk"),
        h("thead", null, h("tr", null, h("td"), h("th", { scope: "col" }, "Beyaz"), h("th", { scope: "col" }, "Siyah"))),
        h("tbody", null, (["acilis", "ortaoyun", "oyunsonu"] as Phase[]).map(phaseRow)),
        h("tbody", null, listed.map((grade) => h("tr", { style: `--tint:${grades[grade].color}` }, h("th", { scope: "row" }, h("span", { class: "grade-cell" }, h("span", { class: "mark-slot" }, gradeMark(grade)), grades[grade].label)), h("td", null, count("w", grade)), h("td", null, count("b", grade))))),
      ),
      h(
        "div",
        { class: "report-foot" },
        choices("Analiz derinliği", depths, depth, (value) => {
          depth = value;
          store.setDepth(value);
          void analyze();
        }),
        h("div", { class: "button-row" }, h("button", { type: "button", class: "button line", onclick: copyPgn }, "PGN'i kopyala"), record.url && h("a", { class: "button line", href: record.url, target: "_blank", rel: "noopener noreferrer" }, "Chess.com'da aç")),
      ),
    );
  }

  async function copyPgn(): Promise<void> {
    try {
      await navigator.clipboard.writeText(toPgn(record));
      toast("PGN kopyalandı");
    } catch {
      toast("Tarayıcı panoya yazmaya izin vermedi");
    }
  }

  // --- Canlı motor ---
  const redrawEval = perFrame(() => alive && drawEval());
  let liveFen = "";

  function updateLive(): void {
    const { fen, path } = shown();
    const wanted = (live || variation) && !new Chess(fen).isGameOver();
    if (wanted && liveFen === fen) return;
    if (!wanted && !liveFen) return;
    liveFen = wanted ? fen : "";
    void mainEngine()
      .then(async (engine) => {
        if (!alive || liveFen !== (wanted ? fen : "")) return;
        if (!wanted) return engine.stop();
        await engine.search({
          startFen: record.startFen,
          moves: path.map(toUci),
          turn: new Chess(fen).turn(),
          depth: liveDepth,
          multipv: 3,
          onUpdate: (result) => {
            liveResult = { fen, result };
            redrawEval();
          },
        });
      })
      .catch(() => {});
  }

  // --- Maçın tamamı ---
  async function analyze(): Promise<void> {
    abort?.abort();
    const controller = (abort = new AbortController());
    failure = null;
    report = null;
    evals = new Array(fens.length).fill(undefined);
    sheet.update(moves, ply);

    const cached = store.analysis(record, depth);
    graph.scanning = !cached;
    if (!cached) openTab("rapor");
    if (cached) evals = cached;
    else {
      let done = 0;
      const progress = perFrame(() => {
        if (controller.signal.aborted || report) return;
        graph.update(evals);
        drawSummary(done);
        drawEval();
      });
      const requests: SearchRequest[] = [];
      const indexes: number[] = [];
      fens.forEach((fen, i) => {
        const chess = new Chess(fen);
        const ended = terminalEval(chess);
        if (ended) {
          evals[i] = ended;
          done++;
          return;
        }
        indexes.push(i);
        requests.push({ startFen: record.startFen, moves: moves.slice(0, i).map(toUci), turn: chess.turn(), depth, movetime: depth >= 22 ? 15000 : 4000, multipv: 2 });
      });
      draw();
      progress();
      try {
        await evaluatePositions(
          requests,
          (index, result) => {
            evals[indexes[index]!] = result.lines.length ? result : { depth: 0, lines: [{ cp: 0, pv: [] }] };
            done++;
            progress();
          },
          controller.signal,
        );
      } catch (error) {
        if (controller.signal.aborted || !alive) return;
        console.error(error);
        graph.scanning = false;
        failure = "Motor analizi tamamlayamadı. Sekmeyi açık tutup yeniden dene.";
        abort = null;
        drawSummary();
        draw();
        return;
      }
      store.saveAnalysis(record, depth, trimmed(evals as PositionEval[]));
    }

    const table = await loadOpenings().catch(() => null);
    if (controller.signal.aborted || !alive) return;
    abort = null;
    const opening = table && !record.startFen ? findOpening(moves.map((move) => move.after), table) : null;
    report = buildReport(moves, evals as PositionEval[], opening);
    sheet.update(moves, variation ? variation.from : ply, report.moves);
    graph.scanning = false;
    graph.update(evals, report.moves);
    graph.reveal();
    drawSummary();
    openTab("rapor");
    draw();
    if (!cached) playSound("done");
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if ((event.target as HTMLElement).closest("input, textarea, select, .promotion")) return;
    if (event.key === " " && !(event.target as HTMLElement).closest("button, a")) {
      event.preventDefault();
      return film ? stopFilm() : startFilm();
    }
    const action = { ArrowLeft: back, ArrowRight: forward, Home: () => go(0), End: () => go(moves.length) }[event.key];
    if (!action) return;
    event.preventDefault();
    stopFilm();
    action();
  };
  addEventListener("keydown", onKey);

  const heading = h(
    "div",
    { class: "game-title" },
    h("h1", null, `${record.white.name}, ${record.black.name}`),
    h("p", null, [record.result === "*" ? null : record.result.replaceAll("1/2", "½"), record.ending, record.timeControl, record.date && new Date(`${record.date}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })].filter(Boolean).join(", ")),
  );

  const el = h(
    "div",
    { class: "arena review" },
    h("div", { class: "stage" }, players.top, h("div", { class: "board-row" }, bar, board.el), players.bottom, controls),
    h("div", { class: "panel" }, heading, graph.el, note, lines, tabList, h("div", { class: "scroll" }, sheet.el, summary)),
  );

  openTab("rapor");
  void analyze();
  return {
    el,
    title: `${record.white.name}, ${record.black.name}`,
    destroy: () => {
      stopFilm();
      alive = false;
      abort?.abort();
      removeEventListener("keydown", onKey);
      board.destroy();
      if (liveFen) void mainEngine().then((engine) => engine.stop());
    },
  };
}

/** Saklarken devam yollarını kısalt; tarayıcı alanı sınırlı. */
const trimmed = (evals: PositionEval[]): PositionEval[] =>
  evals.map(({ depth, lines }) => ({ depth, lines: lines.map((line) => ({ ...line, pv: line.pv.slice(0, 10) })) }));
