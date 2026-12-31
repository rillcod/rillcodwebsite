import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Register a Learner — Kids, Teens, Adults & Individuals | Rillcod Technologies",
  description:
    "Register a learner with Rillcod: at a partner school or online. Special programmes are on the same page when they are open.",
  keywords: [
    "enroll coding Nigeria",
    "student registration STEM",
    "adult coding classes Nigeria",
    "individual learner programming",
    "coding classes for kids Benin City",
    "online school registration Nigeria",
    "special programme Rillcod",
    "special programme registration",
    "Python classes Nigeria",
  ],
  alternates: {
    canonical: "https://www.rillcod.com/student-registration",
  },
  openGraph: {
    title: "Register a Learner at Rillcod — Kids, Teens, Adults & Individuals",
    description:
      "Term paths for partner school, online, and centre — plus live seasonal programmes when available.",
    url: "https://www.rillcod.com/student-registration",
  },
};

export default function StudentRegistrationLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
