/** Result shape returned by every Server Action. Never carries raw provider errors. */
export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data });
export const fail = (error: string): ActionResult<never> => ({ ok: false, error });

/** Form state used with React's useActionState. */
export type FormState = { error?: string; message?: string } | undefined;
