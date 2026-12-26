import { useEffect, useRef } from "react";
import type { Map, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";

export type Position = { latitude: number; longitude: number; zoom: number };

const token = import.meta.env.PUBLIC_MAPBOX_TOKEN;
const tiles = token
  ? {
      url: `https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/256/{z}/{x}/{y}?access_token=${token}`,
      attribution: "© Mapbox © OpenStreetMap",
    }
  : { url: "/mock/tiles/{z}/{x}/{y}.svg", attribution: "Demo map" };

/**
 * One map for both: a visitor looks at it, and an editor, who gives it
 * `onMove`, drags the pin.
 */
export function LeafletMap({
  position,
  onMove,
  height,
}: {
  position: Position;
  onMove?: (next: Position) => void;
  height: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drawn = useRef<{ map: Map; marker: Marker } | null>(null);
  const latest = useRef({ position, onMove });
  latest.current = { position, onMove };
  const editable = onMove !== undefined;

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    // Leaflet reads `window` as it is imported, which the server has not got
    void import("leaflet").then(({ default: L }) => {
      const element = ref.current;
      if (cancelled || element === null) return;
      const { position: at } = latest.current;
      const map = L.map(element, { scrollWheelZoom: false }).setView(
        [at.latitude, at.longitude],
        at.zoom,
      );
      L.tileLayer(tiles.url, {
        attribution: tiles.attribution,
        maxZoom: 19,
      }).addTo(map);
      const marker = L.marker([at.latitude, at.longitude], {
        draggable: editable,
        title: editable ? "Drag to move the pin" : "",
        icon: L.divIcon({
          className: "",
          iconSize: [28, 36],
          iconAnchor: [14, 35],
          html: '<svg width="28" height="36" viewBox="0 0 28 36"><path d="M14 35C14 35 27 21 27 13.5A13 13 0 0 0 1 13.5C1 21 14 35 14 35Z" fill="#d6304a" stroke="#fff" stroke-width="2"/><circle cx="14" cy="13.5" r="4.5" fill="#fff"/></svg>',
        }),
      }).addTo(map);
      const say = () => {
        const { lat, lng } = marker.getLatLng();
        latest.current.onMove?.({
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lng.toFixed(6)),
          zoom: map.getZoom(),
        });
      };
      marker.on("dragend", say);
      map.on("zoomend", () => {
        if (map.getZoom() !== latest.current.position.zoom) say();
      });
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(element);
      drawn.current = { map, marker };
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      drawn.current?.map.remove();
      drawn.current = null;
    };
  }, [editable]);

  const { latitude, longitude, zoom } = position;
  useEffect(() => {
    drawn.current?.marker.setLatLng([latitude, longitude]);
    drawn.current?.map.setView([latitude, longitude], zoom);
  }, [latitude, longitude, zoom]);

  return (
    <div
      ref={ref}
      style={{ height, borderRadius: 8, zIndex: 0, isolation: "isolate" }}
    />
  );
}
