"use client";

import { useState, useTransition } from "react";
import { Copy, Eye, Loader2, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MarkdownWithCitations } from "@/components/markdown-with-citations";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useNotebook } from "./notebook-context";
import { createNote, deleteNote, updateNote, type Note } from "./note-actions";

type Props = { note: Note | "new" | null; onClose: () => void };

/** View (rendered Markdown) or edit a note; "new" opens an empty editor. */
export function NoteDialog({ note, onClose }: Props) {
  return (
    <Dialog open={note !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-2xl">
        {note !== null && <NoteBody key={note === "new" ? "new" : note.id} note={note} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function NoteBody({ note, onClose }: { note: Note | "new"; onClose: () => void }) {
  const { notebookId, upsertNote, removeNote } = useNotebook();
  const isNew = note === "new";
  const [editing, setEditing] = useState(isNew);
  const [title, setTitle] = useState(isNew ? "New note" : note.title);
  const [content, setContent] = useState(isNew ? "" : note.content);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      const result = isNew
        ? await createNote({ notebookId, title, content })
        : await updateNote({ id: note.id, title, content });
      if (!result.ok) return void toast.error(result.error);
      upsertNote(result.data);
      toast.success("Note saved");
      if (isNew) onClose();
      else setEditing(false);
    });
  }

  return (
    <>
      <DialogHeader>
        {editing ? (
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} aria-label="Note title" className="font-medium" />
        ) : (
          <DialogTitle className="pr-8">{title}</DialogTitle>
        )}
        <DialogDescription className="sr-only">{editing ? "Edit note" : "Note content"}</DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {editing ? (
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write in Markdown…"
            className="min-h-80 font-mono text-sm"
            aria-label="Note content"
            autoFocus={!isNew}
          />
        ) : (
          <MarkdownWithCitations content={content || "_Empty note_"} citations={[]} />
        )}
      </div>

      <DialogFooter className="gap-2 sm:justify-between">
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)} disabled={pending}>
              <Trash2 /> Delete
            </Button>
          )}
          {!editing && (
            <Button
              variant="ghost"
              onClick={() => {
                void navigator.clipboard.writeText(content);
                toast.success("Copied");
              }}
            >
              <Copy /> Copy
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          {editing && !isNew && (
            <Button variant="outline" onClick={() => setEditing(false)} disabled={pending}>
              <Eye /> Preview
            </Button>
          )}
          {editing ? (
            <Button onClick={save} disabled={pending || !title.trim()}>
              {pending && <Loader2 className="animate-spin" />} Save
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
          )}
        </div>
      </DialogFooter>

      {!isNew && (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title="Delete note?"
          description={`“${title}” will be permanently deleted.`}
          onConfirm={async () => {
            const result = await deleteNote(note.id);
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            removeNote(note.id);
            onClose();
            return true;
          }}
        />
      )}
    </>
  );
}
