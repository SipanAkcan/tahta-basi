import { createReadStream, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";

const engineDir = join(import.meta.dirname, "node_modules/stockfish/bin");
const engineVersion = JSON.parse(readFileSync(join(engineDir, "../package.json"), "utf8")).version;
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
};

/** Geliştirme sırasında motor dosyalarını doğrudan npm paketinden sunar. */
const serveEngine: Plugin = {
  name: "serve-engine",
  configureServer(server) {
    server.middlewares.use("/engine", (req, res, next) => {
      const name = (req.url ?? "").split("?")[0]!.slice(1);
      if (!/^stockfish-19[a-z-]*\.(js|wasm)$/.test(name)) return next();
      for (const [key, value] of Object.entries(isolation)) res.setHeader(key, value);
      res.setHeader("Content-Type", name.endsWith(".js") ? "text/javascript" : "application/wasm");
      createReadStream(join(engineDir, name)).pipe(res);
    });
  },
};

export default defineConfig({
  plugins: [serveEngine],
  define: {
    __ENGINE_VERSION__: JSON.stringify(engineVersion),
    __FULL_ENGINE_BYTES__: statSync(join(engineDir, "stockfish-19.wasm")).size,
  },
  server: { headers: isolation },
  build: { target: "es2022" },
});
