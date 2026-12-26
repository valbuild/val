import { useState } from "react";
import type { ValEditorProps } from "@valbuild/tanstack";
import type { t } from "../../../val.config";
import type { mapFields } from "../../routes/_site.integrations.val";
import { Chosen, EditorPanel, SearchAndChoose } from "../editorUi";
import { LeafletMap } from "./LeafletMap";
import { searchPlaces } from "./functions";

const search = (query: string) => searchPlaces({ data: query });

/** Find an address, or drag the pin to where it should be. */
export default function MapEditor({
  value,
  onChange,
  readonly,
}: ValEditorProps<t.inferSource<typeof mapFields>>) {
  const [searching, setSearching] = useState(value.address === "");
  return (
    <EditorPanel>
      {searching ? (
        <SearchAndChoose
          label="Search for an address"
          search={search}
          onChoose={(place) => {
            void onChange({
              ...value,
              address: [place.title, place.detail].filter(Boolean).join(", "),
              latitude: place.latitude,
              longitude: place.longitude,
              zoom: 16,
            });
            setSearching(false);
          }}
        />
      ) : (
        <Chosen
          title={value.address}
          detail={
            readonly
              ? "You can look at this, but not change it"
              : "Drag the pin to move it"
          }
          {...(!readonly && {
            action: "Find another address",
            onAction: () => setSearching(true),
          })}
        />
      )}
      {value.address !== "" && (
        <LeafletMap
          height={260}
          position={value}
          {...(!readonly && {
            onMove: (at) => void onChange({ ...value, ...at }),
          })}
        />
      )}
    </EditorPanel>
  );
}
