/** Sends one command at a time, and follows it until Nova publishes the result. It never sends anything again. */
import type { Hass } from './ha.ts';
import type { Key, Texts } from './i18n.ts';
import { factor, type Reader } from './reader.ts';
import type { EntityIndex } from './registry.ts';
import { LIMIT_KEYS, modeName, type LimitKind } from './view.ts';

export type Command =
  | { kind: 'pause' | 'resume' | 'boost_unplug' | 'stop_boost' | 'clear_limit' | 'clear_temporary' }
  | { kind: 'mode'; mode: string }
  /** In the unit of the entity. */
  | { kind: 'current'; value: number }
  | { kind: 'boost'; value: number }
  | { kind: 'limit'; limit: LimitKind; value: number }
  | { kind: 'temporary'; amps: number; seconds: number };
export type Control = 'main' | 'mode' | 'current' | 'boost' | 'limit' | 'temporary';

interface Plan {
  control: Control;
  key: string;
  service: [domain: string, service: string, data?: Record<string, unknown>];
  /** Names that `command_refused` gives to this command. */
  topic: string;
  pending: string;
  /** Nova shows the result. `before` holds the values at the time of sending. */
  confirms: (now: Reader) => boolean;
}

export type Feedback =
  | { phase: 'pending'; control: Control; text: string }
  | { phase: 'failed'; control: Control; reason: string; retryAtMs: number | null; gates: string[] }
  | { phase: 'unconfirmed' | 'not_sent'; control: Control };

/** Nova publishes a changed setting within 2 s. A lost command gives no message at all. */
export const CONFIRM_MS = 10_000;
/** How long a result stays on screen. */
export const NOTICE_MS = 20_000;

const close = (a: number | null, b: number, tolerance = 1e-3) => a !== null && Math.abs(a - b) <= tolerance;
const TOPICS: Record<LimitKind, string> = {
  energy: 'session_limit_wh', time: 'session_limit_s', soc: 'session_limit_soc_pct', range: 'session_limit_range',
};

/** What to send and how to know it worked, or null when it would change nothing. */
export function plan(command: Command, before: Reader, texts: Texts): Plan | null {
  const t = texts.t.bind(texts);
  switch (command.kind) {
    case 'pause':
    case 'resume': {
      const on = command.kind === 'resume';
      return {
        control: 'main', key: 'charge_enabled', service: ['switch', on ? 'turn_on' : 'turn_off'], topic: 'charge_enabled',
        pending: t(`pending.${command.kind}`), confirms: now => now.flag('charge_enabled') === on,
      };
    }
    case 'mode':
      if (before.code('charging_mode') === command.mode) return null;
      return {
        control: 'mode', key: 'charging_mode', service: ['select', 'select_option', { option: command.mode }], topic: 'mode',
        pending: t('pending.mode', { value: modeName(texts, command.mode) }), confirms: now => now.code('charging_mode') === command.mode,
      };
    case 'current':
      if (close(before.shown('current_limit'), command.value)) return null;
      return {
        control: 'current', key: 'current_limit', service: ['number', 'set_value', { value: command.value }], topic: 'current_limit_ma',
        pending: t('pending.current', { value: `${texts.number(command.value, 1)} ${before.unit('current_limit')}` }),
        confirms: now => close(now.shown('current_limit'), command.value),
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
      // The same limit again only starts its count again: without a count there is nothing to change, nor to see.
      if (again && !used) return null;
      return {
        control: 'limit', key, service: ['number', 'set_value', { value }], topic: TOPICS[limit], pending: t('pending.limit'),
        confirms: now => matches(now) && (!again || (now.number(counter!) ?? Infinity) < used!),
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

export class CommandRunner {
  feedback: Feedback | null = null;
  private plan: Plan | null = null;
  private refusal: string | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private run = 0;

  constructor(private readonly changed: () => void) {}

  busy(control: Control, nowMs = Date.now()): boolean {
    const feedback = this.feedback;
    return feedback?.control === control
      && (feedback.phase === 'pending' || (feedback.phase === 'failed' && (feedback.retryAtMs ?? 0) > nowMs));
  }

  /** A new current limit replaces the one that waits: the slider stays usable. */
  send(command: Command, hass: Hass, index: EntityIndex, reader: Reader, texts: Texts): void {
    const next = plan(command, reader, texts);
    const entityId = next && index.get(next.key);
    if (!next || !entityId || (next.control !== 'current' && this.busy(next.control))) return;
    const run = ++this.run;
    this.plan = next;
    this.refusal = reader.entity('command_refused')?.state;
    this.show({ phase: 'pending', control: next.control, text: next.pending }, CONFIRM_MS, () => {
      this.finish({ phase: 'unconfirmed', control: next.control });
    });
    const [domain, service, data] = next.service;
    hass.callService(domain, service, data, { entity_id: entityId }).catch(() => {
      if (run === this.run && this.plan) this.finish({ phase: 'not_sent', control: next.control });
    });
  }

  /** Call it with each new state. */
  observe(reader: Reader): void {
    if (!this.plan) return;
    const refused = reader.entity('command_refused');
    if (refused && refused.state !== this.refusal && refused.state !== 'unavailable' && refused.state !== 'unknown') {
      const { command, reason, retry_after_s: retry, gates } = refused.attributes;
      if (command === this.plan.topic) {
        const seconds = typeof retry === 'number' && retry > 0 ? retry : null;
        this.finish({
          phase: 'failed', control: this.plan.control, reason: String(reason ?? ''),
          retryAtMs: seconds === null ? null : Date.now() + seconds * 1000,
          gates: Array.isArray(gates) ? gates.map(String) : [],
        }, seconds === null ? NOTICE_MS : seconds * 1000);
        return;
      }
      this.refusal = refused.state;
    }
    if (this.plan.confirms(reader)) this.reset();
  }

  reset(): void {
    this.run++;
    this.plan = null;
    this.feedback = null;
    clearTimeout(this.timer);
    this.changed();
  }

  private finish(feedback: Feedback, forMs = NOTICE_MS): void {
    this.plan = null;
    this.show(feedback, forMs, () => this.reset());
  }

  private show(feedback: Feedback, forMs: number, then: () => void): void {
    this.feedback = feedback;
    clearTimeout(this.timer);
    this.timer = setTimeout(then, forMs);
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
