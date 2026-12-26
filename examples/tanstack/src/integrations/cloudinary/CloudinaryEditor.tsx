import { useEffect, useRef, useState } from "react";
import type { ValEditorProps } from "@valbuild/tanstack";
import type { t } from "../../../val.config";
import type { cloudinaryFields } from "../../routes/_site.integrations.val";
import {
  Chosen,
  EditorPanel,
  ErrorLine,
  messageOf,
  ManageLink,
} from "../editorUi";
import { getCloudinarySetup } from "./functions";
import { sized } from "./sized";

type Asset = {
  public_id: string;
  secure_url: string;
  width: number;
  height: number;
};
type MediaLibrary = { show: () => void; hide: () => void };
declare global {
  interface Window {
    cloudinary?: {
      createMediaLibrary: (
        options: {
          cloud_name: string;
          api_key: string;
          multiple: boolean;
        },
        handlers: {
          insertHandler: (data: { assets: Asset[] }) => void;
          hideHandler?: () => void;
        },
      ) => MediaLibrary;
    };
  }
}

/**
 * Cloudinary's own media library, which wants the whole window: `setExpanded`
 * gives it the Studio's.
 */
export default function CloudinaryEditor({
  value,
  onChange,
  readonly,
  expanded,
  setExpanded,
}: ValEditorProps<t.inferSource<typeof cloudinaryFields>>) {
  const library = useRef<MediaLibrary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  const open = async () => {
    setError(null);
    try {
      library.current ??= await createLibrary(
        (asset) => {
          const { value, onChange } = latest.current;
          void onChange({
            ...value,
            publicId: asset.public_id,
            url: asset.secure_url,
            width: asset.width,
            height: asset.height,
          });
          setExpanded(false);
        },
        () => setExpanded(false),
      );
      setExpanded(true);
      library.current.show();
    } catch (err) {
      setError(messageOf(err));
    }
  };
  // Closed from the Studio's side: the library is not left open in the field
  useEffect(() => {
    if (!expanded) library.current?.hide();
  }, [expanded]);

  return (
    <EditorPanel>
      {error !== null && <ErrorLine message={error} onRetry={open} />}
      {value.publicId !== "" ? (
        <Chosen
          image={sized(value.url, 240)}
          title={value.publicId}
          detail={`${value.width} × ${value.height}`}
          {...(!readonly && {
            action: "Choose another image",
            onAction: open,
          })}
        />
      ) : (
        !readonly && (
          <button
            type="button"
            className="ie-button"
            data-primary
            onClick={open}
          >
            Open the Cloudinary library
          </button>
        )
      )}
      <ManageLink href="https://console.cloudinary.com/">
        Manage images in Cloudinary
      </ManageLink>
    </EditorPanel>
  );
}

async function createLibrary(
  onInsert: (asset: Asset) => void,
  onHide: () => void,
): Promise<MediaLibrary> {
  const { script, cloudName, apiKey } = await getCloudinarySetup();
  if (window.cloudinary === undefined) {
    await new Promise<void>((resolve, reject) => {
      const element = document.createElement("script");
      element.src = script;
      element.onload = () => resolve();
      element.onerror = () => {
        element.remove();
        reject(new Error("Cloudinary's library could not be loaded."));
      };
      document.head.append(element);
    });
  }
  if (window.cloudinary === undefined) {
    throw new Error("Cloudinary's library could not be loaded.");
  }
  return window.cloudinary.createMediaLibrary(
    { cloud_name: cloudName, api_key: apiKey, multiple: false },
    {
      insertHandler: ({ assets: [asset] }) => asset && onInsert(asset),
      hideHandler: onHide,
    },
  );
}
