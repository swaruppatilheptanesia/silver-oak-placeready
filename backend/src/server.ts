import { env, validateEnv } from './config/env';
import { logger } from './config/logger';
import { connectDatabase, disconnectDatabase } from './config/database';
import { startInterviewSweeper } from './modules/pr-interviews/pr-interview.service';
import app from './app';

async function main(): Promise<void> {
  // Validate environment
  validateEnv();

  // Connect to database
  await connectDatabase();
  logger.info('Database connected');

  // Start server
  const server = app.listen(env.port, () => {
    logger.info(`PlaceReady service running on port ${env.port} in ${env.nodeEnv} mode`);
    logger.info(`Health check: http://localhost:${env.port}/health`);
    logger.info(`SOU backend base URL: ${env.souApiBaseUrl}`);
  });

  // AI interview time-limit backstop (expires overrun sessions, scores partials). 60s interval,
  // unref'd so it never holds the process open.
  startInterviewSweeper();

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info(`${signal} received. Starting graceful shutdown...`);

    server.close(async () => {
      logger.info('HTTP server closed');
      await disconnectDatabase();
      logger.info('Database disconnected');
      process.exit(0);
    });

    // Force shutdown after 10 seconds
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Uncaught errors
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception');
    process.exit(1);
  });

  process.on('unhandledRejection', (reason) => {
    logger.fatal({ reason }, 'Unhandled rejection');
    process.exit(1);
  });
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
