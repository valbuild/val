import type { ValEditorProps } from "@valbuild/tanstack";
import type { t } from "../../../val.config";
import type { xPostFields } from "../../routes/_site.integrations.val";
import { Chosen, EditorPanel, SearchAndChoose } from "../editorUi";
import { findPost } from "./functions";

const search = (link: string) => findPost({ data: link });

/** Paste a link to a post. */
export default function XPostEditor({
  value,
  onChange,
  readonly,
}: ValEditorProps<t.inferSource<typeof xPostFields>>) {
  return (
    <EditorPanel>
      {value.postId !== "" && (
        <Chosen title={value.author} detail={value.text} />
      )}
      {!readonly && (
        <SearchAndChoose
          label="Paste a link to a post on X"
          hint="Copy the link from the post's Share menu."
          search={search}
          current={value.postId}
          onChoose={({ id, title, detail, url }) =>
            void onChange({
              ...value,
              postId: id,
              url,
              author: title,
              text: detail,
            })
          }
        />
      )}
    </EditorPanel>
  );
}
