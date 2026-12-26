import type { t } from "../../../val.config";
import type { formFields } from "../../routes/_site.integrations.val";

/**
 * A stand-in for the form HubSpot would draw: the real one is HubSpot's embed
 * script, given `formId` and the account's portal id.
 */
export default function FormSection({
  heading,
  formId,
  formName,
}: t.inferSchema<typeof formFields>) {
  if (!formId) return null;
  return (
    <section>
      <h2>{heading}</h2>
      <form
        aria-label={formName}
        onSubmit={(event) => event.preventDefault()}
        style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}
      >
        <input
          type="email"
          aria-label="Your email"
          placeholder="you@example.com"
          style={{
            flex: "1 1 12rem",
            minWidth: 0,
            padding: "0.6rem",
            font: "inherit",
          }}
        />
        <button
          type="submit"
          style={{ padding: "0.6rem 1.25rem", font: "inherit" }}
        >
          Sign up
        </button>
      </form>
    </section>
  );
}
