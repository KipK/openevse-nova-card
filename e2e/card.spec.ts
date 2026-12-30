import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { FakeHome } from '../demo/fake-hass.ts';

declare const homes: FakeHome[];
const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');

async function open(page: Page, only: string, query = ''): Promise<Locator> {
  await page.goto(`/?only=${only}${query}`);
  const card = page.locator('openevse-nova-card').first();
  await expect(card.locator('h2')).not.toHaveText('Chargement…');
  return card;
}
const calls = (page: Page) => page.evaluate(() => homes[0]!.calls.map(({ service, data }) => [service, data]));
const height = (card: Locator) => card.evaluate(element => element.getBoundingClientRect().height);

for (const [size, width] of [['narrow', 320], ['narrow', 360], ['narrow', 412], ['wide', 800]] as const) {
  for (const language of ['fr', 'en']) {
    test(`one height for each configuration, ${width} px, ${language}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/?size=${size}&language=${language}`);
      await expect(page.locator('h2', { hasText: /Chargement|Loading/ })).toHaveCount(0);
      const heights = await page.evaluate(() => {
        const found: Record<string, number[]> = { commands: [], readonly: [] };
        for (const card of document.querySelectorAll('openevse-nova-card')) {
          const body = card.shadowRoot!.querySelector('.body')!;
          found[body.classList.contains('readonly') ? 'readonly' : 'commands']!.push(Math.round(card.getBoundingClientRect().height));
        }
        return found;
      });
      expect(new Set(heights['commands']).size, JSON.stringify(heights)).toBe(1);
      expect(new Set(heights['readonly']).size, JSON.stringify(heights)).toBe(1);
      expect(heights['readonly']![0]).toBeLessThan(heights['commands']![0]!);
      const cut = await page.evaluate(() => [...document.querySelectorAll('openevse-nova-card')].flatMap(card =>
        [...card.shadowRoot!.querySelectorAll('.tile span, .tile b, .facts dt, .facts dd, .head span')].filter(part => part.scrollWidth > part.clientWidth + 1)
          .map(part => part.textContent)));
      expect(cut).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

test('keeps its height through a pause, a refusal, a fault and a loss of power', async ({ page }) => {
  const card = await open(page, 'charging');
  const before = await height(card);
  await card.getByRole('button', { name: 'Mettre en pause' }).click();
  await expect(card.locator('.reason')).toHaveText('Pause demandée…');
  expect(await height(card)).toBe(before);
  await expect(card.locator('h2')).toHaveText('Charge en pause');
  await card.getByRole('button', { name: 'Reprendre' }).click();
  await expect(card.locator('.reason')).toContainText('Reprise refusée');
  expect(await height(card)).toBe(before);
  await expect(card.getByRole('button', { name: 'Reprendre' })).toBeDisabled();
  await page.evaluate(() => homes[0]!.chargers[0]!.set({ status: 'fault', fault_code: 6 }));
  await expect(card.locator('h2')).toHaveText('Défaut de la borne');
  expect(await height(card)).toBe(before);
  await page.evaluate(() => { homes[0]!.chargers[0]!.online = false; homes[0]!.publish(); });
  await expect(card.locator('h2')).toHaveText('Borne hors ligne');
  // The mark of Nova stays beside the name, with nothing else on the line.
  expect((await card.locator('.name').boundingBox())!.x - (await card.locator('.logo').boundingBox())!.x).toBeLessThan(40);
  await expect(card.getByRole('button')).toHaveCount(0);
  expect(await height(card)).toBe(before);
});

test('the current stands under the power, which stays in place without it', async ({ page }) => {
  const card = await open(page, 'charging');
  const power = card.locator('.power');
  await expect(power).toContainText('3,8 kW');
  await expect(power.locator('.amps')).toContainText('15,8 A');
  // "kW" says what the figure is: the word is for screen readers only.
  await expect(card.locator('.facts dt')).toHaveText(['Énergie', 'Durée']);
  expect((await power.locator('.sr').first().boundingBox())!.width).toBeLessThanOrEqual(1);
  expect((await power.locator('.amps').boundingBox())!.y).toBeGreaterThan((await power.locator('small').boundingBox())!.y);
  const places = async () => [await height(card), (await power.locator('small').boundingBox())!.y];
  const before = await places();
  await page.evaluate(() => homes[0]!.chargers[0]!.set({ current: null }));
  await expect(power.locator('.amps')).toHaveText('');
  expect(await places()).toEqual(before);
  await page.evaluate(() => homes[0]!.chargers[0]!.set({ status: 'paused', current: 0, power: 0 }));
  await expect(power).toHaveCount(0);
  expect(await height(card)).toBe(before[0]);
});

test('the current limit goes out once, when the slider is released', async ({ page }) => {
  const card = await open(page, 'charging');
  const slider = card.getByRole('slider');
  const box = (await slider.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 8, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y, { steps: 8 });
  await expect(card.locator('.top b')).toHaveText('11 A');
  expect(await calls(page)).toEqual([]);
  // News from the charger must not move the slider under the finger.
  await page.evaluate(() => homes[0]!.chargers[0]!.set({ power: 3000 }));
  await expect(card.locator('.top b')).toHaveText('11 A');
  await page.mouse.up();
  await expect(card.locator('.reason')).toHaveText(/Limite de 11 A demandée/);
  expect(await calls(page)).toEqual([['set_value', { value: 11 }]]);
  await expect(card.locator('.reason')).toHaveCount(0);
  await expect(card.locator('.top b')).toHaveText('11 A');
  await page.evaluate(() => homes[0]!.chargers[0]!.set({ current_limit: 8 }));
  await expect(card.locator('.top b')).toHaveText('8 A');
});

test('starts without a badge, and says when the installer no longer allows it', async ({ page }) => {
  const card = await open(page, 'badge-free');
  const before = await height(card);
  const start = card.getByRole('button', { name: 'Démarrer sans badge' });
  // The option is turned off after the card showed the button.
  await page.evaluate(() => { homes[0]!.chargers[0]!.next = { reason: 'gate_closed', extra: { gates: ['rfid'] } }; });
  await start.click();
  await expect(card.locator('.reason')).toHaveText('Charge bloquée : Badge requis.');
  expect(await height(card)).toBe(before);
  await start.click();
  await expect(card.locator('h2')).toHaveText('Charge en cours');
  expect(await calls(page)).toEqual([['turn_on', {}], ['turn_on', {}]]);
  await expect(card.getByRole('button', { name: 'Mettre en pause' })).toBeVisible();
  expect(await height(card)).toBe(before);
});

for (const [name, lose] of [
  ['offline', () => { homes[0]!.chargers[0]!.online = false; homes[0]!.publish(); }],
  ['a fault', () => { homes[0]!.chargers[0]!.set({ status: 'fault' }); }],
  ['no more commands', () => { homes[0]!.chargers[0]!.options = { commands: false }; homes[0]!.publish(); }],
  ['Home Assistant lost', () => { homes[0]!.connected = false; homes[0]!.publish(); }],
] as const) {
  test(`a slider that disappears sends nothing: ${name}`, async ({ page }) => {
    const card = await open(page, 'charging');
    const box = (await card.getByRole('slider').boundingBox())!;
    await page.mouse.move(box.x + box.width - 8, box.y + 22);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 22, { steps: 4 });
    await expect(card.locator('.top b')).toHaveText('11 A');
    await page.evaluate(lose);
    await expect(card.getByRole('slider')).toHaveCount(0);
    await page.mouse.up();
    // The same with a key whose value waits, then everything comes back.
    await page.evaluate(() => { const [home] = homes; const [charger] = home!.chargers; home!.connected = true; charger!.online = true; charger!.options = {}; charger!.set({ status: 'charging' }); });
    await expect(card.locator('.top b')).toHaveText('16 A');
    await card.getByRole('slider').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(card.locator('.top b')).toHaveText('15 A');
    await page.evaluate(lose);
    await page.waitForTimeout(1200);
    expect(await calls(page)).toEqual([]);
  });
}

test('a tap on the slider while the answer is awaited sends nothing more', async ({ page }) => {
  const card = await open(page, 'charging');
  await page.evaluate(() => { homes[0]!.delayMs = 1500; });
  const box = (await card.getByRole('slider').boundingBox())!;
  const x = box.x + 8 + (box.width - 16) / 2;
  await page.mouse.click(x, box.y + 22);
  await page.waitForTimeout(100);
  await page.mouse.click(x, box.y + 22);
  await page.waitForTimeout(200);
  expect(await calls(page)).toEqual([['set_value', { value: 11 }]]);
});

test('arrow keys send one value, after the last key', async ({ page }) => {
  const card = await open(page, 'charging');
  await card.getByRole('slider').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  expect(await calls(page)).toEqual([]);
  await expect(card.locator('.reason')).toHaveText(/Limite de 12 A demandée/);
  expect(await calls(page)).toEqual([['set_value', { value: 12 }]]);
});

test('a refused limit puts the slider back', async ({ page }) => {
  const card = await open(page, 'charging');
  await page.evaluate(() => { homes[0]!.chargers[0]!.next = { reason: 'busy' }; });
  await card.getByRole('slider').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(card.locator('.reason')).toHaveText('La borne est occupée. Réessayez.');
  await expect(card.locator('.top b')).toHaveText('16 A');
  await expect(card.getByRole('slider')).toHaveValue('16');
});

test('sets and removes a battery limit', async ({ page }) => {
  const card = await open(page, 'all');
  await card.getByRole('button', { name: /^Limites/ }).click();
  const dialog = card.getByRole('dialog');
  await expect(dialog.getByText('Voiture : 90 %')).toBeVisible();
  await dialog.getByRole('button', { name: 'Énergie' }).click();
  await expect(dialog.getByRole('slider')).toHaveAttribute('min', '1');
  await dialog.getByRole('button', { name: 'Durée', exact: true }).click();
  await expect(dialog.getByRole('slider')).toHaveAttribute('min', '5');
  await dialog.getByRole('button', { name: 'Batterie' }).click();
  await dialog.getByRole('button', { name: /Augmenter/ }).click();
  await dialog.getByRole('button', { name: 'Appliquer la limite' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card.locator('.gauge')).toContainText('64 / 81 %');
  await card.getByRole('button', { name: /^Limites/ }).click();
  await dialog.getByRole('button', { name: 'Enlever la limite' }).click();
  await expect(card.getByRole('button', { name: /^Limites/ })).toContainText('Aucune');
  expect(await calls(page)).toEqual([['set_value', { value: 81 }], ['press', {}]]);
});

test('changes the mode, and starts then stops a Boost', async ({ page }) => {
  const card = await open(page, 'schedule');
  await card.getByRole('button', { name: 'Boost' }).click();
  await expect(card.getByRole('slider', { name: 'Durée' })).toHaveAttribute('min', '15');
  await card.getByRole('button', { name: 'Démarrer' }).click();
  await expect(card.getByRole('button', { name: /Arrêter le Boost/ })).toContainText('encore 2 h');
  await card.getByRole('button', { name: /Arrêter le Boost/ }).click();
  await expect(card.getByRole('button', { name: 'Boost', exact: true })).toBeVisible();
  await card.getByRole('button', { name: /^Mode/ }).click();
  await card.getByRole('button', { name: /^Normal/ }).click();
  await expect(card.getByRole('button', { name: /^Mode/ })).toContainText('Normal');
  expect((await calls(page)).map(call => call[0])).toEqual(['set_value', 'press', 'select_option']);
});

test('sets a temporary limit with two sliders', async ({ page }) => {
  const card = await open(page, 'charging');
  await card.getByRole('button', { name: /^Limites/ }).click();
  await card.getByRole('button', { name: /^Réduire le courant/ }).click();
  await expect(card.getByRole('dialog').getByRole('slider')).toHaveCount(2);
  for (let i = 0; i < 3; i++) await card.getByRole('button', { name: 'Diminuer : Courant' }).click();
  await card.getByRole('button', { name: 'Appliquer la limite' }).click();
  await expect(card.locator('.reason')).toHaveText('Courant réduit à 8 A, encore 2 h.');
  expect(await calls(page)).toEqual([['set_value', { value: '8000 7200' }]]);
  const tile = card.getByRole('button', { name: /^Limites/ });
  await expect(tile).toContainText('8 A · 2 h');
  // It opens on the limit in force, and removes that one only.
  await tile.click();
  await expect(card.getByRole('button', { name: /^Réduire le courant/ })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: 'Enlever la limite' }).click();
  await expect(tile).toContainText('Aucune');
});

test('follows options that come and go, and closes a window that lost its subject', async ({ page }) => {
  const card = await open(page, 'charging');
  await page.evaluate(() => { homes[0]!.chargers[0]!.options = { solar: true }; homes[0]!.chargers[0]!.set({ charging_mode: 'solar' }); });
  await card.getByRole('button', { name: 'Boost' }).click();
  await expect(card.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => { homes[0]!.chargers[0]!.options = { commands: false }; homes[0]!.publish(); });
  await expect(card.getByRole('dialog')).toHaveCount(0);
  await expect(card.getByRole('button')).toHaveCount(1);
  await page.evaluate(() => { homes[0]!.chargers[0]!.options = { solar: true }; homes[0]!.publish(); });
  await expect(card.getByRole('button', { name: 'Boost' })).toBeVisible();
  await expect(card.getByRole('dialog')).toHaveCount(0);
});

for (const [width, height] of [[1366, 650], [1920, 950]] as const) {
  test(`all the details fit without scrolling, ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const card = await open(page, 'all');
    await card.getByRole('button', { name: 'Détails' }).click();
    expect(await card.getByRole('dialog').evaluate(dialog => [dialog.scrollHeight - dialog.clientHeight, dialog.scrollWidth - dialog.clientWidth])).toEqual([0, 0]);
  });
}

test('Escape closes the window and gives the focus back', async ({ page }) => {
  const card = await open(page, 'charging');
  const mode = card.getByRole('button', { name: /^Mode/ });
  await mode.focus();
  await page.keyboard.press('Enter');
  await expect(card.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card.getByRole('dialog')).toHaveCount(0);
  await expect(mode).toBeFocused();
});

test('two cards do not mix their chargers', async ({ page }) => {
  await open(page, 'two');
  const second = page.locator('openevse-nova-card').nth(1);
  await second.getByRole('button', { name: 'Reprendre' }).click();
  await expect(second.locator('h2')).toHaveText('Charge en cours');
  expect(await page.evaluate(() => homes[0]!.calls.map(call => call.entityId))).toEqual(['switch.nova_000002_charge_enabled']);
});

test('a card moved on the page goes on', async ({ page }) => {
  const card = await open(page, 'charging');
  await card.evaluate(element => { const parent = element.parentElement!; element.remove(); parent.append(element); });
  await page.evaluate(() => homes[0]!.chargers[0]!.set({ power: 1000 }));
  await expect(card.locator('.power')).toContainText('1 kW');
});

test('says when the page lost Home Assistant, and when no charger is chosen', async ({ page }) => {
  const card = await open(page, 'charging');
  await page.evaluate(() => { homes[0]!.connected = false; homes[0]!.publish(); });
  await expect(card.locator('h2')).toHaveText('Connexion perdue');
  await page.evaluate(() => { homes[0]!.connected = true; homes[0]!.publish(); });
  await expect(card.locator('h2')).toHaveText('Charge en cours');
  for (const [id, title] of [['', 'Choisissez une borne'], ['lamp', 'Borne introuvable']] as const) {
    await card.evaluate((element, device_id) => (element as unknown as { setConfig(config: object): void }).setConfig({ type: 'x', device_id }), id);
    await expect(card.locator('h2')).toHaveText(title);
  }
});

test('the editor asks for the device and nothing else', async ({ page }) => {
  await open(page, 'charging');
  const editor = await page.evaluate(() => {
    const card = customElements.get('openevse-nova-card') as unknown as { getConfigForm(): { schema: unknown }; getStubConfig(hass: unknown): unknown };
    const [entry] = (window as unknown as { customCards: { getEntitySuggestion(hass: unknown, id: string): unknown }[] }).customCards;
    const { hass } = homes[0]!;
    return { schema: card.getConfigForm().schema, stub: card.getStubConfig(hass),
      ours: entry!.getEntitySuggestion(hass, 'sensor.nova_000001_status'), other: entry!.getEntitySuggestion(hass, 'light.kitchen') };
  });
  expect(editor).toEqual({
    schema: [{ name: 'device_id', required: true, selector: { device: { filter: { integration: 'mqtt', manufacturer: 'OpenEVSE', model: 'Nova' } } } }],
    stub: { device_id: 'charging' }, ours: { config: { type: 'custom:openevse-nova-card', device_id: 'charging' } }, other: null,
  });
});

for (const theme of ['light', 'dark']) {
  test(`no accessibility error, ${theme}`, async ({ page }) => {
    await page.goto(`/?theme=${theme}`);
    await expect(page.locator('h2', { hasText: 'Chargement' })).toHaveCount(0);
    await page.evaluate(axe);
    const run = () => page.evaluate(async () => {
      const result = await (window as unknown as { axe: { run(target: object, options: object): Promise<{ violations: { id: string; nodes: { html: string; failureSummary?: string }[] }[] }> } })
        .axe.run({ include: 'main' }, { rules: { 'heading-order': { enabled: false }, region: { enabled: false } } });
      return result.violations.map(({ id, nodes }) => [id, nodes.length, nodes[0]!.html.slice(0, 160), nodes[0]!.failureSummary]);
    });
    expect(await run()).toEqual([]);
    const card = page.locator('openevse-nova-card').nth(4);
    for (const name of ['Détails', /^Limites/, /^Mode/]) {
      await card.getByRole('button', { name }).first().click();
      expect(await run()).toEqual([]);
      await card.getByRole('button', { name: 'Fermer' }).click();
    }
  });
}
