import * as THREE from 'three';
import './style.css';

// --- Scene & Renderer ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x87ceeb, 60, 220);

const camera = new THREE.PerspectiveCamera(
  65,
  window.innerWidth / window.innerHeight,
  0.1,
  500
);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

// --- Lights ---
const ambientLight = new THREE.HemisphereLight(0xffffff, 0x3a5f0b, 0.75);
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xffffff, 1.4);
sunLight.position.set(30, 60, 30);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 200;
const shadowBounds = 80;
sunLight.shadow.camera.left = -shadowBounds;
sunLight.shadow.camera.right = shadowBounds;
sunLight.shadow.camera.top = shadowBounds;
sunLight.shadow.camera.bottom = -shadowBounds;
scene.add(sunLight);

// --- Ground & Test Track ---
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400),
  new THREE.MeshStandardMaterial({ color: 0x3b7a2a, roughness: 0.9 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const grid = new THREE.GridHelper(400, 80, 0x26541a, 0x2f6321);
grid.position.y = 0.01;
scene.add(grid);

// Simple straight test road
const road = new THREE.Mesh(
  new THREE.PlaneGeometry(14, 240),
  new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.85 })
);
road.rotation.x = -Math.PI / 2;
road.position.y = 0.02;
road.receiveShadow = true;
scene.add(road);

// Center dashed line
const dashGeo = new THREE.PlaneGeometry(0.3, 4);
const dashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
for (let z = -110; z <= 110; z += 10) {
  const dash = new THREE.Mesh(dashGeo, dashMat);
  dash.rotation.x = -Math.PI / 2;
  dash.position.set(0, 0.03, z);
  scene.add(dash);
}

// --- Player Car (Placeholder) ---
function createCar(): THREE.Group {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 0.7, 4.2),
    new THREE.MeshStandardMaterial({ color: 0xe11d48, metalness: 0.3, roughness: 0.4 })
  );
  body.position.y = 0.65;
  body.castShadow = true;
  group.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.6, 2.0),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.2 })
  );
  cabin.position.set(0, 1.25, -0.2);
  cabin.castShadow = true;
  group.add(cabin);

  const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.32, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  const wheelOffsets: [number, number, number][] = [
    [-1.05, 0.4, 1.3],
    [1.05, 0.4, 1.3],
    [-1.05, 0.4, -1.3],
    [1.05, 0.4, -1.3],
  ];
  for (const [x, y, z] of wheelOffsets) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.position.set(x, y, z);
    wheel.castShadow = true;
    group.add(wheel);
  }

  return group;
}

const car = createCar();
scene.add(car);

// --- Controls & Simple Car Physics ---
const keys = new Set<string>();
window.addEventListener('keydown', (e) => keys.add(e.code));
window.addEventListener('keyup', (e) => keys.delete(e.code));

let speed = 0;
let heading = 0;
const maxSpeed = 42; // m/s (~150 km/h)
const maxReverseSpeed = -12;
const acceleration = 22;
const braking = 34;
const drag = 6;
const turnRate = 2.1;

const speedEl = document.getElementById('speed');
const clock = new THREE.Clock();
const cameraOffset = new THREE.Vector3();
const lookAtTarget = new THREE.Vector3();

function updateCar(dt: number): void {
  const forward = keys.has('KeyW') || keys.has('ArrowUp');
  const backward = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');

  if (forward) {
    speed += acceleration * dt;
  } else if (backward) {
    speed -= (speed > 0 ? braking : acceleration) * dt;
  } else {
    const dragStep = drag * dt;
    if (Math.abs(speed) <= dragStep) {
      speed = 0;
    } else {
      speed -= Math.sign(speed) * dragStep;
    }
  }

  speed = THREE.MathUtils.clamp(speed, maxReverseSpeed, maxSpeed);

  if (Math.abs(speed) > 0.2) {
    const steerDirection = (left ? 1 : 0) - (right ? 1 : 0);
    const reverseFactor = speed >= 0 ? 1 : -1;
    const speedFactor = Math.min(Math.abs(speed) / 8, 1);
    heading += steerDirection * turnRate * speedFactor * reverseFactor * dt;
  }

  car.rotation.y = heading;
  car.position.x -= Math.sin(heading) * speed * dt;
  car.position.z -= Math.cos(heading) * speed * dt;

  if (speedEl) {
    const kmh = Math.round(Math.abs(speed) * 3.6);
    speedEl.textContent = `${kmh} km/h`;
  }
}

function updateCamera(dt: number): void {
  cameraOffset.set(Math.sin(heading) * 9, 4.2, Math.cos(heading) * 9);
  const desiredPos = car.position.clone().add(cameraOffset);
  camera.position.lerp(desiredPos, 1 - Math.exp(-8 * dt));

  lookAtTarget.set(
    car.position.x - Math.sin(heading) * 6,
    car.position.y + 1.2,
    car.position.z - Math.cos(heading) * 6
  );
  camera.lookAt(lookAtTarget);
}

// --- Resize ---
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Loop ---
function animate(): void {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  updateCar(dt);
  updateCamera(dt);
  renderer.render(scene, camera);
}

animate();
