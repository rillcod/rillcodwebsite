'use client';

import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { MyCards } from '@/components/flashcards/MyCards';
import { StaffDecks } from '@/components/flashcards/StaffDecks';

export default function FlashcardsPage() {
  const { profile, loading, profileLoading } = useAuth();
  const params = useSearchParams();
  if (loading || profileLoading || !profile) return null;
  if (profile.role !== 'student') return <StaffDecks />;
  const asked = new URLSearchParams();
  for (const key of ['course_id', 'lesson_id']) { const value = params.get(key); if (value) asked.set(key, value); }
  return <MyCards query={asked.size ? `?${asked}` : ''} />;
}
