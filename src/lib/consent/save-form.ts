/** Saves on one consent form, and says so when it could not: a lost save left finished forms still asking. */
export async function saveForm(db: any, leadId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await db.from('form_leads').update(patch).eq('id', leadId);
  if (error) throw new Error(`The form could not be saved: ${error.message}`);
}
