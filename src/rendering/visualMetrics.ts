export interface ImageVisualMetrics {
  width: number;
  height: number;
  sunShadeRatio: number;
  inkEdgePixelPct: number;
  nonSkyMeanSat: number;
  maxHueBinPct: number;
  meanNonSkyLum: number;
  blankOrInvalid: boolean;
}

export interface ConceptViewpoint {
  id: string;
  label: string;
  pos: [number, number, number];
  lookAt: [number, number, number];
}

export const SAVED_CONCEPT_VIEWPOINTS: ConceptViewpoint[] = [
  {
    id: 'vp0_concept_street',
    label: 'Concept Street & Clock Tower',
    pos: [44.0, 2.2, 2.0],
    lookAt: [-4.0, 9.5, -1.0],
  },
  {
    id: 'vp1_ring_road_ne',
    label: 'Curved Ring Road & Bridge',
    pos: [-23.0, 2.4, -23.0],
    lookAt: [0.0, 10.5, 0.0],
  },
  {
    id: 'vp2_plaza_hub',
    label: 'Clock Tower Plaza Hub',
    pos: [14.0, 2.4, 14.0],
    lookAt: [0.0, 11.5, 0.0],
  },
  {
    id: 'vp3_vault_east',
    label: 'Vault 2 Courtyard',
    pos: [52.0, 2.6, 8.0],
    lookAt: [68.0, 2.2, -11.0],
  },
  {
    id: 'vp4_ped_bridge_east',
    label: 'East Street Pedestrian Bridge',
    pos: [54.5, 2.3, -29.0],
    lookAt: [54.5, 4.8, -14.0],
  },
  {
    id: 'vp5_rooftop_catwalk',
    label: 'Rooftop Catwalks (7.2m)',
    pos: [-8.5, 9.0, -37.0],
    lookAt: [12.0, 7.8, -37.0],
  },
  {
    id: 'vp6_west_viaduct',
    label: 'West Rail Viaduct & Vault 6',
    pos: [-55.0, 3.0, 22.0],
    lookAt: [-70.0, 5.0, 2.0],
  },
  {
    id: 'vp7_aerial_overview',
    label: 'City Aerial Panorama',
    pos: [46.0, 26.0, 46.0],
    lookAt: [0.0, 4.0, 0.0],
  },
];

/**
 * Converts a horizontal FOV (in degrees) to vertical FOV (in degrees)
 * for a given viewport aspect ratio (width / height).
 */
export function hFovToVFov(hFovDeg: number, aspect: number): number {
  const clampedAspect = Math.max(0.4, Math.min(4.0, Number.isFinite(aspect) ? aspect : 16 / 9));
  const clampedHFov = Math.max(30, Math.min(140, hFovDeg));
  const hRad = (clampedHFov * Math.PI) / 180;
  const vRad = 2 * Math.atan(Math.tan(hRad * 0.5) / clampedAspect);
  return (vRad * 180) / Math.PI;
}

/**
 * Computes texel-snapped directional shadow camera target coordinates in light space
 * so shadows never shimmer as the player moves across the arena.
 */
export function computeTexelSnappedShadowBounds(
  playerPos: { x: number; y?: number; z: number },
  lightDirOffset: { x: number; y: number; z: number },
  frustumSpanMeters = 60,
  mapSizePx = 1024,
): { targetX: number; targetY: number; targetZ: number; lightX: number; lightY: number; lightZ: number } {
  const texelWorldSize = frustumSpanMeters / Math.max(64, mapSizePx);
  const snappedX = Math.round(playerPos.x / texelWorldSize) * texelWorldSize;
  const snappedZ = Math.round(playerPos.z / texelWorldSize) * texelWorldSize;
  const snappedY = 0;
  return {
    targetX: snappedX,
    targetY: snappedY,
    targetZ: snappedZ,
    lightX: snappedX + lightDirOffset.x,
    lightY: snappedY + lightDirOffset.y,
    lightZ: snappedZ + lightDirOffset.z,
  };
}

/**
 * Verifies neutral gray card (#808080) output falls within #707070..#907070 (0.44..0.565 linear/sRGB band)
 * and baked AO stays >= 0.62 combined darkening.
 */
export function evaluateGrayCardCalibration(
  albedoScalar: number,
  effectiveLightFactor: number,
  aoFactor: number,
): { outputChannel255: number; combinedDarkening: number; passed: boolean } {
  const combinedDarkening = effectiveLightFactor * aoFactor;
  const outLinear = Math.max(0, Math.min(1, albedoScalar * combinedDarkening));
  const out255 = Math.round(outLinear * 255);
  return {
    outputChannel255: out255,
    combinedDarkening,
    passed: out255 >= 0x70 && out255 <= 0x90 && combinedDarkening >= 0.62,
  };
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-5) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max <= 1e-5 ? 0 : d / max;
  return [h, s, max];
}

/**
 * Measures objective visual quality metrics from an RGBA frame buffer.
 * Fails loudly by throwing if buffer dimensions or variance are invalid/unmeasurable.
 */
export function analyzeCapturedImageMetrics(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): ImageVisualMetrics {
  if (!rgba || width < 16 || height < 16 || rgba.length < width * height * 4) {
    throw new Error(`Invalid frame buffer for visual metrics (${width}x${height}, len=${rgba?.length ?? 0})`);
  }

  const totalPixels = width * height;
  const lums = new Float32Array(totalPixels);
  const nonSkyLums: number[] = [];
  let satSum = 0;
  let satCount = 0;
  const hueBins = new Int32Array(12);
  let hueTotal = 0;

  let minLum = 1;
  let maxLum = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      const r = rgba[p] / 255;
      const g = rgba[p + 1] / 255;
      const b = rgba[p + 2] / 255;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lums[idx] = lum;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;

      const [h, s, v] = rgbToHsv(r, g, b);
      // Classify obvious sky dome pixels in upper half (bright cyan/blue with low-to-medium sat)
      const isUpper = y < height * 0.45;
      const isSky = isUpper && b > r + 0.08 && b >= g * 0.92 && v > 0.55;
      if (!isSky) {
        nonSkyLums.push(lum);
        satSum += s;
        satCount++;
        if (s > 0.12 && v > 0.12) {
          const bin = Math.min(11, Math.floor(h / 30));
          hueBins[bin]++;
          hueTotal++;
        }
      }
    }
  }

  if (maxLum - minLum < 0.03) {
    throw new Error(`Captured frame is effectively blank or flat (lum range ${(maxLum - minLum).toFixed(4)})`);
  }

  // Normalized 3x3 Sobel edge pixel share (kernel gain = 4 -> scale by 0.25)
  let edgePixels = 0;
  let interiorPixels = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx =
        -lums[i - width - 1] +
        lums[i - width + 1] -
        2 * lums[i - 1] +
        2 * lums[i + 1] -
        lums[i + width - 1] +
        lums[i + width + 1];
      const gy =
        -lums[i - width - 1] -
        2 * lums[i - width] -
        lums[i - width + 1] +
        lums[i + width - 1] +
        2 * lums[i + width] +
        lums[i + width + 1];
      const mag = Math.hypot(gx, gy) * 0.25;
      if (mag > 0.23) edgePixels++;
      interiorPixels++;
    }
  }

  nonSkyLums.sort((a, b) => a - b);
  const p15 = nonSkyLums[Math.floor(nonSkyLums.length * 0.15)] ?? 0.2;
  const p85 = nonSkyLums[Math.floor(nonSkyLums.length * 0.85)] ?? 0.6;
  const sunShadeRatio = p85 / Math.max(0.05, p15);
  const meanNonSkyLum =
    nonSkyLums.length > 0 ? nonSkyLums.reduce((acc, v) => acc + v, 0) / nonSkyLums.length : 0.45;
  const inkEdgePixelPct = (edgePixels / Math.max(1, interiorPixels)) * 100;
  const nonSkyMeanSat = satCount > 0 ? satSum / satCount : 0;
  let maxBin = 0;
  for (let i = 0; i < 12; i++) {
    if (hueBins[i] > maxBin) maxBin = hueBins[i];
  }
  const maxHueBinPct = hueTotal > 0 ? (maxBin / hueTotal) * 100 : 0;

  return {
    width,
    height,
    sunShadeRatio: Number(sunShadeRatio.toFixed(2)),
    inkEdgePixelPct: Number(inkEdgePixelPct.toFixed(2)),
    nonSkyMeanSat: Number(nonSkyMeanSat.toFixed(3)),
    maxHueBinPct: Number(maxHueBinPct.toFixed(1)),
    meanNonSkyLum: Number(meanNonSkyLum.toFixed(3)),
    blankOrInvalid: false,
  };
}
