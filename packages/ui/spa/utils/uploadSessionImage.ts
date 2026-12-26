/**
 * An image put into an assistant session on the content server
 * (`/ai/images`), answered with the key a message refers to it by
 * (`image_key`). The one upload: a picture the person attaches in the chat
 * (`useAI`'s `uploadAiImage`), and a failed check's screenshot handed to
 * Diagnose with AI (`useDiagnosis`).
 *
 * A session that does not exist yet is created by it, in `proposal` when one
 * is given.
 */
export async function uploadSessionImage(input: {
  contentBaseUrl: string;
  contentAuthNonce: string | null;
  sessionId: string;
  /** The proposal the session belongs to, when the upload creates it. */
  proposal: string | null;
  body: Blob;
  width: number;
  height: number;
  mimeType: string;
  fetchImpl?: typeof fetch;
}): Promise<{ key: string }> {
  const headers: Record<string, string> = {
    "Content-Type": input.body.type || "application/octet-stream",
    "Content-Length": String(input.body.size),
  };
  if (input.contentAuthNonce) {
    headers["x-val-auth-nonce"] = input.contentAuthNonce;
  }
  const queryParams = new URLSearchParams();
  queryParams.set("sessionid", encodeURIComponent(input.sessionId));
  if (input.proposal !== null) {
    queryParams.set("proposal", input.proposal);
  }
  queryParams.set("width", encodeURIComponent(input.width || 0));
  queryParams.set("height", encodeURIComponent(input.height || 0));
  queryParams.set("mimetype", encodeURIComponent(input.mimeType));
  const res = await (input.fetchImpl ?? fetch)(
    `${input.contentBaseUrl}/ai/images?${queryParams.toString()}`,
    {
      method: "POST",
      headers,
      body: await input.body.arrayBuffer(),
    },
  );
  if (!res.ok) {
    throw new Error(`Upload failed: ${res.status} ${res.statusText}`);
  }
  const answer: unknown = await res.json();
  if (
    typeof answer !== "object" ||
    answer === null ||
    !("key" in answer) ||
    typeof answer.key !== "string"
  ) {
    throw new Error("The upload did not answer a key.");
  }
  return { key: answer.key };
}
