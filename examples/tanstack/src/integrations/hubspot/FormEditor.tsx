import type { ValEditorProps } from "@valbuild/tanstack";
import type { t } from "../../../val.config";
import type { formFields } from "../../routes/_site.integrations.val";
import { Chosen, EditorPanel, SearchAndChoose, ManageLink } from "../editorUi";
import { listForms } from "./functions";

const search = (query: string) => listForms({ data: query });

/**
 * Choose a form. `user` is for what is SHOWN: `listForms` asks the server for
 * the same role, and that is what keeps someone out.
 */
export default function FormEditor({
  value,
  onChange,
  readonly,
  user,
}: ValEditorProps<t.inferSource<typeof formFields>>) {
  const who = user.name ?? user.email;
  return (
    <EditorPanel>
      {value.formId !== "" && (
        <Chosen title={value.formName} detail="This form is on the page" />
      )}
      {!readonly && (
        <SearchAndChoose
          label="Find a form"
          search={search}
          current={value.formId}
          onChoose={({ id, title }) =>
            void onChange({ ...value, formId: id, formName: title })
          }
        />
      )}
      <p className="ie-quiet">
        {who === null
          ? "Running locally, where nobody signs in"
          : `Signed in as ${who}${user.roles.length > 0 ? ` (${user.roles.join(", ")})` : ""}`}
      </p>
      <ManageLink href="https://app.hubspot.com/">
        Manage forms in HubSpot
      </ManageLink>
    </EditorPanel>
  );
}
