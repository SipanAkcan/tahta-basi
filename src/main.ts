import "@fontsource-variable/onest/wght.css";
import "@fontsource-variable/unbounded/wght.css";
import "@lichess-org/chessground/assets/chessground.base.css";
import "./pieces.css";
import "./style.css";
import { calm } from "./fx.ts";
import { icon } from "./icons.ts";
import { store } from "./lib/store.ts";
import { isMuted, play, setMuted, unlockSoundOnFirstTouch } from "./sound.ts";
import type { View } from "./ui.ts";
import { analyzeView } from "./views/analyze.ts";
import { homeView } from "./views/home.ts";
import { manualView } from "./views/manual.ts";
import { playView } from "./views/play.ts";

const root = document.querySelector<HTMLElement>("#app")!;
const nav = document.querySelector<HTMLElement>(".bar nav")!;
let current: View | null = null;

function route(): void {
  const path = location.hash.slice(1) || "/";
  const record = path === "/analiz" ? store.current() : null;
  if (path === "/analiz" && !record) return void location.replace("#/");

  const swap = () => {
    current?.destroy?.();
    const view = record ? analyzeView(record) : path === "/oyna" ? playView() : path === "/tahta" ? manualView() : homeView();
    current = view;
    root.replaceChildren(view.el);
    document.title = `${view.title} | Tahta Başı`;
    window.scrollTo(0, 0);
    for (const link of nav.querySelectorAll("a")) {
      if (link.hash === `#${path}`) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    placeMarker();
    view.entered?.();
  };

  if (!current || !document.startViewTransition || calm.matches || document.hidden) return swap();
  const transition = document.startViewTransition(swap);
  // Arka arkaya geçişlerde öncekinin iptal edilmesi hata değildir.
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
}

/** Etkin bölümün altındaki ışıklı zemin, seçime doğru kayar. */
function placeMarker(): void {
  const active = nav.querySelector<HTMLElement>("[aria-current]");
  nav.style.setProperty("--x", `${active?.offsetLeft ?? 0}px`);
  nav.style.setProperty("--w", `${active?.offsetWidth ?? 0}px`);
}

const soundButton = document.querySelector<HTMLButtonElement>("#ses")!;
function drawSoundButton(): void {
  const label = isMuted() ? "Sesi aç" : "Sesi kapat";
  soundButton.replaceChildren(icon(isMuted() ? "mute" : "sound"));
  soundButton.title = label;
  soundButton.setAttribute("aria-label", label);
}
soundButton.addEventListener("click", () => {
  setMuted(!isMuted());
  drawSoundButton();
  play("move");
});

unlockSoundOnFirstTouch();
drawSoundButton();
addEventListener("hashchange", route);
addEventListener("resize", placeMarker);
void document.fonts?.ready.then(placeMarker);
route();
