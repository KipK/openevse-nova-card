/** The part of the Home Assistant frontend API that the card uses. */
export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_updated: string;
}
export interface RegistryDisplayEntry {
  entity_id: string;
  device_id?: string;
}
export interface HassDevice {
  id: string;
  name: string | null;
  name_by_user?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  identifiers?: [string, string][];
}
export interface Hass {
  states: Record<string, HassEntity | undefined>;
  entities: Record<string, RegistryDisplayEntry>;
  devices: Record<string, HassDevice>;
  language: string;
  locale?: { language: string; number_format?: string; time_format?: string; time_zone?: string };
  config?: { time_zone?: string };
  themes?: { darkMode?: boolean };
  /** False while the browser has lost Home Assistant: the states are then old. */
  connected?: boolean;
  callWS<T>(message: Record<string, unknown>): Promise<T>;
  callService(domain: string, service: string, data?: Record<string, unknown>, target?: { entity_id: string }): Promise<unknown>;
}
