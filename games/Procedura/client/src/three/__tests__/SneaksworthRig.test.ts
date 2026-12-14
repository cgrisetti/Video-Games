import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  SNEAKSWORTH_TARGET_HEIGHT,
  SneaksworthInstanceBundle,
  enhancePbrTextureQuality,
  resolveHumanoidBones,
} from '../AssetManager';
import { SNEAKSWORTH_NAMEPLATE_Y, SneaksworthRig } from '../SneaksworthRig';
import {
  SneaksworthAnimationController,
  SneaksworthSyncInput,
} from '../SneaksworthAnimationController';
import { getHeroNameplateY } from '../../entities/HeroMesh';
import { HERO_ROSTER } from '../../../../shared/protocol';

function createMockSneaksworthBundle(): SneaksworthInstanceBundle {
  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  const clonedScene = new THREE.Group();

  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const mat = new THREE.MeshStandardMaterial({ map: tex, normalMap: tex, roughnessMap: tex });
  enhancePbrTextureQuality(mat);

  const bodyGeo = new THREE.BoxGeometry(1.3026, 1.6, 0.5226);
  bodyGeo.translate(0, 0.8, 0);
  clonedScene.add(new THREE.Mesh(bodyGeo, mat));

  const makeBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };

  const hips = makeBone('mixamorig:Hips', clonedScene, 0, 0.81, 0.04);
  const spine = makeBone('mixamorig:Spine', hips, 0, 0.12, 0);
  const spine2 = makeBone('mixamorig:Spine2', spine, 0, 0.24, 0);
  const head = makeBone('mixamorig:Head', spine2, 0, 0.22, 0);
  const headTop = makeBone('mixamorig:HeadTop_End', head, 0, 0.32, 0);
  const headfront = new THREE.Object3D();
  headfront.name = 'headfront';
  headfront.position.set(0, 0.01, 0.16);
  head.add(headfront);

  const lArm = makeBone('mixamorig:LeftArm', spine2, 0.22, 0, 0);
  const lFore = makeBone('mixamorig:LeftForeArm', lArm, 0.16, -0.14, 0);
  makeBone('mixamorig:LeftHand', lFore, 0.15, -0.12, 0.05);

  const rArm = makeBone('mixamorig:RightArm', spine2, -0.22, 0, 0);
  const rFore = makeBone('mixamorig:RightForeArm', rArm, -0.16, -0.14, 0);
  makeBone('mixamorig:RightHand', rFore, -0.15, -0.12, 0.05);

  const lUp = makeBone('mixamorig:LeftUpLeg', hips, 0.12, -0.08, 0);
  makeBone('mixamorig:LeftLeg', lUp, 0, -0.35, 0);
  const rUp = makeBone('mixamorig:RightUpLeg', hips, -0.12, -0.08, 0);
  makeBone('mixamorig:RightLeg', rUp, 0, -0.35, 0);

  const { bones, allBones } = resolveHumanoidBones(clonedScene);
  clonedScene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(clonedScene);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const scaleFactor = SNEAKSWORTH_TARGET_HEIGHT / rawSize.y;
  clonedScene.scale.setScalar(scaleFactor);
  clonedScene.position.set(-rawCenter.x * scaleFactor, -rawBox.min.y * scaleFactor, -rawCenter.z * scaleFactor);
  modelRoot.add(clonedScene);
  root.add(modelRoot);
  root.updateMatrixWorld(true);

  const normalizedBox = new THREE.Box3().setFromObject(modelRoot);
  const normalizedSize = new THREE.Vector3();
  normalizedBox.getSize(normalizedSize);

  return {
    root,
    modelRoot,
    headTopBone: headTop,
    headFrontNode: headfront,
    animations: [],
    materials: [mat],
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: 'procedural-rig',
    isRigged: true,
    normalizedHeight: normalizedSize.y,
    scaleFactor,
    boundingBox: normalizedBox,
  };
}

function runTests(): void {
  // Test 1: Disk GLB inspection
  {
    const glbPath = path.resolve(process.cwd(), 'client/public/models/sneaksworth/sneaksworth.glb');
    assert.equal(fs.existsSync(glbPath), true, 'sneaksworth.glb must exist');
    const buf = fs.readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
    const jointNames: string[] = gltf.skins[0].joints.map((i: number) => gltf.nodes[i]?.name || '');
    assert.equal(jointNames.length, 88, 'sneaksworth.glb has 88 joints');
    const headFront = gltf.nodes.find((n: { name?: string }) => n.name === 'headfront');
    assert.ok(headFront && headFront.translation[2] > 0.1, 'sneaksworth.glb faces +Z');
    const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    assert.ok(Math.abs(posAcc.min[1]) < 0.001, 'grounded at y = 0');
    assert.ok(Math.abs(posAcc.max[1] - posAcc.min[1] - 1.6) < 0.01, 'raw height is 1.60');
    console.log('PASS Test 1: sneaksworth.glb disk inspection verified');
  }

  // Test 2: Normalization, PBR filtering & nameplate
  {
    const bundle = createMockSneaksworthBundle();
    assert.ok(Math.abs(bundle.normalizedHeight - SNEAKSWORTH_TARGET_HEIGHT) < 0.01);
    assert.ok(Math.abs(bundle.boundingBox.min.y) < 0.001);
    assert.equal(HERO_ROSTER.sneaksworth.modelPath, '/models/sneaksworth/sneaksworth.glb');
    assert.equal(getHeroNameplateY('sneaksworth'), SNEAKSWORTH_NAMEPLATE_Y);
    assert.ok(bundle.materials[0].map!.anisotropy >= 8);
    console.log('PASS Test 2: Sneaksworth height normalization & PBR verified');
  }

  // Test 3: States, stealth opacity & 40-lb brass boot jingle ring
  {
    const bundle = createMockSneaksworthBundle();
    const rig = new SneaksworthRig(bundle);
    const ctrl = new SneaksworthAnimationController(bundle, rig);
    const base: SneaksworthSyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 162, respawnTimer: 0 };

    ctrl.update(0.1, { ...base, stealthTimer: 3.0 });
    assert.ok(bundle.materials[0].opacity < 0.6, 'stealth lowers opacity');

    ctrl.update(0.1, { ...base, animState: 'boot_jingle', bootJingleTimer: 1.5 });
    assert.equal(ctrl.getState(), 'boot_jingle');
    assert.equal(rig.jingleRing.visible, true, 'boot jingle ring visible');

    for (const st of ['cast_dagger', 'cast_lunge', 'cast_smoke', 'cast_curtain', 'hit', 'victory'] as const) {
      ctrl.update(0.1, { ...base, animState: st });
      assert.equal(ctrl.getState(), st);
    }
    console.log('PASS Test 3: Sneaksworth rig states & boot jingle VFX verified');
  }

  console.log('ALL SNEAKSWORTH RIG TESTS PASSED (3/3)');
}

runTests();
