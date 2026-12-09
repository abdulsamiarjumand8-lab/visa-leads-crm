# Meta setup: Phase 1 (WhatsApp Cloud API)

This connects your WhatsApp numbers to the CRM using only Meta's official WhatsApp Cloud API.
Do the steps once. Steps 5–7 are repeated for each brand.

> **Before you start:** decide what happens to each brand's number.
> - A number currently in the **WhatsApp Business app** on a phone can either **move** to the Cloud API
>   (it stops working in the phone app), or use Meta's **coexistence** onboarding (keeps the phone app,
>   with some limits on what syncs).
> - If you're unsure, test with a **new number** first.

## 1. Business portfolio and verification

1. Go to https://business.facebook.com → **Settings** and make sure all 4 brands' Facebook Pages
   are in **one** business portfolio.
2. **Security Centre → Start verification**, and verify the business with your company documents.
   Verification unlocks higher messaging limits, display-name approval and (Phase 3) app review.

## 2. Create the Meta app

1. Go to https://developers.facebook.com/apps → **Create app**.
2. Use case **Other** → app type **Business** → choose your business portfolio.
3. In the app dashboard, **Add product → WhatsApp → Set up**.
   This creates (or connects) a **WhatsApp Business Account (WABA)**.
4. **App settings → Basic**: copy the **App secret** into `META_APP_SECRET`.
   Add a privacy policy URL (required to go Live).

## 3. Permanent access token

1. **Business Settings → Users → System users → Add**. Give it a name like `crm-bot` and the role **Admin**.
2. **Assign assets:** add your app (full control) and the WhatsApp Business Account (full control).
3. **Generate new token** for your app, with these permissions:
   - `whatsapp_business_messaging`
   - `whatsapp_business_management`
   - Expiry: **Never**.
4. Put the token in `WHATSAPP_ACCESS_TOKEN`. Treat it like a password.

## 4. Webhook

1. In the app: **WhatsApp → Configuration → Webhook → Edit**.
   - **Callback URL:** `https://<your-domain>/api/webhooks/whatsapp`
   - **Verify token:** exactly the value of `META_VERIFY_TOKEN` in your `.env`
   - The app must already be online, because Meta checks the URL immediately.
2. **Webhook fields → messages → Subscribe.** No other fields are needed for Phase 1.
   This one field also covers photos, videos, voice messages and documents. The CRM downloads them
   with the same access token (no extra permission), straight away, because Meta's download links expire after a few minutes.
3. Every request is checked against your App secret. Requests with a wrong signature are rejected.

## 5. Add each brand's phone number

1. **WhatsApp → API Setup → Add phone number.** Enter the display name (must match the brand) and verify by SMS or call.
2. Copy the **Phone number ID**. This is not the phone number itself.
3. In the CRM go to **Brands → (brand)** and enter:
   - **WhatsApp phone number ID:** the ID from Meta.
   - **WhatsApp number:** digits with country code, e.g. `923001234567`.
   - Upload the brand's checklist PDF.

## 5b. Let your team call from the brand number (coexistence)

Use this when your team should call clients **from the brand's WhatsApp number**
(e.g. Velvet Sky Immigration: **0302 1449606**, stored as `923021449606`) and see the bot's chats there.

1. Install the **WhatsApp Business app** on the office phone and register the number there
   (if it isn't already).
2. In Meta's onboarding (WhatsApp Manager → **Add phone number**, or the Embedded Signup link),
   choose **"Connect your existing WhatsApp Business app"**. This is *coexistence*:
   the number keeps working in the app **and** the CRM bot can use it through the Cloud API.
   - Don't choose "new number" for this phone: that removes it from the app.
   - Coexistence has some limits (for example, some features stay app-only and older chat
     history may only partly sync). Check Meta's current coexistence page before you start.
3. Copy the number's **Phone number ID** into the CRM: **Brands → Velvet Sky Immigration**.
4. On each team computer, install the **WhatsApp desktop app** (Windows/Mac) and link it:
   WhatsApp Business app on the office phone → **Linked devices → Link a device** → scan the QR code.
5. Done. When an agent clicks **📞 WhatsApp** in the CRM, the client's chat opens in the
   **Velvet Sky** account (with the bot's messages in it) and they tap the call icon.
   The call panel reminds them: "Call from Velvet Sky Immigration · +92 302 1449606".

> Calls work in the WhatsApp phone app and the WhatsApp desktop app. WhatsApp Web in a browser
> is mainly for chatting. If a computer is logged in to a personal WhatsApp, the call would come
> from that personal number, so link team computers only to the brand number.

## 6. Payment method

Add a payment method in **WhatsApp Manager → Settings → Payment settings**.
- Replies inside the 24-hour customer service window are free.
- Template messages (follow-ups) are charged per message.

## 7. Test with a real phone

1. While the app is in **Development** mode, only phone numbers you add under **API Setup → To** can receive messages.
2. Set `DRY_RUN_SEND=false` on the server.
3. From your phone, message the brand's number "Hi". The bot should reply within a few seconds.
4. If it doesn't reply, open the database table `WebhookEvent`:
   - **No row:** the webhook isn't reaching the app.
   - **A row with an `error`:** it shows what went wrong.

## 8. Go live

1. Switch the app to **Live** in the top bar.
   WhatsApp Cloud API messaging with your own business numbers does not need App Review.
   Phase 3 (Instagram/Facebook) does, so start that request early.
2. Request **display name approval** for each number in WhatsApp Manager.

## Templates for replies after 24 hours

Create these in **WhatsApp Manager → Message templates**, wait for approval,
then add them on the CRM's **Templates** page with the same name and language.

| Name | Category | Language | Body |
|---|---|---|---|
| `lead_reconnect` | Marketing | English (`en`) | `Hi {{1}}, this is {{2}}. We wanted to follow up on your US visa enquiry. Reply to this message to continue the chat.` |

| `chat_transfer` | Utility | English (`en`) | `Hi {{1}}, your {{2}} adviser will continue your US visa enquiry on this WhatsApp number: {{3}}` |

`chat_transfer` is only used when a chat is transferred **after** the 24-hour window has closed (inside the window the free
"transfer message" from Bot → Messages is sent). Once approved, add it on the Templates page with 3 values, then choose it on
**Team → Chat transfer**. The CRM fills the values with: client name, brand, new number with its wa.me link.

> Transfer numbers (the team's own WhatsApp numbers) are **not** added to Meta. They're normal WhatsApp or WhatsApp Business
> app numbers; the CRM only sends the client a link to them.

Phase 2 adds the day 1/3/7 follow-up templates.

## Checklist: what you need to do in Meta for Phase 1

- [ ] Business portfolio contains all 4 brands; business verification submitted
- [ ] Meta app created with the WhatsApp product; App secret copied
- [ ] System user + permanent token (`whatsapp_business_messaging`, `whatsapp_business_management`)
- [ ] Webhook URL + verify token saved; **messages** field subscribed
- [ ] Each brand's number added and verified; phone number IDs entered on the CRM's Brands page
- [ ] Payment method added
- [ ] `lead_reconnect` template submitted for approval
- [ ] Display names approved; app switched to Live
