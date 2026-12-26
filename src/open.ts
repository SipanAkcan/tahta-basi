import { store } from "./lib/store.ts";
import type { GameRecord } from "./lib/types.ts";

/** Maçı analiz ekranında açar. `from` verilirse o küçük tahta büyüyerek ana tahtaya dönüşür. */
export function openAnalysis(record: GameRecord, from?: HTMLElement | null): void {
  store.setCurrent(record);
  if (from) {
    for (const board of document.querySelectorAll<HTMLElement>(".board")) board.style.viewTransitionName = "none";
    from.style.viewTransitionName = "tahta";
  }
  if (location.hash === "#/analiz") dispatchEvent(new HashChangeEvent("hashchange"));
  else location.hash = "#/analiz";
}

export const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const today = (): string => new Date().toLocaleDateString("sv-SE");
