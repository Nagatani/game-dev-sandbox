import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Minimal FileReader polyfill for Node.js so GLTFExporter binary mode works cleanly
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        this.onloadend?.();
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = `data:application/octet-stream;base64,${Buffer.from(buf).toString('base64')}`;
        this.onloadend?.();
      });
    }
  };
}

function normalizeForMerge(geo) {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  // Drop UV attributes if inconsistent across primitives so mergeGeometries never fails
  if (nonIndexed.getAttribute('uv')) {
    nonIndexed.deleteAttribute('uv');
  }
  return nonIndexed;
}

function mergeGroup(geometries) {
  const normalized = geometries.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge geometries');
  }
  return merged;
}

function transformGeo(geo, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.compose(new THREE.Vector3(tx, ty, tz), q, new THREE.Vector3(sx, sy, sz));
  geo.applyMatrix4(m);
  return geo;
}

/**
 * Creates a sculpted GT sports car side profile extruded along X (width) with smooth bevels.
 * Local coordinates: -Z = front, +Z = rear, +Y = up, +X = right.
 */
function createMainBodyShell() {
  // Shape in (z, y) plane; after rotating +90deg around Y, shape X maps to -Z, so we map shapeX = -z
  // Specifically: rotateY(-Math.PI/2) maps (x, y, z) -> (-z, y, x).
  // So shape.x = worldZ, shape.y = worldY, extrude along +Z -> becomes -X.
  const shape = new THREE.Shape();
  shape.moveTo(-2.22, 0.26); // Front lower chin
  shape.lineTo(-2.26, 0.42); // Front bumper nose
  shape.quadraticCurveTo(-2.12, 0.62, -1.55, 0.68); // Low sculpted hood
  shape.lineTo(-0.82, 0.76); // Base of windshield
  shape.quadraticCurveTo(-0.35, 1.14, 0.08, 1.16); // Aerodynamic windshield & roof peak
  shape.quadraticCurveTo(0.65, 1.15, 1.28, 0.88); // Fastback rear glass slope
  shape.lineTo(2.05, 0.85); // Rear deck & subtle ducktail
  shape.lineTo(2.18, 0.74); // Rear fascia top
  shape.lineTo(2.14, 0.34); // Rear bumper bottom
  shape.lineTo(1.75, 0.26); // Diffuser cut
  shape.lineTo(-1.75, 0.24); // Flat aero underfloor
  shape.closePath();

  const width = 1.66;
  const extrude = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.08,
    bevelSegments: 4,
    curveSegments: 16,
  });

  // Center extrusion depth around 0, then rotate so shapeX -> worldZ and depth -> worldX
  extrude.translate(0, 0, -width * 0.5);
  extrude.rotateY(-Math.PI / 2);
  return extrude;
}

function createCanopyGlass() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.78, 0.76);
  shape.quadraticCurveTo(-0.34, 1.12, 0.08, 1.14);
  shape.quadraticCurveTo(0.64, 1.13, 1.24, 0.87);
  shape.lineTo(1.18, 0.76);
  shape.closePath();

  const width = 1.34;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 14,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  // Slight scale up in Y/X so glass sits cleanly proud of the cockpit recess
  return transformGeo(geo, 0, 0.025, 0, 0, 0, 0, 1.02, 1.01, 0.99);
}

function createWheelMesh(tireMat, rimMat, brakeMat, caliperMat, isLeft) {
  const wheelGroup = new THREE.Group();
  const radius = 0.38;
  const halfW = 0.17;

  // Sculpted tire profile via LatheGeometry (axis Y -> rotateZ 90deg -> axis X)
  const pts = [
    new THREE.Vector2(radius * 0.62, -halfW),
    new THREE.Vector2(radius * 0.94, -halfW),
    new THREE.Vector2(radius, -halfW * 0.72),
    new THREE.Vector2(radius, halfW * 0.72),
    new THREE.Vector2(radius * 0.94, halfW),
    new THREE.Vector2(radius * 0.62, halfW),
  ];
  const tireGeo = new THREE.LatheGeometry(pts, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  wheelGroup.add(tire);

  // Outer alloy rim barrel + 5 twin-spokes (merged into 1 rim mesh per wheel)
  const rimParts = [];
  const barrel = new THREE.CylinderGeometry(radius * 0.64, radius * 0.64, halfW * 1.85, 20);
  barrel.rotateZ(Math.PI / 2);
  rimParts.push(barrel);

  const faceSign = isLeft ? -1 : 1;
  const hub = new THREE.CylinderGeometry(0.08, 0.08, 0.08, 12);
  hub.rotateZ(Math.PI / 2);
  transformGeo(hub, faceSign * (halfW * 0.78), 0, 0);
  rimParts.push(hub);

  // 5 Y-spokes
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    for (const spread of [-0.14, 0.14]) {
      const ang = a + spread;
      const spoke = new THREE.BoxGeometry(0.04, radius * 0.56, 0.045);
      const rMid = radius * 0.34;
      transformGeo(
        spoke,
        faceSign * (halfW * 0.8),
        Math.cos(ang) * rMid,
        Math.sin(ang) * rMid,
        ang,
        0,
        0
      );
      rimParts.push(spoke);
    }
  }
  const rimMesh = new THREE.Mesh(mergeGroup(rimParts), rimMat);
  wheelGroup.add(rimMesh);

  // Brake rotor disc + red caliper
  const discGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, 0.05, 16);
  discGeo.rotateZ(Math.PI / 2);
  transformGeo(discGeo, faceSign * 0.04, 0, 0);
  wheelGroup.add(new THREE.Mesh(discGeo, brakeMat));

  const caliperGeo = new THREE.BoxGeometry(0.09, 0.16, 0.11);
  transformGeo(caliperGeo, faceSign * 0.06, 0.08, -0.14);
  wheelGroup.add(new THREE.Mesh(caliperGeo, caliperMat));

  return wheelGroup;
}

function buildGTSportsCarScene() {
  const root = new THREE.Group();
  root.name = 'GTSportsCarRoot';

  const chassis = new THREE.Group();
  chassis.name = 'Chassis';
  root.add(chassis);

  // Materials (named so AssetFactory can recolor paint & control brake lights per car)
  const paintMat = new THREE.MeshStandardMaterial({
    name: 'CarPaint',
    color: 0xe11d48,
    metalness: 0.62,
    roughness: 0.22,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    name: 'CarAccent',
    color: 0xf8fafc,
    metalness: 0.3,
    roughness: 0.3,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    name: 'CarGlass',
    color: 0x0b1324,
    metalness: 0.9,
    roughness: 0.08,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    name: 'CarCarbon',
    color: 0x161b22,
    metalness: 0.35,
    roughness: 0.55,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    name: 'CarChrome',
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.14,
  });
  const headLightMat = new THREE.MeshStandardMaterial({
    name: 'HeadLight',
    color: 0xffffff,
    emissive: 0xfff3d1,
    emissiveIntensity: 1.6,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    name: 'BrakeLight',
    color: 0x7f1d1d,
    emissive: 0xff1e27,
    emissiveIntensity: 0.45,
  });

  // 1. Sculpted Paint Body Parts (merged into 1 draw call)
  const paintParts = [createMainBodyShell()];

  // Wide front & rear fender haunches
  const fenderOffsets = [
    [-0.9, 0.52, -1.35, 0.32, 0.42, 1.08],
    [0.9, 0.52, -1.35, 0.32, 0.42, 1.08],
    [-0.94, 0.58, 1.32, 0.36, 0.48, 1.24],
    [0.94, 0.58, 1.32, 0.36, 0.48, 1.24],
  ];
  for (const [x, y, z, w, h, l] of fenderOffsets) {
    paintParts.push(transformGeo(new THREE.BoxGeometry(w, h, l), x, y, z));
  }

  // Aero side mirrors
  for (const side of [-1, 1]) {
    paintParts.push(
      transformGeo(new THREE.BoxGeometry(0.24, 0.1, 0.18), side * 1.02, 0.88, -0.58, 0, side * -0.2, 0)
    );
  }

  // GT wing endplates (painted)
  for (const side of [-1, 1]) {
    paintParts.push(
      transformGeo(new THREE.BoxGeometry(0.05, 0.28, 0.48), side * 1.04, 1.24, 1.92, 0.12, 0, 0)
    );
  }

  const paintMesh = new THREE.Mesh(mergeGroup(paintParts), paintMat);
  paintMesh.name = 'BodyPaint';
  paintMesh.castShadow = true;
  paintMesh.receiveShadow = true;
  chassis.add(paintMesh);

  // 2. Racing Accent Stripe (merged into 1 draw call)
  const accentParts = [
    transformGeo(new THREE.BoxGeometry(0.34, 0.03, 1.25), 0, 0.72, -1.52, 0.08, 0, 0),
    transformGeo(new THREE.BoxGeometry(0.34, 0.03, 0.82), 0, 1.22, 0.12),
    transformGeo(new THREE.BoxGeometry(0.34, 0.03, 0.78), 0, 0.94, 1.66, -0.05, 0, 0),
  ];
  const accentMesh = new THREE.Mesh(mergeGroup(accentParts), accentMat);
  accentMesh.name = 'BodyAccent';
  chassis.add(accentMesh);

  // 3. Canopy Glass
  const glassMesh = new THREE.Mesh(createCanopyGlass(), glassMat);
  glassMesh.name = 'CanopyGlass';
  chassis.add(glassMesh);

  // 4. Carbon Aero Trim: front splitter, grille, side skirts, rear diffuser + fins, GT wing blade
  const carbonParts = [
    // Front splitter lip
    transformGeo(new THREE.BoxGeometry(2.08, 0.08, 0.46), 0, 0.22, -2.14),
    // Front intake grille
    transformGeo(new THREE.BoxGeometry(1.42, 0.24, 0.12), 0, 0.36, -2.28),
    // Hood vent scoop
    transformGeo(new THREE.BoxGeometry(0.68, 0.05, 0.42), 0, 0.71, -1.35, 0.08, 0, 0),
    // Left & right side skirts
    transformGeo(new THREE.BoxGeometry(0.16, 0.12, 2.05), -1.02, 0.24, 0),
    transformGeo(new THREE.BoxGeometry(0.16, 0.12, 2.05), 1.02, 0.24, 0),
    // Rear diffuser block
    transformGeo(new THREE.BoxGeometry(1.88, 0.24, 0.36), 0, 0.28, 2.08),
    // GT wing main blade & swan-neck struts
    transformGeo(new THREE.BoxGeometry(2.08, 0.07, 0.38), 0, 1.24, 1.92, 0.12, 0, 0),
    transformGeo(new THREE.BoxGeometry(0.08, 0.42, 0.24), -0.58, 1.02, 1.9),
    transformGeo(new THREE.BoxGeometry(0.08, 0.42, 0.24), 0.58, 1.02, 1.9),
    // Mirror stalks
    transformGeo(new THREE.BoxGeometry(0.14, 0.05, 0.06), -0.9, 0.85, -0.58),
    transformGeo(new THREE.BoxGeometry(0.14, 0.05, 0.06), 0.9, 0.85, -0.58),
  ];
  // Diffuser vertical fins
  for (const fx of [-0.55, -0.18, 0.18, 0.55]) {
    carbonParts.push(transformGeo(new THREE.BoxGeometry(0.04, 0.22, 0.42), fx, 0.26, 2.12));
  }
  // Dark wheel well arches
  for (const [wx, wz] of [[-0.92, -1.35], [0.92, -1.35], [-0.95, 1.32], [0.95, 1.32]]) {
    const well = new THREE.CylinderGeometry(0.45, 0.45, 0.38, 16);
    well.rotateZ(Math.PI / 2);
    carbonParts.push(transformGeo(well, wx, 0.4, wz));
  }

  const carbonMesh = new THREE.Mesh(mergeGroup(carbonParts), carbonMat);
  carbonMesh.name = 'AeroCarbon';
  carbonMesh.castShadow = true;
  chassis.add(carbonMesh);

  // 5. Quad Chrome Exhaust Tips
  const chromeParts = [];
  for (const ex of [-0.46, -0.32, 0.32, 0.46]) {
    const pipe = new THREE.CylinderGeometry(0.055, 0.055, 0.22, 12);
    pipe.rotateX(Math.PI / 2);
    chromeParts.push(transformGeo(pipe, ex, 0.3, 2.22));
  }
  const chromeMesh = new THREE.Mesh(mergeGroup(chromeParts), chromeMat);
  chromeMesh.name = 'ChromeExhaust';
  chassis.add(chromeMesh);

  // 6. Sharp Angled LED Headlights
  const headParts = [];
  for (const side of [-1, 1]) {
    headParts.push(
      transformGeo(
        new THREE.BoxGeometry(0.42, 0.11, 0.18),
        side * 0.68,
        0.56,
        -2.22,
        0.1,
        side * -0.22,
        side * 0.12
      )
    );
  }
  const headMesh = new THREE.Mesh(mergeGroup(headParts), headLightMat);
  headMesh.name = 'HeadLights';
  chassis.add(headMesh);

  // 7. Full-width Modern LED Tail Light Bar + Side Pods
  const tailParts = [
    transformGeo(new THREE.BoxGeometry(1.76, 0.065, 0.08), 0, 0.72, 2.24),
    transformGeo(new THREE.BoxGeometry(0.42, 0.14, 0.09), -0.68, 0.7, 2.24),
    transformGeo(new THREE.BoxGeometry(0.42, 0.14, 0.09), 0.68, 0.7, 2.24),
  ];
  const tailMesh = new THREE.Mesh(mergeGroup(tailParts), brakeLightMat);
  tailMesh.name = 'BrakeLights';
  chassis.add(tailMesh);

  // 8. 4 Independent Wheels (Front Left/Right inside steer pivots)
  const tireMat = new THREE.MeshStandardMaterial({
    name: 'TireRubber',
    color: 0x111827,
    roughness: 0.9,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    name: 'AlloyRim',
    color: 0xe2e8f0,
    metalness: 0.85,
    roughness: 0.2,
  });
  const brakeDiscMat = new THREE.MeshStandardMaterial({
    name: 'BrakeDisc',
    color: 0x94a3b8,
    metalness: 0.8,
    roughness: 0.35,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    name: 'BrakeCaliper',
    color: 0xdc2626,
    metalness: 0.4,
    roughness: 0.4,
  });

  const wheelRadius = 0.38;
  const wheelSpecs = [
    { name: 'Wheel_FL', pivotName: 'FrontPivot_FL', x: -1.04, z: -1.35, isLeft: true, isFront: true },
    { name: 'Wheel_FR', pivotName: 'FrontPivot_FR', x: 1.04, z: -1.35, isLeft: false, isFront: true },
    { name: 'Wheel_RL', pivotName: null, x: -1.07, z: 1.32, isLeft: true, isFront: false },
    { name: 'Wheel_RR', pivotName: null, x: 1.07, z: 1.32, isLeft: false, isFront: false },
  ];

  for (const spec of wheelSpecs) {
    const wheel = createWheelMesh(tireMat, rimMat, brakeDiscMat, caliperMat, spec.isLeft);
    wheel.name = spec.name;
    if (spec.isFront && spec.pivotName) {
      const pivot = new THREE.Group();
      pivot.name = spec.pivotName;
      pivot.position.set(spec.x, wheelRadius, spec.z);
      pivot.add(wheel);
      root.add(pivot);
    } else {
      wheel.position.set(spec.x, wheelRadius, spec.z);
      root.add(wheel);
    }
  }

  return root;
}

async function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.resolve(__dirname, '../public/models');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'gt-sports-car.glb');

  const scene = new THREE.Scene();
  scene.add(buildGTSportsCarScene());

  const exporter = new GLTFExporter();
  const glb = await exporter.parseAsync(scene, { binary: true });
  const buffer = Buffer.from(glb);
  fs.writeFileSync(outPath, buffer);

  console.log(`Generated ${outPath} (${(buffer.byteLength / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
