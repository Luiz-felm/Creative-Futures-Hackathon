import { Ion, Terrain, Viewer } from "cesium";
import { config } from "@/app/config";

export type ViewerOptions = { container: HTMLElement };

export function createViewer({ container }: ViewerOptions): Viewer {
  if (config.VITE_ION_TOKEN) Ion.defaultAccessToken = config.VITE_ION_TOKEN;
  const viewer = new Viewer(container, {
    terrain: Terrain.fromWorldTerrain(),
    animation: false,
    baseLayerPicker: false,
    fullscreenButton: false,
    geocoder: false,
    homeButton: true,
    infoBox: false,
    sceneModePicker: false,
    selectionIndicator: false,
    timeline: false,
    navigationHelpButton: false,
  });
  viewer.scene.requestRender();
  return viewer;
}
