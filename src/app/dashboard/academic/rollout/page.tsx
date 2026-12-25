'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { buildReleaseHref } from '@/lib/curriculum/href';

/**
 * Releasing moved beside the topics it releases, in the curriculum builder. Saved links,
 * old notifications and bookmarks still land on the right course and the right part.
 */
function GoToRelease() {
  const router = useRouter();
  const searchParams = useSearchParams();
  useEffect(() => {
    const part = window.location.hash.slice(1);
    router.replace(
      buildReleaseHref({
        courseId: searchParams.get('course_id'),
        part: part === 'schools' || part === 'timing' ? part : 'release',
      }),
    );
  }, [router, searchParams]);
  return <p className="p-8 text-center text-sm text-muted-foreground">Opening…</p>;
}

export default function RolloutPage() {
  return (
    <Suspense fallback={null}>
      <GoToRelease />
    </Suspense>
  );
}
