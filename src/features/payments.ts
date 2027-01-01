import { config } from '../config';
import type { PaymentState, PaymentStore } from '../services/payment-store';
import type { TelegramClient } from '../services/telegram';
import type { LocalDateTime, PaymentCycle } from '../types';
import { addDays, daysBetween } from '../utils/date';
import { attendanceOptions } from './attendance';

const paymentOptions = ['E-transfer', 'Cash'] as const;

export class PaymentService {
	constructor(
		private readonly telegram: TelegramClient,
		private readonly store: PaymentStore,
	) {}

	async run(now: LocalDateTime): Promise<void> {
		const state = await this.store.load();
		const previousState = JSON.stringify(state);

		await this.loadAttendance(now, state);
		await this.syncVotes(state);

		if (now.weekday === config.payments.weekday && now.hour === config.payments.hour && now.minute === 0) {
			if (!state.finalizedGameDate || state.finalizedGameDate < now.date) await this.startCycle(now, state);
		} else if (state.cycle) {
			await this.remindIfDue(now, state.cycle);
		}

		if (JSON.stringify(state) !== previousState) await this.store.save(state);
	}

	private async loadAttendance(now: LocalDateTime, state: PaymentState): Promise<void> {
		// Friday's new attendance and last Sunday's payments overlap until the new game.
		if (state.attendance && state.attendance.gameDate < now.date) delete state.attendance;
		const daysSinceFriday = ['Fri', 'Sat', 'Sun'].indexOf(now.weekday);
		if (daysSinceFriday < 0 || state.attendance) return;

		const friday = addDays(now.date, -daysSinceFriday);
		const gameDate = addDays(friday, 2);
		if (state.finalizedGameDate && state.finalizedGameDate >= gameDate) return;
		const receipt = await this.store.receipt(this.telegram.chatId, friday);
		if (receipt && typeof receipt !== 'number') {
			state.attendance = { gameDate, pollId: receipt.pollId, goingIds: [] };
		}
	}

	private async startCycle(now: LocalDateTime, state: PaymentState): Promise<void> {
		if (state.cycle) {
			await this.telegram.stopPoll(state.cycle.messageId);
			state.cycle = null;
		}

		const attendance = state.attendance;
		delete state.attendance;
		// A replay must also respect an empty list at the cutoff.
		state.finalizedGameDate = now.date;
		if (attendance?.gameDate !== now.date || attendance.goingIds.length === 0) {
			console.warn(`Skipping payment poll for ${now.date}: no confirmed Going voters`);
			return;
		}

		const message = await this.telegram.sendPoll('💰 Going players only: how did you pay for today’s game?', paymentOptions);
		state.cycle = {
			date: now.date,
			pollId: message.poll.id,
			messageId: message.message_id,
			confirmed: Object.fromEntries(attendance.goingIds.map((id) => [id, false])),
		};

		console.log(`Payment cycle started: ${now.date}, ${attendance.goingIds.length} Going`);
	}

	private async syncVotes(state: PaymentState): Promise<void> {
		while (true) {
			const updates = await this.telegram.getPollUpdates(state.offset);
			const { attendance, cycle } = state;
			const going = new Set(attendance?.goingIds);

			for (const update of updates) {
				state.offset = update.update_id + 1;
				const answer = update.poll_answer;
				if (!answer?.user) continue;

				const id = answer.user.id;
				const [choice] = answer.option_ids;
				if (attendance && answer.poll_id === attendance.pollId) {
					if (attendanceOptions[choice] === 'Going') going.add(id);
					else going.delete(id);
				} else if (cycle && answer.poll_id === cycle.pollId && Object.hasOwn(cycle.confirmed, id)) {
					// An empty choice list withdraws a previous payment confirmation.
					cycle.confirmed[id] = paymentOptions[choice] !== undefined;
				}
			}

			if (attendance) attendance.goingIds = [...going];
			if (updates.length < 100) return;

			// The next getUpdates call acknowledges this batch.
			await this.store.save(state);
		}
	}

	private async remindIfDue(now: LocalDateTime, cycle: PaymentCycle): Promise<void> {
		const age = daysBetween(cycle.date, now.date);
		const slot = `${now.date}:${now.hour}`;
		if (
			age < 1 ||
			age >= config.payments.cycleDays ||
			!config.payments.reminderHours.some((hour) => hour === now.hour) ||
			cycle.lastReminder === slot
		)
			return;

		const remaining = Object.values(cycle.confirmed).filter((paid) => !paid).length;
		if (remaining === 0) return;

		await this.telegram.sendMessage(
			`💰 Payment reminder for Going players: ` +
				`We are still waiting for ${remaining} ` +
				`${remaining === 1 ? 'person' : 'people'} to pay.\n\n` +
				`Please complete your payment and vote in the poll.`,
			cycle.messageId,
		);
		cycle.lastReminder = slot;
		console.log(`Outstanding payments: ${remaining}`);
	}
}
