import type { Line, PositionEval } from "./types.ts";

export interface SearchRequest {
  startFen?: string;
  moves: string[];
  turn: "w" | "b";
  depth?: number;
  movetime?: number;
  multipv?: number;
  onUpdate?: (result: PositionEval) => void;
}

export interface SearchResult extends PositionEval {
  bestmove: string;
}

const isolated = globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer !== "undefined";
const cores = Math.max(1, navigator.hardwareConcurrency || 4);
const isPhone = matchMedia("(pointer: coarse)").matches;

/** Tek bir Stockfish işçisi. Yeni bir arama, sürmekte olanı durdurup yerine geçer. */
export class Engine {
  readonly ready: Promise<void>;
  nps = 0;
  private readonly worker: Worker;
  private readonly listeners = new Set<(line: string) => void>();
  private running: Promise<unknown> | null = null;
  private ticket = 0;
  private pending = 0;
  private idle: (() => void)[] = [];

  constructor(url: string, options: Record<string, number>) {
    this.worker = new Worker(url);
    this.ready = new Promise((resolve, reject) => {
      const fail = (reason: string) => reject(new Error(reason));
      this.worker.onerror = (event) => fail(event.message || "Motor başlatılamadı");
      this.worker.onmessage = ({ data }) => {
        if (typeof data === "string") for (const listener of [...this.listeners]) listener(data);
      };
      const off = this.listen((line) => {
        if (line === "uciok") {
          for (const [name, value] of Object.entries(options)) this.send(`setoption name ${name} value ${value}`);
          this.send("isready");
        } else if (line === "readyok") {
          off();
          resolve();
        }
      });
      this.send("uci");
    });
  }

  private listen(listener: (line: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private send(command: string): void {
    this.worker.postMessage(command);
  }

  newGame(): void {
    this.send("ucinewgame");
  }

  /** Araya daha yeni bir istek girerse ya da stop() çağrılırsa null döner. */
  async search(request: SearchRequest): Promise<SearchResult | null> {
    this.pending++;
    try {
      return await this.enqueue(request);
    } finally {
      if (--this.pending === 0) this.idle.splice(0).forEach((resolve) => resolve());
    }
  }

  private async enqueue(request: SearchRequest): Promise<SearchResult | null> {
    const ticket = ++this.ticket;
    await this.ready;
    while (this.running) {
      this.send("stop");
      await this.running;
      if (ticket !== this.ticket) return null;
    }
    if (ticket !== this.ticket) return null;

    const run = this.run(request, () => ticket === this.ticket);
    this.running = run;
    const result = await run;
    this.running = null;
    return ticket === this.ticket ? result : null;
  }

  private run(request: SearchRequest, current: () => boolean): Promise<SearchResult> {
    return new Promise((resolve) => {
      const lines: Line[] = [];
      let depth = 0;
      const off = this.listen((text) => {
        if (text.startsWith("info ")) {
          const info = parseInfo(text, request.turn);
          if (!info) return;
          lines[info.multipv - 1] = info.line;
          if (info.nps) this.nps = info.nps;
          if (info.multipv === 1) depth = info.depth;
          if (current()) request.onUpdate?.({ depth, lines: lines.filter(Boolean) });
        } else if (text.startsWith("bestmove")) {
          off();
          resolve({ depth, lines: lines.filter(Boolean), bestmove: text.split(" ")[1] ?? "(none)" });
        }
      });
      const position = request.startFen ? `fen ${request.startFen}` : "startpos";
      const limits = [
        request.depth ? `depth ${request.depth}` : "",
        request.movetime ? `movetime ${request.movetime}` : "",
      ].filter(Boolean);
      this.send(`setoption name MultiPV value ${request.multipv ?? 1}`);
      this.send(`position ${position}${request.moves.length ? ` moves ${request.moves.join(" ")}` : ""}`);
      this.send(`go ${limits.join(" ") || "infinite"}`);
    });
  }

  stop(): void {
    this.ticket++;
    if (this.running) this.send("stop");
  }

  /** Süren arama bitince kapanır. */
  async retire(): Promise<void> {
    if (this.pending > 0) await new Promise<void>((resolve) => this.idle.push(resolve));
    this.terminate();
  }

  terminate(): void {
    this.ticket++;
    this.worker.terminate();
  }
}

function parseInfo(text: string, turn: "w" | "b") {
  const words = text.split(" ");
  const pvAt = words.indexOf("pv");
  const scoreAt = words.indexOf("score");
  if (pvAt < 0 || scoreAt < 0 || words.includes("lowerbound") || words.includes("upperbound")) return null;
  const number = (name: string) => {
    const at = words.indexOf(name);
    return at < 0 ? 0 : Number(words[at + 1]);
  };
  const sign = turn === "w" ? 1 : -1;
  const value = Number(words[scoreAt + 2]) * sign;
  const line: Line = {
    ...(words[scoreAt + 1] === "mate" ? { mate: value } : { cp: value }),
    pv: words.slice(pvAt + 1, pvAt + 13),
  };
  return { line, depth: number("depth"), multipv: number("multipv") || 1, nps: number("nps") };
}

// ---------------------------------------------------------------------------
// Ana motor: bota karşı oyun ve canlı inceleme. Hafif sürümle hemen başlar,
// istenirse arka planda indirilen tam sürümle değişir.

export type EngineKind = "hafif" | "tam";
export interface MainEngineState {
  kind: EngineKind | null;
  threads: number;
  download: number | null;
  error: string | null;
}

const threads = isolated ? Math.min(Math.max(cores - 1, 1), isPhone ? 4 : 12) : 1;
const state: MainEngineState = { kind: null, threads, download: null, error: null };
const watchers = new Set<(state: MainEngineState) => void>();
let main: Promise<Engine> | null = null;
let upgrade: Promise<void> | null = null;

function publish(change: Partial<MainEngineState>): void {
  Object.assign(state, change);
  for (const watcher of watchers) watcher(state);
}

export function watchMainEngine(watcher: (state: MainEngineState) => void): () => void {
  watchers.add(watcher);
  watcher(state);
  return () => watchers.delete(watcher);
}

export const canUseFullEngine = isolated && "caches" in globalThis;
export const prefersFullEngine =
  canUseFullEngine && !isPhone && cores >= 4 && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

export function mainEngine(): Promise<Engine> {
  main ??= (async () => {
    const file = isolated ? "stockfish-19-lite.js" : "stockfish-19-lite-single.js";
    const engine = new Engine(`/engine/${file}`, isolated ? { Threads: threads, Hash: isPhone ? 64 : 256 } : { Hash: 32 });
    await engine.ready;
    publish({ kind: "hafif" });
    return engine;
  })();
  main.catch(() => (main = null));
  return main;
}

/** Tam sürümü (yaklaşık 100 MB) bir kez indirir, tarayıcıda saklar ve ana motorun yerine koyar. */
export function upgradeMainEngine(): Promise<void> {
  if (!canUseFullEngine || state.kind === "tam") return Promise.resolve();
  upgrade ??= (async () => {
    try {
      publish({ download: 0, error: null });
      const wasm = await fullEngineFile((ratio) => publish({ download: ratio }));
      const url = URL.createObjectURL(wasm);
      const engine = new Engine(`/engine/stockfish-19.js#${encodeURIComponent(url)}`, { Threads: threads, Hash: 256 });
      await engine.ready;
      const previous = main;
      main = Promise.resolve(engine);
      publish({ kind: "tam", download: null });
      // Hafif motor bir hamle düşünüyorsa bitirmesine izin ver.
      void previous?.then((old) => old.retire());
    } catch {
      publish({ download: null, error: "Tam motor indirilemedi. Hafif motorla devam ediliyor." });
      upgrade = null;
    }
  })();
  return upgrade;
}

async function fullEngineFile(onProgress: (ratio: number) => void): Promise<Blob> {
  const url = "/engine/stockfish-19.wasm";
  const name = `motor-${__ENGINE_VERSION__}`;
  for (const key of await caches.keys()) if (key.startsWith("motor-") && key !== name) await caches.delete(key);
  const cache = await caches.open(name);
  const cached = await cache.match(url);
  if (cached) return new Blob([await cached.arrayBuffer()], { type: "application/wasm" });

  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const chunks: BlobPart[] = [];
  let received = 0;
  for (const reader = response.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(Math.min(received / __FULL_ENGINE_BYTES__, 1));
  }
  if (received !== __FULL_ENGINE_BYTES__) throw new Error("Eksik indirme");
  const blob = new Blob(chunks, { type: "application/wasm" });
  // Saklama alanı doluysa motor yine de çalışsın; yalnızca bir sonraki sefer yeniden iner.
  await cache.put(url, new Response(blob)).catch(() => {});
  return blob;
}

// ---------------------------------------------------------------------------
// Toplu analiz: konumlar, çekirdek başına bir tek iş parçacıklı motora dağıtılır.

export async function evaluatePositions(
  requests: SearchRequest[],
  onResult: (index: number, result: PositionEval) => void,
  signal: AbortSignal,
): Promise<void> {
  const size = Math.min(requests.length, Math.max(1, Math.min(cores - 1, isPhone ? 3 : 8)));
  const engines = Array.from({ length: size }, () => new Engine("/engine/stockfish-19-lite-single.js", { Hash: 32 }));
  const close = () => engines.forEach((engine) => engine.terminate());
  let next = 0;
  // Ardışık konumlar aynı motora gider; önceki aramanın belleği işe yarasın.
  const blockSize = 4;

  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Durduruldu", "AbortError")), { once: true });
  });
  aborted.catch(() => {});

  try {
    signal.throwIfAborted();
    await Promise.race([
      aborted,
      Promise.all(
        engines.map(async (engine) => {
          await engine.ready;
          while (next < requests.length) {
            const start = next;
            next += blockSize;
            for (let i = start; i < Math.min(start + blockSize, requests.length); i++) {
              const result = await engine.search(requests[i]!);
              if (result && !signal.aborted) onResult(i, { depth: result.depth, lines: result.lines });
            }
          }
        }),
      ),
    ]);
  } finally {
    close();
  }
}
