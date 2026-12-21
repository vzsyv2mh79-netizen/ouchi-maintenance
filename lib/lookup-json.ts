import { NextResponse } from "next/server";

// Even rejected requests may relate to a private search.
export function lookupReply(value: unknown, init?: ResponseInit) {
  const response = NextResponse.json(value, init);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function lookupBody(request: Request, limit: number) {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json" || new URL(request.url).search ||
      Number(request.headers.get("content-length") ?? 0) > limit || !request.body) throw new Error();
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let n = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      if (value.byteLength > limit - n) throw new Error();
      bytes.set(value, n);
      n += value.byteLength;
    }
  } finally {
    await reader.cancel();
  }
  const body: unknown = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes.subarray(0, n)));
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  return body as Record<string, unknown>;
}
