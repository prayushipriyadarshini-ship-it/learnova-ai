import { Environment, Lightformer } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import type { PointerState } from '../context/MotionContext';

const TITLE_TEXT = 'Learnova AI';

/**
 * Generates a large, thick sculpted glass ribbon geometry along a bold 3D wave
 * that weaves behind (z < 0) and in front of (z > 0) the z = 0 typography plane.
 */
function buildRibbonGeometry(
  lengthSegs: number,
  profileSegs: number,
  spanX: number,
  halfWidth: number,
  halfThick: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const p = new THREE.Vector3();
  const next = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const offset = new THREE.Vector3();

  const evalPoint = (u: number, target: THREE.Vector3) => {
    const x = u * spanX;
    const y = Math.sin(u * Math.PI * 0.96 + 0.2) * 0.78 - Math.cos(u * Math.PI * 1.5) * 0.18;
    // Sweeps behind and in front of z = 0 three times so ribbon clearly weaves around the letters
    const z = Math.sin(u * Math.PI * 2.1 - 0.35) * 1.42;
    target.set(x, y, z);
  };

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const u = t * 2 - 1;
    evalPoint(u, p);
    evalPoint(u + 0.004, next);

    tangent.subVectors(next, p).normalize();
    binormal.crossVectors(tangent, up).normalize();
    normal.crossVectors(binormal, tangent).normalize();

    // Sculpted twist along length + graceful tapered silhouette
    const twist = u * Math.PI * 1.55 + 0.35;
    const cosT = Math.cos(twist);
    const sinT = Math.sin(twist);
    const taper = 0.64 + 0.36 * Math.sin(t * Math.PI);

    const wVecX = normal.x * cosT + binormal.x * sinT;
    const wVecY = normal.y * cosT + binormal.y * sinT;
    const wVecZ = normal.z * cosT + binormal.z * sinT;

    const thVecX = -normal.x * sinT + binormal.x * cosT;
    const thVecY = -normal.y * sinT + binormal.y * cosT;
    const thVecZ = -normal.z * sinT + binormal.z * cosT;

    for (let j = 0; j <= profileSegs; j++) {
      const a = (j / profileSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rW = Math.sign(ca) * Math.pow(Math.abs(ca), 0.7) * halfWidth * taper;
      const rT = Math.sign(sa) * Math.pow(Math.abs(sa), 0.85) * halfThick * taper;

      offset.set(
        p.x + wVecX * rW + thVecX * rT,
        p.y + wVecY * rW + thVecY * rT,
        p.z + wVecZ * rW + thVecZ * rT
      );

      positions.push(offset.x, offset.y, offset.z);
      uvs.push(t, j / profileSegs);
    }
  }

  const ring = profileSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < profileSegs; j++) {
      const a = i * ring + j;
      const b = a + 1;
      const c = (i + 1) * ring + j;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Large, continuously twisting and flowing iridescent glass ribbon weaving behind
 * and in front of the title — catches cobalt, emerald, raspberry, lilac, and tangerine sheen.
 */
function IridescentRibbonMesh({
  pointerRef,
  isSoftwareGl,
  reducedMotion,
  scale,
  dark = false,
}: {
  pointerRef: MutableRefObject<PointerState>;
  isSoftwareGl: boolean;
  reducedMotion: boolean;
  scale: number;
  dark?: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const timeRef = useRef(0);
  const smoothX = useRef(0);
  const smoothY = useRef(0);

  const shaderUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAmp: { value: 1 },
    }),
    []
  );

  // Larger, bolder sculptural ribbon silhouette
  const geometry = useMemo(() => buildRibbonGeometry(144, 24, 5.4, 0.86, 0.115), []);

  const material = useMemo(() => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#dfe6ff'),
      roughness: 0.06,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      iridescence: 1.0,
      iridescenceIOR: 1.52,
      iridescenceThicknessRange: [160, 720],
      transmission: isSoftwareGl ? 0 : 0.56,
      thickness: 1.35,
      ior: 1.52,
      attenuationColor: new THREE.Color('#c9bfff'),
      attenuationDistance: 2.3,
      transparent: true,
      opacity: isSoftwareGl ? 0.8 : 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: true,
      envMapIntensity: 2.1,
    });

    mat.customProgramCacheKey = () => (dark ? 'learnova-iridescent-ribbon-dark-v5' : 'learnova-iridescent-ribbon-v4');

    // Visible continuous helical twist + flowing wave + dynamic twisting normals + iridescent tint
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = shaderUniforms.uTime;
      shader.uniforms.uAmp = shaderUniforms.uAmp;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uTime;
          uniform float uAmp;
          varying float vRibbonU;
          `
        )
        .replace(
          '#include <beginnormal_vertex>',
          /* glsl */ `
          #include <beginnormal_vertex>
          float nTwist = (sin(position.x * 0.44 - uTime * 0.54) * 0.68 + uTime * 0.22) * uAmp;
          float nct = cos(nTwist);
          float nst = sin(nTwist);
          vec2 nyz = mat2(nct, -nst, nst, nct) * objectNormal.yz;
          objectNormal.y = nyz.x;
          objectNormal.z = nyz.y;
          `
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          vRibbonU = clamp((position.x / 5.4) * 0.5 + 0.5, 0.0, 1.0);
          float wPhase = transformed.x * 0.62 - uTime * 0.72;
          float twistAngle = (sin(transformed.x * 0.44 - uTime * 0.54) * 0.68 + uTime * 0.22) * uAmp;
          float ct = cos(twistAngle);
          float st = sin(twistAngle);
          vec2 yz = mat2(ct, -st, st, ct) * transformed.yz;
          transformed.y = yz.x + sin(wPhase) * 0.34 * uAmp;
          transformed.z = yz.y + cos(wPhase * 0.86) * 0.36 * uAmp;
          `
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uTime;
          varying float vRibbonU;
          `
        )
        .replace(
          '#include <color_fragment>',
          dark
            ? /* glsl */ `
          #include <color_fragment>
          float band = fract(vRibbonU * 1.15 - uTime * 0.08);
          vec3 cViolet = vec3(0.55, 0.36, 0.96);
          vec3 cRose = vec3(0.91, 0.21, 0.44);
          vec3 cPeach = vec3(1.0, 0.69, 0.53);
          vec3 cEmerald = vec3(0.0, 0.66, 0.47);
          vec3 iriTint = mix(cViolet, cRose, smoothstep(0.0, 0.34, band));
          iriTint = mix(iriTint, cPeach, smoothstep(0.34, 0.66, band));
          iriTint = mix(iriTint, cEmerald, smoothstep(0.66, 0.85, band));
          iriTint = mix(iriTint, cViolet, smoothstep(0.85, 1.0, band));
          diffuseColor.rgb = mix(diffuseColor.rgb, iriTint, 0.72);
          `
            : /* glsl */ `
          #include <color_fragment>
          float band = fract(vRibbonU * 1.15 - uTime * 0.08);
          vec3 cCobalt = vec3(0.17, 0.24, 1.0);
          vec3 cEmerald = vec3(0.0, 0.66, 0.47);
          vec3 cRaspberry = vec3(0.91, 0.21, 0.44);
          vec3 cLilac = vec3(0.79, 0.75, 1.0);
          vec3 iriTint = mix(cCobalt, cEmerald, smoothstep(0.0, 0.32, band));
          iriTint = mix(iriTint, cLilac, smoothstep(0.32, 0.62, band));
          iriTint = mix(iriTint, cRaspberry, smoothstep(0.62, 0.86, band));
          iriTint = mix(iriTint, cCobalt, smoothstep(0.86, 1.0, band));
          diffuseColor.rgb = mix(diffuseColor.rgb, iriTint, 0.56);
          `
        );
    };
    return mat;
  }, [dark, isSoftwareGl, shaderUniforms]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const speedScale = reducedMotion ? 0.44 : 1.0;
    const ampScale = reducedMotion ? 0.36 : 1.0;

    timeRef.current += dt * speedScale;
    shaderUniforms.uTime.value = timeRef.current;
    shaderUniforms.uAmp.value = ampScale;

    const p = pointerRef.current;
    smoothX.current = THREE.MathUtils.damp(smoothX.current, (p.x - 0.5) * 2, 2.2, dt);
    smoothY.current = THREE.MathUtils.damp(smoothY.current, (p.y - 0.5) * 2, 2.2, dt);

    const g = groupRef.current;
    if (g) {
      const t = timeRef.current;
      // Continuous unmistakable slow twist & flow even when mouse is completely still
      g.rotation.y = smoothX.current * 0.14 * ampScale + Math.sin(t * 0.42) * 0.14 * ampScale;
      g.rotation.x = smoothY.current * 0.12 * ampScale + Math.cos(t * 0.35) * 0.13 * ampScale;
      g.rotation.z = Math.sin(t * 0.28 + 0.6) * 0.075 * ampScale;
      g.position.x = smoothX.current * 0.22 * ampScale + Math.sin(t * 0.32) * 0.12 * ampScale;
      g.position.y = -smoothY.current * 0.16 * ampScale + Math.cos(t * 0.38) * 0.1 * ampScale;
    }
  });

  return (
    <group ref={groupRef} scale={scale} renderOrder={2}>
      <mesh geometry={geometry} material={material} renderOrder={2} />
    </group>
  );
}

interface GlyphSpec {
  ch: string;
  texture: THREE.CanvasTexture;
  width: number;
  height: number;
  xCenter: number;
}

function createGlyphTextures(fontFamily: string, dark = false): { glyphs: GlyphSpec[]; totalWidth: number } {
  const fontSize = 240;
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d')!;
  const fontSpec = `600 ${fontSize}px ${fontFamily}`;
  mctx.font = fontSpec;

  const worldScale = 0.0052;
  const letterSpacing = 0.022;
  const entries: Array<{ ch: string; advance: number; texW: number; texH: number }> = [];

  for (const ch of TITLE_TEXT) {
    if (ch === ' ') {
      entries.push({ ch, advance: fontSize * 0.28, texW: 0, texH: 0 });
      continue;
    }
    const metrics = mctx.measureText(ch);
    const w = Math.ceil(metrics.width + 46);
    const h = Math.ceil(fontSize * 1.24);
    entries.push({ ch, advance: metrics.width + fontSize * letterSpacing, texW: w, texH: h });
  }

  const totalPx = entries.reduce((sum, e) => sum + e.advance, 0);
  let cursorPx = -totalPx / 2;

  const glyphs: GlyphSpec[] = [];

  for (const e of entries) {
    const centerWorld = (cursorPx + e.advance / 2) * worldScale;
    cursorPx += e.advance;

    if (e.ch === ' ') continue;

    const c = document.createElement('canvas');
    c.width = e.texW;
    c.height = e.texH;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.font = fontSpec;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (dark) {
      const grad = ctx.createLinearGradient(0, 0, 0, c.height);
      grad.addColorStop(0, '#fffaf7');
      grad.addColorStop(0.55, '#f2e8ff');
      grad.addColorStop(1, '#ffd4be');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = '#0e1030';
    }
    ctx.fillText(e.ch, c.width / 2, c.height / 2 + 8);

    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;

    glyphs.push({
      ch: e.ch,
      texture,
      width: e.texW * worldScale,
      height: e.texH * worldScale,
      xCenter: centerWorld,
    });
  }

  return { glyphs, totalWidth: totalPx * worldScale };
}

/**
 * Huge 3D "Learnova AI" typography at z = 0 using exact Clash Display letterforms.
 * Letters move continuously in an easy-to-see, slow, graceful 3D wave while remaining readable.
 */
function Wordmark3D({
  pointerRef,
  reducedMotion,
  fontVersion,
  fitScale,
  dark = false,
}: {
  pointerRef: MutableRefObject<PointerState>;
  reducedMotion: boolean;
  fontVersion: number;
  fitScale: number;
  dark?: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const letterRefs = useRef<Array<THREE.Group | null>>([]);
  const timeRef = useRef(0);
  const smoothX = useRef(0);
  const smoothY = useRef(0);

  const fontFamily = useMemo(
    () =>
      fontVersion > 0
        ? '"Clash Display", system-ui, sans-serif'
        : 'system-ui, -apple-system, sans-serif',
    [fontVersion]
  );

  const { glyphs } = useMemo(() => createGlyphTextures(fontFamily, dark), [fontFamily, dark]);

  const frontMats = useMemo(
    () =>
      glyphs.map(
        (g) =>
          new THREE.MeshBasicMaterial({
            map: g.texture,
            transparent: true,
            alphaTest: 0.08,
            depthWrite: true,
            depthTest: true,
          })
      ),
    [glyphs]
  );

  const depthMats = useMemo(
    () =>
      glyphs.map(
        (g) =>
          new THREE.MeshBasicMaterial({
            map: g.texture,
            color: new THREE.Color(dark ? '#8b5cf6' : '#2b3cff'),
            transparent: true,
            alphaTest: 0.08,
            opacity: dark ? 0.65 : 0.88,
            depthWrite: true,
            depthTest: true,
          })
      ),
    [glyphs, dark]
  );

  useEffect(() => {
    return () => {
      glyphs.forEach((g) => g.texture.dispose());
      frontMats.forEach((m) => m.dispose());
      depthMats.forEach((m) => m.dispose());
    };
  }, [glyphs, frontMats, depthMats]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const speedScale = reducedMotion ? 0.45 : 1.0;
    const ampScale = reducedMotion ? 0.36 : 1.0;

    timeRef.current += dt * speedScale;
    const elapsed = timeRef.current;

    // Easy-to-see continuous 3D wave traveling smoothly across every letter
    for (let i = 0; i < glyphs.length; i++) {
      const letterGroup = letterRefs.current[i];
      if (!letterGroup) continue;

      const delay = i * 0.04;
      const raw = THREE.MathUtils.clamp((elapsed - delay) / 0.8, 0, 1);
      const eased = 1 - Math.pow(1 - raw, 3);

      const phase = elapsed * 1.18 - i * 0.52;
      const waveY = Math.sin(phase) * 0.24 * ampScale;
      const waveZ = Math.cos(phase * 0.9) * 0.22 * ampScale;
      const waveRotX = Math.sin(phase + 0.55) * 0.19 * ampScale;
      const waveRotY = Math.cos(phase * 0.78) * 0.17 * ampScale;
      const waveRotZ = Math.sin(phase * 0.62) * 0.055 * ampScale;

      letterGroup.rotation.x = (1 - eased) * -0.75 * ampScale + waveRotX * eased;
      letterGroup.rotation.y = (1 - eased) * 0.26 * ampScale + waveRotY * eased;
      letterGroup.rotation.z = waveRotZ * eased;
      letterGroup.position.y = (1 - eased) * -0.2 * ampScale + waveY * eased;
      letterGroup.position.z = waveZ * eased;
      letterGroup.scale.setScalar(0.96 + eased * 0.04);
    }

    const p = pointerRef.current;
    smoothX.current = THREE.MathUtils.damp(smoothX.current, (p.x - 0.5) * 2, 2.5, dt);
    smoothY.current = THREE.MathUtils.damp(smoothY.current, (p.y - 0.5) * 2, 2.5, dt);

    const g = groupRef.current;
    if (g) {
      g.rotation.y = smoothX.current * 0.065 * ampScale + Math.sin(elapsed * 0.28) * 0.03 * ampScale;
      g.rotation.x = smoothY.current * 0.05 * ampScale + Math.cos(elapsed * 0.24) * 0.024 * ampScale;
      g.position.x = smoothX.current * -0.07 * ampScale;
      g.position.y = smoothY.current * 0.05 * ampScale;
    }
  });

  return (
    <group ref={groupRef} scale={fitScale} position={[0, 0, 0]}>
      {glyphs.map((g, i) => (
        <group
          key={`${g.ch}-${i}-${fontVersion}`}
          ref={(el) => {
            letterRefs.current[i] = el;
          }}
          position={[g.xCenter, 0, 0]}
        >
          {/* Crisp front navy face */}
          <mesh position={[0, 0, 0.04]} material={frontMats[i]} renderOrder={1}>
            <planeGeometry args={[g.width, g.height]} />
          </mesh>
          {/* Architectural cobalt extrusion layers behind */}
          <mesh position={[0.026, -0.026, -0.035]} material={depthMats[i]} renderOrder={0}>
            <planeGeometry args={[g.width, g.height]} />
          </mesh>
          <mesh position={[0.052, -0.052, -0.1]} material={depthMats[i]} renderOrder={0}>
            <planeGeometry args={[g.width, g.height]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function StageContent({
  pointerRef,
  isSoftwareGl,
  reducedMotion,
  fontVersion,
  dark = false,
}: {
  pointerRef: MutableRefObject<PointerState>;
  isSoftwareGl: boolean;
  reducedMotion: boolean;
  fontVersion: number;
  dark?: boolean;
}) {
  const { viewport } = useThree();
  const fitScale = Math.min(1.06, Math.max(0.46, viewport.width / 9.0));
  const ribbonScale = Math.min(1.22, Math.max(0.62, viewport.width / 8.0));

  return (
    <>
      {/* Studio iridescent lighting rig: white key + cobalt, lilac, emerald, raspberry & tangerine */}
      <Environment resolution={128} frames={1}>
        <Lightformer
          form="rect"
          intensity={3.0}
          position={[0, 6, 4]}
          scale={[14, 6, 1]}
          color="#ffffff"
        />
        <Lightformer
          form="circle"
          intensity={2.8}
          position={[-5, 2, 3]}
          scale={5.8}
          color="#2b3cff"
        />
        <Lightformer
          form="circle"
          intensity={2.5}
          position={[5, 1.5, 3]}
          scale={5.4}
          color="#c9bfff"
        />
        <Lightformer
          form="rect"
          intensity={2.2}
          position={[-3.5, -3.6, 3.2]}
          scale={[6, 2.8, 1]}
          color="#00a878"
        />
        <Lightformer
          form="rect"
          intensity={2.2}
          position={[3.8, -3.4, 3.2]}
          scale={[5.6, 2.8, 1]}
          color="#e8366f"
        />
        <Lightformer
          form="circle"
          intensity={1.7}
          position={[0.5, 3.8, 3.6]}
          scale={4}
          color="#ff6a2b"
        />
      </Environment>

      <hemisphereLight args={['#ffffff', '#d8dcff', 1.4]} />
      <directionalLight position={[4, 5, 6]} intensity={1.75} color="#ffffff" />
      <directionalLight position={[-5, -2, 4]} intensity={1.1} color="#2b3cff" />
      <directionalLight position={[-2, -4, 3]} intensity={0.95} color="#00a878" />
      <directionalLight position={[5, -3, 2]} intensity={0.9} color="#e8366f" />

      <Wordmark3D
        pointerRef={pointerRef}
        reducedMotion={reducedMotion}
        fontVersion={fontVersion}
        fitScale={fitScale}
        dark={dark}
      />

      <IridescentRibbonMesh
        pointerRef={pointerRef}
        isSoftwareGl={isSoftwareGl}
        reducedMotion={reducedMotion}
        scale={ribbonScale}
        dark={dark}
      />
    </>
  );
}

/**
 * Single sculptural 3D hero centerpiece with transparent background so drifting
 * ambient waves flow directly behind it.
 */
export function HeroRibbonStage({
  pointerRef,
  reducedMotion,
  tabHidden,
  heightClass = 'h-[300px] sm:h-[360px] lg:h-[410px]',
  dark = false,
}: {
  pointerRef: MutableRefObject<PointerState>;
  reducedMotion: boolean;
  tabHidden: boolean;
  heightClass?: string;
  dark?: boolean;
}) {
  const [webglLost, setWebglLost] = useState(false);
  const [fontVersion, setFontVersion] = useState(0);

  const isSoftwareGl = useMemo(() => {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  }, []);

  // Re-rasterize letter textures once Fontshare Clash Display finishes loading
  useEffect(() => {
    let active = true;
    const loadFont = async () => {
      try {
        if ('fonts' in document) {
          await document.fonts.load('600 180px "Clash Display"');
          await document.fonts.ready;
          if (active) setFontVersion((v) => v + 1);
        }
      } catch {
        // Fallback system geometric sans remains crisp
      }
    };
    void loadFont();
    return () => {
      active = false;
    };
  }, []);

  if (webglLost) {
    return (
      <div
        className={`${
          dark ? 'dark-liquid-hero' : 'fluid-fallback-mesh'
        } relative flex w-full items-center justify-center overflow-hidden ${heightClass}`}
      >
        <span
          className={`font-display text-[clamp(3.2rem,9vw,7.6rem)] font-semibold tracking-tight ${
            dark ? 'text-white' : 'text-[#0e1030]'
          }`}
          style={{
            textShadow: dark
              ? '4px 4px 0 rgba(139, 92, 246, 0.45)'
              : '4px 4px 0 rgba(43, 60, 255, 0.25)',
          }}
        >
          {TITLE_TEXT}
        </span>
      </div>
    );
  }

  return (
    <div className={`relative w-full select-none overflow-hidden ${heightClass}`}>
      <h1 className="sr-only">{TITLE_TEXT}</h1>
      <Canvas
        frameloop={tabHidden ? 'demand' : 'always'}
        dpr={isSoftwareGl ? 1 : [1, 1.5]}
        camera={{ position: [0, 0, 6.4], fov: 38, near: 0.1, far: 40 }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          alpha: true,
        }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.06;
          gl.domElement.addEventListener(
            'webglcontextlost',
            (e) => {
              e.preventDefault();
              setWebglLost(true);
            },
            { once: true }
          );
        }}
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
        <StageContent
          pointerRef={pointerRef}
          isSoftwareGl={isSoftwareGl}
          reducedMotion={reducedMotion}
          fontVersion={fontVersion}
          dark={dark}
        />
      </Canvas>
    </div>
  );
}
