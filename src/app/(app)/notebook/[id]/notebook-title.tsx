"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { RenameDialog } from "@/components/rename-dialog";
import { renameNotebook } from "../../notebook-actions";

type Props = { id: string; title: string; emoji: string };

export function NotebookTitle({ id, title, emoji }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        aria-label={`Rename notebook ${title}`}
      >
        <span aria-hidden>{emoji}</span>
        <h1 className="truncate text-base font-medium">{title}</h1>
        <Pencil className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </button>
      <RenameDialog
        open={open}
        onOpenChange={setOpen}
        title="Rename notebook"
        initialValue={title}
        onSubmit={async (value) => {
          const result = await renameNotebook({ id, title: value });
          if (!result.ok) return result.error;
        }}
      />
    </>
  );
}
