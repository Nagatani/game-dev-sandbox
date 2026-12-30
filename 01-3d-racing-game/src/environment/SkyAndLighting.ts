import * as THREE from 'three';
import { GAME_CONFIG, TrackTheme } from '../config';

export interface EnvironmentRig {
  group: THREE.Group;
  sunLight: THREE.DirectionalLight;
  skyDome: THREE.Mesh;
  envMap: THREE.Texture;
  sunOffset: THREE.Vector3;
  update: (focusPosition: THREE.Vector3, elapsedSeconds: number) => void;
  dispose: () => void;
}

function createSkyDomeMaterial(theme: TrackTheme, sunDir: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(theme.skyZenithColor) },
      uMidColor: { value: new THREE.Color(theme.skyMidColor) },
      uHorizonColor: { value: new THREE.Color(theme.skyHorizonColor) },
      uSunColor: { value: new THREE.Color(theme.sunDiscColor) },
      uSunDir: { value: sunDir.clone().normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Smooth 3-stop coastal sunset gradient blending cleanly into the horizon fog
        vec3 lower = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
        vec3 sky = mix(lower, uZenithColor, smoothstep(0.22, 0.78, h));

        // Warm atmospheric scattering around the sun + crisp solar disc
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 10.0) * 0.55;
        float sunCore = smoothstep(0.9965, 0.9992, sunDot) * 1.45;
        sky += uSunColor * (sunHalo + sunCore);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}

function createProceduralEnvMap(
  renderer: THREE.WebGLRenderer,
  theme: TrackTheme,
  sunDir: THREE.Vector3
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const skyGeo = new THREE.SphereGeometry(50, 24, 16);
  const skyMat = createSkyDomeMaterial(theme, sunDir);
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Add a warm coastal bounce floor for metallic reflections
  const floorGeo = new THREE.CircleGeometry(48, 24);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshBasicMaterial({ color: theme.oceanColor });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -4;
  envScene.add(floor);

  const renderTarget = pmrem.fromScene(envScene, 0.04);

  skyGeo.dispose();
  skyMat.dispose();
  floorGeo.dispose();
  floorMat.dispose();
  pmrem.dispose();

  return renderTarget.texture;
}

/**
 * Builds the sunset coastal atmosphere:
 * - Gradient sky dome with glowing sun disc
 * - PMREM environment map for crisp metallic reflections on car & guardrails
 * - Directional sunset backlight with moving shadow frustum + HemisphereLight
 * - Stylized coastal island plateau + shimmering ocean plane surrounding the circuit
 */
export function createEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  theme: TrackTheme,
  islandCenter = new THREE.Vector3(180, 0, 20),
  islandRadius = 420
): EnvironmentRig {
  const group = new THREE.Group();

  const sunOffset = new THREE.Vector3(...theme.sunDirection);
  const sunDir = sunOffset.clone().normalize();

  // Distance fog matching the horizon gradient
  scene.background = new THREE.Color(theme.skyHorizonColor);
  scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);

  // PMREM environment reflection
  const envMap = createProceduralEnvMap(renderer, theme, sunDir);
  scene.environment = envMap;

  // Sky dome
  const skyGeo = new THREE.SphereGeometry(520, 32, 20);
  const skyMat = createSkyDomeMaterial(theme, sunDir);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);

  // HemisphereLight
  const hemiLight = new THREE.HemisphereLight(
    theme.hemiSkyColor,
    theme.hemiGroundColor,
    theme.hemiIntensity
  );
  group.add(hemiLight);

  // DirectionalLight (warm sunset backlight with crisp shadows)
  const sunLight = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
  sunLight.position.copy(sunOffset);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(
    GAME_CONFIG.renderer.shadowMapSize,
    GAME_CONFIG.renderer.shadowMapSize
  );
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 300;
  const shadowExtent = 70;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0005;
  group.add(sunLight);
  group.add(sunLight.target);

  // Wide ocean surrounding the coastal circuit
  const oceanGeo = new THREE.PlaneGeometry(3600, 3600);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: theme.oceanColor,
    roughness: 0.18,
    metalness: 0.72,
    envMapIntensity: 1.4,
  });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(islandCenter.x, -1.6, islandCenter.z);
  group.add(ocean);

  // Sandy beach ring around the circuit island
  const beachGeo = new THREE.CylinderGeometry(
    islandRadius + 55,
    islandRadius + 85,
    1.5,
    64
  );
  const beachMat = new THREE.MeshStandardMaterial({
    color: theme.sandColor,
    roughness: 0.92,
    metalness: 0.02,
  });
  const beach = new THREE.Mesh(beachGeo, beachMat);
  beach.position.set(islandCenter.x, -0.82, islandCenter.z);
  beach.receiveShadow = true;
  group.add(beach);

  // Lush coastal turf plateau slightly below road level so zero-elevation sections never z-fight or clip
  const turfGeo = new THREE.CylinderGeometry(
    islandRadius + 28,
    islandRadius + 44,
    0.4,
    64
  );
  const turfMat = new THREE.MeshStandardMaterial({
    color: theme.groundColor,
    roughness: 0.94,
    metalness: 0.0,
  });
  const turf = new THREE.Mesh(turfGeo, turfMat);
  turf.position.set(islandCenter.x, -0.45, islandCenter.z);
  turf.receiveShadow = true;
  group.add(turf);

  scene.add(group);

  const update = (focusPosition: THREE.Vector3, elapsedSeconds: number): void => {
    // Keep sky dome centered on player so horizon never shifts
    skyDome.position.set(focusPosition.x, 0, focusPosition.z);

    // Keep shadow frustum centered near player
    sunLight.position.set(
      focusPosition.x + sunOffset.x,
      sunOffset.y,
      focusPosition.z + sunOffset.z
    );
    sunLight.target.position.set(focusPosition.x, 0, focusPosition.z);
    sunLight.target.updateMatrixWorld();

    // Subtle ocean shimmer via gentle vertical tide breathing
    ocean.position.y = -1.6 + Math.sin(elapsedSeconds * 0.8) * 0.08;
  };

  const dispose = (): void => {
    scene.remove(group);
    skyGeo.dispose();
    skyMat.dispose();
    oceanGeo.dispose();
    oceanMat.dispose();
    beachGeo.dispose();
    beachMat.dispose();
    turfGeo.dispose();
    turfMat.dispose();
    envMap.dispose();
  };

  return {
    group,
    sunLight,
    skyDome,
    envMap,
    sunOffset,
    update,
    dispose,
  };
}
