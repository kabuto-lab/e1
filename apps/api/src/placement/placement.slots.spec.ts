import { BadRequestException } from '@nestjs/common';
import { buildDaySlots, buildHourSlots, daySlotFromMskDate, mskDateString, validatePackageDates } from './placement.slots';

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

  it('allows buying full MSK days even late in the evening and enforces the 30-day horizon', () => {
    const at2330Msk = new Date('2026-12-12T20:30:00.000Z'); // 23:30 MSK — 30 минут до конца суток
    expect(buildDaySlots(['2026-12-12'], at2330Msk)).toHaveLength(1);
    expect(validatePackageDates(['2026-12-12', '2026-12-13', '2026-12-14'], 3, at2330Msk)).toEqual([
      '2026-12-12', '2026-12-13', '2026-12-14',
    ]);
    expect(validatePackageDates(['2027-01-10'], 1, at2330Msk)).toEqual(['2027-01-10']); // ровно +29 дней
    expect(() => validatePackageDates(['2027-01-11'], 1, at2330Msk)).toThrow(/30 дней/);
  });

  it('validatePackageDates enforces exact unique count and rejects past dates', () => {
    const at2330Msk = new Date('2026-12-12T20:30:00.000Z');
    expect(() => validatePackageDates(['2026-12-12'], 3, at2330Msk)).toThrow(/ровно 3 дат/);
    expect(() => validatePackageDates(['2026-12-12', '2026-12-12', '2026-12-13'], 3, at2330Msk)).toThrow(/дубли/);
    expect(() => validatePackageDates(['2026-12-11'], 1, at2330Msk)).toThrow(/уже прошла/);
  });
});
