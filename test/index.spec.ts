import { createScheduledController, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';

let pollNumber = 0;
let updateNumber = 0;
const poll = { id: 'poll-1', total_voter_count: 0, is_closed: false };
const telegram = {
	getUpdates: vi.fn((_body: unknown): unknown => []),
	sendPoll: vi.fn((_body: unknown) => ({
		message_id: 40 + ++pollNumber,
		poll: { ...poll, id: `poll-${pollNumber}` },
	})),
	sendMessage: vi.fn((_body: unknown) => ({ message_id: 43 })),
	stopPoll: vi.fn((_body: unknown) => ({ ...poll, is_closed: true })),
};

function answer(pollNumber: number, userId: number, ...options: number[]) {
	return {
		update_id: ++updateNumber,
		poll_answer: { poll_id: `poll-${pollNumber}`, user: { id: userId }, option_ids: options },
	};
}

beforeEach(() => {
	pollNumber = 0;
	updateNumber = 0;
	vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
		const method = url.split('/').pop() as keyof typeof telegram;
		expect(url).toBe(`https://api.telegram.org/bottest-token/${method}`);
		expect(init.method).toBe('POST');
		const body = JSON.parse(String(init.body));
		return Response.json({ ok: true, result: telegram[method](body) });
	});
});

afterEach(async () => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.resetAllMocks();
	await reset();
});

function runAt(utc: string) {
	const controller = createScheduledController({ scheduledTime: Date.parse(utc), cron: '0 * * * *' });
	return worker.scheduled(controller, {
		PAYMENT_KV: env.PAYMENT_KV,
		TELEGRAM_BOT_TOKEN: 'test-token',
		TELEGRAM_CHAT_ID: '-12345',
	});
}

describe('Friday attendance', () => {
	it.each([
		['2027-03-12T14:00:00Z', 'March 14'],
		['2027-03-19T13:00:00Z', 'March 21'],
		['2027-11-05T13:00:00Z', 'November 7'],
		['2027-11-12T14:00:00Z', 'November 14'],
		['2027-12-31T14:00:00Z', 'January 2'],
	])('posts the upcoming Sunday at 09:00 Toronto (%s)', async (utc, sunday) => {
		await runAt(utc);

		expect(telegram.sendPoll).toHaveBeenCalledExactlyOnceWith({
			chat_id: '-12345',
			question: `⚽ Sunday, ${sunday}, 9-11 AM FTY Lab 4x4x4x4 max 15 players, 12 CAD per person`,
			options: [{ text: 'Going' }, { text: 'Not going' }, { text: 'Organizer + Season Pass Holders' }],
			is_anonymous: false,
			allows_multiple_answers: false,
		});
	});

	it('skips other days, adjacent hours and off-minute events', async () => {
		for (const utc of [
			'2027-01-07T14:00:00Z',
			'2027-01-08T13:00:00Z',
			'2027-01-08T13:59:00Z',
			'2027-01-08T14:01:00Z',
			'2027-01-08T15:00:00Z',
			'2027-01-09T14:00:00Z',
			'2027-07-02T14:00:00Z',
		]) {
			await runAt(utc);
		}
		expect(telegram.sendPoll).not.toHaveBeenCalled();
	});

	it('keeps a successful poll when payment sync fails and the event is replayed', async () => {
		telegram.getUpdates.mockImplementationOnce(() => {
			throw new Error('Payment sync failed');
		});
		await expect(runAt('2027-01-08T14:00:00Z')).rejects.toThrow('Scheduled tasks failed');
		expect(telegram.sendPoll).toHaveBeenCalledTimes(1);

		await runAt('2027-01-08T14:00:00Z');
		expect(telegram.sendPoll).toHaveBeenCalledTimes(1);

		await runAt('2027-01-15T14:00:00Z');
		expect(telegram.sendPoll).toHaveBeenCalledTimes(2);
	});

	it('allows another attempt if Telegram rejected the attendance poll', async () => {
		telegram.sendPoll.mockImplementationOnce(() => {
			throw new Error('Send failed');
		});
		await expect(runAt('2027-07-02T13:00:00Z')).rejects.toThrow('Scheduled tasks failed');

		await runAt('2027-07-02T13:00:00Z');
		expect(telegram.sendPoll).toHaveBeenCalledTimes(2);
	});

	it('still sends attendance if KV reads are unavailable', async () => {
		vi.spyOn(env.PAYMENT_KV, 'get').mockRejectedValue(new Error('KV unavailable'));
		await expect(runAt('2027-07-02T13:00:00Z')).rejects.toThrow('Scheduled tasks failed');
		expect(telegram.sendPoll).toHaveBeenCalledTimes(1);
	});

	it('can send attendance alongside an outstanding Friday payment reminder', async () => {
		await runAt('2027-06-25T13:00:00Z');
		telegram.getUpdates.mockReturnValueOnce([answer(1, 123, 0)]);
		await runAt('2027-06-27T15:00:00Z');
		telegram.sendPoll.mockClear();
		await runAt('2027-07-02T13:00:00Z');
		expect(telegram.sendPoll).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ question: expect.stringContaining('Sunday, July 4') }),
		);
		expect(telegram.sendMessage).toHaveBeenCalledTimes(1);
	});
});

describe('Payments', () => {
	it('counts only Going voters, regardless of raw Telegram totals or votes from other users', async () => {
		await runAt('2027-03-12T14:00:00Z');
		expect(telegram.getUpdates).toHaveBeenCalledWith(expect.objectContaining({ allowed_updates: ['poll_answer'] }));
		telegram.getUpdates.mockReturnValueOnce([
			answer(1, 101, 0), // Going
			answer(1, 102, 0), // Going
			answer(1, 103, 1), // Not going
			answer(1, 104, 2), // Organizer or season pass
			answer(99, 105, 0), // Unrelated poll
		]);
		await runAt('2027-03-13T14:00:00Z');
		await runAt('2027-03-14T15:00:00Z'); // 11 AM after the spring clock change
		expect(telegram.sendPoll).toHaveBeenLastCalledWith(
			expect.objectContaining({
				question: expect.stringContaining('Going players only'),
				options: [{ text: 'E-transfer' }, { text: 'Cash' }],
				is_anonymous: false,
			}),
		);

		telegram.getUpdates.mockReturnValueOnce([
			answer(2, 101, 0),
			answer(2, 104, 1),
			answer(2, 103, 0),
			answer(2, 999, 1),
			answer(2, 101, 1), // Method change still counts once
			{ update_id: ++updateNumber, poll: { id: 'poll-2', total_voter_count: 16 } },
		]);
		await runAt('2027-03-15T13:00:00Z');
		expect(telegram.sendMessage).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ text: expect.stringContaining('1 person'), reply_parameters: { message_id: 42 } }),
		);

		telegram.getUpdates.mockReturnValueOnce([answer(2, 102, 0)]);
		await runAt('2027-03-15T17:00:00Z');
		expect(telegram.getUpdates).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 12 }));
		expect(telegram.sendMessage).toHaveBeenCalledTimes(1);

		telegram.getUpdates.mockReturnValueOnce([answer(2, 101)]); // Payment vote withdrawn
		await runAt('2027-03-15T21:00:00Z');
		expect(telegram.sendMessage).toHaveBeenCalledTimes(2);
		expect(telegram.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({ text: expect.stringContaining('1 person') }));
	});

	it('uses the final Going list at payment time and ignores later attendance changes', async () => {
		await runAt('2027-01-01T14:00:00Z');
		telegram.getUpdates.mockReturnValueOnce([answer(1, 1, 0), answer(1, 2, 0), answer(1, 3, 0), answer(1, 4, 1)]);
		await runAt('2027-01-02T15:00:00Z');
		telegram.getUpdates.mockReturnValueOnce([answer(1, 1, 2), answer(1, 2), answer(1, 3, 1), answer(1, 4, 0)]);
		await runAt('2027-01-03T16:00:00Z');
		await runAt('2027-01-03T16:00:00Z');
		expect(telegram.sendPoll).toHaveBeenCalledTimes(2);

		telegram.getUpdates.mockReturnValueOnce([answer(1, 4, 1), answer(1, 5, 0), answer(2, 1, 0)]);
		await runAt('2027-01-04T14:00:00Z');
		expect(telegram.sendMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: expect.stringContaining('1 person') }));
		telegram.getUpdates.mockReturnValueOnce([answer(2, 4, 1)]);
		await runAt('2027-01-04T18:00:00Z');
		expect(telegram.sendMessage).toHaveBeenCalledTimes(1);
	});

	it('skips payments with only exempt voters, and with no attendance record', async () => {
		await runAt('2027-01-01T14:00:00Z');
		telegram.getUpdates.mockReturnValueOnce([answer(1, 1, 1), answer(1, 2, 2)]);
		await runAt('2027-01-03T16:00:00Z');
		telegram.getUpdates.mockReturnValueOnce([answer(1, 3, 0)]); // Too late, even on replay
		await runAt('2027-01-03T16:00:00Z');
		await runAt('2027-01-04T14:00:00Z');
		await runAt('2027-01-10T16:00:00Z');
		await runAt('2027-01-11T14:00:00Z');
		expect(telegram.sendPoll).toHaveBeenCalledTimes(1);
		expect(telegram.sendMessage).not.toHaveBeenCalled();
	});

	it('separates consecutive games and closes the previous payment poll at 11 AM after the fall clock change', async () => {
		await runAt('2027-10-29T13:00:00Z');
		telegram.getUpdates.mockReturnValueOnce([answer(1, 101, 0)]);
		await runAt('2027-10-31T15:00:00Z');
		await runAt('2027-11-05T13:00:00Z');
		telegram.getUpdates.mockReturnValueOnce([answer(2, 101, 0), answer(3, 102, 0)]);
		await runAt('2027-11-06T13:00:00Z');
		expect(telegram.sendMessage).toHaveBeenCalledTimes(1); // Friday only
		await runAt('2027-11-07T15:00:00Z');
		expect(telegram.stopPoll).not.toHaveBeenCalled();
		await runAt('2027-11-07T16:00:00Z');
		expect(telegram.stopPoll).toHaveBeenCalledExactlyOnceWith({ chat_id: '-12345', message_id: 42 });
		expect(telegram.sendPoll).toHaveBeenCalledTimes(4);

		telegram.getUpdates.mockReturnValueOnce([answer(4, 101, 0)]);
		await runAt('2027-11-08T14:00:00Z');
		expect(telegram.sendMessage).toHaveBeenLastCalledWith(
			expect.objectContaining({ text: expect.stringContaining('1 person'), reply_parameters: { message_id: 44 } }),
		);
	});

	it('does not send reminders from old aggregate-only state', async () => {
		await env.PAYMENT_KV.put(
			'payment-state',
			JSON.stringify({
				cycle: { date: '2027-01-03', messageId: 15, pollId: 'old-poll', votes: 2 },
				offset: 10,
			}),
		);
		await runAt('2027-01-04T14:00:00Z');
		expect(telegram.sendMessage).not.toHaveBeenCalled();
	});
});
