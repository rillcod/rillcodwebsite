import { describe, expect, it } from 'vitest';
import { joinPrintableDocuments } from './join-documents';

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
