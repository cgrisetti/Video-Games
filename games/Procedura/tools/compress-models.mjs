#!/usr/bin/env node
/**
 * Shrinks Meshy .glb models for the game.
 *
 * Meshy exports three 4K PNG textures per model (40-50 MB a file). This resizes them and
 * re-saves them as WebP, which the game's loader reads natively. Meshes, rigs and animation
 * clips are left exactly as they are.
 *
 * How to use: drop a new .glb into client/public/models/<props|enemies|landmarks|hero>/ and run
 *   npm run compress-models
 * The big original is moved to art-source/models/ (kept, but not shipped with the game) and a
 * small copy takes its place. Running it again only redoes files whose original changed.
 * Add --force to redo everything.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

// ---- Tunables -------------------------------------------------------------------------------
/** Folders under client/public/models that this script looks after. */
const FOLDERS = ['props', 'enemies', 'landmarks', 'garrik', 'lyra', 'vaelen', 'mirella', 'bedpania', 'sneaksworth', 'barnaby', 'reginald'];
/** Longest texture side in pixels. Small props do not need more than 1K. */
const DEFAULT_TEXTURE_SIZE = 2048;
const SMALL_TEXTURE_SIZE = 1024;
const TINY_TEXTURE_SIZE = 512;
const SMALL_MODELS = new Set([
  'chest_rare',
  'cursed_idol',
  'crown_chest',
  'ore_mithril',
  'arcane_crystal',
  'sunpetal_herb',
  'relic_cache',
  'grommak',
  'mosswood_bulwark',
  'skullcap_siren',
  'fernwood_alchemist',
]);
const TINY_MODELS = new Set(['clockwork_owl', 'traveler_backpack', 'pottery_baskets']);
/** Optional per-model triangle budget for excessively high-poly unrigged meshes. */
const DECIMATE_TARGETS = new Map([
  ['shield_bow', 4000],
  ['clockwork_owl', 4000],
  ['traveler_backpack', 4000],
  ['pottery_baskets', 4500],
  ['grommak', 15000],
  ['skullcap_siren', 15000],
]);
/** Horizontal-plane base trim Y-cut (in raw source space) to remove tabletop miniature discs and re-ground flush at y=0. */
const BASE_TRIM_Y = new Map([
  ['arcane_crystal', -0.338],
  ['relic_cache', -0.102],
  ['sunpetal_herb', -0.372],
  ['ore_mithril', -0.258],
  ['elf_statue', -0.445],
  ['iron_king_statue', -0.945],
  ['moonwell', -0.090],
  ['rift_obelisk', -0.375],
  ['crown_chest', -0.418],
  ['clockwork_owl', -0.9518],
  ['traveler_backpack', -0.9423],
  ['pottery_baskets', -0.9521],
  ['skullcap_siren', -0.776],
]);
/** WebP quality (0-100). Bump maps show compression sooner than colour, so they get more. */
const QUALITY_COLOUR = 82;
const QUALITY_NORMAL = 90;
const QUALITY_OTHER = 80;
/** A .glb in the game folder bigger than this is treated as an uncompressed original. */
const ORIGINAL_MIN_BYTES = 4 * 1024 * 1024;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicModels = join(root, 'client', 'public', 'models');
const sourceModels = join(root, 'art-source', 'models');
const force = process.argv.includes('--force');
const mb = (bytes) => (bytes / 1024 / 1024).toFixed(1) + ' MB';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
let failed = 0;

/**
 * Decimates an unrigged high-poly mesh down to `targetTris` while preserving UVs and bounds.
 * First runs standard attribute-preserving weld + simplify; if fragmented UV seams stop it
 * above budget, runs a second position-welded MeshoptSimplifier pass with per-triangle seam UV matching.
 */
async function decimateDocument(doc, targetTris) {
  const countTris = () =>
    doc.getRoot().listMeshes().reduce((sum, m) =>
      sum + m.listPrimitives().reduce((ps, p) => {
        const idx = p.getIndices();
        const pos = p.getAttribute('POSITION');
        return ps + (idx ? idx.getCount() / 3 : pos ? pos.getCount() / 3 : 0);
      }, 0), 0);

  const initialTris = countTris();
  if (initialTris <= targetTris * 1.25) return;

  await doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, targetTris / initialTris), error: 0.05 }),
    dedup(),
    prune()
  );

  if (countTris() <= targetTris * 1.25) return;

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAttr = prim.getAttribute('POSITION');
      const idxAttr = prim.getIndices();
      if (!posAttr || !idxAttr) continue;

      const pos = posAttr.getArray();
      const nrmAttr = prim.getAttribute('NORMAL');
      const uvAttr = prim.getAttribute('TEXCOORD_0');
      const nrm = nrmAttr ? nrmAttr.getArray() : null;
      const uv = uvAttr ? uvAttr.getArray() : null;
      const idx = idxAttr.getArray();

      const posMap = new Map();
      const uniquePos = [];
      const uidToVerts = [];
      const remap = new Uint32Array(pos.length / 3);

      for (let i = 0; i < pos.length / 3; i++) {
        const k = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
        let uid = posMap.get(k);
        if (uid === undefined) {
          uid = uidToVerts.length;
          posMap.set(k, uid);
          uidToVerts.push([i]);
          uniquePos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        } else {
          uidToVerts[uid].push(i);
        }
        remap[i] = uid;
      }

      const compactIdx = new Uint32Array(idx.length);
      for (let i = 0; i < idx.length; i++) compactIdx[i] = remap[idx[i]];

      const [simpIdx] = MeshoptSimplifier.simplify(
        compactIdx,
        new Float32Array(uniquePos),
        3,
        targetTris * 3,
        0.05
      );

      // Reconstruct compact attribute buffers, picking closest UV copy on seam triangles
      const outVertMap = new Map();
      const outPos = [];
      const outNrm = nrm ? [] : null;
      const outUv = uv ? [] : null;
      const outIdx = new Uint32Array(simpIdx.length);

      const getOutVert = (origVi) => {
        let oi = outVertMap.get(origVi);
        if (oi === undefined) {
          oi = outPos.length / 3;
          outVertMap.set(origVi, oi);
          outPos.push(pos[origVi * 3], pos[origVi * 3 + 1], pos[origVi * 3 + 2]);
          if (outNrm) outNrm.push(nrm[origVi * 3], nrm[origVi * 3 + 1], nrm[origVi * 3 + 2]);
          if (outUv) outUv.push(uv[origVi * 2], uv[origVi * 2 + 1]);
        }
        return oi;
      };

      for (let t = 0; t < simpIdx.length; t += 3) {
        const u0 = simpIdx[t], u1 = simpIdx[t + 1], u2 = simpIdx[t + 2];
        const c0 = uidToVerts[u0], c1 = uidToVerts[u1], c2 = uidToVerts[u2];
        let b0 = c0[0], b1 = c1[0], b2 = c2[0];
        if (uv && (c0.length > 1 || c1.length > 1 || c2.length > 1)) {
          let bestDist = Infinity;
          for (const v0 of c0) {
            for (const v1 of c1) {
              for (const v2 of c2) {
                const d =
                  Math.hypot(uv[v0 * 2] - uv[v1 * 2], uv[v0 * 2 + 1] - uv[v1 * 2 + 1]) +
                  Math.hypot(uv[v1 * 2] - uv[v2 * 2], uv[v1 * 2 + 1] - uv[v2 * 2 + 1]) +
                  Math.hypot(uv[v2 * 2] - uv[v0 * 2], uv[v2 * 2 + 1] - uv[v0 * 2 + 1]);
                if (d < bestDist) {
                  bestDist = d;
                  b0 = v0; b1 = v1; b2 = v2;
                }
              }
            }
          }
        }
        outIdx[t] = getOutVert(b0);
        outIdx[t + 1] = getOutVert(b1);
        outIdx[t + 2] = getOutVert(b2);
      }

      const buf = posAttr.getBuffer();
      prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outPos)).setBuffer(buf));
      if (outNrm) prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outNrm)).setBuffer(buf));
      if (outUv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(outUv)).setBuffer(buf));
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(outIdx).setBuffer(buf));
    }
  }
  await doc.transform(dedup(), prune());
}

/**
 * Clips all mesh primitives cleanly along the horizontal plane `y = cutY` (dropping geometry
 * below `cutY`, interpolating POSITION/NORMAL/TEXCOORD_0 on crossing triangles), and shifts
 * remaining vertices by `-cutY` so the model rests flush at `y = 0.0000`.
 */
async function trimBaseDocument(doc, cutY) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAttr = prim.getAttribute('POSITION');
      if (!posAttr) continue;
      const pos = posAttr.getArray();
      const nrmAttr = prim.getAttribute('NORMAL');
      const uvAttr = prim.getAttribute('TEXCOORD_0');
      const nrm = nrmAttr ? nrmAttr.getArray() : null;
      const uv = uvAttr ? uvAttr.getArray() : null;
      const idxAttr = prim.getIndices();
      const srcIdx = idxAttr ? idxAttr.getArray() : null;
      const triCount = srcIdx ? srcIdx.length / 3 : pos.length / 9;

      const outPos = [];
      const outNrm = nrm ? [] : null;
      const outUv = uv ? [] : null;
      const outIdx = [];
      const origVertMap = new Map();

      const addOrig = (vi) => {
        let oi = origVertMap.get(vi);
        if (oi === undefined) {
          oi = outPos.length / 3;
          origVertMap.set(vi, oi);
          outPos.push(pos[vi * 3], pos[vi * 3 + 1] - cutY, pos[vi * 3 + 2]);
          if (outNrm) outNrm.push(nrm[vi * 3], nrm[vi * 3 + 1], nrm[vi * 3 + 2]);
          if (outUv) outUv.push(uv[vi * 2], uv[vi * 2 + 1]);
        }
        return oi;
      };

      const addClip = (a, b) => {
        const ya = pos[a * 3 + 1];
        const yb = pos[b * 3 + 1];
        const denom = yb - ya;
        const t = Math.abs(denom) > 1e-12 ? Math.max(0, Math.min(1, (cutY - ya) / denom)) : 0;
        const oi = outPos.length / 3;
        outPos.push(
          pos[a * 3] + (pos[b * 3] - pos[a * 3]) * t,
          0,
          pos[a * 3 + 2] + (pos[b * 3 + 2] - pos[a * 3 + 2]) * t
        );
        if (outNrm) {
          const nx = nrm[a * 3] + (nrm[b * 3] - nrm[a * 3]) * t;
          const ny = nrm[a * 3 + 1] + (nrm[b * 3 + 1] - nrm[a * 3 + 1]) * t;
          const nz = nrm[a * 3 + 2] + (nrm[b * 3 + 2] - nrm[a * 3 + 2]) * t;
          const len = Math.hypot(nx, ny, nz) || 1;
          outNrm.push(nx / len, ny / len, nz / len);
        }
        if (outUv) {
          outUv.push(
            uv[a * 2] + (uv[b * 2] - uv[a * 2]) * t,
            uv[a * 2 + 1] + (uv[b * 2 + 1] - uv[a * 2 + 1]) * t
          );
        }
        return oi;
      };

      for (let t = 0; t < triCount; t++) {
        const i0 = srcIdx ? srcIdx[t * 3] : t * 3;
        const i1 = srcIdx ? srcIdx[t * 3 + 1] : t * 3 + 1;
        const i2 = srcIdx ? srcIdx[t * 3 + 2] : t * 3 + 2;
        const a0 = pos[i0 * 3 + 1] >= cutY;
        const a1 = pos[i1 * 3 + 1] >= cutY;
        const a2 = pos[i2 * 3 + 1] >= cutY;
        const count = (a0 ? 1 : 0) + (a1 ? 1 : 0) + (a2 ? 1 : 0);

        if (count === 0) continue;
        if (count === 3) {
          outIdx.push(addOrig(i0), addOrig(i1), addOrig(i2));
        } else if (count === 1) {
          // Rotate so a is above, b & c are below (preserving winding)
          const [a, b, c] = a0 ? [i0, i1, i2] : a1 ? [i1, i2, i0] : [i2, i0, i1];
          outIdx.push(addOrig(a), addClip(a, b), addClip(a, c));
        } else {
          // count === 2: rotate so a & b are above, c is below (preserving winding)
          const [a, b, c] = !a2 ? [i0, i1, i2] : !a0 ? [i1, i2, i0] : [i2, i0, i1];
          const oa = addOrig(a);
          const ob = addOrig(b);
          const ac = addClip(a, c);
          const bc = addClip(b, c);
          outIdx.push(oa, ob, bc, oa, bc, ac);
        }
      }

      const buf = posAttr.getBuffer();
      prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outPos)).setBuffer(buf));
      if (outNrm) prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outNrm)).setBuffer(buf));
      if (outUv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(outUv)).setBuffer(buf));
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(outIdx)).setBuffer(buf));
    }
  }
  await doc.transform(dedup(), prune());
}

for (const folder of FOLDERS) {
  const pubDir = join(publicModels, folder);
  const srcDir = join(sourceModels, folder);
  mkdirSync(srcDir, { recursive: true });

  // 1. Move any freshly dropped originals out of the game folder
  if (existsSync(pubDir)) {
    for (const file of readdirSync(pubDir)) {
      if (!file.endsWith('.glb')) continue;
      const pubPath = join(pubDir, file);
      const srcPath = join(srcDir, file);
      if (
        statSync(pubPath).size >= ORIGINAL_MIN_BYTES &&
        (!existsSync(srcPath) || statSync(pubPath).size > statSync(srcPath).size)
      ) {
        renameSync(pubPath, srcPath);
        console.log(`moved original  ${folder}/${file} -> art-source/models/${folder}/`);
      }
    }
  }

  // 2. Compress every original that has no up-to-date small copy
  for (const file of readdirSync(srcDir)) {
    if (!file.endsWith('.glb')) continue;
    const srcPath = join(srcDir, file);
    const outPath = join(pubDir, file);
    if (!force && existsSync(outPath) && statSync(outPath).mtimeMs >= statSync(srcPath).mtimeMs) continue;

    try {
      const name = file.replace(/\.glb$/, '');
      const size = TINY_MODELS.has(name)
        ? TINY_TEXTURE_SIZE
        : SMALL_MODELS.has(name)
          ? SMALL_TEXTURE_SIZE
          : DEFAULT_TEXTURE_SIZE;
      const doc = await io.read(srcPath);
      const before = {
        meshes: doc.getRoot().listMeshes().length,
        skins: doc.getRoot().listSkins().length,
        clips: doc.getRoot().listAnimations().map((a) => a.getName()),
      };
      const targetTris = DECIMATE_TARGETS.get(name);
      if (targetTris) {
        await decimateDocument(doc, targetTris);
      }
      const trimY = BASE_TRIM_Y.get(name);
      if (trimY !== undefined) {
        await trimBaseDocument(doc, trimY);
      }
      const common = { encoder: sharp, targetFormat: 'webp', resize: [size, size] };
      await doc.transform(
        dedup(),
        prune(),
        textureCompress({ ...common, slots: /^baseColorTexture$/, quality: QUALITY_COLOUR }),
        textureCompress({ ...common, slots: /^normalTexture$/, quality: QUALITY_NORMAL }),
        textureCompress({ ...common, slots: /^(?!baseColorTexture$|normalTexture$).*/, quality: QUALITY_OTHER })
      );
      const after = {
        meshes: doc.getRoot().listMeshes().length,
        skins: doc.getRoot().listSkins().length,
        clips: doc.getRoot().listAnimations().map((a) => a.getName()),
      };
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        throw new Error(`rig or clips changed: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
      }
      mkdirSync(pubDir, { recursive: true });
      await io.write(outPath, doc);
      const clips = after.clips.length ? `, clips: ${after.clips.join(', ')}` : '';
      console.log(`compressed      ${folder}/${file}  ${mb(statSync(srcPath).size)} -> ${mb(statSync(outPath).size)}  (${size}px${clips})`);
    } catch (err) {
      failed += 1;
      console.error(`FAILED          ${folder}/${file}: ${err.message}`);
    }
  }
}
if (failed > 0) process.exit(1);
