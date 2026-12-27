import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { generateTextFreeFirst } from '@/lib/ai/text-free-first';
import { askAboutPicture } from '@/lib/ai/read-picture';
import {
  addMissingRows,
  rowsFromAi,
  rowsFromText,
  splitForAi,
  type ExtractContext,
  type ExtractedFinanceRow,
  type ExtractedTerm,
} from '@/lib/finance/extract-finance-rows';

export const maxDuration = 300;

const SYSTEM_PROMPT = [
  'You read school fee payment records for Rillcod Technologies (Nigeria) and copy them out exactly.',
  'Return EVERY learner payment row in the document. Copy what is written: never invent a name, class, fee, receipt number or date.',
  '- student_name: full name. Join surname, first name and other names when they are in separate columns. Skip headings, totals and blank lines.',
  '- class_label: Nigerian class name (Nursery 1-3, Reception, Basic 1-6, JSS 1-3, SS 1-3), keeping an arm letter if written (Basic 4A). When rows sit under a class heading, use that heading. Empty string if not written.',
  '- term_number: "1", "2" or "3" only when written on the row or in a heading above it, otherwise empty string.',
  '- academic_year: first year of the session ("2025" for 2025/2026) only when written, otherwise empty string.',
  '- amount: fee paid as a number with no commas. 0 when blank. Teller, POS and receipt numbers are NOT amounts.',
  '- receipt_no: exactly as written, keeping leading zeros. Empty string if absent.',
  '- payment_date: YYYY-MM-DD. Dates are written day/month/year: 8/12/2025 means 2025-12-08. Empty string if absent.',
  '- If the same learner paid twice with different receipts, return both rows.',
  'Return STRICT JSON ONLY: {"rows":[{"student_name":"","class_label":"","term_number":"","academic_year":"","amount":0,"receipt_no":"","payment_date":""}]}',
].join('\n');

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from('portal_users')
      .select('id, role')
      .eq('id', user.id)
      .maybeSingle();

    if (!profile || !['admin', 'teacher', 'school'].includes(profile.role ?? '')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const files: Array<{ name: string; text: string; imageDataUrl?: string }> = Array.isArray(body?.files)
      ? body.files
          .map((f: any) => ({
            name: String(f?.name || 'Document').trim(),
            text: String(f?.text || '').trim(),
            imageDataUrl: typeof f?.imageDataUrl === 'string' && f.imageDataUrl.startsWith('data:image/')
              ? f.imageDataUrl
              : undefined,
          }))
          .filter((f: { name: string; text: string; imageDataUrl?: string }) => f.text.length >= 5 || Boolean(f.imageDataUrl))
          .slice(0, 12)
      : [];

    if (files.length === 0) {
      return NextResponse.json(
        { error: 'No readable content or image found in the uploaded file(s).' },
        { status: 400 },
      );
    }

    const schoolName = String(body?.schoolName || 'Partner School').trim();
    const defaultYear = String(body?.defaultAcademicYear || new Date().getFullYear()).trim();
    const rawFallbackTerm = String(body?.defaultTerm || '1').trim();
    const defaultTerm: ExtractedTerm = rawFallbackTerm === '2' || rawFallbackTerm === '3' ? rawFallbackTerm : '1';
    const rawForcedTerm = String(body?.forcedTerm || '').trim();
    const forcedTerm: ExtractedTerm | null =
      rawForcedTerm === '1' || rawForcedTerm === '2' || rawForcedTerm === '3' ? rawForcedTerm : null;
    const defaultRate = Number(body?.defaultRate) || 0;

    const allRows: ExtractedFinanceRow[] = [];
    const unread: string[] = [];
    let aiUsed = false;
    let cutShort = false;

    for (const file of files) {
      const ctx: ExtractContext = { fileName: file.name, defaultYear, defaultTerm, forcedTerm, defaultRate };
      const promptFor = (content: string) =>
        [`School: ${schoolName}`, `Filename: ${file.name}`, '', 'DOCUMENT CONTENT:', content || '(see the picture)'].join('\n');

      // 1. Read lists that already have rows and columns directly: exact, and no length limit
      const direct = file.text ? rowsFromText(file.text, ctx) : { rows: [], unread: [] };
      let rows = direct.rows;
      let missed = direct.unread;

      // 2. AI for pictures, for free-form text, and for the lines the direct reading could not make out
      const askAi = async (content: string) => {
        const answer = file.imageDataUrl
          ? await askAboutPicture(file.imageDataUrl, SYSTEM_PROMPT, promptFor(content))
          : (await generateTextFreeFirst(SYSTEM_PROMPT, promptFor(content), true, {
            maxOutputTokens: 8192,
            temperature: 0.1,
            minLength: 15,
            fastFirst: true,
          }))?.text ?? null;
        if (!answer) return null;
        const read = rowsFromAi(answer, ctx);
        if (read.rows.length > 0) aiUsed = true;
        if (read.cutShort) cutShort = true;
        return read.rows;
      };

      if (file.imageDataUrl) {
        rows = addMissingRows(rows, (await askAi(file.text)) ?? []);
      } else if (rows.length < 3) {
        const pieces = splitForAi(file.text);
        const found: ExtractedFinanceRow[] = [];
        for (let i = 0; i < pieces.length; i += 3) {
          const answers = await Promise.all(pieces.slice(i, i + 3).map((p) => askAi(p).catch(() => null)));
          for (const a of answers) if (a) found.push(...a);
        }
        if (found.length >= rows.length) {
          rows = addMissingRows([], found);
          if (found.length > 0) missed = [];
        }
      } else if (missed.length > 0) {
        const title = file.text.split('\n').slice(0, 6).join('\n').slice(0, 600);
        const found = await askAi(`${title}\n\nRows to read:\n${missed.join('\n')}`).catch(() => null);
        if (found) {
          rows = addMissingRows(rows, found);
          // A line counts as read once a learner from it is in the list
          missed = missed.filter((line) => !found.some((r) => line.toLowerCase().includes(r.student_name.split(' ')[0].toLowerCase())));
        }
      }

      allRows.push(...rows);
      unread.push(...missed);
    }

    return NextResponse.json({
      rows: allRows,
      aiUsed,
      unread: unread.slice(0, 50),
      cutShort,
      filesProcessed: files.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to extract finance records.' },
      { status: 500 },
    );
  }
}
