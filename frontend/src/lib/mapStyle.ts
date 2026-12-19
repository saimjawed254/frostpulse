import type { Map } from "maplibre-gl";

export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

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
