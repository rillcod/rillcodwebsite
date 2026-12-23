import { describe, expect, it } from 'vitest';
import { joinPrintableDocuments, paperWidthPx } from './join-documents';

const page = (size: string, text: string) =>
  `<html><head><style>@page { size: A4 ${size}; margin: 9mm; @bottom-left{content:"Ref"} } body{color:red} .doc-body, tbody td{padding:1px}</style></head><body><p>${text}</p><script>print()</script></body></html>`;

describe('joinPrintableDocuments', () => {
  const out = joinPrintableDocuments('All <terms>', [page('portrait', 'First'), page('landscape', 'Second')]);

  it('keeps every document in order, each starting on a new page', () => {
    expect(out.indexOf('First')).toBeLessThan(out.indexOf('Second'));
    expect(out.match(/break-before:page/g)).toHaveLength(1);
  });

  it('keeps each paper orientation and limits styles to their own document', () => {
    expect(out).toContain('@page joined-doc-1 { size: A4 portrait');
    expect(out).toContain('@page joined-doc-2 { size: A4 landscape');
    expect(out).toContain(':scope{color:red}');
    expect(out).toContain('.doc-body, tbody td{padding:1px}');
  });

  it('never carries over print scripts', () => {
    expect(out).not.toContain('<script');
    expect(out).toContain('All &lt;terms&gt;');
  });
});

describe('paper width in the preview', () => {
  it('keeps a portrait statement portrait beside a landscape settlement', () => {
    const out = joinPrintableDocuments('Set', [page('portrait', 'SBS'), page('landscape', 'SET')]);
    expect(out).toMatch(/@media screen\{\.joined-doc-1\{[^}]*width:210mm !important/);
    expect(out).toMatch(/@media screen\{\.joined-doc-2\{[^}]*width:297mm !important/);
  });

  it('reads the frame width from the document itself', () => {
    expect(paperWidthPx(page('portrait', 'a'))).toBe(794);
    expect(paperWidthPx(joinPrintableDocuments('Set', [page('portrait', 'a'), page('landscape', 'b')]))).toBe(1123);
    expect(paperWidthPx('<p>no page size</p>')).toBeNull();
  });
});
