// Derleme sonrası: motor dosyalarını dist/engine altına koyar ve metin/wasm dosyalarını önceden sıkıştırır.
// Sıkıştırılmış hâller içerik özetiyle önbelleğe alınır; motor değişmedikçe yeniden sıkıştırılmaz.
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

const root = join(import.meta.dirname, "..");
const source = join(root, "node_modules/stockfish/bin");
const cache = join(root, "node_modules/.cache/tahta-basi");
const dist = join(root, "dist");
const target = join(dist, "engine");

await Promise.all([mkdir(target, { recursive: true }), mkdir(cache, { recursive: true })]);
await Promise.all(
  ["stockfish-19", "stockfish-19-lite", "stockfish-19-lite-single"].flatMap((base) => ["js", "wasm"].map((ext) => copyFile(join(source, `${base}.${ext}`), join(target, `${base}.${ext}`)))),
);
await copyFile(join(source, "../Copying.txt"), join(target, "COPYING.txt"));

const encoders = {
  gz: (data) => promisify(gzip)(data, { level: 9 }),
  br: (data) => promisify(brotliCompress)(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }),
};

async function compress(file, data, hash, ext) {
  const stored = join(cache, `${hash}.${ext}`);
  if (!existsSync(stored)) {
    // Yarım kalan yazım önbelleği bozmasın diye önce geçici ada yazılır.
    await writeFile(`${stored}.${process.pid}`, await encoders[ext](data));
    await rename(`${stored}.${process.pid}`, stored);
  }
  await copyFile(stored, `${file}.${ext}`);
}

const large = 20_000_000;
await Promise.all(
  readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(js|css|html|svg|json|wasm|txt)$/.test(entry.name))
    .map(async (entry) => {
      const file = join(entry.parentPath, entry.name);
      const data = await readFile(file);
      if (data.length < 1024) return;
      const hash = createHash("sha256").update(data).digest("hex");
      await Promise.all(["gz", ...(data.length < large ? ["br"] : [])].map((ext) => compress(file, data, hash, ext)));
    }),
);
const size = async (name) => ((await stat(join(target, name))).size / 1e6).toFixed(1);
console.log(`Motor dosyaları hazır: hafif ${await size("stockfish-19-lite.wasm")} MB, tam ${await size("stockfish-19.wasm")} MB`);
