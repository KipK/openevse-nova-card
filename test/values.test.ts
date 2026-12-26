import { describe, expect, it } from 'vitest';
import { Texts } from '../src/i18n.ts';
import { en } from '../src/locales/en.ts';
import { fr } from '../src/locales/fr.ts';
import { Arrivals, Reader } from '../src/reader.ts';
import { nextChange, parseSlots } from '../src/schedule.ts';
import { setup } from './helpers.ts';

describe('units', () => {
  it('reads the same value whatever unit the user chose', async () => {
    const { home, read } = await setup({}, { power: 3.76, session_energy: 6400 });
    const reader = await read();
    reader.entity('power')!.attributes['unit_of_measurement'] = 'kW';
    reader.entity('session_energy')!.attributes['unit_of_measurement'] = 'Wh';
    expect(reader.number('power')).toBeCloseTo(3760);
    expect(reader.number('session_energy')).toBeCloseTo(6.4);
    expect(home.calls).toEqual([]);
  });
});

describe('remaining times', () => {
  it('counts down from the arrival, whatever the clock of the browser says', async () => {
    const { home } = await setup({}, { resume_in: 60 });
    const index = new Map([['resume_in', ['sensor.nova_000001_resume_in']]]);
    const arrivals = new Arrivals();
    const entity = home.hass.states['sensor.nova_000001_resume_in']!;
    const wrongClock = Date.parse(entity.last_updated) - 3_600_000;
    const left = (now: number) => new Reader(home.hass, index, now, arrivals).left('resume_in');
    expect(left(wrongClock)).toBe(60);
    expect(left(wrongClock + 10_000)).toBe(50);
    home.hass.states[entity.entity_id] = { ...entity, state: '30', last_updated: '2030-01-01T00:00:00Z' };
    expect(left(wrongClock + 11_000)).toBe(30);
    expect(left(wrongClock + 100_000)).toBe(0);
  });
});

describe('schedule', () => {
  it('reads slots', () => {
    expect(parseSlots('12345 22:00-06:00,67 00:00-00:00')).toEqual([{ days: [1, 2, 3, 4, 5], start: '22:00', end: '06:00' }, { days: [6, 7], start: '00:00', end: '00:00' }]);
    expect(parseSlots('none')).toEqual([]);
    expect(parseSlots('12345 22:00-06:00,more')).toHaveLength(1);
  });
  it('crosses midnight, the week and a change to summer time', () => {
    const slots = parseSlots('1 06:00-08:00');
    // Sunday 28 March 2027, 01:30 in Paris: the clocks go forward at 02:00.
    expect(nextChange(4.5 * 3600, slots, Date.parse('2027-03-28T00:30:00Z'), 'Europe/Paris')).toEqual({ clock: '06:00', day: null });
    expect(nextChange(28.5 * 3600, slots, Date.parse('2027-03-28T00:30:00Z'), 'Europe/Paris')).toEqual({ clock: '06:00', day: 1 });
  });
});

describe('texts', () => {
  it('have the same places to fill in both languages', () => {
    const places = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) expect(places(fr[key]), key).toEqual(places(en[key]));
  });
  it('never say "micrologiciel"', () => {
    expect(Object.values(fr).join()).not.toMatch(/micrologiciel/i);
  });
  it('follow the number format of the profile', () => {
    expect(new Texts('fr').energy(6.4)).toBe('6,4 kWh');
    expect(new Texts('fr', 'comma_decimal').energy(6.4)).toBe('6.4 kWh');
    expect(new Texts('nl').t('status.paused')).toBe('Charging paused');
    expect(new Texts('en').left(95)).toBe('2 min');
  });
});
