import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getFlashcardCaller, loadFlashcardDeckForManage } from '@/lib/flashcards/auth';
import { readPastedCards } from '@/lib/flashcards/paste';

export const dynamic = 'force-dynamic';


/**
 * POST /api/flashcards/decks/[id]/import
 * Import flashcards from CSV or JSON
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
    const { deck } = await loadFlashcardDeckForManage(admin as any, caller, deckId);
    if (!deck) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    const body = await req.json();
    // The reader works out by itself what was sent.
    const validCards = readPastedCards(body.data);
    if (validCards.length === 0) {
      return NextResponse.json({ error: 'No cards found. Each one needs a question and an answer.' }, { status: 400 });
    }

    // Get current card count for positioning
    const { count: currentCount } = await admin
      .from('flashcard_cards')
      .select('*', { count: 'exact', head: true })
      .eq('deck_id', deckId);

    // Insert cards
    const cardsToInsert = validCards.map((card, index) => ({
      deck_id: deckId,
      front: card.front,
      back: card.back,
      tags: card.tags || [],
      difficulty_level: card.difficulty_level || 'medium',
      notes: card.notes || null,
      front_image_url: card.front_image_url || null,
      back_image_url: card.back_image_url || null,
      position: (currentCount || 0) + index + 1,
      template: card.template || 'classic'
    }));

    const { data: insertedCards, error: insertError } = await admin
      .from('flashcard_cards')
      .insert(cardsToInsert)
      .select();

    if (insertError) {
      console.error('Import insert error:', insertError);
      return NextResponse.json(
        { error: 'Failed to import cards' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      data: insertedCards,
      imported: insertedCards.length,
      message: `Successfully imported ${insertedCards.length} cards`
    });

  } catch (error) {
    console.error('Import API error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
