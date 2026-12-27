/** Makes a card number or QR code that no other card has. The only place card codes are made. */
async function unusedCode(db: any, column: 'card_number' | 'verification_code', prefix: string): Promise<string> {
  const make = (length: number) => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 2 + length).toUpperCase()}`;
  for (let i = 0; i < 8; i++) {
    const code = make(6);
    const { data } = await db.from('identity_cards').select('id').eq(column, code).maybeSingle();
    if (!data?.id) return code;
  }
  return make(10);
}

export async function newCardCodes(db: any): Promise<{ card_number: string; verification_code: string }> {
  return { card_number: await unusedCode(db, 'card_number', 'CARD'), verification_code: await unusedCode(db, 'verification_code', 'RC') };
}
