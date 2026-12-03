/**
 * Factory for the 4D Synchro CustomShader with three SAMPLER_2D uniforms.
 *
 * Layer 5 — GLSL Shader.
 * Reference: spike.ts shader code, research.md R7 (two-step lookup)
 * Unity counterpart: Synchro4DAnimator.cs shader injection
 *
 * Uniforms:
 *   u_featureToElement — RGBA8: featureId → elementSlot (R + G*256)
 *   u_s4dColor — RGBA8: elementSlot → (r, g, b, opacity)
 *   u_s4dPlane — RGBA32F: elementSlot → (nx, ny, nz, d)
 *   u_texSize — float: feature texture width (pixels)
 *   u_elementTexSize — float: element texture width (pixels)
 *
 * Fragment shader pipeline:
 *   1. Read featureId_0 (built-in CesiumJS varying)
 *   2. Look up elementSlot from u_featureToElement
 *   3. Look up color from u_s4dColor
 *   4. If opacity == 0 → discard (hidden element)
 *   5. If color != sentinel → blend override color
 *   6. Look up plane from u_s4dPlane
 *   7. If plane normal non-zero and dot(normal, v_positionWC) + d < 0 → discard
 */

/** GLSL fragment shader source for the two-step schedule lookup. */
const FRAGMENT_SHADER = /*glsl*/ `
// ── Synchro 4D Schedule Shader ──────────────────────────────
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  // Two-step lookup: featureId → elementSlot → color/plane
  int fid = fsInput.featureIds.featureId_0;
  vec2 featureUV = vec2(
    (mod(float(fid), u_texSize) + 0.5) / u_texSize,
    (floor(float(fid) / u_texSize) + 0.5) / u_texSize
  );
  vec4 elemLookup = texture(u_featureToElement, featureUV);
  float elementSlot = elemLookup.r * 255.0 + elemLookup.g * 255.0 * 256.0;

  vec2 elemUV = vec2(
    (mod(elementSlot, u_elementTexSize) + 0.5) / u_elementTexSize,
    (floor(elementSlot / u_elementTexSize) + 0.5) / u_elementTexSize
  );

  // Color lookup
  vec4 s4dColor = texture(u_s4dColor, elemUV);

  // Visibility: opacity in alpha channel (byte 0 = hidden)
  if (s4dColor.a < 0.004) {
    discard;
  }

  // Color override: sentinel is RGB(0,0,0) with g < BLACK_GUARD_G
  // If g > 0.004 OR r > 0.004 OR b > 0.004 → apply override
  if (s4dColor.r > 0.004 || s4dColor.g > 0.004 || s4dColor.b > 0.004) {
    material.diffuse = s4dColor.rgb;
  }

  // Apply alpha (transparency)
  material.alpha *= s4dColor.a;

  // Cutting plane lookup
  vec4 s4dPlane = texture(u_s4dPlane, elemUV);
  vec3 planeNormal = s4dPlane.xyz;
  float planeD = s4dPlane.w;

  // Only apply if normal is non-zero (zero = no plane)
  float normalLen = length(planeNormal);
  if (normalLen > 0.001) {
    vec3 posWC = fsInput.attributes.positionWC;
    float dist = dot(planeNormal, posWC) + planeD;
    if (dist < 0.0) {
      discard;
    }
  }
}
`;

export interface ShaderUniforms {
  u_featureToElement: { type: string; value: unknown };
  u_s4dColor: { type: string; value: unknown };
  u_s4dPlane: { type: string; value: unknown };
  u_texSize: { type: string; value: number };
  u_elementTexSize: { type: string; value: number };
}

/**
 * Create a CesiumJS CustomShader configured for 4D schedule visualization.
 *
 * @param Cesium The CesiumJS module namespace (avoids hard import dependency).
 * @param featureTexSize Width of the feature-to-element texture.
 * @param elementTexSize Width of the element color/plane textures.
 * @param featureTexData Initial feature texture data (Uint8Array).
 * @param colorData Initial color texture data (Uint8Array).
 * @param planeData Initial plane texture data (Float32Array).
 */
export function createSynchro4DShader(
  Cesium: CesiumNamespace,
  featureTexSize: number,
  elementTexSize: number,
  featureTexData: Uint8Array,
  colorData: Uint8Array,
  planeData: Float32Array,
): CesiumCustomShader {
  return new Cesium.CustomShader({
    uniforms: {
      u_featureToElement: {
        type: Cesium.UniformType.SAMPLER_2D,
        value: new Cesium.TextureUniform({
          typedArray: featureTexData,
          width: featureTexSize,
          height: featureTexSize,
          pixelDatatype: Cesium.PixelDatatype.UNSIGNED_BYTE,
          pixelFormat: Cesium.PixelFormat.RGBA,
        }),
      },
      u_s4dColor: {
        type: Cesium.UniformType.SAMPLER_2D,
        value: new Cesium.TextureUniform({
          typedArray: colorData,
          width: elementTexSize,
          height: elementTexSize,
          pixelDatatype: Cesium.PixelDatatype.UNSIGNED_BYTE,
          pixelFormat: Cesium.PixelFormat.RGBA,
        }),
      },
      u_s4dPlane: {
        type: Cesium.UniformType.SAMPLER_2D,
        value: new Cesium.TextureUniform({
          typedArray: planeData as unknown as Uint8Array, // CesiumJS TS types are wrong for FLOAT
          width: elementTexSize,
          height: elementTexSize,
          pixelDatatype: Cesium.PixelDatatype.FLOAT,
          pixelFormat: Cesium.PixelFormat.RGBA,
        }),
      },
      u_texSize: {
        type: Cesium.UniformType.FLOAT,
        value: featureTexSize,
      },
      u_elementTexSize: {
        type: Cesium.UniformType.FLOAT,
        value: elementTexSize,
      },
    },
    fragmentShaderText: FRAGMENT_SHADER,
  });
}

// ── Minimal CesiumJS type shapes (avoid full import) ─────────

interface CesiumNamespace {
  CustomShader: new (options: {
    uniforms: Record<string, { type: unknown; value: unknown }>;
    fragmentShaderText: string;
  }) => CesiumCustomShader;
  TextureUniform: new (options: {
    typedArray: Uint8Array;
    width: number;
    height: number;
    pixelDatatype: unknown;
    pixelFormat: unknown;
  }) => unknown;
  UniformType: { SAMPLER_2D: unknown; FLOAT: unknown };
  PixelDatatype: { UNSIGNED_BYTE: unknown; FLOAT: unknown };
  PixelFormat: { RGBA: unknown };
}

export interface CesiumCustomShader {
  setUniform(name: string, value: unknown): void;
}
