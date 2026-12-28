'use client';

const PICK = 'flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-border bg-background px-3 text-center text-sm font-semibold text-foreground hover:bg-muted focus-within:ring-2 focus-within:ring-primary';

/** A receipt: snap it now, or choose a picture already on the phone, like a bank screenshot. */
export function ReceiptPick({ picture, status = '', note, disabled = false, onPick }: { picture: string; status?: string; note?: string; disabled?: boolean; onPick: (file: File) => void }) {
  const input = (camera: boolean) => <input type="file" accept="image/*" {...(camera && { capture: 'environment' as const })} className="sr-only" disabled={disabled} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onPick(file); }} />;
  return (
    <div role="group" aria-label="Photo of the receipt" className="space-y-3 rounded-2xl border-2 border-dashed border-border p-3">
      {picture ? <img src={picture} alt="Receipt" className="mx-auto max-h-56 rounded-lg object-contain" /> : <p className="pt-1 text-center font-semibold text-foreground">Photo of the receipt{note && <span className="block text-sm font-normal text-muted-foreground">{note}</span>}</p>}
      {status && <p role="status" className="text-center text-sm font-semibold text-foreground">{status}</p>}
      <div className="grid grid-cols-2 gap-2"><label className={PICK}>{picture ? 'Snap again' : 'Snap it'}{input(true)}</label><label className={PICK}>Choose a picture{input(false)}</label></div>
    </div>
  );
}
