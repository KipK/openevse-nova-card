import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeHome } from '../demo/fake-hass.ts';
import { Arrivals, Reader } from '../src/reader.ts';
import { acceptsCommands, EntityTracker, isNova, lookupEntities, novaDevices } from '../src/registry.ts';

describe('lookup', () => {
  it('finds renamed entities by their unique id, and nothing of another charger', async () => {
    const home = new FakeHome();
    home.add('one', 'A');
    const index = await lookupEntities(home.hass, 'one');
    home.names = { status: 'my_own_name' };
    home.publish();
    expect(index.get('status')).toEqual(['sensor.nova_000001_status']);
    expect((await lookupEntities(home.hass, 'one')).get('status')).toEqual(['sensor.my_own_name']);
    home.names = {};
    home.add('two', 'B');
    const [one, two] = await Promise.all(['one', 'two'].map(id => lookupEntities(home.hass, id)));
    expect(new Set([...one!.values(), ...two!.values()]).size).toBe(one!.size + two!.size);
  });

  it('follows a key to its other domain', async () => {
    const home = new FakeHome();
    const charger = home.add('one', 'A', { commands: false });
    const read = await lookupEntities(home.hass, 'one');
    expect(read.get('charge_enabled')![0]).toMatch(/^binary_sensor\./);
    expect(read.get('current_limit')![0]).toMatch(/^sensor\./);
    expect(acceptsCommands(home.hass, 'one')).toBe(false);
    charger.options = {};
    home.publish();
    const write = await lookupEntities(home.hass, 'one');
    expect(write.get('charge_enabled')![0]).toMatch(/^switch\./);
    expect(write.get('current_limit')![0]).toMatch(/^number\./);
    expect(acceptsCommands(home.hass, 'one')).toBe(true);
  });

  it('prefers the entity that can be written while both exist', async () => {
    const home = new FakeHome();
    home.add('one', 'A');
    const hass = { ...home.hass, entities: Object.fromEntries(['switch.x', 'binary_sensor.y'].map(id => [id, { entity_id: id, device_id: 'one' }])),
      callWS: async () => ({ 'switch.x': { unique_id: 'nova_0123456789ab_charge_enabled' }, 'binary_sensor.y': { unique_id: 'nova_0123456789ab_charge_enabled' } }) as never };
    expect((await lookupEntities(hass, 'one')).get('charge_enabled')).toEqual(['switch.x', 'binary_sensor.y']);
  });

  it('ignores entities that are not of Nova and those that have gone', async () => {
    const home = new FakeHome();
    home.add('one', 'A');
    const hass = { ...home.hass, callWS: async () => ({ 'sensor.nova_000001_status': null, 'sensor.nova_000001_power': { unique_id: 'other_power' } }) as never };
    expect((await lookupEntities(hass, 'one')).size).toBe(0);
  });

  it('knows a Nova device by manufacturer and model', () => {
    const home = new FakeHome();
    home.add('one', 'A');
    expect(novaDevices(home.hass).map(device => device.id)).toEqual(['one']);
    expect(isNova(undefined)).toBe(false);
  });
});

describe('tracker', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('reads again only when the registry changes', async () => {
    const home = new FakeHome();
    const charger = home.add('one', 'A');
    const changed = vi.fn();
    const tracker = new EntityTracker(changed);
    tracker.update(home.hass, 'one');
    await vi.advanceTimersByTimeAsync(0);
    expect(tracker.index!.has('solar_state')).toBe(false);
    charger.set({ power: 1 });
    tracker.update(home.hass, 'one');
    expect(home.lookups).toBe(1);
    charger.options = { solar: true };
    home.publish();
    tracker.update(home.hass, 'one');
    await vi.advanceTimersByTimeAsync(0);
    expect(home.lookups).toBe(2);
    expect(tracker.index!.has('solar_state')).toBe(true);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('tries again after a failure, and stops when asked', async () => {
    const home = new FakeHome();
    home.add('one', 'A');
    home.failLookup = true;
    const tracker = new EntityTracker(() => {});
    tracker.update(home.hass, 'one');
    await vi.advanceTimersByTimeAsync(0);
    expect(tracker.index).toBeNull();
    home.failLookup = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect(tracker.index!.size).toBeGreaterThan(30);
    home.failLookup = true;
    tracker.stop();
    tracker.update(home.hass, 'one');
    await vi.advanceTimersByTimeAsync(0);
    tracker.stop();
    const { lookups } = home;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(home.lookups).toBe(lookups);
  });

  it('drops the answer about a device that is no longer chosen', async () => {
    const home = new FakeHome();
    home.add('one', 'A');
    home.add('two', 'B');
    const tracker = new EntityTracker(() => {});
    tracker.update(home.hass, 'one');
    tracker.update(home.hass, 'two');
    await vi.advanceTimersByTimeAsync(0);
    expect(tracker.index!.get('status')).toEqual(['sensor.nova_000002_status']);
  });
});

it('a leftover of the other setting does not hide the entity in use', async () => {
  const home = new FakeHome();
  home.add('one', 'A', { commands: false });
  const { hass } = home;
  const id = 'switch.nova_000001_charge_enabled';
  hass.entities = { [id]: { entity_id: id, device_id: 'one' }, ...hass.entities };
  hass.states = { ...hass.states, [id]: { entity_id: id, state: 'unavailable', attributes: { restored: true }, last_updated: '' } };
  const callWS = hass.callWS;
  hass.callWS = async <T>(message: Record<string, unknown>) => ({ ...await callWS<object>(message), [id]: { unique_id: 'nova_000000000001_charge_enabled' } }) as T;
  const reader = new Reader(hass, await lookupEntities(hass, 'one'), Date.now(), new Arrivals());
  expect(reader.entity('charge_enabled')?.entity_id).toBe('binary_sensor.nova_000001_charge_enabled');
  expect(acceptsCommands(hass, 'one')).toBe(false);
});
