import type { ModuleFilePath } from "@valbuild/core";
import {
  isExternalKeyPresent,
  type AskExternalKeys,
  type ModuleContent,
} from "@valbuild/shared/internal";

type Kept = { stored: boolean; at: number };

/** Long enough that typing on a page does not ask per keystroke. */
const KEPT_FOR_MS = 30_000;

/**
 * Which entries of an external record there are: the store's answer, kept for
 * a while, with the Studio's own edits on top (`isExternalKeyPresent`, the
 * rule the server's readers use).
 *
 * Kept per key and never as "all of them": a store is not listed to check one
 * reference. The store changes on its own clock, so {@link forget} is what
 * makes a check current -- a publish, and Try again.
 */
export class ExternalKeys {
  private readonly kept = new Map<ModuleFilePath, Map<string, Kept>>();

  constructor(
    private readonly askStore: AskExternalKeys,
    private readonly editsOf: (
      moduleFilePath: ModuleFilePath,
    ) => ModuleContent | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  forget(): void {
    this.kept.clear();
  }

  /** A failure is not kept: the next check asks again. */
  readonly ask: AskExternalKeys = async (moduleFilePath, keys) => {
    const kept = this.kept.get(moduleFilePath) ?? new Map<string, Kept>();
    this.kept.set(moduleFilePath, kept);
    const unknown = keys.filter((key) => {
      const answer = kept.get(key);
      return answer === undefined || this.now() - answer.at >= KEPT_FOR_MS;
    });
    if (unknown.length > 0) {
      const answer = await this.askStore(moduleFilePath, unknown);
      if (answer.status === "unavailable") return answer;
      for (const key of unknown) {
        kept.set(key, { stored: answer.present.has(key), at: this.now() });
      }
    }
    // Read after the wait: an edit can have landed during it.
    const edits = this.editsOf(moduleFilePath)?.entries;
    return {
      status: "answered",
      present: new Set(
        keys.filter((key) =>
          isExternalKeyPresent(
            key,
            edits?.get(key),
            kept.get(key)?.stored === true,
          ),
        ),
      ),
    };
  };
}
