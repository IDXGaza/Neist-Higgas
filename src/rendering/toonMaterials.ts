import * as THREE from 'three';

let sharedToonGradient: THREE.DataTexture | null = null;
let sharedContactShadowGeo: THREE.CircleGeometry | null = null;
let sharedContactShadowMat: THREE.MeshBasicMaterial | null = null;

/**
 * Shared 4-band toon gradient map (NearestFilter for crisp kids-manga cel bands).
 */
export function getMangaToonGradient(): THREE.DataTexture {
  if (sharedToonGradient) return sharedToonGradient;
  // 4 distinct cel-shading luminance bands (cool slate shadow floor -> crisp sunlight)
  const bands = new Uint8Array([
    108, 118, 138, 255,
    158, 166, 180, 255,
    220, 222, 228, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(bands, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedToonGradient = tex;
  return tex;
}

let globalToonHalftoneEnabled = true;
const globalHalftoneToggleUniform = { value: 1.0 };

export function setToonHalftoneEnabled(enabled: boolean): void {
  globalToonHalftoneEnabled = enabled;
  globalHalftoneToggleUniform.value = enabled ? 1.0 : 0.0;
}

export interface MangaToonOptions {
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  emissive?: THREE.ColorRepresentation;
  emissiveMap?: THREE.Texture | null;
  emissiveIntensity?: number;
  halftoneStrength?: number;
  colorGrade?: boolean;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  side?: THREE.Side;
  vertexColors?: boolean;
  polygonOffset?: boolean;
  polygonOffsetFactor?: number;
  polygonOffsetUnits?: number;
  alphaTest?: number;
}

/**
 * Creates a MeshToonMaterial with 4-band gradientMap, branchless mediump
 * screen-space halftone dots inside shadows, and cartoon color grading.
 */
export function createMangaToonMaterial(opts: MangaToonOptions = {}): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    map: opts.map ?? null,
    gradientMap: getMangaToonGradient(),
    emissive: opts.emissive ?? 0x000000,
    emissiveMap: opts.emissiveMap ?? null,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    depthWrite: opts.depthWrite ?? true,
    side: opts.side ?? THREE.FrontSide,
    vertexColors: opts.vertexColors ?? false,
    polygonOffset: opts.polygonOffset ?? false,
    polygonOffsetFactor: opts.polygonOffsetFactor ?? 0,
    polygonOffsetUnits: opts.polygonOffsetUnits ?? 0,
    alphaTest: opts.alphaTest ?? 0,
  });

  const strength = opts.halftoneStrength ?? 0.24;
  const doColorGrade = opts.colorGrade ?? true;
  if (strength > 0 || doColorGrade) {
    // Shared cache key so all toon materials compile to minimal shader programs
    const hasHt = strength > 0 ? 1 : 0;
    const hasCg = doColorGrade ? 1 : 0;
    mat.customProgramCacheKey = () => `manga_toon_v3_${hasHt}_${hasCg}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHalftoneGlobal = globalHalftoneToggleUniform;
      const uniformDecl = hasHt ? 'uniform mediump float uHalftoneGlobal;\n' : '';
      const halftoneSnippet = hasHt
        ? `
        {
          mediump float htLum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          mediump float htMask = smoothstep(0.62, 0.24, htLum);
          mediump vec2 htCell = fract(gl_FragCoord.xy * 0.1666667) - 0.5;
          mediump float htDot = step(dot(htCell, htCell), 0.0729);
          gl_FragColor.rgb *= 1.0 - htDot * htMask * (${strength.toFixed(3)} * uHalftoneGlobal);
        }
        `
        : '';
      const gradeSnippet = hasCg
        ? `
        {
          mediump float cgLum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          gl_FragColor.rgb = mix(vec3(cgLum), gl_FragColor.rgb, 1.12);
          gl_FragColor.rgb = clamp((gl_FragColor.rgb - 0.5) * 1.10 + 0.5, 0.0, 1.0);
          gl_FragColor.rgb *= mix(vec3(0.98, 0.99, 1.03), vec3(1.03, 1.01, 0.96), smoothstep(0.35, 0.85, cgLum));
        }
        `
        : '';
      if (uniformDecl) {
        shader.fragmentShader = uniformDecl + shader.fragmentShader;
      }
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        ${halftoneSnippet}
        ${gradeSnippet}
        #include <dithering_fragment>
        `,
      );
    };
  }

  return mat;
}

const outlineMatCache = new Map<string, THREE.ShaderMaterial>();

/**
 * Shared normal-extruded BackSide inverted-hull black ink outline material.
 */
export function getOutlineShaderMaterial(
  thickness = 0.032,
  colorHex: THREE.ColorRepresentation = 0x111118,
  depthTest = true,
): THREE.ShaderMaterial {
  const col = new THREE.Color(colorHex);
  const key = `${thickness.toFixed(3)}_${col.getHexString()}_${depthTest ? 1 : 0}`;
  const cached = outlineMatCache.get(key);
  if (cached) return cached;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: col },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 displaced = position + normal * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthTest,
    depthWrite: depthTest,
  });
  outlineMatCache.set(key, mat);
  return mat;
}

export function createDynamicOutlineMaterial(
  thickness = 0.048,
  colorHex: THREE.ColorRepresentation = 0x111118,
  depthTest = true,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 displaced = position + normal * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthTest,
    depthWrite: depthTest,
  });
}

/**
 * Adds a zero-copy inverted-hull outline child to a mesh sharing its BufferGeometry.
 */
export function addInvertedHullOutline(
  mesh: THREE.Mesh,
  thickness = 0.032,
  colorHex: THREE.ColorRepresentation = 0x111118,
  customMat?: THREE.ShaderMaterial,
): THREE.Mesh {
  const outline = new THREE.Mesh(
    mesh.geometry,
    customMat ?? getOutlineShaderMaterial(thickness, colorHex),
  );
  outline.name = `${mesh.name || 'mesh'}_outline`;
  outline.raycast = () => {};
  mesh.add(outline);
  return outline;
}

/**
 * Shared contact shadow blob disc geometry & texture (used instead of heavy shadow maps).
 */
export function createContactShadowBlob(radius = 0.9): THREE.Mesh {
  if (!sharedContactShadowGeo) {
    sharedContactShadowGeo = new THREE.CircleGeometry(1, 14);
  }
  if (!sharedContactShadowMat) {
    let map: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      if (ctx) {
        const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
        g.addColorStop(0, 'rgba(12,14,26,0.58)');
        g.addColorStop(1, 'rgba(12,14,26,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
        map = new THREE.CanvasTexture(c);
      }
    }
    sharedContactShadowMat = new THREE.MeshBasicMaterial({
      map,
      color: map ? 0xffffff : 0x0f172a,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      opacity: 0.55,
    });
  }
  const m = new THREE.Mesh(sharedContactShadowGeo, sharedContactShadowMat);
  m.rotation.x = -Math.PI / 2;
  m.scale.setScalar(radius);
  m.position.y = 0.035;
  return m;
}

/**
 * Counts rendered triangles in any THREE.Object3D hierarchy (for budget checks).
 */
export function countObjectTriangles(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const geo = mesh.geometry;
      if (!geo) return;
      if (geo.index) {
        tris += geo.index.count / 3;
      } else {
        const pos = geo.getAttribute('position');
        if (pos) tris += pos.count / 3;
      }
    }
  });
  return Math.round(tris);
}
