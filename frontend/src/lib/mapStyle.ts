import { Map, type MapOptions } from "maplibre-gl";

export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export function createInteractiveMap(options: MapOptions): Map | null {
  try {
    return new Map(options);
  } catch (error) {
    console.warn("Could not initialize the interactive map.", error);
    return null;
  }
}

export function mapPixelRatio() {
  return window.parent !== window && window.name.startsWith("frostpulse-demo-")
    ? 1
    : Math.min(2, window.devicePixelRatio || 1);
}

export function attachOfflineMapOnStyleError(map: Map) {
  function recoverStyle() {
    if (map.getStyle()?.layers?.length) return;
    map.off("error", recoverStyle);
    map.setStyle({
      version: 8,
      sources: {},
      layers: [{ id: "offline-background", type: "background", paint: { "background-color": "#0d223a" } }],
    });
  }
  map.on("error", recoverStyle);
  map.once("load", () => { map.off("error", recoverStyle); });
}
