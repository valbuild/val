import { localeName } from "../../utils/localeName";
import { useWhoCanGrant, whoCanGiveIt } from "./whoCanGrant";
import { RequestAccessButton } from "./RequestAccess";
import type { LocaleAccessAt } from "./useLocaleAccessAt";

/**
 * Says why a page is read-only, or not shown, for a member whose access is to
 * some languages only. Nothing for a level of "write".
 *
 * Quiet on purpose: the page still opens — a link to it should never look
 * broken — and the fields say read-only on their own. This names the reason.
 */
export function LocaleAccessNote({ locale, level }: LocaleAccessAt) {
  const admins = useWhoCanGrant();
  if (level === "write") {
    return null;
  }
  const language = locale === null ? null : (localeName(locale) ?? locale);
  const wants = level === "read" ? "write" : "read";
  return (
    <div
      role="note"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border-primary bg-bg-secondary px-3 py-2 text-sm text-fg-secondary"
    >
      <span className="min-w-0 flex-1">
        {level === "read"
          ? language === null
            ? "This content is not in one language, and you can change content only in the languages you have been given. You can read it."
            : `You can read ${language} content, but not change it.`
          : `You don't have access to ${language ?? "this language"}. ${whoCanGiveIt(admins)}`}
      </span>
      {language !== null && (
        <RequestAccessButton
          ask={{
            what: `${wants} ${language}`,
            ...(locale !== null ? { want: { locale, level: wants } } : {}),
            how: `Languages are set per person: open their entry in Settings → Access and set ${language} to ${wants === "write" ? "Write" : "Read"}.`,
          }}
        />
      )}
    </div>
  );
}
