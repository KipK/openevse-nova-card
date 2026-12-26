/** Finds the entities of a charger: `api/mqtt.md` of openevse-nova, "Lookup for a card". */
import type { Hass, HassDevice } from './ha.ts';

export const MANUFACTURER = 'OpenEVSE';
export const MODEL = 'Nova';
const UNIQUE_ID = /^nova_[0-9a-f]{12}_(.+)$/;
/** Platforms of a setting that can be written: preferred while both entities of a key exist. */
const WRITABLE = new Set(['switch', 'number', 'select']);

/**
 * Entity ids of each key, the preferred one first. There are two when "Accept commands" changed while Home Assistant
 * was off: it then keeps the old entity, unavailable.
 */
export type EntityIndex = ReadonlyMap<string, readonly string[]>;

export const domainOf = (entityId: string) => entityId.slice(0, entityId.indexOf('.'));

export const isNova = (device: HassDevice | undefined): device is HassDevice =>
  device?.manufacturer === MANUFACTURER && device.model === MODEL;

export const novaDevices = (hass: Hass) => Object.values(hass.devices).filter(isNova);

/** Works without an administrator account: `get_entries` is a read that Home Assistant gives to every user. */
export async function lookupEntities(hass: Hass, deviceId: string): Promise<EntityIndex> {
  const ids = Object.values(hass.entities).filter(entry => entry.device_id === deviceId).map(entry => entry.entity_id);
  if (!ids.length) return new Map();
  const entries = await hass.callWS<Record<string, { unique_id?: unknown } | null>>({
    type: 'config/entity_registry/get_entries', entity_ids: ids,
  });
  const index = new Map<string, string[]>();
  for (const id of ids) {
    const uniqueId = entries[id]?.unique_id;
    const key = typeof uniqueId === 'string' ? UNIQUE_ID.exec(uniqueId)?.[1] : undefined;
    if (!key) continue;
    const known = index.get(key) ?? [];
    index.set(key, WRITABLE.has(domainOf(id)) ? [id, ...known] : [...known, id]);
  }
  return index;
}

const RETRY_MS = [2000, 5000, 15000, 30000];

/** Keeps the index of one device up to date while entities come, go or are renamed. */
export class EntityTracker {
  index: EntityIndex | null = null;
  private deviceId = '';
  private entities: Hass['entities'] | null = null;
  private run = 0;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly changed: () => void) {}

  /** Call it with each new `hass`. Home Assistant replaces `hass.entities` at every change of the registry. */
  update(hass: Hass, deviceId: string): void {
    if (deviceId !== this.deviceId) {
      this.stop();
      this.deviceId = deviceId;
      this.index = null;
    }
    if (hass.entities === this.entities || !deviceId) return;
    this.entities = hass.entities;
    void this.load(hass);
  }

  /** The next `update` reads everything again. */
  stop(): void {
    clearTimeout(this.timer);
    this.run++;
    this.failures = 0;
    this.entities = null;
  }

  private async load(hass: Hass): Promise<void> {
    clearTimeout(this.timer);
    const run = ++this.run;
    try {
      const index = await lookupEntities(hass, this.deviceId);
      if (run !== this.run) return;
      this.index = index;
      this.failures = 0;
    } catch {
      if (run !== this.run) return;
      const delay = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)];
      this.timer = setTimeout(() => void this.load(hass), delay);
      return;
    }
    this.changed();
  }
}

/**
 * Whether the charger accepts commands, as far as Home Assistant knows without asking: Nova has a switch only then.
 * It depends on the settings, not on the state, so the height of the card can follow it.
 */
export function acceptsCommands(hass: Hass, deviceId: string): boolean {
  const ids = Object.values(hass.entities).filter(entry => entry.device_id === deviceId).map(entry => entry.entity_id);
  const switches = ids.filter(id => domainOf(id) === 'switch');
  // `restored`: nothing announced the entity since Home Assistant started. If others were, it is a leftover.
  const announced = (id: string) => hass.states[id] !== undefined && hass.states[id].attributes['restored'] !== true;
  return switches.length > 0 && (switches.some(announced) || !ids.some(announced));
}
