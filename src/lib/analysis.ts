import { Chess, type Move, type PieceSymbol, type Square } from "chess.js";
import { figurine, lineToMoves, numbered, other, sideName, toUci } from "./game.ts";
import type { OpeningInfo } from "./openings.ts";
import type { PositionEval, Score, Side } from "./types.ts";

export type Grade =
  | "dahiyane"
  | "harika"
  | "eniyi"
  | "mukemmel"
  | "iyi"
  | "kitap"
  | "zorunlu"
  | "kusurlu"
  | "hata"
  | "kacan"
  | "vahim";

export const grades: Record<Grade, { label: string; mark: string; tone: "good" | "bad" | "plain"; color: string; weight: 1 | 2 | 3 }> = {
  dahiyane: { label: "Dahiyane", mark: "!!", tone: "good", color: "#2fd0ff", weight: 3 },
  harika: { label: "Harika", mark: "!", tone: "good", color: "#7c9bff", weight: 2 },
  eniyi: { label: "En iyi", mark: "★", tone: "good", color: "#34d9a8", weight: 1 },
  mukemmel: { label: "Mükemmel", mark: "", tone: "plain", color: "#8fdcc0", weight: 1 },
  iyi: { label: "İyi", mark: "", tone: "plain", color: "#a2add3", weight: 1 },
  kitap: { label: "Kitap", mark: "", tone: "plain", color: "#d9b78c", weight: 1 },
  zorunlu: { label: "Zorunlu", mark: "", tone: "plain", color: "#a2add3", weight: 1 },
  kusurlu: { label: "Kusurlu", mark: "?!", tone: "bad", color: "#ffd75e", weight: 1 },
  hata: { label: "Hata", mark: "?", tone: "bad", color: "#ff9d4d", weight: 2 },
  kacan: { label: "Kaçan fırsat", mark: "✕", tone: "bad", color: "#ff86a5", weight: 2 },
  vahim: { label: "Vahim hata", mark: "??", tone: "bad", color: "#ff5a6e", weight: 3 },
};

export type Phase = "acilis" | "ortaoyun" | "oyunsonu";
export const phaseNames: Record<Phase, string> = { acilis: "Açılış", ortaoyun: "Oyun ortası", oyunsonu: "Oyun sonu" };

export interface MoveReview {
  ply: number;
  side: Side;
  grade: Grade;
  phase: Phase;
  /** Hamleyi yapanın kaybettiği kazanma şansı, yüzde puan. */
  loss: number;
  accuracy: number;
  comment: string;
}

export interface SideSummary {
  accuracy: number | null;
  counts: Partial<Record<Grade, number>>;
  phases: Partial<Record<Phase, { accuracy: number; loss: number; moves: number }>>;
}

export interface Report {
  opening: OpeningInfo | null;
  moves: MoveReview[];
  sides: Record<Side, SideSummary>;
  keyMoments: number[];
}

// --- Sayılar ---------------------------------------------------------------

/** Tahtada mat bulunan konumun skoru. */
const checkmated = 100_000;

/** Beyaz'ın kazanma şansı, 0-100. Katsayı Lichess'in maç istatistiklerinden türettiği eğri. */
export function winChance(score: Score): number {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, score.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export const winChanceFor = (score: Score, side: Side): number => (side === "w" ? winChance(score) : 100 - winChance(score));

export function moveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411;
  return Math.max(0, Math.min(100, raw + 1));
}

export function formatScore(score: Score): string {
  if (score.mate !== undefined) return score.mate === 0 ? "#" : `${score.mate < 0 ? "-" : ""}M${Math.abs(score.mate)}`;
  if (Math.abs(score.cp ?? 0) >= checkmated) return "#";
  const pawns = (score.cp ?? 0) / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(Math.abs(pawns) >= 10 ? 0 : 1)}`.replace(/^[+-]?0\.0$/, "0.0");
}

/** Oyunun bittiği konumların skoru motora sorulmaz. */
export function terminalEval(chess: Chess): PositionEval | null {
  if (chess.isCheckmate()) {
    return { depth: 0, lines: [{ cp: chess.turn() === "w" ? -checkmated : checkmated, pv: [] }] };
  }
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { depth: 0, lines: [{ cp: 0, pv: [] }] };
  return null;
}

/** Oyun içi doğruluk: oynaklığa göre ağırlıklı ortalama ile harmonik ortalamanın ortası (Lichess yöntemi). */
export function gameAccuracy(chances: number[], sides: Side[]): Record<Side, number | null> {
  const window = Math.max(2, Math.min(8, Math.floor(sides.length / 10)));
  const windows: number[][] = [];
  for (let i = 0; i < Math.min(window, chances.length) - 2; i++) windows.push(chances.slice(0, window));
  for (let i = 0; i + window <= chances.length; i++) windows.push(chances.slice(i, i + window));

  const bySide: Record<Side, { accuracy: number; weight: number }[]> = { w: [], b: [] };
  sides.forEach((side, i) => {
    const [before, after] = side === "w" ? [chances[i]!, chances[i + 1]!] : [100 - chances[i]!, 100 - chances[i + 1]!];
    const weight = Math.max(0.5, Math.min(12, deviation(windows[i] ?? chances.slice(-window))));
    bySide[side].push({ accuracy: moveAccuracy(before, after), weight });
  });

  const summarize = (list: { accuracy: number; weight: number }[]) => {
    if (!list.length) return null;
    const weights = list.reduce((sum, item) => sum + item.weight, 0);
    const weighted = list.reduce((sum, item) => sum + item.accuracy * item.weight, 0) / weights;
    const harmonic = list.length / list.reduce((sum, item) => sum + 1 / Math.max(1, item.accuracy), 0);
    return (weighted + harmonic) / 2;
  };
  return { w: summarize(bySide.w), b: summarize(bySide.b) };
}

function deviation(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

// --- Materyal --------------------------------------------------------------

const worth: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const pieceName: Record<PieceSymbol, string> = { p: "piyon", n: "at", b: "fil", r: "kale", q: "vezir", k: "şah" };

/** Karedeki taşı almaya başlayan tarafın, karşılıklı alışlar sonunda net kazancı. */
export function exchangeGain(chess: Chess, square: Square): number {
  const target = chess.get(square);
  if (!target) return 0;
  const captures = chess
    .moves({ verbose: true })
    .filter((move) => move.to === square)
    .sort((a, b) => worth[a.piece] - worth[b.piece]);
  if (!captures.length) return 0;
  chess.move(captures[0]!);
  const gain = worth[target.type] - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/** Hamle, rakibin alabileceği en az iki piyonluk materyali bilerek bırakıyor mu? */
export function isSacrifice(move: Move): boolean {
  if (move.piece === "k") return false;
  const chess = new Chess(move.after);
  if (chess.isGameOver()) return false;
  let offered = 0;
  for (const row of chess.board()) {
    for (const piece of row) {
      if (!piece || piece.color !== move.color || piece.type === "p" || piece.type === "k") continue;
      offered = Math.max(offered, exchangeGain(chess, piece.square));
    }
  }
  return offered - (move.captured ? worth[move.captured] : 0) >= 2;
}

interface Swing {
  side: Side;
  value: number;
  phrase: string;
}

/** Devam yolunun ilk hamlelerinde kimin net olarak ne kazandığı. */
export function materialSwing(line: Move[]): Swing | null {
  const taken: Record<Side, PieceSymbol[]> = { w: [], b: [] };
  let best: { w: PieceSymbol[]; b: PieceSymbol[] } | null = null;
  for (let i = 0; i < line.length; i++) {
    const move = line[i]!;
    if (move.captured) taken[move.color].push(move.captured);
    if (move.promotion) taken[move.color].push(move.promotion);
    // Alış sürerken sayım yapma; yalnızca sakin noktalarda dur. Uzun bir yol tam alışta
    // kesildiyse devamı bilinmediği için son nokta da sayılmaz.
    const next = line[i + 1];
    const quiet = next ? !next.captured : !(move.captured && line.length >= 10);
    if (quiet) best = { w: [...taken.w], b: [...taken.b] };
    if (quiet && i >= 6) break;
  }
  if (!best) return null;
  const total = (list: PieceSymbol[]) => list.reduce((sum, piece) => sum + worth[piece], 0);
  const difference = total(best.w) - total(best.b);
  if (!difference) return null;
  const side: Side = difference > 0 ? "w" : "b";
  const gained = [...best[side]];
  const lost = [...best[other(side)]];
  for (const piece of [...lost]) {
    const same = gained.findIndex((item) => worth[item] === worth[piece]);
    if (same < 0) continue;
    gained.splice(same, 1);
    lost.splice(lost.indexOf(piece), 1);
  }
  return { side, value: Math.abs(difference), phrase: describe(gained, lost, Math.abs(difference)) };
}

function describe(gained: PieceSymbol[], lost: PieceSymbol[], value: number): string {
  if (!lost.length) {
    const counts = new Map<PieceSymbol, number>();
    for (const piece of gained.sort((a, b) => worth[b] - worth[a])) counts.set(piece, (counts.get(piece) ?? 0) + 1);
    const amounts = ["", "bir", "iki", "üç", "dört"];
    const parts = [...counts].map(([piece, count]) => `${amounts[count] ?? count} ${pieceName[piece]}`);
    return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} ve ${parts.at(-1)}` : parts[0]!;
  }
  if (gained.length === 1 && lost.length === 1 && worth[gained[0]!] === 5 && worth[lost[0]!] === 3) return "kalite";
  return value >= 3 ? "ciddi materyal" : "materyal";
}

// --- Yorum -----------------------------------------------------------------

const zones = [
  { min: 85, from: "kazançtan", to: "kazanca" },
  { min: 62, from: "üstünlükten", to: "üstünlüğe" },
  { min: 38, from: "dengeden", to: "dengeye" },
  { min: 15, from: "zor konumdan", to: "zor konuma" },
  { min: -1, from: "kayıptan", to: "kayba" },
];
const zone = (chance: number) => zones.find(({ min }) => chance >= min)!;

function shiftText(before: number, after: number, side: Side, beforeScore: Score, afterScore: Score): string {
  const [from, to] = [zone(before), zone(after)];
  if (from !== to) return `${sideName(side)} ${from.from} ${to.to} düştü.`;
  return `Değerlendirme ${formatScore(beforeScore)} iken ${formatScore(afterScore)} oldu.`;
}

function mateFor(score: Score, side: Side): number | null {
  if (score.mate === undefined || score.mate === 0) return null;
  return score.mate > 0 === (side === "w") ? Math.abs(score.mate) : null;
}

function badMoveComment(move: Move, grade: Grade, before: PositionEval, after: PositionEval): string {
  const side = move.color;
  const rival = other(side);
  const best = lineToMoves(move.before, before.lines[0]!.pv);
  const reply = lineToMoves(move.after, after.lines[0]!.pv);
  const parts: string[] = [];

  const missedMate = mateFor(before.lines[0]!, side);
  const allowedMate = mateFor(after.lines[0]!, rival);
  const lost = materialSwing(reply);
  const possible = materialSwing(best);
  // Oynanan hamlenin kendi alışı da hesaba girsin; yoksa eşit değişim "kayıp" görünür.
  const signed = (swing: Swing | null) => (swing ? (swing.side === side ? swing.value : -swing.value) : 0);
  const playedNet = signed(materialSwing([move, ...reply]));

  if (allowedMate) {
    parts.push(`${reply[0] ? `${numbered(reply[0])} ile ` : ""}${sideName(rival)} ${allowedMate > 1 ? `${allowedMate} hamlede ` : ""}mat ediyor.`);
  } else if (lost?.side === rival && playedNet < 0 && playedNet < signed(possible)) {
    const first = reply[0]!;
    parts.push(
      first.captured
        ? `${sideName(rival)}, ${numbered(first)} ile ${lost.phrase} kazanıyor.`
        : `${numbered(first)} sonrasında ${sideName(rival)}, ${lost.phrase} kazanıyor.`,
    );
  }

  if (missedMate && !mateFor(after.lines[0]!, side)) {
    parts.push(`${numbered(best[0]!)} ile ${missedMate > 1 ? `${missedMate} hamlede ` : ""}mat vardı.`);
  } else if (best[0]) {
    parts.push(
      possible?.side === side && possible.value > playedNet && !allowedMate
        ? `${numbered(best[0])} oynansa ${sideName(side)}, ${possible.phrase} kazanıyordu.`
        : `Daha iyisi ${numbered(best[0])}.`,
    );
  }

  if (grade !== "kusurlu") {
    parts.push(
      shiftText(winChanceFor(before.lines[0]!, side), winChanceFor(after.lines[0]!, side), side, before.lines[0]!, after.lines[0]!),
    );
  }
  return parts.join(" ");
}

function comment(move: Move, grade: Grade, before: PositionEval, after: PositionEval, nameHere?: string): string {
  switch (grade) {
    case "kitap":
      return nameHere ? `Bilinen açılış hamlesi. ${nameHere}.` : "Bilinen açılış hamlesi.";
    case "zorunlu":
      return "Kurallara uygun tek hamle.";
    case "dahiyane":
      return "Materyal feda ediliyor ve motor bunu en güçlü devam olarak onaylıyor.";
    case "harika": {
      const second = before.lines[1] && lineToMoves(move.before, before.lines[1].pv.slice(0, 1))[0];
      return second
        ? `Konumun tek iyi hamlesi. Sıradaki seçenek ${figurine(second.san)} belirgin biçimde daha zayıf (${formatScore(before.lines[1]!)}).`
        : "Konumun tek iyi hamlesi.";
    }
    case "eniyi": {
      const mate = mateFor(after.lines[0] ?? {}, move.color);
      if (move.san.endsWith("#")) return "Mat.";
      return mate ? `Motorun ilk tercihi. ${mate > 1 ? `${mate} hamlede mat geliyor` : "Sonraki hamle mat"}.` : "Motorun ilk tercihi.";
    }
    case "mukemmel":
    case "iyi": {
      const best = lineToMoves(move.before, before.lines[0]!.pv.slice(0, 1))[0];
      const intro = grade === "mukemmel" ? "En iyi hamleye çok yakın." : "Sağlam hamle.";
      return best && toUci(best) !== toUci(move) ? `${intro} Motor ${numbered(best)} oynardı.` : intro;
    }
    default:
      return badMoveComment(move, grade, before, after);
  }
}

// --- Rapor -----------------------------------------------------------------

function piecesLeft(fen: string): number {
  return (fen.split(" ")[0]!.match(/[qrbn]/gi) ?? []).length;
}

export function buildReport(moves: Move[], evals: PositionEval[], opening: OpeningInfo | null): Report {
  const chances = evals.map((item) => winChance(item.lines[0]!));
  const accuracies = gameAccuracy(chances, moves.map((move) => move.color));
  const reviews: MoveReview[] = [];
  let phase: Phase = "acilis";

  moves.forEach((move, i) => {
    const before = evals[i]!;
    const after = evals[i + 1]!;
    const side = move.color;
    const left = piecesLeft(move.before);
    if (left <= 6) phase = "oyunsonu";
    else if (phase === "acilis" && (left <= 10 || i >= Math.max(20, opening?.lastBookPly ?? 0))) phase = "ortaoyun";

    const bestChance = winChanceFor(before.lines[0]!, side);
    const playedBest = toUci(move) === before.lines[0]!.pv[0] || move.san.endsWith("#");
    // Aynı hamlenin iki ayrı aramada farklı puanlanması kayıp sayılmaz.
    const loss = playedBest ? 0 : Math.max(0, bestChance - winChanceFor(after.lines[0]!, side));
    const grade = gradeMove({ move, previous: moves[i - 1], before, after, loss, playedBest, inBook: i < (opening?.lastBookPly ?? 0), rivalLoss: reviews[i - 1]?.loss ?? 0 });
    reviews.push({
      ply: i + 1,
      side,
      grade,
      phase,
      loss,
      accuracy: moveAccuracy(loss, 0),
      comment: comment(move, grade, before, after, opening?.nameAt[i]),
    });
  });

  const summary = (side: Side): SideSummary => {
    const own = reviews.filter((review) => review.side === side);
    const counts: SideSummary["counts"] = {};
    const phases: SideSummary["phases"] = {};
    for (const review of own) {
      counts[review.grade] = (counts[review.grade] ?? 0) + 1;
      const bucket = (phases[review.phase] ??= { accuracy: 0, loss: 0, moves: 0 });
      bucket.accuracy += review.accuracy;
      bucket.loss += review.loss;
      bucket.moves++;
    }
    for (const bucket of Object.values(phases)) bucket.accuracy /= bucket.moves;
    return { accuracy: accuracies[side], counts, phases };
  };

  const keyMoments = reviews
    .filter((review) => ["dahiyane", "harika", "hata", "kacan", "vahim"].includes(review.grade))
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, 6)
    .map((review) => review.ply)
    .sort((a, b) => a - b);

  return { opening, moves: reviews, sides: { w: summary("w"), b: summary("b") }, keyMoments };
}

const weight = (review: MoveReview) =>
  review.grade === "dahiyane" ? 40 : review.grade === "harika" ? 12 : review.loss;

interface GradeInput {
  move: Move;
  previous?: Move;
  before: PositionEval;
  after: PositionEval;
  loss: number;
  playedBest: boolean;
  inBook: boolean;
  rivalLoss: number;
}

function gradeMove({ move, previous, before, after, loss, playedBest, inBook, rivalLoss }: GradeInput): Grade {
  if (inBook && loss < 10) return "kitap";
  if (new Chess(move.before).moves().length === 1) return "zorunlu";

  const side = move.color;
  const chanceBefore = winChanceFor(before.lines[0]!, side);
  const chanceAfter = winChanceFor(after.lines[0]!, side);
  const second = before.lines[1] ? winChanceFor(before.lines[1], side) : null;

  if (playedBest || loss < 0.5) {
    const alreadyWon = second !== null && second >= 95;
    if (!alreadyWon && chanceAfter >= 45 && isSacrifice(move)) return "dahiyane";
    const recapture = previous?.captured && previous.to === move.to;
    const freePiece = move.captured && exchangeGain(new Chess(move.before), move.to) >= 2;
    const mates = move.san.endsWith("#");
    if (playedBest && !mates && second !== null && chanceAfter >= 30 && chanceBefore - second >= 12 && !recapture && !freePiece) return "harika";
    return playedBest ? "eniyi" : "mukemmel";
  }
  if (loss < 2) return "mukemmel";
  if (loss < 5) return "iyi";
  if (rivalLoss >= 10 && loss >= 10 && chanceAfter >= 35) return "kacan";
  if (loss < 10) return "kusurlu";
  if (loss < 20) return "hata";
  return "vahim";
}

/** Rapor sahibine tek cümlelik çalışma önerisi. */
export function advice(report: Report, side: Side): string | null {
  const own = report.moves.filter((review) => review.side === side);
  const total = own.reduce((sum, review) => sum + review.loss, 0);
  if (own.length < 5) return null;
  if (total < 25) return "Kayda değer bir hata yok. Bu maçta öğrenilecek şey, rakibin nerede zorlandığı.";
  const phases = Object.entries(report.sides[side].phases) as [Phase, { loss: number; moves: number }][];
  const [worst, data] = phases.sort((a, b) => b[1].loss - a[1].loss)[0]!;
  const share = Math.round((data.loss / total) * 100);
  const single = [...own].sort((a, b) => b.loss - a.loss)[0]!;
  const where = phaseNames[worst].toLocaleLowerCase("tr");
  if (single.loss / total >= 0.5) {
    return `Kaybın yarısından fazlası tek hamleden geldi (${Math.ceil(single.ply / 2)}. hamle). Oyunun geri kalanı bundan çok daha iyiydi.`;
  }
  return `Kaybın yüzde ${share} kadarı ${where} bölümünde. Çalışmaya oradan başla.`;
}
