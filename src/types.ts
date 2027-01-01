export interface Env {
	TELEGRAM_BOT_TOKEN: string;
	TELEGRAM_CHAT_ID: string;
	PAYMENT_KV: KVNamespace;
}

export interface LocalDateTime {
	date: string;
	weekday: string;
	hour: number;
}

export interface PaymentCycle {
	date: string;
	pollId: string;
	messageId: number;
	votes: number;
	lastReminder?: string;
}
