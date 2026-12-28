/** Photos of paper receipts are kept under their school, so a photo can only be opened by that school's people. */
const FOLDER = 'payments/receipt-photos';
const ENDING: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MOST_BYTES = 6_000_000;

export const receiptPhotoKey = (schoolId: string, id: string, type: string): string | null => (ENDING[type] ? `${FOLDER}/${schoolId}/${id}.${ENDING[type]}` : null);
export const isReceiptPhoto = (key: string, schoolId: string) => new RegExp(`^${FOLDER}/${schoolId.replace(/[^0-9a-f-]/gi, '')}/[0-9a-f-]{36}\\.(jpg|png|webp)$`, 'i').test(key);
export const schoolOfPhoto = (key: string): string | null => key.match(new RegExp(`^${FOLDER}/([0-9a-f-]{36})/[0-9a-f-]{36}\\.(?:jpg|png|webp)$`, 'i'))?.[1] ?? null;
export const receiptPhotoUrl = (key: string) => `/api/finance/who-paid/photo?${new URLSearchParams({ key })}`;
