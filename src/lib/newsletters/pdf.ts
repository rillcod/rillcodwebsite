import { withoutScripts } from '@/lib/print/print-document';
import { newsletterFileName, newsletterHtml, PAGE_HEIGHT, PAGE_WIDTH, pageCuts, type NewsletterPage } from './document';

const MARGIN = 60;

/** Makes the newsletter PDF on this device, with page ends between lines and never through them. */
export async function newsletterPdf(page: NewsletterPage): Promise<File> {
  const [{ toCanvas }, { default: JsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:0;top:0;width:${PAGE_WIDTH}px;height:${PAGE_HEIGHT}px;border:0;opacity:0.001;pointer-events:none;z-index:-1;`;
  document.body.appendChild(frame);
  try {
    // Two columns only read correctly inside one page, so a PDF is always one column.
    const html = newsletterHtml({ ...page, twoColumns: false, assetBase: window.location.origin });
    await new Promise<void>((resolve) => { frame.onload = () => resolve(); frame.srcdoc = withoutScripts(html); });
    const doc = frame.contentDocument!;
    await doc.fonts?.ready;
    await Promise.all(Array.from(doc.images).map((img) => img.decode().catch(() => { img.style.display = 'none'; })));

    const total = Math.ceil(doc.body.getBoundingClientRect().height);
    frame.style.height = `${total}px`;
    const parts = Array.from(doc.querySelectorAll('.nl-header,.nl-title,.nl-body>:not(ul):not(ol):not(.nl-gap),.nl-body li,.nl-footer'));
    const blocks = parts.map((part, index) => {
      const { top, bottom } = part.getBoundingClientRect();
      // A heading stays with the line under it.
      const next = /^H[2-4]$/.test(part.tagName) ? parts[index + 1]?.getBoundingClientRect() : undefined;
      return { top, bottom: next && next.height < PAGE_HEIGHT / 3 ? next.bottom : bottom };
    });
    // The page's own top and bottom margin is left out, then added back on every sheet.
    const pages = pageCuts(blocks.map((b) => ({ top: b.top - MARGIN, bottom: b.bottom - MARGIN })), total - MARGIN * 2, PAGE_HEIGHT - MARGIN * 2);
    const ratio = total > PAGE_HEIGHT * 4 ? 1.25 : 2;
    const picture = await toCanvas(doc.body, { pixelRatio: ratio, width: PAGE_WIDTH, height: total, backgroundColor: '#ffffff' });

    const pdf = new JsPDF({ orientation: 'portrait', unit: 'px', format: [PAGE_WIDTH, PAGE_HEIGHT], hotfixes: ['px_scaling'] });
    pages.forEach(({ start, end }, index) => {
      if (index > 0) pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT], 'portrait');
      const height = Math.max(1, end - start);
      const slice = document.createElement('canvas');
      slice.width = picture.width;
      slice.height = Math.ceil(height * ratio);
      const ink = slice.getContext('2d')!;
      ink.fillStyle = '#ffffff';
      ink.fillRect(0, 0, slice.width, slice.height);
      ink.drawImage(picture, 0, Math.round((start + MARGIN) * ratio), picture.width, slice.height, 0, 0, picture.width, slice.height);
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, MARGIN, PAGE_WIDTH, slice.height / ratio);
    });
    return new File([pdf.output('blob')], newsletterFileName(page.title), { type: 'application/pdf' });
  } finally {
    frame.remove();
  }
}

export function saveFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
