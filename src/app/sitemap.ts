import { MetadataRoute } from 'next'
import { createClient } from '@supabase/supabase-js'
import { slugify } from '@/lib/utils'
import { onlineArticles } from '@/lib/newsletters/articles-server'

const baseUrl = 'https://www.rillcod.com'

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )
}

async function getPrograms() {
  try {
    const { data } = await db()
      .from('programs')
      .select('id, name, updated_at, is_active')
      .eq('is_active', true)
      .order('created_at', { ascending: true })
    return data ?? []
  } catch {
    return []
  }
}

async function getCourses() {
  try {
    const { data } = await db()
      .from('courses')
      .select('id, program_id, updated_at, is_active')
      .eq('is_active', true)
      .order('created_at', { ascending: true })
    return data ?? []
  } catch {
    return []
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date()

  // Fetch programs and courses in parallel
  const [programs, courses, articles] = await Promise.all([getPrograms(), getCourses(), onlineArticles().catch(() => [])])

  // ── Static pages ────────────────────────────────────────────
  const staticPages: MetadataRoute.Sitemap = [
    // Core
    { url: baseUrl,                           lastModified: now, changeFrequency: 'weekly',  priority: 1   },
    { url: `${baseUrl}/about`,                lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${baseUrl}/programs`,             lastModified: now, changeFrequency: 'weekly',  priority: 0.9 },
    { url: `${baseUrl}/curriculum`,           lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${baseUrl}/contact`,              lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${baseUrl}/testimonials`,         lastModified: now, changeFrequency: 'weekly',  priority: 0.7 },
    { url: `${baseUrl}/faq`,                  lastModified: now, changeFrequency: 'monthly', priority: 0.6 },

    // Registration — one student door + institution partnership (special programmes are /special/[slug])
    { url: `${baseUrl}/school-registration`,  lastModified: now, changeFrequency: 'monthly', priority: 0.9 },
    { url: `${baseUrl}/student-registration`, lastModified: now, changeFrequency: 'monthly', priority: 0.9 },

    // Information
    { url: `${baseUrl}/services`,             lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${baseUrl}/partnership`,          lastModified: now, changeFrequency: 'monthly', priority: 0.7 },

    // Showcase
    { url: `${baseUrl}/student-projects`,     lastModified: now, changeFrequency: 'weekly',  priority: 0.7 },

    // Auth pages excluded — login/signup pages should not be indexed
    // (they may redirect based on session state, causing GSC "redirect" warnings)

    // Legal
    { url: `${baseUrl}/privacy-policy`,       lastModified: now, changeFrequency: 'yearly',  priority: 0.3 },
    { url: `${baseUrl}/terms-of-service`,     lastModified: now, changeFrequency: 'yearly',  priority: 0.3 },
  ]

  // ── Program pages — real IDs from database ──────────────────
  // Groups courses by program so we use the most recently updated
  // course date as the program page's lastModified
  const coursesByProgram: Record<string, string[]> = {}
  for (const c of courses) {
    if (!c.program_id) continue
    if (!coursesByProgram[c.program_id]) coursesByProgram[c.program_id] = []
    if (c.updated_at) coursesByProgram[c.program_id].push(c.updated_at)
  }

  const programPages: MetadataRoute.Sitemap = programs.map(p => {
    const courseDates = coursesByProgram[p.id] ?? []
    const latestCourse = courseDates.sort().at(-1)
    const lastMod = latestCourse
      ? new Date(Math.max(new Date(p.updated_at ?? now).getTime(), new Date(latestCourse).getTime()))
      : p.updated_at ? new Date(p.updated_at) : now

    return {
      url: `${baseUrl}/programs/${slugify(p.name)}`,
      lastModified: lastMod,
      changeFrequency: 'weekly' as const,
      priority: 0.85,
    }
  })

  const articlePages: MetadataRoute.Sitemap = articles.length ? [
    { url: `${baseUrl}/articles`, lastModified: new Date(articles[0].web_at), changeFrequency: 'weekly', priority: 0.7 },
    ...articles.map(a => ({ url: `${baseUrl}/articles/${a.web_slug}`, lastModified: new Date(a.web_at), changeFrequency: 'monthly' as const, priority: 0.7 })),
  ] : []

  return [...staticPages, ...programPages, ...articlePages]
}
