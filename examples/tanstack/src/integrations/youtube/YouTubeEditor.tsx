import type { ValEditorProps } from "@valbuild/tanstack";
import type { t } from "../../../val.config";
import type { youtubeFields } from "../../routes/_site.integrations.val";
import { Chosen, EditorPanel, SearchAndChoose, ManageLink } from "../editorUi";
import { searchVideos } from "./functions";
import { youtubeThumbnail } from "./youtubeUrls";

const search = (query: string) => searchVideos({ data: query });

/** Paste a link, or search the channel. */
export default function YouTubeEditor({
  value,
  onChange,
  readonly,
}: ValEditorProps<t.inferSource<typeof youtubeFields>>) {
  return (
    <EditorPanel>
      {value.videoId !== "" && (
        <Chosen
          image={youtubeThumbnail(value.videoId)}
          title={value.title}
          detail={value.channel}
        />
      )}
      {!readonly && (
        <SearchAndChoose
          label="Paste a YouTube link, or search"
          search={search}
          current={value.videoId}
          onChoose={({ id, title, detail }) =>
            void onChange({ ...value, videoId: id, title, channel: detail })
          }
        />
      )}
      <ManageLink href="https://studio.youtube.com/">
        Upload and manage videos in YouTube Studio
      </ManageLink>
    </EditorPanel>
  );
}
