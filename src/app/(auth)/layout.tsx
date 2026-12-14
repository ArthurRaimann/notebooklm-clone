import { BookOpenText } from "lucide-react";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center bg-muted/40 px-4">
      <div className="w-full max-w-sm rounded-2xl border bg-background p-8 shadow-sm">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <div className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <BookOpenText className="size-5" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Notebook</h1>
          <p className="text-sm text-muted-foreground">Your AI research assistant, grounded in your sources.</p>
        </div>
        {children}
      </div>
    </main>
  );
}
