import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  BEDPANIA_TARGET_HEIGHT,
  GARRIK_TARGET_HEIGHT,
  LYRA_TARGET_HEIGHT,
  BedpaniaInstanceBundle,
  applyBedpaniaMaterialFiltering,
  detectBedpaniaAnimationMode,
  resolveHumanoidBones,
} from '../AssetManager';
import { BEDPANIA_NAMEPLATE_Y, BedpaniaRig } from '../BedpaniaRig';
import {
  BedpaniaAnimationController,
  BedpaniaSyncInput,
} from '../BedpaniaAnimationController';
import { getHeroNameplateY } from '../../entities/HeroMesh';
import { HERO_ROSTER, PlayerState } from '../../../../shared/protocol';

function createMockBedpaniaBundle(): BedpaniaInstanceBundle {
  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  const clonedScene = new THREE.Group();

  const colorTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const normalTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  const roughTex = new THREE.DataTexture(new Uint8Array([128, 200, 30, 255]), 1, 1);

  const bakedMat = new THREE.MeshStandardMaterial({
    name: 'BakedMaterial',
    map: colorTex,
    normalMap: normalTex,
    roughnessMap: roughTex,
    metalnessMap: roughTex,
    roughness: 1.0,
    metalness: 1.0,
  });

  // Raw dimensions matching bedpania.glb: width 1.4266, height 1.50, depth 0.6522, min.y = 0
  const bodyGeo = new THREE.BoxGeometry(1.4266, 1.5, 0.6522);
  bodyGeo.translate(0, 0.75, 0);
  const bodyMesh = new THREE.Mesh(bodyGeo, bakedMat);
  bodyMesh.name = 'output_unwrapped';
  clonedScene.add(bodyMesh);

  const makeBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };

  const hips = makeBone('mixamorig:Hips', clonedScene, 0, 0.6877, -0.0472);
  const spine = makeBone('mixamorig:Spine', hips, 0, 0.1146, 0);
  const spine1 = makeBone('mixamorig:Spine1', spine, 0, 0.1169, 0);
  const spine2 = makeBone('mixamorig:Spine2', spine1, 0, 0.1243, 0);
  const neck = makeBone('mixamorig:Neck', spine2, 0, 0.0865, 0);
  const head = makeBone('mixamorig:Head', neck, 0, 0.0946, 0);
  const headTopEnd = makeBone('mixamorig:HeadTop_End', head, 0, 0.2939, 0);
  const headfront = new THREE.Object3D();
  headfront.name = 'headfront';
  headfront.position.set(0.0041, 0.0337, 0.2029);
  head.add(headfront);

  const lShoulder = makeBone('mixamorig:LeftShoulder', spine2, 0.0568, 0.0147, 0.0075);
  const lArm = makeBone('mixamorig:LeftArm', lShoulder, 0.18, 0, 0);
  const lForeArm = makeBone('mixamorig:LeftForeArm', lArm, 0.159, -0.149, -0.006);
  makeBone('mixamorig:LeftHand', lForeArm, 0.174, -0.116, 0.06);

  const rShoulder = makeBone('mixamorig:RightShoulder', spine2, -0.0568, 0.0147, 0.0075);
  const rArm = makeBone('mixamorig:RightArm', rShoulder, -0.18, 0, 0);
  const rForeArm = makeBone('mixamorig:RightForeArm', rArm, -0.159, -0.149, -0.006);
  makeBone('mixamorig:RightHand', rForeArm, -0.174, -0.116, 0.06);

  const lUpLeg = makeBone('mixamorig:LeftUpLeg', hips, 0.132, -0.071, 0.066);
  const lLeg = makeBone('mixamorig:LeftLeg', lUpLeg, 0, -0.285, 0);
  makeBone('mixamorig:LeftFoot', lLeg, 0, -0.235, 0);

  const rUpLeg = makeBone('mixamorig:RightUpLeg', hips, -0.073, -0.121, 0.005);
  const rLeg = makeBone('mixamorig:RightLeg', rUpLeg, 0, -0.222, 0);
  makeBone('mixamorig:RightFoot', rLeg, 0, -0.255, 0);

  const { materials, tonicHandles } = applyBedpaniaMaterialFiltering(clonedScene);
  const { bones, allBones } = resolveHumanoidBones(clonedScene);

  clonedScene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(clonedScene);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const scaleFactor = BEDPANIA_TARGET_HEIGHT / rawSize.y;
  clonedScene.scale.setScalar(scaleFactor);
  clonedScene.position.set(
    -rawCenter.x * scaleFactor,
    -rawBox.min.y * scaleFactor,
    -rawCenter.z * scaleFactor
  );

  modelRoot.add(clonedScene);
  root.add(modelRoot);
  root.updateMatrixWorld(true);

  const normalizedBox = new THREE.Box3().setFromObject(modelRoot);
  const normalizedSize = new THREE.Vector3();
  normalizedBox.getSize(normalizedSize);

  return {
    root,
    modelRoot,
    headTopBone: headTopEnd,
    headFrontNode: headfront,
    animations: [],
    materials,
    tonicHandles,
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: detectBedpaniaAnimationMode([]),
    isRigged: true,
    normalizedHeight: normalizedSize.y,
    scaleFactor,
    boundingBox: normalizedBox,
  };
}

function runTests(): void {
  // Test 1: Disk GLB inspection (hierarchy, 72 joints, +Z forward, grounded min.y = 0, height = 1.50)
  {
    const glbPath = path.resolve(process.cwd(), 'client/public/models/bedpania/bedpania.glb');
    assert.equal(fs.existsSync(glbPath), true, 'AC1: client/public/models/bedpania/bedpania.glb must exist');

    const buf = fs.readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
    const skin = gltf.skins[0];
    const jointNames: string[] = skin.joints.map((idx: number) => gltf.nodes[idx]?.name || '');
    assert.equal(jointNames.length, 72, 'AC1: bedpania.glb must contain 72 SmartRigArmature joints');
    for (const reqBone of ['mixamorig:Hips', 'mixamorig:Spine2', 'mixamorig:HeadTop_End', 'mixamorig:LeftHand', 'mixamorig:RightHand']) {
      assert.ok(jointNames.includes(reqBone), `AC1: bedpania.glb must expose "${reqBone}"`);
    }
    const headFrontNode = gltf.nodes.find((n: { name?: string }) => n.name === 'headfront');
    assert.ok(headFrontNode && headFrontNode.translation[2] > 0.1, 'AC1: bedpania.glb faces +Z');
    const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    assert.ok(Math.abs(posAcc.min[1]) < 0.001, 'AC1: boot soles rest flush at y = 0');
    assert.ok(Math.abs(posAcc.max[1] - posAcc.min[1] - 1.5) < 0.01, 'AC1: raw height is 1.50');
    console.log('PASS Test 1: bedpania.glb disk inspection verified');
  }

  // Test 2: Pure transform scaling, height ratios vs Garrik/Lyra, PBR filtering & nameplate
  {
    const bundle = createMockBedpaniaBundle();
    assert.ok(Math.abs(bundle.normalizedHeight - BEDPANIA_TARGET_HEIGHT) < 0.01);
    assert.ok(Math.abs(bundle.boundingBox.min.y) < 0.001, 'grounded at y = 0');
    assert.ok(bundle.normalizedHeight > GARRIK_TARGET_HEIGHT * 1.4, 'visibly taller than Garrik (1.55)');
    assert.ok(
      bundle.normalizedHeight <= LYRA_TARGET_HEIGHT && bundle.normalizedHeight >= LYRA_TARGET_HEIGHT * 0.9,
      'within human-range height ratio to Lyra (2.45)'
    );
    assert.equal(HERO_ROSTER.bedpania.modelPath, '/models/bedpania/bedpania.glb');
    assert.equal(getHeroNameplateY('bedpania'), BEDPANIA_NAMEPLATE_Y);
    assert.ok(BEDPANIA_NAMEPLATE_Y > bundle.normalizedHeight + 0.5, 'nameplate clears nurse cap cleanly');

    const mat = bundle.materials[0];
    assert.equal(mat.envMapIntensity, 1.18);
    assert.equal(mat.customProgramCacheKey(), 'bedpania-tonic-hiccup-v1');
    for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap]) {
      assert.ok(tex);
      assert.ok(tex!.anisotropy >= 8);
      assert.equal(tex!.minFilter, THREE.LinearMipmapLinearFilter);
      assert.equal(tex!.magFilter, THREE.LinearFilter);
    }
    console.log('PASS Test 2: Height normalization, PBR filtering & nameplate alignment verified');
  }

  // Test 3: Sockets, 11 animation states & procedural Tonic Hiccups hop + bubble burst
  {
    const bundle = createMockBedpaniaBundle();
    const rig = new BedpaniaRig(bundle);
    const ctrl = new BedpaniaAnimationController(bundle, rig);

    const tmp = new THREE.Vector3();
    assert.ok(rig.getCrownWorldPosition(tmp).y > 2.2, 'crownAnchor sits near cap top');
    assert.ok(rig.getHandWorldPosition('right', tmp).y > 0.8, 'rightHandSocket resolves');
    assert.ok(rig.getTorsoWorldPosition(tmp).y > 1.2, 'torsoAnchor resolves');

    const baseInput: BedpaniaSyncInput = {
      animState: 'idle',
      vx: 0,
      vz: 0,
      hp: 175,
      respawnTimer: 0,
      hiccupStacks: 0,
      rootTimer: 0,
      aimAngle: 0,
    };

    for (const st of ['cast_leech', 'cast_poultice', 'cast_bandage', 'cast_bedside', 'cast_ward', 'hit', 'victory'] as const) {
      ctrl.update(0.1, { ...baseInput, animState: st });
      assert.equal(ctrl.getState(), st, `state "${st}" resolves cleanly`);
    }

    // Trigger Tonic Hiccups -> verify vertical hop + bubble burst + shader pulse
    ctrl.update(0.25, { ...baseInput, animState: 'tonic_hiccup', hiccupStacks: 3, rootTimer: 0.6 });
    assert.equal(ctrl.getState(), 'tonic_hiccup');
    assert.ok(bundle.modelRoot.position.y > 0.1, 'procedural Tonic Hiccups vertical hop active');
    assert.ok(rig.getHiccupLevel() > 0.4, 'Tonic Hiccups shader pulse active');
    assert.equal(rig.hiccupBubblePoints.visible, true, 'Tonic Hiccups bubble VFX visible');

    // Return to idle -> hop resets and pulse decays
    for (let i = 0; i < 30; i++) {
      ctrl.update(0.1, baseInput);
    }
    assert.equal(bundle.modelRoot.position.y, 0, 'vertical hop resets cleanly after hiccup');
    assert.ok(rig.getHiccupLevel() < 0.05, 'Tonic Hiccups pulse decays cleanly');
    console.log('PASS Test 3: Sockets, animation states & Tonic Hiccups procedural hop/bubbles verified');
  }

  // Test 4: Remote snapshot sync for multiplayer Bedpania
  {
    const bundle = createMockBedpaniaBundle();
    const rig = new BedpaniaRig(bundle);
    const ctrl = new BedpaniaAnimationController(bundle, rig);
    const remote = {
      id: 'remote-bedpania',
      heroClass: 'bedpania',
      animState: 'tonic_hiccup',
      vx: 0,
      vz: 0,
      hp: 140,
      respawnTimer: 0,
      hiccupStacks: 3,
      rootTimer: 0.5,
      aimAngle: 0.4,
    } as Partial<PlayerState>;
    ctrl.update(0.1, {
      animState: remote.animState!,
      vx: remote.vx!,
      vz: remote.vz!,
      hp: remote.hp!,
      respawnTimer: remote.respawnTimer!,
      hiccupStacks: remote.hiccupStacks,
      rootTimer: remote.rootTimer,
      aimAngle: remote.aimAngle,
    });
    assert.equal(ctrl.getState(), 'tonic_hiccup');
    console.log('PASS Test 4: Remote snapshot sync verified');
  }

  console.log('ALL BEDPANIA RIG TESTS PASSED (4/4)');
}

runTests();
