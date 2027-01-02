/**
 * Free Google Sheets Inventory, Order & Restock Alert Backend for Retail WhatsApp Bot
 *
 * Tab 1: "Products" (Row 1 headers):
 *   ID | CategoryID | CategoryTitle | Name | Price | Qty | Unit
 *
 * Tab 2: "Orders" (Row 1 headers):
 *   OrderID | Timestamp | Phone | CustomerName | DeliveryNote | ItemsSummary | TotalAmount | Status | DeliveredAt | DeliveredBy
 *
 * Tab 3: "Leads" (Row 1 headers):
 *   Timestamp | Phone | WhatsAppName | CustomerName | Requirement | PreferredTime | Source | ProductID | Status
 */

var STORE_EMAIL = "pnlokeswari@gmail.com";
var BOT_BASE_URL = "https://retail-whatsapp-bot.onrender.com";
var BOT_VERIFY_TOKEN = "my_retail_store_verify_token_123";

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("🛍️ Store Bot")
    .addItem("🔔 Send Restock Alerts Now", "checkAndSendRestockAlerts")
    .addToUi();
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || "catalog";
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === "orders") {
      var ordersSheet = ss.getSheetByName("Orders");
      if (!ordersSheet) {
        return jsonResponse({ orders: [] });
      }
      var oRows = ordersSheet.getDataRange().getValues();
      var orders = [];
      for (var j = 1; j < oRows.length; j++) {
        var or = oRows[j];
        if (!or[0]) continue;
        orders.push({
          orderId: String(or[0]).trim(),
          timestamp: String(or[1] || ""),
          phone: String(or[2] || "").trim(),
          customerName: String(or[3] || "").trim(),
          deliveryNote: String(or[4] || "").trim(),
          itemsSummary: String(or[5] || "").trim(),
          totalAmount: Number(or[6]) || 0,
          status: String(or[7] || "NEW").trim(),
        });
      }
      return jsonResponse({ orders: orders.reverse() });
    }

    if (action !== "catalog") {
      return jsonResponse({ status: "ok" });
    }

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

function testEmail() {
  var to = STORE_EMAIL || Session.getEffectiveUser().getEmail();
  MailApp.sendEmail(to, "WhatsApp Bot Email Test", "Your Google Sheets Gmail alert is working!");
}

/**
 * Checks "Leads" for Status == "WAITING" where the matching Product in "Products" now has Qty > 0,
 * triggers WhatsApp notification via Render /restock-notify, and marks Status = "NOTIFIED".
 * Can be run from the "🛍️ Store Bot" menu OR attached to an installable On edit trigger.
 */
function checkAndSendRestockAlerts() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var productsSheet = ss.getSheetByName("Products");
  var leadsSheet = ss.getSheetByName("Leads");
  if (!productsSheet || !leadsSheet) return;

  var prodRows = productsSheet.getDataRange().getValues();
  var stockMap = {};
  for (var i = 1; i < prodRows.length; i++) {
    var pid = String(prodRows[i][0] || "").trim();
    if (!pid) continue;
    stockMap[pid] = {
      productId: pid,
      productName: String(prodRows[i][3] || "").trim(),
      price: Number(prodRows[i][4]) || 0,
      qty: Number(prodRows[i][5]) || 0,
      unit: String(prodRows[i][6] || "pc").trim(),
    };
  }

  var leadRows = leadsSheet.getDataRange().getValues();
  var notifications = [];
  for (var j = 1; j < leadRows.length; j++) {
    var phone = String(leadRows[j][1] || "").trim();
    var productId = String(leadRows[j][7] || "").trim();
    var status = String(leadRows[j][8] || "").trim().toUpperCase();

    if (status === "WAITING" && productId && stockMap[productId] && stockMap[productId].qty > 0) {
      notifications.push({
        rowIndex: j + 1,
        phone: phone,
        customerName: String(leadRows[j][3] || "Customer").trim(),
        productId: productId,
        productName: stockMap[productId].productName,
        price: stockMap[productId].price,
        qty: stockMap[productId].qty,
        unit: stockMap[productId].unit,
      });
    }
  }

  if (notifications.length === 0) return;

  var res = UrlFetchApp.fetch(BOT_BASE_URL + "/restock-notify", {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({
      secret: BOT_VERIFY_TOKEN,
      notifications: notifications,
    }),
    muteHttpExceptions: true,
  });

  var result = JSON.parse(res.getContentText() || "{}");
  var notified = result.notified || [];
  for (var k = 0; k < notified.length; k++) {
    if (notified[k].rowIndex) {
      leadsSheet.getRange(notified[k].rowIndex, 9).setValue("NOTIFIED");
    }
  }
}

function doPost(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var data = JSON.parse(e.postData.contents);
    var storeEmail = STORE_EMAIL || Session.getEffectiveUser().getEmail();

    if (data.type === "payment_update" || data.type === "status_update") {
      var ordersSheet = ss.getSheetByName("Orders");
      if (ordersSheet && data.orderId) {
        var orderRows = ordersSheet.getDataRange().getValues();
        for (var r = orderRows.length - 1; r >= 1; r--) {
          if (String(orderRows[r][0]).trim() === String(data.orderId).trim()) {
            ordersSheet.getRange(r + 1, 8).setValue(data.status || "PAID");
            if (data.deliveredAt) {
              ordersSheet.getRange(r + 1, 9).setValue(data.deliveredAt);
            }
            if (data.deliveredBy) {
              ordersSheet.getRange(r + 1, 10).setValue(data.deliveredBy);
            }
            break;
          }
        }
        SpreadsheetApp.flush();
      }
      return jsonResponse({ status: "status_updated", orderId: data.orderId });
    }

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
            if (String(rows[i][0]).trim() === String(ordered.id).trim()) {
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
      data.productId || "",
      data.status || "NEW",
    ]);

    if (storeEmail) {
      MailApp.sendEmail({
        to: storeEmail,
        subject: "New WhatsApp Enquiry: " + (data.customerName || data.phone),
        body:
          "Customer Name: " + (data.customerName || "-") + "\n" +
          "Phone: +" + (data.phone || "-") + "\n" +
          "Requirement: " + (data.requirement || "-") + "\n" +
          "Status: " + (data.status || "NEW") + "\n" +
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
