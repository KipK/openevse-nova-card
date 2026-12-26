import { FakeHome, type Options, type Values } from '../demo/fake-hass.ts';
import { Texts } from '../src/i18n.ts';
import { Arrivals, Reader } from '../src/reader.ts';
import { lookupEntities } from '../src/registry.ts';
import { buildView } from '../src/view.ts';

/** Without the no-break spaces of French. */
export const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

export async function setup(options: Options = {}, values: Values = {}, language = 'fr') {
  const home = new FakeHome();
  const charger = home.add('one', 'Garage', options, values);
  const texts = new Texts(language);
  const arrivals = new Arrivals();
  const read = async (nowMs = Date.now()) => new Reader(home.hass, await lookupEntities(home.hass, 'one'), nowMs, arrivals);
  const view = async (nowMs = Date.now()) => {
    const built = buildView(await read(nowMs), texts, nowMs, 'Europe/Paris');
    return { ...built, reason: plain(built.reason) };
  };
  return { home, charger, texts, read, view };
}
