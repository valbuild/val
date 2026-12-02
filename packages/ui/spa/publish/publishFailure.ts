/**
 * A failed publish, as the person is told it: what happened in their terms,
 * and the text content wrote for the log under Details.
 *
 * Content fails a job whose step kept failing on the platform's side with
 * "<step> failed <n> times: <reason>" (valbuild/home,
 * `content/src/val/publishJobs/runner.ts`, `failStep`), e.g. "verify failed
 * 3 times: The canary could not be published (503).". That is true and is
 * what support needs, but it is not something the person can act on, and it
 * does not say the one thing they want to know: that their changes are safe.
 *
 * Every other failure content reports is already written for the person (a
 * stylesheet that could not be read, a page the build broke), and is shown
 * as it is.
 */
export type PublishFailure = {
  /** The sentence the person reads. */
  message: string;
  /** The raw text, folded away under Details. Absent when it is the message. */
  details?: string;
};

/** What each of content's steps was doing, as the end of "Val could not …". */
const STEP_WORDS: Record<string, string> = {
  prepare: "prepare the publish",
  build: "build the new version of the site",
  upload: "upload the new version of the site",
  verify: "check the new version of the site before putting it live",
  "seal-check": "put the new version of the site live",
  "seal-write": "put the new version of the site live",
  record: "put the new version of the site live",
};

const STEP_FAILED = /^([a-z][a-z-]*) failed \d+ times?(?::\s*[\s\S]*)?$/;

export function publishFailure(message: string): PublishFailure {
  const step = STEP_FAILED.exec(message.trim())?.[1];
  if (step === undefined) return { message };
  const doing = STEP_WORDS[step];
  return {
    message:
      "Your changes were not published: " +
      (doing !== undefined
        ? `Val could not ${doing}.`
        : "Val could not finish publishing them.") +
      " Nothing on the site changed, and your changes are kept.",
    details: message,
  };
}
