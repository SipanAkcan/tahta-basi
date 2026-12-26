import { parsePgn, resultOf, newChess, playUci } from "./game.ts";
import type { GameRecord, Result } from "./types.ts";

const api = "https://api.chess.com/pub/player";

export type Outcome = "kazandi" | "kaybetti" | "berabere";
export type Speed = "bullet" | "blitz" | "rapid" | "daily";
export const speedNames: Record<Speed, string> = { bullet: "Bullet", blitz: "Yıldırım", rapid: "Hızlı", daily: "Günlük" };

interface ApiPlayer {
  username: string;
  rating: number;
  result: string;
}
export interface ApiGame {
  uuid: string;
  url: string;
  pgn?: string;
  fen: string;
  rules: string;
  time_class: Speed;
  time_control: string;
  end_time: number;
  white: ApiPlayer;
  black: ApiPlayer;
}

export interface ListedGame {
  id: string;
  fen: string;
  userSide: "w" | "b";
  opponent: string;
  opponentRating: number;
  outcome: Outcome;
  speed: Speed;
  timeControl: string;
  opening: string | null;
  endedAt: Date;
  raw: ApiGame;
}

async function get<T>(url: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error("Chess.com'a ulaşılamadı. İnternet bağlantını kontrol edip yeniden dene.");
  }
  if (response.status === 404) throw new Error("Bu kullanıcı adıyla bir Chess.com hesabı bulunamadı. Yazımı kontrol et.");
  if (response.status === 429) throw new Error("Chess.com çok sık istek aldı. Bir dakika bekleyip yeniden dene.");
  if (!response.ok) throw new Error(`Chess.com yanıt vermedi (kod ${response.status}). Birazdan yeniden dene.`);
  return response.json() as Promise<T>;
}

/** Maç bulunan ayların adresleri, yeniden eskiye. */
export async function fetchMonths(username: string): Promise<string[]> {
  const name = encodeURIComponent(username.trim().toLowerCase());
  const { archives } = await get<{ archives: string[] }>(`${api}/${name}/games/archives`);
  return archives.filter((url) => url.startsWith(`${api}/`)).reverse();
}

export async function fetchMonth(url: string, username: string): Promise<ListedGame[]> {
  const { games } = await get<{ games: ApiGame[] }>(url);
  return listGames(games, username);
}

const drawCodes = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

export function listGames(games: ApiGame[], username: string): ListedGame[] {
  const me = username.trim().toLowerCase();
  return games
    .filter((game) => game.rules === "chess" && game.pgn && /\n\n\s*1\./.test(game.pgn))
    .map((game): ListedGame => {
      const userSide = game.white.username.toLowerCase() === me ? "w" : "b";
      const [own, rival] = userSide === "w" ? [game.white, game.black] : [game.black, game.white];
      return {
        id: game.uuid,
        fen: game.fen,
        userSide,
        opponent: rival.username,
        opponentRating: rival.rating,
        outcome: own.result === "win" ? "kazandi" : drawCodes.has(own.result) ? "berabere" : "kaybetti",
        speed: game.time_class,
        timeControl: formatTimeControl(game.time_control),
        opening: openingFromUrl(/\[ECOUrl "([^"]+)"\]/.exec(game.pgn!)?.[1]),
        endedAt: new Date(game.end_time * 1000),
        raw: game,
      };
    })
    .reverse();
}

/** "…/Caro-Kann-Defense-Two-Knights-5.Qxf3-e6" -> "Caro Kann Defense Two Knights" */
export function openingFromUrl(url?: string): string | null {
  const slug = url?.split("/openings/")[1];
  if (!slug) return null;
  return decodeURIComponent(slug).replace(/-?\d+\.{1,3}.*$/, "").replaceAll("-", " ").trim() || null;
}

/** "600+5" -> "10+5", "60" -> "1 dk", "1/86400" -> "1 gün" */
export function formatTimeControl(value: string): string {
  const daily = /^1\/(\d+)$/.exec(value);
  if (daily) return `${Math.round(Number(daily[1]) / 86400)} gün`;
  const [base = "0", bonus] = value.split("+");
  const seconds = Number(base);
  const minutes = seconds % 60 ? `${seconds} sn` : String(seconds / 60);
  if (bonus) return `${minutes}+${bonus}`;
  return seconds % 60 ? minutes : `${minutes} dk`;
}

const endings: [RegExp, string][] = [
  [/checkmate/i, "Mat"],
  [/resignation/i, "Terk"],
  [/on time/i, "Süre bitti"],
  [/abandon/i, "Oyundan ayrılma"],
  [/agreement/i, "Anlaşmayla beraberlik"],
  [/repetition/i, "Konum tekrarı"],
  [/stalemate/i, "Pat"],
  [/insufficient/i, "Yetersiz materyal"],
  [/50-move/i, "50 hamle kuralı"],
];

export function toRecord(game: ListedGame): GameRecord {
  const parsed = parsePgn(game.raw.pgn!);
  const { white, black } = game.raw;
  let result: Result = parsed.result;
  if (result === "*") {
    const chess = newChess(parsed.startFen);
    parsed.moves.forEach((uci) => playUci(chess, uci));
    result = resultOf(chess)?.result ?? "*";
  }
  return {
    ...parsed,
    id: `chesscom-${game.id}`,
    source: "chesscom",
    white: { name: white.username, rating: white.rating },
    black: { name: black.username, rating: black.rating },
    result,
    userSide: game.userSide,
    date: game.endedAt.toISOString().slice(0, 10),
    timeControl: `${speedNames[game.speed] ?? ""} ${game.timeControl}`.trim(),
    ending: endings.find(([pattern]) => pattern.test(parsed.ending ?? ""))?.[1],
    url: /^https:\/\/www\.chess\.com\//.test(game.raw.url) ? game.raw.url : undefined,
  };
}
