import { config } from '../config';
import type { LocalDateTime } from '../types';

const formatter = new Intl.DateTimeFormat('en-CA', {
	timeZone: config.timeZone,
	weekday: 'short',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	hourCycle: 'h23',
});

export function getLocalDateTime(now: Date): LocalDateTime {
	const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));

	return {
		date: `${parts.year}-${parts.month}-${parts.day}`,
		weekday: parts.weekday,
		hour: Number(parts.hour),
	};
}

export function addDays(date: string, days: number): string {
	const result = new Date(`${date}T00:00:00Z`);

	result.setUTCDate(result.getUTCDate() + days);

	return result.toISOString().slice(0, 10);
}

export function formatDate(date: string): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: 'UTC',
		month: 'long',
		day: 'numeric',
	}).format(new Date(`${date}T00:00:00Z`));
}

export function daysBetween(from: string, to: string): number {
	return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}
