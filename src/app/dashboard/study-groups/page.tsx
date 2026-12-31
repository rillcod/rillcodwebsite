import { redirect } from "next/navigation";

/** Learners think together on their team page now. Old links still arrive somewhere useful. */
export default function OldStudyGroups() {
  redirect("/dashboard/projects");
}
