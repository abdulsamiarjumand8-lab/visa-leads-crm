import { expect, test } from "@playwright/test";
const mockProfile = {
  about: "Demo about", description: "Demo description", address: "", email: "", vertical: "PROF_SERVICES",
  websites: ["https://example.com"], profile_picture_url: "", revision: "a".repeat(64),
};
test("administrator can open, edit and explicitly confirm a WhatsApp profile; agent cannot", async ({ page }) => {
  let submitted = false;
  // Isolate the browser interaction from Meta: no public profile is modified.
  await page.route("**/api/settings/whatsapp-profile/*", async (route) => {
    if (route.request().method() === "POST") {
      submitted = true;
      expect(route.request().postData()).toContain('\"description\":\"New description\"');
      expect(route.request().postData()).not.toContain('\"about\":');
      await route.fulfill({ json: { saved: true, profile: { ...mockProfile, description: "New description" } } });
    } else {
      await route.fulfill({ json: { profile: mockProfile, photoConfigured: true, editingEnabled: true } });
    }
  });
  await page.goto("/login");
  await page.getByLabel("Email").fill(process.env.SEED_ADMIN_EMAIL || "admin@example.com");
  await page.getByLabel("Password", { exact: true }).fill(process.env.SEED_ADMIN_PASSWORD || "ChangeMe123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/chats$/);
  await page.getByRole("link", { name: "WhatsApp profile" }).click();
  await expect(page.getByRole("heading", { name: "Business profile" })).toBeVisible();
  await expect(page.getByLabel("Description")).toHaveValue("Demo description");
  await expect(page.getByRole("button", { name: "Save to WhatsApp", exact: true })).toBeDisabled();
  await page.getByLabel("Description").fill("New description");
  await page.getByRole("button", { name: "Save to WhatsApp", exact: true }).click();
  expect(submitted).toBe(false);
  await page.getByRole("button", { name: "Confirm save to WhatsApp" }).click();
  await expect(page.getByText("Profile saved to WhatsApp.")).toBeVisible();
  await expect(page.getByLabel("Description")).toHaveValue("New description");
  expect(submitted).toBe(true);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/); // or the email below lands in this page's "Business email"
  await page.getByLabel("Email").fill("agent1@example.com");
  await page.getByLabel("Password", { exact: true }).fill("AgentPass123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/chats$/);
  await expect(page.getByRole("link", { name: "WhatsApp profile" })).toHaveCount(0);
  await page.goto("/settings/whatsapp-profile");
  await expect(page).toHaveURL(/\/chats$/);
});
