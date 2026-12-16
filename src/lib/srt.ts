export interface SubItem {
  start: number;
  end: number;
  text: string;
}

const parseTs = (s: string): number => {
  const m = s.trim().match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/);
  if (!m) return NaN;
  const ms = parseInt(m[4].padEnd(3, "0").slice(0, 3), 10);
  return (m[1] ? parseInt(m[1], 10) * 3600 : 0) + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + ms / 1000;
};

/** Parses SRT and WebVTT. */
export function parseSubs(text: string): SubItem[] {
  const blocks = text.replace(/\r/g, "").replace(/^\uFEFF/, "").split(/\n{2,}/);
  const out: SubItem[] = [];
  for (const b of blocks) {
    const lines = b.split("\n").filter((l) => l.length > 0);
    const idx = lines.findIndex((l) => l.includes("-->"));
    if (idx < 0) continue;
    const [a, bb] = lines[idx].split("-->");
    const start = parseTs(a);
    const end = parseTs(bb.trim().split(/\s+/)[0]);
    if (isNaN(start) || isNaN(end)) continue;
    const content = lines
      .slice(idx + 1)
      .join("\n")
      .replace(/<[^>]+>/g, "");
    out.push({ start, end, text: content });
  }
  return out;
}

const fmt = (t: number) => {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(ms % 1000, 3)}`;
};

export function toSrt(items: SubItem[]): string {
  return items.map((it, i) => `${i + 1}\n${fmt(it.start)} --> ${fmt(it.end)}\n${it.text}\n`).join("\n");
}
