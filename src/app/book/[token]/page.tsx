import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BookToPrint } from '@/components/curriculum/BookToPrint';
import { readBookLink } from '@/lib/practice/link';
import { parentsBook } from '@/lib/server/course-book';
import { createAdminClient } from '@/lib/supabase/admin';
import { bookCost } from '@/lib/workbook/term-book';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Activity book', description: 'Print your child’s activity book. No password needed.', robots: { index: false, follow: false } };

/** Opened by a parent from the teacher's link, to print the book at home or at a print shop. */
export default async function BookPage({ params }: { params: Promise<{ token: string }> }) {
  const planId = readBookLink((await params).token);
  const book = planId && await parentsBook(createAdminClient(), planId);
  if (!book) notFound();
  const { both, one, ...about } = book;
  return <BookToPrint {...about} ways={{ both: { html: both, ...bookCost(both) }, one: { html: one, ...bookCost(one, 'one') } }} />;
}
