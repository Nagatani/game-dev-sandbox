import * as THREE from 'three';
import { GAME_CONFIG, TrackTheme } from '../config';
import { TrackData, TrackSample } from './TrackData';

function createRoadTexture(theme: TrackTheme): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Asphalt base
    ctx.fillStyle = `#${theme.roadColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle asphalt grain
    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * canvas.width;
      const y = Math.random() * canvas.height;
      const shade = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, 2, 2);
    }

    // Road edge solid white lines
    ctx.fillStyle = `#${theme.roadEdgeLineColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(14, 0, 10, canvas.height);
    ctx.fillRect(canvas.width - 24, 0, 10, canvas.height);

    // Center dashed line
    ctx.fillStyle = `#${theme.roadCenterLineColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(canvas.width / 2 - 5, 48, 10, 220);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createCurbTexture(theme: TrackTheme): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = `#${theme.curbPrimaryColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(0, 0, canvas.width, canvas.height / 2);
    ctx.fillStyle = `#${theme.curbSecondaryColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(0, canvas.height / 2, canvas.width, canvas.height / 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createCheckerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cell = 16;
    for (let y = 0; y < canvas.height; y += cell) {
      for (let x = 0; x < canvas.width; x += cell) {
        const isWhite = ((x / cell) + (y / cell)) % 2 === 0;
        ctx.fillStyle = isWhite ? '#f8fafc' : '#0f172a';
        ctx.fillRect(x, y, cell, cell);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Builds a closed horizontal ribbon mesh between innerOffset and outerOffset along the spline.
 */
function buildHorizontalRibbon(
  samples: TrackSample[],
  totalLength: number,
  leftOffset: number,
  rightOffset: number,
  yHeight: number,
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

    const lx = sample.position.x + sample.right.x * leftOffset;
    const lz = sample.position.z + sample.right.z * leftOffset;
    const rx = sample.position.x + sample.right.x * rightOffset;
    const rz = sample.position.z + sample.right.z * rightOffset;

    positions.push(lx, yHeight, lz, rx, yHeight, rz);
    normals.push(0, 1, 0, 0, 1, 0);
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
 * Builds a closed vertical guardrail band along one side of the track.
 */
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

export function createTrackMesh(track: TrackData): THREE.Group {
  const group = new THREE.Group();
  const theme = track.definition.theme;
  const { samples, totalLength, halfRoadWidth, curbOuterOffset, wallOffset } = track;

  // 1. Ground plane
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1200, 1200),
    new THREE.MeshStandardMaterial({
      color: theme.groundColor,
      roughness: 0.95,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(80, 0, 0);
  ground.receiveShadow = true;
  group.add(ground);

  // 2. Road surface
  const roadGeo = buildHorizontalRibbon(
    samples,
    totalLength,
    -halfRoadWidth,
    halfRoadWidth,
    0.04,
    12
  );
  const roadMat = new THREE.MeshStandardMaterial({
    map: createRoadTexture(theme),
    roughness: 0.82,
    metalness: 0.05,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // 3. Left & Right Curbs
  const curbTexture = createCurbTexture(theme);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTexture,
    roughness: 0.75,
  });
  const curbRepeat = GAME_CONFIG.track.curbSegmentLength * 2;

  const leftCurbGeo = buildHorizontalRibbon(
    samples,
    totalLength,
    -curbOuterOffset,
    -halfRoadWidth,
    0.055,
    curbRepeat
  );
  const rightCurbGeo = buildHorizontalRibbon(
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

  // 4. Guardrails (continuous double-sided band + instanced posts)
  const railHeight = GAME_CONFIG.track.guardrailHeight;
  const railMat = new THREE.MeshStandardMaterial({
    color: theme.guardrailColor,
    metalness: 0.45,
    roughness: 0.4,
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
    roughness: 0.7,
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
        railHeight * 0.5,
        sample.position.z + sample.right.z * offset
      );
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      postsMesh.setMatrixAt(instanceIdx++, dummy.matrix);
    }
  }
  postsMesh.instanceMatrix.needsUpdate = true;
  group.add(postsMesh);

  // 5. Start/Finish Line & Arch + Checkpoint Markers
  const startCp = track.checkpoints[0];
  if (startCp) {
    const startYaw = Math.atan2(-startCp.tangent.x, -startCp.tangent.z);

    const startLine = new THREE.Mesh(
      new THREE.PlaneGeometry(track.definition.roadWidth, 3.2),
      new THREE.MeshBasicMaterial({ map: createCheckerTexture() })
    );
    startLine.rotation.order = 'YXZ';
    startLine.rotation.y = startYaw;
    startLine.rotation.x = -Math.PI / 2;
    startLine.position.set(startCp.position.x, 0.065, startCp.position.z);
    group.add(startLine);

    // Start gantry arch
    const archGroup = new THREE.Group();
    archGroup.position.set(startCp.position.x, 0, startCp.position.z);
    archGroup.rotation.y = startYaw;

    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: theme.checkpointColor,
      emissiveIntensity: 0.35,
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

  // Subtle checkpoint side pylons for checkpoints 1..N-1
  const pylonGeo = new THREE.BoxGeometry(0.45, 3.4, 0.45);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: theme.checkpointColor,
    emissive: theme.checkpointColor,
    emissiveIntensity: 0.3,
  });

  for (let i = 1; i < track.checkpoints.length; i++) {
    const cp = track.checkpoints[i];
    const cpYaw = Math.atan2(-cp.tangent.x, -cp.tangent.z);
    const offset = halfRoadWidth + track.definition.curbWidth + 0.8;

    for (const side of [-1, 1]) {
      const pylon = new THREE.Mesh(pylonGeo, pylonMat);
      pylon.position.set(
        cp.position.x + cp.right.x * side * offset,
        1.7,
        cp.position.z + cp.right.z * side * offset
      );
      pylon.rotation.y = cpYaw;
      pylon.castShadow = true;
      group.add(pylon);
    }
  }

  return group;
}
