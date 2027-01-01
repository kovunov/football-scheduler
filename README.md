# Football scheduler

This Cloudflare Worker posts a Telegram attendance poll **every Friday at 9:00 AM in Toronto** for the following Sunday. It also tracks payments for Sunday games. The Worker runs on a schedule and has no public HTTP endpoint.

## Weekly schedule

All times use `America/Toronto`. The settings live in [src/config.ts](src/config.ts).

| Local time | Action |
| --- | --- |
| Friday at 9:00 AM | Post the attendance poll for Sunday at FTY Lab, 9–11 AM, with a maximum of 15 players at CAD 12 per person. |
| Sunday at 11:00 AM | Close the previous payment poll, finalize the Going list and ask those players to choose E-transfer or Cash. |
| Monday through Saturday at 9:00 AM, 1:00 PM and 5:00 PM | Reply to the payment poll with the outstanding count while any Going player has yet to confirm. |
| Every hour | Sync individual attendance and payment answers from Telegram. |

## Who pays

The bot uses each player's latest Friday poll answer received by the Sunday 11 AM run. It matches [individual Telegram answers](https://core.telegram.org/bots/api#pollanswer) by poll ID and user ID. The 15-player limit in the question is informational.

| Attendance answer | Included in payment tracking |
| --- | --- |
| Going | Yes, once per Telegram user |
| Not going | No |
| Organizer + Season Pass Holders | No |
| No vote or withdrawn vote | No |

Both polls are single-choice and non-anonymous. The [Telegram group poll](https://core.telegram.org/bots/api#sendpoll) and reminders are visible to everyone. The bot ignores payment votes from anyone outside the finalized list. For example, if two players chose Going and one of them and an organizer confirm payment, the bot reports **one payment outstanding**.

Changing payment method still counts once. Withdrawing a payment vote restores that player's outstanding balance. The bot records self-reported confirmations and cannot verify bank transfers or cash. Changes to attendance after the payment poll opens have no effect. If no Going voters are known, the bot skips that game's payment poll and reminders.

Friday's attendance poll can coincide with a reminder for the previous game. The bot keeps the two games separate.

## How Friday stays at 9 AM

[Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) use UTC. Keep the single hourly trigger `0 * * * *` in [wrangler.jsonc](wrangler.jsonc). The Worker selects the right hour locally, so there is no seasonal cron edit.

| Toronto time | Matching Friday trigger |
| --- | --- |
| 9:00 AM EST (UTC−5) | 14:00 UTC |
| 9:00 AM EDT (UTC−4) | 13:00 UTC |

1. [The scheduled handler](src/index.ts) passes Cloudflare's [scheduled timestamp](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/) to the scheduler. A delayed invocation still uses its original time.
2. [The date helper](src/utils/date.ts) converts that instant to Toronto calendar fields with `Intl.DateTimeFormat`. It derives the weekday from the local date independently of the host time zone and language.
3. [The attendance check](src/features/attendance.ts) requires Friday, hour 9 and minute 0. It adds two calendar days to the local Friday date for the game, including across clock changes and year boundaries.

## Verify locally

Use Node.js 24 LTS and npm. Tests run in the local Workers runtime with simulated Telegram requests and local KV. They need no bot credentials and send no messages.

```sh
npm ci
npm test -- --run
npx tsc --noEmit
npx tsc --noEmit -p test/tsconfig.json
npx wrangler deploy --dry-run
```

[Schedule tests](test/schedule.spec.ts) check all 8,760 hourly events in 2027 against the 53 expected Friday polls. They also check local midnight and both daylight saving transitions. [Worker tests](test/index.spec.ts) exercise the scheduled handler, Telegram payloads, duplicate events, failures, payment cycles and reminders.

## Configure and deploy

1. Add the bot to the target Telegram group and allow it to send messages and polls. The Worker uses [getUpdates](https://core.telegram.org/bots/api#getupdates) for payments. Use a dedicated bot without a webhook or another update consumer.
2. Check that the `PAYMENT_KV` namespace ID in [wrangler.jsonc](wrangler.jsonc) belongs to the target Cloudflare account. It stores payment state and attendance receipts.
3. Sign in with `npx wrangler login`. For initial setup or credential changes, set both [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) using the prompts below. A local `.dev.vars` file is ignored by Git and does not configure production.

```sh
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
```

Run `npm run deploy` to publish the Worker, KV binding and cron trigger. Deploy before Friday's attendance poll so the bot can collect answers from the start. Older poll totals cannot identify who chose Going. [Telegram retains uncollected updates for up to 24 hours](https://core.telegram.org/bots/api#getting-updates), so a longer outage can leave the list incomplete.

### Check Cloudflare after deployment

1. Under **Workers & Pages → football-scheduler → Bindings**, confirm a KV namespace binding named `PAYMENT_KV` points to the existing `PAYMENT_KV` namespace. Check **Settings → Triggers** for the single hourly schedule.
2. Open **Workers KV → PAYMENT_KV → KV Pairs** in the [Cloudflare dashboard](https://developers.cloudflare.com/kv/get-started/). Check the namespace ID against [wrangler.jsonc](wrangler.jsonc). After Friday's poll, look for an `attendance:` receipt and, after the next sync, `payment-state`. The namespace can be empty before the first write.
3. Check Worker logs for `Attendance poll published for YYYY-MM-DD` with the Sunday date and Telegram message ID. Sunday's `Payment cycle started` log includes the number of Going voters. Confirm the polls appear in the group.

The `payment-state` key contains the Telegram update offset, upcoming Going user IDs, and the current game's user IDs and confirmation flags. The next Sunday cycle replaces the previous game's list. Keep KV access limited to organizers who need it.

## Delivery and retries

9:00 AM is the scheduled time. Actual delivery depends on Cloudflare and Telegram. If the poll is missing, check the scheduled event, Worker logs and Telegram chat before retrying. Later hourly runs do not backfill missed polls.

After Telegram accepts the poll, the Worker saves its message ID and poll ID at `attendance:<chat-id>:<local-Friday-date>` for 14 days. Replaying the original event skips a poll with a visible receipt, even if payment sync failed. A failed send leaves the event eligible for another attempt.

[Workers KV is eventually consistent](https://developers.cloudflare.com/kv/concepts/how-kv-works/#consistency). Concurrent runs, a missing receipt after a successful send, or a KV read failure can produce duplicates. If the receipt check fails, the Worker logs a warning and attempts delivery.
