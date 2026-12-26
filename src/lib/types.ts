export type Side = "w" | "b";
export type Result = "1-0" | "0-1" | "1/2-1/2" | "*";

/** Değerlendirme her zaman Beyaz açısından: artı Beyaz'ın, eksi Siyah'ın lehine. */
export interface Score {
  cp?: number;
  mate?: number;
}

export interface Line extends Score {
  pv: string[];
}

export interface PositionEval {
  depth: number;
  lines: Line[];
}

export interface Player {
  name: string;
  rating?: number;
}

export interface GameRecord {
  id: string;
  source: "chesscom" | "bot" | "elle" | "pgn" | "ornek";
  startFen?: string;
  /** UCI biçiminde hamleler (e2e4, e7e8q). */
  moves: string[];
  /** Hamleden sonra kalan süre, saniye. */
  clocks?: (number | null)[];
  white: Player;
  black: Player;
  result: Result;
  userSide?: Side;
  date?: string;
  timeControl?: string;
  ending?: string;
  url?: string;
}
