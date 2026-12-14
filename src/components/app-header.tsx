import Link from "next/link";
import { BookOpenText, LogOut } from "lucide-react";
import { signOut } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";

type Props = { email: string; children?: React.ReactNode };

/** Top bar shared by the notebook list and the notebook workspace. */
export function AppHeader({ email, children }: Props) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-background px-4">
      <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="All notebooks">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <BookOpenText className="size-4" />
        </span>
        <span className="hidden sm:inline">Notebook</span>
      </Link>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      <span className="hidden max-w-48 truncate text-sm text-muted-foreground md:inline" title={email}>
        {email}
      </span>
      <form action={signOut}>
        <Button type="submit" variant="ghost" size="sm" aria-label="Sign out">
          <LogOut />
          <span className="hidden sm:inline">Sign out</span>
        </Button>
      </form>
    </header>
  );
}
