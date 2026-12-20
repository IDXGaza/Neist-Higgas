import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { MAP_CONFIG } from '../game/cityLayout';
import { GraphicsPreset } from '../types/game';

/**
 * Pass 16: Merged single-pass comic composite shader (edge outlines + vibrance grade +
 * split tone + vignette + grain + ACES Filmic tone mapping + linear-to-sRGB encode).
 * Replaces 3 separate full-screen passes (Edge + Grade + OutputPass) with 1 pass!
 */
const ComicFinalCompositeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uNear: { value: 0.15 },
    uFar: { value: 400.0 },
    uInkColor: { value: new THREE.Color(0x161214) },
    uEdgeStrength: { value: 1.0 },
    uGradeEnabled: { value: 1.0 },
    uGrainStrength: { value: 0.016 },
    uVignetteStrength: { value: 0.14 },
    uExposure: { value: 1.04 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uNear;
    uniform float uFar;
    uniform vec3 uInkColor;
    uniform float uEdgeStrength;
    uniform float uGradeEnabled;
    uniform float uGrainStrength;
    uniform float uVignetteStrength;
    uniform float uExposure;
    varying vec2 vUv;

    float linearizeDepth(float depth) {
      float z = depth * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / max(0.0001, uFar + uNear - z * (uFar - uNear));
    }

    mediump float luma(mediump vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    mediump float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 comicRRTAndODTFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }

    vec3 comicAcesToneMap(vec3 color) {
      mat3 ACESInputMat = mat3(
        vec3(0.59719, 0.07600, 0.02840),
        vec3(0.35458, 0.90834, 0.13383),
        vec3(0.04823, 0.01566, 0.83777)
      );
      mat3 ACESOutputMat = mat3(
        vec3( 1.60475, -0.10208, -0.00327),
        vec3(-0.53108,  1.10813, -0.07276),
        vec3(-0.07367, -0.00605,  1.07602)
      );
      color = ACESInputMat * (color / 0.6);
      color = comicRRTAndODTFit(color);
      color = ACESOutputMat * color;
      return clamp(color, 0.0, 1.0);
    }

    vec3 comicLinearToSRGB(vec3 c) {
      return mix(
        pow(max(c, vec3(0.0)), vec3(0.41666)) * 1.055 - vec3(0.055),
        c * 12.92,
        vec3(lessThanEqual(c, vec3(0.0031308)))
      );
    }

    void main() {
      mediump vec4 base = texture2D(tDiffuse, vUv);
      mediump vec3 rgb = base.rgb;

      // Edge ink outlines (merged directly into final pass)
      if (uEdgeStrength > 0.001) {
        vec2 texel = 1.0 / max(uResolution, vec2(1.0));
        float dC = texture2D(tDepth, vUv).x;
        float dL = texture2D(tDepth, vUv + vec2(-texel.x, 0.0)).x;
        float dR = texture2D(tDepth, vUv + vec2(texel.x, 0.0)).x;
        float dU = texture2D(tDepth, vUv + vec2(0.0, texel.y)).x;
        float dD = texture2D(tDepth, vUv + vec2(0.0, -texel.y)).x;

        float skyMask = step(0.9997, min(min(dC, dL), min(dR, min(dU, dD))));
        if (skyMask < 0.5) {
          float zC = linearizeDepth(dC);
          float zL = linearizeDepth(dL);
          float zR = linearizeDepth(dR);
          float zU = linearizeDepth(dU);
          float zD = linearizeDepth(dD);

          float maxDz = max(
            max(abs(zC - zL), abs(zC - zR)),
            max(abs(zC - zU), abs(zC - zD))
          );
          float depthThresh = max(0.32, zC * 0.045);
          float depthEdge = smoothstep(depthThresh, depthThresh * 2.1, maxDz);

          float creaseH = abs((zL + zR) - 2.0 * zC);
          float creaseV = abs((zU + zD) - 2.0 * zC);
          float creaseThresh = max(0.09, zC * 0.018);
          float creaseEdge = smoothstep(creaseThresh, creaseThresh * 2.8, max(creaseH, creaseV));

          float distFade = 1.0 - smoothstep(55.0, 140.0, min(zC, min(zL, zR)));
          float edge = clamp(max(depthEdge * 0.94, creaseEdge * 0.56), 0.0, 1.0) * distFade * uEdgeStrength;
          rgb = mix(rgb, uInkColor, edge * 0.84);
        }
      }

      // Color grade + split tone + vignette + grain (merged, zero extra RT read)
      if (uGradeEnabled > 0.5) {
        mediump float lum = luma(rgb);
        mediump float maxC = max(rgb.r, max(rgb.g, rgb.b));
        mediump float minC = min(rgb.r, min(rgb.g, rgb.b));
        mediump float sat = (maxC - minC) / max(0.001, maxC);
        rgb = mix(vec3(lum), rgb, 1.0 + (1.0 - sat) * 0.10);

        mediump vec3 splitTone = mix(
          vec3(0.985, 0.995, 1.02),
          vec3(1.02, 1.005, 0.975),
          smoothstep(0.32, 0.78, lum)
        );
        rgb *= splitTone;

        vec2 centered = vUv - 0.5;
        mediump float vig = 1.0 - smoothstep(0.46, 0.96, length(centered)) * uVignetteStrength;
        rgb *= vig;

        mediump float grain = (hash12(vUv * uResolution) - 0.5) * uGrainStrength;
        rgb = max(vec3(0.0), rgb + grain);
      }

      // Tone mapping + sRGB encode merged in same final pass (saves full OutputPass)
      rgb = comicLinearToSRGB(comicAcesToneMap(rgb * uExposure));
      gl_FragColor = vec4(rgb, base.a);
    }
  `,
};

export class ComicPostProcessPipeline {
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloomPass: UnrealBloomPass;
  private compositePass: ShaderPass;
  private sharedDepthTex: THREE.DepthTexture;
  private enabled = true;
  private paused = false;
  private bloomAllowedByPreset = true;
  private edgeAllowedByPreset = true;
  private adaptiveBloomEnabled = true;
  private adaptiveEdgeEnabled = true;
  private lastPostFxMs = 0;
  private lastSceneCalls = 0;
  private lastSceneTris = 0;
  private currentPreset: GraphicsPreset = 'high';

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    dpr: number,
    preset: GraphicsPreset,
  ) {
    const effW = Math.max(2, Math.round(width * dpr));
    const effH = Math.max(2, Math.round(height * dpr));

    // Single shared depth texture (no redundant second DepthTexture allocation)
    this.sharedDepthTex = new THREE.DepthTexture(effW, effH);
    this.sharedDepthTex.format = THREE.DepthFormat;
    this.sharedDepthTex.type = THREE.UnsignedIntType;

    const rt1 = new THREE.WebGLRenderTarget(effW, effH, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      depthTexture: this.sharedDepthTex,
      samples: 0,
    });

    this.composer = new EffectComposer(renderer, rt1);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    this.renderPass = new RenderPass(scene, camera);
    const origRenderPass = this.renderPass.render.bind(this.renderPass);
    this.renderPass.render = (ren, writeBuf, readBuf, dt, mask) => {
      origRenderPass(ren, writeBuf, readBuf, dt, mask);
      this.lastSceneCalls = ren.info.render.calls;
      this.lastSceneTris = ren.info.render.triangles;
    };
    this.composer.addPass(this.renderPass);

    // Quarter-resolution bloom for massive fill-rate savings on mid-range GPUs
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(2, Math.round(effW * 0.25)), Math.max(2, Math.round(effH * 0.25))),
      0.18,
      0.26,
      0.97,
    );
    this.composer.addPass(this.bloomPass);

    // Single merged final pass: depth edge + color grade + vignette + grain + ACES + sRGB
    this.compositePass = new ShaderPass(ComicFinalCompositeShader);
    this.compositePass.uniforms.uResolution.value.set(effW, effH);
    this.compositePass.uniforms.uNear.value = camera.near;
    this.compositePass.uniforms.uFar.value = camera.far;
    this.compositePass.uniforms.uExposure.value = renderer.toneMappingExposure || 1.04;
    const origCompRender = this.compositePass.render.bind(this.compositePass);
    this.compositePass.render = (ren, writeBuf, readBuf, dt, mask) => {
      this.compositePass.uniforms.tDepth.value = this.sharedDepthTex;
      origCompRender(ren, writeBuf, readBuf, dt, mask);
    };
    this.composer.addPass(this.compositePass);

    this.setPreset(preset);
  }

  private syncPassToggles(): void {
    const useBloom = this.bloomAllowedByPreset && this.adaptiveBloomEnabled;
    const useEdge = this.edgeAllowedByPreset && this.adaptiveEdgeEnabled;
    this.bloomPass.enabled = useBloom;
    this.compositePass.uniforms.uEdgeStrength.value = useEdge
      ? this.currentPreset === 'low'
        ? 0.72
        : 1.0
      : 0.0;
    this.compositePass.uniforms.uGradeEnabled.value = this.currentPreset === 'low' ? 0.0 : 1.0;
  }

  public setPreset(preset: GraphicsPreset): void {
    this.currentPreset = preset;
    const cfg = MAP_CONFIG.graphicsPresets[preset];
    this.enabled = cfg.enablePostFx;
    this.bloomAllowedByPreset = cfg.enableBloom;
    this.edgeAllowedByPreset = true;
    this.syncPassToggles();
  }

  public setAdaptiveFlags(bloomEnabled: boolean, edgeEnabled: boolean): void {
    this.adaptiveBloomEnabled = bloomEnabled;
    this.adaptiveEdgeEnabled = edgeEnabled;
    this.syncPassToggles();
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
  }

  public getRenderTargetCount(): number {
    if (!this.enabled || this.paused) return 0;
    return this.bloomPass.enabled ? 3 : 2;
  }

  public setCameraParams(near: number, far: number): void {
    this.compositePass.uniforms.uNear.value = near;
    this.compositePass.uniforms.uFar.value = far;
  }

  public setSize(width: number, height: number, dpr: number): void {
    const effW = Math.max(2, Math.round(width * dpr));
    const effH = Math.max(2, Math.round(height * dpr));
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(
      Math.max(2, Math.round(effW * 0.25)),
      Math.max(2, Math.round(effH * 0.25)),
    );
    this.compositePass.uniforms.uResolution.value.set(effW, effH);
  }

  public getLastPostFxMs(): number {
    return this.lastPostFxMs;
  }

  public getLastSceneCalls(): number {
    return this.lastSceneCalls;
  }

  public getLastSceneTriangles(): number {
    return this.lastSceneTris;
  }

  public render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.enabled || this.paused) {
      this.lastPostFxMs = 0;
      renderer.render(scene, camera);
      this.lastSceneCalls = renderer.info.render.calls;
      this.lastSceneTris = renderer.info.render.triangles;
      return;
    }
    const t0 = performance.now();
    this.composer.render();
    this.lastPostFxMs = Number((performance.now() - t0).toFixed(2));
  }

  public dispose(): void {
    this.sharedDepthTex.dispose();
    this.bloomPass.dispose();
    this.compositePass.dispose();
    this.composer.dispose();
  }
}
