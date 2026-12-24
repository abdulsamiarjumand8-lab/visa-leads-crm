import { db } from "@/lib/db";
import { DAYS } from "@/lib/office-hours";
import { PHONE_NUMBER_ID } from "../webhooks/fixtures";

/** Empties all app tables in the TEST database. */
export async function resetDb() {
  if (!process.env.DATABASE_URL?.includes("test")) throw new Error("Refusing to reset a non-test database");
  const tables = [
    "Message", "MediaFile", "Note", "Task", "FollowUp", "Touchpoint", "Lead", "UserBrand", "User",
    "BotText", "MessageTemplate", "Brand", "AuditLog", "WebhookEvent", "QueueItem", "AppSetting", "TransferNumber",
  ];
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} CASCADE`);
}

/** A brand that is open all day every day (so tests don't depend on the clock) with a checklist PDF. */
export async function createTestBrand() {
  const alwaysOpen = Object.fromEntries(DAYS.map((d) => [d, [["00:00", "24:00"]]]));
  return db.brand.create({
    data: {
      slug: "testbrand",
      name: "Test Brand Immigration",
      waPhoneNumberId: PHONE_NUMBER_ID,
      waDisplayNumber: "923000000999",
      officeHours: alwaysOpen,
      checklistFileName: "checklist.pdf",
      checklistFile: Buffer.from("%PDF-1.4 test"),
    },
  });
}
