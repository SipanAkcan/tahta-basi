// Chessground'un cburnett taşlarını uygulamanın renklerine boyar; ana tahta ve küçük diyagramlar aynı dosyayı kullanır.
import { readFileSync, writeFileSync } from "node:fs";

const css = readFileSync(new URL("../node_modules/@lichess-org/chessground/assets/chessground.cburnett.css", import.meta.url), "utf8");
const pieces = [...css.matchAll(/piece\.(\w+)\.(\w+)\s*\{\s*background-image:\s*url\(["']?data:image\/svg\+xml;base64,([^"')]+)/g)];
if (pieces.length !== 12) throw new Error(`12 taş bekleniyordu, ${pieces.length} bulundu`);

const looks = {
  white: { top: "#ffffff", bottom: "#ccd6f3", edge: "#28336a", detail: "#28336a" },
  black: { top: "#47548f", bottom: "#161d40", edge: "#0a0f26", detail: "#c3cffa" },
};

const rules = pieces.map(([, role, side, data]) => {
  const { top, bottom, edge, detail } = looks[side];
  const gradient = `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="22" y1="6" x2="22" y2="40"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>`;
  const svg = Buffer.from(data, "base64")
    .toString()
    .replace(/(stroke|fill)="#ececec"/g, `$1="${detail}"`)
    .replace(/fill="#fff"/g, 'fill="url(#g)"')
    .replace(/fill="#000"/g, side === "white" ? `fill="${detail}"` : 'fill="url(#g)"')
    .replace(/stroke="#000"/g, `stroke="${edge}"`)
    // Siyah vezirin tepesindeki toplar kenar çizgisi taşımaz; geçişin açık ucunda soluk kalmasınlar.
    .replace(/<g stroke="none">(?=<circle)/, `<g stroke="none" fill="${edge}">`)
    .replace(/<svg([^>]*)>/, `<svg$1 viewBox="0 0 45 45"${side === "black" ? ' fill="url(#g)"' : ""}>${gradient}`);
  return `.cg-wrap piece.${side}.${role},\n.man.${side}.${role} {\n  background-image: url("data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}");\n}`;
});
writeFileSync(new URL("../src/pieces.css", import.meta.url), `/* scripts/pieces.mjs üretir. Çizimler: Colin M.L. Burnett (GPLv2+), renkler değiştirildi. */\n${rules.join("\n")}\n`);
