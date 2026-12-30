import { PrismaClient } from "@prisma/client";
import { expect, test, type Browser, type Page } from "@playwright/test";

const ADMIN = { email: process.env.SEED_ADMIN_EMAIL || "admin@example.com", password: process.env.SEED_ADMIN_PASSWORD || "ChangeMe123!" };
// The browser logs an error whenever the Content-Security-Policy blocks something the portal needs
const blocked: string[] = [];
test.beforeEach(({ context }) => {
  blocked.length = 0;
  context.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());
  });
});
test.afterEach(() => expect(blocked).toEqual([]));

const AGENT = { email: "agent1@example.com", password: "AgentPass123!" };

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password", { exact: true }).fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/chats$/);
  // Agents land on "My queue"; admins on the full chat list
  await expect(page.getByTestId("queue-panel").or(page.getByTestId("chat-row").first())).toBeVisible();
}

/** Agents: switch from "My queue" to the full list. Admins already see it. */
async function showAllChats(page: Page) {
  const tab = page.getByRole("tab", { name: "All chats" });
  if (await tab.count()) await tab.click();
  await expect(page.getByTestId("chat-row").first()).toBeVisible();
}

const teamTab = (page: Page, name: "Users" | "Leads settings") =>
  page.getByRole("navigation", { name: "Team sections" }).getByRole("link", { name }).click();

/** Team page, Leads settings tab: adds a number to the shared transfer list. */
async function addNumber(page: Page, typed: string, shown: string) {
  await page.getByLabel("New transfer number").fill(typed);
  await page.getByLabel("New transfer number").press("Enter");
  await expect(page.getByTestId("number-list")).toContainText(shown);
}

async function openChat(page: Page, name: string) {
  await showAllChats(page);
  await page.getByLabel("Search chats").fill(name);
  await expect(page.getByTestId("chat-row")).toHaveCount(1);
  await page.getByTestId("chat-row").first().click();
  await expect(page.getByTestId("lead-name")).toHaveText(name);
}

const rows = (page: Page) => page.getByTestId("chat-row");

test("redirects to login and rejects a wrong password", async ({ page }) => {
  await page.goto("/chats");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("admin sees every brand's chats and filters by brand, page and status", async ({ page }) => {
  await login(page, ADMIN);
  await expect(rows(page)).toHaveCount(48);
  const brands = new Set(await page.getByTestId("chat-row-brand").allTextContents());
  expect(brands.size).toBe(4);

  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Brand", { exact: true }).selectOption({ label: "Nova Vision" });
  await expect(rows(page)).toHaveCount(12);
  for (const b of await page.getByTestId("chat-row-brand").allTextContents()) expect(b).toBe("Nova Vision");

  await page.getByLabel("Page or channel").selectOption({ label: "Instagram" });
  await expect(page).toHaveURL(/channel=ig/);
  // Wait until the list has reloaded with the new filter (it clears while loading)
  await expect(page.getByText("Loading chats…")).toHaveCount(0);
  await expect
    .poll(async () => (await rows(page).allTextContents()).every((r) => /IG (comment|DM)/.test(r)))
    .toBe(true);

  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Status").selectOption({ label: "Client" });
  await expect(page).toHaveURL(/status=CLIENT/);
  await expect(page.getByText("Loading chats…")).toHaveCount(0);
  await expect
    .poll(async () => {
      const s = await page.getByTestId("chat-row-status").allTextContents();
      return s.length > 0 && s.every((x) => x === "Client");
    })
    .toBe(true);
});

test("admin opens a chat, changes status from the header and replies", async ({ page }) => {
  await login(page, ADMIN);
  await openChat(page, "E2E Open Window");
  await expect(page.getByTestId("window-state")).toContainText("24h window open");

  await page.getByLabel("Change status").selectOption("QUALIFIED");
  await expect(rows(page).first().getByTestId("chat-row-status")).toHaveText("Qualified");

  const text = `Hello from the E2E test ${Date.now()}`;
  await page.getByRole("textbox", { name: "Reply" }).fill(text);
  await page.getByRole("textbox", { name: "Reply" }).press("Enter");
  await expect(page.getByTestId("bubble-agent").last()).toContainText(text);
  await expect(page.getByRole("button", { name: /Bot paused/ })).toBeVisible();
  await expect(rows(page).first()).toContainText(text);

  await page.getByRole("button", { name: /Details/ }).click();
  await expect(page.getByRole("dialog", { name: "Lead details" })).toBeVisible();
});

test("closed 24h window only offers templates", async ({ page }) => {
  await login(page, ADMIN);
  await openChat(page, "E2E Closed Window");
  await expect(page.getByTestId("window-state")).toContainText("templates only");
  await expect(page.getByRole("textbox", { name: "Reply" })).toHaveCount(0);
  await page.getByLabel("Template value 1").fill("Sara");
  await page.getByLabel("Template value 2").fill("Velvet Sky Immigration");
  await page.getByRole("button", { name: "Send template" }).click();
  await expect(page.getByTestId("conversation")).toContainText("[Template: lead_reconnect] Hi Sara");
});

test("agent only sees their own brands and has no admin menu", async ({ page }) => {
  await login(page, AGENT);
  await showAllChats(page);
  for (const b of await page.getByTestId("chat-row-brand").allTextContents()) {
    expect(["Velvet Sky Immigration", "First Choice Immigration"]).toContain(b);
  }
  await expect(page.getByRole("link", { name: "Team" })).toHaveCount(0);
  await page.goto("/settings/users");
  await expect(page).toHaveURL(/\/chats$/);
});

test("shows who is working on a chat right now", async ({ browser }: { browser: Browser }) => {
  const agentCtx = await browser.newContext();
  const adminCtx = await browser.newContext();
  const agent = await agentCtx.newPage();
  const admin = await adminCtx.newPage();

  await login(agent, AGENT);
  await openChat(agent, "E2E Open Window");

  await login(admin, ADMIN);
  await admin.getByLabel("Search chats").fill("E2E Open Window");
  await expect(admin.getByTestId("chat-row")).toHaveCount(1);
  await expect(admin.getByTestId("chat-row-presence")).toHaveText(/Agent One is working on this now/);
  await admin.getByTestId("chat-row").first().click();
  await expect(admin.getByTestId("presence-warning")).toContainText("Agent One also has this chat open");

  await agentCtx.close();
  await adminCtx.close();
});

test("agent works through a queue batch of leads", async ({ page }) => {
  await login(page, AGENT);
  const panel = page.getByTestId("queue-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Your queue is empty");

  await page.getByTestId("get-next").click();
  await expect(panel.getByRole("status")).toContainText(/You got \d new lead/);
  const items = page.getByTestId("queue-item");
  await expect(items.first()).toBeVisible();
  const first = await items.count();
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThanOrEqual(5);

  // Can take more at any time; the unfinished ones stay
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST"),
    page.getByTestId("get-next").click(),
  ]);
  expect(res.ok()).toBe(true);
  await expect(page.getByTestId("get-next")).toBeEnabled();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  const count = await items.count();
  expect(count).toBeGreaterThanOrEqual(first);
  await expect(page.getByTestId("queue-progress")).toContainText(`${count} open`);

  // Open a lead that is still "New": Done is refused until its status changes
  const newItem = items.filter({ hasText: "New" }).first();
  const leadName = (await newItem.getByRole("link").locator("div").first().textContent())!.replace("✋ ", "").trim();
  await newItem.getByRole("link").click();
  await expect(page.getByTestId("lead-name")).toHaveText(leadName);
  await page.getByTestId("lead-status-control").getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Change the lead's status first" })).toBeVisible();

  // Change status, then Done works and the lead leaves the queue
  await page.getByLabel("Change status").selectOption("CONTACTED");
  await expect(page.getByLabel("Change status")).toHaveValue("CONTACTED");
  await expect(items.filter({ hasText: leadName })).toContainText("Contacted"); // saved and shown in the queue
  await page.getByTestId("lead-status-control").getByRole("button", { name: "Done", exact: true }).click();
  await expect(items).toHaveCount(count - 1);
  await expect(page.getByTestId("lead-status-control").getByRole("button", { name: "Done", exact: true })).toHaveCount(0);
});

test("admin edits the bot script, tries it in the preview and saves", async ({ page }) => {
  await login(page, ADMIN);
  await page.getByRole("link", { name: "Bot" }).click();
  await expect(page.getByTestId("script-editor")).toBeVisible();

  // Change the first question and try it in the preview (unsaved changes are used)
  await page.getByLabel("Step 1 message").fill("Which US visa do you need?");
  await page.getByLabel("Preview message").fill("Hi, I saw your ad");
  await page.getByLabel("Preview message").press("Enter");
  const preview = page.getByTestId("bot-preview");
  await expect(preview).toContainText("not legal advice");
  await expect(preview).toContainText("Which US visa do you need?");
  await preview.getByRole("button", { name: "Student visa" }).click();
  await expect(preview).toContainText("Saved: Visa type = Student visa");
  await expect(preview).toContainText("When are you planning to travel?");

  // A ready answer works in the preview
  await page.getByLabel("Preview message").fill("fees kitni hai");
  await page.getByLabel("Preview message").press("Enter");
  await expect(preview).toContainText("Our consultation is free");

  // Unsafe wording is refused
  await page.getByLabel("Step 1 message").fill("We guarantee your visa! Which visa?");
  await expect(page.getByText(/mentions a guarantee/).first()).toBeVisible();
  await page.getByRole("button", { name: "Save questions" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "can't be saved" })).toBeVisible();

  // Fix it, add a question, save
  await page.getByLabel("Step 1 message").fill("Which US visa do you need?");
  await page.getByRole("button", { name: "+ Add a question" }).click();
  await expect(page.getByTestId("step-card")).toHaveCount(8); // 6 default steps + the Documents step (off) + the new one
  await page.getByLabel("Step 5 message").fill("What is your highest education?");
  await page.getByRole("button", { name: "Save questions" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Script saved" })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Step 1 message")).toHaveValue("Which US visa do you need?");
  await expect(page.getByLabel("Step 5 message")).toHaveValue("What is your highest education?");

  // Every step can be switched off
  for (const box of await page.getByRole("checkbox", { name: /^Step \d+ on$/ }).all()) await box.uncheck();
  await expect(page.getByRole("note")).toContainText("All steps are off");
  await page.getByRole("button", { name: "Save questions" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Script saved" })).toBeVisible();

  // The disclaimer can be removed, and stays removed
  await page.getByRole("tab", { name: "Messages" }).click();
  await page.getByRole("textbox", { name: /^disclaimer/i }).fill("");
  await page.getByRole("button", { name: "Save messages" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Messages saved" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("note")).toBeVisible();
  await page.getByRole("tab", { name: "Messages" }).click();
  await expect(page.getByRole("textbox", { name: /^disclaimer/i })).toHaveValue("");
  await page.getByLabel("Preview message").fill("Hi");
  await page.getByLabel("Preview message").press("Enter");
  await expect(preview).toContainText("human agent");
  await expect(preview).not.toContainText("legal advice");

  // So can the "handover end" message: the client then gets only the greeting
  await page.getByRole("textbox", { name: /^handover end/i }).fill("");
  await page.getByRole("button", { name: "Save messages" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Messages saved" })).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Messages" }).click();
  await expect(page.getByRole("textbox", { name: /^handover end/i })).toHaveValue("");
  await page.getByLabel("Preview message").fill("Hi");
  await page.getByLabel("Preview message").press("Enter");
  await expect(preview).toContainText("Bot paused: a person takes over");
  await expect(preview).toContainText("welcome to");
  await expect(preview).not.toContainText("human agent");
});

test("WhatsApp button opens the client's chat and copies a call summary", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: test.info().project.use.baseURL! });
  await login(page, ADMIN);
  await openChat(page, "E2E Open Window");

  // Record the link the button opens (the test browser has no WhatsApp app installed)
  await page.evaluate(() => {
    const w = window as unknown as { opened: string[] };
    w.opened = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      if (this.href.startsWith("whatsapp:")) return void w.opened.push(this.href);
      return click.call(this);
    };
  });
  await page.getByRole("button", { name: "WhatsApp", exact: true }).click();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(opened).toEqual(["whatsapp://send?phone=923000010001"]); // the WhatsApp desktop app
  await expect(page).toHaveURL(/\/chats\//); // the CRM stays open
  await expect(page.getByTestId("open-whatsapp-web")).toHaveAttribute("href", "https://web.whatsapp.com/send?phone=923000010001");

  const summary = page.getByTestId("call-summary");
  await expect(summary).toContainText("E2E Open Window · +92 300 0010001");
  await expect(page.getByRole("dialog", { name: "Call summary" }).getByRole("status")).toContainText("Summary copied");
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  // Windows stores line breaks on the clipboard as \r\n
  expect(clip.replace(/\r\n/g, "\n").trim()).toBe((await summary.textContent())!.trim());

  // Same button on the Tasks page
  await page.getByRole("link", { name: /^Tasks/ }).click();
  await expect(page.getByTestId("task-row").first().getByRole("button", { name: "WhatsApp", exact: true })).toBeVisible();
});

test("shows received photos and documents, and keeps files private", async ({ page, browser }) => {
  await login(page, ADMIN);
  await openChat(page, "E2E Media");
  const img = page.getByTestId("media-image");
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(64); // the file really loads
  await expect(page.getByText("Photo from the client")).toBeVisible();
  const doc = page.getByTestId("media-document");
  await expect(doc).toContainText("Brochure.pdf");

  // Signed in: the file is served. Not signed in: refused.
  const src = await img.getAttribute("src");
  const ok = await page.request.get(src!);
  expect(ok.status()).toBe(200);
  expect(ok.headers()["content-type"]).toBe("image/png");
  const anon = await browser.newContext();
  const denied = await anon.request.get(`${test.info().project.use.baseURL}${src}`, { maxRedirects: 0 });
  expect([307, 401]).toContain(denied.status()); // sent to the login page, never the file
  expect(denied.headers()["content-type"] ?? "").not.toContain("image");
  await anon.close();

  // Click the photo to view it full size
  await img.click();
  await expect(page.getByRole("dialog", { name: "Photo" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Photo" })).toHaveCount(0);
});

test("agent sends a photo with a caption and records a voice message", async ({ page }) => {
  await login(page, ADMIN);
  await openChat(page, "E2E Media");

  // Photo: pick → preview with caption → send
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.getByRole("button", { name: "Attach" }).click();
  await expect(page.getByRole("menuitem", { name: "Photos and videos" })).toBeVisible();
  await page.getByLabel("Choose photo or video").setInputFiles({ name: "fees.png", mimeType: "image/png", buffer: png });
  const sheet = page.getByRole("dialog", { name: "Send file" });
  await expect(sheet).toContainText("fees.png");
  await sheet.getByLabel("Caption").fill("Our fee schedule");
  await sheet.getByRole("button", { name: "Send file" }).click();
  await expect(sheet).toHaveCount(0);
  const last = page.getByTestId("bubble-agent").last();
  await expect(last).toContainText("Our fee schedule");
  await expect(last.getByTestId("media-image")).toBeVisible();

  // A visa guarantee is refused (asking for documents is allowed)
  await page.getByRole("button", { name: "Attach" }).click();
  await page.getByLabel("Choose photo or video").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: png });
  await sheet.getByLabel("Caption").fill("100% visa guaranteed!");
  await sheet.getByRole("button", { name: "Send file" }).click();
  await expect(sheet.getByRole("alert")).toContainText("can't be sent");
  await sheet.getByRole("button", { name: "Cancel" }).click();

  // Voice message (the test browser has a fake microphone)
  await page.getByRole("button", { name: "Record voice message" }).click();
  await expect(page.getByTestId("recording-bar")).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Send voice message" }).click();
  await expect(page.getByTestId("bubble-agent").last().getByTestId("media-voice")).toBeVisible({ timeout: 30_000 });
  // It can really be loaded for playing under the site's security policy
  const playable = await page.getByTestId("bubble-agent").last().locator("audio").evaluate(
    (el: HTMLAudioElement) => new Promise((ok) => {
      const a = new Audio(el.currentSrc || el.src || el.querySelector("source")?.src);
      a.onloadedmetadata = () => ok(true);
      a.onerror = () => ok(false);
    }),
  );
  expect(playable).toBe(true);

  // The mic turns into a send button while typing
  await page.getByRole("textbox", { name: "Reply" }).fill("hello");
  await expect(page.getByRole("button", { name: "Record voice message" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send reply" })).toBeVisible();
});

test("warns about chats close to 24 hours", async ({ page }) => {
  await login(page, AGENT);
  const banner = page.getByTestId("window-alert");
  await expect(banner).toContainText("passing 24 hours");
  await banner.getByRole("button").click();
  await expect(banner.getByRole("link", { name: /E2E Closing Soon/ })).toContainText(/⏳ 1h \d\dm/);
  await banner.getByRole("link", { name: /E2E Closing Soon/ }).click();
  await expect(page.getByTestId("lead-name")).toHaveText("E2E Closing Soon");
  await expect(page.getByTestId("window-countdown")).toContainText("left before WhatsApp");
});

test("admin sets transfer numbers; the agent transfers a chat; it shows on Transfers", async ({ page, browser }) => {
  // Admin: give Agent One a transfer number and set the bot's auto-transfer number
  await login(page, ADMIN);
  await page.goto("/settings/users");
  await teamTab(page, "Leads settings");
  await page.getByLabel("Auto-transfer number").fill("0321 1234567");
  await page.getByRole("button", { name: "Save transfer settings" }).click();
  await expect(page.getByText("Transfer settings saved.")).toBeVisible();
  await addNumber(page, "0300 7654321", "+92 300 7654321");
  await teamTab(page, "Users");
  await page.getByRole("button", { name: "Transfer numbers for Agent One" }).click();
  await page.getByRole("checkbox", { name: /\+92 300 7654321/ }).click();
  const card = page.locator("section", { has: page.getByRole("button", { name: "Transfer numbers for Agent One" }) });
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByRole("status")).toHaveText("Saved.");
  await teamTab(page, "Leads settings");
  await expect(page.getByTestId("number-list").getByRole("listitem").filter({ hasText: "+92 300 7654321" })).toContainText("Agent One");

  // Agent: transfer the chat to that number
  const ctx = await browser.newContext();
  const agent = await ctx.newPage();
  await login(agent, AGENT);
  await openChat(agent, "E2E Media");
  await agent.getByRole("button", { name: "Transfer", exact: true }).click();
  const dialog = agent.getByRole("dialog", { name: "Transfer chat" });
  await expect(dialog.getByRole("radio", { name: /\+92 300 7654321/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Transfer chat" }).click();
  await expect(dialog.getByRole("status")).toContainText("Chat transferred");

  const notice = agent.getByTestId("transfer-notice").last();
  await expect(notice).toContainText("Chat transferred to +92 300 7654321");
  await expect(notice).toContainText("Continue this chat from");
  await expect(notice.getByTestId("open-transfer-chat")).toHaveAttribute("href", /^whatsapp:\/\/send\?phone=923000010003$/);
  await notice.getByRole("button", { name: "Show QR code" }).click();
  await expect(notice.getByTestId("transfer-qr")).toBeVisible();
  // The client was sent the new number with a tap-to-chat link
  await expect(agent.getByTestId("bubble-agent").last()).toContainText("https://wa.me/923007654321");
  await expect(agent.getByLabel("Change status")).toHaveValue("TRANSFERRED");
  await expect(agent.getByTestId("transferred-to")).toContainText("+92 300 7654321");

  // Agent's Transfers page lists it
  await agent.getByRole("link", { name: "Transfers" }).click();
  await expect(agent.getByTestId("transfer-row").first()).toContainText("E2E Media");
  await expect(agent.getByTestId("transfer-row").first()).toContainText("Agent One");
  await ctx.close();

  // Admin sees it too, and can filter to manual transfers
  await page.goto("/transfers?type=manual");
  await expect(page.getByTestId("transfer-row").first()).toContainText("+92 300 7654321");
});

test("admin creates an agent with a simple password and several transfer numbers", async ({ page, browser }) => {
  await login(page, ADMIN);
  await page.goto("/settings/users?tab=leads");
  await addNumber(page, "0300 1110001", "+92 300 1110001");
  await addNumber(page, "0300 1110002", "+92 300 1110002");
  await teamTab(page, "Users");

  const form = page.locator("section", { has: page.getByRole("heading", { name: "Add a team member" }) });
  const fill = async (role: string) => {
    await form.getByLabel("Full name").fill("Simple Sam");
    await form.getByLabel("Email").fill("sam@example.com");
    await form.getByLabel("Password", { exact: true }).fill("12");
    await form.getByLabel("Role").selectOption(role);
  };
  // Admins still need a longer password
  await fill("ADMIN");
  await form.getByRole("button", { name: "Create user" }).click();
  await expect(form.getByRole("alert")).toContainText("at least 10 characters");

  await fill("AGENT");
  await form.getByRole("button", { name: "Transfer numbers for the new user" }).click();
  await form.getByRole("checkbox", { name: /1110001/ }).click();
  await form.getByRole("checkbox", { name: /1110002/ }).click();
  await form.getByRole("button", { name: "Create user" }).click();
  await expect(form.getByRole("status")).toContainText("created");
  // The form is empty again; Sam's own dropdown has both numbers
  await expect(form.getByRole("button", { name: "Transfer numbers for the new user" })).toContainText("Choose numbers");
  const sam = page.getByRole("button", { name: "Transfer numbers for Simple Sam" });
  await expect(sam).toContainText("+92 300 1110001, +92 300 1110002");

  // A simple agent password can't be carried over into an admin account
  const card = page.locator("section", { has: sam });
  await card.getByLabel("Role").selectOption("ADMIN");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByRole("alert")).toContainText("set a new password");

  // Removing a number takes it away from Sam
  await teamTab(page, "Leads settings");
  await page.getByRole("button", { name: "Remove +92 300 1110002" }).click();
  await expect(page.getByTestId("number-list")).not.toContainText("1110002");
  await teamTab(page, "Users");
  await expect(sam).not.toContainText("1110002");
  await expect(sam).toContainText("1110001");

  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await login(p2, { email: "sam@example.com", password: "12" });
  await ctx.close();

  // Change Sam's password; the eye button shows what is typed
  await page.reload();
  const field = card.getByLabel("Change password");
  await field.fill("34");
  await expect(field).toHaveAttribute("type", "password");
  await card.getByRole("button", { name: "Show password" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveValue("34");
  await card.getByRole("button", { name: "Hide password" }).click();
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByRole("status")).toContainText("The new password works now");

  // The old password is refused, the new one works
  const ctx2 = await browser.newContext();
  const p3 = await ctx2.newPage();
  await p3.goto("/login");
  await p3.getByLabel("Email").fill("sam@example.com");
  await p3.getByLabel("Password", { exact: true }).fill("12");
  await p3.getByRole("button", { name: "Sign in" }).click();
  await expect(p3.getByText("Wrong email or password.")).toBeVisible();
  await login(p3, { email: "sam@example.com", password: "34" });
  await ctx2.close();

  // Change Sam's name and login email; an email someone else has is refused
  await card.getByLabel("Login email").fill("agent1@example.com");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByRole("alert")).toContainText("Another user already has this email");
  await card.getByLabel("Name", { exact: true }).fill("Samuel Khan");
  await card.getByLabel("Login email").fill("Samuel@Example.com");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  const renamed = page.locator("section", { has: page.getByRole("button", { name: "Transfer numbers for Samuel Khan" }) });
  await expect(renamed.getByRole("status")).toContainText("Sign in with samuel@example.com");
  await expect(renamed.getByLabel("Login email")).toHaveValue("samuel@example.com");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + "-users.png" });
  const ctx3 = await browser.newContext();
  const p4 = await ctx3.newPage();
  await login(p4, { email: "samuel@example.com", password: "34" });
  await ctx3.close();

  // Making Sam an admin: the chosen role stays after an error and after saving, so saving again doesn't undo it
  const role = renamed.getByLabel("Role");
  await role.selectOption("ADMIN");
  await renamed.getByRole("button", { name: "Save", exact: true }).click();
  await expect(renamed.getByRole("alert")).toContainText("set a new password");
  await expect(role).toHaveValue("ADMIN");
  await renamed.getByLabel("Change password").fill("long-enough-1");
  await renamed.getByRole("button", { name: "Save", exact: true }).click();
  await expect(renamed.getByRole("status")).toContainText("The new password works now");
  await expect(role).toHaveValue("ADMIN");
  await renamed.getByRole("button", { name: "Save", exact: true }).click();
  await expect(renamed.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(role).toHaveValue("ADMIN");
  const ctx4 = await browser.newContext();
  const p5 = await ctx4.newPage();
  await login(p5, { email: "samuel@example.com", password: "long-enough-1" });
  await expect(p5.getByRole("link", { name: "Team" })).toBeVisible();
  await ctx4.close();
});

test("admin switches the queue off: a waiting lead goes to the online agent, and back on", async ({ page, browser }) => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } });
  const agent = await db.user.findUniqueOrThrow({ where: { email: "agent2@example.com" }, include: { brands: true } });
  await db.user.updateMany({ data: { lastSeenAt: null } });
  await db.queueItem.deleteMany({ where: { userId: agent.id } });

  await login(page, ADMIN);
  await page.goto("/settings/users");
  const card = page.locator("section", { hasText: "agent2@example.com" });
  await expect(card.getByTestId("online-badge")).toHaveText("Offline");

  // The agent opens the CRM: shown as online without reloading the Team page
  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await login(p2, { email: "agent2@example.com", password: "AgentPass123!" });
  await expect(p2.getByTestId("get-next")).toBeVisible();
  await expect(card.getByTestId("online-badge")).toHaveText("Online", { timeout: 30_000 });

  await db.lead.create({
    data: { brandId: agent.brands[0].brandId, waNumber: "923000019999", name: "E2E Shared Lead", botPaused: true, createdAt: new Date("2020-01-01") },
  });
  await teamTab(page, "Leads settings");
  const sw = page.getByRole("switch", { name: "Queue" });
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await sw.click();
  await expect(page.getByText("Queue is off")).toBeVisible();
  await expect(p2.getByTestId("queue-item").filter({ hasText: "E2E Shared Lead" })).toBeVisible();
  await expect(p2.getByTestId("get-next")).toHaveCount(0);
  if (process.env.SHOT) {
    await sw.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.SHOT + "-admin.png" });
    await p2.screenshot({ path: process.env.SHOT + "-agent.png" });
  }

  // A refresh stays on the same tab
  await page.reload();
  await expect(page.getByText("Queue is off")).toBeVisible();

  // On again: the button is back and the agent keeps the lead
  await sw.click();
  await expect(page.getByText("Queue is on")).toBeVisible();
  await expect(p2.getByTestId("get-next")).toBeVisible();
  await expect(p2.getByTestId("queue-item").filter({ hasText: "E2E Shared Lead" })).toBeVisible();

  // Signing out shows as offline
  await teamTab(page, "Users");
  await p2.getByRole("button", { name: "Sign out" }).click();
  await expect(p2).toHaveURL(/\/login$/);
  await expect(card.getByTestId("online-badge")).toHaveText("Offline", { timeout: 30_000 });
  await ctx.close();
  await db.$disconnect();
});
