import { NextResponse } from 'next/server';
import { shownReviews } from '@/lib/reviews/reviews';

/** Public: the words of parents and learners that may be on the website. */
export async function GET() {
  return NextResponse.json({ data: await shownReviews() }, { headers: { 'Cache-Control': 'public, max-age=300' } });
}
