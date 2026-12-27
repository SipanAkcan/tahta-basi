import type { Chess } from "chess.js";
import { winChanceFor } from "./analysis.ts";
import type { Line, Side } from "./types.ts";

export type LevelId = 1 | 2 | 3 | 4 | 5;

/**
 * Botun ne kadar yanılacağı. Bütün kayıplar, analizdeki doğruluk yüzdesinin de dayandığı
 * kazanma şansı puanıyla (0-100) ölçülür.
 */
export interface Style {
  depth: number;
  /** Kaç aday hamle tartılsın */
  width: number;
  /** Sıradan bir hamlede verdiği ortalama kayıp */
  slip: number;
  /** Hamle başına ciddi hata olasılığı ve hatanın büyüklüğü */
  errorRate: number;
  errorSize: [number, number];
  /** Sonuç belliyken en çok kaç santipiyon savurabilir; kazanılmış oyunu bitirebilsin diye */
  waste: number;
  /** Kaç hamlelik matı kaçırmaz */
  mate: number;
}

export interface Level {
  id: LevelId;
  name: string;
  /** Maçlarla ölçülen yaklaşık doğruluk yüzdesi */
  accuracy: number;
  /** null: motor bütün gücüyle oynar */
  style: Style | null;
}

export const levels: Level[] = [
  { id: 1, name: "Rahat", accuracy: 76, style: { depth: 6, width: 20, slip: 6.2, errorRate: 0.28, errorSize: [14, 48], waste: 700, mate: 1 } },
  { id: 2, name: "Dengeli", accuracy: 82, style: { depth: 7, width: 18, slip: 4.8, errorRate: 0.21, errorSize: [12, 40], waste: 500, mate: 1 } },
  { id: 3, name: "Zorlu", accuracy: 86, style: { depth: 8, width: 16, slip: 3.5, errorRate: 0.14, errorSize: [10, 32], waste: 300, mate: 2 } },
  { id: 4, name: "Usta", accuracy: 90, style: { depth: 9, width: 14, slip: 2.6, errorRate: 0.1, errorSize: [8, 26], waste: 200, mate: 3 } },
  { id: 5, name: "Tam güç", accuracy: 99, style: null },
];

export const levelOf = (id: number | undefined): Level => levels.find((level) => level.id === id) ?? levels[4]!;

const pawns = (line: Line, side: Side): number => {
  const sign = side === "w" ? 1 : -1;
  if (line.mate !== undefined) return Math.sign(line.mate * sign) * (3000 - Math.min(99, Math.abs(line.mate)) * 10);
  return Math.max(-2000, Math.min(2000, (line.cp ?? 0) * sign));
};

/**
 * Motorun aday hamleleri arasından, seviyenin yanılma payına en uygun olanı seçer.
 * Önce ne kadar kaybetmeye "razı" olduğu çekilir, sonra kaybı buna en yakın hamle oynanır.
 */
export function chooseMove(lines: Line[], chess: Chess, style: Style, random: () => number = Math.random): string {
  const side = chess.turn();
  const best = lines[0]!;
  const bestMove = best.pv[0]!;
  if (lines.length === 1) return bestMove;

  const history = chess.history({ verbose: true });
  const rival = history.at(-1);
  const own = history.at(-2);
  const mateFor = (line: Line) => (line.mate === undefined ? 0 : line.mate * (side === "w" ? 1 : -1));

  // Acemi oyuncunun bile görmeden geçmediği hamleler: kısa mat ve taş geri alma.
  if (mateFor(best) > 0 && mateFor(best) <= style.mate) return bestMove;
  if (rival?.captured && bestMove.slice(2, 4) === rival.to) return bestMove;

  const bestChance = winChanceFor(best, side);
  const bestPawns = pawns(best, side);
  const settled = Math.abs(bestPawns) > 500;
  const limit = style.errorSize[1] * 1.15;
  const opening = history.length < 16;
  const endgame = !/[qQ]/.test(chess.fen().split(" ")[0]!);

  const options = lines.map((line) => {
    const move = line.pv[0]!;
    const from = move.slice(0, 2);
    const king = chess.get(from as never)?.type === "k";
    const castles = king && Math.abs(move.charCodeAt(0) - move.charCodeAt(2)) === 2;
    const edge = /[ah]/.test(move[2]!);
    // Yanılsa da insan gibi yanılsın: açılışta kenar hamlesi, sebepsiz şah yürüyüşü ve hamleyi geri almak inandırıcı değil.
    const odd = (king && !castles && !endgame ? 5 : 0) + (opening && edge ? 4 : 0) + (own && own.from === move.slice(2, 4) && own.to === from ? 4 : 0);
    return { move, odd, loss: Math.max(0, bestChance - winChanceFor(line, side)), waste: bestPawns - pawns(line, side), mated: mateFor(line) };
  });
  const allowed = options.filter(
    ({ move, loss, waste, mated }) => move === bestMove || (loss <= limit && (!settled || waste <= style.waste) && !(mated < 0 && mated >= -style.mate)),
  );

  // İlk hamlelerde acemi de bildiğini oynar; 1.g4 açıp üçüncü hamlede taş veren bot inandırıcı olmaz.
  const care = history.length < 10 ? 0.3 : 1;
  const [least, most] = style.errorSize;
  const target = random() < style.errorRate * care ? least + (most - least) * random() : -Math.log(1 - random()) * style.slip * care;
  let choice = bestMove;
  let closest = Infinity;
  for (const { move, loss, odd } of allowed) {
    // Küçük pay, eşdeğer hamleler arasında çeşitlilik sağlar.
    const distance = Math.abs(loss - target) + (move === bestMove ? 0 : odd) + random() * (0.3 + style.slip * care * 0.4);
    if (distance < closest) [choice, closest] = [move, distance];
  }
  return choice;
}
