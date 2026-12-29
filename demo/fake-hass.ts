/** A Home Assistant with chargers that behave as `api/mqtt.md` of openevse-nova says. Every value is made up. */
import type { Hass, HassDevice, HassEntity, RegistryDisplayEntry } from '../src/ha.ts';

export type Values = Record<string, string | number | boolean | null>;
export interface Options {
  commands?: boolean; solar?: boolean; shedding?: boolean; schedule?: boolean; badge?: boolean;
  soc?: boolean; range?: boolean; carTime?: boolean; carLimit?: boolean; rangeUnit?: 'km' | 'mi'; maxA?: number;
}

const UNITS: Record<string, string> = {
  resume_in: 's', current: 'A', power: 'W', voltage: 'V', temperature: '°C', session_energy: 'kWh', session_charge_time: 's',
  total_energy: 'kWh', wifi_signal: 'dBm', current_limit: 'A', temporary_limit: 'A', temporary_limit_left: 's', permitted_current: 'A',
  installer_max_current: 'A', boost_time: 'min', session_limit_energy: 'kWh', session_limit_energy_used: 'kWh', session_limit_time: 'min',
  session_limit_time_used: 'min', solar_hold_left: 's', solar_current: 'A', solar_power: 'W', battery_power: 'W', shedding_current: 'A',
  shedding_power_limit: 'W', grid_power: 'W', schedule_goal: 'kWh', schedule_next_change: 's', vehicle_soc: '%', vehicle_charge_time_left: 's',
  vehicle_charge_limit: '%', session_limit_soc: '%',
};
const BINARY = new Set(['charging', 'problem', 'vehicle_connected', 'boost', 'session_limit_reached', 'schedule_in_slot', 'schedule_goal_reached', 'remote_start']);

const BASE: Values = {
  status: 'charging', charging: true, problem: false, vehicle_connected: true, pause_reason: 'none', resume_in: 0, closed_gates: 'none',
  fault_code: null, controller_link: 'up', warnings: 'none', current: 15.8, power: 3760, voltage: 238, temperature: 31, session_energy: 6.4,
  session_charge_time: 6120, total_energy: 1234.5, wifi_signal: -52, charging_mode: 'normal', current_limit: 16, temporary_limit: 0,
  temporary_limit_left: 0, permitted_current: 16, limited_by: 'controller_max', installer_max_current: 16, boost: false, boost_time: 0,
  session_limit_kind: 'none', session_limit_energy: 0, session_limit_energy_used: 0, session_limit_time: 0, session_limit_time_used: 0,
  session_limit_reached: false, charge_enabled: true,
};
const GROUPS: Record<string, Values> = {
  solar: { solar_state: 'off', solar_reason: 'none', solar_hold_left: 0, solar_current: null, solar_power: 2600, battery_power: null },
  shedding: { shedding_state: 'active', shedding_reason: 'none', shedding_current: 32, shedding_power_limit: 9000 },
  schedule: { schedule_in_slot: false, schedule_goal_reached: false, schedule_goal: 0, schedule_next_change: 4 * 3600, schedule_slots: '1234567 22:00-06:00' },
  soc: { vehicle_soc: 64, session_limit_soc: 0 }, range: { vehicle_range: 248, session_limit_range: 0 },
  badge: { rfid: 'waiting', remote_start: false },
  carTime: { vehicle_charge_time_left: 5400 }, carLimit: { vehicle_charge_limit: 90 },
};
const COMMANDS = ['boost_until_unplugged', 'stop_boost', 'clear_session_limit', 'temporary_limit_command', 'command_refused'];

const text = (value: Values[string] | undefined) => value === null || value === undefined ? 'unknown'
  : typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value);

export class FakeCharger {
  values: Values;
  online = true;
  pausedAt = 0;
  /** How the next command ends, if not as Nova would. */
  next: 'normal' | 'lost' | { reason: string; extra?: Record<string, unknown> } = 'normal';

  constructor(readonly home: FakeHome, readonly id: string, readonly mac: string, readonly name: string, public options: Options, values: Values = {}) {
    this.values = { ...BASE, ...Object.assign({}, ...Object.keys(GROUPS).map(group => GROUPS[group])), ...values };
  }

  get accepts() { return this.options.commands !== false; }

  /** Domain of each key announced now. */
  keys(): Map<string, string> {
    const { options } = this;
    const keys = [...Object.keys(BASE), ...(Object.keys(GROUPS) as (keyof Options)[]).filter(group => options[group]).flatMap(group => Object.keys(GROUPS[group]!))];
    if (options.solar || options.shedding) keys.push('grid_power');
    const result = new Map(keys.map(key => [key, BINARY.has(key) ? 'binary_sensor' : 'sensor']));
    result.set('charge_enabled', this.accepts ? 'switch' : 'binary_sensor');
    if (this.accepts) {
      result.set('charging_mode', 'select');
      if ((options.maxA ?? 16) >= 6) result.set('current_limit', 'number');
      for (const key of ['boost_time', 'session_limit_energy', 'session_limit_time', 'session_limit_soc', 'session_limit_range']) if (result.has(key)) result.set(key, 'number');
      for (const key of COMMANDS) result.set(key, key === 'command_refused' ? 'event' : key === 'temporary_limit_command' ? 'text' : 'button');
    }
    return result;
  }

  attributes(key: string, domain: string): Record<string, unknown> {
    const unit = key === 'vehicle_range' || key === 'session_limit_range' ? this.options.rangeUnit ?? 'km' : UNITS[key];
    const range = domain !== 'number' ? undefined : ({
      current_limit: [6, this.options.maxA ?? 16, 1], boost_time: [0, 1440, 5], session_limit_energy: [0, 200, 1], session_limit_time: [0, 1440, 5],
      session_limit_soc: [0, 100, 1], session_limit_range: [0, 1000, 10],
    } as Record<string, number[]>)[key];
    return {
      ...(unit && { unit_of_measurement: unit }),
      ...(range && { min: range[0], max: range[1], step: range[2] }),
      ...(key === 'charging_mode' && domain === 'select' && {
        options: ['normal', 'off', ...(this.options.solar ? ['solar'] : []), ...(this.options.schedule ? ['scheduled'] : [])],
      }),
      ...(key === 'command_refused' && this.refusal),
    };
  }
  private refusal: Record<string, unknown> = {};

  set(values: Values) {
    Object.assign(this.values, values);
    this.home.publish();
  }

  refuse(command: string, reason: string, extra: Record<string, unknown> = {}) {
    this.refusal = { event_type: 'refused', command, reason, ...extra };
    this.set({ command_refused: new Date(Date.now()).toISOString() + this.home.calls.length });
  }

  /** What Nova does with a command, some time after Home Assistant sent it. */
  command(key: string, domain: string, data: Record<string, unknown>, service: string) {
    const topic = ({
      charging_mode: 'mode', current_limit: 'current_limit_ma', boost_time: 'boost_s', session_limit_energy: 'session_limit_wh', session_limit_time: 'session_limit_s',
      session_limit_soc: 'session_limit_soc_pct', temporary_limit_command: 'temporary_limit', boost_until_unplugged: 'boost',
    } as Record<string, string>)[key] ?? key;
    const next = this.next;
    this.next = 'normal';
    if (next === 'lost') return;
    if (next !== 'normal') return this.refuse(topic, next.reason, next.extra);
    const v = this.values;
    const value = Number(data['value']);
    const run = { status: 'charging', charging: true, pause_reason: 'none', charge_enabled: true, current: Number(v['permitted_current']) - 0.2,
      power: Math.round((Number(v['permitted_current']) - 0.2) * 238), closed_gates: 'none', resume_in: 0 };
    const limit = (kind: string) => value === 0 ? { [key]: 0, session_limit_kind: 'none' }
      : { session_limit_energy: 0, session_limit_time: 0, session_limit_soc: 0, session_limit_range: 0, session_limit_energy_used: 0, session_limit_time_used: 0,
        session_limit_reached: false, session_limit_kind: kind, [key]: value };
    switch (key) {
      case 'charge_enabled': {
        if (service === 'turn_off') {
          this.pausedAt = Date.now();
          return this.set({ status: 'paused', charging: false, pause_reason: 'user_pause', charge_enabled: false, current: 0, power: 0, boost: false, boost_time: 0 });
        }
        const left = Math.ceil(30 - (Date.now() - this.pausedAt) / 1000);
        if (left > 0) return this.refuse(topic, 'too_soon', { retry_after_s: left });
        if (this.options.badge && String(v['closed_gates']).includes('rfid')) {
          if (!v['remote_start']) return this.refuse(topic, 'gate_closed', { gates: ['rfid'] });
          v['rfid'] = 'granted';
        }
        return this.set({ ...run, ...(v['session_limit_reached'] ? { session_limit_kind: 'none', session_limit_reached: false } : {}) });
      }
      case 'charging_mode': return this.set({ charging_mode: String(data['option']), charge_enabled: data['option'] !== 'off',
        ...(data['option'] === 'off' ? { status: 'paused', pause_reason: 'mode_off', current: 0, power: 0 } : data['option'] === 'normal' ? run : {}) });
      case 'current_limit': {
        const permitted = v['limited_by'] === 'controller_max' || v['limited_by'] === 'user' ? value : Math.min(value, Number(v['permitted_current']));
        return this.set({ current_limit: value, permitted_current: permitted,
          ...(v['status'] === 'charging' ? { current: permitted - 0.2, power: Math.round((permitted - 0.2) * 238) } : {}) });
      }
      case 'boost_time': return this.set({ ...run, boost: value > 0, boost_time: value });
      case 'boost_until_unplugged': return this.set({ ...run, boost: true, boost_time: null });
      case 'stop_boost': return this.set({ boost: false, boost_time: 0 });
      case 'session_limit_energy': return this.set(limit('energy'));
      case 'session_limit_time': return this.set(limit('time'));
      case 'session_limit_soc': return this.set(limit('soc'));
      case 'session_limit_range': return this.set(limit('range'));
      case 'clear_session_limit': return this.set({ session_limit_kind: 'none', session_limit_energy: 0, session_limit_time: 0, session_limit_soc: 0, session_limit_range: 0, session_limit_reached: false });
      case 'temporary_limit_command': {
        const [ma = 0, seconds = 0] = String(data['value']).split(' ').map(Number);
        return this.set({ temporary_limit: ma / 1000, temporary_limit_left: seconds, limited_by: ma ? 'user' : 'controller_max', permitted_current: ma ? ma / 1000 : Number(v['current_limit']) });
      }
    }
    void domain;
  }
}

export interface Call { domain: string; service: string; data: Record<string, unknown>; entityId: string }

export class FakeHome {
  chargers: FakeCharger[] = [];
  calls: Call[] = [];
  lookups = 0;
  language = 'fr';
  dark = false;
  connected = true;
  delayMs = 600;
  failLookup = false;
  failService = false;
  /** Renamed entities: key to entity id. */
  names: Record<string, string> = {};
  units: Record<string, string> = {};
  hass!: Hass;
  private listeners = new Set<(hass: Hass) => void>();
  private registry = '';
  private entities: Hass['entities'] = {};
  private uniqueIds = new Map<string, { charger: FakeCharger; key: string; domain: string }>();
  private states: Hass['states'] = { 'light.kitchen': { entity_id: 'light.kitchen', state: 'on', attributes: {}, last_updated: new Date(0).toISOString() } };

  add(id: string, name: string, options: Options = {}, values: Values = {}): FakeCharger {
    const charger = new FakeCharger(this, id, `0000000000${String(this.chargers.length + 1).padStart(2, '0')}`, name, options, values);
    this.chargers.push(charger);
    this.publish();
    return charger;
  }

  subscribe(listener: (hass: Hass) => void) {
    this.listeners.add(listener);
    if (this.hass) listener(this.hass);
    return () => this.listeners.delete(listener);
  }

  publish() {
    this.uniqueIds.clear();
    const now = new Date(Date.now()).toISOString();
    const states: Hass['states'] = { 'light.kitchen': this.states['light.kitchen'] };
    for (const charger of this.chargers) for (const [key, domain] of charger.keys()) {
      const id = this.names[key] ? `${domain}.${this.names[key]}` : `${domain}.nova_${charger.mac.slice(-6)}_${key}`;
      this.uniqueIds.set(id, { charger, key, domain });
      const state = charger.online ? text(charger.values[key]) : 'unavailable';
      const attributes = charger.online ? charger.attributes(key, domain) : {};
      const old = this.states[id];
      states[id] = old && old.state === state && JSON.stringify(old.attributes) === JSON.stringify(attributes) ? old
        : { entity_id: id, state, attributes, last_updated: now } satisfies HassEntity;
    }
    this.states = states;
    const registry = [...this.uniqueIds.keys()].join();
    if (registry !== this.registry) {
      this.registry = registry;
      this.entities = Object.fromEntries([...this.uniqueIds].map(([id, { charger }]) => [id, { entity_id: id, device_id: charger.id } satisfies RegistryDisplayEntry]));
      this.entities['light.kitchen'] = { entity_id: 'light.kitchen', device_id: 'lamp' };
    }
    this.hass = {
      states, entities: this.entities, language: this.language, locale: { language: this.language }, config: { time_zone: 'Europe/Paris' },
      themes: { darkMode: this.dark }, connected: this.connected,
      devices: Object.fromEntries([
        ...this.chargers.map(({ id, name, mac }): [string, HassDevice] => [id, { id, name, manufacturer: 'OpenEVSE', model: 'Nova', identifiers: [['mqtt', `nova_${mac}`]] }]),
        ['lamp', { id: 'lamp', name: 'Lamp', manufacturer: 'Other', model: 'Nova' }],
      ]),
      callWS: async <T>(message: Record<string, unknown>) => {
        // As Home Assistant does for a user who is not an administrator: only this read is allowed.
        if (message['type'] !== 'config/entity_registry/get_entries') throw new Error('unauthorized');
        this.lookups++;
        if (this.failLookup) throw new Error('lost');
        return Object.fromEntries((message['entity_ids'] as string[]).map(id => {
          const known = this.uniqueIds.get(id);
          return [id, known ? { entity_id: id, unique_id: `nova_${known.charger.mac}_${known.key}` } : null];
        })) as T;
      },
      callService: async (domain, service, data = {}, target) => {
        const entityId = target?.entity_id ?? '';
        this.calls.push({ domain, service, data, entityId });
        if (this.failService) throw new Error('unauthorized');
        const known = this.uniqueIds.get(entityId);
        if (!known || known.domain !== domain) throw new Error('not found');
        setTimeout(() => known.charger.command(known.key, domain, data, service), this.delayMs);
      },
    };
    for (const listener of this.listeners) listener(this.hass);
  }
}
