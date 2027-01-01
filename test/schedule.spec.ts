import { describe, expect, it } from 'vitest';
import { isAttendanceTime } from '../src/features/attendance';
import { getLocalDateTime } from '../src/utils/date';

describe('Toronto calendar', () => {
	it('selects exactly the 53 Friday 09:00 events from all 8,760 hourly triggers in 2027', () => {
		const matches: string[] = [];
		for (let ms = Date.UTC(2027, 0, 1); ms < Date.UTC(2028, 0, 1); ms += 3_600_000) {
			const event = new Date(ms);
			if (isAttendanceTime(getLocalDateTime(event))) matches.push(event.toISOString());
		}

		// January 1 is a Friday. Toronto changes clocks on March 14 and November 7 in 2027.
		const expected = Array.from({ length: 53 }, (_, week) => {
			const friday = new Date(Date.UTC(2027, 0, 1 + 7 * week)).toISOString().slice(0, 10);
			const hour = friday >= '2027-03-14' && friday < '2027-11-07' ? '13' : '14';
			return `${friday}T${hour}:00:00.000Z`;
		});
		expect(matches).toEqual(expected);
	});

	it.each([
		['2027-01-01T04:59:00Z', '2026-12-31', 'Thu', 23, 59],
		['2027-01-01T05:00:00Z', '2027-01-01', 'Fri', 0, 0],
		['2027-03-14T06:59:00Z', '2027-03-14', 'Sun', 1, 59],
		['2027-03-14T07:00:00Z', '2027-03-14', 'Sun', 3, 0],
		['2027-11-07T05:00:00Z', '2027-11-07', 'Sun', 1, 0],
		['2027-11-07T06:00:00Z', '2027-11-07', 'Sun', 1, 0],
	])('converts %s to the local calendar and clock', (utc, date, weekday, hour, minute) => {
		expect(getLocalDateTime(new Date(utc))).toEqual({ date, weekday, hour, minute });
	});
});
