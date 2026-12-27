import { execFileSync } from "node:child_process";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

function psql(sql: string): string {
  return execFileSync(
    "docker",
    ["exec", "kyber-chat-db", "psql", "-U", "postgres", "-d", "kyber_chat", "-tAc", sql],
    { encoding: "utf8" },
  );
}

function diffItem(page: Page, source: string, kind: string) {
  return page.locator(`[data-testid="diff-item"][data-source="${source}"][data-kind="${kind}"]`);
}

async function openUser(context: BrowserContext, nickname: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByText("Conectado")).toBeVisible();
  const input = page.getByTestId("nickname-input").locator("input");
  await input.fill(nickname);
  await input.press("Enter");
  return page;
}

test.describe.serial("kyber live chat", () => {
  let contextA: BrowserContext;
  let contextB: BrowserContext;
  let tabA: Page;
  let tabB: Page;

  test.beforeAll(async ({ browser }) => {
    contextA = await browser.newContext();
    contextB = await browser.newContext();
  });

  test.afterAll(async () => {
    await contextA?.close().catch(() => {});
    await contextB?.close().catch(() => {});
    psql("DELETE FROM messages WHERE author <> 'Kyber Bot';");
    psql("DELETE FROM rooms WHERE slug NOT IN ('geral', 'kyber-lab', 'random');");
    psql("DELETE FROM room_presence;");
    psql("DELETE FROM typing_indicators;");
  });

  test("multi-tab presence, validation and live message CRUD diffs", async () => {
    tabA = await openUser(contextA, "Alice");
    tabB = await openUser(contextB, "Bob");

    for (const tab of [tabA, tabB]) {
      await expect(tab.getByTestId("presence-chip").filter({ hasText: "Alice" })).toBeVisible();
      await expect(tab.getByTestId("presence-chip").filter({ hasText: "Bob" })).toBeVisible();
    }

    const nicknameBox = await tabA.getByTestId("nickname-input").boundingBox();
    expect(nicknameBox?.height ?? Infinity).toBeLessThan(80);
    for (const tabTestId of ["inspector-tab-diffs", "inspector-tab-worker"]) {
      const tabBox = await tabA.getByTestId(tabTestId).boundingBox();
      expect(tabBox?.height ?? 0).toBeGreaterThan(20);
    }

    const composerA = tabA.getByTestId("message-input").locator("input");
    await composerA.fill("   ");
    await expect(tabA.getByTestId("message-send-btn")).toBeDisabled();

    await expect(tabB.getByTestId("room-count-geral")).toHaveText("2");
    await composerA.fill("Hello Kyber");
    await composerA.press("Enter");

    await expect(tabB.getByTestId("message-item").filter({ hasText: "Hello Kyber" })).toBeVisible();
    await expect(tabB.getByTestId("room-count-geral")).toHaveText("3");
    await expect(diffItem(tabB, "messages", "added")).toBeVisible();
    await expect(
      tabB.locator('[data-testid="diff-item"][data-source="stats"]').first(),
    ).toBeVisible();

    const messageA = tabA.getByTestId("message-item").last();
    await messageA.getByTestId("message-edit-btn").click();
    await messageA.getByTestId("message-edit-input").locator("input").fill("Hello Kyber Edited");
    await messageA.getByTestId("message-edit-save").click();

    const messageB = tabB.getByTestId("message-item").filter({ hasText: "Hello Kyber Edited" });
    await expect(messageB).toBeVisible();
    await expect(messageB.getByText("editado")).toBeVisible();
    await expect(
      diffItem(tabB, "messages", "changed")
        .filter({ hasText: "Hello Kyber Edited" })
        .filter({ hasText: "previous" }),
    ).toBeVisible();

    await tabA
      .getByTestId("message-item")
      .filter({ hasText: "Hello Kyber Edited" })
      .getByTestId("message-delete-btn")
      .click();

    await expect(tabB.getByTestId("message-item").filter({ hasText: "Hello Kyber" })).toHaveCount(
      0,
    );
    await expect(tabB.getByTestId("room-count-geral")).toHaveText("2");
    await expect(diffItem(tabB, "messages", "removed")).toBeVisible();
  });

  test("typing indicator expires via kyber.expiry", async () => {
    const composerA = tabA.getByTestId("message-input").locator("input");
    await composerA.fill("digitando teste");

    await expect(tabB.getByTestId("typing-indicator")).toContainText("Alice");

    await composerA.fill("");
    await expect(tabB.getByTestId("typing-indicator")).toHaveCount(0, { timeout: 8000 });
    await expect(diffItem(tabB, "typing", "removed").first()).toBeVisible();
  });

  test("live room creation and room switching isolates diffs", async () => {
    await tabA.getByTestId("new-room-btn").click();
    await tabA.getByTestId("new-room-slug").locator("input").fill("e2e-live");
    await tabA.getByTestId("new-room-title").locator("input").fill("E2E Live");
    await tabA.getByTestId("new-room-submit").click();

    await expect(tabB.getByTestId("room-item-e2e-live")).toBeVisible();
    await expect(diffItem(tabB, "rooms", "added")).toBeVisible();

    await tabB.getByTestId("room-item-kyber-lab").click();
    await expect(tabB.getByTestId("room-item-kyber-lab")).toHaveClass(/v-list-item--active/);

    const composerA = tabA.getByTestId("message-input").locator("input");
    await composerA.fill("Only in geral");
    await composerA.press("Enter");

    await expect(tabB.getByTestId("room-count-geral")).toHaveText("3");
    await expect(tabB.getByTestId("message-item").filter({ hasText: "Only in geral" })).toHaveCount(
      0,
    );

    await tabB.getByTestId("room-item-geral").click();
    await expect(
      tabB.getByTestId("message-item").filter({ hasText: "Only in geral" }),
    ).toBeVisible();

    await tabA
      .getByTestId("message-item")
      .filter({ hasText: "Only in geral" })
      .getByTestId("message-delete-btn")
      .click();
    await expect(tabB.getByTestId("room-count-geral")).toHaveText("2");
  });

  test("direct psql mutations reach the browser via WAL", async () => {
    psql(
      "INSERT INTO messages (room, author, body) VALUES ('geral', 'psql-cli', 'Direct from WAL');",
    );

    await expect(
      tabA.getByTestId("message-item").filter({ hasText: "Direct from WAL" }),
    ).toBeVisible();
    await expect(
      diffItem(tabA, "messages", "added").filter({ hasText: "Direct from WAL" }),
    ).toBeVisible();
    if (process.env.E2E_SCREENSHOT) {
      await tabA.screenshot({ path: process.env.E2E_SCREENSHOT });
    }

    psql("DELETE FROM messages WHERE body = 'Direct from WAL';");
    await expect(
      tabA.getByTestId("message-item").filter({ hasText: "Direct from WAL" }),
    ).toHaveCount(0);
  });

  test("worker tab reports kyber metrics and abrupt close removes presence", async () => {
    await tabA.getByTestId("inspector-tab-worker").click();

    await expect(tabA.getByTestId("worker-version")).toHaveText("0.3.0");
    expect(Number((await tabA.getByTestId("worker-pid").textContent())?.trim())).toBeGreaterThan(0);
    expect(
      Number((await tabA.getByTestId("worker-queries").textContent())?.trim()),
    ).toBeGreaterThanOrEqual(5);
    expect(
      Number((await tabA.getByTestId("worker-subscriptions").textContent())?.trim()),
    ).toBeGreaterThanOrEqual(5);
    await expect(tabA.getByTestId("worker-delta-mismatches")).toHaveText("0");
    await expect(tabA.getByTestId("worker-off-path")).toHaveText("0");
    await expect(tabA.getByTestId("psql-snippet-insert")).toContainText(
      "docker exec -i kyber-chat-db psql",
    );

    await contextB.close();
    await expect(tabA.getByTestId("presence-chip").filter({ hasText: "Bob" })).toHaveCount(0, {
      timeout: 3000,
    });
  });
});
