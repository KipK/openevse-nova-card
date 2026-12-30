/** What the card shows, from the values of the charger. It holds no state and touches no page. */
import type { Texts, Key } from './i18n.ts';
import type { IconName } from './icons.ts';
import { factor, type Range, type Reader } from './reader.ts';
import { nextChange, parseSlots } from './schedule.ts';

export type Tone = 'ok' | 'info' | 'warn' | 'bad' | 'idle';
export type LimitKind = 'energy' | 'time' | 'soc' | 'range';
export type MainAction = 'pause' | 'resume' | 'resume_unlimited' | 'stay_paused' | 'normal' | 'badge_free' | 'badge_free_unlimited';

export interface View {
  /** The large picture of the state. */
  scene: IconName;
  tone: Tone;
  title: string;
  reason: string;
  /** Whether a car is plugged in; null when Nova does not know. */
  plugged: boolean | null;
  /** W, while the car takes power. */
  powerW: number | null;
  /** A measured, while the car takes power. */
  currentA: number | null;
  gauge: { icon: IconName; percent: number | null; mark: number | null; label: string; text: string } | null;
  facts: { energy: string; time: string } | null;
  chosenA: number | null;
  /** A, when lower than the chosen limit. */
  allowedA: number | null;
  /** The slider of the current limit, if it can be set. */
  ampRange: Range | null;
  mode: string | null;
  modes: string[];
  /** The limit that stops the charge: `target` alone, or with the progress in `text`. */
  limit: { kind: LimitKind; target: string; text: string; reached: boolean } | null;
  /** The current lowered for a while. */
  slow: { amps: number; text: string } | null;
  /** What the tile of both limits says. */
  limitsText: string;
  limitsIcon: IconName;
  limitKinds: LimitKind[];
  canClearLimit: boolean;
  canSlow: boolean;
  main: MainAction | 'stopping' | null;
  boost: 'offer' | 'on' | null;
  boostLeft: string;
  /** Waiting for the sun or a slot: Boost is then the likely action, not a pause. */
  boostFirst: boolean;
  alerts: number;
  /** A time that changes every second is on screen. */
  ticking: boolean;
}

export const LIMIT_KEYS = {
  energy: 'session_limit_energy', time: 'session_limit_time', soc: 'session_limit_soc', range: 'session_limit_range',
} as const;
const MIN_CHARGE_A = 6;
const SHORT_CHARGE_A = 8;
const NEEDS_INSTALLER = ['no_source', 'input_missing', 'settings_unreadable'];

const EMPTY: View = {
  scene: 'charging',
  tone: 'idle', title: '', reason: '', plugged: null, powerW: null, currentA: null, gauge: null, facts: null, chosenA: null, allowedA: null, ampRange: null,
  mode: null, modes: [], limit: null, slow: null, limitsText: '', limitsIcon: 'limit', limitKinds: [], canClearLimit: false, canSlow: false,
  main: null, boost: null, boostLeft: '', boostFirst: false, alerts: 0, ticking: false,
};

/** A card without values: no charger chosen, not found, or Home Assistant lost. */
export function messageView(texts: Texts, kind: 'choose' | 'missing' | 'empty' | 'loading' | 'ha_lost' | 'offline'): View {
  return { ...EMPTY, scene: kind === 'offline' || kind === 'ha_lost' ? 'offline' : 'charging', title: texts.t(`title.${kind}`), reason: kind === 'loading' ? '' : texts.t(`help.${kind}`) };
}

export function modeName(texts: Texts, mode: string): string {
  return texts.code('mode', mode) ?? mode;
}

/** A value of a limit in the unit of its entity. */
export function limitValue(texts: Texts, kind: LimitKind, value: number, unit: string): string {
  if (kind === 'time') return texts.duration(value * factor(unit));
  return `${texts.number(value, 1)} ${kind === 'soc' ? '%' : unit}`;
}

/** The range of the car in the unit of the limit by range, so that both compare. */
export function carRange(reader: Reader): { value: number; unit: string } | null {
  const km = reader.number('vehicle_range');
  if (km === null) return null;
  const unit = reader.unit('session_limit_range') || reader.unit('vehicle_range');
  return { value: Math.round(km / factor(unit)), unit };
}

function limitInForce(reader: Reader, texts: Texts): (NonNullable<View['limit']> & { percent: number | null; value: number }) | null {
  const kind = reader.code('session_limit_kind');
  if (kind === null || !Object.hasOwn(LIMIT_KEYS, kind)) return null;
  const known = kind as LimitKind;
  const key = LIMIT_KEYS[known];
  const value = reader.shown(key);
  // A limit in a unit that is no longer the one chosen has no value: it is still in force.
  if (!value) return { kind: known, target: '—', value: Infinity, text: '—', reached: reader.flag('session_limit_reached') === true, percent: null };
  const unit = reader.unit(key);
  const target = limitValue(texts, known, value, unit);
  const used = known === 'energy' ? reader.number('session_limit_energy_used')
    : known === 'time' ? reader.number('session_limit_time_used')
    : known === 'soc' ? reader.number('vehicle_soc') : carRange(reader)?.value ?? null;
  const total = known === 'energy' || known === 'time' ? value * factor(unit) : value;
  const done = used === null ? '–'
    : known === 'time' ? texts.duration(Math.min(used, total))
    // Cut, not rounded: a limit that is not reached must not read as reached.
    : known === 'energy' ? texts.number(Math.floor(Math.min(used, total) / factor(unit) * 10 + 1e-6) / 10, 1)
    : texts.number(used);
  return {
    kind: known, target, value, text: `${done} / ${target}`, reached: reader.flag('session_limit_reached') === true,
    percent: used === null ? null : Math.min(100, Math.max(0, used / total * 100)),
  };
}

export function buildView(reader: Reader, texts: Texts, nowMs: number, timeZone?: string): View {
  const statusEntity = reader.entity('status');
  if (!statusEntity) return messageView(texts, 'empty');
  if (statusEntity.state === 'unavailable') return messageView(texts, 'offline');

  const t = texts.t.bind(texts);
  const status = reader.code('status') ?? 'unknown';
  const mode = reader.code('charging_mode');
  const paused = reader.code('pause_reason');
  const gates = reader.list('closed_gates');
  const limitedBy = reader.code('limited_by');
  const permitted = reader.wholeAmps('permitted_current');
  const connected = reader.flag('vehicle_connected');
  const boostOn = reader.flag('boost') === true;
  const limit = limitInForce(reader, texts);
  const reached = limit?.reached === true && status !== 'fault';
  const temporary = reader.number('temporary_limit') ?? 0;
  const chosen = reader.number('current_limit');
  const accepts = reader.writable('charge_enabled', 'switch');
  // While Nova does not know the state, a command cannot reach the controller.
  const live = status !== 'unknown';
  const controls = live && status !== 'fault';
  const solarState = reader.code('solar_state');
  const sunDecides = mode === 'solar' || (mode === 'scheduled' && solarState !== null && solarState !== 'off');
  const onlyGate = (name: string) => gates.every(gate => gate === name);
  const waitsForSun = sunDecides && connected === true && limitedBy === 'solar'
    && permitted !== null && permitted < MIN_CHARGE_A && onlyGate('below_minimum');
  const waitsForSlot = connected === true && gates.length > 0 && onlyGate('schedule');
  const needsBadge = gates.includes('rfid');
  /** Null from an older Nova, which does not say it. */
  const badge = reader.code('rfid');
  // Nova does not name the short charge at plug-in: it charges where only the sun or a slot could start one, and neither decides.
  const shortCharge = status === 'charging' && !boostOn && permitted !== null && permitted <= SHORT_CHARGE_A
    && (mode === 'solar' ? solarState === 'off' : mode === 'scheduled' && reader.has('schedule_slots') && (solarState === null || solarState === 'off')
      && (reader.flag('schedule_in_slot') !== true || reader.flag('schedule_goal_reached') === true));
  const resumeIn = reader.left('resume_in') ?? 0;
  const warnings = reader.list('warnings');

  const view: View = {
    ...EMPTY,
    alerts: warnings.length,
    chosenA: chosen,
    allowedA: live && chosen !== null && permitted !== null && permitted < chosen ? permitted : null,
    mode,
    facts: {
      energy: known(reader.number('session_energy'), value => texts.energy(value)),
      time: known(reader.number('session_charge_time'), value => texts.duration(value)),
    },
    plugged: live ? connected : null,
    limit: limit && { kind: limit.kind, target: limit.target, text: limit.text, reached: limit.reached },
    slow: temporary > 0 ? slowed() : null,
    powerW: status === 'charging' ? reader.number('power') : null,
    currentA: status === 'charging' ? reader.number('current') : null,
  };

  if (controls) {
    view.ampRange = reader.range('current_limit');
    if (reader.writable('charging_mode', 'select')) view.modes = reader.options('charging_mode');
    view.limitKinds = (Object.keys(LIMIT_KEYS) as LimitKind[]).filter(kind => reader.range(LIMIT_KEYS[kind]) !== null
      && (kind !== 'soc' || reader.number('vehicle_soc') !== null) && (kind !== 'range' || reader.number('vehicle_range') !== null));
    view.canClearLimit = limit !== null && reader.writable('clear_session_limit', 'button');
    view.canSlow = view.ampRange !== null && reader.writable('temporary_limit_command', 'text');
    if (accepts) view.main = mainAction();
    if (view.modes.length === 0 && view.main === 'normal') view.main = null;
    if (boostOn) {
      if (reader.writable('stop_boost', 'button')) view.boost = 'on';
    // A Boost never stands for a badge; a resume does, if the installer allowed it.
    } else if ((mode === 'solar' || mode === 'scheduled') && status !== 'disabled' && !needsBadge && reader.range('boost_time') !== null) {
      view.boost = 'offer';
      view.boostFirst = view.main === 'stay_paused' && resumeIn === 0;
    }
  }
  /** Whole minutes, not to read "0 min" at the end; null until the car is unplugged. */
  const boostSeconds = reader.left('boost_time');
  const boostTime = boostSeconds ? texts.duration(Math.ceil(boostSeconds / 60) * 60) : null;
  if (boostOn) view.boostLeft = boostTime ? t('boost.left', { time: boostTime }) : t('boost.until_unplug');

  if (live) view.gauge = gauge();
  const said = say();
  view.title = said.title;
  view.reason = said.reason;
  view.tone = said.tone;
  view.scene = scene();
  view.limitsText = limitsText();
  view.limitsIcon = limitsIcon();
  view.ticking = resumeIn > 0 || solarState === 'holding';
  return view;

  function known(value: number | null, format: (value: number) => string): string {
    return value === null ? '—' : format(value);
  }

  function slowed(): View['slow'] {
    const left = reader.left('temporary_limit_left');
    const current = texts.amps(temporary);
    return { amps: temporary, text: left === null ? current : t('detail.temporary_value', { current, time: texts.left(left) }) };
  }

  function limitsText(): string {
    const left = reader.left('temporary_limit_left');
    if (view.limit && view.slow) return `${view.limit.target} · ${texts.amps(temporary)}`;
    if (view.limit) return view.limit.text;
    if (view.slow) return left === null ? texts.amps(temporary) : `${texts.amps(temporary)} · ${texts.left(left)}`;
    return reader.code('session_limit_kind') === null ? '—' : t('tile.none');
  }

  function limitsIcon(): IconName {
    if (view.limit) return view.limit.kind;
    if (view.slow) return 'slow';
    return reader.number('vehicle_soc') === null ? 'limit' : 'soc';
  }

  function mainAction(): View['main'] {
    if (mode === 'off') return status === 'charging' ? 'stopping' : 'normal';
    if (status === 'disabled') return null;
    // Before the pause and the waits: nothing else starts without a badge. An older Nova does not say whether a resume stands for one.
    if (needsBadge && reader.has('rfid')) return badgeFreeStart();
    if (paused === 'external' || paused === 'user_pause') return 'resume';
    // Before the waits: the resume ends the limit.
    if (reached) return 'resume_unlimited';
    if (paused === 'gate' || paused === 'min_off_time') return resumeIn > 0 || waitsForSun || waitsForSlot ? 'stay_paused' : null;
    return connected === true && reader.flag('charge_enabled') === true ? 'pause' : null;
  }

  /** As the web page of Nova: allowed by the installer, for a car that is there, with a reader that works. */
  function badgeFreeStart(): View['main'] {
    // Refused while something other than the sun leaves less than 6 A.
    const capped = gates.includes('below_minimum') && (limitedBy !== 'solar' || (reader.wholeAmps('shedding_current') ?? MIN_CHARGE_A) < MIN_CHARGE_A);
    const readerWorks = badge === 'waiting' || badge === 'unknown_badge';
    if (reader.flag('remote_start') !== true || connected !== true || capped || !readerWorks) return null;
    return reached ? 'badge_free_unlimited' : 'badge_free';
  }

  function gauge(): View['gauge'] {
    const soc = reader.number('vehicle_soc');
    if (soc !== null && (connected === true || limit?.kind === 'soc')) {
      return {
        icon: 'soc', percent: Math.min(100, Math.max(0, soc)), mark: limit?.kind === 'soc' && limit.value <= 100 ? limit.value : null, label: t('gauge.soc'),
        text: limit?.kind === 'soc' ? limit.text : `${texts.number(soc)} %`,
      };
    }
    if (limit && limit.percent !== null) {
      return { icon: limit.kind, percent: limit.percent, mark: null, label: t(limit.kind === 'range' ? 'gauge.range' : 'gauge.limit'), text: limit.text };
    }
    const range = carRange(reader);
    return range && connected === true
      ? { icon: 'range', percent: null, mark: null, label: t('gauge.range'), text: `${texts.number(range.value)} ${range.unit}` } : null;
  }

  function scene(): IconName {
    if (!live) return 'link';
    if (status === 'fault') return 'fault';
    if (status === 'disabled') return 'off';
    if (status === 'disconnected' || (connected === false && status !== 'charging')) return 'unplugged';
    if (mode === 'off' && status !== 'charging') return 'off';
    if (reached) return 'reached';
    if (paused === 'user_pause' || paused === 'external') return 'paused';
    if (resumeIn > 0 || waitsForSlot) return 'waiting';
    if (limitedBy === 'load_shedding' && (view.allowedA !== null || gates.length > 0)) return 'shedding';
    if (boostOn) return 'boost';
    if (sunDecides && limitedBy === 'solar') return 'solar';
    if (status === 'charging') return 'charging';
    return status === 'connected' ? 'connected' : 'paused';
  }

  function say(): Pick<View, 'title' | 'reason' | 'tone'> {
    if (!live) {
      const link = reader.code('controller_link');
      if (link === 'syncing') return { title: t('title.link_syncing'), reason: t('help.link_syncing'), tone: 'idle' };
      if (link === 'down' || link === 'unsupported') return { title: t(`title.link_${link}`), reason: t(`help.link_${link}`), tone: 'bad' };
      return { title: t('status.unknown'), reason: t('help.stalled'), tone: 'bad' };
    }
    if (status === 'fault') {
      const code = reader.code('fault_code');
      return { title: t('status.fault'), reason: code ? t('reason.fault_code', { code }) : '', tone: 'bad' };
    }
    if (mode === 'off' && status !== 'charging') return { title: t('status.off'), reason: '', tone: 'idle' };
    const title = texts.code('status', status) ?? status;
    if (status === 'disabled') return { title, reason: '', tone: 'warn' };
    const [reason, warn] = why();
    const tone = warn ? 'warn' : status === 'charging' ? 'ok' : status === 'disconnected' ? 'idle' : 'info';
    return { title, reason, tone };
  }

  /** One sentence, the most useful first, and whether something is in the way. */
  function why(): [string, boolean?] {
    const current = permitted === null ? '—' : texts.amps(permitted);
    if (needsBadge && (badge === 'unknown_badge' || badge === 'reader_error' || badge === 'settings_error')) return [t(`reason.${badge}`), true];
    // One tap also ends a pause or a reached limit. Without a car, nobody waits for a badge.
    if (needsBadge && connected !== false) return [t('reason.badge'), true];
    if (limit && reached) return [t(limit.kind === 'soc' || limit.kind === 'range' ? 'reason.limit_at' : 'reason.limit_after', { value: limit.target })];
    if (paused === 'user_pause' || paused === 'external') return [t(`reason.${paused}`)];
    if (paused === 'resuming') return [t('reason.resuming')];
    if (resumeIn > 0) return [t('reason.resumes_in', { time: texts.left(resumeIn) })];
    // What only an option can explain comes before the option itself.
    const other = gates.find(gate => !['below_minimum', 'schedule', 'mode_off', 'session_limit', 'rfid'].includes(gate));
    if (other) return [texts.code('gate', other)?.concat('.') ?? t('reason.blocked'), true];
    if (shortCharge) return [t('reason.short_charge')];
    if (limitedBy === 'load_shedding' && (view.allowedA !== null || gates.length)) return shedding(current);
    const planned = schedule();
    if (planned) return planned;
    if (sunDecides && limitedBy === 'solar') return solar(current);
    if (mode === 'solar' && solarState === null) return [t('reason.solar_off'), true];
    if (paused === 'min_off_time') return [t('reason.min_off_time')];
    if (gates.includes('below_minimum')) return [`${t('gate.below_minimum')}.`, true];
    if (paused === 'gate' && !needsBadge) return [t('reason.blocked'), true];
    if (temporary > 0 && limitedBy === 'user' && (permitted === null || Math.floor(temporary) <= permitted)) {
      const left = reader.left('temporary_limit_left');
      return [left === null ? t('reason.limited', { current }) : t('reason.temporary', { current: texts.amps(temporary), time: texts.left(left) })];
    }
    if (view.allowedA !== null && limitedBy !== 'user' && limitedBy !== 'solar') {
      const key = `reason.${limitedBy}`;
      return [t(['cable', 'installer', 'controller_max', 'comms_loss'].includes(limitedBy ?? '') ? key as Key : 'reason.limited', { current }), true];
    }
    if (boostOn) return [boostTime ? t('reason.boost_left', { time: boostTime }) : t('reason.boost_unplug')];
    // At or above the target, only a new value of the car can stop the charge.
    if (limit?.kind === 'soc' && connected === true && (reader.number('vehicle_soc') ?? 0) >= limit.value) return [t('reason.limit_car')];
    if (limit?.kind === 'range' && connected === true && (carRange(reader)?.value ?? 0) >= limit.value) return [t('reason.limit_car')];
    if (connected === false && (limit?.kind === 'energy' || limit?.kind === 'time')) return [t('reason.limit_unplugged')];
    return [''];
  }

  function shedding(current: string): [string, boolean] {
    const fallback = reader.code('shedding_state') === 'fallback';
    const code = reader.code('shedding_reason') ?? 'unknown';
    const reason = texts.code('why', code) ?? t('why.unknown');
    if (permitted !== null && permitted >= MIN_CHARGE_A) {
      return [fallback ? t('reason.shedding_slowed', { current, why: reason }) : t('reason.shedding_reduced', { current }), true];
    }
    if (!fallback) return [t('reason.shedding_house'), true];
    return [t(NEEDS_INSTALLER.includes(code) ? 'reason.shedding_fix' : 'reason.shedding_paused', { why: reason }), true];
  }

  function solar(current: string): [string, boolean?] {
    const hold = reader.left('solar_hold_left') ?? 0;
    if (solarState === 'holding') return [hold > 0 ? t('reason.solar_holding', { time: texts.left(hold) }) : t('reason.solar_holding_short')];
    if (solarState === 'no_data') {
      return [t('reason.solar_no_value', { why: texts.code('why', reader.code('solar_reason') ?? '') ?? t('why.unknown') }), true];
    }
    return [solarState === 'waiting' ? t('reason.solar_waiting') : t('reason.solar_following', { current })];
  }

  function schedule(): [string, boolean?] | null {
    if (mode !== 'scheduled' || boostOn) return null;
    if (!reader.has('schedule_slots')) return [t('reason.schedule_off'), true];
    const left = reader.left('schedule_next_change');
    const next = left === null ? null : nextChange(left, parseSlots(reader.code('schedule_slots')), nowMs, timeZone);
    const when = next && (next.day === null ? t('when.at', { time: next.clock }) : t('when.day', { day: texts.day(next.day), time: next.clock }));
    const goalReached = reader.flag('schedule_goal_reached') === true;
    if (sunDecides) {
      if (solarState !== 'waiting' || limitedBy !== 'solar') return null;
      if (goalReached) return [t('reason.schedule_goal_sun')];
      return when ? [t('reason.schedule_sun_or_slot', { when })] : null;
    }
    if (gates.includes('schedule')) {
      if (reader.flag('schedule_in_slot') === null) return [t('reason.schedule_unknown'), true];
      if (goalReached) return [t('reason.schedule_goal', { value: texts.energy(reader.number('schedule_goal') ?? 0) })];
      return when ? [t('reason.schedule_waiting', { when })] : null;
    }
    if (reader.flag('schedule_in_slot') !== true || goalReached || limitedBy !== 'user' || status !== 'charging' || !next) return null;
    return [t('reason.schedule_slot', { when: next.day === null ? next.clock : t('when.day', { day: texts.day(next.day), time: next.clock }) })];
  }
}
