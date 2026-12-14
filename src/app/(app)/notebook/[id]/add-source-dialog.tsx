"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Globe, Loader2, Type, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ACCEPT_ATTRIBUTE, MAX_UPLOAD_BYTES, storagePathFor, uploadInfo } from "@/lib/sources";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { useNotebook } from "./notebook-context";
import { addFileSource, addTextSource, addUrlSource } from "./source-actions";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

export function AddSourceDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add sources</DialogTitle>
          <DialogDescription>Answers in this notebook are based only on the sources you add.</DialogDescription>
        </DialogHeader>
        {open && <AddSourceTabs onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function AddSourceTabs({ onDone }: { onDone: () => void }) {
  return (
    <Tabs defaultValue="upload" className="gap-4">
      <TabsList className="w-full">
        <TabsTrigger value="upload">
          <Upload /> Upload
        </TabsTrigger>
        <TabsTrigger value="url">
          <Globe /> Website
        </TabsTrigger>
        <TabsTrigger value="text">
          <Type /> Paste text
        </TabsTrigger>
      </TabsList>
      <TabsContent value="upload">
        <UploadTab onDone={onDone} />
      </TabsContent>
      <TabsContent value="url">
        <UrlTab onDone={onDone} />
      </TabsContent>
      <TabsContent value="text">
        <TextTab onDone={onDone} />
      </TabsContent>
    </Tabs>
  );
}

function UploadTab({ onDone }: { onDone: () => void }) {
  const { notebookId, userId, refreshSources } = useNotebook();
  const supabase = useMemo(() => createClient(), []);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [pending, startTransition] = useTransition();
  const [progress, setProgress] = useState<string>();

  function handleFiles(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (files.length === 0) return;

    startTransition(async () => {
      let added = 0;
      for (const [i, file] of files.entries()) {
        const info = uploadInfo(file.name);
        if (!info) {
          toast.error(`${file.name}: unsupported type. Use PDF, TXT or Markdown.`);
          continue;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          toast.error(`${file.name}: larger than 10 MB.`);
          continue;
        }
        if (file.size === 0) {
          toast.error(`${file.name}: the file is empty.`);
          continue;
        }
        setProgress(`Uploading ${i + 1} of ${files.length}: ${file.name}`);
        const path = storagePathFor(userId, notebookId, file.name);
        // storage-js sends File bodies with file.type (often "" for .md): normalize it.
        const typed = new File([file], file.name, { type: info.mime });
        const { error } = await supabase.storage.from("sources").upload(path, typed, { upsert: false });
        if (error) {
          toast.error(`${file.name}: upload failed.`);
          continue;
        }
        const result = await addFileSource({ notebookId, storagePath: path, fileName: file.name });
        if (!result.ok) {
          toast.error(`${file.name}: ${result.error}`);
          await supabase.storage.from("sources").remove([path]);
          continue;
        }
        added++;
      }
      setProgress(undefined);
      if (added > 0) {
        toast.success(added === 1 ? "Source added — processing…" : `${added} sources added — processing…`);
        await refreshSources();
        onDone();
      }
    });
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors",
        dragging ? "border-primary bg-primary/5" : "border-border",
      )}
    >
      {pending ? (
        <>
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {progress ?? "Working…"}
          </p>
        </>
      ) : (
        <>
          <Upload className="size-6 text-muted-foreground" />
          <div>
            <p className="text-sm font-medium">Drag & drop files here</p>
            <p className="text-xs text-muted-foreground">PDF, TXT or Markdown · up to 10 MB each</p>
          </div>
          <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
            Choose files
          </Button>
        </>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        aria-label="Choose files to upload"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function UrlTab({ onDone }: { onDone: () => void }) {
  const { notebookId, refreshSources } = useNotebook();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await addUrlSource({ notebookId, url });
          if (!result.ok) return setError(result.error);
          toast.success("Website added — processing…");
          await refreshSources();
          onDone();
        });
      }}
    >
      <Label htmlFor="source-url">Website URL</Label>
      <Input
        id="source-url"
        type="text"
        inputMode="url"
        placeholder="https://example.com/article"
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setError(undefined);
        }}
        aria-invalid={Boolean(error)}
        autoFocus
      />
      <p className="text-xs text-muted-foreground">The readable text of the page is imported. Paywalled pages may not work.</p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending || url.trim().length === 0}>
        {pending && <Loader2 className="animate-spin" />} Add website
      </Button>
    </form>
  );
}

function TextTab({ onDone }: { onDone: () => void }) {
  const { notebookId, refreshSources } = useNotebook();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await addTextSource({ notebookId, title, text });
          if (!result.ok) return setError(result.error);
          toast.success("Text added — processing…");
          await refreshSources();
          onDone();
        });
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="source-title">Title (optional)</Label>
        <Input id="source-title" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="source-text">Text</Label>
        <Textarea
          id="source-text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(undefined);
          }}
          placeholder="Paste notes, an article, a transcript…"
          className="max-h-72 min-h-40"
          aria-invalid={Boolean(error)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending || text.trim().length === 0}>
        {pending && <Loader2 className="animate-spin" />} Add text
      </Button>
    </form>
  );
}
