const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tight = (value: string) => plain(value).replace(/[^a-z0-9]/g, '');

/** Every word typed is somewhere on the record, in any order. A phone or card code also matches without its spaces. */
export function matchesPerson(values: Array<string | null | undefined>, typed: string): boolean {
  const all = plain(values.filter(Boolean).join(' | '));
  const code = tight(typed);
  return plain(typed).split(/\s+/).every((word) => all.includes(word)) || (code.length >= 4 && values.some((value) => tight(value ?? '').includes(code)));
}
