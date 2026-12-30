import { describe, expect, it } from 'vitest';
import type { Options, Values } from '../demo/fake-hass.ts';
import { scenarios } from '../demo/scenarios.ts';
import { buildDetails } from '../src/details.ts';
import { plain, setup } from './helpers.ts';

const scenario = (id: string) => {
  const { options, values } = scenarios.find(one => one.id === id)!;
  return setup(options, values);
};
const paused = { status: 'paused', charging: false, current: 0, power: 0 };

describe('state line', () => {
  it.each([
    ['charging', 'ok', 'Charge en cours', '', 'pause'],
    ['paused', 'info', 'Charge en pause', 'Mise en pause par l’utilisateur.', 'resume'],
    ['shedding', 'warn', 'Charge en cours', 'Courant réduit à 9 A pour protéger la maison.', 'pause'],
    ['all', 'ok', 'Charge en cours', 'Suit le soleil : jusqu’à 11 A.', 'pause'],
    ['reached', 'info', 'Charge en pause', 'Arrêtée après 10 kWh, comme prévu. Débrancher enlève la limite.', 'resume_unlimited'],
    ['boost', 'ok', 'Charge en cours', 'Boost : encore 1 h 25.', 'pause'],
    ['fault', 'bad', 'Défaut de la borne', 'Code défaut du contrôleur : 6', null],
    ['link', 'bad', 'Contrôleur injoignable', 'Nova ne peut ni mesurer ni piloter la charge.', null],
    ['readonly', 'ok', 'Charge en cours', '', null],
    ['unplugged', 'idle', 'Véhicule débranché', '', null],
    ['badge', 'warn', 'Charge en pause', 'Présentez votre badge pour charger.', null],
    ['badge-free', 'warn', 'Charge en pause', 'Présentez votre badge pour charger.', 'badge_free'],
    ['badge-limit', 'warn', 'Charge en pause', 'Présentez votre badge pour charger.', 'badge_free_unlimited'],
    ['badge-reader', 'warn', 'Charge en pause', 'Le lecteur de badge ne répond pas.', null],
    ['badge-unplugged', 'idle', 'Véhicule débranché', '', null],
    ['short', 'ok', 'Charge en cours', 'Charge courte au branchement, à 8 A maximum.', 'pause'],
  ])('%s', async (id, tone, title, reason, main) => {
    const view = await (await scenario(id)).view();
    expect([view.tone, view.title, view.reason, view.main]).toEqual([tone, title, reason, main]);
  });

  it('gives no reason for a cap that takes nothing away', async () => {
    const view = await (await setup({}, { limited_by: 'installer' })).view();
    expect(view.reason).toBe('');
    expect(view.allowedA).toBeNull();
  });

  it.each([
    [{ limited_by: 'cable', permitted_current: 10 }, 'Le câble limite la charge à 10 A.'],
    [{ limited_by: 'user', permitted_current: 8, temporary_limit: 8, temporary_limit_left: 7200 }, 'Courant réduit à 8 A, encore 2 h.'],
    [{ limited_by: 'new_cap', permitted_current: 8 }, 'Courant limité à 8 A.'],
    [{ ...paused, pause_reason: 'min_off_time', resume_in: 20 }, 'Reprise dans 20 s.'],
    [{ ...paused, pause_reason: 'gate', closed_gates: 'firmware_update' }, 'Mise à jour du firmware en cours.'],
    [{ ...paused, pause_reason: 'gate', closed_gates: 'new_gate' }, 'La charge est actuellement bloquée.'],
  ])('%o', async (values, reason) => {
    expect((await (await setup({}, values)).view()).reason).toBe(reason);
  });

  it('of an older Nova: never offers Boost for a badge, and keeps a resume that the installer may allow', async () => {
    const { charger, view } = await setup({ solar: true }, { ...paused, charging_mode: 'solar', solar_state: 'waiting', limited_by: 'solar', permitted_current: 0,
      pause_reason: 'gate', closed_gates: 'below_minimum,rfid', charge_enabled: false });
    expect(await view()).toMatchObject({ main: null, boost: null, reason: 'Présentez votre badge pour charger.' });
    charger.set({ closed_gates: 'below_minimum', charge_enabled: true });
    expect(await view()).toMatchObject({ main: 'stay_paused', boost: 'offer' });
    charger.set({ closed_gates: 'rfid', charge_enabled: false, pause_reason: 'user_pause' });
    expect(await view()).toMatchObject({ main: 'resume', boost: null, reason: 'Présentez votre badge pour charger.' });
  });

  const solarWait = { charging_mode: 'solar', solar_state: 'waiting', limited_by: 'solar', permitted_current: 0, closed_gates: 'below_minimum,rfid' };
  it.each<[string, Options, Values, string | null]>([
    ['allowed', {}, {}, 'badge_free'],
    ['not allowed', {}, { remote_start: false }, null],
    ['not allowed, after a pause', {}, { remote_start: false, pause_reason: 'user_pause' }, null],
    ['after a pause', {}, { pause_reason: 'user_pause' }, 'badge_free'],
    ['just after an unknown badge', {}, { rfid: 'unknown_badge' }, 'badge_free'],
    ['with a reached limit', {}, { session_limit_kind: 'energy', session_limit_energy: 10, session_limit_reached: true, closed_gates: 'session_limit,rfid' }, 'badge_free_unlimited'],
    ['no car', {}, { vehicle_connected: false }, null],
    ['car not known', {}, { vehicle_connected: null }, null],
    ['reader failed', {}, { rfid: 'reader_error' }, null],
    ['settings damaged', {}, { rfid: 'settings_error' }, null],
    ['state not received yet', {}, { rfid: null }, null],
    ['mode Off', {}, { charging_mode: 'off', closed_gates: 'mode_off,rfid' }, 'normal'],
    ['waiting for the sun', { solar: true }, solarWait, 'badge_free'],
    ['waiting for the sun, no room in the house', { solar: true, shedding: true }, { ...solarWait, shedding_current: 0 }, null],
    ['no room in the house', { shedding: true }, { limited_by: 'load_shedding', permitted_current: 0, shedding_current: 0, closed_gates: 'below_minimum,rfid' }, null],
    ['waiting for a slot', { schedule: true }, { charging_mode: 'scheduled', closed_gates: 'schedule,rfid' }, 'badge_free'],
    ['commands not accepted', { commands: false }, {}, null],
    ['badge accepted', {}, { status: 'charging', rfid: 'granted', closed_gates: 'none', pause_reason: 'none', charge_enabled: true }, 'pause'],
  ])('start without a badge: %s', async (_, options, values, main) => {
    const { view } = await setup({ badge: true, ...options }, { ...paused, pause_reason: 'gate', closed_gates: 'rfid', charge_enabled: false, remote_start: true, ...values });
    const shown = await view();
    expect(shown.main).toBe(main);
    if (values['rfid'] !== 'granted') expect(shown.boost).toBeNull();
  });

  it.each([
    ['unknown_badge', 'Badge inconnu.'],
    ['reader_error', 'Le lecteur de badge ne répond pas.'],
    ['settings_error', 'Réglages des badges abîmés : à corriger dans Nova.'],
  ])('says %s, also without a car', async (rfid, reason) => {
    const { charger, view } = await setup({ badge: true }, { ...paused, pause_reason: 'gate', closed_gates: 'rfid', charge_enabled: false, rfid });
    expect(await view()).toMatchObject({ reason, tone: 'warn' });
    charger.set({ status: 'disconnected', vehicle_connected: false });
    expect(await view()).toMatchObject({ reason, tone: 'warn' });
  });

  it('asks for no badge without a car, and still says what else blocks', async () => {
    const { charger, view } = await setup({}, { ...paused, vehicle_connected: false, pause_reason: 'gate', closed_gates: 'rfid', charge_enabled: false });
    expect(await view()).toMatchObject({ reason: '', tone: 'info' });
    charger.set({ closed_gates: 'heartbeat_unavailable,rfid' });
    expect(await view()).toMatchObject({ reason: 'Signal de surveillance du contrôleur indisponible.', tone: 'warn' });
  });

  const short = 'Charge courte au branchement, à 8 A maximum.';
  it.each<[string, Options, Values, boolean]>([
    ['solar, the sun does not decide', { solar: true }, { charging_mode: 'solar' }, true],
    ['solar, the sun decides', { solar: true }, { charging_mode: 'solar', solar_state: 'following', limited_by: 'solar' }, false],
    ['Boost', { solar: true }, { charging_mode: 'solar', boost: true, boost_time: 60 }, false],
    ['solar turned off in Nova', {}, { charging_mode: 'solar' }, false],
    ['outside a slot', { schedule: true }, { charging_mode: 'scheduled' }, true],
    ['outside a slot, at a known 6 A of load shedding', { schedule: true, shedding: true }, { charging_mode: 'scheduled', limited_by: 'load_shedding', permitted_current: 6 }, true],
    ['time not known', { schedule: true }, { charging_mode: 'scheduled', schedule_in_slot: null }, true],
    ['in a slot', { schedule: true }, { charging_mode: 'scheduled', schedule_in_slot: true }, false],
    ['in a slot, goal reached', { schedule: true }, { charging_mode: 'scheduled', schedule_in_slot: true, schedule_goal_reached: true }, true],
    ['outside a slot, the sun decides', { schedule: true, solar: true }, { charging_mode: 'scheduled', solar_state: 'following', limited_by: 'solar' }, false],
    ['more than 8 A', { schedule: true }, { charging_mode: 'scheduled', permitted_current: 16 }, false],
    ['mode Normal', {}, {}, false],
    ['not charging', { schedule: true }, { ...paused, charging_mode: 'scheduled' }, false],
  ])('short charge at plug-in: %s', async (_, options, values, expected) => {
    const { view } = await setup(options, { limited_by: 'user', permitted_current: 8, ...values });
    expect((await view()).reason === short).toBe(expected);
  });

  it('says why load shedding pauses, and when somebody must act', async () => {
    const values = { ...paused, pause_reason: 'gate', closed_gates: 'below_minimum', limited_by: 'load_shedding', permitted_current: 0 };
    const { charger, view } = await setup({ shedding: true }, values);
    expect((await view()).reason).toBe('La maison consomme trop. Reprise automatique.');
    charger.set({ shedding_state: 'fallback', shedding_reason: 'input_stale' });
    expect((await view()).reason).toBe('Délestage : pas de valeur récente du compteur. Reprise automatique.');
    charger.set({ shedding_reason: 'no_source' });
    expect((await view()).reason).toBe('Délestage : aucune valeur du compteur configurée. À corriger dans les réglages de Nova.');
    expect((await view()).main).toBeNull();
  });

  it('waits for the sun with Boost first', async () => {
    const { charger, view } = await setup({ solar: true }, { ...paused, charging_mode: 'solar', pause_reason: 'gate', closed_gates: 'below_minimum',
      limited_by: 'solar', permitted_current: 0, solar_state: 'waiting' });
    const waiting = await view();
    expect(waiting.reason).toBe('Démarre seul avec assez de soleil. Boost charge tout de suite.');
    expect([waiting.main, waiting.boost, waiting.boostFirst]).toEqual(['stay_paused', 'offer', true]);
    charger.set({ solar_state: 'no_data', solar_reason: 'input_stale' });
    expect((await view()).reason).toBe('Charge solaire : pas de valeur récente du compteur.');
  });

  it('gives the hour of the next slot in the time zone of Home Assistant', async () => {
    const now = Date.parse('2026-12-23T17:00:20Z');
    const { charger, view } = await setup({ schedule: true }, { ...paused, charging_mode: 'scheduled', pause_reason: 'gate', closed_gates: 'schedule', schedule_next_change: 14340 });
    expect((await view(now)).reason).toBe('La charge commencera à 22:00. Boost charge tout de suite.');
    charger.set({ schedule_slots: '6 08:00-10:00', schedule_next_change: 2 * 86400 + 14 * 3600 });
    expect((await view(now)).reason).toBe('La charge commencera samedi à 08:00. Boost charge tout de suite.');
    charger.set({ schedule_in_slot: null, schedule_next_change: null });
    expect((await view(now)).reason).toBe('La borne ne connaît pas encore l’heure. Boost charge tout de suite.');
  });
});

describe('mode is not state', () => {
  it('keeps the mode during a fault, and trusts status rather than charge_enabled', async () => {
    const view = await (await setup({}, { ...paused, status: 'fault', charging_mode: 'normal', charge_enabled: true })).view();
    expect(view.mode).toBe('normal');
    expect(view.tone).toBe('bad');
    expect([view.main, view.ampRange, view.modes]).toEqual([null, null, []]);
  });
  it('off stops a charge, then offers Normal', async () => {
    const { charger, view } = await setup({}, { charging_mode: 'off', charge_enabled: false });
    expect((await view()).main).toBe('stopping');
    charger.set({ ...paused, pause_reason: 'mode_off' });
    expect(await view()).toMatchObject({ title: 'Charge arrêtée', main: 'normal' });
  });
});

describe('old values are never shown as current', () => {
  it('offline shows no figure and no control', async () => {
    const { home, charger, view } = await setup({ soc: true });
    charger.online = false;
    home.publish();
    expect(await view()).toMatchObject({ title: 'Borne hors ligne', facts: null, gauge: null, powerW: null, main: null, mode: null, ampRange: null });
  });
  it('unknown reads as a dash', async () => {
    const view = await (await setup({}, { power: null, current: null, session_energy: null })).view();
    expect(view.facts).toEqual({ energy: '—', time: '1 h 42' });
    expect([view.powerW, view.currentA]).toEqual([null, null]);
  });
  it('without entities, says what to check', async () => {
    const { home, charger, view } = await setup();
    home.chargers = home.chargers.filter(one => one !== charger);
    home.publish();
    expect((await view()).title).toBe('Aucune donnée');
  });
});

describe('gauge and limits', () => {
  it.each([
    ['battery', { icon: 'soc', percent: 64, mark: null, label: 'Batterie', text: '64 %' }],
    ['all', { icon: 'soc', percent: 64, mark: 80, label: 'Batterie', text: '64 / 80 %' }],
    ['energy', { icon: 'energy', percent: 64, mark: null, label: 'Limite de charge', text: '6,4 / 10 kWh' }],
    ['charging', null],
  ])('%s', async (id, gauge) => {
    expect((await (await scenario(id)).view()).gauge).toEqual(gauge);
  });
  it('shows a range without a gauge, unless a limit gives its end', async () => {
    const { charger, view } = await setup({ range: true });
    expect((await view()).gauge).toEqual({ icon: 'range', percent: null, mark: null, label: 'Autonomie', text: '248 km' });
    charger.set({ session_limit_kind: 'range', session_limit_range: 310 });
    expect((await view()).gauge).toEqual({ icon: 'range', percent: 80, mark: null, label: 'Autonomie', text: '248 / 310 km' });
  });
  it('does not show the battery of a car that is not plugged in', async () => {
    expect((await (await setup({ soc: true }, { status: 'disconnected', vehicle_connected: false })).view()).gauge).toBeNull();
  });
  it('offers a limit of the car only with its value', async () => {
    const { charger, view } = await setup({ soc: true, range: true });
    expect((await view()).limitKinds).toEqual(['energy', 'time', 'soc', 'range']);
    charger.set({ vehicle_soc: null });
    expect((await view()).limitKinds).toEqual(['energy', 'time', 'range']);
  });
  it('a limit almost reached does not read as reached', async () => {
    expect((await (await setup({}, { session_limit_kind: 'energy', session_limit_energy: 10, session_limit_energy_used: 9.99 })).view()).limit!.text).toBe('9,9 / 10 kWh');
  });
  it('a limit without a value can still be removed', async () => {
    const view = await (await setup({ range: true }, { session_limit_kind: 'range', session_limit_range: null })).view();
    expect([view.limit!.text, view.canClearLimit]).toEqual(['—', true]);
  });
  it('says that the car must send a new value', async () => {
    expect((await (await setup({ soc: true }, { vehicle_soc: 85, session_limit_kind: 'soc', session_limit_soc: 80 })).view()).reason)
      .toBe('Attend une nouvelle valeur de la voiture.');
  });
});

describe('read-only and settings', () => {
  it('has no control at all without commands', async () => {
    const view = await (await scenario('readonly-all')).view();
    expect([view.ampRange, view.modes, view.limitKinds, view.canClearLimit, view.canSlow, view.main, view.boost]).toEqual([null, [], [], false, false, null, null]);
  });
  it('has no slider under 6 A of installer maximum', async () => {
    const view = await (await setup({ maxA: 5 }, { current_limit: 5, permitted_current: 5 })).view();
    expect([view.ampRange, view.canSlow, view.main]).toEqual([null, false, 'pause']);
  });
  it('offers Boost only where there is something to pass over', async () => {
    const { charger, view } = await setup({ solar: true });
    expect((await view()).boost).toBeNull();
    charger.set({ charging_mode: 'solar' });
    expect((await view()).boost).toBe('offer');
    charger.set({ boost: true, boost_time: null });
    expect(await view()).toMatchObject({ boost: 'on', boostLeft: 'jusqu’au débranchement' });
  });
});

describe('details', () => {
  it('has no row for a function that is not in use, and translates every code', async () => {
    const plain = await setup();
    const titles = buildDetails(await plain.read(), plain.texts).map(section => section.title);
    expect(titles).toEqual(['Charge', 'Borne']);
    const full = await scenario('all');
    full.charger.set({ warnings: 'clock_jump,more_to_come' });
    const sections = buildDetails(await full.read(), full.texts);
    const rows = Object.fromEntries(sections.flatMap(section => section.rows));
    expect(rows).toMatchObject({ 'Réseau': 'renvoie 120 W', 'Batterie de la maison': 'se charge, 450 W', 'Limité par': 'Solaire', 'Limite de la voiture': '90 %' });
    expect(sections[0]!.items).toEqual(['Décalage de l’horloge de plus d’une minute', 'more_to_come']);
    expect(sections.find(section => section.title === 'Programmation')!.items).toEqual(['lun., mar., mer., jeu., ven. · 22:00 – 06:00', 'sam., dim. · 00:00 – 00:00']);
  });
});

it('each state has its picture', async () => {
  const scenes = Object.fromEntries(await Promise.all(scenarios.map(async ({ id, options, values, offline }) => {
    const { charger, home, view } = await setup(options, values);
    charger.online = !offline;
    home.publish();
    return [id, (await view()).scene];
  })));
  expect(scenes).toEqual({
    charging: 'charging', paused: 'paused', shedding: 'shedding', schedule: 'waiting', all: 'solar', battery: 'charging', reached: 'reached', energy: 'charging',
    boost: 'boost', badge: 'paused', 'badge-free': 'paused', 'badge-limit': 'reached', 'badge-reader': 'paused', 'badge-unplugged': 'unplugged', short: 'charging', refused: 'paused', fault: 'fault', link: 'link', offline: 'offline', readonly: 'charging', 'readonly-all': 'shedding', 'readonly-limits': 'charging', limits: 'charging', 'solar-unplugged': 'unplugged', unplugged: 'unplugged',
  });
});

it('a temporary limit above the chosen one is not the reason', async () => {
  const { view } = await setup({}, { current_limit: 10, permitted_current: 10, temporary_limit: 12, temporary_limit_left: 600, limited_by: 'user' });
  expect((await view()).reason).toBe('');
});

it.each<[string, Options, Values, string, string]>([
  ['none', {}, {}, 'Aucune', 'limit'],
  ['a stop', { soc: true }, { session_limit_kind: 'soc', session_limit_soc: 80 }, '64 / 80 %', 'soc'],
  ['a lowered current', {}, { temporary_limit: 8, temporary_limit_left: 4800 }, '8 A · 1 h 20', 'slow'],
  ['both', { soc: true }, { session_limit_kind: 'soc', session_limit_soc: 80, temporary_limit: 8, temporary_limit_left: 4800 }, '80 % · 8 A', 'soc'],
  ['not known', {}, { session_limit_kind: null }, '—', 'limit'],
])('the tile of the limits: %s', async (_, options, values, text, icon) => {
  const { view } = await setup(options, values);
  const { limitsText, limitsIcon } = await view();
  expect([plain(limitsText), limitsIcon]).toEqual([text, icon]);
});

it.each(['normal', 'solar', 'scheduled', 'off'])('shows that no car is plugged in, in mode %s', async mode => {
  const { charger, home, view } = await setup({ solar: true, schedule: true }, { status: 'paused', charging_mode: mode, vehicle_connected: false, pause_reason: 'gate', closed_gates: 'below_minimum' });
  expect(await view()).toMatchObject({ plugged: false, scene: 'unplugged' });
  charger.set({ vehicle_connected: true });
  expect((await view()).plugged).toBe(true);
  charger.set({ vehicle_connected: null });
  expect((await view()).plugged).toBeNull();
  charger.online = false;
  home.publish();
  expect((await view()).plugged).toBeNull();
});

describe('figures', () => {
  it.each<[string, Options, Values, number | null]>([
    ['charging', {}, {}, 15.8],
    ['with a battery level', { soc: true }, {}, 15.8],
    ['not known', {}, { current: null }, null],
    ['not charging', {}, paused, null],
  ])('the current with the power: %s', async (_, options, values, current) => {
    expect((await (await setup(options, values)).view()).currentA).toBe(current);
  });

  it('cuts a current that Nova allows to whole amperes, as the controller takes it', async () => {
    const decimals = 19.921;
    const { texts, read, view } = await setup({ solar: true, shedding: true }, { current_limit: 24, permitted_current: decimals,
      limited_by: 'cable', solar_current: decimals, shedding_current: decimals });
    expect(await view()).toMatchObject({ allowedA: 19, reason: 'Le câble limite la charge à 19 A.' });
    const rows = Object.fromEntries(buildDetails(await read(), texts).flatMap(section => section.rows).map(([label, value]) => [label, plain(value)]));
    expect(rows).toMatchObject({ 'Courant autorisé': '19 A', 'Courant autorisé par le soleil': '19 A', 'Courant autorisé par le délestage': '19 A' });
  });

  it('shows one decimal at most, and none for a whole figure', async () => {
    const { texts, read, view } = await setup({}, { current: 16.04, power: 7286, session_energy: 7.857, total_energy: 1200, temperature: 31.25 });
    expect((await view()).facts!.energy).toBe('7,9 kWh');
    const rows = Object.fromEntries(buildDetails(await read(), texts).flatMap(section => section.rows).map(([label, value]) => [label, plain(value)]));
    expect(rows).toMatchObject({ 'Puissance': '7,3 kW', 'Courant mesuré': '16 A', 'Énergie totale': '1 200 kWh', 'Température': '31,3 °C' });
  });
});
