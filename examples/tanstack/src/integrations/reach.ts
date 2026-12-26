/**
 * `fetch` for a service that may be down: no answer within ten seconds is
 * answered as a 503, so there is one place that tells the editor, in words
 * they can use, instead of a bare "fetch failed".
 */
export async function reach(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(10_000), ...init });
  } catch {
    return new Response(null, { status: 503 });
  }
}
