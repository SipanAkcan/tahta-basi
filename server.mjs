// Statik sunucu. Çok çekirdekli motor SharedArrayBuffer ister; bunun için her yanıt
// COOP/COEP başlıklarıyla gitmek zorunda.
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, relative, sep } from "node:path";
import { pipeline } from "node:stream";

const root = join(import.meta.dirname, "dist");
const port = Number(process.env.PORT) || 3000;

if (!existsSync(join(root, "index.html"))) {
  console.error("dist/ bulunamadı. Önce `npm run build` çalıştırın.");
  process.exit(1);
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const baseHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "connect-src 'self' blob: https://api.chess.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
};

// Yalnızca başlangıçta listelenen dosyalar sunulur; istek yolu dosya sistemine hiç değmez.
const files = new Map();
for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || /\.(br|gz)$/.test(entry.name)) continue;
  const path = join(entry.parentPath, entry.name);
  const variants = { identity: { path, size: statSync(path).size } };
  for (const [encoding, suffix] of [["br", ".br"], ["gzip", ".gz"]]) {
    if (existsSync(path + suffix)) variants[encoding] = { path: path + suffix, size: statSync(path + suffix).size };
  }
  files.set(`/${relative(root, path).split(sep).join("/")}`, { type: types[extname(path)] ?? "application/octet-stream", variants });
}

const server = createServer((req, res) => {
  const send = (status, headers, body) => {
    res.writeHead(status, { ...baseHeaders, ...headers });
    res.end(req.method === "HEAD" ? undefined : body);
  };
  if (req.method !== "GET" && req.method !== "HEAD") return send(405, { Allow: "GET, HEAD" });

  const pathname = (req.url ?? "/").split("?")[0];
  if (pathname === "/saglik") return send(200, { "Content-Type": "text/plain" }, "ok");

  const file = files.get(pathname === "/" ? "/index.html" : pathname);
  if (!file) return send(404, { "Content-Type": "text/plain; charset=utf-8" }, "Sayfa bulunamadı");

  const accepted = String(req.headers["accept-encoding"] ?? "");
  const encoding = ["br", "gzip"].find((name) => file.variants[name] && accepted.includes(name)) ?? "identity";
  const variant = file.variants[encoding];
  const cache = pathname.startsWith("/assets/")
    ? "public, max-age=31536000, immutable"
    : pathname.startsWith("/engine/")
      ? "public, max-age=604800"
      : "no-cache";

  res.writeHead(200, {
    ...baseHeaders,
    "Content-Type": file.type,
    "Content-Length": variant.size,
    "Cache-Control": cache,
    Vary: "Accept-Encoding",
    ...(encoding === "identity" ? {} : { "Content-Encoding": encoding }),
  });
  if (req.method === "HEAD") return res.end();
  pipeline(createReadStream(variant.path), res, () => {});
});

server.listen(port, "0.0.0.0", () => console.log(`Tahta Başı ${port} portunda çalışıyor`));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
