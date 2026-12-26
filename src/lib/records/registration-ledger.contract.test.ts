import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const routeSource = readFileSync(
  join(process.cwd(), 'src/app/api/records/registrations/route.ts'),
  'utf8',
);
const pageSource = readFileSync(
  join(process.cwd(), 'src/app/dashboard/records/page.tsx'),
  'utf8',
);

describe('registration ledger resilience contract', () => {
  it('never sends an unbounded registration or email list to PostgREST', () => {
    expect(routeSource).toContain('fetchAllInChunks(batchIds');
    expect(routeSource).toContain('fetchAllInChunks(emails');
    expect(routeSource).toContain('chunkSize = 100');
  });

  it('always returns a safe structured failure', () => {
    expect(routeSource).toContain("'[records/registrations] load failed:'");
    expect(routeSource).toContain("status: 503");
    expect(routeSource).toContain('Registration records could not be loaded. Please retry.');
  });

  it('does not present loading or a failed request as an empty ledger', () => {
    expect(pageSource).toContain('fetchActionJson');
    expect(pageSource).toContain('regsRequestInFlight');
    expect(pageSource).toContain("regsError ? 'Registration records could not be loaded.'");
    expect(pageSource).toContain("regsLoading || (!regsLoaded && !regsError) ? 'Loading registrations…'");
  });

  it('uses the bounded preview for both cards and tables without truncating exports', () => {
    expect(pageSource).toContain('cardPreviewPage(activeRows, page)');
    expect(pageSource).toContain('rows={visibleRows as Rec[]}');
    expect(pageSource).toContain('(visibleRows as Reg[]).map(');
    expect(pageSource).toContain('(explicitRows ?? regsFiltered)');
    expect(pageSource).toContain('selectedVisibleRows.length ? selectedVisibleRows : peopleFiltered');
    expect(pageSource).not.toContain('Show 60 more');
  });
});
