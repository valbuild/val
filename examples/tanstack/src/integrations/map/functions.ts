import { createServerFn } from "@tanstack/react-start";
import { requireValEditor } from "../../val/server";
import { fakeMapbox } from "../mock/services";
import { reach } from "../reach";

export type Place = {
  id: string;
  title: string;
  detail: string;
  latitude: number;
  longitude: number;
};

/** Find an address, for the editor of a map section. */
export const searchPlaces = createServerFn()
  .validator((query: string) => query)
  .handler(async ({ data: query }): Promise<Place[]> => {
    await requireValEditor();
    if (query.trim().length < 3) return [];
    const token = process.env.MAPBOX_TOKEN;
    const url = new URL("https://api.mapbox.com/search/geocode/v6/forward");
    url.searchParams.set("q", query);
    // The answer is stored in the content, which Mapbox asks to be told
    url.searchParams.set("permanent", "true");
    url.searchParams.set("access_token", token ?? "");
    const response = await (token ? reach : fakeMapbox)(url.href);
    if (!response.ok) {
      throw new Error("Mapbox could not be reached. Try again in a moment.");
    }
    const body: {
      features: {
        properties: {
          mapbox_id: string;
          name: string;
          place_formatted?: string;
          coordinates: { latitude: number; longitude: number };
        };
      }[];
    } = await response.json();
    return body.features.map(({ properties }) => ({
      id: properties.mapbox_id,
      title: properties.name,
      detail: properties.place_formatted ?? "",
      latitude: properties.coordinates.latitude,
      longitude: properties.coordinates.longitude,
    }));
  });
