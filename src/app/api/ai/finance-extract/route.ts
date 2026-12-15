import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { generateTextFreeFirst } from '@/lib/ai/text-free-first';
import { modelQueueFor } from '@/lib/ai/model-policy';
import { normalizePaymentDate, parsePaymentUploadText } from '@/lib/finance/parse-payment-upload';
import { normalizeCollectionClass } from '@/lib/billing/class-grouping';

export type ExtractedSection = 'primary' | 'junior_secondary' | 'senior_secondary';
export type ExtractedTerm = '1' | '2' | '3';

export interface AiExtractedFinanceRow {
  student_name: string;
  class_label: string;
  section: ExtractedSection;
  term_number: ExtractedTerm;
  academic_year: string;
  amount: number;
  receipt_no: string;
  payment_date: string;
  source_file: string;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (match ? match[1] : trimmed).trim();
}

function inferSection(classLabel: string, contextText = ''): ExtractedSection {
  // Always trust the student's own class_label first so mixed-section files never misroute
  const cls = (classLabel || '').trim();
  if (cls) {
    if (/\b(sss|ss\s*[1-3]|senior|grade\s*1[0-2]|year\s*1[0-2])\b/i.test(cls)) return 'senior_secondary';
    if (/\b(jss|js\s*[1-3]|junior|grade\s*[7-9]|year\s*[7-9])\b/i.test(cls)) return 'junior_secondary';
    if (/\b(creche|nursery|kg|kindergarten|reception|basic|primary|pry|grade\s*[1-6]|year\s*[1-6])\b/i.test(cls)) return 'primary';
  }
  if (/\b(sss|ss\s*[1-3]|senior\s+sec)\b/i.test(contextText)) return 'senior_secondary';
  if (/\b(jss|js\s*[1-3]|junior\s+sec)\b/i.test(contextText)) return 'junior_secondary';
  return 'primary';
}

function detectExplicitTermBanner(text: string): ExtractedTerm | null {
  const head = text.slice(0, 420);
  if (/\b(?:3rd|third)\s+term\b/i.test(head) || /\bterm\s*[:·-]?\s*(?:3|3rd|third)\b/i.test(head)) return '3';
  if (/\b(?:2nd|second)\s+term\b/i.test(head) || /\bterm\s*[:·-]?\s*(?:2|2nd|second)\b/i.test(head)) return '2';
  if (/\b(?:1st|first)\s+term\b/i.test(head) || /\bterm\s*[:·-]?\s*(?:1|1st|first)\b/i.test(head)) return '1';
  return null;
}

function inferTerm(textHint: string, paymentDateIso: string, fallbackTerm: ExtractedTerm): ExtractedTerm {
  // 1. Explicit term banner/header in the current section chunk ALWAYS wins
  //    (e.g. "THIRD TERM REGISTER (APRIL – JULY 2026)" or "Term: 2026/2027 · First Term")
  const explicit = detectExplicitTermBanner(textHint);
  if (explicit) return explicit;
  // 2. Otherwise trust each student's actual payment date range (Nigerian academic calendar):
  //    Sep–Dec = 1st Term, Jan–Apr = 2nd Term, May–Aug = 3rd Term
  if (/^\d{4}-\d{2}-\d{2}$/.test(paymentDateIso)) {
    const month = parseInt(paymentDateIso.slice(5, 7), 10);
    if (month >= 9 && month <= 12) return '1';
    if (month >= 1 && month <= 4) return '2';
    if (month >= 5 && month <= 8) return '3';
  }
  return fallbackTerm;
}

function inferAcademicYear(textHint: string, paymentDateIso: string, fallbackYear: string): string {
  // 1. Explicit session label like "2025/2026" or "2026/2027" wins (handles early Aug 1st Term payments!)
  const sessionMatch = textHint.match(/\b(20\d{2})\s*[/\-]\s*(20\d{2})\b/);
  if (sessionMatch) return sessionMatch[1];
  // 2. Otherwise pin from payment date (Jan–Aug belongs to prior Sep start year)
  if (/^\d{4}-\d{2}-\d{2}$/.test(paymentDateIso)) {
    const yr = parseInt(paymentDateIso.slice(0, 4), 10);
    const mo = parseInt(paymentDateIso.slice(5, 7), 10);
    return String(mo <= 8 ? yr - 1 : yr);
  }
  return fallbackYear;
}

async function extractRowsFromImageViaVision(
  imageDataUrl: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<string | null> {
  const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '').trim();

  // 1. Try OpenRouter via the central model policy queue, prioritizing vision-capable models first
  if (openRouterKey) {
    const queue = await modelQueueFor({ needsJson: true, intelligence: 'standard' });
    const isVisionCapable = (id: string) =>
      /(gemini|vision|vl|gpt-4o|claude-3|llama-4|pixtral|multimodal)/i.test(id);
    const visionFirst = [
      ...queue.filter(isVisionCapable),
      ...queue.filter((id) => !isVisionCapable(id)),
    ].slice(0, 8);

    for (const model of visionFirst) {
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${openRouterKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            temperature: 0.1,
            max_tokens: 4096,
            messages: [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: [
                  { type: 'text', text: userPrompt },
                  { type: 'image_url', image_url: { url: imageDataUrl } },
                ],
              },
            ],
          }),
        });
        if (!res.ok) continue;
        const json = await res.json().catch(() => ({}));
        const content = String(json?.choices?.[0]?.message?.content || '').trim();
        if (content.length >= 15) return content;
      } catch {
        // try next model
      }
    }
  }

  // 2. Try direct Google Gemini Vision API if configured
  if (geminiKey) {
    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: `${systemPrompt}\n\n${userPrompt}` },
                    { inline_data: { mime_type: match[1], data: match[2] } },
                  ],
                },
              ],
              generationConfig: { temperature: 0.1, maxOutputTokens: 4096 },
            }),
          },
        );
        if (res.ok) {
          const json = await res.json().catch(() => ({}));
          const text = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
          if (text.length >= 15) return text;
        }
      } catch {
        // fall through
      }
    }
  }

  return null;
}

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

    const allRows: AiExtractedFinanceRow[] = [];
    let aiUsed = false;

    for (const file of files) {
      const clipped = file.text.slice(0, 14_000);
      const headerContext = `${file.name}\n${clipped.slice(0, 500)}`;

      const systemPrompt = [
        'You are a precision school finance & billing data extraction engine for Rillcod Academy (Nigeria).',
        'Extract EVERY student fee payment row from the uploaded school register, receipt sheet, spreadsheet, or scanned document.',
        'Classification Rules:',
        '- student_name: Clean full name of the student (skip header rows, totals, subtotals, blank lines).',
        '- class_label: Normalize to clean Nigerian school class names (Nursery 1-3, Reception, Basic 1-6, JSS 1-3, SSS 1-3). Preserve arm letter if explicitly given (e.g. Basic 4A).',
        '- section: "primary" for Creche/Nursery/Basic/Primary 1-6; "junior_secondary" for JSS 1-3; "senior_secondary" for SSS 1-3.',
        '- term_number: "1", "2", or "3". Detect from document heading, filename, section banner, or payment date (Sep-Dec = "1", Jan-Apr = "2", May-Aug = "3"). Fallback to defaultTerm if unknown.',
        '- academic_year: 4-digit start year of academic session (e.g. "2025" for 2025/2026). Fallback to defaultAcademicYear.',
        '- amount: Numeric fee paid in Naira (no commas or currency symbol). Use 0 if absent.',
        '- receipt_no: Exact receipt number string (empty string if absent).',
        '- payment_date: ISO YYYY-MM-DD (Nigerian documents use DD/MM/YYYY, e.g. 8/12/2025 means 2025-12-08!). Empty string if absent.',
        '- Return STRICT JSON ONLY: {"rows":[{"student_name":"string","class_label":"string","section":"primary|junior_secondary|senior_secondary","term_number":"1|2|3","academic_year":"2025","amount":20000,"receipt_no":"00142","payment_date":"2025-12-08"}]}',
      ].join('\n');

      const userPrompt = [
        `School: ${schoolName}`,
        `Filename: ${file.name}`,
        `Defaults: academic_year=${defaultYear}, term_number=${defaultTerm}, default_fee=${defaultRate}`,
        '',
        'DOCUMENT CONTENT:',
        clipped,
      ].join('\n');

      let fileRows: AiExtractedFinanceRow[] = [];

      // 1. Deterministic multi-term / multi-sheet extraction FIRST (zero truncation, handles single-space PDFs & wrapped rows)
      const detRows: AiExtractedFinanceRow[] = [];
      if (file.text) {
        const cleanFileText = /<(?:style|script|html|table|tr|td|div|body)\b/i.test(file.text)
          ? file.text
            .replace(/<!--[\s\S]*?-->/g, ' ')
            .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
            .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
            .replace(/<\/(?:td|th)>/gi, '\t')
            .replace(/<\/(?:tr|p|div|li|h[1-6])>/gi, '\n')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
          : file.text;

        const cleanHeader = cleanFileText.slice(0, 700);
        const docSessionMatch = cleanHeader.match(/\b(20\d{2})\s*[/\-]\s*(20\d{2})\b/);
        const brokenSessionMatch = !docSessionMatch ? cleanHeader.match(/202\s*\/\s*(202\d)/) : null;
        const docSessionHint = docSessionMatch
          ? `${docSessionMatch[1]}/${docSessionMatch[2]}`
          : brokenSessionMatch
            ? `${parseInt(brokenSessionMatch[1], 10) - 1}/${brokenSessionMatch[1]}`
            : '';

        // Split on [Sheet: ...], "SECOND TERM ...", "2025/2026 · 2nd Term ...", or "=== 2025/2026 · 3rd Term ==="
        const chunks = cleanFileText.split(
          /(?=^\[Sheet:[^\]]+\]|^(?:=+\s*)?(?:(?:20\d{2}\s*[/\-]\s*20\d{2}\s*[·|\-]\s*)?(?:1ST|2ND|3RD|FIRST|SECOND|THIRD)\s+TERM\b))/gim,
        );
        for (const chunk of chunks) {
          const trimmedChunk = chunk.trim();
          if (trimmedChunk.length < 5) continue;
          const chunkHead = `${trimmedChunk.slice(0, 320)}\n${docSessionHint}\n${file.name}`;
          const localRows = parsePaymentUploadText(docSessionHint ? `Session: ${docSessionHint}\n${trimmedChunk}` : trimmedChunk);
          for (const r of localRows) {
            const normClass = normalizeCollectionClass(r.class_name || '') || '';
            const normDate = normalizePaymentDate(r.payment_date || '', docSessionHint ? docSessionHint.slice(0, 4) : undefined);
            detRows.push({
              student_name: r.student_name,
              class_label: normClass,
              section: inferSection(normClass, chunkHead),
              term_number: forcedTerm ?? inferTerm(chunkHead, normDate, defaultTerm),
              academic_year: inferAcademicYear(chunkHead, normDate, defaultYear),
              amount: r.amount > 0 ? r.amount : defaultRate,
              receipt_no: r.receipt_no || '',
              payment_date: normDate,
              source_file: file.name,
            });
          }
        }
        // If rows in this document have a clear modal fee (e.g. 20,000) and some rows had blank/POS/Teller amounts,
        // keep explicit amounts and fill missing ones with the document's modal fee when defaultRate wasn't supplied
        if (detRows.length > 0) {
          const freq = new Map<number, number>();
          for (const r of detRows) {
            if (r.amount > 0) freq.set(r.amount, (freq.get(r.amount) ?? 0) + 1);
          }
          let modalFee = defaultRate;
          let bestCount = 0;
          for (const [amt, cnt] of freq.entries()) {
            if (cnt > bestCount) {
              bestCount = cnt;
              modalFee = amt;
            }
          }
          if (modalFee > 0) {
            for (const r of detRows) {
              if (r.amount <= 0) r.amount = modalFee;
            }
          }
        }
      }

      // 2. Run Vision AI for images, or Text AI when deterministic extraction found fewer than 3 rows
      if (file.imageDataUrl || detRows.length < 3) {
        try {
          let rawAiText: string | null = null;
          if (file.imageDataUrl) {
            rawAiText = await extractRowsFromImageViaVision(file.imageDataUrl, systemPrompt, userPrompt);
          }
          if (!rawAiText && clipped.length >= 10) {
            const aiRes = await generateTextFreeFirst(systemPrompt, userPrompt, true, {
              maxOutputTokens: 4096,
              temperature: 0.1,
              minLength: 15,
              fastFirst: true,
            });
            rawAiText = aiRes?.text ?? null;
          }

          if (rawAiText) {
            const parsed = JSON.parse(stripJsonFences(rawAiText));
            const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : [];
            if (arr.length > 0) {
              aiUsed = true;
              fileRows = arr
                .map((r: any): AiExtractedFinanceRow | null => {
                  const name = String(r?.student_name || r?.name || '').replace(/\s+/g, ' ').trim();
                  if (!name || name.length < 2 || /^(total|subtotal|grand\s+total|s\/n|name|student)/i.test(name)) {
                    return null;
                  }
                  const normClass = normalizeCollectionClass(String(r?.class_label || r?.class_name || '')) || '';
                  const rawDate = normalizePaymentDate(String(r?.payment_date || r?.date || ''));
                  const rawSec = String(r?.section || '').toLowerCase();
                  const section: ExtractedSection =
                    rawSec === 'junior_secondary' || rawSec === 'senior_secondary' || rawSec === 'primary'
                      ? rawSec
                      : inferSection(normClass, headerContext);
                  const rawTerm = String(r?.term_number || '').trim();
                  const term_number: ExtractedTerm =
                    forcedTerm ??
                    (rawTerm === '1' || rawTerm === '2' || rawTerm === '3'
                      ? rawTerm
                      : inferTerm(headerContext, rawDate, defaultTerm));
                  const rawYr = String(r?.academic_year || '').trim();
                  const academic_year = /^\d{4}$/.test(rawYr)
                    ? rawYr
                    : inferAcademicYear(headerContext, rawDate, defaultYear);
                  const rawAmtStr = String(r?.amount ?? '0').trim();
                  let receiptNo = String(r?.receipt_no || r?.receipt || '').trim();
                  let amt = Number(rawAmtStr.replace(/[^0-9.]/g, '')) || 0;
                  // Guard: never let a leading-zero receipt or non-round Teller/Receipt number jump into Amount
                  if (amt > 0 && (/^0\d+/.test(rawAmtStr) || (amt % 500 !== 0 && !/[₦$,]/.test(rawAmtStr)))) {
                    if (!receiptNo) receiptNo = rawAmtStr;
                    amt = 0;
                  }
                  if (amt <= 0) amt = defaultRate;
                  return {
                    student_name: name,
                    class_label: normClass,
                    section,
                    term_number,
                    academic_year,
                    amount: amt,
                    receipt_no: receiptNo,
                    payment_date: rawDate,
                    source_file: file.name,
                  };
                })
                .filter((r: AiExtractedFinanceRow | null): r is AiExtractedFinanceRow => Boolean(r));
            }
          }
        } catch {
          // Fall through to deterministic rows
        }
      }

      // Never allow truncated AI output to drop rows that deterministic extraction captured cleanly
      if (detRows.length > fileRows.length) {
        fileRows = detRows;
      }

      // 2. Run Vision AI for images, or Text AI when deterministic extraction found fewer than 3 rows
      if (file.imageDataUrl || detRows.length < 3) {
        try {
          let rawAiText: string | null = null;
          if (file.imageDataUrl) {
            rawAiText = await extractRowsFromImageViaVision(file.imageDataUrl, systemPrompt, userPrompt);
          }
          if (!rawAiText && clipped.length >= 10) {
            const aiRes = await generateTextFreeFirst(systemPrompt, userPrompt, true, {
              maxOutputTokens: 4096,
              temperature: 0.1,
              minLength: 15,
              fastFirst: true,
            });
            rawAiText = aiRes?.text ?? null;
          }

          if (rawAiText) {
            const parsed = JSON.parse(stripJsonFences(rawAiText));
            const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : [];
            if (arr.length > 0) {
              aiUsed = true;
              fileRows = arr
                .map((r: any): AiExtractedFinanceRow | null => {
                  const name = String(r?.student_name || r?.name || '').replace(/\s+/g, ' ').trim();
                  if (!name || name.length < 2 || /^(total|subtotal|grand\s+total|s\/n|name|student)/i.test(name)) {
                    return null;
                  }
                  const normClass = normalizeCollectionClass(String(r?.class_label || r?.class_name || '')) || '';
                  const rawDate = normalizePaymentDate(String(r?.payment_date || r?.date || ''));
                  const rawSec = String(r?.section || '').toLowerCase();
                  const section: ExtractedSection =
                    rawSec === 'junior_secondary' || rawSec === 'senior_secondary' || rawSec === 'primary'
                      ? rawSec
                      : inferSection(normClass, headerContext);
                  const rawTerm = String(r?.term_number || '').trim();
                  const term_number: ExtractedTerm =
                    forcedTerm ??
                    (rawTerm === '1' || rawTerm === '2' || rawTerm === '3'
                      ? rawTerm
                      : inferTerm(headerContext, rawDate, defaultTerm));
                  const rawYr = String(r?.academic_year || '').trim();
                  const academic_year = /^\d{4}$/.test(rawYr)
                    ? rawYr
                    : inferAcademicYear(headerContext, rawDate, defaultYear);
                  const rawAmtStr = String(r?.amount ?? '0').trim();
                  let receiptNo = String(r?.receipt_no || r?.receipt || '').trim();
                  let amt = Number(rawAmtStr.replace(/[^0-9.]/g, '')) || 0;
                  // Guard: never let a leading-zero receipt or non-round Teller/Receipt number jump into Amount
                  if (amt > 0 && (/^0\d+/.test(rawAmtStr) || (amt % 500 !== 0 && !/[₦$,]/.test(rawAmtStr)))) {
                    if (!receiptNo) receiptNo = rawAmtStr;
                    amt = 0;
                  }
                  if (amt <= 0) amt = defaultRate;
                  return {
                    student_name: name,
                    class_label: normClass,
                    section,
                    term_number,
                    academic_year,
                    amount: amt,
                    receipt_no: receiptNo,
                    payment_date: rawDate,
                    source_file: file.name,
                  };
                })
                .filter((r: AiExtractedFinanceRow | null): r is AiExtractedFinanceRow => Boolean(r));
            }
          }
        } catch {
          // Fall through to deterministic rows
        }
      }

      // Never allow truncated AI output to drop rows that deterministic extraction captured cleanly
      if (detRows.length > fileRows.length) {
        fileRows = detRows;
      }

      allRows.push(...fileRows);
    }

    return NextResponse.json({
      rows: allRows,
      aiUsed,
      filesProcessed: files.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to extract finance records.' },
      { status: 500 },
    );
  }
}
