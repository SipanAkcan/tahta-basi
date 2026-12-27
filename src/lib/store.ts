import type { LevelId } from "./levels.ts";
import type { GameRecord, PositionEval, Side } from "./types.ts";

/** Her şey yalnızca bu tarayıcıda durur. Alan dolarsa ya da kapalıysa uygulama kayıtsız çalışır. */
function read<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(`tahta:${key}`);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    if (value === null) localStorage.removeItem(`tahta:${key}`);
    else localStorage.setItem(`tahta:${key}`, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export interface PlayState {
  id: string;
  moves: string[];
  side: Side;
  seconds: number;
  /** Seviyeler eklenmeden önce başlamış oyunlarda yoktur; onlar tam güçle sürer. */
  level?: LevelId;
}

export interface PlaySettings {
  side: Side | "rastgele";
  level: LevelId;
  seconds: number;
  full: boolean | null;
}

const keepGames = 60;
const keepAnalyses = 40;

export const store = {
  username: () => read<string>("kullanici") ?? "",
  setUsername: (name: string) => write("kullanici", name || null),

  current: () => read<GameRecord>("acik-mac"),
  setCurrent: (record: GameRecord) => write("acik-mac", record),

  play: () => read<PlayState>("suren-oyun"),
  setPlay: (state: PlayState | null) => write("suren-oyun", state),
  playSettings: (): PlaySettings => ({ side: "rastgele", level: 3, seconds: 3, full: null, ...read<Partial<PlaySettings>>("oyun-ayari") }),
  setPlaySettings: (settings: PlaySettings) => write("oyun-ayari", settings),

  draft: () => read<string[]>("elle-taslak") ?? [],
  setDraft: (moves: string[]) => write("elle-taslak", moves.length ? moves : null),

  depth: () => read<number>("derinlik") ?? 18,
  setDepth: (depth: number) => write("derinlik", depth),

  games: () => read<GameRecord[]>("maclar") ?? [],
  saveGame(record: GameRecord) {
    write("maclar", [record, ...store.games().filter((game) => game.id !== record.id)].slice(0, keepGames));
  },
  removeGame: (id: string) => write("maclar", store.games().filter((game) => game.id !== id)),

  analysis(record: GameRecord, depth: number): PositionEval[] | null {
    const evals = read<PositionEval[]>(`analiz:${analysisKey(record, depth)}`);
    return evals?.length === record.moves.length + 1 ? evals : null;
  },
  saveAnalysis(record: GameRecord, depth: number, evals: PositionEval[]) {
    const key = analysisKey(record, depth);
    const order = [key, ...(read<string[]>("analiz-sirasi") ?? []).filter((item) => item !== key)];
    for (const old of order.splice(keepAnalyses)) write(`analiz:${old}`, null);
    while (!write(`analiz:${key}`, evals) && order.length > 1) write(`analiz:${order.pop()}`, null);
    write("analiz-sirasi", order);
  },
};

function analysisKey(record: GameRecord, depth: number): string {
  const text = `${record.startFen ?? ""} ${record.moves.join(" ")}`;
  let hash = 5381;
  let second = 52711;
  for (let i = 0; i < text.length; i++) {
    hash = (Math.imul(hash, 33) ^ text.charCodeAt(i)) >>> 0;
    second = (Math.imul(second, 31) + text.charCodeAt(i)) >>> 0;
  }
  return `${hash.toString(36)}${second.toString(36)}-${depth}`;
}
