import { createClient } from '@supabase/supabase-js';
import PublicConsentForm from './PublicConsentForm';
import Image from 'next/image';
import { brandContact } from '@/config/brand';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';

export const dynamic = 'force-dynamic';

interface PublicForm {
  id: string;
  access_code: string;
  title: string;
  body: string;
  form_type: string;
  due_date: string | null;
  enrollment_type: string;
  is_public: boolean;
  schools: { name: string } | null;
}

async function fetchForm(id: string): Promise<PublicForm | null> {
  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
  const { data } = await sb
    .from('consent_forms')
    .select('id, access_code, title, body, form_type, due_date, is_public, enrollment_type, schools(name)')
    .eq('id', id)
    .single();
  if (!data) return null;
  return {
    id: data.id,
    access_code: data.access_code,
    title: data.title,
    body: data.body,
    form_type: data.form_type,
    due_date: data.due_date,
    is_public: data.is_public,
    enrollment_type: data.enrollment_type ?? 'school',
    schools: data.schools ? { name: (data.schools as any).name ?? '' } : null,
  };
}

function FormUnavailable({ title, school }: { title?: string; school?: string }) {
  return (
    <div className="public-page-root flex min-h-dvh items-center justify-center bg-background px-4 text-foreground">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-5">
        <Image src="/images/logo.png" alt="Rillcod" width={44} height={44} className="object-contain" />
        <div>
          <h1 className="text-xl font-bold">This form is closed</h1>
          {(title || school) && <p className="mt-1 text-sm text-muted-foreground">{[title, school].filter(Boolean).join(' · ')}</p>}
        </div>
        <p className="text-base text-muted-foreground">Message us and we will help you register your child.</p>
        <a href={manualWhatsAppUrl(brandContact.phone, 'Hello Rillcod. The form I opened is closed. Please help me register my child.')} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground">Message us on WhatsApp</a>
        <p className="text-sm text-muted-foreground">Or call {brandContact.phone}</p>
      </div>
    </div>
  );
}

export default async function PublicFormPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const form = await fetchForm(id);

  // Form doesn't exist at all
  if (!form) {
    return <FormUnavailable />;
  }

  // Form exists but is private — show friendly screen instead of 404
  if (!form.is_public) {
    return <FormUnavailable title={form.title} school={form.schools?.name ?? undefined} />;
  }

  // Fetch active school names to support autocomplete school suggestions in client component
  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
  const { data: schoolsData } = await sb
    .from('schools')
    .select('name')
    .order('name');
  const schoolsList = (schoolsData ?? []).map((s: any) => s.name).filter(Boolean);

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '');
  const publicUrl = `${appUrl}/consent/${encodeURIComponent(form.access_code)}?via=qr`;

  return (
    <div className="public-page-root min-h-dvh overflow-x-clip bg-background text-foreground">
      <div className="mx-auto max-w-xl px-4 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-6">
        <div className="mb-6 flex items-center gap-3">
          <Image src="/images/logo.png" alt="" width={44} height={44} className="shrink-0 object-contain" />
          <div className="min-w-0">
            <p className="text-base font-semibold">Rillcod Technologies</p>
            {form.schools?.name && <p className="break-words text-sm text-muted-foreground">{form.schools.name}</p>}
          </div>
        </div>
        <PublicConsentForm form={form} publicUrl={publicUrl} schoolsList={schoolsList} />
      </div>
    </div>
  );
}
