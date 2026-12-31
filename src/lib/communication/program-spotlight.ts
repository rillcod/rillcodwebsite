import { brandContact } from '@/config/brand';

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '');

/**
 * What Rillcod runs, in a few plain lines. Only what is true in every month: a special
 * programme has its own dates and its own messages, so it is never announced here.
 */
const OFFERS = [
  ['Young Innovators', 'ages 5 to 10: first steps in coding, AI and robotics'],
  ['Teen Developers', 'ages 11 to 19: apps, Python, AI and robotics'],
  ['Partner schools', 'classes inside the school week'],
  ['Online classes', 'for families who learn from home'],
] as const;

export function programSpotlightPlain(): string {
  return OFFERS.map(([name, what]) => `• ${name}: ${what}`).join('\n');
}

/** The same lines for an email. */
export function programSpotlightHtml(): string {
  return `
    <div style="background:#1c1e22;border-left:4px solid #f59e0b;padding:16px 20px;margin:20px 0;border-radius:0 8px 8px 0;">
      <p style="margin:0 0 10px;font-size:14px;color:#f59e0b;font-weight:800;">What we teach at Rillcod</p>
      <ul style="margin:0;padding-left:18px;color:#d4d4d8;font-size:14px;line-height:1.85;">
        ${OFFERS.map(([name, what]) => `<li><strong style="color:#fff;">${name}</strong>: ${what}</li>`).join('\n        ')}
      </ul>
      <p style="margin:12px 0 0;font-size:13px;color:#a1a1aa;">
        Questions? Reply to this email or call <strong style="color:#fff;">${brandContact.phone}</strong>. A real person will help.
      </p>
    </div>`;
}

export function programSpotlightLinks() {
  return {
    registration: `${APP_URL}/student-registration`,
    home: APP_URL,
  };
}

/** Short WhatsApp-friendly program reminder. */
export function programSpotlightWhatsApp(childName: string): string {
  return `We teach coding, AI and robotics in school and online, so ${childName} can keep learning. Ask us anytime: ${brandContact.phone}`;
}
