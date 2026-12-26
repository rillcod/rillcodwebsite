import { ArrowDownIcon, ArrowRightIcon } from '@/lib/icons';
import { pictureItems } from '@/lib/lessons/lesson-writing';

/** The picture of an idea: things in order, the parts of something, or two choices side by side. */
export function LessonPicture({ block }: { block: Record<string, any> }) {
  const items = pictureItems(block).filter((item) => item.label || item.value);
  if (!items.length) return null;
  const steps = block.layout === 'steps';
  const compare = block.layout === 'compare';
  return (
    <figure className="my-2 rounded-2xl border border-border bg-card p-4 sm:p-6">
      {block.title && <figcaption className="mb-4 text-base font-bold text-foreground">{block.title}</figcaption>}
      <ol className={steps ? 'flex flex-col gap-1 md:flex-row md:flex-wrap md:items-stretch' : `grid gap-3 ${compare && items.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
        {items.map((item, at) => (
          <li key={at} className={steps ? 'flex min-w-0 flex-col items-center gap-1 md:min-w-[9rem] md:flex-1 md:flex-row' : 'min-w-0'}>
            <div className={`h-full w-full min-w-0 rounded-xl border p-4 ${compare ? (at % 2 ? 'border-emerald-600/40 bg-emerald-500/10' : 'border-amber-600/40 bg-amber-500/10') : 'border-border bg-muted/40'}`}>
              <div className="flex items-center gap-3 md:block">
                {item.icon ? <span aria-hidden className="block text-4xl leading-none md:mb-3">{item.icon}</span>
                  : steps && <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground md:mb-3">{at + 1}</span>}
                <p className="break-words text-base font-bold leading-snug text-foreground">{steps && item.icon ? `${at + 1}. ` : ''}{item.label}</p>
              </div>
              {item.value && <p className="mt-1.5 break-words text-[15px] leading-relaxed text-muted-foreground">{item.value}</p>}
            </div>
            {steps && at < items.length - 1 && <span aria-hidden className="text-muted-foreground"><ArrowDownIcon className="h-5 w-5 md:hidden" /><ArrowRightIcon className="hidden h-5 w-5 md:block" /></span>}
          </li>
        ))}
      </ol>
    </figure>
  );
}
