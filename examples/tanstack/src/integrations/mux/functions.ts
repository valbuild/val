import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireValEditor } from "../../val/server";
import { fakeMux } from "../mock/services";
import { reach } from "../reach";

/** Mux's API, with the secret that never leaves the server. */
async function mux<T>(path: string, init: RequestInit = {}): Promise<T> {
  const id = process.env.MUX_TOKEN_ID;
  const secret = process.env.MUX_TOKEN_SECRET;
  const response = await (id && secret ? reach : fakeMux)(
    `https://api.mux.com/video/v1${path}`,
    {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${btoa(`${id}:${secret}`)}`,
      },
    },
  );
  if (!response.ok) {
    throw new Error("Mux could not be reached. Try again in a moment.");
  }
  const { data }: { data: T } = await response.json();
  return data;
}

/**
 * Somewhere to put one video: an address Mux makes for this upload alone. The
 * browser sends the file there itself, so it never passes through this server.
 */
export const createUpload = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ id: string; url: string }> => {
    const editor = await requireValEditor();
    const upload = await mux<{ id: string; url: string }>("/uploads", {
      method: "POST",
      body: JSON.stringify({
        cors_origin: new URL(getRequest().url).origin,
        new_asset_settings: {
          playback_policies: ["public"],
          // Kept on the video in Mux: who in Val uploaded it
          passthrough: editor.id ?? "local",
        },
      }),
    });
    return { id: upload.id, url: upload.url };
  },
);

export type UploadState =
  | { status: "processing" }
  | { status: "ready"; playbackId: string; seconds: number }
  | { status: "failed" };

/** How far Mux has come with a video that was uploaded. */
export const getUpload = createServerFn()
  .validator((id: string) => id)
  .handler(async ({ data: id }): Promise<UploadState> => {
    await requireValEditor();
    const upload = await mux<{ status: string; asset_id?: string }>(
      `/uploads/${encodeURIComponent(id)}`,
    );
    if (["errored", "cancelled", "timed_out"].includes(upload.status)) {
      return { status: "failed" };
    }
    if (upload.asset_id === undefined) return { status: "processing" };
    const asset = await mux<{
      status: "preparing" | "ready" | "errored";
      duration?: number;
      playback_ids?: { id: string }[];
    }>(`/assets/${encodeURIComponent(upload.asset_id)}`);
    if (asset.status === "errored") return { status: "failed" };
    const playbackId = asset.playback_ids?.[0]?.id;
    if (asset.status !== "ready" || playbackId === undefined) {
      return { status: "processing" };
    }
    return {
      status: "ready",
      playbackId,
      seconds: Math.round(asset.duration ?? 0),
    };
  });
