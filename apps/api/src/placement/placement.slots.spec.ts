import { BadRequestException } from '@nestjs/common';
import { buildDaySlots, buildHourSlots, daySlotFromMskDate, mskDateString } from './placement.slots';

describe('Placement slots (Europe/Moscow = UTC+3)', () => {
  it('builds calendar day boundaries in MSK regardless of server timezone', () => {
    const slot = daySlotFromMskDate('2026-12-12');
    expect(slot.startsAt.toISOString()).toBe('2026-12-11T21:00:00.000Z');
    expect(slot.endsAt.toISOString()).toBe('2026-12-12T21:00:00.000Z');
    expect(mskDateString(new Date('2026-12-12T22:30:00.000Z'))).toBe('2026-12-13');
  });

  it('keeps current day (partial day = full day price) and drops fully past days', () => {
    const now = new Date('2026-12-12T12:00:00.000Z'); // 15:00 MSK
    const slots = buildDaySlots(['2026-12-11', '2026-12-12', '2026-12-12', '2026-12-13'], now);
    expect(slots.map((s) => s.startsAt.toISOString())).toEqual([
      '2026-12-11T21:00:00.000Z',
      '2026-12-12T21:00:00.000Z',
    ]);
  });

  it('truncates hours to the start of the hour and drops finished hours', () => {
    const now = new Date('2026-12-12T12:20:00.000Z');
    const slots = buildHourSlots(['2026-12-12T11:59:00+03:00', '2026-12-12T15:35:00+03:00', '2026-12-12T16:00:00+03:00'], now);
    expect(slots.map((s) => [s.startsAt.toISOString(), s.endsAt.toISOString()])).toEqual([
      ['2026-12-12T12:00:00.000Z', '2026-12-12T13:00:00.000Z'],
      ['2026-12-12T13:00:00.000Z', '2026-12-12T14:00:00.000Z'],
    ]);
  });

  it('rejects invalid calendar dates and oversized batches', () => {
    expect(() => daySlotFromMskDate('2026-02-30')).toThrow(BadRequestException);
    expect(() => daySlotFromMskDate('12.12.2026')).toThrow(BadRequestException);
    expect(() => buildDaySlots(Array(32).fill('2026-12-12'), new Date())).toThrow(BadRequestException);
    expect(() => buildHourSlots(Array(73).fill('2026-12-12T15:00:00+03:00'), new Date())).toThrow(BadRequestException);
  });

  it('blocks full-day purchase when less than 4 hours remain in the MSK day, but allows tomorrow', () => {
    const at2200Msk = new Date('2026-12-12T19:00:00.000Z'); // 22:00 MSK — до конца суток 2 часа
    expect(() => buildDaySlots(['2026-12-12'], at2200Msk)).toThrow(/меньше 4 часов/);
    expect(buildDaySlots(['2026-12-13'], at2200Msk)).toHaveLength(1);

    const at1900Msk = new Date('2026-12-12T16:00:00.000Z'); // 19:00 MSK — ровно 5 часов, можно
    expect(buildDaySlots(['2026-12-12'], at1900Msk)).toHaveLength(1);
    const at2100Msk = new Date('2026-12-12T18:00:00.000Z'); // 21:00 MSK — ровно 3 часа, нельзя
    expect(() => buildDaySlots(['2026-12-12'], at2100Msk)).toThrow(BadRequestException);
  });
});
