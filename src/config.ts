export const config = {
	timeZone: 'America/Toronto',

	attendance: {
		weekday: 'Fri',
		hour: 9,
		maxPlayers: 15,
		price: 12,
		location: 'FTY Lab',
		gameTime: '9-11 AM',
	},

	payments: {
		weekday: 'Sun',
		hour: 11,
		expectedPayments: 16,
		reminderHours: [9, 13, 17],
		cycleDays: 7,
	},
} as const;
