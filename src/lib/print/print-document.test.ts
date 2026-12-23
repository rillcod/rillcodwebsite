import { afterEach, describe, expect, it, vi } from 'vitest';
import { printHtml, printWhenReady, withoutScripts } from './print-document';

function fakeWindow(over: Record<string, unknown> = {}) {
  const doc = { readyState: 'complete', images: [] as unknown[], fonts: { ready: Promise.resolve() }, open: vi.fn(), write: vi.fn(), close: vi.fn() };
  return { closed: false, focus: vi.fn(), print: vi.fn(), document: { ...doc, ...over } } as any;
}

afterEach(() => { vi.useRealTimers(); });

describe('print-document', () => {
  it('drops self-printing scripts but keeps the print button', () => {
    const out = withoutScripts('<button onclick="window.print()">P</button><script>window.onload=()=>window.print()</script><p>x</p><script type="a">1</script>');
    expect(out).toBe('<button onclick="window.print()">P</button><p>x</p>');
  });

  it('does not print until every picture is drawn', async () => {
    vi.useFakeTimers();
    let drawn!: () => void;
    const win = fakeWindow({ images: [{ decode: () => new Promise<void>((r) => { drawn = r; }) }] });
    const done = printWhenReady(win);
    await vi.advanceTimersByTimeAsync(3000);
    expect(win.print).not.toHaveBeenCalled();
    drawn();
    await vi.advanceTimersByTimeAsync(200);
    await done;
    expect(win.print).toHaveBeenCalledTimes(1);
  });

  it('still prints when a picture is broken or never arrives', async () => {
    vi.useFakeTimers();
    const win = fakeWindow({ images: [{ decode: () => Promise.reject(new Error('404')) }, { decode: () => new Promise(() => {}) }] });
    void printWhenReady(win);
    await vi.advanceTimersByTimeAsync(10_500);
    expect(win.print).toHaveBeenCalledTimes(1);
  });

  it('does nothing if the window was closed first', async () => {
    const win = fakeWindow();
    win.closed = true;
    await printWhenReady(win);
    expect(win.print).not.toHaveBeenCalled();
  });

  it('prints once, into the window that was reserved', async () => {
    const win = fakeWindow();
    printHtml('<p>a</p><script>window.print()</script>', { win });
    expect(win.document.write).toHaveBeenCalledWith('<p>a</p>');
    await vi.waitFor(() => expect(win.print).toHaveBeenCalledTimes(1));
  });
});
