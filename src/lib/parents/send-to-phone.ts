/** iPads call themselves Macs, but a Mac has no touch screen. */
export function isApplePhone(nav: { userAgent: string; platform?: string; maxTouchPoints?: number }): boolean {
  return /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
}

/**
 * Hands a contact file to the phone. An iPhone does not download files well from an app on the home screen,
 * so there it opens the share window, where Contacts adds everyone at once. Other phones get a download.
 * Must run on the tap itself. False means the person closed the window, so nothing was saved.
 */
export async function sendContactsToPhone(text: string, title: string): Promise<boolean> {
  const name = `${title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'parents'}.vcf`;
  if (isApplePhone(navigator)) {
    const file = new File([text], name, { type: 'text/vcard' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; }
      catch (error) { if ((error as Error)?.name === 'AbortError') return false; }
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/vcard;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20_000);
  return true;
}
