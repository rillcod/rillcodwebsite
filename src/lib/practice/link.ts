import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signed links for home practice. No login and no table of codes: the link itself says which class
 * plan and week it is for, and cannot be changed to open another.
 */
const secret = () => process.env.PRACTICE_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const sign = (purpose: string, body: Buffer) => createHmac('sha256', secret()).update(`practice:${purpose}:`).update(body).digest().subarray(0, 12);
const packId = (id: string) => Buffer.from(id.replace(/-/g, ''), 'hex');
const readId = (body: Buffer) => body.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

function seal(purpose: string, body: Buffer): string {
  if (!secret()) throw new Error('Practice links are not set up.');
  return Buffer.concat([body, sign(purpose, body)]).toString('base64url');
}
function open(purpose: string, token: string, size: number): Buffer | null {
  if (!secret() || !/^[A-Za-z0-9_-]{20,90}$/.test(token)) return null;
  const all = Buffer.from(token, 'base64url');
  if (all.length !== size + 12) return null;
  const body = all.subarray(0, size);
  return timingSafeEqual(all.subarray(size), sign(purpose, body)) ? body : null;
}

export const classLink = (planId: string, week: number) => seal('class', Buffer.concat([packId(planId), Buffer.from([week])]));
export function readClassLink(token: string): { planId: string; week: number } | null {
  const body = open('class', token, 17);
  return body && { planId: readId(body.subarray(0, 16)), week: body[16] };
}
/** Opens one team's page: their roles and what they do next. */
export const teamLink = (teamId: string) => seal('team', packId(teamId));
export function readTeamLink(token: string): string | null {
  const body = open('team', token, 16);
  return body && readId(body);
}
/** Opens the class fee page of one learner for one term, like 2026-1. */
export function feeLink(learnerId: string, term: string): string {
  const [year, no] = term.split('-').map(Number);
  return seal('fee', Buffer.concat([packId(learnerId), Buffer.from([year - 2000, no])]));
}
export function readFeeLink(token: string): { learnerId: string; term: string } | null {
  const body = open('fee', token, 18);
  return body && { learnerId: readId(body.subarray(0, 16)), term: `${2000 + body[16]}-${body[17]}` };
}
/** Opens the class's activity book, for a parent who prints it. */
export const bookLink = (planId: string) => seal('book', packId(planId));
export function readBookLink(token: string): string | null {
  const body = open('book', token, 16);
  return body && readId(body);
}
/** Opens one person's parent list on their phone, to save it there. It stops working after the time given. */
export function phoneLink(ownerId: string, place: { classId?: string | null; schoolId?: string | null }, until: number): string {
  const at = Buffer.alloc(4); at.writeUInt32BE(Math.floor(until / 1000));
  const id = place.classId ?? place.schoolId;
  return seal('phone', Buffer.concat([packId(ownerId), Buffer.from([place.classId ? 1 : place.schoolId ? 2 : 0]), id ? packId(id) : Buffer.alloc(16), at]));
}
export function readPhoneLink(token: string, now = Date.now()): { ownerId: string; classId: string | null; schoolId: string | null } | null {
  const body = open('phone', token, 37);
  if (!body || body.readUInt32BE(33) * 1000 < now) return null;
  const id = readId(body.subarray(17, 33));
  return { ownerId: readId(body.subarray(0, 16)), classId: body[16] === 1 ? id : null, schoolId: body[16] === 2 ? id : null };
}
/** Given to the device after the name is matched, so the child does not type it every week. */
export const learnerKey = (studentId: string, classId: string) => seal('learner', Buffer.concat([packId(studentId), packId(classId)]));
export function readLearnerKey(token: string): { studentId: string; classId: string } | null {
  const body = open('learner', token, 32);
  return body && { studentId: readId(body.subarray(0, 16)), classId: readId(body.subarray(16)) };
}
