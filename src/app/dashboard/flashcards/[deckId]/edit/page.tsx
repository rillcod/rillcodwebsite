import { redirect } from 'next/navigation';

/** Cards are changed on their own page. Old links still arrive there. */
export default async function EditFlashcardDeckPage({ params }: { params: Promise<{ deckId: string }> }) {
  redirect(`/dashboard/flashcards/${(await params).deckId}`);
}
