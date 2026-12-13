import { testDatabaseUrl } from "./db/test-url";

if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = testDatabaseUrl(process.env.TEST_DATABASE_URL);
}

// Minimal env so modules that read config can load in unit tests (no DB access happens).
process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
process.env.ENCRYPTION_KEY ??= "test-encryption-key-test-encryption-key-123";
process.env.SESSION_SECRET ??= "test-session-secret-test-session-secret-456";
process.env.APP_URL ??= "https://hotfix.example.com";
// Tests that need hosted mode set env.HOSTED themselves; a developer's shell must not leak in.
process.env.HOSTED = "false";
// Tests never send analytics.
process.env.POSTHOG_KEY = "";
