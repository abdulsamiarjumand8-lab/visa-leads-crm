# Visa Leads CRM

WhatsApp chatbot + lead dashboard for a US visa consultancy with several brands
(Velvet Sky Immigration, First Choice Immigration, Nova Vision, RoyalVista International).

**Phase 1 (this version):** WhatsApp bot that qualifies leads and books free consultations,
plus a web dashboard where your team sees every lead and conversation and replies to leads.

Coming next: Phase 2 automatic follow-ups · Phase 3 Instagram/Facebook comment-to-DM · Phase 4 reports.

---

## What it does

When someone messages one of your WhatsApp numbers, the bot:

1. Greets them with the brand name, and says this is general guidance, not legal advice.
2. Asks which visa they want: Student, Visitor, Work, Family, Other.
3. Asks when they plan to travel.
4. Asks their name, then their city.
5. Sends that brand's free checklist PDF.
6. Offers a free consultation. **Book a call** creates a task for an agent.

At any time:
- **Talk to a person** pauses the bot and creates a task for an agent.
- **STOP** marks them as opted out. Nothing more is sent until they send START.
- **menu** starts the questions again.

The bot also handles these cases:
- **Outside office hours:** it sends an "office closed" message once and still saves the lead.
- **Messages it doesn't understand:** it replies politely and repeats the question.
- **Ad leads:** it records where the lead came from (for example "Hi, I saw your student visa ad", or Meta's own Click-to-WhatsApp ad data).
- **Photos, videos and documents:** it says "we've received it, a team member will take a look", then repeats its question.
- **Voice messages:** it says a team member will listen to it, creates a task for the team, then carries on.
- **Documents (optional step):** it asks for documents, counts the files that arrive, and once enough have come the lead is **Qualified** and the chat is moved automatically to the admin's auto-transfer number (see "Chat transfer" below).

The dashboard includes:
- A lead list with filters and search.
- A WhatsApp-style chat screen (dark mode) with the full conversation, notes, status, agent assignment and replies.
- Photos, videos, voice messages and documents, both received and sent (📎 to attach, 🎤 to record).
- CSV export.
- Admin settings for brands, users and templates.
- A Tasks page.

Agents only see the brands they are assigned to.

---

## 1. Run it on your computer (for testing)

You need **Node.js 20 or newer**. Check with `node -v`.

```powershell
npm install
```

```powershell
copy .env.example .env
```

Open `.env` in a text editor and set `SESSION_SECRET` to a long random value. Generate one with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Start the built-in database. **Leave this window open:**

```powershell
npm run db:start
```

In a **second** window, create the tables and add test data:

```powershell
npm run db:deploy
```

```powershell
npm run db:seed
```

Start the dashboard (second window):

```powershell
npm run dev
```

Start the bot worker in a **third** window:

```powershell
npm run worker
```

Open http://localhost:3000 and sign in with `admin@example.com` and the `SEED_ADMIN_PASSWORD` from `.env`.
The test agents are `agent1@example.com` and `agent2@example.com`, password `AgentPass123!`.

### Chat with the bot without a phone

With `DRY_RUN_SEND="true"` (the default), nothing is sent to Meta. Bot replies are saved and shown in the dashboard.
To pretend to be a WhatsApp user, send messages from a fourth window:

```powershell
node scripts/simulate-whatsapp.mjs "Hi, I saw your student visa ad"
```

```powershell
node scripts/simulate-whatsapp.mjs --reply visa_student "Student visa"
```

```powershell
node scripts/simulate-whatsapp.mjs "Ali Khan"
```

To send a photo, document or voice message as the client (any file on your computer):

```powershell
node scripts/simulate-whatsapp.mjs --file C:\Users\you\Pictures\photo.jpg "This is my old visa"
```

```powershell
node scripts/simulate-whatsapp.mjs --file C:\Users\you\Music\note.ogg --voice
```

Then open the newest lead in the dashboard to see the conversation.
Button ids are listed at the top of `scripts/simulate-whatsapp.mjs`.

### Run the tests

The database window must be running.

```powershell
npm test
```

```powershell
npm run test:e2e
```

- `npm test` runs the unit tests (bot flow) and the webhook tests (sample Meta payloads).
- `npm run test:e2e` runs the Playwright browser tests (login, filter, open lead, change status, reply).
  The first time, install the browser with `npx playwright install chromium`.

Tests use a separate `visacrm_test` database and never touch your real data.

---

## 2. Put it online (Railway)

Meta can only send webhooks to a public **HTTPS** address, so the app must be hosted. These steps use [Railway](https://railway.app).

1. Push this folder to a **private** GitHub repository.
2. In Railway: **New Project → Deploy from GitHub repo** → pick the repo.
3. Add a database: **New → Database → PostgreSQL**.
4. In the web service's **Variables**, add every variable from `.env.example`:
   - `DATABASE_URL`: use Railway's reference `${{Postgres.DATABASE_URL}}`.
   - `APP_BASE_URL`: your Railway URL, for example `https://visa-crm.up.railway.app`.
   - `DRY_RUN_SEND`: `false`.
   - `SESSION_SECRET`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN`: see section 3.
   - `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`: your real admin login (use a strong password).
5. Web service settings:
   - **Build command:** `npm run build`
   - **Start command:** `npm run db:deploy && npm start`
   - **Healthcheck path:** `/api/health`
6. Add a **second service** from the same repo for the worker:
   - Same variables as the web service.
   - **Start command:** `npm run worker`
   - No public domain needed.
7. Create the brands and the admin user, once, from your computer:

   ```powershell
   $env:DATABASE_URL="<Railway Postgres public URL>"; npm run db:seed
   ```

   This also creates fake test leads and two test agents. Delete the test agents on **Users** (untick Active) and use **Delete this lead's data** if you don't want the fake leads.
8. Sign in to the live dashboard and go to **Brands**. For each brand, enter the real WhatsApp phone number ID and number, and upload the real checklist PDF.

---

## 3. Meta setup (WhatsApp, Phase 1)

Full click-by-click steps are in [docs/meta-setup.md](docs/meta-setup.md). In short:

| What | Where | Value |
|---|---|---|
| Webhook callback URL | Meta App → WhatsApp → Configuration | `https://<your-domain>/api/webhooks/whatsapp` |
| Verify token | same page | the `META_VERIFY_TOKEN` from your `.env` |
| Webhook field to subscribe | same page | **messages** |
| App secret | App settings → Basic | goes in `META_APP_SECRET` |
| Access token | Business Settings → System users | permanent token with `whatsapp_business_messaging` and `whatsapp_business_management` → `WHATSAPP_ACCESS_TOKEN` |
| Phone number ID (one per brand) | WhatsApp → API Setup | enter on **Brands** in the dashboard |

---

## 4. Everyday use

- **Leads:** filter by brand, status, visa type, source, agent and date, or search by name, number, city or tag.
- **Lead page:**
  - **Inside the 24-hour window** (the lead messaged in the last 24 hours), you can type a normal reply.
  - **Outside it**, WhatsApp only allows an approved **template**.
  - Sending a reply pauses the bot for that lead. Use **Resume bot** to hand it back.
  - **📎** sends a photo (JPG/PNG, up to 5 MB), a video (MP4, up to 16 MB) or a document (PDF, Word, Excel, PowerPoint, up to 16 MB), with an optional caption.
  - **🎤** records a voice message in the browser (allow the microphone when asked). It arrives on the client's phone as a normal WhatsApp voice note.
  - Files the client sends show in the chat: click a photo to see it full size, play voice messages and videos, or download documents.
  - Files can only be sent inside the 24-hour window, like normal replies.
- **Chat transfer (↗ Transfer in the chat header):** moves the chat from the brand's CRM number to your own WhatsApp number (one that is *not* connected to the CRM).
  - The client gets a WhatsApp message with the new number and a tap-to-chat link (Bot → Messages → "transfer message" sets the wording).
  - The lead becomes **Transferred**, the bot stops, and the chat shows "Continue this chat from …" with **Open chat in WhatsApp** and a **QR code**. Scan the QR code with the phone that has your transfer number to open the client's chat there. The WhatsApp link can't choose the sending number, so the WhatsApp you open must be logged in to your transfer number.
  - After a transfer the conversation continues in the WhatsApp app, not in the CRM.
  - **Transfers** (left bar) lists your transferred chats; admins see everyone's, with the number and whether it was Auto (bot) or manual.
- **24-hour warnings:** when a client hasn't replied for 22 hours, and again at 23 hours, the person handling the chat gets an email and the chat list shows a ⚠️ banner and a ⏳ countdown, so they can reply or transfer in time.
- **Tasks:** consultation call requests and "talk to a person" requests. Click **Mark done** when handled.
- **Brands (admin):** WhatsApp IDs, office hours, checklist PDF, and every bot message (English now, Roman Urdu later).
- **Queue on/off (admin, Team page):** *On*: new leads wait and agents take them, up to the number you set. *Off*: each new lead goes straight to an agent who is **online** (has the CRM open in a browser), one by one in turn, only for their own brands. Leads that arrive while nobody is online are shared out when agents come online, up to that same number each. Each agent shows as Online or Offline on the Team page; closing the CRM or laptop shows as Offline after about 3 minutes, signing out at once.
- **Team (admin):** two tabs. **Users**: add agents, choose which brands each one sees, and change a name or **login email** (they sign in with the new email from then on; the password stays the same). **Leads settings**: the queue switch, chat transfer and the list of **transfer numbers** (your team's WhatsApp numbers): add each one once, then tick who can use it in the **Transfer numbers** dropdown under that person (one person can have several, and several people can share one). Per person there is also a **warnings email**. To change someone's password, type a new one in **Change password** and press Save: the new one works straight away and the old one stops (the eye button shows what you typed; the CRM can't show an existing password). Agents can have any password; admins need at least 10 characters. Also the **auto-transfer number** (where the bot moves qualified chats) and the template to use if the 24-hour window has already closed.
- **Templates (admin):** add templates after Meta approves them.
- **Privacy requests (admin):** on the lead page, **Delete this lead's data** permanently removes the lead, chat, notes, tasks and every file they sent or received.

## Compliance built in

- The bot never promises a visa. Every greeting says this is general guidance, not legal advice. Tests check the default texts for this.
- The bot never promises or implies a guaranteed visa: such wording can't be saved or sent. Asking for documents (passport, CNIC, bank statement, photos) is allowed and is what the Documents step does.
- Clients can still send files on their own. These are stored privately in the database: only signed-in team members who can see that brand can open them, and deleting a lead deletes its files. Captions the team sends are checked the same way as bot texts.
- It only replies to people who messaged first. There is no bulk or cold messaging feature.
- STOP and similar words (including "band karo") opt the lead out immediately.
- Logins are required, access is restricted by role, actions are recorded in an audit log, and raw webhook data is kept for 30 days only.

## Project layout

```
prisma/            database schema, migrations, seed script
src/app/           dashboard pages and API routes (webhook, CSV export, checklist PDF)
src/lib/bot/       the bot: conversation engine, texts, source detection
src/lib/meta/      WhatsApp Cloud API client, webhook parsing, signature check
src/lib/leads/     lead handling, sending rules (opt-out, 24h window), assignment
src/worker/        background worker (runs the bot; later: follow-ups, daily report)
scripts/           local database, WhatsApp simulator
tests/ e2e/        unit/webhook tests and Playwright browser tests
docs/              Meta setup guide
```
