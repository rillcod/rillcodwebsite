import { redirect } from 'next/navigation';

/** Adding learners is a window on the class page. Older links and bookmarks still arrive here. */
export default async function AddLearnersRedirect({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ name?: string }>;
}) {
  const [{ id }, { name }] = await Promise.all([params, searchParams]);
  redirect(`/dashboard/classes/${id}?operation=roster&add=1${name ? `&name=${encodeURIComponent(name)}` : ''}`);
}
