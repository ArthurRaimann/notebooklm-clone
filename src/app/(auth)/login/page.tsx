import { Suspense } from "react";
import type { Metadata } from "next";
import { signIn } from "../actions";
import { AuthForm } from "../auth-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <Suspense>
        <ConfirmationError searchParams={searchParams} />
      </Suspense>
      <AuthForm mode="login" action={signIn} />
    </>
  );
}

async function ConfirmationError({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { error } = await searchParams;
  if (error !== "confirmation") return null;
  return (
    <p role="alert" className="mb-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
      The confirmation link is invalid or has expired.
    </p>
  );
}
