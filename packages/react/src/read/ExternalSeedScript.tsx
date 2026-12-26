import React from "react";
import { externalSeedScript, type ExternalPageStore } from "./externalPage";

/**
 * Writes what this server render read of external records into the page, for
 * the browser to start from. Rendered by both frameworks' providers, AFTER
 * their children: the reads those started are the ones it waits for.
 *
 * Plain React, not a framework's way into its HTML stream: TanStack Start took
 * its one away (`router.serverSsr.injectScript`), and this needs none. In a
 * boundary of its own, so waiting holds nothing else back.
 *
 * A read a later boundary starts once this has rendered is not in it, and the
 * browser fetches that one.
 */
export function ExternalSeedScript(props: {
  store: ExternalPageStore;
  nonce?: string;
}) {
  return (
    <React.Suspense fallback={null}>
      <Seeds {...props} />
    </React.Suspense>
  );
}

function Seeds({ store, nonce }: { store: ExternalPageStore; nonce?: string }) {
  // The script removes itself as it runs, so nothing is there to hydrate.
  if (typeof window !== "undefined") return null;
  for (
    let waiting = store.waiting();
    waiting !== null;
    waiting = store.waiting()
  ) {
    React.use(waiting);
  }
  const seeds = store.takeAnswered();
  return seeds.length === 0 ? null : (
    <script
      nonce={nonce}
      dangerouslySetInnerHTML={{ __html: externalSeedScript(seeds) }}
    />
  );
}
