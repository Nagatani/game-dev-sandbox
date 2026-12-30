import * as THREE from 'three';
import { ResolvedAtmosphere } from '../environment/Atmosphere';
import { SceneryStyle } from './TrackCatalog';
import { TrackData } from './TrackData';

interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  scaleY?: number;
  colorHex?: number;
}

function isClearOfTrack(track: TrackData, x: number, z: number, minClearance: number): boolean {
  const minDistSq = minClearance * minClearance;
  const samples = track.samples;
  for (let i = 0; i < samples.length; i += 2) {
    const p = samples[i].position;
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz < minDistSq) {
      return false;
    }
  }
  return true;
}

function createSeededRandom(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function createBuildingWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let seed = 4099;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const cols = 8;
    const rows = 18;
    const padX = 6;
    const padY = 6;
    const cellW = canvas.width / cols;
    const cellH = canvas.height / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lit = rand() > 0.34;
        if (lit) {
          const palette = ['#fef08a', '#bae6fd', '#fed7aa', '#e0f2fe'];
          ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
        } else {
          ctx.fillStyle = '#1e293b';
        }
        ctx.fillRect(
          c * cellW + padX,
          r * cellH + padY,
          cellW - padX * 2,
          cellH - padY * 2
        );
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates situation-specific InstancedMesh scenery for each course style:
 * - coastal: palm trees, coastal lamps, vibrant billboards, grandstands, beach rocks
 * - city: illuminated skyscrapers, street lamps, neon-accent billboards
 * - highway: concrete viaduct piers beneath elevated deck, highway gantries, distant skyline
 * - offroad: canyon boulders, desert cacti, rally signposts
 * - circuit: grandstands, pit buildings, pine trees, trackside lamps & billboards
 */
export function createTrackScenery(
  track: TrackData,
  atmosphere?: ResolvedAtmosphere
): THREE.Group {
  const group = new THREE.Group();
  const theme = atmosphere?.theme ?? track.definition.theme;
  const style: SceneryStyle = track.definition.sceneryStyle ?? 'coastal';
  const samples = track.samples;
  const rand = createSeededRandom(2026 + track.definition.id.length * 97);
  const dummy = new THREE.Object3D();

  const lampIntensity = atmosphere?.lampEmissiveIntensity ?? 2.2;
  const windowGlow = atmosphere?.buildingWindowGlow ?? 1.0;

  // --- 1. Street Lamps (coastal, city, highway, circuit) ---
  if (style !== 'offroad') {
    const lampPlacements: Placement[] = [];
    const step = style === 'city' || style === 'highway' ? 16 : 22;
    for (let i = 0; i < samples.length; i += step) {
      const s = samples[i];
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      for (const side of [-1, 1]) {
        const dist = track.wallOffset + 1.6;
        const x = s.position.x + s.right.x * side * dist;
        const z = s.position.z + s.right.z * side * dist;
        if (isClearOfTrack(track, x, z, track.wallOffset + 0.9)) {
          lampPlacements.push({
            x,
            y: s.position.y,
            z,
            yaw: yaw + (side > 0 ? Math.PI : 0),
            scale: 1,
          });
        }
      }
    }

    if (lampPlacements.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.2, 6);
      const poleMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.55,
        roughness: 0.45,
      });
      const armGeo = new THREE.BoxGeometry(1.8, 0.14, 0.14);
      const bulbGeo = new THREE.BoxGeometry(0.75, 0.22, 0.36);
      const bulbMat = new THREE.MeshStandardMaterial({
        color: theme.lampGlowColor,
        emissive: theme.lampGlowColor,
        emissiveIntensity: lampIntensity,
      });

      const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPlacements.length);
      const arms = new THREE.InstancedMesh(armGeo, poleMat, lampPlacements.length);
      const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPlacements.length);
      poles.castShadow = true;

      lampPlacements.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + 3.1, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        poles.setMatrixAt(idx, dummy.matrix);

        const cosY = Math.cos(p.yaw);
        const sinY = Math.sin(p.yaw);
        dummy.position.set(p.x + cosY * 0.85, p.y + 6.15, p.z - sinY * 0.85);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.updateMatrix();
        arms.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(p.x + cosY * 1.6, p.y + 6.02, p.z - sinY * 1.6);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.updateMatrix();
        bulbs.setMatrixAt(idx, dummy.matrix);
      });

      poles.instanceMatrix.needsUpdate = true;
      arms.instanceMatrix.needsUpdate = true;
      bulbs.instanceMatrix.needsUpdate = true;
      group.add(poles, arms, bulbs);
    }
  }

  // --- 2. Viaduct Support Piers (highway) ---
  if (style === 'highway') {
    const pierIndices: number[] = [];
    for (let i = 0; i < samples.length; i += 14) {
      pierIndices.push(i);
    }
    const pierGeo = new THREE.BoxGeometry(2.6, 1, 2.6);
    const pierMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.85,
    });
    const piers = new THREE.InstancedMesh(pierGeo, pierMat, pierIndices.length * 2);
    let idx = 0;
    for (const sIdx of pierIndices) {
      const s = samples[sIdx];
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      const height = Math.max(2, s.position.y + 1.5);
      for (const side of [-1, 1]) {
        const offset = side * (track.halfRoadWidth * 0.65);
        dummy.position.set(
          s.position.x + s.right.x * offset,
          s.position.y - height * 0.5 - 1.2,
          s.position.z + s.right.z * offset
        );
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, height, 1);
        dummy.updateMatrix();
        piers.setMatrixAt(idx++, dummy.matrix);
      }
    }
    piers.instanceMatrix.needsUpdate = true;
    group.add(piers);
  }

  // --- 3. Skyscrapers / City Buildings (city & highway skyline) ---
  if (style === 'city' || style === 'highway') {
    const buildings: Placement[] = [];
    const step = style === 'city' ? 6 : 12;
    const minDist = style === 'city' ? track.wallOffset + 12 : track.wallOffset + 24;
    const spread = style === 'city' ? 38 : 65;

    for (let i = 0; i < samples.length; i += step) {
      const s = samples[i];
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      for (const side of [-1, 1]) {
        if (rand() < 0.25) continue;
        const dist = minDist + rand() * spread;
        const x = s.position.x + s.right.x * side * dist;
        const z = s.position.z + s.right.z * side * dist;
        if (isClearOfTrack(track, x, z, track.wallOffset + 9.5)) {
          buildings.push({
            x,
            y: -0.25,
            z,
            yaw: yaw + (rand() > 0.5 ? 0 : Math.PI * 0.5),
            scale: 10 + rand() * 14,
            scaleY: 22 + rand() * 62,
          });
        }
      }
    }

    if (buildings.length > 0) {
      const winTex = createBuildingWindowTexture();
      const bGeo = new THREE.BoxGeometry(1, 1, 1);
      const bMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        map: winTex,
        emissive: 0xffffff,
        emissiveMap: winTex,
        emissiveIntensity: windowGlow,
        roughness: 0.45,
        metalness: 0.35,
      });
      const bMesh = new THREE.InstancedMesh(bGeo, bMat, buildings.length);
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;

      buildings.forEach((b, idx) => {
        const h = b.scaleY ?? 30;
        dummy.position.set(b.x, b.y + h * 0.5, b.z);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(b.scale, h, b.scale * (0.8 + rand() * 0.4));
        dummy.updateMatrix();
        bMesh.setMatrixAt(idx, dummy.matrix);
      });
      bMesh.instanceMatrix.needsUpdate = true;
      group.add(bMesh);
    }
  }

  // --- 4. Palm Trees (coastal) or Pine Trees (circuit) ---
  if (style === 'coastal' || style === 'circuit') {
    const trees: Placement[] = [];
    for (let i = 0; i < samples.length; i += 6) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        if (rand() < 0.38) continue;
        const dist = track.wallOffset + 8.5 + rand() * 34;
        const x = s.position.x + s.right.x * side * dist;
        const z = s.position.z + s.right.z * side * dist;
        if (isClearOfTrack(track, x, z, track.wallOffset + 6.0)) {
          trees.push({
            x,
            y: -0.25,
            z,
            yaw: rand() * Math.PI * 2,
            scale: 0.9 + rand() * 0.65,
          });
        }
      }
    }

    if (trees.length > 0 && style === 'coastal') {
      const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 7.2, 6);
      trunkGeo.translate(0, 3.6, 0);
      const trunkMat = new THREE.MeshStandardMaterial({
        color: 0x8d5b3c,
        roughness: 0.9,
        flatShading: true,
      });

      const frondGeo = new THREE.ConeGeometry(0.95, 4.4, 4);
      frondGeo.scale(1.0, 1.0, 0.25);
      frondGeo.rotateX(Math.PI * 0.42);
      frondGeo.translate(0, 0, 1.9);
      const frondMat = new THREE.MeshStandardMaterial({
        color: 0x16a34a,
        roughness: 0.72,
        flatShading: true,
      });

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
      const fronds = new THREE.InstancedMesh(frondGeo, frondMat, trees.length * 5);
      trunks.castShadow = true;
      fronds.castShadow = true;

      let frondIdx = 0;
      trees.forEach((p, idx) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0.08, p.yaw, 0.05);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);

        const topY = p.y + 7.0 * p.scale;
        for (let f = 0; f < 5; f++) {
          dummy.position.set(p.x, topY, p.z);
          dummy.rotation.set(0.15, p.yaw + (f / 5) * Math.PI * 2, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          fronds.setMatrixAt(frondIdx++, dummy.matrix);
        }
      });

      trunks.instanceMatrix.needsUpdate = true;
      fronds.instanceMatrix.needsUpdate = true;
      group.add(trunks, fronds);
    } else if (trees.length > 0 && style === 'circuit') {
      const trunkGeo = new THREE.CylinderGeometry(0.28, 0.4, 2.4, 6);
      trunkGeo.translate(0, 1.2, 0);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
      const crownGeo = new THREE.ConeGeometry(2.4, 6.8, 7);
      crownGeo.translate(0, 5.4, 0);
      const crownMat = new THREE.MeshStandardMaterial({
        color: 0x15803d,
        roughness: 0.8,
        flatShading: true,
      });

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
      const crowns = new THREE.InstancedMesh(crownGeo, crownMat, trees.length);
      trunks.castShadow = true;
      crowns.castShadow = true;

      trees.forEach((p, idx) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);
        crowns.setMatrixAt(idx, dummy.matrix);
      });
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      group.add(trunks, crowns);
    }
  }

  // --- 5. Canyon Boulders & Cacti (offroad) ---
  if (style === 'offroad') {
    const boulders: Placement[] = [];
    const cacti: Placement[] = [];
    for (let i = 0; i < samples.length; i += 5) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        const dist = track.wallOffset + 8 + rand() * 42;
        const x = s.position.x + s.right.x * side * dist;
        const z = s.position.z + s.right.z * side * dist;
        if (!isClearOfTrack(track, x, z, track.wallOffset + 6.5)) continue;

        if (rand() > 0.45) {
          boulders.push({
            x,
            y: -0.3,
            z,
            yaw: rand() * Math.PI * 2,
            scale: 2.5 + rand() * 8.5,
          });
        } else {
          cacti.push({
            x,
            y: -0.25,
            z,
            yaw: rand() * Math.PI * 2,
            scale: 0.9 + rand() * 0.7,
          });
        }
      }
    }

    if (boulders.length > 0) {
      const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
      const rockMat = new THREE.MeshStandardMaterial({
        color: 0x9a4a2b,
        roughness: 0.95,
        flatShading: true,
      });
      const rocks = new THREE.InstancedMesh(rockGeo, rockMat, boulders.length);
      rocks.castShadow = true;
      rocks.receiveShadow = true;
      boulders.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + p.scale * 0.35, p.z);
        dummy.rotation.set(p.yaw * 0.2, p.yaw, 0);
        dummy.scale.set(p.scale * 1.2, p.scale * 0.95, p.scale);
        dummy.updateMatrix();
        rocks.setMatrixAt(idx, dummy.matrix);
      });
      rocks.instanceMatrix.needsUpdate = true;
      group.add(rocks);
    }

    if (cacti.length > 0) {
      const stemGeo = new THREE.CylinderGeometry(0.32, 0.38, 4.2, 6);
      stemGeo.translate(0, 2.1, 0);
      const cactusMat = new THREE.MeshStandardMaterial({
        color: 0x3f7d3a,
        roughness: 0.85,
        flatShading: true,
      });
      const stems = new THREE.InstancedMesh(stemGeo, cactusMat, cacti.length);
      stems.castShadow = true;
      cacti.forEach((p, idx) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        stems.setMatrixAt(idx, dummy.matrix);
      });
      stems.instanceMatrix.needsUpdate = true;
      group.add(stems);
    }
  }

  // --- 6. Trackside Billboards (all styles) ---
  const boardPalette =
    style === 'highway'
      ? [0x15803d, 0x166534, 0x0284c7]
      : style === 'city'
        ? [0x06b6d4, 0xec4899, 0x8b5cf6, 0xf59e0b]
        : [0x06b6d4, 0xf97316, 0xeab308, 0xec4899, 0x22c55e];

  const boardPlacements: Placement[] = [];
  for (let i = 6; i < samples.length; i += 32) {
    const s = samples[i];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    const side = i % 64 === 6 ? 1 : -1;
    const dist = track.wallOffset + 3.6;
    const x = s.position.x + s.right.x * side * dist;
    const z = s.position.z + s.right.z * side * dist;
    if (isClearOfTrack(track, x, z, track.wallOffset + 2.5)) {
      boardPlacements.push({
        x,
        y: s.position.y,
        z,
        yaw: yaw + (side > 0 ? -Math.PI * 0.42 : Math.PI * 0.42),
        scale: 1,
        colorHex: boardPalette[Math.floor(rand() * boardPalette.length)],
      });
    }
  }

  if (boardPlacements.length > 0) {
    const frameGeo = new THREE.BoxGeometry(5.6, 2.3, 0.28);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.55,
      metalness: 0.35,
    });
    const panelGeo = new THREE.BoxGeometry(5.2, 1.9, 0.32);
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: style === 'city' ? 0x222222 : 0x000000,
      emissiveIntensity: style === 'city' ? windowGlow * 0.6 : 0,
      roughness: 0.4,
      metalness: 0.1,
    });

    const frames = new THREE.InstancedMesh(frameGeo, frameMat, boardPlacements.length);
    const panels = new THREE.InstancedMesh(panelGeo, panelMat, boardPlacements.length);
    frames.castShadow = true;

    const color = new THREE.Color();
    boardPlacements.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 1.75, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      frames.setMatrixAt(idx, dummy.matrix);
      panels.setMatrixAt(idx, dummy.matrix);
      color.setHex(p.colorHex ?? 0x06b6d4);
      panels.setColorAt(idx, color);
    });

    frames.instanceMatrix.needsUpdate = true;
    panels.instanceMatrix.needsUpdate = true;
    if (panels.instanceColor) panels.instanceColor.needsUpdate = true;
    group.add(frames, panels);
  }

  // --- 7. Grandstands near start straight (coastal & circuit) ---
  if (style === 'coastal' || style === 'circuit') {
    const standPlacements: Placement[] = [];
    const standIndices = [samples.length - 24, samples.length - 12, 8, 20];
    for (const idx of standIndices) {
      const s = samples[idx];
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      const dist = track.wallOffset + 10.5;
      const x = s.position.x - s.right.x * dist;
      const z = s.position.z - s.right.z * dist;
      if (isClearOfTrack(track, x, z, track.wallOffset + 6.5)) {
        standPlacements.push({ x, y: s.position.y, z, yaw: yaw + Math.PI / 2, scale: 1 });
      }
    }

    if (standPlacements.length > 0) {
      const baseGeo = new THREE.BoxGeometry(12, 3.8, 5.2);
      const baseMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.75 });
      const roofGeo = new THREE.BoxGeometry(12.6, 0.35, 6.2);
      const roofMat = new THREE.MeshStandardMaterial({
        color: style === 'circuit' ? 0xe11d48 : 0xf97316,
        roughness: 0.45,
        metalness: 0.2,
      });

      const bases = new THREE.InstancedMesh(baseGeo, baseMat, standPlacements.length);
      const roofs = new THREE.InstancedMesh(roofGeo, roofMat, standPlacements.length);
      bases.castShadow = true;
      bases.receiveShadow = true;
      roofs.castShadow = true;

      standPlacements.forEach((p, idx) => {
        dummy.position.set(p.x, p.y + 1.9, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        bases.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(p.x, p.y + 5.4, p.z);
        dummy.rotation.set(0.08, p.yaw, 0);
        dummy.updateMatrix();
        roofs.setMatrixAt(idx, dummy.matrix);
      });

      bases.instanceMatrix.needsUpdate = true;
      roofs.instanceMatrix.needsUpdate = true;
      group.add(bases, roofs);
    }
  }

  // --- 8. Outer coastal rocks (coastal only) ---
  if (style === 'coastal') {
    const rockPlacements: Placement[] = [];
    const rockRingRadius = track.boundingRadius + 55;
    for (let i = 0; i < 80; i++) {
      const angle = (i / 80) * Math.PI * 2 + rand() * 0.08;
      const radius = rockRingRadius + rand() * 45;
      const x = track.center.x + Math.cos(angle) * radius;
      const z = track.center.z + Math.sin(angle) * radius;
      if (isClearOfTrack(track, x, z, track.wallOffset + 10)) {
        rockPlacements.push({
          x,
          y: -0.4,
          z,
          yaw: rand() * Math.PI * 2,
          scale: 2.2 + rand() * 4.5,
        });
      }
    }

    if (rockPlacements.length > 0) {
      const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
      const rockMat = new THREE.MeshStandardMaterial({
        color: 0x64748b,
        roughness: 0.92,
        flatShading: true,
      });
      const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockPlacements.length);
      rocks.castShadow = true;
      rocks.receiveShadow = true;

      rockPlacements.forEach((p, idx) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.yaw * 0.3, p.yaw, p.yaw * 0.2);
        dummy.scale.set(p.scale * 1.25, p.scale * 0.72, p.scale);
        dummy.updateMatrix();
        rocks.setMatrixAt(idx, dummy.matrix);
      });

      rocks.instanceMatrix.needsUpdate = true;
      group.add(rocks);
    }
  }

  return group;
}
