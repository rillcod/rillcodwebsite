import { NextResponse } from "next/server";
import { getSpecialProgrammeGroup, getSummerSchoolWhatsAppLink } from "@/lib/summer-school/whatsapp-group";

/** GET /api/summer-school/whatsapp-group */
export async function GET(request: Request) {
  const programme = new URL(request.url).searchParams.get("programme");
  const link = programme ? await getSpecialProgrammeGroup(programme) : await getSummerSchoolWhatsAppLink();
  return NextResponse.json({ link });
}
