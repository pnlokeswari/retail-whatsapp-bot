/**
 * Lightweight Meta WhatsApp Cloud API client using Node's built-in fetch.
 * Zero extra HTTP library dependencies.
 */

const GRAPH_API_VERSION = "v21.0";

function getConfig() {
  return {
    token: process.env.WHATSAPP_TOKEN || "",
    phoneNumberId: process.env.PHONE_NUMBER_ID || "",
  };
}

async function callWhatsAppApi(payload) {
  const { token, phoneNumberId } = getConfig();

  // In dry-run / local test mode (no token configured), return simulated response
  if (!token || !phoneNumberId || token.startsWith("your_")) {
    return {
      simulated: true,
      payload,
    };
  }

  const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json();
  if (!response.ok) {
    console.error("[WhatsApp API Error]", response.status, JSON.stringify(data));
    throw new Error(`WhatsApp API error ${response.status}: ${data?.error?.message || "Unknown error"}`);
  }
  return data;
}

async function sendText(to, body) {
  return callWhatsAppApi({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "text",
    text: { preview_url: false, body },
  });
}

async function sendButtons(to, bodyText, buttons, headerText = "", footerText = "") {
  const interactive = {
    type: "button",
    body: { text: bodyText },
    action: {
      buttons: buttons.slice(0, 3).map((btn) => ({
        type: "reply",
        reply: {
          id: btn.id,
          title: btn.title.slice(0, 20), // Meta limit: 20 chars
        },
      })),
    },
  };

  if (headerText) {
    interactive.header = { type: "text", text: headerText.slice(0, 60) };
  }
  if (footerText) {
    interactive.footer = { text: footerText.slice(0, 60) };
  }

  return callWhatsAppApi({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive,
  });
}

async function sendList(to, bodyText, buttonLabel, sections, headerText = "", footerText = "") {
  const interactive = {
    type: "list",
    body: { text: bodyText },
    action: {
      button: buttonLabel.slice(0, 20),
      sections,
    },
  };

  if (headerText) {
    interactive.header = { type: "text", text: headerText.slice(0, 60) };
  }
  if (footerText) {
    interactive.footer = { text: footerText.slice(0, 60) };
  }

  return callWhatsAppApi({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive,
  });
}

async function markAsRead(messageId) {
  const { token, phoneNumberId } = getConfig();
  if (!token || !phoneNumberId || token.startsWith("your_") || !messageId) {
    return { simulated: true };
  }

  return callWhatsAppApi({
    messaging_product: "whatsapp",
    status: "read",
    message_id: messageId,
  });
}

module.exports = {
  sendText,
  sendButtons,
  sendList,
  markAsRead,
};
