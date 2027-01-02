import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Careers | Rillcod Technologies",
  description: "Open jobs at Rillcod Technologies. We teach coding, AI and robotics to children, in schools and online.",
  alternates: { canonical: "https://www.rillcod.com/careers" },
  openGraph: {
    title: "Work with Rillcod Technologies",
    description: "See the jobs that are open now and apply online.",
    url: "https://www.rillcod.com/careers",
  },
};

export default function CareersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
