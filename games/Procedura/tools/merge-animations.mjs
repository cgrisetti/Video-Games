#!/usr/bin/env node
/**
 * Merges animation clips from source `.glb` files into a target character/enemy `.glb`.
 *
 * Features:
 * - Validates animation channel targets against the target `.glb` skeleton (with `mixamorig:` normalization)
 * - Locks In-Place root motion (zeroing XZ translation drift on root/hips nodes while keeping Y)
 * - Strips plinth/pedestal mesh nodes when `--strip-plinth` is passed
 * - Supports `--inspect <glb>` and `--dry-run`
 *
 * Usage:
 *   node tools/merge-animations.mjs --inspect client/public/models/garrik/garrik.glb
 *   node tools/merge-animations.mjs --target hero.glb --source idle.glb --source attack.glb --out hero_merged.glb
 *   node tools/merge-animations.mjs --target hero.glb --source idle.glb --rename Armature|mixamo.com|Layer0=Idle --dry-run
 */
import { existsSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const ROOT_MOTION_KEYS = new Set(['hips', 'pelvis', 'root', 'armature']);
const PLINTH_NODE_RE = /plinth|pedestal|turntable|base_?disc|baseplate|stand_?base/i;

/**
 * Normalizes bone/node names defensively by stripping Mixamo/Armature prefixes and punctuation.
 */
export function normalizeBoneKey(rawName) {
  return String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/^armature\|/i, '')
    .replace(/^armature[:_]?/i, '')
    .replace(/^mixamorig[:_]?/i, '')
    .replace(/^bip001[:_\s]?/i, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Returns true if the node represents the character root/hips whose XZ translation must stay in place.
 */
export function isRootMotionNodeName(rawName) {
  return ROOT_MOTION_KEYS.has(normalizeBoneKey(rawName));
}

/**
 * Builds exact and normalized lookup maps for all nodes (and skeleton joints) in a glTF document.
 */
export function buildTargetSkeletonIndex(doc) {
  const root = doc.getRoot();
  const exactMap = new Map();
  const normMap = new Map();
  const jointSet = new Set();

  for (const skin of root.listSkins()) {
    for (const joint of skin.listJoints()) {
      jointSet.add(joint);
    }
  }

  for (const node of root.listNodes()) {
    const name = node.getName();
    if (!name) continue;
    if (!exactMap.has(name)) exactMap.set(name, node);
    const key = normalizeBoneKey(name);
    if (key && !normMap.has(key)) normMap.set(key, node);
  }

  return { exactMap, normMap, jointCount: jointSet.size, nodeCount: root.listNodes().length };
}

/**
 * Resolves a source channel's target node name against the target document's skeleton/nodes.
 */
export function resolveTargetNode(sourceNodeName, index) {
  if (!sourceNodeName) return null;
  const exact = index.exactMap.get(sourceNodeName);
  if (exact) return exact;
  const key = normalizeBoneKey(sourceNodeName);
  if (key) return index.normMap.get(key) ?? null;
  return null;
}

/**
 * Zeroes XZ translation drift on root/hips channels while preserving vertical Y motion.
 * Works for LINEAR, STEP, and CUBICSPLINE (where every 3rd float triplet is XYZ).
 * Returns the maximum XZ magnitude removed.
 */
export function lockInPlaceTranslationArray(arr) {
  let maxDriftXZ = 0;
  for (let i = 0; i + 2 < arr.length; i += 3) {
    const drift = Math.hypot(arr[i], arr[i + 2]);
    if (drift > maxDriftXZ) maxDriftXZ = drift;
    arr[i] = 0;
    arr[i + 2] = 0;
  }
  return maxDriftXZ;
}

/**
 * Strips any plinth/pedestal mesh nodes matching `PLINTH_NODE_RE` or `explicitName`.
 * Returns removed node names.
 */
export function stripPlinthNodes(doc, explicitName = null) {
  const removed = [];
  const root = doc.getRoot();
  const match = (name) => {
    if (!name) return false;
    if (explicitName) return name === explicitName || normalizeBoneKey(name) === normalizeBoneKey(explicitName);
    return PLINTH_NODE_RE.test(name);
  };

  for (const node of [...root.listNodes()]) {
    const mesh = node.getMesh();
    const nodeName = node.getName() || '';
    const meshName = mesh?.getName() || '';
    if (mesh && (match(nodeName) || match(meshName))) {
      node.setMesh(null);
      if (node.listChildren().length === 0) {
        node.dispose();
      }
      if (!root.listNodes().some((other) => other.getMesh() === mesh)) {
        mesh.dispose();
      }
      removed.push(nodeName || meshName || 'unnamed_plinth');
    }
  }
  return removed;
}

/**
 * Inspects a glTF Document and returns structured metadata about meshes, skins, clips, and XZ drift.
 */
export function inspectDocument(doc, filePath = '<in-memory>') {
  const root = doc.getRoot();
  const skins = root.listSkins();
  const jointNames = skins.flatMap((s) => s.listJoints().map((j) => j.getName())).filter(Boolean);
  const plinthCandidates = root
    .listNodes()
    .filter((n) => n.getMesh() && (PLINTH_NODE_RE.test(n.getName() || '') || PLINTH_NODE_RE.test(n.getMesh()?.getName() || '')))
    .map((n) => n.getName() || n.getMesh()?.getName() || 'unnamed');

  const clips = root.listAnimations().map((anim) => {
    let minT = Infinity;
    let maxT = 0;
    let maxRootDriftXZ = 0;
    const targetPaths = new Set();

    for (const ch of anim.listChannels()) {
      const path = ch.getTargetPath();
      if (path) targetPaths.add(path);
      const sampler = ch.getSampler();
      const input = sampler?.getInput()?.getArray();
      if (input && input.length > 0) {
        if (input[0] < minT) minT = input[0];
        if (input[input.length - 1] > maxT) maxT = input[input.length - 1];
      }
      const targetNode = ch.getTargetNode();
      if (path === 'translation' && targetNode && isRootMotionNodeName(targetNode.getName())) {
        const out = sampler?.getOutput()?.getArray();
        if (out) {
          for (let i = 0; i + 2 < out.length; i += 3) {
            const drift = Math.hypot(out[i], out[i + 2]);
            if (drift > maxRootDriftXZ) maxRootDriftXZ = drift;
          }
        }
      }
    }

    const durationSec = Number.isFinite(minT) && maxT >= minT ? Number((maxT - minT).toFixed(4)) : 0;
    return {
      name: anim.getName() || '(unnamed)',
      durationSec,
      channelCount: anim.listChannels().length,
      paths: Array.from(targetPaths),
      maxRootDriftXZ: Number(maxRootDriftXZ.toFixed(5)),
    };
  });

  return {
    file: filePath,
    meshes: root.listMeshes().length,
    skins: skins.length,
    jointCount: jointNames.length,
    nodes: root.listNodes().length,
    sampleJoints: jointNames.slice(0, 10),
    plinthCandidates,
    clips,
  };
}

/**
 * Merges animations from `sourceDocs` into `targetDoc`.
 */
export async function mergeAnimationsIntoDocument(targetDoc, sourceDocs, options = {}) {
  const {
    renameMap = new Map(),
    lockInPlace = true,
    stripPlinth = false,
    plinthNodeName = null,
    overwriteClips = false,
    strictBones = false,
    dryRun = false,
  } = options;

  const targetRoot = targetDoc.getRoot();
  const index = buildTargetSkeletonIndex(targetDoc);
  const existingByName = new Map(targetRoot.listAnimations().map((a) => [a.getName(), a]));
  const animBuffer = targetRoot.listBuffers()[0] ?? targetDoc.createBuffer();

  const report = {
    targetJoints: index.jointCount,
    targetNodes: index.nodeCount,
    mergedClips: [],
    skippedClips: [],
    strippedPlinthNodes: [],
    warnings: [],
    dryRun,
  };

  if (stripPlinth) {
    if (dryRun) {
      for (const n of targetRoot.listNodes()) {
        const mesh = n.getMesh();
        if (
          mesh &&
          (plinthNodeName
            ? n.getName() === plinthNodeName
            : PLINTH_NODE_RE.test(n.getName() || '') || PLINTH_NODE_RE.test(mesh.getName() || ''))
        ) {
          report.strippedPlinthNodes.push(n.getName() || mesh.getName() || 'unnamed_plinth');
        }
      }
    } else {
      report.strippedPlinthNodes = stripPlinthNodes(targetDoc, plinthNodeName);
    }
  }

  for (const { label, doc: srcDoc, clipOverride } of sourceDocs) {
    const srcAnims = srcDoc.getRoot().listAnimations();
    if (srcAnims.length === 0) {
      report.warnings.push(`Source ${label} contains 0 animation clips.`);
      continue;
    }

    for (let ai = 0; ai < srcAnims.length; ai++) {
      const srcAnim = srcAnims[ai];
      const rawName = srcAnim.getName() || basename(label, '.glb');
      const finalName =
        (ai === 0 && clipOverride) || renameMap.get(rawName) || rawName;

      if (existingByName.has(finalName) && !overwriteClips) {
        report.skippedClips.push({ name: finalName, reason: 'already exists (pass --overwrite-clips to replace)' });
        continue;
      }

      const channels = srcAnim.listChannels();
      let matchedCount = 0;
      const unmatchedBones = new Set();
      let lockedDriftXZ = 0;

      // Validate bone targets first
      const resolvedChannels = [];
      for (const ch of channels) {
        const srcNode = ch.getTargetNode();
        const srcNodeName = srcNode?.getName() || '';
        const targetNode = resolveTargetNode(srcNodeName, index);
        if (!targetNode) {
          if (srcNodeName) unmatchedBones.add(srcNodeName);
          continue;
        }
        matchedCount++;
        resolvedChannels.push({ ch, targetNode });
      }

      if (matchedCount === 0) {
        const msg = `Clip "${finalName}" from ${label} matched 0 bones on target skeleton.`;
        if (strictBones) throw new Error(msg);
        report.warnings.push(msg);
        report.skippedClips.push({ name: finalName, reason: '0 matched bone channels' });
        continue;
      }

      if (unmatchedBones.size > 0) {
        const unmatchedList = Array.from(unmatchedBones);
        const msg = `Clip "${finalName}" has ${unmatchedList.length} unmatched bone(s): ${unmatchedList.slice(0, 6).join(', ')}`;
        if (strictBones) throw new Error(msg);
        report.warnings.push(msg);
      }

      if (!dryRun) {
        if (existingByName.has(finalName) && overwriteClips) {
          existingByName.get(finalName).dispose();
          existingByName.delete(finalName);
        }

        const newAnim = targetDoc.createAnimation(finalName);
        const samplerCloneMap = new Map();

        for (const { ch, targetNode } of resolvedChannels) {
          const srcSampler = ch.getSampler();
          if (!srcSampler) continue;

          const path = ch.getTargetPath();
          const shouldLockXZ = lockInPlace && path === 'translation' && isRootMotionNodeName(targetNode.getName());
          const samplerKey = `${srcSampler.getName() || ''}:${shouldLockXZ ? 'xz0' : 'raw'}:${samplerCloneMap.has(srcSampler) ? 'hit' : 'new'}`;
          void samplerKey;

          let dstSampler = !shouldLockXZ ? samplerCloneMap.get(srcSampler) : undefined;
          if (!dstSampler) {
            const srcInput = srcSampler.getInput();
            const srcOutput = srcSampler.getOutput();
            const inArr = srcInput ? srcInput.getArray().slice() : new Float32Array(0);
            const outArr = srcOutput ? srcOutput.getArray().slice() : new Float32Array(0);

            if (shouldLockXZ) {
              lockedDriftXZ = Math.max(lockedDriftXZ, lockInPlaceTranslationArray(outArr));
            }

            const dstInput = targetDoc
              .createAccessor()
              .setType(srcInput ? srcInput.getType() : 'SCALAR')
              .setArray(inArr)
              .setBuffer(animBuffer);
            const dstOutput = targetDoc
              .createAccessor()
              .setType(srcOutput ? srcOutput.getType() : 'VEC3')
              .setArray(outArr)
              .setNormalized(srcOutput ? srcOutput.getNormalized() : false)
              .setBuffer(animBuffer);

            dstSampler = targetDoc
              .createAnimationSampler()
              .setInterpolation(srcSampler.getInterpolation())
              .setInput(dstInput)
              .setOutput(dstOutput);
            newAnim.addSampler(dstSampler);
            if (!shouldLockXZ) samplerCloneMap.set(srcSampler, dstSampler);
          }

          const dstChannel = targetDoc
            .createAnimationChannel()
            .setTargetNode(targetNode)
            .setTargetPath(path)
            .setSampler(dstSampler);
          newAnim.addChannel(dstChannel);
        }

        existingByName.set(finalName, newAnim);
      } else if (lockInPlace) {
        for (const { ch, targetNode } of resolvedChannels) {
          if (ch.getTargetPath() === 'translation' && isRootMotionNodeName(targetNode.getName())) {
            const out = ch.getSampler()?.getOutput()?.getArray();
            if (out) {
              for (let i = 0; i + 2 < out.length; i += 3) {
                lockedDriftXZ = Math.max(lockedDriftXZ, Math.hypot(out[i], out[i + 2]));
              }
            }
          }
        }
      }

      report.mergedClips.push({
        name: finalName,
        source: label,
        matchedChannels: matchedCount,
        totalChannels: channels.length,
        unmatchedBones: Array.from(unmatchedBones),
        lockedDriftXZ: Number(lockedDriftXZ.toFixed(5)),
      });
    }
  }

  return report;
}

export function parseArgs(argv) {
  const args = {
    inspect: null,
    target: null,
    out: null,
    sources: [],
    renameMap: new Map(),
    lockInPlace: true,
    stripPlinth: false,
    plinthNodeName: null,
    overwriteClips: false,
    strictBones: false,
    dryRun: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--inspect') args.inspect = argv[++i];
    else if (a === '--target' || a === '-t') args.target = argv[++i];
    else if (a === '--out' || a === '-o') args.out = argv[++i];
    else if (a === '--source' || a === '-s' || a === '--clip') {
      const val = argv[++i];
      if (val) args.sources.push(val);
    } else if (a === '--sources') {
      const val = argv[++i] || '';
      for (const item of val.split(',').filter(Boolean)) args.sources.push(item);
    } else if (a === '--rename') {
      const val = argv[++i] || '';
      for (const pair of val.split(',').filter(Boolean)) {
        const eq = pair.indexOf('=');
        if (eq > 0) args.renameMap.set(pair.slice(0, eq), pair.slice(eq + 1));
      }
    } else if (a === '--lock-inplace') args.lockInPlace = true;
    else if (a === '--no-lock-inplace') args.lockInPlace = false;
    else if (a === '--strip-plinth') args.stripPlinth = true;
    else if (a.startsWith('--strip-plinth=')) {
      args.stripPlinth = true;
      args.plinthNodeName = a.slice('--strip-plinth='.length) || null;
    } else if (a === '--overwrite-clips') args.overwriteClips = true;
    else if (a === '--strict-bones') args.strictBones = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--json') args.json = true;
  }

  return args;
}

function createIO() {
  return new NodeIO().registerExtensions(ALL_EXTENSIONS);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help || (!args.inspect && !args.target)) {
    console.log(
      [
        'Usage:',
        '  node tools/merge-animations.mjs --inspect <file.glb> [--json]',
        '  node tools/merge-animations.mjs --target <target.glb> --source <anim.glb[:ClipName]> [--out <out.glb>] [--rename Old=New] [--lock-inplace] [--strip-plinth] [--overwrite-clips] [--strict-bones] [--dry-run]',
      ].join('\n')
    );
    process.exit(args.help ? 0 : 1);
  }

  const io = createIO();

  if (args.inspect) {
    const abs = resolve(args.inspect);
    if (!existsSync(abs)) {
      console.error(`File not found: ${abs}`);
      process.exit(1);
    }
    const doc = await io.read(abs);
    const info = inspectDocument(doc, args.inspect);
    info.bytes = statSync(abs).size;
    if (args.json) {
      console.log(JSON.stringify(info, null, 2));
    } else {
      console.log(`=== GLB Inspect: ${args.inspect} (${(info.bytes / 1024 / 1024).toFixed(2)} MB) ===`);
      console.log(`Meshes: ${info.meshes}, Skins: ${info.skins}, Joints: ${info.jointCount}, Nodes: ${info.nodes}`);
      if (info.sampleJoints.length > 0) {
        console.log(`Sample joints: ${info.sampleJoints.join(', ')}`);
      }
      if (info.plinthCandidates.length > 0) {
        console.log(`Plinth candidates: ${info.plinthCandidates.join(', ')}`);
      }
      console.log(`Animation clips (${info.clips.length}):`);
      for (const c of info.clips) {
        console.log(
          `  - ${c.name}: ${c.durationSec}s, ${c.channelCount} channels [${c.paths.join(', ')}], maxRootDriftXZ=${c.maxRootDriftXZ}`
        );
      }
    }
    return;
  }

  const targetAbs = resolve(args.target);
  if (!existsSync(targetAbs)) {
    console.error(`Target GLB not found: ${targetAbs}`);
    process.exit(1);
  }
  if (args.sources.length === 0 && !args.stripPlinth) {
    console.error('Provide at least one --source <anim.glb> or --strip-plinth.');
    process.exit(1);
  }

  const targetDoc = await io.read(targetAbs);
  const sourceDocs = [];
  for (const spec of args.sources) {
    const colon = spec.lastIndexOf(':');
    // Allow Windows/clip suffix only if the substring before ':' exists as a file
    let srcPath = spec;
    let clipOverride = null;
    if (colon > 1 && existsSync(resolve(spec.slice(0, colon)))) {
      srcPath = spec.slice(0, colon);
      clipOverride = spec.slice(colon + 1) || null;
    }
    const srcAbs = resolve(srcPath);
    if (!existsSync(srcAbs)) {
      console.error(`Source GLB not found: ${srcAbs}`);
      process.exit(1);
    }
    sourceDocs.push({ label: srcPath, doc: await io.read(srcAbs), clipOverride });
  }

  const report = await mergeAnimationsIntoDocument(targetDoc, sourceDocs, {
    renameMap: args.renameMap,
    lockInPlace: args.lockInPlace,
    stripPlinth: args.stripPlinth,
    plinthNodeName: args.plinthNodeName,
    overwriteClips: args.overwriteClips,
    strictBones: args.strictBones,
    dryRun: args.dryRun,
  });

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`=== Merge Animations${args.dryRun ? ' (DRY RUN)' : ''} ===`);
    console.log(`Target skeleton: ${report.targetJoints} joints / ${report.targetNodes} nodes`);
    for (const m of report.mergedClips) {
      console.log(
        `  + ${m.name} (${m.source}): ${m.matchedChannels}/${m.totalChannels} channels bound, lockedDriftXZ=${m.lockedDriftXZ}`
      );
    }
    for (const s of report.skippedClips) {
      console.log(`  ~ skipped ${s.name}: ${s.reason}`);
    }
    if (report.strippedPlinthNodes.length > 0) {
      console.log(`  - stripped plinth nodes: ${report.strippedPlinthNodes.join(', ')}`);
    }
    for (const w of report.warnings) {
      console.warn(`  ! warning: ${w}`);
    }
  }

  if (!args.dryRun) {
    const outAbs = resolve(args.out || args.target);
    await io.write(outAbs, targetDoc);
    console.log(`Wrote ${outAbs}`);
  }
}

const isEntryPoint =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntryPoint) {
  main().catch((err) => {
    console.error(`[merge-animations] ${err.message}`);
    process.exit(1);
  });
}
