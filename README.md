# Retail Store WhatsApp Bot (Minimum-Investment ₹0 Setup)

A lightweight **Customer Support, Live Catalog (Qty / Availability / Price), Cart & Order Capture** bot built on the official **Meta WhatsApp Cloud API** using **Node.js + Express** and **Google Sheets + Gmail**.

## Agency Playbook & Onboarding Docs
- **[CLIENT_ONBOARDING_PREREQUISITES.md](./CLIENT_ONBOARDING_PREREQUISITES.md)** — What to collect from the client before starting work & Client vs. Agency control matrix.
- **[AGENCY_DELIVERY_WORKFLOW.md](./AGENCY_DELIVERY_WORKFLOW.md)** — Step-by-step 6-stage delivery SOP from Google Sheets & Meta permanent token setup to Render deploy & live QA.

## Why this costs ₹0 to start
1. **WhatsApp Cloud API (Free Service Tier):** Under Meta's pricing, **user-initiated service conversations** (when a customer messages your store first and you reply within 24 hours) are **free**.
2. **Free Hosting:** Deploy on **Render.com** (Free Web Service) or **Railway** / **Fly.io** free tier.
3. **Free Lead Database:** Leads are saved locally (`leads.json` / `leads.csv`) AND can be synced straight to a **Google Sheet** using the included `google-apps-script.gs`.

---

## Features
- **Interactive Tap-to-Reply Menu:** Customers don't have to type commands—they tap native WhatsApp buttons (`Products & Price`, `Request Callback`, `Hours & Location`).
- **Editable Product Catalog (`catalog.json`):** Update your store name, timings, offers, and product prices in one JSON file.
- **3-Step Lead Capture:** Collects Customer Name → Product/Requirement → Preferred Callback Time, then saves to Google Sheets / CSV and optionally alerts the store owner.

---

## Step-by-Step Setup Guide

### 1. Local Test (No Meta Account Needed Yet)
```bash
cd whatsapp-bot
npm install
npm test
```

### 2. Free Meta WhatsApp Cloud API Setup
1. Go to [developers.facebook.com](https://developers.facebook.com/) → **Create App** → choose **Other** → **Business**.
2. Add the **WhatsApp** product to your app.
3. In **WhatsApp → API Setup**, copy:
   - **Temporary Access Token** (later generate a permanent System User token in Business Settings)
   - **Phone Number ID**
4. Meta gives you a **free Test Number** and lets you add up to **5 recipient phone numbers** for free testing.

### 3. Deploy for Free (Render.com)
1. Push this `whatsapp-bot/` folder to GitHub (or connect your existing repo and set **Root Directory** to `whatsapp-bot`).
2. Create a **New Web Service** on Render (Free plan):
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
3. Add Environment Variables in Render:
   - `VERIFY_TOKEN`: any secret string you choose (e.g., `my_retail_store_verify_token_123`)
   - `WHATSAPP_TOKEN`: your Meta Access Token
   - `PHONE_NUMBER_ID`: your Meta Phone Number ID
   - `GOOGLE_SHEETS_WEBHOOK_URL`: *(optional)* your Apps Script Web App URL

### 4. Connect Webhook in Meta Dashboard
1. In Meta App Dashboard → **WhatsApp → Configuration → Webhook**:
   - **Callback URL:** `https://your-render-app.onrender.com/webhook`
   - **Verify Token:** exact same `VERIFY_TOKEN` you set in Render
2. Click **Verify and Save**, then click **Manage** next to Webhook fields and subscribe to **`messages`**.

### 5. Free Google Sheets Lead Storage (Optional)
1. Create a Google Sheet with Row 1 headers:
   `Timestamp | Phone | WhatsApp Name | Customer Name | Requirement | Preferred Time | Source`
2. Open **Extensions → Apps Script**, paste `google-apps-script.gs`, and deploy as a **Web App** (`Who has access: Anyone`).
3. Paste the Web App URL into `GOOGLE_SHEETS_WEBHOOK_URL`.
