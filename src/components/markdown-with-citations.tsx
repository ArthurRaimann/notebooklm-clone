"use client";

import { memo, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { linkCitations, type Citation } from "@/lib/citations";

type Props = {
  content: string;
  citations: Citation[];
  onCitationClick?: (citation: Citation) => void;
};

/**
 * Renders model Markdown safely (no raw HTML) and turns [n] markers into
 * chips that preview the cited passage and open it in the source viewer.
 */
export const MarkdownWithCitations = memo(function MarkdownWithCitations({ content, citations, onCitationClick }: Props) {
  const byNumber = useMemo(() => new Map(citations.map((c) => [c.n, c])), [citations]);
  const text = useMemo(() => linkCitations(content, new Set(byNumber.keys())), [content, byNumber]);

  const components = useMemo<Components>(
    () => ({
      // No remote images: a prompt-injected source could exfiltrate data via image URLs.
      img: () => null,
      a({ href, children }) {
        const match = href?.match(/^#cite-(\d+)$/);
        const citation = match ? byNumber.get(Number(match[1])) : undefined;
        if (citation) return <CitationChip citation={citation} onClick={onCitationClick} />;
        return (
          <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
            {children}
          </a>
        );
      },
    }),
    [byNumber, onCitationClick],
  );

  return (
    <div className="prose-chat">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});

function CitationChip({ citation, onClick }: { citation: Citation; onClick?: (c: Citation) => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            onClick={() => onClick?.(citation)}
            className="mx-0.5 inline-flex h-5 min-w-5 -translate-y-px items-center justify-center rounded-full bg-primary/10 px-1.5 align-middle text-[11px] font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
            aria-label={`Citation ${citation.n}: ${citation.sourceTitle}`}
          />
        }
      >
        {citation.n}
      </TooltipTrigger>
      <TooltipContent className="max-w-sm text-left">
        <p className="mb-1 font-semibold">{citation.sourceTitle}</p>
        <p className="line-clamp-6 opacity-90">{citation.excerpt}</p>
      </TooltipContent>
    </Tooltip>
  );
}
