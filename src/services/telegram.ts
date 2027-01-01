interface TelegramPoll {
	id: string;
	total_voter_count: number;
	is_closed: boolean;
}

interface PollMessage {
	message_id: number;
	poll: TelegramPoll;
}

interface TelegramUpdate {
	update_id: number;
	poll_answer?: {
		poll_id: string;
		user?: { id: number };
		option_ids: number[];
	};
}

type TelegramResponse<T> = { ok: true; result: T } | { ok: false; description: string; error_code: number };

export class TelegramClient {
	constructor(
		private readonly token: string,
		readonly chatId: string,
	) {}

	private async request<T>(method: string, body: object): Promise<T> {
		const response = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
			},
			body: JSON.stringify(body),
		});

		const data = (await response.json()) as TelegramResponse<T>;

		if (!data.ok) {
			throw new Error(`Telegram ${method}: ${data.description}`);
		}

		if (!response.ok) {
			throw new Error(`Telegram ${method}: HTTP ${response.status}`);
		}

		return data.result;
	}

	sendPoll(question: string, options: readonly string[]) {
		return this.request<PollMessage>('sendPoll', {
			chat_id: this.chatId,
			question,
			options: options.map((text) => ({ text })),
			is_anonymous: false,
			allows_multiple_answers: false,
		});
	}

	sendMessage(text: string, replyTo?: number) {
		return this.request('sendMessage', {
			chat_id: this.chatId,
			text,
			...(replyTo !== undefined && {
				reply_parameters: {
					message_id: replyTo,
				},
			}),
		});
	}

	stopPoll(messageId: number) {
		return this.request<TelegramPoll>('stopPoll', {
			chat_id: this.chatId,
			message_id: messageId,
		});
	}

	getPollUpdates(offset: number) {
		return this.request<TelegramUpdate[]>('getUpdates', {
			offset,
			timeout: 0,
			limit: 100,
			allowed_updates: ['poll_answer'],
		});
	}
}
