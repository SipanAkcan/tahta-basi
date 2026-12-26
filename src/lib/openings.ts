import { epdKey } from "./epd.ts";

interface Table {
  names: string[];
  named: Record<string, number>;
  book: Set<string>;
}

let table: Promise<Table> | null = null;

export function loadOpenings(): Promise<Table> {
  table ??= import("../data/openings.json", { with: { type: "json" } }).then(({ default: data }) => ({
    names: data.names,
    named: data.named as Record<string, number>,
    book: new Set(data.book),
  }));
  return table;
}

export interface OpeningInfo {
  eco: string;
  name: string;
  /** Kitapta kalan son hamlenin sırası (1'den başlar). */
  lastBookPly: number;
  /** Her kitap hamlesinden sonra konumun o ana kadarki adı. */
  nameAt: (string | undefined)[];
}

/** Hamle sonrası konumlara bakarak açılışın en ayrıntılı adını ve kitaptan çıkılan yeri bulur. */
export function findOpening(fensAfter: string[], { names, named, book }: Table): OpeningInfo | null {
  let label: string | null = null;
  let lastBookPly = 0;
  const nameAt: (string | undefined)[] = [];
  for (let i = 0; i < fensAfter.length; i++) {
    const key = epdKey(fensAfter[i]!);
    const index = named[key];
    if (index !== undefined) label = names[index]!;
    else if (!book.has(key)) break;
    lastBookPly = i + 1;
    nameAt.push(label?.split("|")[1]);
  }
  if (!label) return null;
  const [eco, name] = label.split("|") as [string, string];
  return { eco, name, lastBookPly, nameAt };
}
