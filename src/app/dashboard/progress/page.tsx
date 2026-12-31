import { redirect } from "next/navigation";

/** Old address. Learners see their work and their scores by term on Grades; staff mark on the same page. */
export default function Page() {
  redirect("/dashboard/grades");
}
