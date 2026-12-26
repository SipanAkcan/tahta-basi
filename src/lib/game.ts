import { Chess, type Move, type PieceSymbol } from "chess.js";
import type { GameRecord, Result, Side } from "./types.ts";

export type { Move, PieceSymbol };

export const sideName = (side: Side): string => (side === "w" ? "Beyaz" : "Siyah");
export const other = (side: Side): Side => (side === "w" ? "b" : "w");

export function toUci(move: Pick<Move, "from" | "to" | "promotion">): string {
  return move.from + move.to + (move.promotion ?? "");
}

export function playUci(chess: Chess, uci: string): Move {
  return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

export function newChess(startFen?: string): Chess {
  return startFen ? new Chess(startFen) : new Chess();
}

/** Kaydı baştan oynatır; her hamle öncesi ve sonrası konumla birlikte döner. */
export function expand(record: Pick<GameRecord, "startFen" | "moves">): Move[] {
  const chess = newChess(record.startFen);
  return record.moves.map((uci) => playUci(chess, uci));
}

/** UCI devam yolunu SAN hamlelerine çevirir; geçersiz hamlede durur. */
export function lineToMoves(fen: string, pv: string[]): Move[] {
  const chess = new Chess(fen);
  const moves: Move[] = [];
  for (const uci of pv) {
    try {
      moves.push(playUci(chess, uci));
    } catch {
      break;
    }
  }
  return moves;
}

const figures: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘" };

/** Taş harfleri dile göre değiştiği için (K: şah mı kale mi?) hamleler figürle yazılır. */
export function figurine(san: string): string {
  return san.replace(/[KQRBN]/g, (letter) => `${figures[letter]}\uFE0E`);
}

export function moveNumber(fen: string): string {
  const [, turn, , , , number] = fen.split(" ");
  return `${number}${turn === "w" ? "." : "…"}`;
}

/** "14.♘xe5" ya da "14…♘xe5" */
export function numbered(move: Move): string {
  return moveNumber(move.before) + figurine(move.san);
}

export function resultOf(chess: Chess): { result: Result; reason: string } | null {
  if (chess.isCheckmate()) return { result: chess.turn() === "w" ? "0-1" : "1-0", reason: "Mat" };
  if (chess.isStalemate()) return { result: "1/2-1/2", reason: "Pat" };
  if (chess.isInsufficientMaterial()) return { result: "1/2-1/2", reason: "Yetersiz materyal" };
  if (chess.isThreefoldRepetition()) return { result: "1/2-1/2", reason: "Üç kez konum tekrarı" };
  if (chess.isDraw()) return { result: "1/2-1/2", reason: "50 hamle kuralı" };
  return null;
}

export function parseClock(text: string): number | null {
  const match = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(text);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null;
}

export function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  if (h) return `${h}:${String(m).padStart(2, "0")}:${s}`;
  return seconds < 20 ? `${m}:${s}.${Math.floor((seconds % 1) * 10)}` : `${m}:${s}`;
}

/** PGN'in ilk maçını kayda çevirir. Okunamazsa kullanıcıya gösterilecek bir hata fırlatır. */
export function parsePgn(pgn: string): Omit<GameRecord, "id" | "source"> {
  const chess = new Chess();
  try {
    chess.loadPgn(firstGame(pgn));
  } catch (error) {
    throw new Error("Bu PGN okunamadı. Hamlelerin eksiksiz kopyalandığını kontrol et.", { cause: error });
  }
  const history = chess.history({ verbose: true });
  if (!history.length) throw new Error("Bu metinde hamle bulunamadı. PGN'in tamamını yapıştır.");
  const headers = chess.getHeaders() as Record<string, string | null | undefined>;
  const clean = (value?: string | null) => (value && !/^\?+$/.test(value) ? value : undefined);
  const rating = (value?: string | null) => (value && Number(value) > 0 ? Number(value) : undefined);
  const comments = new Map(chess.getComments().map(({ fen, comment }) => [fen, comment]));
  const clocks = history.map((move) => parseClock(comments.get(move.after) ?? ""));
  const result = headers.Result;
  const date = clean(headers.UTCDate ?? headers.Date);
  return {
    startFen: headers.FEN || undefined,
    moves: history.map(toUci),
    clocks: clocks.some((clock) => clock !== null) ? clocks : undefined,
    white: { name: clean(headers.White) ?? "Beyaz", rating: rating(headers.WhiteElo) },
    black: { name: clean(headers.Black) ?? "Siyah", rating: rating(headers.BlackElo) },
    result: result === "1-0" || result === "0-1" || result === "1/2-1/2" ? result : (resultOf(chess)?.result ?? "*"),
    date: date && /^\d{4}\.\d{2}\.\d{2}$/.test(date) ? date.replaceAll(".", "-") : undefined,
    timeControl: clean(headers.TimeControl),
    ending: clean(headers.Termination),
    url: clean(headers.Link),
  };
}

function firstGame(pgn: string): string {
  const text = pgn.replace(/\r\n?/g, "\n").trim();
  const starts = [...text.matchAll(/^\[Event /gm)].map((match) => match.index);
  return starts.length > 1 ? text.slice(starts[0], starts[1]) : text;
}

export function toPgn(record: GameRecord): string {
  const chess = newChess(record.startFen);
  record.moves.forEach((uci) => playUci(chess, uci));
  chess.setHeader("White", record.white.name);
  chess.setHeader("Black", record.black.name);
  chess.setHeader("Result", record.result);
  if (record.date) chess.setHeader("Date", record.date.replaceAll("-", "."));
  if (record.white.rating) chess.setHeader("WhiteElo", String(record.white.rating));
  if (record.black.rating) chess.setHeader("BlackElo", String(record.black.rating));
  return chess.pgn();
}
