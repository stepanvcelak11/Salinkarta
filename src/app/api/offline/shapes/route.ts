import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tvary úseků linek mezi nástupišti (po kolejích / silnici) – vozy podle jízdního řádu offline. */
export async function GET() {
  try {
    const t = await readFile(path.join(process.cwd(), "data", "line-geometry.json"), "utf8");
    return new NextResponse(t, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800" } });
  } catch {
    return NextResponse.json({ pairs: {} });
  }
}
