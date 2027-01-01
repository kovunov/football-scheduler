import { isAttendanceTime, publishAttendancePoll } from './features/attendance';
import { PaymentService } from './features/payments';
import { PaymentStore } from './services/payment-store';
import { TelegramClient } from './services/telegram';
import type { Env } from './types';
import { getLocalDateTime } from './utils/date';

export async function runScheduler(scheduledTime: number, env: Env): Promise<void> {
	const now = getLocalDateTime(new Date(scheduledTime));
	const telegram = new TelegramClient(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
	const store = new PaymentStore(env.PAYMENT_KV);
	const payments = new PaymentService(telegram, store);

	// Subscribe to individual answers before opening a new poll. Even if sync fails,
	// still attempt Friday's attendance poll.
	const failures: unknown[] = [];
	await payments.run(now).catch((error) => failures.push(error));

	if (isAttendanceTime(now)) {
		await publishAttendancePoll(now, telegram, store).catch((error) => failures.push(error));
	}

	if (failures.length) throw new AggregateError(failures, 'Scheduled tasks failed');
}
