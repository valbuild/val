import type { ValEditorProps } from "@valbuild/tanstack";
import type { t } from "../../../val.config";
import type { xPostFields } from "../../routes/_site.integrations.val";
import { Chosen, EditorPanel, SearchAndChoose } from "../editorUi";
import { findPosts } from "./functions";
import { postOf } from "./xPosts";

const search = (query: string) => findPosts({ data: query });

/** X charges for each post a search finds, and nothing for a link. */
const costs = (query: string) => postOf(query) === null;

/** Paste a link to a post, or search for one. */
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
          label="Paste a link to a post, or search X"
          hint="A link is in the post's Share menu."
          search={search}
          waitsForButton={costs}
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
