import { NextResponse } from "next/server";
import { getNetwork } from "@/lib/server/network";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Celý jízdní řád (zastávky, nástupiště, vzory tras a výjezdy) pro offline režim v telefonu.
 * ~2 MB JSON (po kompresi ~300 kB); telefon si ho drží v mezipaměti a obnovuje na pozadí.
 */
export async function GET() {
  const { index } = await getNetwork();
  return NextResponse.json(index.data, {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400", "X-Network-Generated": index.data.generatedAt },
  });
}
