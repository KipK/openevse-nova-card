// `npm run screenshots`: takes the pictures of the README and the guides from the demo, with made-up values.
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const PORT = '8128';
const server = spawn(process.execPath, ['build.mjs', '--serve'], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(resolve => server.stdout.once('data', resolve));
const browser = await chromium.launch();

async function shoot(name, scenario, { theme = 'light', size = 'narrow', language = 'en', open, then, width = size === 'wide' ? 792 : 392, height = open ? 660 : 900 } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width > 1000 ? 1.5 : 2 });
  await page.clock.setFixedTime(new Date('2026-12-26T18:00:00+01:00'));
  await page.goto(`http://127.0.0.1:${PORT}/?only=${scenario}&theme=${theme}&size=${size}&language=${language}`);
  await page.addStyleTag({ content: ':root { background: none !important; } form, h1 { display: none !important; }' });
  const card = page.locator('openevse-nova-card');
  await card.locator('.facts, .reason').first().waitFor();
  const path = `docs/images/${name}.png`;
  if (open) {
    await card.getByRole('button', { name: open }).click();
    if (then) await card.getByRole('button', { name: then }).click();
    await page.screenshot({ path });
  } else {
    await card.screenshot({ path, omitBackground: true });
  }
  await page.close();
}

const jobs = [
  ['card-en', 'all'], ['card-fr', 'all', { language: 'fr' }], ['card-dark', 'all', { theme: 'dark' }],
  ['wide-light', 'all', { size: 'wide' }], ['wide-dark', 'all', { size: 'wide', theme: 'dark' }],
  ...['unplugged', 'charging', 'schedule', 'badge', 'shedding', 'paused', 'boost', 'reached', 'fault', 'offline', 'readonly', 'solar-unplugged'].map(id => [`state-${id}`, id]),
  ['window-mode', 'all', { open: /^Mode/ }], ['window-limit', 'all', { open: /^Limits/ }], ['window-current', 'limits', { open: /^Limits/, then: /^Lower the current/ }], ['window-details', 'all', { open: 'Details', width: 1100, height: 620 }],
];
try {
  while (jobs.length) await Promise.all(jobs.splice(0, 4).map(job => shoot(...job)));
} finally {
  await browser.close();
  server.kill();
}
