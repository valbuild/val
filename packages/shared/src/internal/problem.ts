import { z } from "zod";

/**
 * An error the content service wrote for a PERSON, with where it is fixed.
 *
 * The content service knows things Val cannot: that its GitHub app lost access
 * to the repository, who can give it back, which page of admin.val.build does
 * it. Rather than a shape per error, every error answer MAY carry one of these
 * at the top level of its JSON body, next to `statusCode` / `message` /
 * `details`, and Val passes it through to whatever the person is looking at.
 * Its type is mirrored in valbuild/home's `@valbuild/types`; the mock content
 * host in `homeWireContract.test.ts` holds both to it.
 *
 * - `code` is stable, for tests and for telling errors apart. The Studio never
 *   branches on a particular one: what to say and where to go are the
 *   service's to decide, so a new error needs no Val release.
 * - `message` is written for the person, in their terms. It replaces the
 *   generic "Val Build refused to ..." sentence; the status line and raw body
 *   stay in the details.
 * - `action` is a page where the fix is, when there is one.
 * - `retryable` says whether asking again can help. Absent, the caller decides
 *   from the status, as it does without a problem.
 *
 * Optional everywhere it appears: an older content service never sends it, and
 * what Val does then is what it always did.
 */
export const Problem = z.object({
  code: z.string(),
  message: z.string(),
  action: z.object({ label: z.string(), url: z.string() }).optional(),
  retryable: z.boolean().optional(),
});
export type Problem = z.infer<typeof Problem>;

/**
 * The `problem` an error body carries, if it carries a well-formed one.
 *
 * Never throws: a body that is not JSON, or a `problem` from a newer service
 * that does not parse, is read as having none, and the caller says what it
 * would have said anyway.
 */
export function problemOfBody(body: unknown): Problem | null {
  if (typeof body === "string") {
    try {
      return problemOfBody(JSON.parse(body));
    } catch {
      return null;
    }
  }
  if (typeof body !== "object" || body === null || !("problem" in body)) {
    return null;
  }
  const parsed = Problem.safeParse(body.problem);
  return parsed.success ? parsed.data : null;
}
