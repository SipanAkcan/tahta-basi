import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Chess } from "chess.js";
import { buildReport, exchangeGain, formatScore, gameAccuracy, isSacrifice, materialSwing, moveAccuracy, terminalEval, winChance } from "../src/lib/analysis.ts";
import { formatTimeControl, listGames, openingFromUrl, toRecord, type ApiGame } from "../src/lib/chesscom.ts";
import { epdKey } from "../src/lib/epd.ts";
import { expand, figurine, formatClock, lineToMoves, parsePgn, resultOf, toPgn } from "../src/lib/game.ts";
import { findOpening } from "../src/lib/openings.ts";
import { chooseMove, levels } from "../src/lib/levels.ts";
import type { PositionEval } from "../src/lib/types.ts";

const raw = JSON.parse(readFileSync(new URL("../src/data/openings.json", import.meta.url), "utf8"));
const table = { ...raw, book: new Set<string>(raw.book) };
const played = (pgn: string) => {
  const chess = new Chess();
  chess.loadPgn(pgn);
  return chess.history({ verbose: true });
};

test("kazanma şansı simetrik ve sınırlı", () => {
  assert.equal(winChance({ cp: 0 }), 50);
  assert.ok(Math.abs(winChance({ cp: 150 }) + winChance({ cp: -150 }) - 100) < 1e-9);
  assert.equal(winChance({ mate: 3 }), 100);
  assert.equal(winChance({ mate: -1 }), 0);
});

test("hamle doğruluğu kayıpla azalır", () => {
  assert.equal(moveAccuracy(50, 60), 100);
  assert.ok(moveAccuracy(50, 45) > moveAccuracy(50, 30));
  assert.ok(moveAccuracy(100, 0) >= 0);
});

test("kusursuz oyun 100, tek taraflı hata yalnızca hatayı yapanı düşürür", () => {
  const sides = ["w", "b", "w", "b"] as const;
  assert.deepEqual(gameAccuracy([50, 50, 50, 50, 50], [...sides]), { w: 100, b: 100 });
  const result = gameAccuracy([50, 50, 90, 90, 90], [...sides]);
  assert.equal(result.w, 100);
  assert.ok(result.b! < 80);
});

test("skor yazımı", () => {
  assert.equal(formatScore({ cp: 123 }), "+1.2");
  assert.equal(formatScore({ cp: -4 }), "0.0");
  assert.equal(formatScore({ cp: -250 }), "-2.5");
  assert.equal(formatScore({ mate: -5 }), "-M5");
});

test("taş harfleri figüre döner, kareler bozulmaz", () => {
  assert.equal(figurine("Nbxd7+").replaceAll("\uFE0E", ""), "♘bxd7+");
  assert.equal(figurine("O-O"), "O-O");
  assert.equal(figurine("e8=Q").replaceAll("\uFE0E", ""), "e8=♕");
});

test("saat yazımı", () => {
  assert.equal(formatClock(605), "10:05");
  assert.equal(formatClock(3661), "1:01:01");
  assert.equal(formatClock(9.45), "0:09.4");
});

test("alış hesabı: korunan taş, bedava taş", () => {
  assert.equal(exchangeGain(new Chess("4k3/8/2p5/3n4/8/2N5/8/4K3 w - - 0 1"), "d5"), 0);
  assert.equal(exchangeGain(new Chess("4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1"), "d5"), 3);
});

test("Morphy'nin vezir fedası feda sayılır, sıradan alış sayılmaz", () => {
  const moves = played("1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#");
  assert.equal(isSacrifice(moves[30]!), true);
  assert.equal(isSacrifice(moves[8]!), false);
});

test("devam yolundan materyal kazancı", () => {
  const fork = lineToMoves("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", ["b5c7", "e8d7", "c7a8"]);
  assert.deepEqual(materialSwing(fork), { side: "w", value: 5, phrase: "bir kale" });
  const exchange = lineToMoves("4k3/8/2p5/3r4/8/4N3/8/4K3 w - - 0 1", ["e3d5", "c6d5"]);
  assert.deepEqual(materialSwing(exchange), { side: "w", value: 2, phrase: "kalite" });
});

test("alış zinciri hesap sınırında yarım kalmaz", () => {
  // Hikaru'ya karşı 14…Re8?? sonrası: 15.Nxf6+ Bxf6 16.Rxe8+ Qxe8 17.Bxf6 Nxf6 18.Qxf6
  const game = played("1. e4 g6 2. d4 Bg7 3. Nf3 c6 4. Bd3 d5 5. Nbd2 Bg4 6. c3 dxe4 7. Nxe4 Nf6 8. O-O O-O 9. Re1 Nbd7 10. h3 Bxf3 11. Qxf3 e5 12. Bg5 exd4 13. cxd4 h6 14. Bh4 Re8 15. Nxf6+ Bxf6 16. Rxe8+ Qxe8 17. Bxf6 Nxf6 18. Qxf6");
  const swing = materialSwing(game.slice(27))!;
  assert.equal(swing.side, "w");
  assert.equal(swing.value, 3);
});

test("biten konumlar motora sorulmaz", () => {
  const mate = new Chess("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3");
  assert.equal(winChance(terminalEval(mate)!.lines[0]!) < 5, true);
  assert.equal(resultOf(mate)?.result, "0-1");
  assert.equal(terminalEval(new Chess()), null);
});

test("açılış adı bulunur", () => {
  const moves = played("1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h4 h5 7. a3");
  const opening = findOpening(moves.map((move) => move.after), table)!;
  assert.match(opening.name, /Najdorf/);
  assert.equal(opening.nameAt[1], "Sicilian Defense");
  assert.ok(opening.lastBookPly >= 10 && opening.lastBookPly < 13);
  assert.equal(epdKey(moves[0]!.after), epdKey(moves[0]!.after.replace(/ - 0 1$/, " e3 0 1")));
});

test("rapor: vezir bırakmak vahim hata, cevabı kaçırmak kaçan fırsat", () => {
  // 1.e4 e5 2.Qh5 Nc6 3.Qxe5+?? Nxe5
  const moves = played("1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Be7");
  const at = (cp: number, ...pv: string[]): PositionEval => ({ depth: 18, lines: [{ cp, pv }] });
  const evals = [at(30, "e2e4"), at(30, "e7e5"), at(30, "g1f3"), at(-20, "b8c6"), at(-20, "f1c4"), at(-900, "c6e5"), at(200, "e5c3")];
  const report = buildReport(moves, evals, null);
  assert.equal(report.moves[4]!.grade, "vahim");
  assert.match(report.moves[4]!.comment, /kazanıyor/);
  assert.equal(report.moves[5]!.grade, "vahim");
  assert.equal(report.moves[0]!.grade, "eniyi");
  assert.ok(report.keyMoments.includes(5));
});

test("PGN gidiş dönüş ve saatler", () => {
  const parsed = parsePgn('[Event "x"]\n[White "Ali"]\n[Black "?"]\n[Result "0-1"]\n\n1. f3 {[%clk 0:09:58.5]} 1... e5 {[%clk 0:10:00]} 2. g4 Qh4# 0-1');
  assert.equal(parsed.white.name, "Ali");
  assert.equal(parsed.black.name, "Siyah");
  assert.deepEqual(parsed.clocks, [598.5, 600, null, null]);
  assert.match(toPgn({ ...parsed, id: "1", source: "pgn" }), /2\. g4 Qh4#/);
  assert.throws(() => parsePgn("merhaba dünya"));
  assert.equal(expand(parsed).at(-1)!.san, "Qh4#");
});

test("Chess.com kaydı", () => {
  assert.equal(openingFromUrl("https://www.chess.com/openings/Caro-Kann-Defense-Two-Knights-Mindeno-Exchange-Line-5.Qxf3-e6-6.g3"), "Caro Kann Defense Two Knights Mindeno Exchange Line");
  assert.equal(openingFromUrl("https://www.chess.com/openings/Sicilian-Defense-Open-2...d6-3.d4"), "Sicilian Defense Open");
  assert.equal(formatTimeControl("600+5"), "10+5");
  assert.equal(formatTimeControl("180"), "3 dk");
  assert.equal(formatTimeControl("30"), "30 sn");
  assert.equal(formatTimeControl("1/259200"), "3 gün");
  const game: ApiGame = {
    uuid: "a", url: "https://www.chess.com/game/live/1", fen: "x", rules: "chess", time_class: "blitz", time_control: "180", end_time: 1700000000,
    white: { username: "Rakip", rating: 1500, result: "resigned" }, black: { username: "Ben", rating: 1490, result: "win" },
    pgn: '[Event "Live Chess"]\n[Result "0-1"]\n[Termination "Ben won by resignation"]\n\n1. e4 {[%clk 0:03:00]} 1... e5 {[%clk 0:02:59]} 0-1\n',
  };
  const [listed] = listGames([game, { ...game, rules: "chess960" }], "ben ");
  assert.equal(listed!.outcome, "kazandi");
  assert.equal(listed!.userSide, "b");
  const record = toRecord(listed!);
  assert.deepEqual(record.moves, ["e2e4", "e7e5"]);
  assert.equal(record.ending, "Terk");
});

const styles = levels.flatMap(({ style }) => (style ? [style] : []));
/** Her çağrıda aynı diziyi veren rastgele sayı üreteci. */
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test("seviye yükseldikçe bot daha az yanılır", () => {
  const chess = new Chess();
  const moves = ["e2e4", "d2d4", "g1f3", "c2c4", "b1c3", "e2e3", "g2g3", "f2f4", "b2b4", "g2g4"];
  const lines = moves.map((move, i) => ({ cp: 30 - i * 45, pv: [move] }));
  const losses = styles.map((style) => {
    const random = seeded(7);
    let total = 0;
    for (let i = 0; i < 2000; i++) total += moves.indexOf(chooseMove(lines, chess, style, random));
    return total / 2000;
  });
  for (let i = 1; i < losses.length; i++) assert.ok(losses[i]! < losses[i - 1]!, losses.join(" "));
});

test("hiçbir seviye tek hamlelik matı ve taş geri almayı kaçırmaz", () => {
  const mating = new Chess("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1");
  const mateLines = [{ mate: 1, pv: ["a1a8"] }, { cp: 500, pv: ["a1b1"] }, { cp: 480, pv: ["h2h3"] }];
  const trading = new Chess();
  for (const move of ["e4", "d5", "exd5"]) trading.move(move);
  const tradeLines = [{ cp: 30, pv: ["d8d5"] }, { cp: 60, pv: ["g8f6"] }, { cp: 90, pv: ["c7c6"] }];
  for (const style of styles) {
    const random = seeded(11);
    for (let i = 0; i < 200; i++) {
      assert.equal(chooseMove(mateLines, mating, style, random), "a1a8");
      assert.equal(chooseMove(tradeLines, trading, style, random), "d8d5");
    }
  }
});

test("bot, seviyesinin sınırını aşan hataya düşmez", () => {
  const chess = new Chess();
  const lines = [{ cp: 20, pv: ["e2e4"] }, { cp: 10, pv: ["d2d4"] }, { cp: -900, pv: ["g2g4"] }, { mate: -1, pv: ["f2f3"] }];
  styles.forEach((style, i) => {
    const random = seeded(3);
    for (let n = 0; n < 500; n++) {
      const move = chooseMove(lines, chess, style, random);
      assert.notEqual(move, "f2f3");
      // Zorlu ve üstü, taşı karşılıksız bırakmaz.
      if (i >= 2) assert.notEqual(move, "g2g4");
    }
  });
});
