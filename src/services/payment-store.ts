import type { Attendance, PaymentCycle } from '../types';

interface AttendanceReceipt {
	messageId: number;
	pollId: string;
}

export interface PaymentState {
	attendance?: Attendance;
	finalizedGameDate?: string;
	cycle: PaymentCycle | null;
	offset: number;
}

export class PaymentStore {
	private static readonly KEY = 'payment-state';

	constructor(private readonly kv: KVNamespace) {}

	async receipt(chatId: string, friday: string) {
		// Earlier receipts stored only the numeric message ID.
		return this.kv.get<AttendanceReceipt | number>(`attendance:${chatId}:${friday}`, 'json');
	}

	async saveReceipt(chatId: string, friday: string, receipt: AttendanceReceipt) {
		await this.kv.put(`attendance:${chatId}:${friday}`, JSON.stringify(receipt), { expirationTtl: 14 * 24 * 60 * 60 });
	}

	async load(): Promise<PaymentState> {
		const state = await this.kv.get<PaymentState>(PaymentStore.KEY, 'json');
		if (!state) return { cycle: null, offset: 0 };
		// Aggregate-only cycles have no reliable list of players to remind.
		if (state.cycle && !state.cycle.confirmed) state.cycle.confirmed = {};
		if (state.cycle) state.finalizedGameDate ??= state.cycle.date;
		return state;
	}

	async save(state: PaymentState): Promise<void> {
		await this.kv.put(PaymentStore.KEY, JSON.stringify(state));
	}
}
