import { beforeEach, describe, expect, test } from "bun:test";
import { prisma } from "@hotfix/db";
import { encrypt } from "../../src/lib/crypto";
import { getGithubApp } from "../../src/modules/github/github.app";
import { resetDb } from "./harness";

describe.skipIf(!process.env.TEST_DATABASE_URL)("GitHub App lookup", () => {
  beforeEach(resetDb);

  test("finds an app created after an earlier lookup found none", async () => {
    // The worker can look before the app is created in the API process.
    expect(await getGithubApp()).toBeNull();
    await prisma.githubApp.create({
      data: {
        appId: 1,
        slug: "hotfix-test",
        name: "Hotfix test",
        htmlUrl: "https://github.com/apps/hotfix-test",
        ownerLogin: "team",
        clientId: "client",
        clientSecretEnc: encrypt("secret"),
        privateKeyEnc: encrypt("key"),
      },
    });
    expect((await getGithubApp())?.slug).toBe("hotfix-test");
  });
});
