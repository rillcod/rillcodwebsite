import { pageInFrame } from './page-edit';

/**
 * A learner's own website, put online by their teacher.
 *
 * The learner builds it in the Playground. Going online saves a copy, so what the public sees is
 * exactly what the teacher checked, however much the learner changes afterwards. The copy is listed
 * as a showcase item, and `file_url` ties it to the learner's work.
 */
export const SITE_LIMIT = 300_000;
export const siteKey = (projectId: string) => `sites/${projectId}.html`;
export const isSiteKey = (key: unknown): key is string => typeof key === 'string' && /^sites\/[0-9a-f-]{36}\.html$/.test(key);
export const sitePath = (itemId: string) => `/site/${itemId}`;

export const PICTURE_NAME = /^[0-9a-f-]{36}\.webp$/;
export const pictureKey = (name: string) => `sites/pictures/${name}`;

const FILM = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^"'\s<>]*&(?:amp;)?)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/;
/** The YouTube film a page links to. The first one is the main film. */
export const filmIn = (html: string): string | null => html.match(FILM)?.[1] ?? null;
/** How a film is kept in the showcase: always the same short link, so one film is one entry. */
export const filmKey = (film: string) => `https://youtu.be/${film}`;
export const isFilmKey = (key: unknown): key is string => typeof key === 'string' && /^https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}$/.test(key);

/** How a photo or video from the school's gallery is kept in the showcase. */
export const clipKey = (mediaId: string, kind: 'image' | 'video') => `gallery/${mediaId}/${kind}`;
export const clipIn = (key: unknown): { id: string; kind: 'image' | 'video' } | null => {
  const found = typeof key === 'string' ? key.match(/^gallery\/([0-9a-f-]{36})\/(image|video)$/) : null;
  return found && { id: found[1], kind: found[2] as 'image' | 'video' };
};
export const clipPath = (itemId: string) => `/api/showcase/media/${itemId}`;

/** What the learner called the page. */
export const titleIn = (html: string): string => (html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1] ?? '').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/\s+/g, ' ').trim().slice(0, 90);

/**
 * Runs inside the learner's page. A film link plays over the page, since YouTube will not play inside
 * a locked-down frame, and any other link to another site opens in a new tab.
 */
const HELPER = `<script>document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href');var m=h.match(${FILM.toString()});if(m){e.preventDefault();parent.postMessage({film:m[1]},'*')}else if(/^https?:/i.test(h)){a.target='_blank';a.rel='noopener noreferrer'}})</script>`;
export const pageToShow = (html: string) => `${pageInFrame(html, false)}\n${HELPER}`;
