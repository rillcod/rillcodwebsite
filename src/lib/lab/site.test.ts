import { describe, expect, it } from 'vitest';
import { clipIn, clipKey, filmIn, filmKey, isFilmKey, isSiteKey, pageToShow, PICTURE_NAME, siteKey, titleIn } from './site';

const ID = '8b2e7811-4cb3-476f-9a2f-a705714ceb1c';
describe('a learner’s website', () => {
  it('finds the film however the link is written', () => {
    for (const link of ['https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?t=3&amp;v=dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'https://youtube.com/shorts/dQw4w9WgXcQ?x=1'])
      expect(filmIn(`<h1>Film</h1><a href="${link}">Watch</a>`), link).toBe('dQw4w9WgXcQ');
    expect(filmIn('<a href="https://example.com/watch?v=dQw4w9WgXcQ">x</a>')).toBeNull();
    expect(filmIn('<a href="https://youtu.be/PUT-YOUR-FILM-HERE">x</a>')).toBeNull();
  });
  it('keeps one film as one link, however it was pasted', () => {
    const keys = ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=9'].map((link) => filmKey(filmIn(link)!));
    expect(new Set(keys).size).toBe(1);
    expect(isFilmKey(keys[0])).toBe(true);
    expect(isFilmKey('https://youtu.be/dQw4w9WgXcQ"><script>')).toBe(false);
  });
  it('knows a class photo or video, and nothing else', () => {
    expect(clipIn(clipKey(ID, 'video'))).toEqual({ id: ID, kind: 'video' });
    for (const key of [`gallery/${ID}`, `gallery/../${ID}/image`, `gallery/${ID}/image/x`, siteKey(ID), null]) expect(clipIn(key)).toBeNull();
  });
  it('takes the name from the page itself', () => {
    expect(titleIn('<html><head><title>\n The Night Market &amp; Me </title></head></html>')).toBe('The Night Market & Me');
    expect(titleIn('<h1>No title</h1>')).toBe('');
  });
  it('opens only saved copies of learners’ pages', () => {
    expect(isSiteKey(siteKey(ID))).toBe(true);
    for (const key of ['reports/a.html', `sites/../${ID}.html`, `sites/pictures/${ID}.webp`, null]) expect(isSiteKey(key)).toBe(false);
    expect(PICTURE_NAME.test(`${ID}.webp`)).toBe(true);
    expect(PICTURE_NAME.test(`../${ID}.webp`)).toBe(false);
  });
  it('keeps the page as written and adds a helper that is valid code', () => {
    const page = pageToShow('<h1>Hi</h1>');
    expect(page).toContain('<h1>Hi</h1>');
    const codes = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((one) => one[1]);
    expect(codes).toHaveLength(2);
    for (const code of codes) expect(() => new Function(code)).not.toThrow();
  });
});
