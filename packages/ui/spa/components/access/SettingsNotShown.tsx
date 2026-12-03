import { PanelEmptyState } from "../shell/FloatingPanel";
import { useWhoCanGrant, whoCanGiveIt } from "./whoCanGrant";

/**
 * The Settings panel for someone without `val:settings:read`.
 *
 * The panel is still offered, because it is where everyone looks; it says
 * why it is empty, and who can change that, rather than that the project has
 * no settings.
 */
export function SettingsNotShown() {
  const admins = useWhoCanGrant();
  return (
    <PanelEmptyState>
      You don&apos;t have access to this project&apos;s settings.{" "}
      {whoCanGiveIt(admins)}
    </PanelEmptyState>
  );
}
