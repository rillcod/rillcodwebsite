export type PastedCard = { front: string; back: string; tags?: string[]; difficulty_level?: string; template?: string; notes?: string; front_image_url?: string; back_image_url?: string };

/** Splits rows of a sheet. Commas and new lines inside quotes belong to the words, not to the table. */
function rows(text: string, comma: string): string[][] {
  const out: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === comma) { out[out.length - 1].push(cell.trim()); cell = ''; }
    else if (c === '\n') { out[out.length - 1].push(cell.trim()); cell = ''; out.push([]); }
    else if (c !== '\r') cell += c;
  }
  out[out.length - 1].push(cell.trim());
  return out.filter((row) => row.some(Boolean));
}

const fromObject = (item: any): PastedCard => ({
  front: String(item?.front ?? item?.question ?? '').trim(),
  back: String(item?.back ?? item?.answer ?? '').trim(),
  tags: Array.isArray(item?.tags) ? item.tags.map(String) : [],
  difficulty_level: item?.difficulty_level ?? item?.difficulty,
  template: item?.template,
  notes: item?.notes,
  front_image_url: item?.front_image_url ?? item?.frontImage,
  back_image_url: item?.back_image_url ?? item?.backImage,
});

/**
 * Reads cards from anything a teacher pastes: two columns copied from Excel or Google Sheets, a saved
 * copy of a set, or lines written as "question = answer". It works out which one by itself.
 */
export function readPastedCards(value: unknown): PastedCard[] {
  let cards: PastedCard[] = [];
  const text = typeof value === 'string' ? value.trim() : '';
  if (typeof value !== 'string' || /^[[{]/.test(text)) {
    try {
      const saved = typeof value === 'string' ? JSON.parse(text) : value;
      const list = Array.isArray(saved) ? saved : saved?.cards;
      if (Array.isArray(list)) cards = list.map(fromObject);
    } catch { /* It only began like a saved copy. */ }
  }
  if (!cards.length && text) {
    const lines = text.split('\n').filter((line) => line.trim());
    const mostly = (test: (line: string) => boolean) => lines.filter(test).length * 2 > lines.length;
    if (mostly((line) => line.includes('\t'))) {
      cards = rows(text, '\t').map(([front = '', back = '']) => ({ front, back }));
    } else if (!/^"/.test(text) && !/^front,/i.test(text) && mostly((line) => / = /.test(line))) {
      cards = lines.map((line) => { const at = line.indexOf(' = '); return at < 0 ? { front: '', back: '' } : { front: line.slice(0, at).trim(), back: line.slice(at + 3).trim() }; });
    } else {
      cards = rows(text, ',').map(([front = '', back = '', tags = '', difficulty_level, template, notes, front_image_url, back_image_url]) => ({
        front, back, tags: tags.split(';').map((t) => t.trim()).filter(Boolean), difficulty_level, template, notes, front_image_url, back_image_url,
      }));
    }
    if (/^(front|question)$/i.test(cards[0]?.front ?? '')) cards = cards.slice(1);
  }
  return cards.filter((card) => card.front && card.back);
}
