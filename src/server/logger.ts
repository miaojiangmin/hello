/** 结构化日志（pino JSON → stdout），敏感字段统一脱敏（架构 5.1） */

import pino from 'pino';

const globalForLogger = globalThis as unknown as { __logger?: pino.Logger };

function buildLogger(): pino.Logger {
  let level = 'info';
  try {
    level = process.env.LOG_LEVEL || 'info';
  } catch {
    level = 'info';
  }
  return pino({
    level,
    base: { app: 'hello-voting' },
    redact: {
      paths: [
        'req.headers.authorization',
        'authorization',
        'token',
        'manageToken',
        'password',
        '*.answers',
        '*.deviceId',
        '*.ip',
      ],
      censor: '[redacted]',
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export const logger: pino.Logger = globalForLogger.__logger ?? buildLogger();

if (process.env.NODE_ENV !== 'production') {
  globalForLogger.__logger = logger;
}
