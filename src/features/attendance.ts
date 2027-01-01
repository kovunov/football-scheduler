import { config } from '../config';
import type { TelegramClient } from '../services/telegram';
import type { LocalDateTime } from '../types';
import { addDays, formatDate } from '../utils/date';

export async function publishAttendancePoll(now: LocalDateTime, telegram: TelegramClient): Promise<void> {
	const sunday = formatDate(addDays(now.date, 2));

	const { gameTime, location, maxPlayers, price } = config.attendance;

	const question = `⚽ Sunday, ${sunday}, ${gameTime} ` + `${location} 4x4x4x4 max ${maxPlayers} players, ` + `${price} CAD per person`;

	await telegram.sendPoll(question, ['Going', 'Not going', 'Organizer + Season Pass Holders']);

	console.log('Attendance poll published');
}
