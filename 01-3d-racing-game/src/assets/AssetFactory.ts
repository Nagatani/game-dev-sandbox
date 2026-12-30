import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GAME_CONFIG } from '../config';

export interface VehicleRig {
  root: THREE.Group;
  chassis: THREE.Group;
  frontWheelPivots: THREE.Group[];
  wheels: THREE.Object3D[];
  brakeLightMaterial: THREE.MeshStandardMaterial;
}

export interface VehicleVisualOptions {
  bodyColor?: number;
  accentColor?: number;
}

let cachedCarTemplate: THREE.Group | null = null;

/**
 * Preloads the GT sports car .glb model once at startup so createVehicleRig()
 * can synchronously instantiate painted clones for the player and all AI rivals.
 */
export async function preloadVehicleModel(
  url = './models/gt-sports-car.glb'
): Promise<void> {
  if (cachedCarTemplate) return;
  const loader = new GLTFLoader();
  try {
    const gltf = await loader.loadAsync(url);
    cachedCarTemplate = gltf.scene;
  } catch (err) {
    console.warn('[AssetFactory] Failed to load GLB model, falling back to procedural car:', err);
    cachedCarTemplate = null;
  }
}

function buildRigFromGlbTemplate(
  template: THREE.Group,
  bodyColor: number,
  accentColor: number
): VehicleRig {
  const root = template.clone(true);

  let chassis: THREE.Group = root;
  const frontWheelPivots: THREE.Group[] = [];
  const wheels: THREE.Object3D[] = [];
  let brakeLightMaterial: THREE.MeshStandardMaterial | null = null;

  const paintMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    metalness: 0.62,
    roughness: 0.22,
    envMapIntensity: 1.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.3,
    roughness: 0.3,
  });

  root.traverse((obj) => {
    if (obj.name === 'Chassis' && obj instanceof THREE.Group) {
      chassis = obj;
    } else if (
      (obj.name === 'FrontPivot_FL' || obj.name === 'FrontPivot_FR') &&
      obj instanceof THREE.Group
    ) {
      frontWheelPivots.push(obj);
    } else if (
      obj.name === 'Wheel_FL' ||
      obj.name === 'Wheel_FR' ||
      obj.name === 'Wheel_RL' ||
      obj.name === 'Wheel_RR'
    ) {
      wheels.push(obj);
    }

    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;

      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (mat.name === 'CarPaint') {
          obj.material = paintMat;
        } else if (mat.name === 'CarAccent') {
          obj.material = accentMat;
        } else if (mat.name === 'BrakeLight') {
          const clonedBrake = mat.clone();
          obj.material = clonedBrake;
          brakeLightMaterial = clonedBrake;
        } else if (mat.name === 'CarGlass' || mat.name === 'CarChrome' || mat.name === 'AlloyRim') {
          const cloned = mat.clone();
          cloned.envMapIntensity = 1.4;
          obj.material = cloned;
        }
      }
    }
  });

  if (!brakeLightMaterial) {
    brakeLightMaterial = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xff1e27,
      emissiveIntensity: 0.4,
    });
  }

  return {
    root,
    chassis,
    frontWheelPivots,
    wheels,
    brakeLightMaterial,
  };
}

/**
 * Creates a VehicleRig from the preloaded GT sports car .glb model
 * (falling back to lightweight procedural primitives if the .glb is unavailable).
 */
export function createVehicleRig(options: VehicleVisualOptions = {}): VehicleRig {
  const bodyColor = options.bodyColor ?? 0xe11d48;
  const accentColor = options.accentColor ?? 0xf8fafc;

  if (cachedCarTemplate) {
    return buildRigFromGlbTemplate(cachedCarTemplate, bodyColor, accentColor);
  }

  return createFallbackProceduralRig(bodyColor, accentColor);
}

function createFallbackProceduralRig(bodyColor: number, accentColor: number): VehicleRig {
  const wheelRadius = GAME_CONFIG.vehicle.wheelRadius;
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    metalness: 0.45,
    roughness: 0.3,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.2,
    roughness: 0.4,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.75,
    roughness: 0.15,
  });

  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.56, 4.35), bodyMat);
  mainBody.position.set(0, 0.58, 0);
  mainBody.castShadow = true;
  chassis.add(mainBody);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 4.25), accentMat);
  stripe.position.set(0, 0.875, -0.05);
  chassis.add(stripe);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.52, 1.85), cabinMat);
  cabin.position.set(0, 1.1, 0.15);
  cabin.castShadow = true;
  chassis.add(cabin);

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 0.35,
  });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16, 0.08), brakeLightMaterial);
  tail.position.set(0, 0.68, 2.18);
  chassis.add(tail);

  const wheelGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.34, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  const frontWheelPivots: THREE.Group[] = [];
  const wheels: THREE.Object3D[] = [];

  for (const [x, y, z] of [[-1.08, wheelRadius, -1.35], [1.08, wheelRadius, -1.35]] as [number, number, number][]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const wheel = new THREE.Mesh(wheelGeo, tireMat);
    wheel.castShadow = true;
    pivot.add(wheel);
    root.add(pivot);
    frontWheelPivots.push(pivot);
    wheels.push(wheel);
  }

  for (const [x, y, z] of [[-1.1, wheelRadius, 1.35], [1.1, wheelRadius, 1.35]] as [number, number, number][]) {
    const wheel = new THREE.Mesh(wheelGeo, tireMat);
    wheel.position.set(x, y, z);
    wheel.castShadow = true;
    root.add(wheel);
    wheels.push(wheel);
  }

  return { root, chassis, frontWheelPivots, wheels, brakeLightMaterial };
}
