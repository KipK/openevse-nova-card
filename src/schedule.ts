/** The slots of the schedule and the time of its next change. */
export interface Slot { days: number[]; start: string; end: string }

export function parseSlots(text: string | null): Slot[] {
  if (!text || text === 'none') return [];
  return text.split(',').flatMap(part => {
    const match = /^\s*([1-7]+) (\d\d:\d\d)-(\d\d:\d\d)\s*$/.exec(part);
    return match ? [{ days: [...match[1]!].map(Number), start: match[2]!, end: match[3]! }] : [];
  });
}

const DAY = 1440;
const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Wall-clock time of the next change. `day` is 1 (Monday) to 7, only when it is more than a day away. */
export function nextChange(leftS: number, slots: Slot[], nowMs: number, timeZone?: string): { clock: string; day: number | null } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(nowMs).map(part => [part.type, part.value]));
  const now = days.indexOf(parts['weekday']!) * DAY + Number(parts['hour']) * 60 + Number(parts['minute']) + Number(parts['second']) / 60;
  // The time left is wall-clock time to the minute: adding it needs no daylight saving rule.
  let target = Math.round(now + leftS / 60);
  // A slot starts or ends then: take its exact minute if the count is a little off.
  const near = slots.flatMap(slot => [minutes(slot.start), minutes(slot.end)])
    .map(edge => ((edge - target) % DAY + DAY + DAY / 2) % DAY - DAY / 2).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  if (near !== undefined && Math.abs(near) <= 3) target += near;
  const minute = ((target % DAY) + DAY) % DAY;
  const clock = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  return { clock, day: leftS > DAY * 60 ? Math.floor(target / DAY) % 7 + 1 : null };
}
