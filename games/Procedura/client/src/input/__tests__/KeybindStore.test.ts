import assert from 'node:assert/strict';
import { HERO_ROSTER } from '../../../../shared/heroData.js';
import {
  CAST_MODE_STORAGE_KEY,
  KEYBIND_STORAGE_KEY,
  KeybindStore,
  Q11_DEFAULT_KEYBINDS,
  formatKeycap,
  normalizeKeyCode,
  type StorageLike,
} from '../KeybindStore.js';
import { buildActionSockets, slotInputHint } from '../../ui/actionBarSlots.js';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump(): Record<string, string>;
} {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      data.set(key, String(value));
    },
    removeItem(key: string): void {
      data.delete(key);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(data.entries());
    },
  };
}

// 1. Exact Stage 3 Q11 Defaults on fresh storage
{
  const storage = createMemoryStorage();
  const store = new KeybindStore(storage);
  const p = store.getProfile();

  assert.deepEqual(p.ability2, { primary: 'Mouse2', alt: 'Shift' });
  assert.deepEqual(p.ability3, { primary: 'KeyE', alt: 'Space' });
  assert.deepEqual(p.ultimate, { primary: 'KeyR', alt: null });
  assert.deepEqual(p.interact, { primary: 'KeyF', alt: null });
  assert.deepEqual(p.eventCard1, { primary: 'KeyG', alt: null });
  assert.deepEqual(p.eventCard2, { primary: 'KeyH', alt: null });
  assert.equal(p.castMode, 'hybrid');
  assert.equal(store.isDefaultProfile(), true);
  assert.equal(store.getEventCardsPreset(), 'gh');

  assert.deepEqual(store.getActionBarKeycaps(), {
    lmb: 'LMB',
    q: 'Q',
    w: 'RMB',
    e: 'E',
    r: 'R',
  });
  assert.equal(store.getInteractKeycap(), 'F');
  assert.deepEqual(store.getEventCardKeycaps(), ['G', 'H']);
}

// 2. LocalStorage persistence across reloads + Cast Mode sync ('procedura_cast_mode')
{
  const storage = createMemoryStorage();
  const storeA = new KeybindStore(storage);

  let notifyCount = 0;
  const unsub = storeA.subscribe(() => {
    notifyCount += 1;
  });

  const r1 = storeA.setBinding('ability2', 'primary', 'Mouse3'); // Mouse4
  assert.equal(r1.status, 'bound');
  const r2 = storeA.setBinding('ultimate', 'primary', 'KeyT');
  assert.equal(r2.status, 'bound');
  const r3 = storeA.setBinding('interact', 'primary', 'KeyV');
  assert.equal(r3.status, 'bound');
  storeA.setEventCardsPreset('34');
  storeA.setCastMode('indicator');

  assert.equal(storage.getItem(CAST_MODE_STORAGE_KEY), 'indicator');
  assert.ok(storage.getItem(KEYBIND_STORAGE_KEY));
  assert.ok(notifyCount >= 5);
  unsub();

  // Reload in a brand-new KeybindStore instance
  const storeB = new KeybindStore(storage);
  assert.equal(storeB.getBinding('ability2').primary, 'Mouse3');
  assert.equal(storeB.getBinding('ultimate').primary, 'KeyT');
  assert.equal(storeB.getBinding('interact').primary, 'KeyV');
  assert.equal(storeB.getBinding('eventCard1').primary, 'Digit3');
  assert.equal(storeB.getBinding('eventCard2').primary, 'Digit4');
  assert.equal(storeB.getEventCardsPreset(), '34');
  assert.equal(storeB.getCastMode(), 'indicator');
  assert.equal(storeB.isDefaultProfile(), false);

  // External update to procedura_cast_mode (e.g. PRO-10 utility toggle) syncs cleanly
  storage.setItem(CAST_MODE_STORAGE_KEY, 'instant');
  storeB.syncFromStorage();
  assert.equal(storeB.getCastMode(), 'instant');
}

// 3. Conflict-swap & reassignment protection (no action ever left unbound)
{
  const storage = createMemoryStorage();
  const store = new KeybindStore(storage);

  // 3a. Primary <-> Primary swap: bind Ultimate to 'KeyF' (currently Interact)
  const swapRes = store.setBinding('ultimate', 'primary', 'KeyF');
  assert.equal(swapRes.status, 'swapped');
  assert.equal(swapRes.swappedWith?.action, 'interact');
  assert.equal(swapRes.swappedWith?.slot, 'primary');
  assert.equal(swapRes.swappedWith?.newCode, 'KeyR');
  assert.ok(swapRes.warning && swapRes.warning.includes('Conflict swapped'));
  assert.equal(store.getBinding('ultimate').primary, 'KeyF');
  assert.equal(store.getBinding('interact').primary, 'KeyR');

  // 3b. Primary <-> Other's Alt reassignment: bind Ability 2 primary to 'Space' (currently Ability 3 alt)
  const moveAlt = store.setBinding('ability2', 'primary', 'Space');
  assert.equal(moveAlt.status, 'reassigned');
  assert.equal(moveAlt.swappedWith?.action, 'ability3');
  assert.equal(moveAlt.swappedWith?.slot, 'alt');
  assert.equal(moveAlt.swappedWith?.newCode, null);
  assert.ok(moveAlt.warning && moveAlt.warning.includes('Moved SPACE'));
  assert.equal(store.getBinding('ability2').primary, 'Space');
  assert.equal(store.getBinding('ability3').primary, 'KeyE', 'Ability 3 primary remains bound');
  assert.equal(store.getBinding('ability3').alt, null);

  // 3c. Self-swap: setting Ability 2 primary to its own alt ('Shift') swaps primary <-> alt
  const selfSwap = store.setBinding('ability2', 'primary', 'ShiftLeft');
  assert.equal(selfSwap.status, 'swapped');
  assert.equal(store.getBinding('ability2').primary, 'Shift');
  assert.equal(store.getBinding('ability2').alt, 'Space');

  // 3d. Blocking an alt assignment that would orphan another action's sole primary
  const blockOrphan = store.setBinding('eventCard1', 'alt', 'KeyF'); // Ultimate has only primary KeyF, no alt
  assert.equal(blockOrphan.status, 'blocked');
  assert.equal(blockOrphan.reason, 'cannot_unbind');
  assert.equal(store.getBinding('ultimate').primary, 'KeyF');
}

// 4. WASD movement & core action unbind protection
{
  const storage = createMemoryStorage();
  const store = new KeybindStore(storage);

  for (const moveKey of [
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ]) {
    const res = store.setBinding('ability2', 'primary', moveKey);
    assert.equal(res.status, 'blocked', `${moveKey} must be blocked`);
    assert.equal(res.reason, 'reserved_movement', `${moveKey} must report reserved_movement`);
    assert.ok(res.warning && res.warning.includes('WASD'));
  }

  for (const coreKey of ['Mouse0', 'KeyQ', 'Escape', 'KeyB', 'KeyK', 'KeyM', 'Digit1', 'Digit2']) {
    const res = store.setBinding('interact', 'primary', coreKey);
    assert.equal(res.status, 'blocked', `${coreKey} must be blocked`);
    assert.equal(res.reason, 'reserved_core', `${coreKey} must report reserved_core`);
  }

  // Primary can NEVER be unbound via null or empty string
  const unbindPrimary = store.setBinding('ultimate', 'primary', null);
  assert.equal(unbindPrimary.status, 'blocked');
  assert.equal(unbindPrimary.reason, 'cannot_unbind');
  assert.equal(store.getBinding('ultimate').primary, 'KeyR');

  const unbindEmpty = store.setBinding('interact', 'primary', '   ');
  assert.equal(unbindEmpty.status, 'blocked');
  assert.equal(unbindEmpty.reason, 'cannot_unbind');
  assert.equal(store.getBinding('interact').primary, 'KeyF');

  // Alt CAN be cleared because primary guarantees the action stays bound
  const clearAlt = store.setBinding('ability2', 'alt', null);
  assert.equal(clearAlt.status, 'bound');
  assert.equal(store.getBinding('ability2').alt, null);
  assert.equal(store.getBinding('ability2').primary, 'Mouse2');
}

// 5. Tampered / corrupted localStorage sanitization never breaks WASD or unbinds actions
{
  const tampered = createMemoryStorage({
    [KEYBIND_STORAGE_KEY]: JSON.stringify({
      ability2: { primary: 'KeyW', alt: 'KeyA' },
      ability3: { primary: '', alt: null },
      ultimate: { primary: 'Mouse0', alt: null },
      interact: { primary: 'KeyC', alt: null },
      eventCard1: { primary: 'KeyG', alt: null },
      eventCard2: { primary: 'KeyH', alt: null },
      castMode: 'bogus_mode',
    }),
  });
  const store = new KeybindStore(tampered);
  assert.equal(store.getBinding('ability2').primary, 'Mouse2');
  assert.equal(store.getBinding('ability2').alt, null);
  assert.equal(store.getBinding('ability3').primary, 'KeyE');
  assert.equal(store.getBinding('ultimate').primary, 'KeyR');
  assert.equal(store.getBinding('interact').primary, 'KeyC');
  assert.equal(store.getCastMode(), 'hybrid');

  const brokenJson = createMemoryStorage({
    [KEYBIND_STORAGE_KEY]: '{not valid json',
    [CAST_MODE_STORAGE_KEY]: 'instant',
  });
  const recovered = new KeybindStore(brokenJson);
  assert.equal(recovered.getBinding('ability2').primary, Q11_DEFAULT_KEYBINDS.ability2.primary);
  assert.equal(recovered.getCastMode(), 'instant');
}

// 6. Dynamic HUD keycap labels + actionBarSlots integration
{
  const storage = createMemoryStorage();
  const store = new KeybindStore(storage);

  store.setBinding('ability2', 'primary', 'Mouse3'); // M4
  store.setBinding('ability3', 'primary', 'Space'); // SPACE (swaps own alt to E)
  store.setBinding('ultimate', 'primary', 'KeyT'); // T
  store.setBinding('interact', 'primary', 'KeyV'); // V
  store.setEventCardsPreset('34'); // 3 / 4

  const keycaps = store.getActionBarKeycaps();
  assert.deepEqual(keycaps, {
    lmb: 'LMB',
    q: 'Q',
    w: 'M4',
    e: 'SPACE',
    r: 'T',
  });
  assert.equal(store.getInteractKeycap(), 'V');
  assert.deepEqual(store.getEventCardKeycaps(), ['3', '4']);

  // Verify buildActionSockets reflects dynamic overrides immediately on 5-slot hero (Abuelo)
  const sockets = buildActionSockets(HERO_ROSTER.vaelen.abilities, keycaps);
  assert.deepEqual(
    sockets.map((s) => s.keycap),
    ['LMB', 'Q', 'M4', 'SPACE', 'T']
  );
  assert.equal(slotInputHint('w', store.getActionBarHints()), 'Mouse4 or Shift');
  assert.equal(slotInputHint('e', store.getActionBarHints()), 'Space or E');
}

// 7. Input resolution & held-state polling (keyboard + mouse buttons)
{
  const storage = createMemoryStorage();
  const store = new KeybindStore(storage);

  // Q11 defaults
  assert.equal(store.resolveActionForMouseButton(2), 'ability2');
  assert.equal(store.resolveActionForMouseButton(0), null, 'LMB is primary attack, not rebindable');
  assert.equal(store.resolveActionForKey('ShiftLeft'), 'ability2');
  assert.equal(store.resolveActionForKey('ShiftRight'), 'ability2');
  assert.equal(store.resolveActionForKey('KeyE'), 'ability3');
  assert.equal(store.resolveActionForKey('Space'), 'ability3');
  assert.equal(store.resolveActionForKey('KeyR'), 'ultimate');
  assert.equal(store.resolveActionForKey('KeyF'), 'interact');
  assert.equal(store.resolveActionForKey('KeyG'), 'eventCard1');
  assert.equal(store.resolveActionForKey('KeyH'), 'eventCard2');
  // Q11 default G/H keeps 3/4 as non-conflicting alternate
  assert.equal(store.resolveActionForKey('Digit3'), 'eventCard1');
  assert.equal(store.resolveActionForKey('Digit4'), 'eventCard2');

  // Held checks
  assert.equal(store.isActionHeld('ability2', new Set(['ShiftRight']), new Set()), true);
  assert.equal(store.isActionHeld('ability2', new Set(), new Set([2])), true);
  assert.equal(store.isActionHeld('ability2', new Set(), new Set()), false);
  assert.equal(store.isActionHeld('ability3', new Set(['Space']), new Set()), true);

  // Bind Ability 2 to Mouse4 (Mouse3) and Event Cards to 3/4
  store.setBinding('ability2', 'primary', 'Mouse3');
  store.setEventCardsPreset('34');
  assert.equal(store.resolveActionForMouseButton(3), 'ability2');
  assert.equal(store.resolveActionForMouseButton(2), null);
  assert.equal(store.isActionHeld('ability2', new Set(), new Set([3])), true);
  assert.equal(store.resolveActionForKey('Digit3'), 'eventCard1');
  assert.equal(store.resolveActionForKey('Digit4'), 'eventCard2');
  assert.equal(store.resolveActionForKey('KeyG'), null);
  assert.equal(store.resolveActionForKey('KeyH'), null);
}

// 8. One-click Reset to Defaults restores exact Q11 bindings & persists both storage keys
{
  const storage = createMemoryStorage();
  const store = new KeybindStore(storage);

  store.setBinding('ability2', 'primary', 'Mouse3');
  store.setBinding('ultimate', 'primary', 'KeyT');
  store.setBinding('interact', 'primary', 'KeyV');
  store.setEventCardsPreset('34');
  store.setCastMode('instant');
  assert.equal(store.isDefaultProfile(), false);

  const reset = store.resetToDefaults();
  assert.deepEqual(reset, Q11_DEFAULT_KEYBINDS);
  assert.equal(store.isDefaultProfile(), true);
  assert.equal(storage.getItem(CAST_MODE_STORAGE_KEY), 'hybrid');

  // Verify reloaded store also has exact Q11 defaults
  const reloaded = new KeybindStore(storage);
  assert.deepEqual(reloaded.getProfile(), Q11_DEFAULT_KEYBINDS);
  assert.deepEqual(reloaded.getActionBarKeycaps(), {
    lmb: 'LMB',
    q: 'Q',
    w: 'RMB',
    e: 'E',
    r: 'R',
  });
  assert.equal(reloaded.getInteractKeycap(), 'F');
  assert.deepEqual(reloaded.getEventCardKeycaps(), ['G', 'H']);
}

// 9. Key normalization & keycap formatting helpers
{
  assert.equal(normalizeKeyCode('RMB'), 'Mouse2');
  assert.equal(normalizeKeyCode('Mouse4'), 'Mouse3');
  assert.equal(normalizeKeyCode('ShiftRight'), 'Shift');
  assert.equal(formatKeycap('Mouse2'), 'RMB');
  assert.equal(formatKeycap('Mouse3'), 'M4');
  assert.equal(formatKeycap('Shift'), 'SHIFT');
  assert.equal(formatKeycap('Space'), 'SPACE');
  assert.equal(formatKeycap('KeyE'), 'E');
  assert.equal(formatKeycap('Digit3'), '3');
}

console.log('KeybindStore: ok');
