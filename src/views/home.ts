import { Board, miniBoard, palette } from "../board.ts";
import { calm } from "../fx.ts";
import { fetchMonth, fetchMonths, speedNames, toRecord, type ListedGame, type Outcome, type Speed } from "../lib/chesscom.ts";
import { expand, parsePgn } from "../lib/game.ts";
import { grades, type Grade } from "../lib/analysis.ts";
import { store } from "../lib/store.ts";
import type { GameRecord } from "../lib/types.ts";
import { icon } from "../icons.ts";
import { openAnalysis } from "../open.ts";
import { fill, h, type View } from "../ui.ts";

const outcomeText: Record<Outcome, string> = { kazandi: "Kazandın", kaybetti: "Kaybettin", berabere: "Berabere" };
const outcomeColor: Record<Outcome, string> = { kazandi: palette.good, kaybetti: palette.bad, berabere: "#a2add3" };
const pageSize = 25;

const operaPgn = `[White "Paul Morphy"]
[Black "Karl ve Isouard"]
[Date "1858.11.02"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

export function homeView(): View {
  const saved = store.username();
  const board = new Board({ label: "Morphy'nin 1858 Paris Operası maçı oynatılıyor", tilted: true });
  let alive = true;
  let request = 0;

  const input = h("input", { id: "kullanici", name: "kullanici", type: "text", value: saved, autocomplete: "off", autocapitalize: "none", spellcheck: false, placeholder: "ör. MagnusCarlsen", required: true, maxLength: 40 });
  const submit = h("button", { type: "submit", class: "button gold" }, "Maçlarımı getir");
  const results = h("section", { class: "games", "aria-live": "polite" });

  const form = h(
    "form",
    {
      class: "lookup",
      onsubmit: (event: Event) => {
        event.preventDefault();
        void load(input.value.trim());
      },
    },
    h("label", { for: "kullanici" }, "Chess.com kullanıcı adın"),
    h("div", { class: "lookup-row" }, input, submit),
    h("p", { class: "hint" }, "Şifre ve premium üyelik gerekmez."),
  );

  const opera: GameRecord = { ...parsePgn(operaPgn), id: "ornek-opera", source: "ornek" };
  const operaMoves = expand(opera);
  const operaGrades: Record<number, Grade> = { 24: "dahiyane", 30: "dahiyane" };
  let reel = 0;

  /** Vitrindeki tahta, Morphy'nin maçını sessizce döngüde oynatır. */
  function playReel(index: number): void {
    if (!alive || top.classList.contains("compact")) return;
    if (document.hidden) return void (reel = window.setTimeout(() => playReel(index), 1000));
    if (index >= operaMoves.length) {
      reel = window.setTimeout(() => {
        board.mood(palette.calm, 0.7);
        board.show({ fen: operaMoves[0]!.before, movable: null });
        board.intro(true);
        reel = window.setTimeout(() => playReel(0), 1600);
      }, 4200);
      return;
    }
    const move = operaMoves[index]!;
    const grade = operaGrades[index];
    board.show({ fen: move.after, lastMove: move, movable: null, badge: grade && { square: move.to, grade } });
    board.perform(move, { grade, silent: true });
    if (grade) board.mood(grades[grade].color, 1);
    else if (index === operaMoves.length - 1) board.mood(palette.gold, 1);
    else board.mood(palette.calm, 0.7);
    reel = window.setTimeout(() => playReel(index + 1), grade ? 2200 : 950);
  }

  const stand = h("div", { class: "stand" }, board.el);
  const sample = h(
    "aside",
    { class: "sample" },
    stand,
    h("div", { class: "sample-text" }, h("p", null, "Paul Morphy, Paris Operası, 1858"), h("button", { type: "button", class: "button ghost", onclick: () => openAnalysis(opera) }, "Bu maçı incele")),
  );
  // Tahta, imlece doğru hafifçe eğilir.
  sample.addEventListener("pointermove", (event) => {
    if (calm.matches || event.pointerType !== "mouse") return;
    const box = sample.getBoundingClientRect();
    stand.style.setProperty("--ry", `${((event.clientX - box.left) / box.width - 0.5) * 8}deg`);
    stand.style.setProperty("--rx", `${(0.5 - (event.clientY - box.top) / box.height) * 6}deg`);
  });
  sample.addEventListener("pointerleave", () => ["--rx", "--ry"].forEach((name) => stand.style.removeProperty(name)));

  const intro = h(
    "div",
    { class: "intro" },
    h("h1", null, "Maçın bitti. Asıl oyun şimdi başlıyor."),
    h("p", { class: "lead" }, "Chess.com maçlarını Stockfish 19 ile hamle hamle izle, hatanı gör, doğrusunu tahtada dene."),
    form,
  );
  const top = h("div", { class: "home-top" }, intro, sample);
  const local = localGames();
  const el = h("div", { class: "home" }, top, results, local);

  async function load(username: string): Promise<void> {
    if (!username) return;
    const ticket = ++request;
    const current = () => alive && ticket === request;
    submit.disabled = true;
    top.classList.add("compact");
    fill(results, h("p", { class: "status" }, `${username} için maçlar getiriliyor…`));
    try {
      const months = await fetchMonths(username);
      if (!current()) return;
      store.setUsername(username);
      if (!months.length) return void fill(results, h("p", { class: "status" }, "Bu hesapta henüz oynanmış maç yok."));
      await showGames(username, months, current);
    } catch (error) {
      if (current()) fill(results, h("p", { class: "status error", role: "alert" }, (error as Error).message));
      top.classList.remove("compact");
    } finally {
      if (current()) submit.disabled = false;
    }
  }

  async function showGames(username: string, months: string[], current: () => boolean): Promise<void> {
    const games: ListedGame[] = [];
    let outcome: Outcome | "" = "";
    let speed: Speed | "" = "";
    let visible = pageSize;

    const matching = () => games.filter((game) => (!outcome || game.outcome === outcome) && (!speed || game.speed === speed));
    // Süzgeç dar ise istenen sayfa dolana kadar eski aylara in; ayları tek tek iste.
    const fetchUntilFull = async () => {
      while (months.length && matching().length < visible) {
        const batch = await fetchMonth(months.shift()!, username);
        if (!current()) return;
        games.push(...batch);
      }
    };

    const list = h("ol", { class: "game-list" });
    const more = h("button", { type: "button", class: "button ghost", onclick: () => ((visible += pageSize), void refresh()) }, "Daha eski maçları getir");
    const note = h("p", { class: "status" });
    const select = <T extends string>(label: string, options: [T | "", string][], onChange: (value: T | "") => void) =>
      h("label", null, h("span", null, label), h("select", { onchange: (event: Event) => (onChange((event.target as HTMLSelectElement).value as T | ""), (visible = pageSize), void refresh()) }, options.map(([value, text]) => h("option", { value }, text))));

    const refresh = async () => {
      list.classList.add("busy");
      more.disabled = true;
      note.textContent = "";
      try {
        await fetchUntilFull();
      } catch (error) {
        if (current()) note.textContent = (error as Error).message;
      }
      if (!current()) return;
      const found = matching();
      const already = list.childElementCount;
      fill(list, found.slice(0, visible).map((game, i) => row(game, i < already && already <= visible - pageSize ? -1 : i % pageSize)));
      list.classList.remove("busy");
      more.disabled = false;
      more.hidden = !months.length && found.length <= visible;
      if (!found.length && !note.textContent) note.textContent = "Bu süzgece uyan maç yok.";
    };

    fill(
      results,
      h(
        "div",
        { class: "games-head" },
        h("h2", null, `${username} maçları`),
        h(
          "div",
          { class: "filters" },
          select<Outcome>("Sonuç", [["", "Hepsi"], ["kazandi", "Kazandıkların"], ["kaybetti", "Kaybettiklerin"], ["berabere", "Berabere"]], (value) => (outcome = value)),
          select<Speed>("Tempo", [["", "Hepsi"], ...(Object.entries(speedNames) as [Speed, string][])], (value) => (speed = value)),
        ),
      ),
      list,
      note,
      more,
    );
    await refresh();
  }

  function row(game: ListedGame, order: number): HTMLElement {
    const open = () => {
      try {
        openAnalysis(toRecord(game), mini);
      } catch (error) {
        fill(message, (error as Error).message);
      }
    };
    const message = h("span", { class: "row-error", role: "alert" });
    const mini = miniBoard(game.fen, game.userSide);
    return h(
      "li",
      { class: order >= 0 ? "deal" : "", style: `--i:${order}` },
      h(
        "button",
        { type: "button", class: "game-card", style: `--tint:${outcomeColor[game.outcome]}`, onclick: open },
        mini,
        h(
          "span",
          { class: "who" },
          h("strong", null, game.opponent, " ", h("span", { class: "rating" }, String(game.opponentRating))),
          h("span", null, game.opening ?? "Açılış kaydı yok"),
        ),
        h("span", { class: "outcome" }, outcomeText[game.outcome]),
        h("span", { class: "when" }, h("span", null, `${speedNames[game.speed] ?? ""} ${game.timeControl}`), h("span", null, game.endedAt.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }))),
        message,
      ),
    );
  }

  if (saved) void load(saved);
  board.show({ fen: operaMoves[0]!.before, movable: null });
  board.mood(palette.calm, 0.7);
  return {
    el,
    title: "Maçlarım",
    entered: () => {
      if (top.classList.contains("compact")) return;
      if (calm.matches) return void board.show({ fen: operaMoves[30]!.after, lastMove: operaMoves[30], movable: null, badge: { square: "b8", grade: "dahiyane" } });
      board.intro(true);
      reel = window.setTimeout(() => playReel(0), 1500);
    },
    destroy: () => {
      alive = false;
      clearTimeout(reel);
      board.destroy();
    },
  };
}

/** Bota karşı oynanan, elle girilen ve PGN'den açılan maçlar. */
function localGames(): HTMLElement | null {
  const section = h("section", { class: "games local" });
  const sourceText: Record<GameRecord["source"], string> = { bot: "Bota karşı", elle: "Elle girildi", pgn: "PGN", chesscom: "Chess.com", ornek: "Örnek" };
  const draw = () => {
    const games = store.games();
    if (!games.length) return void fill(section);
    fill(
      section,
      h("div", { class: "games-head" }, h("h2", null, "Bu cihazdaki maçlar")),
      h(
        "ol",
        { class: "game-list" },
        games.map((game) => {
          const moves = expand(game);
          const mini = miniBoard(moves.at(-1)?.after ?? game.startFen ?? "8/8/8/8/8/8/8/8", game.userSide ?? "w");
          return h(
            "li",
            null,
            h(
              "button",
              { type: "button", class: "game-card", onclick: () => openAnalysis(game, mini) },
              mini,
              h("span", { class: "who" }, h("strong", null, `${game.white.name}, ${game.black.name}`), h("span", null, `${Math.ceil(moves.length / 2)} hamle`)),
              h("span", { class: "outcome" }, game.result === "*" ? "Bitmedi" : game.result.replaceAll("1/2", "½")),
              h("span", { class: "when" }, h("span", null, sourceText[game.source]), h("span", null, game.date ? new Date(`${game.date}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }) : "")),
            ),
            h("button", { type: "button", class: "remove", "aria-label": "Maçı bu cihazdan sil", title: "Sil", onclick: () => (store.removeGame(game.id), draw()) }, icon("close")),
          );
        }),
      ),
    );
  };
  draw();
  return section;
}
