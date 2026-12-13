export function testDatabaseUrl(value: string) {
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.pathname !== "/hotfix_test" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Expected a PostgreSQL test database named hotfix_test without URL options");
  }
  return url.href;
}
