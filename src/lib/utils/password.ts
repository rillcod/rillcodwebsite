/**
 * Canonical temp-password generator for EVERY account in the system (students,
 * parents, staff, school accounts). Simple, memorable, easy to type on phones:
 *   Rillcod@<4 digits>   (e.g. Rillcod@1132)
 */
export function generateTempPassword(): string {
  let num: number;
  if (globalThis.crypto?.getRandomValues) {
    const values = new Uint32Array(1);
    globalThis.crypto.getRandomValues(values);
    num = 1000 + (values[0] % 9000);
  } else {
    num = 1000 + Math.floor(Math.random() * 9000);
  }
  return `Rillcod@${num}`;
}

/**
 * Upgrades legacy lowercase `rillcod@XXXX` and `#`-delimited `Rillcod#XXXX` /
 * `rillcod#XXXX` temporary passwords to canonical `Rillcod@XXXX`.
 */
export function normalizeRillcodTempPassword(password?: string | null): string {
  const clean = String(password ?? '').trim();
  const match = clean.match(/^[Rr]illcod[@#]([A-Za-z0-9]{4,12})$/);
  return match ? `Rillcod@${match[1]}` : clean;
}

/**
 * Returns alternate Rillcod temp-password variants (`@` <-> `#`, `R` <-> `r`)
 * to try seamlessly during login when an account has not yet been synced to
 * canonical `Rillcod@XXXX`. Excludes the exact input string itself.
 */
export function rillcodPasswordAuthCandidates(password?: string | null): string[] {
  const clean = String(password ?? '').trim();
  const match = clean.match(/^[Rr]illcod[@#]([A-Za-z0-9]{4,12})$/);
  if (!match) return [];
  const suffix = match[1];
  const all = [
    `Rillcod@${suffix}`,
    `rillcod@${suffix}`,
    `Rillcod#${suffix}`,
    `rillcod#${suffix}`,
  ];
  return all.filter((candidate) => candidate !== clean);
}

/** Alias — some call sites import this name. */
export const generatePassword = generateTempPassword;
