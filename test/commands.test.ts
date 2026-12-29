import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Options, Values } from '../demo/fake-hass.ts';
import { CommandRunner, CONFIRM_MS, feedbackText, floor, NOTICE_MS, SETTLE_MS, type Command } from '../src/commands.ts';
import { plain, setup } from './helpers.ts';

beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-26T10:00:00Z') }));
afterEach(() => void vi.useRealTimers());

async function start(options: Options = {}, values: Values = {}) {
  const base = await setup(options, values);
  const { home, texts, read } = base;
  const runner = new CommandRunner(() => {});
  home.subscribe(() => void read().then(reader => runner.observe(reader)));
  const send = async (command: Command) => {
    runner.send(command, home.hass, await read(), texts);
  };
  const text = () => runner.feedback && plain(feedbackText(runner.feedback, texts, Date.now()));
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  return { ...base, runner, send, text, wait };
}
const all: Options = { solar: true, soc: true, range: true, badge: true };

describe('what is sent', () => {
  it.each<[Command, string, string, Record<string, unknown> | undefined]>([
    [{ kind: 'pause' }, 'switch.turn_off', 'charge_enabled', {}],
    [{ kind: 'mode', mode: 'solar' }, 'select.select_option', 'charging_mode', { option: 'solar' }],
    [{ kind: 'current', value: 10 }, 'number.set_value', 'current_limit', { value: 10 }],
    [{ kind: 'boost', value: 60 }, 'number.set_value', 'boost_time', { value: 60 }],
    [{ kind: 'boost_unplug' }, 'button.press', 'boost_until_unplugged', {}],
    [{ kind: 'limit', limit: 'energy', value: 10 }, 'number.set_value', 'session_limit_energy', { value: 10 }],
    [{ kind: 'limit', limit: 'time', value: 60 }, 'number.set_value', 'session_limit_time', { value: 60 }],
    [{ kind: 'limit', limit: 'soc', value: 80 }, 'number.set_value', 'session_limit_soc', { value: 80 }],
    [{ kind: 'limit', limit: 'range', value: 300 }, 'number.set_value', 'session_limit_range', { value: 300 }],
    [{ kind: 'temporary', amps: 8, seconds: 7200 }, 'text.set_value', 'temporary_limit_command', { value: '8000 7200' }],
  ])('%o, then it waits for the state', async (command, service, key, data) => {
    const { home, runner, send, wait } = await start(all);
    await send(command);
    expect(home.calls).toEqual([{ domain: service.split('.')[0], service: service.split('.')[1], data, entityId: `${service.split('.')[0]}.nova_000001_${key}` }]);
    await wait(home.delayMs - 1);
    expect(runner.feedback?.phase).toBe('pending');
    await wait(1);
    expect(runner.feedback).toBeNull();
    expect(home.calls).toHaveLength(1);
  });

  it.each<[Command, Values]>([
    [{ kind: 'stop_boost' }, { boost: true, boost_time: 30, charging_mode: 'solar' }],
    [{ kind: 'clear_limit' }, { session_limit_kind: 'time', session_limit_time: 60 }],
    [{ kind: 'clear_temporary' }, { temporary_limit: 8, temporary_limit_left: 600 }],
    [{ kind: 'resume' }, { status: 'paused', pause_reason: 'user_pause', charge_enabled: false }],
    [{ kind: 'resume' }, { status: 'paused', pause_reason: 'gate', closed_gates: 'rfid', charge_enabled: false, remote_start: true }],
  ])('%o ends', async (command, values) => {
    const { home, runner, send, wait } = await start(all, values);
    await send(command);
    expect(runner.feedback?.phase).toBe('pending');
    await wait(home.delayMs);
    expect(runner.feedback).toBeNull();
  });

  it('sends nothing that changes nothing', async () => {
    const { home, send } = await start(all, { session_limit_kind: 'soc', session_limit_soc: 80 });
    await send({ kind: 'mode', mode: 'normal' });
    await send({ kind: 'current', value: 16 });
    await send({ kind: 'limit', limit: 'soc', value: 80 });
    expect(home.calls).toEqual([]);
  });

  it('the same limit again is done once its count starts again', async () => {
    const { home, charger, runner, send, wait } = await start({}, { session_limit_kind: 'energy', session_limit_energy: 10, session_limit_energy_used: 4 });
    await send({ kind: 'limit', limit: 'energy', value: 10 });
    charger.set({ power: 3000 });
    await wait(1);
    expect(runner.feedback?.phase).toBe('pending');
    await wait(home.delayMs);
    expect(runner.feedback).toBeNull();
  });

  it('uses the minimum of the contract, in the unit of the entity', () => {
    expect(floor('boost', 0, 5, 'min')).toBe(15);
    expect(floor('time', 0, 5, 'min')).toBe(5);
    expect(floor('time', 0, 0.1, 'h')).toBeCloseTo(0.1);
    expect(floor('energy', 0, 1000, 'Wh')).toBe(1000);
    expect(floor('soc', 0, 1, '%')).toBe(1);
    expect(floor('range', 0, 10, 'km')).toBe(10);
  });
});

describe('what goes wrong', () => {
  it('translates a refusal, counts down and lets the user try again', async () => {
    const { home, charger, runner, send, text, wait } = await start({}, { status: 'paused', pause_reason: 'user_pause', charge_enabled: false });
    charger.pausedAt = Date.now() - 7000;
    await send({ kind: 'resume' });
    await wait(home.delayMs);
    expect(text()).toBe('Reprise refusée : la pause est trop récente. Réessayez dans 23 s.');
    expect(runner.busy('resume')).toBe(true);
    await wait(10_000);
    expect(text()).toMatch(/dans 13 s/);
    await wait(13_000);
    expect(runner.feedback).toBeNull();
    expect(home.calls).toHaveLength(1);
  });

  it.each([
    ['busy', {}, 'La borne est occupée. Réessayez.'],
    ['gate_closed', { gates: ['heartbeat_unavailable'] }, 'Charge bloquée : Signal de surveillance du contrôleur indisponible.'],
    ['gate_closed', { gates: ['rfid'] }, 'Charge bloquée : Badge requis.'],
    ['vehicle_value_unavailable', {}, 'La valeur de la voiture n’est plus disponible.'],
    ['clock_not_set', {}, 'La borne ne connaît pas encore l’heure.'],
    ['soc_out_of_range', {}, 'Valeur refusée : hors des limites de la borne.'],
    ['something_new', {}, 'La borne a refusé la commande.'],
  ])('refusal %s', async (reason, extra, expected) => {
    const { home, charger, send, text, wait } = await start(all);
    charger.next = { reason, extra };
    await send({ kind: 'limit', limit: 'soc', value: 80 });
    await wait(home.delayMs);
    expect(text()).toBe(expected);
  });

  it('a lost command is not confirmed, and is never sent again', async () => {
    const { home, charger, runner, send, text, wait } = await start();
    charger.next = 'lost';
    await send({ kind: 'pause' });
    await wait(CONFIRM_MS);
    expect(text()).toBe('Commande non confirmée. La carte montre l’état actuel de la borne.');
    await wait(NOTICE_MS);
    expect(runner.feedback).toBeNull();
    expect(home.calls).toHaveLength(1);
  });

  it('says when Home Assistant refuses to send', async () => {
    const { home, send, text, wait } = await start();
    home.failService = true;
    await send({ kind: 'pause' });
    await wait(0);
    expect(text()).toBe('Home Assistant n’a pas pu envoyer la commande.');
  });

  it('ignores an old refusal and one of another command', async () => {
    const { home, charger, runner, send, wait } = await start();
    charger.refuse('charge_enabled', 'too_soon', { retry_after_s: 20 });
    await wait(0);
    await send({ kind: 'pause' });
    charger.set({ power: 3000 });
    await wait(1);
    expect(runner.feedback?.phase).toBe('pending');
    charger.refuse('mode', 'solar_off');
    await wait(1);
    expect(runner.feedback?.phase).toBe('pending');
    await wait(home.delayMs);
    expect(runner.feedback).toBeNull();
  });

  it('a pause goes through while another command waits', async () => {
    const { home, charger, send } = await start();
    charger.next = 'lost';
    await send({ kind: 'current', value: 10 });
    await send({ kind: 'pause' });
    await send({ kind: 'pause' });
    expect(home.calls.map(call => call.service)).toEqual(['set_value', 'turn_off']);
  });

  it('a refusal shows even if another command left after', async () => {
    const { home, charger, runner, send, text, wait } = await start();
    charger.next = { reason: 'busy' };
    await send({ kind: 'pause' });
    await wait(100);
    await send({ kind: 'current', value: 10 });
    await wait(home.delayMs - 100);
    expect(text()).toBe('La borne est occupée. Réessayez.');
    await wait(100);
    expect(runner.feedback).toMatchObject({ phase: 'failed', control: 'pause' });
  });

  it('a refused resume does not hold back a pause, and is forgotten once charging', async () => {
    const { home, charger, runner, send, wait } = await start({}, { status: 'paused', pause_reason: 'user_pause', charge_enabled: false });
    charger.pausedAt = Date.now();
    await send({ kind: 'resume' });
    await wait(home.delayMs);
    expect(runner.feedback?.phase).toBe('failed');
    charger.set({ status: 'charging', pause_reason: 'none', charge_enabled: true });
    await wait(1);
    expect(runner.feedback).toBeNull();
    await send({ kind: 'pause' });
    expect(home.calls.map(call => call.service)).toEqual(['turn_on', 'turn_off']);
  });

  it('back to the stored limit before the answer is sent too', async () => {
    const { home, charger, runner, send, wait } = await start();
    await send({ kind: 'current', value: 15 });
    await send({ kind: 'current', value: 15 });
    await wait(100);
    await send({ kind: 'current', value: 16 });
    expect(home.calls.map(call => call.data['value'])).toEqual([15, 16]);
    await wait(SETTLE_MS + 1);
    charger.set({ power: 3000 });
    await wait(1);
    expect(runner.feedback).toBeNull();
    expect(charger.values['current_limit']).toBe(16);
  });

  it('a state that already looked right does not hide a refusal', async () => {
    const { home, charger, send, text, wait } = await start({}, { temporary_limit: 11, temporary_limit_left: 7200, permitted_current: 11, limited_by: 'user' });
    charger.next = { reason: 'busy' };
    await send({ kind: 'temporary', amps: 11, seconds: 7200 });
    charger.set({ power: 2000 });
    await wait(home.delayMs);
    expect(text()).toBe('La borne est occupée. Réessayez.');
    charger.set({ power: 2100 });
    await wait(1);
    expect(text()).toBe('La borne est occupée. Réessayez.');
  });
});
