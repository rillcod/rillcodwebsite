import QRCode from 'qrcode';
import { partLabel } from '@/lib/academic/course-part';
import { parseGrades } from '@/lib/classes/naming';

/** Everything a certificate says. */
export type Paper = {
  id: string; code: string; number: string; date: string; name: string; course: string; programme: string | null;
  part: number | null; when: string | null; school: string | null;
  /** The child's own grade and part of the school. Empty when the office leaves them off. */
  grade: string | null; section: string | null;
  /** The best project the teacher marked in that part. */
  project: string | null;
};
/** What the office may leave off every certificate. */
export type Shows = { school: { grade: boolean; section: boolean }; special: { grade: boolean; section: boolean } };
/** A special programme takes learners from many grades, so it leaves both off until the office wants them. */
export const SHOWS: Shows = { school: { grade: true, section: false }, special: { grade: false, section: false } };
/** Worked out from the grade, so nobody types it and it can never disagree. */
export function schoolSection(grade: string | null | undefined): string | null {
  const level = parseGrades(grade)[0]?.lvl;
  return level === 'Nursery' ? 'Nursery section' : level === 'Basic' ? 'Primary section' : level === 'JSS' ? 'Junior Secondary section' : level === 'SS' ? 'Senior Secondary section' : null;
}
/** When it was done: the school term, or the special programme's own dates. */
export function whenDone(said: { special?: boolean | null; starts?: string | null; ends?: string | null; term?: string | null; session?: string | null }): string | null {
  if (said.special) return said.starts && said.ends ? `${longDate(said.starts)} to ${longDate(said.ends)}` : said.ends ? `Finished ${longDate(said.ends)}` : null;
  return [said.term, said.session && `${said.session} session`].filter(Boolean).join(', ') || null;
}
/** Rows where the score earns a certificate, nearly earns it, or does not yet. */
export const PASS = 50;
export const NEAR = 40;
export type Standing = 'earned' | 'near' | 'below' | 'unpublished';
export function standing(report: { is_published: boolean | null; overall_score: number | null }, pass = PASS): Standing {
  if (!report.is_published) return 'unpublished';
  const score = report.overall_score ?? 0;
  return score >= pass ? 'earned' : score >= Math.min(NEAR, pass) ? 'near' : 'below';
}

const safe = (text: string) => text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);
const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
/** Lists often hold names in capitals. A certificate writes them as a person would. */
export const properName = (name: string) => {
  const words = tidy(name);
  return words === words.toUpperCase() || words === words.toLowerCase() ? words.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (all) => all.toUpperCase()) : words;
};
/** The biggest letters that still fit the line. Our certificate letters are about half as wide as they are tall. */
const fit = (text: string, most: number, wide: number) => Math.min(most, Math.floor((wide / (Math.max(text.length, 1) * 0.5)) * 2) / 2);
export const longDate = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const checkPath = (code: string) => `/verify/${encodeURIComponent(code)}`;

function qrPath(text: string, x: number, y: number, size: number): string {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const step = size / modules.size;
  let path = '';
  for (let row = 0; row < modules.size; row += 1) for (let column = 0; column < modules.size; column += 1) {
    if (modules.get(row, column)) path += `M${(x + column * step).toFixed(2)} ${(y + row * step).toFixed(2)}h${(step + 0.02).toFixed(2)}v${(step + 0.02).toFixed(2)}h-${(step + 0.02).toFixed(2)}z`;
  }
  return path;
}

const BLUE = '#0b46b8', RED = '#d3121b', INK = '#14213d', SOFT = '#4a566e';
export type Pictures = { logo: string; signature: string };
export const SITE_PICTURES: Pictures = { logo: '/images/logo.png', signature: '/images/signature.png' };
/** The classic letters of the certificate, for a page that draws one. The PDF loads the same letters itself. */
export const letters = (origin = '') => `@font-face{font-family:"Certificate";src:url("${origin}/fonts/garamond-semibold.woff2") format("woff2");font-weight:700}@font-face{font-family:"Certificate";src:url("${origin}/fonts/garamond-italic.woff2") format("woff2");font-weight:400;font-style:italic}`;

/** Fine crossing lines, as on official papers. They make a poor copy easy to see. */
function weave(x: number, y: number, wide: number, tall: number): string {
  let path = '';
  for (let turn = 0; turn < 9; turn += 1) {
    const shift = (turn / 9) * (Math.PI / 6);
    for (let step = 0; step <= 144; step += 1) {
      const angle = (step / 144) * Math.PI * 2, reach = 0.72 + 0.28 * Math.cos(6 * (angle + shift));
      path += `${step ? 'L' : 'M'}${(x + wide * reach * Math.cos(angle)).toFixed(1)} ${(y + tall * reach * Math.sin(angle)).toFixed(1)}`;
    }
  }
  return path;
}
/** The edge of the seal. */
function toothed(x: number, y: number, size: number): string {
  let path = '';
  for (let step = 0; step < 72; step += 1) {
    const angle = (step / 72) * Math.PI * 2, reach = step % 2 ? size : size * 0.93;
    path += `${step ? 'L' : 'M'}${(x + reach * Math.cos(angle)).toFixed(2)} ${(y + reach * Math.sin(angle)).toFixed(2)}`;
  }
  return `${path}Z`;
}

/**
 * The one certificate, A4 on its side. The screen, the printer and the PDF all draw this, so they can
 * never differ. Its frame is the frame of our logo: blue on the left, red on the right.
 */
export function certificateSvg(paper: Paper, pictures: Pictures = SITE_PICTURES, site = 'https://www.rillcod.com'): string {
  const name = properName(paper.name), course = tidy(paper.course);
  const place = [tidy(paper.grade), tidy(paper.section), tidy(paper.school)].filter(Boolean).join(', ');
  const programme = tidy(paper.programme), inside = programme && !/program|bootcamp/i.test(programme) ? `${programme} programme` : programme;
  const work = paper.project ? `Project: ${tidy(paper.project)}` : '';
  const id = `rc-${paper.code.replace(/\W/g, '')}`;
  const middle = 421;
  const line = (x: number, y: number, size: number, text: string, look: string) => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle" ${look}>${safe(text)}</text>`;
  const grand = (fill: string) => `font-family="Certificate" font-weight="bold" fill="${fill}"`;
  const slanted = `font-family="Certificate" font-style="italic" fill="${SOFT}"`;
  const strong = `font-weight="bold" fill="${INK}"`, plain = `fill="${SOFT}"`;
  // What is not known leaves no hole: the lines below move up.
  let y = 340;
  const facts = ([[inside, 14.5, strong], [tidy(paper.when), 13, plain], [place, 13, plain], [work, 13, plain]] as const).filter(([text]) => text)
    .map(([text, size, look]) => { const drawn = line(middle, y, Math.min(size, fit(text, size, 640)), text, look); y += 19; return drawn; }).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 842 595" width="842" height="595" font-family="Roboto, Inter, Arial, sans-serif" role="img" aria-label="${safe(`Certificate for ${name}, ${course}`)}">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${BLUE}"/><stop offset="0.4" stop-color="${BLUE}"/><stop offset="0.6" stop-color="${RED}"/><stop offset="1" stop-color="${RED}"/></linearGradient></defs>
<rect x="0" y="0" width="842" height="595" fill="#ffffff"/>
<path d="${weave(middle, 298, 350, 226)}" fill="none" stroke="#e3e9f6" stroke-width="0.5"/>
<rect x="21" y="21" width="800" height="553" rx="30" fill="none" stroke="url(#${id})" stroke-width="10"/>
<rect x="34" y="34" width="774" height="527" rx="19" fill="none" stroke="${INK}" stroke-width="0.8"/>
<image x="401" y="50" width="40" height="61" preserveAspectRatio="xMidYMid meet" xlink:href="${pictures.logo}"/>
${line(middle, 128, 11.5, 'RILLCOD TECHNOLOGIES', `${strong} letter-spacing="2.4"`)}
${line(middle, 174, 43, 'Certificate of Completion', grand(BLUE))}
${line(middle, 202, 16, 'This certificate is presented to', slanted)}
${line(middle, 249, fit(name, 46, 620), name, grand(INK))}
<rect x="116" y="261.4" width="610" height="1.2" fill="url(#${id})"/>
${line(middle, 285, 16, paper.part ? `for successfully completing ${partLabel(paper.part)} of the course` : 'for successfully completing the course', slanted)}
${line(middle, 317, fit(course, 28, 640), course, grand(INK))}
${facts}
${line(middle, y + 5, 15, `Given on ${longDate(paper.date)}`, slanted)}
<image x="126" y="436" width="108" height="66" preserveAspectRatio="xMidYMax meet" xlink:href="${pictures.signature}"/>
<path d="M90 507H270" stroke="${INK}" stroke-width="0.8"/>
${line(180, 524, 13, 'Osahon J.', strong)}
${line(180, 539, 11, 'Founding Director', plain)}
<path d="${toothed(middle, 487, 48)}" fill="url(#${id})"/>
<circle cx="${middle}" cy="487" r="38.5" fill="#ffffff"/><circle cx="${middle}" cy="487" r="35.5" fill="none" stroke="${INK}" stroke-width="0.7"/>
<image x="406" y="464" width="30" height="46" preserveAspectRatio="xMidYMid meet" xlink:href="${pictures.logo}"/>
<path d="${qrPath(`${site}${checkPath(paper.code)}`, 627, 432, 70)}" fill="#000000"/>
${line(662, 517, 10.5, 'Scan to check this certificate', plain)}
${line(662, 531, 11, paper.code, strong)}
${line(662, 543, 8, paper.number, plain)}
</svg>`;
}

/** Certificates for the printer, one on each page. */
export function certificatesHtml(papers: readonly Paper[], origin: string): string {
  const pictures = { logo: `${origin}${SITE_PICTURES.logo}`, signature: `${origin}${SITE_PICTURES.signature}` };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${papers.length === 1 ? safe(`Certificate ${properName(papers[0].name)}`) : 'Certificates'}</title><style>${letters(origin)}@page{size:A4 landscape;margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0}svg{display:block;width:297mm;height:209.5mm;break-after:page;break-inside:avoid}svg:last-child{break-after:auto}</style></head><body>${papers.map((paper) => certificateSvg(paper, pictures)).join('')}</body></html>`;
}
