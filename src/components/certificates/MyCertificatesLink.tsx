'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ask } from '@/components/showcase/AddToShowcase';

/** On a learner's first page, only once they have earned one. */
export function MyCertificatesLink({ kid }: { kid: boolean }) {
  const [count, setCount] = useState(0);
  useEffect(() => { let here = true; ask('/api/certificates').then((data) => { if (here) setCount(data.papers.length); }).catch(() => undefined); return () => { here = false; }; }, []);
  if (!count) return null;
  return <Link href="/dashboard/certificates" className="flex min-h-14 items-center gap-3 rounded-3xl border-2 border-emerald-600 bg-emerald-500/10 p-5 text-lg font-bold">{kid && <span aria-hidden="true" className="text-3xl">🏅</span>}<span>You earned {count === 1 ? 'a certificate' : `${count} certificates`}. <span className="text-primary underline">See {count === 1 ? 'it' : 'them'}</span></span></Link>;
}
