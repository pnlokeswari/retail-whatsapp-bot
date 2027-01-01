/**
 * Free Google Sheets Inventory & Order Backend for Retail WhatsApp Bot
 *
 * Create 2 tabs in your Google Sheet:
 *
 * Tab 1: "Products" (Row 1 headers):
 *   ID | CategoryID | CategoryTitle | Name | Price | Qty | Unit
 *
 * Tab 2: "Orders" (Row 1 headers):
 *   OrderID | Timestamp | Phone | CustomerName | DeliveryNote | ItemsSummary | TotalAmount | Status
 *
 * Tab 3: "Leads" (Row 1 headers):
 *   Timestamp | Phone | WhatsAppName | CustomerName | Requirement | PreferredTime | Source
 *
 * Deploy -> New deployment -> Web app:
 *   - Execute as: Me
 *   - Who has access: Anyone
 */

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || "catalog";
    if (action !== "catalog") {
      return jsonResponse({ status: "ok" });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("Products");
    if (!sheet) {
      return jsonResponse({ items: [] });
    }

    var rows = sheet.getDataRange().getValues();
    var items = [];
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (!r[0]) continue;
      items.push({
        id: String(r[0]),
        categoryId: String(r[1] || "cat_general"),
        categoryTitle: String(r[2] || "Products"),
        name: String(r[3] || ""),
        price: Number(r[4]) || 0,
        qty: Number(r[5]) || 0,
        unit: String(r[6] || "pc"),
      });
    }
    return jsonResponse({ items: items });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.toString() });
  }
}

// Replace with your Gmail address to receive instant order & lead emails:
var STORE_EMAIL = "";

function testEmail() {
  var to = STORE_EMAIL || Session.getEffectiveUser().getEmail();
  MailApp.sendEmail(to, "WhatsApp Bot Email Test", "Your Google Sheets Gmail alert is working!");
}

function doPost(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var data = JSON.parse(e.postData.contents);
    var storeEmail = STORE_EMAIL || Session.getEffectiveUser().getEmail();

    if (data.type === "order") {
      var ordersSheet = ss.getSheetByName("Orders") || ss.insertSheet("Orders");
      ordersSheet.appendRow([
        data.orderId || "",
        data.timestamp || new Date().toISOString(),
        data.phone || "",
        data.customerName || "",
        data.deliveryNote || "",
        data.itemsSummary || "",
        data.totalAmount || 0,
        data.status || "NEW",
      ]);

      // Automatically deduct ordered Qty in the "Products" tab
      var productsSheet = ss.getSheetByName("Products");
      if (productsSheet && Array.isArray(data.items)) {
        var rows = productsSheet.getDataRange().getValues();
        for (var j = 0; j < data.items.length; j++) {
          var ordered = data.items[j];
          for (var i = 1; i < rows.length; i++) {
            if (String(rows[i][0]) === String(ordered.id)) {
              var currentQty = Number(rows[i][5]) || 0;
              var updatedQty = Math.max(0, currentQty - (Number(ordered.qty) || 0));
              productsSheet.getRange(i + 1, 6).setValue(updatedQty);
              break;
            }
          }
        }
      }

      if (storeEmail) {
        MailApp.sendEmail({
          to: storeEmail,
          subject: "New WhatsApp Order " + data.orderId + " - ₹" + data.totalAmount,
          body:
            "Order ID: " + data.orderId + "\n" +
            "Customer: " + data.customerName + " (+" + data.phone + ")\n" +
            "Delivery: " + data.deliveryNote + "\n\n" +
            "Items:\n" + data.itemsSummary + "\n\n" +
            "Total: ₹" + data.totalAmount + "\n" +
            "Stock quantities have been automatically updated in your Products sheet.",
        });
      }

      return jsonResponse({ status: "order_saved", orderId: data.orderId });
    }

    // Default: lead / restock enquiry
    var leadsSheet = ss.getSheetByName("Leads") || ss.insertSheet("Leads");
    leadsSheet.appendRow([
      data.timestamp || new Date().toISOString(),
      data.phone || "",
      data.profileName || "",
      data.customerName || "",
      data.requirement || "",
      data.preferredTime || "",
      data.source || "WhatsApp Bot",
    ]);

    if (storeEmail) {
      MailApp.sendEmail({
        to: storeEmail,
        subject: "New WhatsApp Enquiry: " + (data.customerName || data.phone),
        body:
          "Customer Name: " + (data.customerName || "-") + "\n" +
          "Phone: +" + (data.phone || "-") + "\n" +
          "Requirement: " + (data.requirement || "-") + "\n" +
          "Preferred Time: " + (data.preferredTime || "Anytime"),
      });
    }

    return jsonResponse({ status: "lead_saved" });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.toString() });
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
