import { Cesium3DTileset, Resource, type Viewer } from "cesium";
import type { AccessLease } from "@/providers/bentley/accessLease";

export type LoadedModel = {
  dispose(): void;
  setVisible(visible: boolean): void;
  frame(): void;
};

export async function loadBentleyTileset(viewer: Viewer, lease: AccessLease): Promise<LoadedModel> {
  const resource = new Resource({ url: lease.tilesetUrl });
  resource.getDerivedResource = resource.getDerivedResource.bind(resource);
  const tileset = await Cesium3DTileset.fromUrl(resource);
  if (viewer.isDestroyed()) {
    tileset.destroy();
    throw new Error("Viewer was destroyed before the iModel loaded.");
  }
  viewer.scene.primitives.add(tileset);
  viewer.scene.requestRender();
  return {
    dispose() {
      if (!tileset.isDestroyed()) viewer.scene.primitives.remove(tileset);
      viewer.scene.requestRender();
    },
    setVisible(visible) {
      tileset.show = visible;
      viewer.scene.requestRender();
    },
    frame() {
      void viewer.flyTo(tileset, { duration: 0.8 });
    },
  };
}
