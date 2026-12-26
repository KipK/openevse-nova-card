/** Sends one command at a time, and follows it until Nova publishes the result. It never sends anything again. */
import type { Hass } from './ha.ts';
import type { Key, Texts } from './i18n.ts';
import { factor, type Reader } from './reader.ts';
import { LIMIT_KEYS, modeName, type LimitKind } from './view.ts';

export type Command =
  | { kind: 'pause' | 'resume' | 'boost_unplug' | 'stop_boost' | 'clear_limit' | 'clear_temporary' }
  | { kind: 'mode'; mode: string }
  /** In the unit of the entity. */
  | { kind: 'current'; value: number }
  | { kind: 'boost'; value: number }
  | { kind: 'limit'; limit: LimitKind; value: number }
  | { kind: 'temporary'; amps: number; seconds: number };
export type Control = 'pause' | 'resume' | 'mode' | 'current' | 'boost' | 'limit' | 'temporary';

interface Plan {
  control: Control;
  key: string;
  service: [domain: string, service: string, data?: Record<string, unknown>];
  /** Names that `command_refused` gives to this command. */
  topic: string;
  pending: string;
  /** Nova shows the result. `before` holds the values at the time of sending. */
  confirms: (now: Reader) => boolean;
  /** The charger is already so: there is nothing to send, unless an earlier command is about to change it. */
  changesNothing?: boolean;
}

export type Feedback =
  | { phase: 'pending'; control: Control; text: string }
  | { phase: 'failed'; control: Control; reason: string; retryAtMs: number | null; gates: string[] }
  | { phase: 'unconfirmed' | 'not_sent'; control: Control };

/** Nova publishes a changed setting within 2 s. A lost command gives no message at all. */
export const CONFIRM_MS = 10_000;
/** Time for a refusal to arrive, when the state cannot tell a success from a command that was not handled yet. */
export const SETTLE_MS = 4000;
/** How long a result stays on screen. */
export const NOTICE_MS = 20_000;

const close = (a: number | null, b: number, tolerance = 1e-3) => a !== null && Math.abs(a - b) <= tolerance;
const TOPICS: Record<LimitKind, string> = {
  energy: 'session_limit_wh', time: 'session_limit_s', soc: 'session_limit_soc_pct', range: 'session_limit_range',
};

/** What to send and how to know it worked. */
export function plan(command: Command, before: Reader, texts: Texts): Plan {
  const t = texts.t.bind(texts);
  switch (command.kind) {
    case 'pause':
    case 'resume': {
      const on = command.kind === 'resume';
      return {
        control: command.kind, key: 'charge_enabled', service: ['switch', on ? 'turn_on' : 'turn_off'], topic: 'charge_enabled',
        pending: t(`pending.${command.kind}`), confirms: now => now.flag('charge_enabled') === on,
      };
    }
    case 'mode':
      return {
        control: 'mode', key: 'charging_mode', service: ['select', 'select_option', { option: command.mode }], topic: 'mode',
        pending: t('pending.mode', { value: modeName(texts, command.mode) }), confirms: now => now.code('charging_mode') === command.mode,
        changesNothing: before.code('charging_mode') === command.mode,
      };
    case 'current':
      return {
        control: 'current', key: 'current_limit', service: ['number', 'set_value', { value: command.value }], topic: 'current_limit_ma',
        pending: t('pending.current', { value: `${texts.number(command.value, 1)} ${before.unit('current_limit')}` }),
        confirms: now => close(now.shown('current_limit'), command.value),
        changesNothing: close(before.shown('current_limit'), command.value),
      };
    case 'boost':
      return {
        control: 'boost', key: 'boost_time', service: ['number', 'set_value', { value: command.value }], topic: 'boost_s',
        pending: t('pending.boost'), confirms: now => now.flag('boost') === true && now.number('boost_time') !== null,
      };
    case 'boost_unplug':
      return {
        control: 'boost', key: 'boost_until_unplugged', service: ['button', 'press'], topic: 'boost',
        pending: t('pending.boost'), confirms: now => now.flag('boost') === true,
      };
    case 'stop_boost':
      return {
        control: 'boost', key: 'stop_boost', service: ['button', 'press'], topic: 'stop_boost',
        pending: t('pending.stop_boost'), confirms: now => now.flag('boost') === false,
      };
    case 'clear_limit':
      return {
        control: 'limit', key: 'clear_session_limit', service: ['button', 'press'], topic: 'clear_session_limit',
        pending: t('pending.clear'), confirms: now => now.code('session_limit_kind') === 'none',
      };
    case 'limit': {
      const { limit, value } = command;
      const key = LIMIT_KEYS[limit];
      // Nova keeps whole kilometres or miles: another unit in Home Assistant can come back rounded.
      const matches = (reader: Reader) => reader.code('session_limit_kind') === limit
        && close(reader.shown(key), value, limit === 'range' ? 1 : 1e-3);
      const counter = limit === 'energy' ? 'session_limit_energy_used' : limit === 'time' ? 'session_limit_time_used' : null;
      const used = counter && before.number(counter);
      const again = matches(before);
      return {
        control: 'limit', key, service: ['number', 'set_value', { value }], topic: TOPICS[limit], pending: t('pending.limit'),
        // The same limit again only starts its count again: without a count there is nothing to change, nor to see.
        changesNothing: again && !used,
        confirms: now => matches(now) && (!again || !used || (now.number(counter!) ?? Infinity) < used),
      };
    }
    case 'temporary':
      return {
        control: 'temporary', key: 'temporary_limit_command', topic: 'temporary_limit', pending: t('pending.limit'),
        service: ['text', 'set_value', { value: `${Math.round(command.amps * 1000)} ${Math.round(command.seconds)}` }],
        confirms: now => close(now.number('temporary_limit'), command.amps)
          && close(now.left('temporary_limit_left'), command.seconds, 25),
      };
    case 'clear_temporary':
      return {
        control: 'temporary', key: 'temporary_limit_command', topic: 'temporary_limit', pending: t('pending.clear'),
        service: ['text', 'set_value', { value: '0' }], confirms: now => now.number('temporary_limit') === 0,
      };
  }
}

/** The lowest value above "none" that Nova accepts, in the unit of the entity. The range of the entity does not say it. */
export function floor(kind: LimitKind | 'boost', min: number, step: number, unit: string): number {
  const base = { energy: 1, time: 300, boost: 900, soc: 0, range: 0 }[kind];
  return Math.max(min || step, Math.ceil(base / factor(unit) / step - 1e-9) * step);
}

/** A command on its way, or its result while that stays on screen. */
interface Entry {
  plan: Plan;
  feedback: Feedback;
  /** The state already showed the result before Nova could answer: it proves nothing until this time. */
  settledAtMs: number;
  /** What the state said last, to see the moment when it turns true. */
  confirmed: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** Follows one command for each control: a refusal is never lost because another command left after it. */
export class CommandRunner {
  /** The one to show is the last. */
  private readonly entries = new Map<Control, Entry>();
  /** The last refusal seen; undefined before the first look. */
  private refusal: string | null | undefined;

  constructor(private readonly changed: () => void) {}

  get feedback(): Feedback | null {
    return [...this.entries.values()].at(-1)?.feedback ?? null;
  }

  busy(control: Control, nowMs = Date.now()): boolean {
    const feedback = this.entries.get(control)?.feedback;
    return feedback !== undefined
      && (feedback.phase === 'pending' || (feedback.phase === 'failed' && (feedback.retryAtMs ?? 0) > nowMs));
  }

  /** A new current limit replaces the one that waits: the slider stays usable. */
  send(command: Command, hass: Hass, reader: Reader, texts: Texts): void {
    const next = plan(command, reader, texts);
    const entity = reader.entity(next.key);
    if (!entity || (next.control !== 'current' && this.busy(next.control))) return;
    const waiting = this.entries.get(next.control);
    if (next.changesNothing && waiting?.feedback.phase !== 'pending') return;
    if (waiting?.feedback.phase === 'pending' && waiting.plan.pending === next.pending) return;
    this.refusal = reader.entity('command_refused')?.state ?? null;
    // The user changed their mind: the result of the opposite command no longer matters.
    if (next.control === 'pause') this.drop('resume');
    if (next.control === 'resume') this.drop('pause');
    const confirmed = next.confirms(reader);
    const entry: Entry = {
      plan: next, confirmed, settledAtMs: confirmed ? Date.now() + SETTLE_MS : 0,
      feedback: { phase: 'pending', control: next.control, text: next.pending },
    };
    this.show(entry, CONFIRM_MS, () => this.finish(entry, { phase: 'unconfirmed', control: next.control }));
    if (confirmed) setTimeout(this.changed, SETTLE_MS + 50);
    const [domain, service, data] = next.service;
    hass.callService(domain, service, data, { entity_id: entity.entity_id }).catch(() => {
      if (this.follows(entry) && entry.feedback.phase === 'pending') this.finish(entry, { phase: 'not_sent', control: next.control });
    });
  }

  /** Call it with each new state. */
  observe(reader: Reader): void {
    this.readRefusal(reader);
    for (const entry of [...this.entries.values()]) {
      const before = entry.confirmed;
      entry.confirmed = entry.plan.confirms(reader);
      const done = entry.feedback.phase === 'pending' ? Date.now() >= entry.settledAtMs : !before;
      if (entry.confirmed && done) {
        this.drop(entry.plan.control);
        this.changed();
      }
    }
  }

  reset(): void {
    for (const control of [...this.entries.keys()]) this.drop(control);
    this.refusal = undefined;
    this.changed();
  }

  private readRefusal(reader: Reader): void {
    const refused = reader.entity('command_refused');
    const state = refused?.state ?? null;
    const seen = this.refusal;
    if (state === 'unavailable' || state === seen) return;
    this.refusal = state;
    if (!refused || seen === undefined || state === 'unknown') return;
    const { command, reason, retry_after_s: retry, gates } = refused.attributes;
    const entry = [...this.entries.values()].find(one => one.feedback.phase === 'pending' && one.plan.topic === command);
    if (!entry) return;
    const seconds = typeof retry === 'number' && retry > 0 ? retry : null;
    this.finish(entry, {
      phase: 'failed', control: entry.plan.control, reason: String(reason ?? ''),
      retryAtMs: seconds === null ? null : Date.now() + seconds * 1000,
      gates: Array.isArray(gates) ? gates.map(String) : [],
    }, seconds === null ? NOTICE_MS : seconds * 1000);
  }

  private follows(entry: Entry): boolean {
    return this.entries.get(entry.plan.control) === entry;
  }

  private drop(control: Control): void {
    clearTimeout(this.entries.get(control)?.timer);
    this.entries.delete(control);
  }

  private finish(entry: Entry, feedback: Feedback, forMs = NOTICE_MS): void {
    entry.feedback = feedback;
    this.show(entry, forMs, () => {
      this.drop(entry.plan.control);
      this.changed();
    });
  }

  private show(entry: Entry, forMs: number, then: () => void): void {
    const { control } = entry.plan;
    this.drop(control);
    this.entries.set(control, entry);
    entry.timer = setTimeout(then, forMs);
    this.changed();
  }
}

export function feedbackText(feedback: Feedback, texts: Texts, nowMs: number): string {
  const t = texts.t.bind(texts);
  if (feedback.phase === 'pending') return feedback.text;
  if (feedback.phase !== 'failed') return t(`result.${feedback.phase}`);
  const { reason, retryAtMs, gates } = feedback;
  if (reason === 'too_soon') {
    const left = retryAtMs === null ? 0 : (retryAtMs - nowMs) / 1000;
    return left > 0 ? t('refused.retry_in', { time: texts.left(left) }) : t('refused.too_soon');
  }
  const named = gates.map(gate => texts.code('gate', gate)).filter(name => name !== null);
  if (reason === 'gate_closed' && named.length) return t('refused.gates', { gates: named.join(', ') });
  if (reason.endsWith('_out_of_range') || reason === 'invalid_payload') return t('refused.out_of_range');
  return texts.code('refused', reason) ?? t('refused.generic' satisfies Key);
}
