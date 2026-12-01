import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";

export const latSchema = z.coerce.number().min(48).max(50.5);
export const lonSchema = z.coerce.number().min(15).max(18.5);

export function parseQuery<T extends z.ZodTypeAny>(url: string, schema: T): { ok: true; data: z.infer<T> } | { ok: false; res: NextResponse } {
  const params = Object.fromEntries(new URL(url).searchParams.entries());
  const parsed = schema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      res: NextResponse.json({ error: "Neplatné parametry", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 }),
    };
  }
  return { ok: true, data: parsed.data };
}

export function json<T>(data: T, headers?: HeadersInit, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers });
}

/** Promise se zárukou doby – pro volitelné zdroje (zpoždění), které nesmí brzdit odpověď. */
export async function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<T>((resolve) => (timer = setTimeout(() => resolve(fallback), ms)))]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
