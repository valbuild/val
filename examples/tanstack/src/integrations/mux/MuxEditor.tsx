import { useEffect, useRef, useState } from "react";
import MuxUploader from "@mux/mux-uploader-react";
import type { ValEditorProps } from "@valbuild/tanstack";
import type { t } from "../../../val.config";
import type { muxFields } from "../../routes/_site.integrations.val";
import {
  Chosen,
  EditorPanel,
  ErrorLine,
  messageOf,
  ManageLink,
} from "../editorUi";
import { createUpload, getUpload } from "./functions";
import { clock, muxThumbnail } from "./muxUrls";

type Step =
  | { name: "chosen" }
  | { name: "upload"; error?: string }
  | { name: "processing"; uploadId: string; error?: string };

/** Upload a video with Mux's own uploader, and wait until it can be played. */
export default function MuxEditor({
  value,
  onChange,
  readonly,
  setBusy,
}: ValEditorProps<t.inferSource<typeof muxFields>>) {
  const [step, setStep] = useState<Step>(
    value.playbackId ? { name: "chosen" } : { name: "upload" },
  );
  const upload = useRef<{ id: string; fileName: string } | null>(null);
  // The title may be typed while Mux works, so the newest value is the one
  // to add the video to.
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  const waitingFor = step.name === "processing" ? step.uploadId : null;
  const stopped = step.name === "processing" && step.error !== undefined;
  useEffect(() => {
    if (waitingFor === null || stopped) return;
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    const ask = async () => {
      try {
        const state = await getUpload({ data: waitingFor });
        if (gone) return;
        if (state.status === "processing") {
          timer = setTimeout(ask, 1500);
          return;
        }
        if (state.status === "failed") {
          setStep({
            name: "upload",
            error: "Mux could not read this file. Try another one.",
          });
          return;
        }
        const { value, onChange } = latest.current;
        const saved = await onChange({
          ...value,
          title: value.title || (upload.current?.fileName ?? ""),
          playbackId: state.playbackId,
          seconds: state.seconds,
        });
        if (!gone) {
          setStep(
            saved.status === "ok"
              ? { name: "chosen" }
              : {
                  name: "processing",
                  uploadId: waitingFor,
                  error: saved.message,
                },
          );
        }
      } catch (error) {
        if (!gone) {
          setStep({
            name: "processing",
            uploadId: waitingFor,
            error: messageOf(error),
          });
        }
      }
    };
    void ask();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [waitingFor, stopped]);

  // Said until the video is in the content: leaving before that loses it
  const working = waitingFor !== null && !stopped;
  useEffect(() => {
    if (!working) return;
    setBusy("Mux is preparing the video");
    return () => setBusy(null);
  }, [working, setBusy]);

  return (
    <EditorPanel>
      {value.playbackId !== "" && (
        <Chosen
          image={muxThumbnail(value.playbackId)}
          title={value.title}
          detail={clock(value.seconds)}
          {...(!readonly &&
            step.name === "chosen" && {
              action: "Upload another video",
              onAction: () => setStep({ name: "upload" }),
            })}
        />
      )}
      {step.name === "upload" && !readonly && (
        <>
          {step.error && <ErrorLine message={step.error} />}
          <MuxUploader
            style={{ width: "100%", minHeight: 180 }}
            endpoint={async (file?: File) => {
              const { id, url } = await createUpload();
              upload.current = {
                id,
                fileName: (file?.name ?? "").replace(/\.[^.]+$/, ""),
              };
              return url;
            }}
            onUploadStart={() => setBusy("Uploading a video to Mux")}
            onUploadError={() => setBusy(null)}
            onSuccess={() => {
              setBusy(null);
              if (upload.current) {
                setStep({ name: "processing", uploadId: upload.current.id });
              }
            }}
          />
          <p className="ie-quiet">
            The video is added to Mux at once, and stays there if you discard
            this change.
          </p>
        </>
      )}
      {step.name === "processing" &&
        (step.error !== undefined ? (
          <ErrorLine
            message={step.error}
            onRetry={() =>
              setStep({ name: "processing", uploadId: step.uploadId })
            }
          />
        ) : (
          <p role="status">Uploaded. Mux is preparing the video…</p>
        ))}
      <ManageLink href="https://dashboard.mux.com/">
        Manage videos in Mux
      </ManageLink>
    </EditorPanel>
  );
}
