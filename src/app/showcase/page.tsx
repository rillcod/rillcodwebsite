import Image from 'next/image'
import Link from 'next/link'
import { onlineSites } from '@/lib/lab/online-sites'
import { sitePath } from '@/lib/lab/site'

export const revalidate = 300

/** Shown only until a learner's own website is online. No learner is named, because these are examples. */
const examples = [
  {
    title: 'Smart Home Automation',
    description: 'A project using IoT to control lights and fans remotely via a web app.',
    image: 'https://images.pexels.com/photos/4145198/pexels-photo-4145198.jpeg',
  },
  {
    title: 'Math Quiz Game',
    description: 'A fun Scratch game that helps kids practice math skills.',
    image: 'https://images.pexels.com/photos/1181678/pexels-photo-1181678.jpeg',
  },
  {
    title: 'Weather App',
    description: 'A Python app that fetches and displays real-time weather data.',
    image: 'https://images.pexels.com/photos/1181676/pexels-photo-1181676.jpeg',
  },
]

export default async function ShowcasePage() {
  const sites = await onlineSites()
  return (
    <div className="min-h-screen bg-background px-4 py-12 sm:px-6 sm:py-16">
      <div className="max-w-5xl mx-auto">
        <h1 className="text-3xl md:text-4xl font-bold text-center text-foreground mb-4">Student Projects Showcase</h1>
        <p className="text-center text-muted-foreground mb-10 max-w-2xl mx-auto">
          {sites.length ? 'Websites and films made by our learners. Open one to see their work.' : 'Examples of what learners can build with Rillcod Technologies.'}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {sites.map((site) => (
            <Link key={site.id} href={sitePath(site.id)} className="flex min-h-36 flex-col justify-between rounded-2xl border border-border bg-card p-6 shadow-sm hover:border-primary">
              <h2 className="break-words text-lg font-bold text-foreground">{site.title}</h2>
              <div>
                {site.schools?.name && <p className="text-sm text-muted-foreground">{site.schools.name}</p>}
                <p className="mt-2 text-sm font-semibold text-primary">Open website</p>
              </div>
            </Link>
          ))}
          {!sites.length && examples.map((project) => (
            <div key={project.title} className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden flex flex-col">
              <div className="relative h-40 w-full">
                <Image src={project.image} alt="" fill unoptimized sizes="(max-width: 768px) 100vw, 33vw" className="object-cover" />
              </div>
              <div className="p-6 flex flex-col flex-grow">
                <h2 className="text-lg font-bold text-foreground mb-1">{project.title}</h2>
                <p className="text-muted-foreground flex-grow">{project.description}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
