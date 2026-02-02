const express = require("express");
const crypto = require("crypto");
const axios = require("axios");

const app = express();
app.use(express.json({ limit: "1mb" }));

// ===== ENV =====
const YAMPI_WEBHOOK_SECRET = process.env.YAMPI_WEBHOOK_SECRET;

const WA_TOKEN = process.env.WA_TOKEN;
const WA_PHONE_NUMBER_ID = process.env.WA_PHONE_NUMBER_ID;
const WA_API_VER = process.env.WA_API_VER || "v20.0";
const WA_TEMPLATE_NAME = process.env.WA_TEMPLATE_NAME || "abandoned_cart_1";
const WA_LANG = process.env.WA_LANG || "pt_BR";
const COUPON_CODE = process.env.COUPON_CODE || "VOLTA10";

// ===== Helpers =====
function computeYampiSignature(rawBody, secret) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
}

function normalizeBRPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("55")) return digits;
  return "55" + digits;
}

async function sendWhatsAppTemplate(toE164, name, checkoutUrl, coupon) {
  const url = `https://graph.facebook.com/${WA_API_VER}/${WA_PHONE_NUMBER_ID}/messages`;

  const payload = {
    messaging_product: "whatsapp",
    to: toE164,
    type: "template",
    template: {
      name: WA_TEMPLATE_NAME,
      language: { code: WA_LANG },
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: name || "tudo bem?" },
            { type: "text", text: checkoutUrl },
            { type: "text", text: coupon }
          ]
        }
      ]
    }
  };

  await axios.post(url, payload, {
    headers: {
      Authorization: `Bearer ${WA_TOKEN}`,
      "Content-Type": "application/json"
    }
  });
}

// Health (pra manter acordado no Render)
app.get("/health", (req, res) => res.status(200).send("ok"));

// Webhook Yampi
app.post("/webhooks/yampi", async (req, res) => {
  try {
    const signatureHeader = req.get("X-Yampi-Hmac-SHA256");
    const rawBody = JSON.stringify(req.body);

    const expected = computeYampiSignature(rawBody, YAMPI_WEBHOOK_SECRET);
    if (!signatureHeader || signatureHeader !== expected) {
      return res.status(401).send("invalid signature");
    }

    const { event, resource } = req.body;

    if (event !== "cart.reminder") return res.status(200).send("ignored");

    const name = resource?.customer?.name || resource?.name || "tudo bem?";
    const phoneRaw = resource?.customer?.phone || resource?.phone;
    const checkoutUrl = resource?.checkout_url || resource?.recover_url || resource?.url;

    const to = normalizeBRPhone(phoneRaw);
    if (!to || !checkoutUrl) return res.status(200).send("missing phone or url");

    await sendWhatsAppTemplate(to, name, checkoutUrl, COUPON_CODE);
    return res.status(200).send("ok");
  } catch (err) {
    console.error(err?.response?.data || err);
    return res.status(500).send("error");
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`listening on :${port}`));
