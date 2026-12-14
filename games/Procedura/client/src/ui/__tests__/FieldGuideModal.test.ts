import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FieldGuideModal,
  buildFieldGuideData,
  isDevTelemetryEnabled,
  renderFieldGuideMarkup,
} from '../FieldGuideModal.js';
import { getMasteryStats, resetMetaProfileCache } from '../MetaProgressionStore.js';

// 1. Canonical rules truth in buildFieldGuideData()
{
  const data = buildFieldGuideData();
  assert.equal(data.act1Range, '0:00–4:30');
  assert.equal(data.drawbridgeTime, '4:30');
  assert.equal(data.act2Range, '4:30–12:00');
  assert.equal(data.act3Range, '12:00–15:00');
  assert.equal(data.hardCapTime, '15:00');

  assert.equal(data.activeDeckCount, 4);
  assert.equal(data.archetypesPerDeck, 12);
  assert.equal(data.cardsPerShoe, 18);
  assert.equal(data.totalArchetypes, 48);
  assert.equal(data.acesPerDeck, 4);
  assert.equal(data.decks.length, 4);

  assert.equal(data.mapSocketCount, 19);
  assert.equal(data.mapTileCap, 17);
  assert.equal(data.mapChasmCount, 2);

  assert.equal(data.boardingPassSec, 3.5);
  assert.equal(data.stealChannelSec, 6.5);
  assert.deepEqual(data.objectiveTimesFormatted, ['5:00', '7:30', '10:00']);

  const allKeys = data.controls.map((c) => c.keys).join(' ');
  for (const requiredKey of ['WASD', 'LMB', 'RMB', 'Q', 'E', 'R', 'F', 'K', 'B', 'G', 'H', '1', '2']) {
    assert.ok(allKeys.includes(requiredKey), `Expected keybind ${requiredKey} in Field Guide controls`);
  }
  console.log('PASS 1: Field Guide rules data matches shared balance config');
}

// 2. Rendered 3-panel markup truth & zero stale strings
{
  const html = renderFieldGuideMarkup();
  assert.ok(html.includes('data-fg-panel="pacing"'), 'Panel I (pacing) rendered');
  assert.ok(html.includes('data-fg-panel="decks"'), 'Panel II (decks) rendered');
  assert.ok(html.includes('data-fg-panel="extraction"'), 'Panel III (extraction) rendered');
  assert.ok(html.includes('0:00–4:30'), 'Act 1 timer rendered');
  assert.ok(html.includes('4:30–12:00'), 'Act 2 timer rendered');
  assert.ok(html.includes('12:00–15:00'), 'Act 3 timer rendered');
  assert.ok(html.includes('19-Tile Diamond'), '19-tile diamond rendered');
  assert.ok(html.includes('17-tile cap'), '17-tile cap rendered');
  assert.ok(html.includes('4 Decks &middot; 48'), '4 decks / 48 archetypes rendered');
  assert.ok(html.includes('3.5s'), '3.5s Boarding Pass channel rendered');
  assert.ok(html.includes('6.5s'), '6.5s Unassisted Steal channel rendered');

  const forbidden = [
    ['0', '108'].join('/'),
    ['0', '108'].join(' / '),
    ['15', 'Tile'].join('-'),
    ['03', '30'].join(':'),
    ['1', '22'].join('/'),
    ['12', '22'].join('/'),
    ['Central', 'Fountain', 'Zeppelin'].join(' '),
    ['Farmer', 'Meta'].join(' '),
    ['Saboteur', 'Meta'].join(' '),
  ];
  for (const stale of forbidden) {
    assert.ok(!html.includes(stale), `Field Guide must not contain stale copy "${stale}"`);
  }
  console.log('PASS 2: Field Guide 3-panel markup verified');
}

// 3. FieldGuideModal open/close & collapsible panels lifecycle (never auto-opens)
{
  type Listener = (ev: { target?: unknown }) => void;

  class FakeElement {
    public id = '';
    public innerHTML = '';
    public textContent = '';
    public dataset: Record<string, string> = {};
    public offsetWidth = 0;
    public readonly classes = new Set<string>();
    public readonly attrs = new Map<string, string>();
    public readonly listeners = new Map<string, Listener[]>();
    public readonly children: FakeElement[] = [];

    public get className(): string {
      return Array.from(this.classes).join(' ');
    }
    public set className(val: string) {
      this.classes.clear();
      for (const c of val.split(/\s+/).filter(Boolean)) this.classes.add(c);
    }

    public readonly classList = {
      add: (...names: string[]) => names.forEach((n) => this.classes.add(n)),
      remove: (...names: string[]) => names.forEach((n) => this.classes.delete(n)),
      contains: (name: string) => this.classes.has(name),
      toggle: (name: string, force?: boolean) => {
        const next = force === undefined ? !this.classes.has(name) : force;
        if (next) this.classes.add(name);
        else this.classes.delete(name);
      },
    };

    public appendChild(child: FakeElement): FakeElement {
      this.children.push(child);
      return child;
    }

    public setAttribute(k: string, v: string): void {
      this.attrs.set(k, v);
    }

    public addEventListener(ev: string, fn: Listener): void {
      const list = this.listeners.get(ev) ?? [];
      list.push(fn);
      this.listeners.set(ev, list);
    }

    public click(): void {
      for (const fn of this.listeners.get('click') ?? []) fn({ target: this });
    }

    public querySelector(_sel: string): FakeElement | null {
      return null;
    }

    public querySelectorAll(_sel: string): FakeElement[] {
      return [];
    }
  }

  const hadDocument = 'document' in globalThis;
  const prevDocument = (globalThis as { document?: unknown }).document;

  const modalInner = new FakeElement();
  const toggleAllBtn = new FakeElement();
  const closeBtn = new FakeElement();
  const panels: Record<string, FakeElement> = {
    pacing: new FakeElement(),
    decks: new FakeElement(),
    extraction: new FakeElement(),
  };
  const toggleBtns: Record<string, FakeElement> = {
    pacing: new FakeElement(),
    decks: new FakeElement(),
    extraction: new FakeElement(),
  };
  for (const id of ['pacing', 'decks', 'extraction']) {
    toggleBtns[id].dataset.fgToggle = id;
    toggleBtns[id].setAttribute('aria-expanded', 'true');
  }

  const backdrop = new FakeElement();
  backdrop.querySelector = (sel: string): FakeElement | null => {
    if (sel === '.field-guide-modal') return modalInner;
    if (sel === '[data-fg-action="toggle-all"]') return toggleAllBtn;
    if (sel === '[data-fg-action="close"]') return closeBtn;
    const pm = sel.match(/^\[data-fg-panel="([^"]+)"\]$/);
    if (pm) return panels[pm[1]] ?? null;
    const tm = sel.match(/^\[data-fg-toggle="([^"]+)"\]$/);
    if (tm) return toggleBtns[tm[1]] ?? null;
    return null;
  };
  backdrop.querySelectorAll = (sel: string): FakeElement[] => {
    if (sel === '[data-fg-toggle]') return Object.values(toggleBtns);
    return [];
  };

  const fakeBody = new FakeElement();
  (globalThis as { document?: unknown }).document = {
    createElement: () => backdrop,
    body: fakeBody,
  };

  try {
    const guide = new FieldGuideModal(fakeBody as unknown as HTMLElement);
    // Must start closed & hidden (zero auto-popups!)
    assert.equal(guide.isOpen(), false, 'FieldGuideModal must start closed');
    assert.equal(backdrop.classList.contains('hidden'), true, 'Backdrop starts hidden');

    guide.open();
    assert.equal(guide.isOpen(), true);
    assert.equal(backdrop.classList.contains('hidden'), false);
    assert.equal(modalInner.classList.contains('field-guide-modal--enter'), true);

    // Individual panel collapse / expand
    toggleBtns.pacing.click();
    assert.equal(guide.isPanelCollapsed('pacing'), true);
    assert.equal(panels.pacing.classList.contains('is-collapsed'), true);
    assert.equal(toggleBtns.pacing.attrs.get('aria-expanded'), 'false');

    // Collapse all -> Expand all
    toggleAllBtn.click();
    assert.equal(guide.isPanelCollapsed('decks'), true);
    assert.equal(guide.isPanelCollapsed('extraction'), true);
    assert.equal(toggleAllBtn.textContent, 'Expand All');

    toggleAllBtn.click();
    assert.equal(guide.isPanelCollapsed('pacing'), false);
    assert.equal(guide.isPanelCollapsed('decks'), false);
    assert.equal(guide.isPanelCollapsed('extraction'), false);
    assert.equal(toggleAllBtn.textContent, 'Collapse All');

    // Close button closes modal
    closeBtn.click();
    assert.equal(guide.isOpen(), false);
    assert.equal(backdrop.classList.contains('hidden'), true);
  } finally {
    if (!hadDocument) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  }
  console.log('PASS 3: FieldGuideModal open/close & collapsible panel controls verified');
}

// 4. Dev Telemetry Gate (?dev=1)
{
  assert.equal(isDevTelemetryEnabled(''), false);
  assert.equal(isDevTelemetryEnabled('?room=ABYS'), false);
  assert.equal(isDevTelemetryEnabled('?dev=0'), false);
  assert.equal(isDevTelemetryEnabled('?dev=true'), false);
  assert.equal(isDevTelemetryEnabled('?dev=1'), true);
  assert.equal(isDevTelemetryEnabled('?room=ABYS&dev=1&fastMatch=1'), true);
  console.log('PASS 4: Dev Telemetry ?dev=1 query gate verified');
}

// 5. Codex mastery total = 48 (4 decks x 12 archetypes) & CSS/HTML static checks
{
  resetMetaProfileCache();
  assert.equal(getMasteryStats().total, 48, 'Codex mastery total must be 48 archetypes');

  const css = readFileSync(resolve('client/src/styles/field-guide.css'), 'utf8');
  assert.ok(css.includes('var(--z-modal'), 'field-guide.css must use --z-modal layering');
  assert.ok(css.includes('#120e0a'), 'field-guide.css must use canonical #120E0A warm soot-slate');
  assert.ok(!/opacity\s*:\s*0\b/.test(css), 'field-guide.css must not use opacity: 0 fade-ins');

  const indexHtml = readFileSync(resolve('client/index.html'), 'utf8');
  assert.ok(indexHtml.includes('id="btn-lobby-field-guide"'), 'Lobby header Field Guide trigger present');
  assert.ok(indexHtml.includes('id="btn-hud-field-guide"'), 'In-match utility drawer Field Guide trigger present');
  assert.ok(
    /id="btn-lobby-export-telemetry"[^>]*class="[^"]*\bhidden\b/.test(indexHtml),
    'Lobby Telemetry button must start hidden by default'
  );
  console.log('PASS 5: Codex total (48), CSS tokens/no-opacity-fade, and HTML triggers verified');
}

console.log('ALL FIELD GUIDE & COPY TRUTH TESTS PASSED');
