import { config } from './config';
import { publishAttendancePoll } from './features/attendance';
import { PaymentService } from './features/payments';
import { PaymentStore } from './services/payment-store';
import { TelegramClient } from './services/telegram';
import type { Env } from './types';
import { getLocalDateTime } from './utils/date';

export async function runScheduler(scheduledTime: number, env: Env): Promise<void> {
	const now = getLocalDateTime(new Date(scheduledTime));

	const telegram = new TelegramClient(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);

	const payments = new PaymentService(telegram, new PaymentStore(env.PAYMENT_KV));

	const tasks: Promise<void>[] = [payments.run(now)];

	if (now.weekday === config.attendance.weekday && now.hour === config.attendance.hour) {
		tasks.push(publishAttendancePoll(now, telegram));
	}

	const results = await Promise.allSettled(tasks);

	const failures = results.filter((result) => result.status === 'rejected');

	if (failures.length) {
		throw new AggregateError(
			failures.map((result) => result.reason),
			'Scheduled tasks failed',
		);
	}
}
