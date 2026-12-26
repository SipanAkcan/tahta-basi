// Lichess açılış tablosundan (CC0) src/data/openings.json üretir: konum anahtarı -> ad.
import { writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { rawGraph } from "chess-openings-graph";
import { epdKey } from "../src/lib/epd.ts";

const names = [];
const nameIndex = new Map();
const named = {};
const passing = new Set();

for (const opening of Object.values(rawGraph)) {
  const label = `${opening.eco}|${opening.name}`;
  if (!nameIndex.has(label)) {
    nameIndex.set(label, names.length);
    names.push(label);
  }
  const chess = new Chess();
  chess.loadPgn(opening.pgn);
  const moves = chess.history({ verbose: true });
  moves.forEach((move, i) => {
    const key = epdKey(move.after);
    if (i === moves.length - 1) named[key] = nameIndex.get(label);
    else passing.add(key);
  });
}
const book = [...passing].filter((key) => !(key in named));
writeFileSync(new URL("../src/data/openings.json", import.meta.url), JSON.stringify({ names, named, book }));
console.log(`${names.length} açılış adı, ${Object.keys(named).length} adlı konum, ${book.length} ara konum`);
