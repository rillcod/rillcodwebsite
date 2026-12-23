import { renderMarkdown } from '@/lib/newsletter-markdown';

/** The newsletter as reading text: fits any screen, and follows light and dark. */
export function NewsletterBody({ content }: { content: string }) {
  if (!content.trim()) return <p className="text-sm text-muted-foreground">Nothing written yet.</p>;
  return (
    <div
      className="break-words text-base leading-7 text-foreground [&_.nl-gap]:h-1.5 [&_.nl-h1]:mb-2 [&_.nl-h1]:mt-6 [&_.nl-h1]:text-xl [&_.nl-h1]:font-bold [&_.nl-h2]:mb-2 [&_.nl-h2]:mt-5 [&_.nl-h2]:text-lg [&_.nl-h2]:font-bold [&_.nl-h3]:mb-1 [&_.nl-h3]:mt-4 [&_.nl-h3]:font-bold [&_.nl-hr]:my-5 [&_.nl-hr]:border-border [&_.nl-ol]:mb-4 [&_.nl-ol]:list-decimal [&_.nl-ol]:pl-6 [&_.nl-p]:mb-3 [&_.nl-ul]:mb-4 [&_.nl-ul]:list-disc [&_.nl-ul]:pl-6 [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_li]:mb-1"
      dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }}
    />
  );
}
