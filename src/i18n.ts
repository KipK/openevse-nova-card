/** Texts and formats in the language of Home Assistant. */
import type { Hass } from './ha.ts';
import { en, type Key } from './locales/en.ts';
import { fr } from './locales/fr.ts';

export type { Key };
type Params = Record<string, string | number>;

/** Number formats of the user profile of Home Assistant, as locales that write them. */
const NUMBER_LOCALES: Record<string, string | undefined> = {
  comma_decimal: 'en-US', decimal_comma: 'de', space_comma: 'fr', quote_decimal: 'de-CH', system: undefined,
};

export const isFrench = (language: string | undefined) => /^fr\b/i.test(language ?? '');

export class Texts {
  private readonly texts: Record<Key, string>;
  private readonly numberLocale: string | undefined;
  private readonly grouping: boolean;

  constructor(readonly language: string, numberFormat = 'language') {
    this.texts = isFrench(language) ? fr : en;
    this.numberLocale = numberFormat in NUMBER_LOCALES ? NUMBER_LOCALES[numberFormat]
      : numberFormat === 'none' ? 'en-US' : language;
    this.grouping = numberFormat !== 'none';
  }

  static of(hass: Hass): Texts {
    return new Texts(hass.locale?.language ?? hass.language, hass.locale?.number_format);
  }

  t(key: Key, params: Params = {}): string {
    return this.texts[key].replace(/\{(\w+)\}/g, (whole, name: string) => String(params[name] ?? whole));
  }

  /** The text of a code, or null if this card does not know the code. */
  code(prefix: string, code: string): string | null {
    const key = `${prefix}.${code}`;
    return Object.hasOwn(this.texts, key) ? this.texts[key as Key] : null;
  }

  number(value: number, digits = 0, minDigits = 0): string {
    const options = { maximumFractionDigits: digits, minimumFractionDigits: minDigits, useGrouping: this.grouping };
    try {
      return new Intl.NumberFormat(this.numberLocale, options).format(value);
    } catch {
      return new Intl.NumberFormat('en', options).format(value);
    }
  }

  amps(value: number): string {
    return `${this.number(value, 1)} A`;
  }

  energy(value: number): string {
    return `${this.number(value, 1, 1)} kWh`;
  }

  power(watts: number): string {
    return Math.abs(watts) < 1000 ? `${this.number(watts)} W` : `${this.number(watts / 1000, 1, 1)} kW`;
  }

  /** "45 min", "2 h", "1 h 05", cut to the minute. */
  duration(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (!hours) return `${minutes} min`;
    return minutes % 60 ? `${hours} h ${String(minutes % 60).padStart(2, '0')}` : `${hours} h`;
  }

  /** A time left: seconds under a minute and a half, else minutes rounded up. */
  left(seconds: number): string {
    return seconds <= 90 ? `${Math.ceil(seconds)} s` : this.duration(Math.ceil(seconds / 60) * 60);
  }

  /** 1 is Monday. */
  day(day: number, style: 'long' | 'short' = 'long'): string {
    // 1 January 2024 was a Monday.
    return new Intl.DateTimeFormat(isFrench(this.language) ? 'fr' : 'en', { weekday: style, timeZone: 'UTC' })
      .format(Date.UTC(2024, 0, day));
  }
}
