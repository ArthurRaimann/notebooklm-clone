"use client";

import { useState, type ReactNode } from "react";
import { FileText, MessageSquare, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

type PanelId = "sources" | "chat" | "studio";

const PANELS: { id: PanelId; label: string; icon: typeof FileText }[] = [
  { id: "sources", label: "Sources", icon: FileText },
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "studio", label: "Studio", icon: Sparkles },
];

type Props = Record<PanelId, ReactNode>;

/**
 * NotebookLM-style three-column layout. On small screens the columns become
 * tabs so every panel stays reachable.
 */
export function Workspace(props: Props) {
  const [active, setActive] = useState<PanelId>("chat");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav className="flex border-b bg-background lg:hidden" aria-label="Notebook panels">
        {PANELS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActive(id)}
            aria-pressed={active === id}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 border-b-2 py-2.5 text-sm font-medium transition-colors",
              active === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground",
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </nav>

      <div className="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[minmax(260px,1fr)_minmax(0,2fr)_minmax(280px,1fr)]">
        {PANELS.map(({ id, label }) => (
          <section
            key={id}
            aria-label={label}
            className={cn(
              "min-h-0 flex-col overflow-hidden rounded-2xl border bg-background",
              active === id ? "flex" : "hidden lg:flex",
            )}
          >
            {props[id]}
          </section>
        ))}
      </div>
    </div>
  );
}
