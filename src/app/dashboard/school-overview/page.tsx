'use client';

import { useEffect, useState } from 'react';
import { SchoolView } from '@/components/school/SchoolView';
import { useAuth } from '@/contexts/auth-context';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { createClient } from '@/lib/supabase/client';

/** The same picture the school owner has on the dashboard. The office chooses which school to look at. */
export default function SchoolOverviewPage() {
  const { profile, loading } = useAuth();
  const office = profile?.role === 'admin';
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [chosen, setChosen] = useState('');
  const [problem, setProblem] = useState(false);

  useEffect(() => {
    if (!office) return;
    let live = true;
    void allRows(createClient().from('schools').select('id, name').eq('status', 'approved').order('name')).then(({ data, error }) => {
      if (!live) return;
      if (error) { setProblem(true); return; }
      setSchools(data ?? []);
      setChosen((now) => now || profile?.school_id || data?.[0]?.id || '');
    });
    return () => { live = false; };
  }, [office, profile?.school_id]);

  if (loading || !profile) return <p className="p-10 text-center text-muted-foreground">Loading…</p>;
  if (!office && profile.role !== 'school') return <p className="p-10 text-center text-muted-foreground">Only the school and the office can see this.</p>;
  return (
    <div className="mobile-page-root mx-auto max-w-7xl px-4 py-5 sm:px-6">
      {problem ? <p role="alert" className="p-6 text-center font-semibold text-foreground">The schools could not be loaded. Please refresh the page.</p>
        : office && !chosen ? <p className="p-10 text-center text-muted-foreground">Loading…</p>
          : (
            <SchoolView key={chosen} schoolId={office ? chosen : undefined} above={office && (
              <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">School
                <select value={chosen} onChange={(event) => setChosen(event.target.value)} className="min-h-11 min-w-0 max-w-full flex-1 rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground sm:flex-none sm:text-sm">
                  {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            )} />
          )}
    </div>
  );
}
