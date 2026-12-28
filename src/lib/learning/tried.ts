/** Enough written for a question about it to make sense. */
export const hasTried = (tried: string): boolean => tried.replace(/[^\p{L}\p{N}]+/gu, '').length >= 6;
