"use client";

import { useState } from "react";
import { AlertCircle, Loader2, MoreVertical, Plus, RotateCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { SourceIcon } from "@/components/source-icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isStuck } from "@/lib/sources";
import { AddSourceDialog } from "./add-source-dialog";
import { useNotebook, type SourceItem } from "./notebook-context";
import { deleteSource, retrySource } from "./source-actions";

export function SourcesPanel() {
  const { sources, readySources, selectedIds, setAllSelected, openSource } = useNotebook();
  const [addOpen, setAddOpen] = useState(false);

  const allSelected = readySources.length > 0 && readySources.every((s) => selectedIds.has(s.id));

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="font-medium">Sources</h2>
        <span className="text-xs text-muted-foreground">{sources.length} total</span>
      </div>

      <div className="flex flex-col gap-3 p-3">
        <Button variant="outline" className="w-full rounded-full" onClick={() => setAddOpen(true)}>
          <Plus /> Add source
        </Button>
        {readySources.length > 0 && (
          <label className="flex cursor-pointer items-center justify-between px-2 text-sm text-muted-foreground">
            Select all sources
            <Checkbox checked={allSelected} onCheckedChange={(c) => setAllSelected(c)} aria-label="Select all sources" />
          </label>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {sources.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-12 text-center text-sm text-muted-foreground">
            <SourceIcon type="pdf" className="mb-3 size-8 opacity-60" />
            <p className="font-medium text-foreground">No sources yet</p>
            <p className="mt-1">Add PDFs, websites, text or Markdown files. Answers will be grounded in them.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Sources">
            {sources.map((source) => (
              <SourceRow key={source.id} source={source} onOpen={() => openSource(source.id)} />
            ))}
          </ul>
        )}
      </div>

      <AddSourceDialog open={addOpen} onOpenChange={setAddOpen} />
    </>
  );
}

function SourceRow({ source, onOpen }: { source: SourceItem; onOpen: () => void }) {
  const { selectedIds, toggleSource, removeSourceLocally, refreshSources } = useNotebook();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const stuck = isStuck(source.status, source.updated_at);
  const failed = source.status === "error" || stuck;
  const processing = source.status === "processing" && !stuck;

  async function retry() {
    const result = await retrySource(source.id);
    if (!result.ok) toast.error(result.error);
    else await refreshSources();
  }

  return (
    <li className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted">
      <SourceIcon type={source.type} />
      <button
        type="button"
        onClick={onOpen}
        disabled={source.status !== "ready"}
        className="min-w-0 flex-1 truncate text-left text-sm disabled:cursor-default"
        title={source.title}
      >
        {source.title}
        {processing && <span className="block text-xs text-muted-foreground">Processing…</span>}
        {failed && (
          <span className="block truncate text-xs text-destructive">
            {stuck ? "Processing timed out." : source.error ?? "Processing failed."}
          </span>
        )}
      </button>

      {processing && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Processing" />}
      {failed && (
        <Tooltip>
          <TooltipTrigger render={<span />}>
            <AlertCircle className="size-4 text-destructive" aria-label="Failed" />
          </TooltipTrigger>
          <TooltipContent>{stuck ? "Processing timed out." : source.error}</TooltipContent>
        </Tooltip>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              className="opacity-60 group-hover:opacity-100"
              aria-label={`Actions for ${source.title}`}
            />
          }
        >
          <MoreVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {failed && (
            <DropdownMenuItem onClick={() => void retry()}>
              <RotateCw /> Retry
            </DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onClick={() => setConfirmOpen(true)}>
            <Trash2 /> Remove source
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {source.status === "ready" && (
        <Checkbox
          checked={selectedIds.has(source.id)}
          onCheckedChange={(c) => toggleSource(source.id, c)}
          aria-label={`Use ${source.title} in chat`}
        />
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Remove source?"
        description={`“${source.title}” and everything derived from it will be removed from this notebook.`}
        confirmLabel="Remove"
        onConfirm={async () => {
          const result = await deleteSource(source.id);
          if (!result.ok) {
            toast.error(result.error);
            return false;
          }
          removeSourceLocally(source.id);
          return true;
        }}
      />
    </li>
  );
}
