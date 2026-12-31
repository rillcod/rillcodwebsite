'use client';

import { useMemo } from 'react';
import { certificatesHtml, certificateSvg, letters, type Paper } from '@/lib/certificates/certificate';
import { printHtml } from '@/lib/print/print-document';

export const printPapers = (papers: readonly Paper[]) => printHtml(certificatesHtml(papers, window.location.origin));

/** The certificate itself, at the width it is given. */
export function CertificatePaper({ paper }: { paper: Paper }) {
  const drawing = useMemo(() => certificateSvg(paper), [paper]);
  // Every word in the drawing is made safe where it is built.
  return <><style href="certificate-letters" precedence="default">{letters()}</style><div className="overflow-hidden rounded-lg border border-border bg-white shadow-sm [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: drawing }} /></>;
}
