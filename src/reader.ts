/** Reads the values of a charger by key, in fixed units whatever unit the user chose in Home Assistant. */
import type { Hass, HassEntity } from './ha.ts';
import { domainOf, type EntityIndex } from './registry.ts';

/** Factor to A, W, kWh, s, V and km. */
const FACTORS: Record<string, number> = {
  mA: 0.001, A: 1, mW: 0.001, W: 1, kW: 1000, MW: 1e6, Wh: 0.001, kWh: 1, MWh: 1000,
  ms: 0.001, s: 1, min: 60, h: 3600, d: 86400, mV: 0.001, V: 1, kV: 1000,
  m: 0.001, km: 1, mi: 1.609344,
};

export const unitOf = (entity: HassEntity | undefined) => {
  const unit = entity?.attributes['unit_of_measurement'];
  return typeof unit === 'string' ? unit : '';
};
export const factor = (unit: string) => FACTORS[unit] ?? 1;

const finite = (value: unknown): number | null => {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) ? number : null;
};

/** Oldest age a remaining time can have at first sight: Nova sends it every 60 s. It also bounds a wrong clock. */
const MAX_FIRST_AGE_S = 90;

/** When this browser saw each remaining time arrive, so that its clock need not agree with the server's. */
export class Arrivals {
  private readonly seen = new Map<string, { updated: string; atMs: number }>();

  /** Seconds since the value arrived. */
  age(entity: HassEntity, nowMs: number): number {
    const known = this.seen.get(entity.entity_id);
    if (known?.updated !== entity.last_updated) {
      const age = known ? 0 : Math.min(MAX_FIRST_AGE_S, Math.max(0, (nowMs - Date.parse(entity.last_updated)) / 1000 || 0));
      this.seen.set(entity.entity_id, { updated: entity.last_updated, atMs: nowMs - age * 1000 });
      return age;
    }
    return Math.max(0, (nowMs - known.atMs) / 1000);
  }
}

export interface Range { min: number; max: number; step: number; unit: string }

export class Reader {
  constructor(
    private readonly hass: Hass,
    private readonly index: EntityIndex,
    private readonly nowMs: number,
    private readonly arrivals: Arrivals,
  ) {}

  /** The entity of a key, or undefined when the function is not in use. */
  entity(key: string): HassEntity | undefined {
    const found = (this.index.get(key) ?? []).map(id => this.hass.states[id]).filter(entity => entity !== undefined);
    return found.find(entity => entity.state !== 'unavailable') ?? found[0];
  }

  has(key: string): boolean {
    return this.entity(key) !== undefined;
  }

  /** The key can be written through this platform. */
  writable(key: string, domain: string): boolean {
    const entity = this.entity(key);
    return entity !== undefined && domainOf(entity.entity_id) === domain && entity.state !== 'unavailable';
  }

  /** A code or a text; null when missing, unknown or unavailable. */
  code(key: string): string | null {
    const state = this.entity(key)?.state;
    return state === undefined || state === 'unknown' || state === 'unavailable' || state === '' ? null : state;
  }

  flag(key: string): boolean | null {
    const state = this.code(key);
    return state === 'on' ? true : state === 'off' ? false : null;
  }

  /** The codes of a list; empty for `none`. */
  list(key: string): string[] {
    const state = this.code(key);
    return state === null || state === 'none' ? [] : state.split(',').map(code => code.trim()).filter(Boolean);
  }

  /** In A, W, kWh, s, V or km; other units are kept. */
  number(key: string): number | null {
    const entity = this.entity(key);
    const value = finite(this.code(key));
    return entity && value !== null ? value * factor(unitOf(entity)) : null;
  }

  /**
   * A current that Nova allows, in whole amperes as the controller takes it. Older firmware publishes decimals: cut them,
   * not to show more than the controller gives.
   */
  wholeAmps(key: string): number | null {
    const value = this.number(key);
    return value === null ? null : Math.floor(value + 1e-6);
  }

  /** As the entity shows it, in its own unit. */
  shown(key: string): number | null {
    return finite(this.code(key));
  }

  unit(key: string): string {
    return unitOf(this.entity(key));
  }

  /** Seconds left of a remaining time, counted down since it arrived. */
  left(key: string): number | null {
    const entity = this.entity(key);
    const value = this.number(key);
    if (!entity || value === null) return null;
    return value === 0 ? 0 : Math.max(0, value - this.arrivals.age(entity, this.nowMs));
  }

  /** The range of a number entity, in the unit of that entity. */
  range(key: string): Range | null {
    const entity = this.entity(key);
    if (!entity || !this.writable(key, 'number')) return null;
    const [min, max, step] = ['min', 'max', 'step'].map(name => finite(entity.attributes[name]));
    return min == null || max == null || !step || max <= min ? null : { min, max, step, unit: unitOf(entity) };
  }

  options(key: string): string[] {
    const options = this.entity(key)?.attributes['options'];
    return Array.isArray(options) ? options.filter((option): option is string => typeof option === 'string') : [];
  }
}
