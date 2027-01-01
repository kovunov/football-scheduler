import { runScheduler } from './scheduler';
import type { Env } from './types';

export default {
	async scheduled(controller, env) {
		await runScheduler(controller.scheduledTime, env);
	},
} satisfies ExportedHandler<Env>;
