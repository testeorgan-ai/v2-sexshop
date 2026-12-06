const {
  getCleanMpToken,
  getSafeBaseUrl,
  markOrderAsPaidAndDecrementStock,
  verifyMpWebhookSignature
} = require("./_lib/utils");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(200).send("OK");
  }

  try {
    const mpAccessToken = getCleanMpToken();
    const baseUrl = getSafeBaseUrl(req);
    const adminUrl = `${baseUrl}/admin.html`;

    const body = req.body || {};
    const query = req.query || {};

    const topic = body.type || body.topic || query.topic || query.type;
    let paymentId = body.data?.id || query["data.id"] || query.id;

    if (!paymentId && typeof body.resource === "string" && body.resource.includes("/payments/")) {
      paymentId = body.resource.split("/payments/").pop();
    }

    const cleanPaymentId = String(paymentId || "").trim();

    if (
      (topic === "payment" || String(body.action || "").startsWith("payment")) &&
      cleanPaymentId &&
      /^[0-9]+$/.test(cleanPaymentId) &&
      mpAccessToken
    ) {
      // Valida assinatura HMAC x-signature se MP_WEBHOOK_SECRET estiver configurada na Vercel
      const sigCheck = verifyMpWebhookSignature(req, cleanPaymentId);
      if (!sigCheck.verified) {
        console.warn("Webhook MP rejeitado por assinatura inválida:", sigCheck.reason);
        return res.status(401).json({ received: false, error: "Assinatura inválida." });
      }
      if (!sigCheck.enforced) {
        console.warn("MP_WEBHOOK_SECRET não configurada; validando apenas via consulta direta à API MP.");
      }

      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${cleanPaymentId}`, {
        headers: { Authorization: `Bearer ${mpAccessToken}` }
      });

      if (!mpRes.ok) {
        console.error("Webhook falhou ao consultar pagamento MP:", mpRes.status);
        return res.status(200).json({ received: true });
      }

      const payment = await mpRes.json();

      if (payment.status === "approved" && payment.external_reference) {
        const result = await markOrderAsPaidAndDecrementStock(payment, adminUrl);
        if (!result.ok) {
          console.error("Webhook falhou ao atualizar pedido:", result.error);
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error("Erro Webhook MP:", err);
    return res.status(200).json({ received: true });
  }
};
