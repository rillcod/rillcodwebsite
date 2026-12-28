import { NextRequest, NextResponse } from 'next/server';
import { roundFrom } from '@/lib/flashcards/round';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getFlashcardCaller, loadFlashcardDeckForRead } from '@/lib/flashcards/auth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/flashcards/decks/[id]/sessions
 * Record a completed study session
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: deckId } = await context.params;
  const supabase = await createClient();
  
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const caller = await getFlashcardCaller(admin as any, user.id);
    if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { deck } = await loadFlashcardDeckForRead(admin as any, caller, deckId);
    if (!deck) return NextResponse.json({ error: 'Deck not found or access denied' }, { status: 404 });

    // The phone says the round is over; what was practised is read from the saved cards.
    const { data: cards, error: cardError } = await admin.from('flashcard_cards').select('id').eq('deck_id', deckId).limit(500);
    if (cardError) throw cardError;
    const ids = (cards ?? []).map((card) => card.id);
    const { data: reviews, error: reviewError } = ids.length
      ? await admin.from('flashcard_reviews').select('card_id, confidence_level, last_reviewed_at').eq('student_id', user.id).in('card_id', ids)
      : { data: [], error: null };
    if (reviewError) throw reviewError;
    const round = roundFrom(reviews ?? [], ids.length, Date.now());
    if (!round.studied) return NextResponse.json({ error: 'No card was saved in this round. Check your internet and try again.' }, { status: 409 });

    const day = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    const { data: before, error: beforeError } = await admin.from('flashcard_study_sessions').select('id').eq('deck_id', deckId).eq('student_id', user.id).gte('completed_at', `${day}T00:00:00+01:00`).limit(1);
    if (beforeError) throw beforeError;
    const { data: session, error: sessionError } = await admin.from('flashcard_study_sessions').insert({
      deck_id: deckId, student_id: user.id, cards_studied: round.studied, cards_correct: round.known,
      cards_incorrect: round.studied - round.known, study_duration_seconds: round.seconds, completed_at: new Date().toISOString(),
    }).select().single();
    if (sessionError) throw sessionError;

    // Points once a day for each set of cards, and only for a round that was really read.
    let earned = false;
    if (round.earns && !before?.length && caller.role === 'student') {
      try {
        const { engagementService } = await import('@/services/engagement.service');
        earned = Boolean(await engagementService.awardXP(user.id, 'flashcard_review', { refId: session.id, refType: 'assignment', schoolId: deck.school_id ?? undefined, metadata: { cards_studied: round.studied, cards_known: round.known, deck_id: deckId } }));
      } catch (error) { console.error('Failed to award XP for flashcards:', error); }
    }
    return NextResponse.json({ data: session, studied: round.studied, known: round.known, earned });

  } catch (error) {
    console.error('Session API error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * GET /api/flashcards/decks/[id]/sessions
 * Get study sessions for a deck
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: deckId } = await context.params;
  const supabase = await createClient();
  
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const caller = await getFlashcardCaller(admin as any, user.id);
    if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { deck } = await loadFlashcardDeckForRead(admin as any, caller, deckId);
    if (!deck) return NextResponse.json({ error: 'Deck not found or access denied' }, { status: 404 });

    const { searchParams } = new URL(req.url);
    const limit = parseInt(searchParams.get('limit') || '10');
    const studentId = searchParams.get('studentId') || user.id;

    // Check if user can view other students' sessions (teachers only)
    if (studentId !== user.id) {
      if (!['teacher', 'admin', 'school'].includes(caller.role)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const { data: sessions, error } = await supabase
      .from('flashcard_study_sessions')
      .select('*')
      .eq('deck_id', deckId)
      .eq('student_id', studentId)
      .order('completed_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('Sessions fetch error:', error);
      return NextResponse.json(
        { error: 'Failed to fetch sessions' },
        { status: 500 }
      );
    }

    // Calculate aggregate statistics
    const stats = sessions.reduce(
      (acc, session) => ({
        totalSessions: acc.totalSessions + 1,
        totalCards: acc.totalCards + session.cards_studied,
        totalCorrect: acc.totalCorrect + session.cards_correct,
        totalIncorrect: acc.totalIncorrect + session.cards_incorrect,
        totalTime: acc.totalTime + session.study_duration_seconds,
        bestStreak: Math.max(acc.bestStreak, session.max_streak)
      }),
      {
        totalSessions: 0,
        totalCards: 0,
        totalCorrect: 0,
        totalIncorrect: 0,
        totalTime: 0,
        bestStreak: 0
      }
    );

    const averageAccuracy =
      stats.totalCards > 0
        ? Math.round((stats.totalCorrect / stats.totalCards) * 100)
        : 0;

    return NextResponse.json({
      data: sessions,
      stats: {
        ...stats,
        averageAccuracy
      }
    });

  } catch (error) {
    console.error('Get sessions error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
