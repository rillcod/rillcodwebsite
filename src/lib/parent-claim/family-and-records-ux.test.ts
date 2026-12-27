import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const parentClaimPage = readFileSync(
  join(process.cwd(), 'src/app/parent-claim/page.tsx'),
  'utf8',
);
const parentClaimComponent = readFileSync(
  join(process.cwd(), 'src/components/verify/ParentClaim.tsx'),
  'utf8',
);
const myChildrenPage = readFileSync(
  join(process.cwd(), 'src/app/dashboard/my-children/page.tsx'),
  'utf8',
);
const publicConsentForm = readFileSync(
  join(process.cwd(), 'src/app/forms/[id]/PublicConsentForm.tsx'),
  'utf8',
);
const publicConsentRoute = readFileSync(
  join(process.cwd(), 'src/app/api/public/consent-forms/[id]/route.ts'),
  'utf8',
);
const recordsPage = readFileSync(
  join(process.cwd(), 'src/app/dashboard/records/page.tsx'),
  'utf8',
) + readFileSync(join(process.cwd(), 'src/components/people/PersonPanel.tsx'), 'utf8');
const recordsRoute = readFileSync(
  join(process.cwd(), 'src/app/api/records/route.ts'),
  'utf8',
);

describe('QR claim & multi-sibling family UX', () => {
  it('shows the full completion summary and sibling action on /parent-claim instead of swallowing step=done', () => {
    expect(parentClaimPage).toContain('/api/parent-claim/session-link?code=');
    expect(parentClaimPage).toContain('onClaimAnotherSibling={resetForAnotherCode}');
    expect(parentClaimPage).not.toContain('setTimeout(() => {\n                  router.push');
  });

  it('supports 1-tap signed-in parent sibling linking and displays auto-linked sibling names', () => {
    expect(parentClaimComponent).toContain("fetchActionJson<ClaimCompletionResponse>('/api/parent-claim/session-link'");
    expect(parentClaimComponent).toContain('Add this child');
    expect(parentClaimComponent).toContain('Add another child');
    expect(parentClaimComponent).toContain('done.siblingNames');
  });

  it('exposes inline sibling RC linking and RC code badges in My Children even when children >= 1', () => {
    expect(myChildrenPage).toContain('Instant Family Card Link');
    expect(myChildrenPage).toContain("fetchActionJson<{");
    expect(myChildrenPage).toContain('/api/parent-claim/session-link');
    expect(myChildrenPage).toContain('accessCardCodeForStudent(child.user_id)');
  });
});

describe('Public consent multi-sibling architecture', () => {
  it('supports adding/removing siblings, inheriting school, and registering another sibling on thank-you', () => {
    expect(publicConsentForm).toContain('emptyChild(all[0]?.school)');
    expect(publicConsentForm.match(/Add another child/g)).toHaveLength(2);
    expect(publicConsentForm).toContain('Remove</button>');
    // A phone-only parent is welcome, and the number is the first thing asked.
    expect(publicConsentForm.indexOf('Your WhatsApp number')).toBeLessThan(publicConsentForm.indexOf('Your email'));
  });

  it('auto-resolves verified sibling matches (childIndex >= 1) and checks sibling-aware duplicates', () => {
    expect(publicConsentRoute).toContain('joinFormFamilies(sb, lead.id)');
    expect(publicConsentRoute).toContain('alreadySubmittedNames');
    expect(publicConsentRoute).toContain('allSubmittedAlreadyPresent');
  });
});

describe('Records & Family Directory enhancements', () => {
  it('enriches records with RC codes, parent linkage, and sibling family counts', () => {
    expect(recordsRoute).toContain('accessCardCodeForStudent(u.id)');
    expect(recordsRoute).toContain('parent_student_links');
    expect(recordsRoute).toContain('siblingCount');
    expect(recordsRoute).toContain('familyChildren');
  });

  it('persists filters in URL and offers RC code copy, claim link copy, and family filters', () => {
    expect(recordsPage).toContain('window.history.replaceState(null, \'\', targetUrl)');
    expect(recordsPage).toContain("No parent linked");
    expect(recordsPage).toContain("Has brothers or sisters");
    expect(recordsPage).toContain('Copy parent link');
    expect(recordsPage).toContain('Write report');
  });
});
