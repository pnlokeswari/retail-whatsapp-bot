# Retail WhatsApp Catalog Bot — Client Onboarding & Prerequisites Checklist

> Use this checklist before starting work for any new retail store client. Collecting these items upfront ensures smooth Meta approval, permanent API tokens, and fast deployment.

---

## 1. Client Prerequisites Checklist (Collect Before Kickoff)

### A. Dedicated WhatsApp Phone Number
- [ ] **Fresh Mobile Number / SIM** dedicated to the store bot.
- [ ] **Must NOT be active** on the regular **WhatsApp** or **WhatsApp Business** mobile app *(if previously used, open WhatsApp on that phone → `Settings → Account → Delete account` before onboarding)*.
- [ ] **Active SIM Validity:** Keep basic recharge active so the telecom operator does not deactivate the number.
- [ ] **OTP Availability:** Client must be available for a 5-minute SMS/Call OTP verification during onboarding.

### B. Business & Meta Verification Documents
*(Required by Meta to unlock permanent System User tokens, prevent portfolio locks, and raise messaging limits)*
- [ ] **Legal Business Document (any 1–2):**
  - GST Registration Certificate *(recommended — fastest approval)*
  - MSME / Udyam Registration Certificate
  - Shop & Establishment / Municipal Trade License
  - Business PAN / Proprietor PAN *(paired with a business registration doc)*
- [ ] **Address Proof (if requested by Meta):** Utility bill, bank statement, or rent agreement matching the business name & address.
- [ ] **Public Business Link:** Store website URL or Facebook/Instagram Business Page matching the store name.
  - *No website or Facebook Page?* Create a simple 1-page store site (Google Sites / Carrd / agency directory page) with Store Name, Address, Phone, and a short Privacy Policy before Meta setup.
- [ ] **Brand Assets:**
  - Exact **WhatsApp Display Name** (must match the legal/trade name)
  - **Store Logo** (`1024 × 1024` PNG/JPG)
  - **Business Email** (for Meta Business Portfolio verification)

### C. Store Information & Catalog Data
- [ ] **Store Profile:**
  - Store Name & Short Tagline
  - Store Address & Google Maps Link
  - Opening Hours & Support Phone Number
  - Active Offers / Delivery Rules (e.g., free delivery radius, minimum order)
- [ ] **Product Catalog (Spreadsheet / CSV):**
  - Category Name
  - Product Name
  - Unit Price (₹)
  - Available Stock Quantity (`Qty`)
  - Unit (`pc`, `bottle`, `kg`, `pack`, `set`)
- [ ] **Order Notification Gmail:** Gmail address where the store wants instant order & enquiry email alerts.
- [ ] **Payment Collection Details (choose one):**
  - **Razorpay (Recommended for instant UPI/Card links & auto `PAID` status):** Client's KYC-verified Razorpay account (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`).
  - **Fallback ₹0 UPI ID:** Store UPI ID (e.g., `store@ybl`) if not using Razorpay.

---

## 2. Responsibility & Control Matrix (Client vs. Agency)

| Tool / Asset | Controlled By | What This Means |
| :--- | :--- | :--- |
| **Mobile Number & SIM** | **Client** | Client owns the number and maintains SIM recharge. |
| **Meta Business Portfolio & WhatsApp Account** | **Client** *(Agency added as Admin/Partner)* | Client owns their Meta verification and billing. Agency is granted Admin/Partner access for technical setup. |
| **Meta Billing Card** *(only if using paid broadcasts)* | **Client** | Client pays Meta directly for any outbound promotional/utility templates. |
| **Google Sheet (`Products`, `Orders`, `Leads`) & Gmail** | **Client** | Store staff can update prices and stock `Qty` anytime from their phone. Client owns all customer order records. |
| **Bot Source Code & GitHub Repository** | **Agency** | Proprietary agency codebase & updates. |
| **Cloud Server (`Render` / VPS) & Uptime Monitoring** | **Agency** | Agency hosts, monitors 24/7 uptime, and manages server logs & deployments. |
| **Webhook & API Integration** | **Agency** | Agency configures Meta webhooks, permanent System User tokens, and Google Sheets sync. |

---

## 3. Meta WhatsApp Pricing Transparency (For Client Agreement)

- **Customer-Initiated Chats & Orders (`₹0` to Meta):** Whenever a customer messages the store first (`Hi`, browsing catalog, checking stock/price, placing an order) and the bot replies within **24 hours**, Meta charges **₹0**.
- **Optional Outbound Broadcasts (Client pays Meta directly):** Only if the client chooses to send pre-approved **Marketing** (~₹0.78–₹0.95/customer incl. GST) or **Utility** (~₹0.12–₹0.15/customer) template messages *outside* the 24-hour window.

---

## 4. Onboarding Kickoff Flow (30–45 Minutes)
1. **Pre-call:** Client submits the prerequisites form + product catalog spreadsheet.
2. **Step 1 — Google Sheet Setup:** Set up `Products`, `Orders`, and `Leads` tabs in the client's Google Sheet, authorize Apps Script email alerts, and copy the Web App URL.
3. **Step 2 — Meta Setup (Screen Share):** Ensure client's Meta Business Portfolio is unrestricted, add the dedicated SIM via OTP, assign Admin/System User assets, and generate the **permanent System User token**.
4. **Step 3 — Agency Deployment:** Deploy a new cloud service from the agency repo with the client's 4 environment variables (`VERIFY_TOKEN`, `PHONE_NUMBER_ID`, `WHATSAPP_TOKEN`, `GOOGLE_SHEETS_WEBHOOK_URL`), add 5-minute uptime monitoring, and connect the Meta Webhook.
5. **Step 4 — Live Handover Test:** Place 1 live test order on WhatsApp and verify:
   - Interactive catalog & price/qty display
   - Order logged in Google Sheet `Orders` tab
   - Stock `Qty` auto-deducted in `Products` tab
   - Instant email alert received in client's Gmail
