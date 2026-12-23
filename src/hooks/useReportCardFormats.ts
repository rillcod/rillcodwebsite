'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { CARD_FORMAT_KEY_PREFIX, cardFormatKey, type CardFormat, type CardFormatRow } from '@/lib/reports/card-format';

/** The formats admins have locked, and the way an admin locks or unlocks one. */
export function useReportCardFormats() {
  const [rows, setRows] = useState<CardFormatRow[]>([]);

  const reload = useCallback(async () => {
    const { data } = await createClient()
      .from('app_settings')
      .select('key, value')
      .like('key', `${CARD_FORMAT_KEY_PREFIX}%`);
    if (data) setRows(data);
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  /** Pass no format to unlock. Resolves to a message when it could not be saved. */
  const save = useCallback(async (
    scope: 'term' | 'session',
    period: string | null | undefined,
    term: string | null | undefined,
    format: CardFormat | null,
  ): Promise<string | null> => {
    const key = scope === 'term' ? cardFormatKey(period, term) : cardFormatKey(period);
    if (!key) return 'Choose the session first.';
    try {
      const res = await fetch('/api/app-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: [{ key, value: format ? JSON.stringify(format) : '' }] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return json.error || 'The format could not be saved. Please try again.';
      await reload();
      return null;
    } catch {
      return 'The format could not be saved. Check your internet and try again.';
    }
  }, [reload]);

  return { rows, save };
}
