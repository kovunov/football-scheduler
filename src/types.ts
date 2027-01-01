export interface Env {
	TELEGRAM_BOT_TOKEN: string;
	TELEGRAM_CHAT_ID: string;
	PAYMENT_KV: KVNamespace;
}

export interface LocalDateTime {
	date: string;
	weekday: string;
	hour: number;
	minute: number;
}

export interface Attendance {
	gameDate: string;
	pollId: string;
	goingIds: number[];
}

export interface PaymentCycle {
	date: string;
	pollId: string;
	messageId: number;
	// Only players who selected Going have an entry. The value tracks payment confirmation.
	confirmed: Record<string, boolean>;
	lastReminder?: string;
}
