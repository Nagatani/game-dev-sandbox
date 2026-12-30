import * as THREE from 'three';
import { GAME_CONFIG, TrackTheme } from '../config';
import { TrackData, TrackSample } from './TrackData';

function createRoadTexture(theme: TrackTheme, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // 1. Asphalt base
    ctx.fillStyle = `#${theme.roadColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 2. Subtle darkened tire-rubber wear tracks on left & right lanes
    const laneGradientL = ctx.createLinearGradient(80, 0, 210, 0);
    laneGradientL.addColorStop(0, 'rgba(0,0,0,0)');
    laneGradientL.addColorStop(0.5, 'rgba(0,0,0,0.14)');
    laneGradientL.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = laneGradientL;
    ctx.fillRect(80, 0, 130, canvas.height);

    const laneGradientR = ctx.createLinearGradient(302, 0, 432, 0);
    laneGradientR.addColorStop(0, 'rgba(0,0,0,0)');
    laneGradientR.addColorStop(0.5, 'rgba(0,0,0,0.14)');
    laneGradientR.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = laneGradientR;
    ctx.fillRect(302, 0, 130, canvas.height);

    // 3. Multi-scale asphalt aggregate grain (deterministic pseudo-random)
    let seed = 1337;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < 6500; i++) {
      const x = rand() * canvas.width;
      const y = rand() * canvas.height;
      const size = rand() > 0.78 ? 3 : 2;
      const light = rand() > 0.5;
      const alpha = light ? 0.045 + rand() * 0.04 : 0.06 + rand() * 0.05;
      ctx.fillStyle = light
        ? `rgba(255,255,255,${alpha.toFixed(3)})`
        : `rgba(0,0,0,${alpha.toFixed(3)})`;
      ctx.fillRect(x, y, size, size);
    }

    // 4. Crisp road edge solid white lines
    ctx.fillStyle = `#${theme.roadEdgeLineColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(16, 0, 11, canvas.height);
    ctx.fillRect(canvas.width - 27, 0, 11, canvas.height);

    // Subtle inner shoulder accent line
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(32, 0, 3, canvas.height);
    ctx.fillRect(canvas.width - 35, 0, 3, canvas.height);

    // 5. Center dashed line
    ctx.fillStyle = `#${theme.roadCenterLineColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(canvas.width / 2 - 5, 42, 10, 210);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createCurbTexture(theme: TrackTheme, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const primary = `#${theme.curbPrimaryColor.toString(16).padStart(6, '0')}`;
    const secondary = `#${theme.curbSecondaryColor.toString(16).padStart(6, '0')}`;

    ctx.fillStyle = primary;
    ctx.fillRect(0, 0, canvas.width, canvas.height / 2);
    ctx.fillStyle = secondary;
    ctx.fillRect(0, canvas.height / 2, canvas.width, canvas.height / 2);

    // Subtle beveled shading across curb width for crisp arcade depth
    const bevel = ctx.createLinearGradient(0, 0, canvas.width, 0);
    bevel.addColorStop(0, 'rgba(0,0,0,0.22)');
    bevel.addColorStop(0.25, 'rgba(255,255,255,0.12)');
    bevel.addColorStop(0.75, 'rgba(255,255,255,0.08)');
    bevel.addColorStop(1, 'rgba(0,0,0,0.24)');
    ctx.fillStyle = bevel;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Seam lines between red & white blocks
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, 0, canvas.width, 3);
    ctx.fillRect(0, canvas.height / 2 - 1, canvas.width, 3);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createCheckerTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cell = 16;
    for (let y = 0; y < canvas.height; y += cell) {
      for (let x = 0; x < canvas.width; x += cell) {
        const isWhite = (x / cell + y / cell) % 2 === 0;
        ctx.fillStyle = isWhite ? '#f8fafc' : '#0f172a';
        ctx.fillRect(x, y, cell, cell);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = anisotropy;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildSurfaceRibbon(
  samples: TrackSample[],
  totalLength: number,
  leftOffset: number,
  rightOffset: number,
  normalLift: number,
  uvRepeatLength: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const sample = samples[i % count];
    const dist = i === count ? totalLength : sample.distance;
    const v = dist / uvRepeatLength;

    const baseY = sample.position.y;
    const lx = sample.position.x + sample.right.x * leftOffset + sample.normal.x * normalLift;
    const ly = baseY + sample.normal.y * normalLift;
    const lz = sample.position.z + sample.right.z * leftOffset + sample.normal.z * normalLift;

    const rx = sample.position.x + sample.right.x * rightOffset + sample.normal.x * normalLift;
    const ry = baseY + sample.normal.y * normalLift;
    const rz = sample.position.z + sample.right.z * rightOffset + sample.normal.z * normalLift;

    positions.push(lx, ly, lz, rx, ry, rz);
    normals.push(
      sample.normal.x,
      sample.normal.y,
      sample.normal.z,
      sample.normal.x,
      sample.normal.y,
      sample.normal.z
    );
    uvs.push(0, v, 1, v);

    if (i < count) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * Builds a solid embankment skirt below the elevated road sections so uphill/downhill
 * segments look grounded rather than floating above the coastal island.
 */
function buildEmbankmentSkirt(
  samples: TrackSample[],
  lateralOffset: number,
  topOffsetY: number,
  bottomY: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const sample = samples[i % count];
    const x = sample.position.x + sample.right.x * lateralOffset;
    const z = sample.position.z + sample.right.z * lateralOffset;
    const topY = sample.position.y + topOffsetY;

    positions.push(x, bottomY, z, x, topY, z);

    if (i < count) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function buildGuardrailBand(
  samples: TrackSample[],
  lateralOffset: number,
  bottomY: number,
  topY: number
): THREE.BufferGeometry {
  const count = samples.length;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const sample = samples[i % count];
    const x = sample.position.x + sample.right.x * lateralOffset;
    const z = sample.position.z + sample.right.z * lateralOffset;
    const baseY = sample.position.y;

    positions.push(x, baseY + bottomY, z, x, baseY + topY, z);

    if (i < count) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createTrackMesh(track: TrackData, anisotropy = 8): THREE.Group {
  const group = new THREE.Group();
  const theme = track.definition.theme;
  const { samples, totalLength, halfRoadWidth, curbOuterOffset, wallOffset } = track;

  // 1. Road surface + shoulder apron & embankment skirts for elevated hills
  const roadGeo = buildSurfaceRibbon(
    samples,
    totalLength,
    -halfRoadWidth,
    halfRoadWidth,
    0.04,
    12
  );
  const roadMat = new THREE.MeshStandardMaterial({
    map: createRoadTexture(theme, anisotropy),
    roughness: 0.78,
    metalness: 0.08,
    envMapIntensity: 0.75,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Grass/sand shoulder apron between curb and guardrail so elevated hills have solid ground
  const apronMat = new THREE.MeshStandardMaterial({
    color: theme.groundColor,
    roughness: 0.94,
    metalness: 0.0,
  });
  const leftApron = new THREE.Mesh(
    buildSurfaceRibbon(samples, totalLength, -wallOffset - 0.5, -curbOuterOffset, 0.02, 16),
    apronMat
  );
  const rightApron = new THREE.Mesh(
    buildSurfaceRibbon(samples, totalLength, curbOuterOffset, wallOffset + 0.5, 0.02, 16),
    apronMat
  );
  leftApron.receiveShadow = true;
  rightApron.receiveShadow = true;
  group.add(leftApron, rightApron);

  // Embankment side skirts down to island level
  const embankmentMat = new THREE.MeshStandardMaterial({
    color: 0x5c6b73,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const leftSkirt = new THREE.Mesh(
    buildEmbankmentSkirt(samples, -wallOffset - 0.5, 0.02, -0.5),
    embankmentMat
  );
  const rightSkirt = new THREE.Mesh(
    buildEmbankmentSkirt(samples, wallOffset + 0.5, 0.02, -0.5),
    embankmentMat
  );
  group.add(leftSkirt, rightSkirt);

  // 2. Left & Right Curbs
  const curbTexture = createCurbTexture(theme, anisotropy);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTexture,
    roughness: 0.72,
    metalness: 0.05,
  });
  const curbRepeat = GAME_CONFIG.track.curbSegmentLength * 2;

  const leftCurbGeo = buildSurfaceRibbon(
    samples,
    totalLength,
    -curbOuterOffset,
    -halfRoadWidth,
    0.055,
    curbRepeat
  );
  const rightCurbGeo = buildSurfaceRibbon(
    samples,
    totalLength,
    halfRoadWidth,
    curbOuterOffset,
    0.055,
    curbRepeat
  );
  const leftCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);

  // 3. Guardrails (metallic sunset reflection + instanced posts)
  const railHeight = GAME_CONFIG.track.guardrailHeight;
  const railMat = new THREE.MeshStandardMaterial({
    color: theme.guardrailColor,
    metalness: 0.6,
    roughness: 0.3,
    envMapIntensity: 1.25,
    side: THREE.DoubleSide,
  });

  const leftRail = new THREE.Mesh(
    buildGuardrailBand(samples, -wallOffset, 0.35, railHeight),
    railMat
  );
  const rightRail = new THREE.Mesh(
    buildGuardrailBand(samples, wallOffset, 0.35, railHeight),
    railMat
  );
  leftRail.castShadow = true;
  rightRail.castShadow = true;
  group.add(leftRail, rightRail);

  const postInterval = GAME_CONFIG.track.guardrailPostInterval;
  const postIndices: number[] = [];
  for (let i = 0; i < samples.length; i += postInterval) {
    postIndices.push(i);
  }

  const postGeo = new THREE.BoxGeometry(0.22, railHeight, 0.22);
  const postMat = new THREE.MeshStandardMaterial({
    color: theme.guardrailPostColor,
    roughness: 0.65,
    metalness: 0.3,
  });
  const postsMesh = new THREE.InstancedMesh(postGeo, postMat, postIndices.length * 2);
  postsMesh.castShadow = true;

  const dummy = new THREE.Object3D();
  let instanceIdx = 0;
  for (const idx of postIndices) {
    const sample = samples[idx];
    const yaw = Math.atan2(-sample.tangent.x, -sample.tangent.z);

    for (const side of [-1, 1]) {
      const offset = side * (wallOffset + 0.16);
      dummy.position.set(
        sample.position.x + sample.right.x * offset,
        sample.position.y + railHeight * 0.5,
        sample.position.z + sample.right.z * offset
      );
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      postsMesh.setMatrixAt(instanceIdx++, dummy.matrix);
    }
  }
  postsMesh.instanceMatrix.needsUpdate = true;
  group.add(postsMesh);

  // 4. Start/Finish Line & Arch + Checkpoint Pylons
  const startCp = track.checkpoints[0];
  if (startCp) {
    const startYaw = Math.atan2(-startCp.tangent.x, -startCp.tangent.z);

    const startLine = new THREE.Mesh(
      new THREE.PlaneGeometry(track.definition.roadWidth, 3.2),
      new THREE.MeshBasicMaterial({ map: createCheckerTexture(anisotropy) })
    );
    startLine.rotation.order = 'YXZ';
    startLine.rotation.y = startYaw;
    startLine.rotation.x = -Math.PI / 2;
    startLine.position.set(startCp.position.x, startCp.position.y + 0.065, startCp.position.z);
    group.add(startLine);

    const archGroup = new THREE.Group();
    archGroup.position.set(startCp.position.x, startCp.position.y, startCp.position.z);
    archGroup.rotation.y = startYaw;

    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.4,
    });
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: theme.checkpointColor,
      emissiveIntensity: 1.2,
    });
    const span = track.definition.roadWidth + 3.2;

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.8, 0.9), pillarMat);
      pillar.position.set(side * (span * 0.5), 3.4, 0);
      pillar.castShadow = true;
      archGroup.add(pillar);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(span + 0.9, 1.3, 1.1), bannerMat);
    header.position.set(0, 6.8, 0);
    header.castShadow = true;
    archGroup.add(header);

    group.add(archGroup);
  }

  const pylonGeo = new THREE.BoxGeometry(0.45, 3.4, 0.45);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: theme.checkpointColor,
    emissive: theme.checkpointColor,
    emissiveIntensity: 1.1,
  });

  for (let i = 1; i < track.checkpoints.length; i++) {
    const cp = track.checkpoints[i];
    const cpYaw = Math.atan2(-cp.tangent.x, -cp.tangent.z);
    const offset = halfRoadWidth + track.definition.curbWidth + 0.8;

    for (const side of [-1, 1]) {
      const pylon = new THREE.Mesh(pylonGeo, pylonMat);
      pylon.position.set(
        cp.position.x + cp.right.x * side * offset,
        cp.position.y + 1.7,
        cp.position.z + cp.right.z * side * offset
      );
      pylon.rotation.y = cpYaw;
      pylon.castShadow = true;
      group.add(pylon);
    }
  }

  return group;
}
