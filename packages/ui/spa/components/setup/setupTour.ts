import { useMemo } from "react";
import { useShellTour } from "../shell/shellTour";
import { editingTourRun } from "../shell/editingTour";
import { mayOfferTour, useTourSeen } from "../../hooks/tourSeen";
import { isTourOffered } from "../../hooks/studioSettings";
import { useStudioSettings } from "../../hooks/useStudioSettings";
import { useValSystem } from "../../stores/react/SystemContext";

/**
 * Starts the editing tour (`editingTour.ts`) from "Your site is ready", or
 * `null` where it is not offered, and then there is no button for it: to
 * someone who has finished or turned it down on any site, where the project
 * turned the tour off, or with no shell to draw it on.
 */
export function useSetupTour(): (() => void) | null {
  const seen = useTourSeen();
  const tour = useShellTour();
  const studio = useStudioSettings();
  const system = useValSystem()?.system ?? null;
  const offered = tour !== null && isTourOffered(studio) && mayOfferTour(seen);
  return useMemo(() => {
    if (tour === null || !offered) return null;
    return () =>
      tour.start(
        editingTourRun({
          // Setup mode is only ever on at the setup's own proposal.
          place: "proposal",
          readSource: (moduleFilePath) =>
            system?.sourceStore.moduleSource(moduleFilePath),
          sketchpadOpen: false,
        }),
      );
  }, [tour, offered, system]);
}
