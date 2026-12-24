export const config = {
  port: Number(process.env.PFLEGERP_PORT ?? process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL,
  sessionDurationHours: Number(process.env.SESSION_DURATION_HOURS ?? 24 * 7),
};
