/**
 * 测试环境变量：单测无需数据库，集成测试默认连本地 5433 的 voting_test。
 * CI 中通过环境变量覆盖 DATABASE_URL 即可。
 */
Object.assign(process.env, {
  NODE_ENV: 'test',
  APP_SECRET: process.env.APP_SECRET ?? 'test-app-secret-0123456789abcdef',
  HASH_SALT: process.env.HASH_SALT ?? 'test-hash-salt-0123456789',
  PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000',
  LOG_LEVEL: process.env.LOG_LEVEL ?? 'silent',
  DATABASE_URL:
    process.env.DATABASE_URL ??
    'postgresql://app:app_password@127.0.0.1:5433/voting_test?schema=public',
});
