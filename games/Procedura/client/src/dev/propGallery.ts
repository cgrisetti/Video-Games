import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GROUND_LAYER, GroundSurfaces } from '../art/GroundSurfaces';
import { SetPieceName, SetPieces } from '../scene/SetPieces';
import { ENEMY_MODEL_HEIGHT, EnemyModels, EnemyPose, EnemyRig } from '../three/EnemyModels';
import { EnemyType } from '../../../shared/protocol';
import { PROP_MODEL_FILES, PropModelName, PropModels, ownMaterials, tintPaleCloth } from '../three/PropModels';

/**
 * Developer page: every set-piece laid out on painted ground under the game's lighting,
 * so props can be checked and tuned without playing a match. Open /prop-gallery.html.
 */
const params = new URLSearchParams(location.search);
const SPACING = params.has('models') ? 16 : 11;
const PER_ROW = 6;
const NAMES: SetPieceName[] = [
  'market_stall', 'stall_wreck', 'statue', 'statue_plinth', 'statue_fallen', 'warning_sign', 'brazier',
  'alchemy_vat', 'deadfall_log', 'crate_stack', 'glowcap_brush', 'barricade', 'ice_spire',
  'flame_wall', 'hollow_oak', 'sarcophagus', 'toll_booth', 'grand_statue', 'moonwell',
  'iron_barrow', 'rift_crown', 'war_totem', 'crypt_obelisk', 'cult_arch', 'shrine_healing',
  'shrine_drum', 'shrine_vent', 'shrine_briar', 'shrine_obelisk',
];


const only = params.get('piece') as SetPieceName | null;
const row = params.get('row');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0913);
scene.add(new THREE.HemisphereLight(0xb4c2ea, 0x241a36, 0.72));
const key = new THREE.DirectionalLight(0xffdfae, 1.7);
key.position.set(18, 30, 14);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -45;
key.shadow.camera.right = 45;
key.shadow.camera.top = 45;
key.shadow.camera.bottom = -45;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.035;
scene.add(key);
const rim = new THREE.DirectionalLight(0x8fb2ff, 0.55);
rim.position.set(-16, 22, -26);
scene.add(rim);

// Painted cobble floor (same material as the game's ground)
const size = 120;
const groundGeo = new THREE.PlaneGeometry(size, size, 8, 8);
groundGeo.rotateX(-Math.PI / 2);
const count = groundGeo.attributes.position.count;
const colors = new Float32Array(count * 3).fill(0.9);
const layerW = new Float32Array(count * 4);
for (let i = 0; i < count; i++) layerW[i * 4 + GROUND_LAYER.cobble] = 1;
groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
groundGeo.setAttribute('aLayerW', new THREE.BufferAttribute(layerW, 4));
groundGeo.setAttribute('aPathW', new THREE.BufferAttribute(new Float32Array(count), 1));
const ground = new THREE.Mesh(groundGeo, GroundSurfaces.getMaterial());
ground.receiveShadow = true;
scene.add(ground);

// A hero-sized post beside each prop for scale (heroes stand about 2.4 units tall)
const postGeo = new THREE.CapsuleGeometry(0.45, 1.5, 4, 10);
const postMat = new THREE.MeshStandardMaterial({ color: 0xc94f3d, roughness: 0.7 });

// ?models=1 shows the Meshy prop models instead (missing files show as an empty spot)
const modelNames = Object.keys(PROP_MODEL_FILES) as PropModelName[];
// ?model=<name> shows one Meshy model up close
const oneModel = params.get('model') as PropModelName | null;
const showModels = params.has('models') || oneModel !== null;
const list: string[] = oneModel ? [oneModel] : showModels ? modelNames : only ? [only] : NAMES;
list.forEach((name, i) => {
  const piece = showModels ? { group: new THREE.Group() } : SetPieces.create(name as SetPieceName);
  if (showModels) {
    PropModels.swapInto(piece.group, name as PropModelName, {}, [], (model) => {
      if (name === 'banner_turret') {
        for (const mat of ownMaterials(model)) tintPaleCloth(mat, params.get('team') === 'blue' ? 0x2b7ce9 : 0xd93829, Number(params.get('miny') ?? 2.5));
      }
    });
  }
  const x = ((i % PER_ROW) - (Math.min(PER_ROW, list.length) - 1) / 2) * SPACING;
  const z = (Math.floor(i / PER_ROW) - (Math.ceil(list.length / PER_ROW) - 1) / 2) * SPACING;
  piece.group.position.set(x, 0, z);
  scene.add(piece.group);
  const post = new THREE.Mesh(postGeo, postMat);
  post.position.set(x + 4.2, 1.2, z + 2.5);
  post.castShadow = true;
  scene.add(post);
});

// ?enemies=1 lines up the rigged enemies. Pose them with &move=stand|walk|run &windup=0..1
// &strike=0..1 &flinch=0..1 &stunned=1, or live from the console through window.__pose.
const showEnemies = params.has('enemies');
const rigs: { rig: EnemyRig; ranged: boolean }[] = [];
const pose: EnemyPose = {
  move: (params.get('move') as EnemyPose['move']) ?? 'stand',
  windup: Number(params.get('windup') ?? 0),
  strike: Number(params.get('strike') ?? 0),
  flinch: Number(params.get('flinch') ?? 0),
  stunned: params.has('stunned'),
  ranged: false,
};
(window as unknown as { __pose: EnemyPose }).__pose = pose;
if (showEnemies) {
  for (const obj of [...scene.children]) {
    if (obj !== ground && !(obj as THREE.Light).isLight) scene.remove(obj);
  }
  // &kind=orc shows just that one, up close
  const oneKind = params.get('kind') as EnemyType | null;
  const kinds = oneKind ? [oneKind] : (Object.keys(ENEMY_MODEL_HEIGHT) as EnemyType[]);
  kinds.forEach((kind, i) => {
    EnemyModels.createRig(kind, 1, (rig) => {
      if (!rig) return;
      rig.root.position.set(oneKind ? 0 : (i - 3) * 3.6, 0, 0);
      rig.root.rotation.y = Number(params.get('turn') ?? 0.5);
      scene.add(rig.root);
      rigs.push({ rig, ranged: kind.endsWith('archer') || kind === 'cultist' });
    });
  });
}

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 400);
const controls = new OrbitControls(camera, renderer.domElement);
if (showEnemies) {
  if (params.has('kind')) camera.position.set(0, 3.2, 6.5);
  else camera.position.set(0, 7, 24);
  controls.target.set(0, 1.6, 0);
} else if (oneModel) {
  const far = Number(params.get('far') ?? 1);
  camera.position.set(0, 7 * far, 11 * far);
  controls.target.set(0, 1.6 * far, 0);
} else if (only) {
  camera.position.set(0, 9, 12);
  controls.target.set(0, 1.4, 0);
} else if (row !== null) {
  const z = (Number(row) - (Math.ceil(list.length / PER_ROW) - 1) / 2) * SPACING;
  camera.position.set(0, 22, z + 24);
  controls.target.set(0, 1, z);
} else {
  camera.position.set(0, 52, 44);
  controls.target.set(0, 0, 0);
}
controls.update();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.1, clock.getDelta());
  for (const r of rigs) r.rig.update(dt, { ...pose, ranged: r.ranged });
  controls.update();
  renderer.render(scene, camera);
});
