import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /(?<!\.test)\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

describe('answers on a consent form', () => {
  it('are never saved with an updated_at, which that table does not have: the whole save was lost without a word', () => {
    const wrong = files('src').flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return [...text.matchAll(/from\(['"]form_leads['"]\)[\s\S]{0,60}?\.(?:update|insert|upsert)\(/g)].flatMap((m) => {
        let end = m.index + m[0].length;
        const start = end;
        for (let depth = 1; depth && end < text.length; end += 1) depth += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0;
        return /\bupdated_at\b/.test(text.slice(start, end)) ? [`${file}:${text.slice(0, m.index).split('\n').length}`] : [];
      });
    });
    expect(wrong).toEqual([]);
  });
});
