import 'server-only';
import { modelQueueFor } from '@/lib/ai/model-policy';
import { liveTextModelSpecs } from '@/lib/gemini/client';

const VISION_TIMEOUT_MS = 75_000;

/** Shows a picture to an AI that can see and returns its words. Null when none could read it. */
export async function askAboutPicture(
  imageDataUrl: string,
  systemPrompt: string,
  userPrompt: string,
  asJson = true,
): Promise<string | null> {
  const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '').trim();

  // 1. Google's free tier first: every one of its models can read pictures
  const image = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (geminiKey && image) {
    const models = (await liveTextModelSpecs()).slice(0, 3).map((m) => m.id);
    for (const model of models) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
            signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
            body: JSON.stringify({
              contents: [{
                parts: [
                  { text: `${systemPrompt}\n\n${userPrompt}` },
                  { inline_data: { mime_type: image[1], data: image[2] } },
                ],
              }],
              // Thinking is taken out of the same allowance, so leave room for a full page of rows
              generationConfig: { temperature: 0.1, maxOutputTokens: 16_384, ...(asJson && { responseMimeType: 'application/json' }) },
            }),
          },
        );
        if (!res.ok) continue;
        const json = await res.json().catch(() => ({}));
        const parts: Array<{ text?: string; thought?: boolean }> = json?.candidates?.[0]?.content?.parts ?? [];
        const text = parts.filter((p) => !p.thought).map((p) => p.text ?? '').join('').trim();
        if (text.length >= 15) return text;
      } catch {
        // try the next model
      }
    }
  }

  // 2. OpenRouter, only with models that can see a picture
  if (openRouterKey) {
    const queue = await modelQueueFor({ needsJson: asJson, intelligence: 'standard' });
    const canSee = queue
      .filter((id) => /(gemini|vision|vl|gpt-4o|gpt-5|claude|llama-4|pixtral|multimodal)/i.test(id))
      .slice(0, 4);
    for (const model of canSee) {
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${openRouterKey}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
          body: JSON.stringify({
            model,
            temperature: 0.1,
            max_tokens: 8192,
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

  return null;
}
