import '../src/card.ts';
import type { NovaCard } from '../src/card.ts';
import { FakeHome } from './fake-hass.ts';
import { scenarios } from './scenarios.ts';

/** Home Assistant brings this element. */
if (!customElements.get('ha-card')) {
  customElements.define('ha-card', class extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>:host { display: block; background: var(--card-background-color); border: 1px solid var(--divider-color); border-radius: 12px; }</style><slot></slot>`;
    }
  });
}

const homes: FakeHome[] = [];
const main = document.querySelector('main')!;
const show = (title: string, home: FakeHome, ids: string[]) => {
  homes.push(home);
  const section = document.createElement('section');
  section.innerHTML = `<h1></h1>`;
  section.querySelector('h1')!.textContent = title;
  for (const id of ids) {
    const card = document.createElement('openevse-nova-card') as NovaCard;
    card.setConfig({ type: 'custom:openevse-nova-card', device_id: id });
    home.subscribe(hass => { card.hass = hass; });
    section.append(card);
  }
  main.append(section);
};

const query = new URLSearchParams(location.search);
const only = query.get('only');
for (const { id, name, options, values, offline } of scenarios) {
  if (only && only !== id) continue;
  const home = new FakeHome();
  const charger = home.add(id, 'Garage', options, values);
  charger.online = !offline;
  if (id === 'refused') charger.pausedAt = Date.now();
  home.publish();
  show(name, home, [id]);
}
if (!only || only === 'two') {
  const home = new FakeHome();
  home.add('one', 'Garage', {}, scenarios[0]!.values);
  home.add('two', 'Allée', {}, scenarios[1]!.values);
  show('Deux bornes', home, ['one', 'two']);
}

const apply = () => {
  const data = new FormData(document.querySelector('form')!);
  document.documentElement.classList.toggle('dark', data.get('theme') === 'dark');
  document.documentElement.lang = String(data.get('language'));
  main.classList.toggle('wide', data.get('size') === 'wide');
  for (const home of homes) {
    home.dark = data.get('theme') === 'dark';
    home.language = String(data.get('language'));
    home.publish();
  }
};
for (const name of ['theme', 'language', 'size']) {
  const value = query.get(name);
  if (value) document.querySelector<HTMLSelectElement>(`[name=${name}]`)!.value = value;
}
document.querySelector('form')!.addEventListener('change', apply);
apply();
Object.assign(window, { homes });
