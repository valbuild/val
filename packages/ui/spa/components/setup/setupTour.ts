/**
 * Starts the editing tour from "Your site is ready", or `null` where it is
 * not offered, and then there is no button for it.
 *
 * Not offered yet: the editing tour is valbuild/val#1225. Once that is in,
 * this is the one place to switch it on -- its `useShellTour`, `isTourOffered`
 * and `mayOfferTour(useTourSeen())` say whether, and `editingTourRun` what to
 * start -- and its own offer in the chat (`ReadyTourOffer`) goes, or the
 * person is asked twice.
 */
export function useSetupTour(): (() => void) | null {
  return null;
}
