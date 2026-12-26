type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown> | null;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on")) element.addEventListener(key.slice(2), value as EventListener);
    else if (key === "class") element.className = String(value);
    else if (key !== "list" && key in element && !key.startsWith("aria")) (element as unknown as Record<string, unknown>)[key] = value;
    else element.setAttribute(key, value === true ? "" : String(value));
  }
  append(element, children);
  return element;
}

function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (Array.isArray(child)) append(parent, child);
    else if (child !== null && child !== undefined && child !== false) parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function fill(parent: Element, ...children: Child[]): void {
  parent.replaceChildren();
  append(parent, children);
}

export interface View {
  el: HTMLElement;
  title: string;
  /** Ekran sayfaya yerleştikten sonra bir kez çağrılır. */
  entered?: () => void;
  destroy?: () => void;
}

/** Aynı kare içindeki çağrıları tek çizime indirir. */
export function perFrame(draw: () => void): () => void {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      draw();
    });
  };
}

export function choices<T extends string | number>(
  legend: string,
  options: { value: T; label: string }[],
  selected: T,
  onChange: (value: T) => void,
): HTMLFieldSetElement {
  const name = `secim-${Math.random().toString(36).slice(2)}`;
  return h(
    "fieldset",
    { class: "choices" },
    h("legend", null, legend),
    h(
      "div",
      { class: "choice-row" },
      options.map(({ value, label }) =>
        h("label", null, h("input", { type: "radio", name, checked: value === selected, onchange: () => onChange(value) }), h("span", null, label)),
      ),
    ),
  );
}

let toastTimer = 0;
export function toast(message: string): void {
  let box = document.querySelector<HTMLElement>(".toast");
  if (!box) document.body.append((box = h("div", { class: "toast", role: "status" })));
  box.textContent = message;
  box.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => box.classList.remove("on"), 2600);
}

/** Sayıyı sıfırdan değerine doğru saydırır. */
export function countUp(element: HTMLElement, value: number, digits = 0, duration = 1100): void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden) {
    element.textContent = value.toFixed(digits);
    return;
  }
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    element.textContent = (value * (1 - (1 - t) ** 4)).toFixed(digits);
    if (t < 1 && element.isConnected) requestAnimationFrame(tick);
    else element.textContent = value.toFixed(digits);
  };
  element.textContent = (0).toFixed(digits);
  requestAnimationFrame(tick);
}
