import { FileText, FileType2, Globe, StickyNote } from "lucide-react";
import type { SourceType } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";

const ICONS = { pdf: FileType2, text: StickyNote, markdown: FileText, url: Globe } as const;
const COLORS = { pdf: "text-red-500", text: "text-amber-500", markdown: "text-sky-500", url: "text-emerald-600" } as const;

export function SourceIcon({ type, className }: { type: SourceType; className?: string }) {
  const Icon = ICONS[type];
  return <Icon className={cn("size-4 shrink-0", COLORS[type], className)} aria-hidden />;
}
