import { config } from '../config';
import type { PaymentState, PaymentStore } from '../services/payment-store';
import type { TelegramClient } from '../services/telegram';
import type { LocalDateTime } from '../types';
import { daysBetween } from '../utils/date';

export class PaymentService {
	constructor(
		private readonly telegram: TelegramClient,
		private readonly store: PaymentStore,
	) {}

	async run(now: LocalDateTime): Promise<void> {
		const state = await this.store.load();
		const previousState = JSON.stringify(state);

		await this.syncVotes(state);

		if (this.shouldStartCycle(now, state)) {
			await this.startCycle(now, state);
		} else if (this.shouldRemind(now, state)) {
			await this.sendReminder(now, state);
		}

		// Avoid unnecessary KV writes.
		if (JSON.stringify(state) !== previousState) {
			await this.store.save(state);
		}
	}

	private shouldStartCycle(now: LocalDateTime, state: PaymentState): boolean {
		return now.weekday === config.payments.weekday && now.hour === config.payments.hour && state.cycle?.date !== now.date;
	}

	private shouldRemind(now: LocalDateTime, state: PaymentState): boolean {
		const { cycle } = state;

		if (!cycle) return false;

		const age = daysBetween(cycle.date, now.date);

		return (
			age >= 1 &&
			age < config.payments.cycleDays &&
			config.payments.reminderHours.some((hour) => hour === now.hour) &&
			cycle.votes < config.payments.expectedPayments &&
			cycle.lastReminder !== this.reminderSlot(now)
		);
	}

	private async startCycle(now: LocalDateTime, state: PaymentState): Promise<void> {
		if (state.cycle) {
			await this.telegram.stopPoll(state.cycle.messageId);
		}

		const message = await this.telegram.sendPoll('💰 How did you pay for today’s game?', ['E-transfer', 'Cash']);

		state.cycle = {
			date: now.date,
			pollId: message.poll.id,
			messageId: message.message_id,
			votes: message.poll.total_voter_count,
		};

		console.log(`Payment cycle started: ${now.date}`);
	}

	private async syncVotes(state: PaymentState): Promise<void> {
		while (true) {
			const updates = await this.telegram.getPollUpdates(state.offset);

			for (const update of updates) {
				const poll = update.poll;

				if (poll && state.cycle && poll.id === state.cycle.pollId) {
					state.cycle.votes = poll.total_voter_count;
				}

				state.offset = update.update_id + 1;
			}

			// Persist before requesting another batch,
			// which acknowledges previous Telegram updates.
			if (updates.length < 100) return;

			await this.store.save(state);
		}
	}

	private async sendReminder(now: LocalDateTime, state: PaymentState): Promise<void> {
		const { cycle } = state;

		if (!cycle) return;

		const remaining = Math.max(0, config.payments.expectedPayments - cycle.votes);

		if (remaining === 0) return;

		await this.telegram.sendMessage(
			`💰 Payment reminder: ` +
				`We are still waiting for ${remaining} ` +
				`${remaining === 1 ? 'person' : 'people'} to pay.\n\n` +
				`Please complete your payment and vote in the poll.`,
			cycle.messageId,
		);

		cycle.lastReminder = this.reminderSlot(now);

		console.log(`Outstanding payments: ${remaining}`);
	}

	private reminderSlot(now: LocalDateTime): string {
		return `${now.date}:${now.hour}`;
	}
}
