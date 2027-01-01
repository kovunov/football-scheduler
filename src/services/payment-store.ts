import type { PaymentCycle } from '../types';

export interface PaymentState {
	cycle: PaymentCycle | null;
	offset: number;
}

export class PaymentStore {
	private static readonly KEY = 'payment-state';

	constructor(private readonly kv: KVNamespace) {}

	async load(): Promise<PaymentState> {
		return (
			(await this.kv.get<PaymentState>(PaymentStore.KEY, 'json')) ?? {
				cycle: null,
				offset: 0,
			}
		);
	}

	async save(state: PaymentState): Promise<void> {
		await this.kv.put(PaymentStore.KEY, JSON.stringify(state));
	}
}
