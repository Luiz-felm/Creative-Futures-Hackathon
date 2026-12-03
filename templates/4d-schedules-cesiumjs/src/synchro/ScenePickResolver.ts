import * as Cesium from "cesium";
import { normalizeId } from "./ElementHierarchy.js";

export interface ScenePickResolveOptions {
  maxPicks?: number;
  alphaThreshold?: number;
}

/**
 * Resolve the nearest visible element id at a screen position using drillPick.
 *
 * The iTwin Mesh Export schema exposes the ECInstanceId in feature property `element`.
 * Values are often BigInt and are normalized to string IDs for task lookup.
 */
export function resolvePickedElementId(
  scene: Cesium.Scene,
  windowPosition: Cesium.Cartesian2,
  options: ScenePickResolveOptions = {},
): string | null {
  const maxPicks = options.maxPicks ?? 16;
  const alphaThreshold = options.alphaThreshold ?? 0.01;

  const picks = scene.drillPick(windowPosition, maxPicks);
  for (const pick of picks) {
    const feature = to3DTileFeature(pick);
    if (!feature) {
      continue;
    }

    if (!isFeatureVisible(feature, alphaThreshold)) {
      continue;
    }

    const elementValue = feature.getProperty("element");
    if (elementValue == null) {
      continue;
    }

    const resolved = normalizeId(elementValue);
    // [inspect debug] The scene/timeline key elements by normalizeId() ("0x"-hex).
    // The raw `element` property is a decimal BigInt, so we MUST normalize here
    // too — otherwise every downstream id lookup silently misses.
    console.debug(
      "[inspect] drillPick hit — raw element:", elementValue,
      `(type=${typeof elementValue})`, "→ returned:", resolved,
    );
    return resolved;
  }

  return null;
}

function to3DTileFeature(pick: unknown): Cesium.Cesium3DTileFeature | null {
  if (pick instanceof Cesium.Cesium3DTileFeature) {
    return pick;
  }

  if (pick && typeof pick === "object") {
    const candidate = (pick as { primitive?: unknown }).primitive;
    if (candidate instanceof Cesium.Cesium3DTileFeature) {
      return candidate;
    }
  }

  return null;
}

function isFeatureVisible(feature: Cesium.Cesium3DTileFeature, alphaThreshold: number): boolean {
  if (!feature.show) {
    return false;
  }

  const color = feature.color;
  return color.alpha > alphaThreshold;
}
