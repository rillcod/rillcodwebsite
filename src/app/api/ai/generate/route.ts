import { NextRequest, NextResponse } from "next/server";
import { createClient as createServerClient } from "@/lib/supabase/server";
import {
  isPlatformStaffRole,
  isPartnerSchoolRole,
  PARTNER_SCHOOL_AI_GENERATE_TYPES,
} from "@/lib/dashboard/route-access";
import { extractCronSecret, isValidCronSecret } from "@/lib/server/cron-auth";
import {
  generateAIContent,
  VALID_GENERATE_TYPES,
  type GenerateRequest,
  type GenerateType,
} from "@/lib/ai/generate-core";

import { recentRules } from "@/lib/lessons/lesson-review";

export const dynamic = "force-dynamic";
// Lesson/curriculum generation is slow; raise the cap so it isn't killed mid-stream.
// Inert on Cloudflare Containers (no per-route cap there), but the client still
// detects a cut-off stream and surfaces a retry instead of a hasty "success".
export const maxDuration = 300;

/**
 * Browser-facing entry point for AI generation.
 *
 * This route is authorisation plus transport. The prompts, model queue and
 * execution ladder live in @/lib/ai/generate-core so that server-side callers
 * — the lesson-plan generators above all — can run a generation in-process
 * instead of making an HTTP request back into the app.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const isCronCall = isValidCronSecret(extractCronSecret(req));
    let role: string | undefined;

    if (isCronCall) {
      role = "admin";
    } else {
      const {
        data: { user },
        error: authErr,
      } = await supabase.auth.getUser();
      if (authErr || !user)
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const { data: profile } = await supabase
        .from("portal_users")
        .select("role")
        .eq("id", user.id)
        .single();
      role = profile?.role;
    }

    const isPlatform = isCronCall || isPlatformStaffRole(role);
    const isSchoolPartner = isPartnerSchoolRole(role);
    const isStudent = role === "student";
    const isParent = role === "parent";

    const body: GenerateRequest = await req.json();
    const { type } = body;

    // Security: platform staff (admin/teacher) = full professional surface; partner school = narrow ops/commms;
    // students/parents = learning-assist types only (aligned with dashboard / partner lockdown).
    const STUDENT_PARENT_ALLOWED: GenerateType[] = [
      "lesson-hook",
      "daily-missions",
      "homework" as GenerateType,
    ];
    const canUseType =
      isPlatform ||
      (isSchoolPartner &&
        (PARTNER_SCHOOL_AI_GENERATE_TYPES as readonly string[]).includes(
          type
        )) ||
      ((isStudent || isParent) && STUDENT_PARENT_ALLOWED.includes(type));

    if (!canUseType) {
      return NextResponse.json(
        {
          error:
            "Forbidden: This AI action is not available for your account type.",
          hint: isSchoolPartner
            ? "Partner school accounts can use report feedback and newsletter drafting only."
            : undefined,
        },
        { status: 403 }
      );
    }

    if (
      !body.topic?.trim() &&
      !body.prompt?.trim() &&
      !body.premadeQuestionsText?.trim() &&
      !body.sourceMaterial?.trim()
    ) {
      return NextResponse.json(
        { error: "topic, prompt, or source/premade questions are required" },
        { status: 400 }
      );
    }
    if (!VALID_GENERATE_TYPES.includes(type)) {
      return NextResponse.json({ error: "invalid type" }, { status: 400 });
    }

    // ── SSE Streaming path — used when client sends ?stream=1 (lesson type only) ──
    const wantsStream =
      req.nextUrl?.searchParams.get("stream") === "1" && type === "lesson";

    if (wantsStream) {
      const enc = new TextEncoder();
      const sseStream = new ReadableStream({
        async start(streamController) {
          const emit = (payload: object) => {
            try {
              streamController.enqueue(enc.encode(`data: ${JSON.stringify(payload)}\n\n`));
            } catch {
              /* The page was closed. */
            }
          };
          // The same writer as every other lesson. These lines keep the page informed and the connection open.
          const says = ["Choosing the story", "Writing the lesson", "A second reader is checking it", "Putting right what they found", "Writing the notes", "Nearly done"];
          let at = 0;
          emit({ status: `${says[0]}…` });
          const timer = setInterval(() => { at = Math.min(at + 1, says.length - 1); emit({ status: `${says[at]}…` }); }, 9000);
          try {
            const { data, model } = await generateAIContent({ ...body, patient: true, learnt: await recentRules(supabase) });
            emit({ done: true, model, data });
          } catch (error) {
            console.error("[ai/generate] lesson:", error);
            emit({ error: "The lesson could not be written just now. Please try again." });
          } finally {
            clearInterval(timer);
            try { streamController.close(); } catch { /* Already closed. */ }
          }
        },
      });

      return new Response(sseStream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    }

    const result = await generateAIContent(body);

    // "custom" answers with free-form content at the top level; everything else
    // answers with { data }. Both shapes predate this route being split out and
    // are relied on by callers, so they are preserved exactly.
    if (result.content !== undefined) {
      return NextResponse.json({
        success: true,
        content: result.content,
        ...(result.extra ?? {}),
      });
    }
    return NextResponse.json({
      success: true,
      model: result.model,
      data: result.data,
    });
  } catch (err: any) {
    const status = err?.status ?? 500;
    const message = err?.message ?? "AI generation failed";
    return NextResponse.json({ error: message }, { status });
  }
}
