import { readFile } from "node:fs/promises";
import { getDb } from "@jobpilot/core/db";
import { getResumeVersion } from "@jobpilot/core/tailoring";

/** A tailored resume's PDF, only once it passed the read-back check. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const version = Number.isSafeInteger(id) ? getResumeVersion(getDb(), id) : null;
  if (!version?.pdfPath || !version.content?.pdf?.ok) return new Response("Not found", { status: 404 });
  const file = await readFile(version.pdfPath).catch(() => null);
  if (!file) return new Response("The PDF file is missing. Tailor again to make a new one.", { status: 404 });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${version.content.pdf.fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
