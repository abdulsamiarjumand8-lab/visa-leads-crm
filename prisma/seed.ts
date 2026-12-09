// Seeds brands, an admin, two agents, a sample template and fake test leads.
// Safe to run more than once (brands/users are upserted; fake leads are recreated).
// Usage: npm run db:seed
//
// On the live server set SEED_DEMO=false: then only the brands, the sample template and
// the admin (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD, both required) are created. No test
// agents with a known password and no fake leads.

import "dotenv/config";
import { PrismaClient, type Channel, type LeadStatus, type Timeline, type VisaType } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_OFFICE_HOURS } from "../src/lib/office-hours";
import { placeholderChecklistPdf } from "./placeholder-pdf";

const db = new PrismaClient();

const BRANDS = [
  {
    slug: "velvetsky",
    name: "Velvet Sky Immigration",
    // Placeholder IDs for local testing. Replace on Settings → Brands with the real IDs from Meta.
    waPhoneNumberId: "100000000000001",
    waDisplayNumber: "923000000001",
    pageTokenEnvKey: "META_PAGE_TOKEN_VELVETSKY",
  },
  { slug: "firstchoice", name: "First Choice Immigration", waPhoneNumberId: "100000000000002", waDisplayNumber: "923000000002", pageTokenEnvKey: "META_PAGE_TOKEN_FIRSTCHOICE" },
  { slug: "novavision", name: "Nova Vision", waPhoneNumberId: "100000000000003", waDisplayNumber: "923000000003", pageTokenEnvKey: "META_PAGE_TOKEN_NOVAVISION" },
  { slug: "royalvista", name: "RoyalVista International", waPhoneNumberId: "100000000000004", waDisplayNumber: "923000000004", pageTokenEnvKey: "META_PAGE_TOKEN_ROYALVISTA" },
];

const PUBLIC_REPLIES = [
  "Thanks for your interest! We've sent you a DM with the details 📩",
  "Hi! Please check your inbox, we've messaged you 😊",
  "Thank you! Details are in your DMs 🙌",
  "We've sent you a private message with our WhatsApp link ✅",
];

const FIRST_NAMES = ["Ali", "Sara", "Usman", "Ayesha", "Hamza", "Fatima", "Bilal", "Zainab", "Omar", "Hira", "Ahmed", "Maryam"];
const LAST_NAMES = ["Khan", "Ahmed", "Malik", "Hussain", "Raza", "Sheikh", "Butt", "Chaudhry"];
const CITIES = ["Lahore", "Karachi", "Islamabad", "Rawalpindi", "Faisalabad", "Multan", "Peshawar", "Sialkot"];
const VISAS: VisaType[] = ["STUDENT", "VISITOR", "WORK", "FAMILY", "OTHER"];
const TIMELINES: Timeline[] = ["WITHIN_3_MONTHS", "MONTHS_3_TO_6", "MONTHS_6_PLUS", "NOT_SURE"];
const STATUSES: LeadStatus[] = ["NEW", "NEW", "CONTACTED", "QUALIFIED", "QUALIFIED", "CONSULTATION_BOOKED", "CLIENT", "NOT_INTERESTED"];
const SOURCES: Channel[] = ["WHATSAPP_DIRECT", "AD", "AD", "IG_COMMENT", "FB_COMMENT", "IG_DM", "MESSENGER"];

let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];

async function main() {
  // Brands
  const brands = [];
  for (const b of BRANDS) {
    brands.push(
      await db.brand.upsert({
        where: { slug: b.slug },
        update: {},
        create: {
          ...b,
          officeHours: DEFAULT_OFFICE_HOURS,
          checklistFileName: `${b.name.replace(/\s+/g, "-")}-US-Visa-Checklist.pdf`,
          checklistFile: placeholderChecklistPdf(b.name),
          commentKeywords: ["visa"],
          publicReplyVariants: PUBLIC_REPLIES,
        },
      }),
    );
  }

  // Users
  const demo = process.env.SEED_DEMO !== "false";
  if (!demo && (!process.env.SEED_ADMIN_EMAIL || !process.env.SEED_ADMIN_PASSWORD)) {
    throw new Error("SEED_DEMO=false needs SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to be set.");
  }
  if (!demo && process.env.SEED_ADMIN_PASSWORD!.length < 12) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters on the live server.");
  }
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || "admin@example.com").toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "ChangeMe123!";
  await db.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: { name: "Admin", email: adminEmail, role: "ADMIN", passwordHash: await bcrypt.hash(adminPassword, 10) },
  });
  await seedTemplate();
  if (!demo) {
    console.log(`Seeded ${brands.length} brands and the admin (${adminEmail}). No demo agents or fake leads.`);
    return;
  }

  const agentHash = await bcrypt.hash("AgentPass123!", 10);
  const agent1 = await db.user.upsert({
    where: { email: "agent1@example.com" },
    update: {},
    create: { name: "Agent One", email: "agent1@example.com", role: "AGENT", passwordHash: agentHash },
  });
  const agent2 = await db.user.upsert({
    where: { email: "agent2@example.com" },
    update: {},
    create: { name: "Agent Two", email: "agent2@example.com", role: "AGENT", passwordHash: agentHash },
  });
  // Agent One: Velvet Sky + First Choice. Agent Two: Nova Vision + RoyalVista.
  const links = [
    [agent1.id, brands[0].id],
    [agent1.id, brands[1].id],
    [agent2.id, brands[2].id],
    [agent2.id, brands[3].id],
  ];
  for (const [userId, brandId] of links) {
    await db.userBrand.upsert({ where: { userId_brandId: { userId, brandId } }, update: {}, create: { userId, brandId } });
  }

  // Fake leads (numbers start with 9230000 so they're clearly not real)
  await db.lead.deleteMany({ where: { waNumber: { startsWith: "92300001" } } });
  const now = Date.now();
  let n = 0;
  for (const brand of brands) {
    const agent = brand.id === brands[0].id || brand.id === brands[1].id ? agent1 : agent2;
    for (let i = 0; i < 12; i++) {
      n++;
      const status = pick(STATUSES);
      const created = new Date(now - Math.floor(rand() * 14 * 24 * 3600 * 1000));
      const lastIn = new Date(Math.min(now, created.getTime() + Math.floor(rand() * 3 * 24 * 3600 * 1000)));
      const name = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
      const lead = await db.lead.create({
        data: {
          brandId: brand.id,
          waNumber: `92300001${String(n).padStart(4, "0")}`,
          name: status === "NEW" ? null : name,
          profileName: name.split(" ")[0],
          city: status === "NEW" ? null : pick(CITIES),
          visaType: pick(VISAS),
          timeline: pick(TIMELINES),
          status,
          sourceChannel: pick(SOURCES),
          sourceDetail: rand() > 0.6 ? "student visa ad" : null,
          // "New" leads wait in the pool for an agent to take them with "Get next leads"
          assignedAgentId: status === "NEW" ? null : rand() > 0.15 ? agent.id : null,
          botStep: status === "NEW" ? "ASK_TIMELINE" : "DONE",
          tags: rand() > 0.7 ? ["hot"] : [],
          createdAt: created,
          consentAt: created,
          lastInboundAt: lastIn,
          lastMessageAt: lastIn,
          firstResponseAt: new Date(created.getTime() + 5000),
        },
      });
      await db.message.createMany({
        data: [
          { leadId: lead.id, direction: "INBOUND", type: "text", body: "Hi, I saw your student visa ad", status: "RECEIVED", createdAt: created },
          { leadId: lead.id, direction: "OUTBOUND", type: "text", body: `Assalam-o-Alaikum, and welcome to ${brand.name}! 👋`, status: "READ", createdAt: new Date(created.getTime() + 5000) },
          { leadId: lead.id, direction: "INBOUND", type: "text", body: "Student visa", status: "RECEIVED", createdAt: lastIn },
        ],
      });
    }
  }
  console.log(`Seeded ${brands.length} brands, 3 users and ${n} fake leads.`);
  console.log(`Admin login: ${adminEmail} (password from SEED_ADMIN_PASSWORD)`);
  console.log(`Agent logins: agent1@example.com / agent2@example.com (password: AgentPass123!)`);
}

async function seedTemplate() {
  // Sample template (must match a template approved in Meta before real use)
  // (brandId = null means "available for every brand"; Postgres can't upsert on a NULL key, so find-or-create)
  if (!(await db.messageTemplate.findFirst({ where: { brandId: null, name: "lead_reconnect" } }))) {
    await db.messageTemplate.create({
      data: {
        name: "lead_reconnect",
        language: "en",
        category: "MARKETING",
        preview:
          "Hi {{1}}, this is {{2}}. We wanted to follow up on your US visa enquiry. Reply to this message to continue the chat.",
        paramCount: 2,
      },
    });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
