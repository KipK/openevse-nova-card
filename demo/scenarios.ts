import type { FakeHome, Options, Values } from './fake-hass.ts';

export interface Scenario { id: string; name: string; options?: Options; values?: Values; offline?: boolean; after?: (home: FakeHome) => void }

const paused: Values = { status: 'paused', charging: false, current: 0, power: 0 };
const all: Options = { solar: true, shedding: true, schedule: true, soc: true, range: true, carTime: true, carLimit: true };

export const scenarios: Scenario[] = [
  { id: 'charging', name: 'En charge' },
  { id: 'paused', name: 'En pause', values: { ...paused, pause_reason: 'user_pause', charge_enabled: false } },
  { id: 'shedding', name: 'Limitée par le délestage', options: { shedding: true, soc: true },
    values: { limited_by: 'load_shedding', permitted_current: 9, shedding_current: 9, current: 8.8, power: 2094, grid_power: 8900, vehicle_soc: 52 } },
  { id: 'schedule', name: 'Attend sa plage horaire', options: { schedule: true, soc: true },
    values: { ...paused, charging_mode: 'scheduled', pause_reason: 'gate', closed_gates: 'schedule', session_energy: 0, session_charge_time: 0, vehicle_soc: 41 } },
  { id: 'badge', name: 'Attend un badge', options: { schedule: true, soc: true },
    values: { ...paused, charging_mode: 'scheduled', pause_reason: 'gate', closed_gates: 'schedule,rfid', charge_enabled: false, session_energy: 0, session_charge_time: 0, vehicle_soc: 41 } },
  { id: 'badge-unplugged', name: 'Badge obligatoire, voiture débranchée', values: { status: 'disconnected', charging: false, vehicle_connected: false, closed_gates: 'rfid',
    charge_enabled: false, current: 0, power: 0, session_energy: 0, session_charge_time: 0 } },
  { id: 'short', name: 'Charge courte au branchement', options: { schedule: true },
    values: { charging_mode: 'scheduled', limited_by: 'user', permitted_current: 8, current: 7.8, power: 1856, session_energy: 0, session_charge_time: 20 } },
  { id: 'all', name: 'Toutes les options', options: all,
    values: { charging_mode: 'solar', solar_state: 'following', limited_by: 'solar', permitted_current: 11, solar_current: 11, current: 10.7, power: 2546, grid_power: -120,
      battery_power: -450, session_limit_kind: 'soc', session_limit_soc: 80, schedule_goal: 20, schedule_slots: '12345 22:00-06:00,67 00:00-00:00' } },
  { id: 'battery', name: 'Voiture : batterie seule', options: { soc: true } },
  { id: 'reached', name: 'Limite atteinte', values: { ...paused, pause_reason: 'gate', closed_gates: 'session_limit', charge_enabled: false, session_energy: 10,
    session_charge_time: 9540, session_limit_kind: 'energy', session_limit_energy: 10, session_limit_energy_used: 10, session_limit_reached: true } },
  { id: 'energy', name: 'Limite d’énergie en cours', values: { session_limit_kind: 'energy', session_limit_energy: 10, session_limit_energy_used: 6.4 } },
  { id: 'boost', name: 'Boost en cours', options: { solar: true }, values: { charging_mode: 'solar', boost: true, boost_time: 85 } },
  { id: 'refused', name: 'Commande refusée', values: { ...paused, pause_reason: 'user_pause', charge_enabled: false } },
  { id: 'fault', name: 'Défaut', values: { ...paused, status: 'fault', problem: true, fault_code: 6, warnings: 'clock_jump', closed_gates: 'controller_fault' } },
  { id: 'link', name: 'Contrôleur injoignable', values: { status: 'unknown', charging: null, problem: null, controller_link: 'down', charge_enabled: null, pause_reason: null,
    resume_in: null, vehicle_connected: null, current: null, power: null, temperature: null, limited_by: 'comms_loss', permitted_current: 6 } },
  { id: 'offline', name: 'Borne hors ligne', offline: true },
  { id: 'readonly', name: 'Lecture seule', options: { commands: false, soc: true } },
  { id: 'readonly-all', name: 'Lecture seule, limitée', options: { ...all, commands: false },
    values: { limited_by: 'load_shedding', permitted_current: 9, current: 8.8, power: 2094, shedding_state: 'fallback', shedding_reason: 'input_stale', session_limit_kind: 'range', session_limit_range: 300 } },
  { id: 'readonly-limits', name: 'Lecture seule, deux limites', options: { commands: false, soc: true },
    values: { session_limit_kind: 'soc', session_limit_soc: 80, temporary_limit: 8, temporary_limit_left: 4800, limited_by: 'user', permitted_current: 8, current: 7.8, power: 1856 } },
  { id: 'limits', name: 'Deux limites', values: { session_limit_kind: 'energy', session_limit_energy: 10, session_limit_energy_used: 6.4,
    temporary_limit: 8, temporary_limit_left: 4800, limited_by: 'user', permitted_current: 8, current: 7.8, power: 1856 } },
  { id: 'solar-unplugged', name: 'Solaire, voiture débranchée', options: { solar: true }, values: { ...paused, charging_mode: 'solar', solar_state: 'waiting', limited_by: 'solar',
    permitted_current: 0, solar_current: 0, pause_reason: 'gate', closed_gates: 'below_minimum', vehicle_connected: false, session_energy: 0, session_charge_time: 0 } },
  { id: 'unplugged', name: 'Voiture débranchée', values: { status: 'disconnected', charging: false, vehicle_connected: false, current: 0, power: 0, session_energy: 0, session_charge_time: 0 } },
];
