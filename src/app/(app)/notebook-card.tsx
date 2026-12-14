"use client";

import Link from "next/link";
import { useState } from "react";
import { MoreVertical, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RenameDialog } from "@/components/rename-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDate } from "@/lib/format";
import { deleteNotebook, renameNotebook } from "./notebook-actions";

type Props = { id: string; title: string; emoji: string; updatedAt: string; sourceCount: number };

export function NotebookCard({ id, title, emoji, updatedAt, sourceCount }: Props) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="group relative flex h-44 flex-col rounded-2xl border bg-card p-5 transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-ring/50">
      <Link
        href={`/notebook/${id}`}
        className="absolute inset-0 rounded-2xl outline-none"
        aria-label={`Open notebook ${title}`}
      />
      <span className="text-3xl" aria-hidden>
        {emoji}
      </span>
      <h2 className="mt-auto line-clamp-2 font-medium leading-snug">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {formatDate(updatedAt)} · {sourceCount} {sourceCount === 1 ? "source" : "sources"}
      </p>

      <div className="absolute top-3 right-3">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${title}`} />}
          >
            <MoreVertical />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setRenameOpen(true)}>
              <Pencil /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <RenameDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title="Rename notebook"
        initialValue={title}
        onSubmit={async (value) => {
          const result = await renameNotebook({ id, title: value });
          if (!result.ok) return result.error;
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete “${title}”?`}
        description="This permanently deletes the notebook with all its sources, chat history, notes and audio."
        onConfirm={async () => {
          const result = await deleteNotebook(id);
          if (!result.ok) toast.error(result.error);
          else toast.success("Notebook deleted");
          return result.ok;
        }}
      />
    </div>
  );
}
