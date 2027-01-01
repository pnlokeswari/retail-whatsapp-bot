# Retail WhatsApp Catalog Bot — Agency Delivery Workflow (SOP)

> Step-by-step execution guide for the agency **after** receiving all items in `CLIENT_ONBOARDING_PREREQUISITES.md`.

---

## Overview

```text
1. Validate Prerequisites (5m)
   └─► 2. Google Sheet & Gmail Backend (10m)
          └─► 3. Meta App, SIM & Permanent Token (15m)
                 └─► 4. Render Deploy & UptimeRobot (10m)
                        └─► 5. Webhook Binding & Live QA (5m)
                               └─► 6. Client Handover
```

---

## Stage 1: Validate Client Prerequisites (5 Mins)
1. **Phone Number Check:** Confirm the client's dedicated SIM is **not** active on WhatsApp or WhatsApp Business App (`Settings → Account → Delete account` completed if previously used).
2. **Public URL Check:** Confirm client has a live Website or Facebook Page. *(If neither exists, publish a 1-page store site on Google Sites / Carrd / agency directory with Store Name, Address, Phone, and Privacy Policy.)*
3. **Catalog & Assets Check:** Confirm `1024 × 1024` store logo, store details (hours, address, Maps link, offers), order alert Gmail, and initial product list are ready.

---

## Stage 2: Google Sheets Inventory & Gmail Backend (10 Mins)
1. Create (or open client's) Google Sheet with **3 exact tabs and Row 1 headers**:
   - **`Products`**: `ID | CategoryID | CategoryTitle | Name | Price | Qty | Unit`
   - **`Orders`**: `OrderID | Timestamp | Phone | CustomerName | DeliveryNote | ItemsSummary | TotalAmount | Status`
   - **`Leads`**: `Timestamp | Phone | WhatsAppName | CustomerName | Requirement | PreferredTime | Source`
2. Populate the **`Products`** tab (ensure unique `ID`s, numeric `Price` and `Qty`, and no stray spaces).
3. Open **Extensions → Apps Script** and paste `google-apps-script.gs`.
4. Set `var STORE_EMAIL = "<client_gmail>";`, `BOT_BASE_URL`, and `BOT_VERIFY_TOKEN`, then **Save**.
5. **Authorize Gmail & External Calls:**
   - Select `testEmail` in the toolbar → click **Run** → complete **Review permissions → Allow**.
6. Click **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
   - Copy the **Web App URL** (`GOOGLE_SHEETS_WEBHOOK_URL`).
7. **Enable Automatic Restock Alerts (1-Time Setup):**
   - Reload the Google Sheet so **`🛍️ Store Bot`** appears in the top menu, and click **`🛍️ Store Bot → 🔔 Send Restock Alerts Now`** once to authorize `UrlFetchApp`.
   - In **Apps Script → Triggers** (alarm-clock icon) → **+ Add Trigger**: Function **`checkAndSendRestockAlerts`**, Event source **`From spreadsheet`**, Event type **`On edit`** → **Save**.
8. **Quick Verification:**
   - Open `<WEB_APP_URL>?action=catalog` in browser → confirm `HTTP 200` JSON with all products.

---

## Stage 3: Meta App, SIM Registration & Permanent Token (15 Mins)
1. **Access Client's Meta Business Portfolio:** Ensure the portfolio is unrestricted (submit Business Verification if needed) and your agency is added with **Full access**.
2. **Create Meta App:** On [developers.facebook.com](https://developers.facebook.com/) → **Create App** → select **Create an app without a use case** (or WhatsApp use case) → link client's Business Portfolio → add **WhatsApp**.
3. **Publish App:**
   - Go to **App Settings → Basic**: upload the `1024 × 1024` store icon, set **Privacy Policy URL**, select **Category** (`Business` / `Shopping`), and **Save changes**.
   - Click **Publish your app** (switch from Development to **Live**).
4. **Register Client SIM:**
   - Go to **WhatsApp → Basic setup → Step 2. Production setup → Register your WhatsApp phone number**.
   - Enter client's number, verify via SMS/Call OTP, and copy the **Phone Number ID** (`PHONE_NUMBER_ID`).
   - *(Skip "Add payment" unless the client wants outbound paid broadcasts.)*
5. **Create Permanent System User Token:**
   - Open [business.facebook.com/settings/system-users](https://business.facebook.com/settings/system-users) inside client's Business Portfolio.
   - Click **Add** → name it cleanly (e.g., `StoreManagerAPI` — **do not** use words like `"WhatsApp"` or `"Bot"`) → role: **`Admin`**.
   - Click **Assign assets** and grant **Full control** on:
     - **Apps** → client's WhatsApp App
     - **WhatsApp accounts** → client's WhatsApp Account / phone number
     - *(If listed)* **Messaging accounts** → client's Messaging Account
   - Click **Generate token** → select the App → set Expiry to **Never** → check **`whatsapp_business_messaging`** + **`whatsapp_business_management`** → copy the permanent `EAA...` token (`WHATSAPP_TOKEN`).

---

## Stage 4: Cloud Deployment & Uptime Setup (10 Mins)
1. **Update Store Profile (if customized per client):** In `catalog.json` (or branch/fork per client), set `storeName`, `tagline`, `hours`, `address`, `mapsLink`, `supportPhone`, and `offers`. *(Product items & prices come live from Google Sheets.)*
2. **Deploy on Render:**
   - Create a **New Web Service** connected to `retail-whatsapp-bot`.
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Environment Variables:**
     - `VERIFY_TOKEN` = `<client_unique_verify_token>`
     - `PHONE_NUMBER_ID` = `<client_phone_number_id>`
     - `WHATSAPP_TOKEN` = `<permanent_system_user_token>`
     - `GOOGLE_SHEETS_WEBHOOK_URL` = `<client_apps_script_url>`
     - *(Optional)* `OWNER_ALERT_NUMBER` = `<client_personal_whatsapp_with_91>`
     - *(Optional — Payment Links)* `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
     - *(Optional — Fallback UPI)* `STORE_UPI_ID` = `<client_upi_id>`
   - *Tip:* If updating code on GitHub later, click **`Manual Deploy → Deploy latest commit`** in Render.
3. **Configure Razorpay (If Using Payment Links):**
   - Generate API Keys (**keep IP Whitelisting OFF / blank** so Render Free Tier is not blocked with `Access Denied`).
   - Test first in **Test Mode** using UPI **`success@razorpay`**, then switch keys & webhook to **Live Mode** (`rzp_live_...`).
   - Add Webhook in Razorpay (**Account & Settings → Webhooks → + Add New Webhook**): URL `https://<client-app>.onrender.com/razorpay-webhook`, Secret `<RAZORPAY_WEBHOOK_SECRET>`, Event **`payment_link.paid`**.
   - *(Note: Without Razorpay, the bot falls back to plain copyable `STORE_UPI_ID` text—avoid `upi://pay` deep links for non-merchant IDs as PhonePe/GPay block them for security.)*
4. **Verify Live Endpoints:**
   - `GET https://<client-app>.onrender.com/health` → `200 {"status":"ok"}`
   - `GET https://<client-app>.onrender.com/catalog` → `200` with client's Google Sheet items
   - `POST https://<client-app>.onrender.com/restock-notify` → `200`
   - `POST https://<client-app>.onrender.com/razorpay-webhook` (bad signature) → `401` (confirms endpoint & secret active)
5. **Enable 24/7 Uptime (Free):**
   - Add `https://<client-app>.onrender.com/health` as a **5-minute HTTP monitor** on [uptimerobot.com](https://uptimerobot.com/) so Render never sleeps.

---

## Stage 5: Meta Webhook Binding & End-to-End QA (5 Mins)
1. In Meta App Dashboard → **Step 2. Production setup → Configure Webhooks**:
   - **Callback URL:** `https://<client-app>.onrender.com/webhook`
   - **Verify Token:** `<client_unique_verify_token>`
   - Click **Verify and save**.
2. Subscribe to **`messages`** under Webhook fields, and confirm **`Subscribe webhooks`** toggle next to the phone number is **ON (blue)**.
3. **Run the 6-Point Live WhatsApp QA** (from a separate customer phone):
   - [ ] Send **`Hi`** → Interactive Main Menu (`Browse Catalog`, `My Cart`, `Hours & Location`) arrives in `< 2s`.
   - [ ] Type a product keyword (e.g., `detergent`) → Live price & stock qty appear.
   - [ ] Test an **Out of Stock** item (`qty: 0`) → `Notify Restock` saves `WAITING` to **`Leads`**, and changing `Qty` to `10` in `Products` auto-sends **`🎉 Back in Stock!`** and marks **`NOTIFIED`**.
   - [ ] Test **Over-Stock** validation → Requesting more than available `Qty` is blocked cleanly.
   - [ ] Complete **Place Order** → Customer receives `ORD-XXXX` bill + Razorpay `rzp.io` link (or fallback UPI ID).
   - [ ] Complete payment (Test Mode `success@razorpay` or Live) → Customer gets `✅ Payment Received!` on WhatsApp and `Orders` status updates to **`PAID`**.
   - [ ] Verify Google Sheet **`Orders`** row added, **`Products`** `Qty` auto-deducted, and **Gmail alert** received.

---

## Stage 6: Client Handover & Maintenance
1. **Clean Test Data:** Delete test rows (Row 2+) in **`Orders`** and **`Leads`**, and reset test **`Products`** `Qty`.
2. **10-Minute Client Training:**
   - Show store staff how to add/edit products, prices, and stock `Qty` in the **`Products`** tab on their phone.
   - Show how new orders appear in **`Orders`** and Gmail (and how to update `Status` from `NEW` to `DISPATCHED` / `DELIVERED`).
3. **Ongoing Agency Support:**
   - Monitor UptimeRobot alerts and Render logs.
   - Keep SIM validity reminder active with the client.
   - If the client later wants **outbound festival/offer broadcasts**, help them create & submit Meta Message Templates and add their billing card in Meta.
