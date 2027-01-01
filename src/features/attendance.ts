import { config } from '../config';
import type { PaymentStore } from '../services/payment-store';
import type { TelegramClient } from '../services/telegram';
import type { LocalDateTime } from '../types';
import { addDays, formatDate } from '../utils/date';

export function isAttendanceTime(now: LocalDateTime): boolean {
	return now.weekday === config.attendance.weekday && now.hour === config.attendance.hour && now.minute === 0;
}

export const attendanceOptions = ['Going', 'Not going', 'Organizer + Season Pass Holders'] as const;

export async function publishAttendancePoll(now: LocalDateTime, telegram: TelegramClient, store: PaymentStore): Promise<void> {
	try {
		if ((await store.receipt(telegram.chatId, now.date)) !== null) return;
	} catch {
		// Prefer sending the Friday poll if the replay check is unavailable.
		console.warn(`Could not check for a previous attendance poll on ${now.date}`);
	}

	const sunday = addDays(now.date, 2);

	const { gameTime, location, maxPlayers, price } = config.attendance;

	const question = `⚽ Sunday, ${formatDate(sunday)}, ${gameTime} ${location} 4x4x4x4 max ${maxPlayers} players, ${price} CAD per person`;

	const message = await telegram.sendPoll(question, attendanceOptions);
	console.log(`Attendance poll published for ${sunday} (message ${message.message_id})`);

	// Record success separately from payment state so a failed payment task can be replayed.
	await store.saveReceipt(telegram.chatId, now.date, { messageId: message.message_id, pollId: message.poll.id });
}
