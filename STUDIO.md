# Pause Studio — one inbox for website, WhatsApp and Instagram

Open **pauselife.club/studio** and sign in with the Studio password.

- **Inbox:** every guest, with all their channels in one thread. Website chats with the Keeper appear on their own. If the same phone number writes on WhatsApp, it joins their existing card.
- **Reply:** WhatsApp and Instagram replies go out from the Studio. Meta allows free replies only within 24 hours of the guest's last message. After that, use email or phone; the buttons are on the guest's card.
- **Pipeline:** New → Qualifying → Proposal sent → Won → On trip → Past (or Lost). Drag cards between stages.
- **Notes:** "Internal note" in the reply box, or the Pathmaker notes on the card. Guests never see these.
- **Cost:** free. Data is stored in Netlify Blobs on your Netlify site. Website enquiries still go to the Google Sheet too.

## Netlify environment variables

| Variable | What it is |
|---|---|
| `STUDIO_PASSWORD` | Studio login. Change it any time; everyone is signed out. |
| `META_VERIFY_TOKEN` | Any phrase. Paste the same phrase into Meta's webhook settings. |
| `META_APP_SECRET` | Meta app → App settings → Basic → App secret |
| `WA_TOKEN` | WhatsApp permanent token (System User, see below) |
| `WA_PHONE_NUMBER_ID` | WhatsApp → API setup → Phone number ID |
| `IG_TOKEN` | Instagram access token. It renews itself weekly after the first one. |

Redeploy after adding variables (Deploys → Trigger deploy).

## Connect WhatsApp (about 30 minutes)

1. Go to business.facebook.com and make sure Pause has a Business portfolio.
2. Go to developers.facebook.com → My Apps → Create app → choose the use case "Connect with customers through WhatsApp" and link the Pause portfolio.
3. Open WhatsApp → API setup → Add phone number. Use Pause's business number. A number already on the WhatsApp app has to move to the API, unless Meta offers you the "coexistence" option during setup.
4. Copy the **Phone number ID** into `WA_PHONE_NUMBER_ID`.
5. Create a permanent token: Business settings → Users → System users → Add (Admin). Then Generate token, pick your app, and tick `whatsapp_business_messaging` and `whatsapp_business_management`. Put it in `WA_TOKEN`.
6. Go to WhatsApp → Configuration → Webhook. Set the callback URL to `https://pauselife.club/api/meta`, set the verify token to your `META_VERIFY_TOKEN`, then Verify and save. Subscribe to **messages**.
7. Put the App secret (App settings → Basic) in `META_APP_SECRET`.
8. To message real guests, finish Business verification and add a payment method in WhatsApp Manager. Replies within 24 hours of a guest's message are free.

## Connect Instagram (about 20 minutes, plus Meta review)

1. Pause's Instagram must be a Professional account (Business or Creator).
2. In the same Meta app: Add use case → "Manage messaging & content on Instagram" → API setup with Instagram login.
3. Add the Pause Instagram account and generate a token. Put it in `IG_TOKEN`.
4. Under Configure webhooks, set the callback URL to `https://pauselife.club/api/meta` with the same verify token, and subscribe to **messages**.
5. In the Instagram app go to Settings → Messages and story replies → Message controls → Connected tools, and turn on **Allow access to messages**.
6. Meta lets you test with accounts that have a role on the app. For messages from the public, submit App Review for `instagram_business_manage_messages` (a short screen recording of the Studio inbox works). Also switch the app to **Live**, which needs a privacy policy URL.

## Files

- `site/studio/index.html` — the Studio interface
- `netlify/functions/studio.mjs` — Studio API (login, inbox, replies)
- `netlify/functions/meta.mjs` — WhatsApp and Instagram webhook at /api/meta
- `netlify/functions/ig-refresh.mjs` — weekly Instagram token renewal
- `netlify/lib/crm.mjs` — storage and Meta senders
- `netlify/functions/keeper.mjs` — the Keeper; it also logs every website chat and lead into the Studio
