import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { cleanPhoto, hidePlace } from './clean-media';

const part = (name: string, body: string) => { const head = Buffer.alloc(8); head.writeUInt32BE(8 + body.length); head.write(name, 4, 'latin1'); return Buffer.concat([head, Buffer.from(body, 'latin1')]); };

describe('where a photo or video was taken is not kept', () => {
  it('hides the place in a video and changes nothing else', () => {
    const film = Buffer.concat([part('ftyp', 'isom'), part('mdat', 'picture +06.3350+005.6037/ data'), part('moov', 'x\u00a9xyz+06.3350+005.6037/ y +06.3350+005.6037+012.5/ end')]);
    const before = Buffer.from(film);
    const after = hidePlace(film);
    expect(after.length).toBe(before.length);
    const text = after.toString('latin1');
    expect(text).toContain('picture +06.3350+005.6037/ data');
    expect(text).toContain('\u00a9xyz+00.0000+000.0000/ y +00.0000+000.0000+000.0/ end');
  });
  it('leaves a broken or strange file alone', () => {
    for (const body of ['', 'abc', '\0\0\0\0moov', '\0\0\0\u0003abcdxyz']) expect(hidePlace(Buffer.from(body, 'latin1')).toString('latin1')).toBe(body);
  });
  it('drops the hidden information in a photo and makes it smaller', async () => {
    const photo = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#336699' } }).withExif({ IFD0: { Copyright: 'someone' } }).jpeg().toBuffer();
    expect((await sharp(photo).metadata()).exif).toBeDefined();
    const clean = await sharp(await cleanPhoto(photo)).metadata();
    expect(clean.exif).toBeUndefined();
    expect([clean.width, clean.height, clean.format]).toEqual([2000, 1000, 'jpeg']);
  });
});
