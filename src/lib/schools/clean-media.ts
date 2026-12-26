import 'server-only';
import sharp from 'sharp';

/** A photo off a phone: made a sensible size, turned the right way up, and without the place it was taken. */
export const cleanPhoto = (file: Buffer) =>
  sharp(file, { limitInputPixels: 80_000_000 }).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();

const PLACE = /[+-]\d{2}\.\d{2,}[+-]\d{3}\.\d{2,}(?:[+-][\d.]+)?(?:CRS[\w.]+)?\//g;

/**
 * Phones write where a video was taken inside its information part, as "+06.3350+005.6037/".
 * The numbers become zeros in place, so nothing moves and the video still plays.
 */
export function hidePlace(video: Buffer): Buffer {
  for (let at = 0; at + 8 <= video.length;) {
    let size = video.readUInt32BE(at);
    const name = video.toString('latin1', at + 4, at + 8);
    if (size === 1 && at + 16 <= video.length) size = Number(video.readBigUInt64BE(at + 8));
    if (size === 0) size = video.length - at;
    if (size < 8) break;
    if (name === 'moov') {
      const end = Math.min(at + size, video.length);
      for (const found of video.toString('latin1', at, end).matchAll(PLACE)) video.write(found[0].replace(/\d/g, '0'), at + found.index, 'latin1');
    }
    at += size;
  }
  return video;
}
