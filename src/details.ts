/** The rows of the details window. A key that does not exist gives no row. */
import type { Texts } from './i18n.ts';
import type { Reader } from './reader.ts';
import { parseSlots } from './schedule.ts';
import { carRange } from './view.ts';

export interface Section { title: string; rows: [label: string, value: string][]; items?: string[]; note?: string }

export function buildDetails(reader: Reader, texts: Texts): Section[] {
  const t = texts.t.bind(texts);
  /** Unknown reads as a dash. */
  const row = (key: string, label: string, format: (value: number) => string, value = reader.number(key)): [string, string][] => {
    if (!reader.has(key)) return [];
    return [[label, value === null ? '—' : format(value)]];
  };
  /** Unknown gives no row: the installer may not have set this value. */
  const optional = (key: string, label: string, format: (value: number) => string, value = reader.number(key)) =>
    value === null ? [] : row(key, label, format, value);
  const coded = (key: string, label: string, prefix: string): [string, string][] => {
    const code = reader.code(key);
    return code === null ? [] : [[label, texts.code(prefix, code) ?? code]];
  };
  const amps = (value: number) => texts.amps(value);
  const sections: Section[] = [];
  const add = (section: Section) => {
    if (section.rows.length || section.items?.length) sections.push(section);
  };

  add({ title: t('detail.warnings'), rows: [], items: reader.list('warnings').map(code => texts.code('warning', code) ?? code) });
  add({ title: t('detail.gates'), rows: [], items: reader.list('closed_gates').map(code => texts.code('gate', code) ?? code) });

  const temporary = reader.number('temporary_limit') ?? 0;
  const temporaryLeft = reader.left('temporary_limit_left');
  add({
    title: t('detail.charge'),
    rows: [
      ...row('power', t('detail.power'), value => texts.power(value)),
      ...row('current', t('detail.current'), amps),
      ...row('permitted_current', t('detail.permitted'), amps, reader.wholeAmps('permitted_current')),
      ...coded('limited_by', t('detail.limited_by'), 'cap'),
      ...row('current_limit', t('amp.chosen'), amps),
      ...(temporary > 0 ? [[t('detail.temporary'), temporaryLeft === null ? texts.amps(temporary)
        : t('detail.temporary_value', { current: texts.amps(temporary), time: texts.left(temporaryLeft) })] as [string, string]] : []),
      ...row('installer_max_current', t('detail.installer_max'), amps),
    ],
  });

  const range = carRange(reader);
  add({
    title: t('detail.car'),
    rows: [
      ...row('vehicle_soc', t('detail.soc'), value => `${texts.number(value)} %`),
      ...(reader.has('vehicle_range') ? [[t('detail.range'), range ? `${texts.number(range.value)} ${range.unit}` : '—'] as [string, string]] : []),
      ...(reader.has('vehicle_charge_time_left')
        ? [[t('detail.car_time'), ((left: number | null) => left === null ? '—' : texts.left(left))(reader.left('vehicle_charge_time_left'))] as [string, string]] : []),
      ...row('vehicle_charge_limit', t('detail.car_limit'), value => `${texts.number(value)} %`),
    ],
  });

  const shedding = reader.code('shedding_state');
  const sheddingReason = reader.code('shedding_reason');
  add({
    title: t('detail.house'),
    rows: [
      ...row('grid_power', t('detail.grid'), value => t(value < 0 ? 'detail.to_grid' : 'detail.from_grid', { value: texts.power(Math.abs(value)) })),
      ...coded('solar_state', t('detail.solar'), 'solar_state'),
      ...optional('solar_power', t('detail.solar_power'), value => texts.power(value)),
      ...optional('solar_current', t('detail.solar_current'), amps, reader.wholeAmps('solar_current')),
      ...optional('battery_power', t('detail.battery_power'), value =>
        t(value < 0 ? 'detail.charging' : 'detail.supplying', { value: texts.power(Math.abs(value)) })),
      ...(shedding === null ? [] : [[t('detail.shedding'), shedding === 'fallback'
        ? texts.code('why', sheddingReason ?? '') ?? t('why.unknown') : shedding === 'active' ? t('detail.shedding_active') : shedding] as [string, string]]),
      ...optional('shedding_current', t('detail.shedding_current'), amps, reader.wholeAmps('shedding_current')),
      ...optional('shedding_power_limit', t('detail.shedding_limit'), value => texts.power(value)),
    ],
  });

  if (reader.has('schedule_slots')) {
    const goal = reader.number('schedule_goal') ?? 0;
    const slots = parseSlots(reader.code('schedule_slots'));
    add({
      title: t('detail.schedule'),
      items: slots.length ? slots.map(slot => {
        const days = slot.days.length === 7 ? t('detail.every_day') : slot.days.map(day => texts.day(day, 'short')).join(', ');
        return `${days} · ${slot.start} – ${slot.end}`;
      }) : [t('detail.no_slot')],
      rows: goal > 0 ? [[t('detail.goal'), reader.flag('schedule_goal_reached') ? t('detail.goal_reached', { value: texts.energy(goal) }) : texts.energy(goal)]] : [],
      note: t('detail.schedule_note'),
    });
  }

  add({
    title: t('detail.charger'),
    rows: [
      ...row('total_energy', t('detail.total'), value => texts.energy(value)),
      ...row('voltage', t('detail.voltage'), value => `${texts.number(value)} V`),
      ...(reader.has('temperature') ? [[t('detail.temperature'), reader.shown('temperature') === null ? '—'
        : `${texts.number(reader.shown('temperature')!, 1)} ${reader.unit('temperature')}`] as [string, string]] : []),
      ...row('wifi_signal', t('detail.wifi'), value => `${texts.number(value)} dBm`),
      ...coded('controller_link', t('detail.link'), 'link'),
    ],
  });
  return sections;
}
