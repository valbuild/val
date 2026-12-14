import type { TransientError } from "../stores/StatusStore";
import { toast } from "./designSystem/sonner";
import { namedAction } from "./transientErrorActions";
import { ActionErrorToast } from "./ActionErrorToast";

const TOAST_DURATION = 6000;

/**
 * One error, as a toast: the one place that decides how, so the Studio and its
 * stories show the same thing.
 *
 * `action` is a button the caller chose for this error, and wins. Otherwise a
 * fix on another page is drawn by `ActionErrorToast`, with the button under the
 * text and kept until dismissed; anything else is sonner's own error toast,
 * with the store's named action beside it.
 */
export function showTransientErrorToast(
  error: TransientError,
  {
    action,
    retrySave,
  }: {
    action?: { label: string; onClick: () => void };
    retrySave?: () => void;
  } = {},
) {
  if (action === undefined && typeof error.action === "object") {
    const link = error.action;
    toast.custom(
      (id) => (
        <ActionErrorToast
          message={error.message}
          details={error.details}
          action={{ label: link.label, url: link.url }}
          onDismiss={() => toast.dismiss(id)}
        />
      ),
      { id: error.id, duration: Infinity },
    );
    return;
  }
  const button =
    action ??
    namedAction(error.action, retrySave !== undefined ? { retrySave } : {});
  toast.error(error.message, {
    id: error.id,
    description: error.details,
    duration: TOAST_DURATION,
    ...(button !== undefined ? { action: button } : {}),
  });
}
