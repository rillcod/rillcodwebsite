import { getSummerSchoolAdminClient } from "@/lib/summer-school/admin";

const FALLBACK_LINK =
  process.env.NEXT_PUBLIC_SUMMER_SCHOOL_WHATSAPP_GROUP?.trim() ||
  "https://chat.whatsapp.com/ChzAUa0MYPD9pbmknSVTuP";

/** The group of one special programme, found by its page name. Another programme's group is never given. */
export async function getSpecialProgrammeGroup(slug: string): Promise<string | null> {
  if (/summer/i.test(slug)) return getSummerSchoolWhatsAppLink();
  const words = slug.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return null;
  const { data } = await getSummerSchoolAdminClient()
    .from("whatsapp_groups")
    .select("link")
    .eq("status", "active")
    .ilike("name", `%${words.join("%")}%`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const link = data?.link?.trim();
  return link && /^https:\/\/(chat\.whatsapp\.com|wa\.me)\//.test(link) ? link : null;
}

/** Resolve the active Summer School WhatsApp invite link from DB or env fallback. */
export async function getSummerSchoolWhatsAppLink(): Promise<string> {
  try {
    const supabase = getSummerSchoolAdminClient();
    const { data } = await supabase
      .from("whatsapp_groups")
      .select("link")
      .eq("status", "active")
      .or("name.ilike.%summer%,class_name.ilike.%summer%")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const link = data?.link?.trim();
    if (link && (link.startsWith("https://chat.whatsapp.com/") || link.startsWith("https://wa.me/"))) {
      return link;
    }
  } catch {
    /* use fallback */
  }
  return FALLBACK_LINK;
}
