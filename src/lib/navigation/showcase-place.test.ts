import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

/** The page once sat at an address that sent everyone somewhere else, so nobody ever saw it. */
describe('learners’ work can be reached', () => {
  const redirected = [...read('next.config.ts').matchAll(/source: '(\/[^':]*)'/g)].map((one) => one[1]);
  it('is on the page that people are sent to', () => {
    expect(read('src/app/student-projects/page.tsx')).toContain('onlineFilms()');
    expect(redirected).not.toContain('/student-projects');
  });
  it('has no page or menu link hidden behind a redirect', () => {
    // A page behind a redirect may only pass people on too.
    for (const path of redirected) { const page = `src/app${path}/page.tsx`; if (existsSync(page)) expect(read(page), path).toMatch(/\bredirect\(/); }
    for (const menu of ['Navigation', 'Footer']) for (const path of redirected) expect(read(`src/components/layout/${menu}.tsx`), path).not.toContain(`href: '${path}'`);
  });
});
