const {
  cleanEnv,
  getCleanMpToken,
  getStoreSettings,
  roundMoney,
  getSafeBaseUrl,
  getOrderByProtocol,
  updatePendingOrderPaymentId,
  markOrderAsPaidAndDecrementStock
} = require("./_lib/utils");

module.exports = async (req, res) => {
  const mpAccessToken = getCleanMpToken();

  if (!mpAccessToken) {
    return res.status(500).json({
      error: "Integração de pagamento não configurada no servidor."
    });
  }

  if (/^(APP_USR|TEST)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mpAccessToken)) {
    return res.status(400).json({
      error: "Credencial do Mercado Pago inválida no servidor (Public Key usada no lugar do Access Token)."
    });
  }

  const baseUrl = getSafeBaseUrl(req);
  const adminUrl = `${baseUrl}/admin.html`;

  // GET: Verifica se o pagamento já foi aprovado no Mercado Pago e sincroniza no Supabase
  if (req.method === "GET") {
    const { paymentId, protocol } = req.query || {};
    const cleanPaymentId = String(paymentId || "").trim();

    if (!cleanPaymentId || !/^[0-9]+$/.test(cleanPaymentId)) {
      return res.status(400).json({ error: "paymentId inválido ou ausente." });
    }

    try {
      const checkRes = await fetch(`https://api.mercadopago.com/v1/payments/${cleanPaymentId}`, {
        headers: { Authorization: `Bearer ${mpAccessToken}` }
      });

      if (!checkRes.ok) {
        console.error("Erro ao consultar pagamento MP:", checkRes.status);
        return res.status(502).json({ error: "Não foi possível consultar o pagamento no Mercado Pago." });
      }

      const paymentData = await checkRes.json();
      const verifiedProtocol = String(paymentData.external_reference || "").trim();

      // Nunca confia no protocol da querystring para baixar outro pedido
      if (protocol && verifiedProtocol && String(protocol).trim() !== verifiedProtocol) {
        return res.status(403).json({
          error: "O pagamento informado não pertence a este pedido."
        });
      }

      let dbResult = { ok: true, newlyPaid: false, order: null, error: null };

      if (paymentData.status === "approved" && verifiedProtocol) {
        dbResult = await markOrderAsPaidAndDecrementStock(paymentData, adminUrl);
      }

      return res.status(200).json({
        id: paymentData.id,
        status: paymentData.status,
        status_detail: paymentData.status_detail,
        dbUpdated: dbResult.ok,
        dbError: dbResult.error || null
      });
    } catch (err) {
      console.error("Falha ao consultar status do pagamento:", err);
      return res.status(500).json({ error: "Falha ao consultar status do pagamento." });
    }
  }

  // POST: Cria o pagamento (Pix direto ou Cartão de Crédito) usando o total validado no banco
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  try {
    const { protocol, formData } = req.body || {};
    const cleanProtocol = String(protocol || "").trim();

    if (!cleanProtocol || !formData) {
      return res.status(400).json({ error: "Dados incompletos para pagamento." });
    }

    // Busca o pedido oficial registrado no banco pelo servidor
    const orderLookup = await getOrderByProtocol(cleanProtocol);
    if (!orderLookup.ok) {
      return res.status(500).json({ error: orderLookup.error });
    }

    const order = orderLookup.order;
    if (!order) {
      return res.status(404).json({ error: "Pedido não encontrado." });
    }

    if (order.status !== "Aguardando Pagamento") {
      return res.status(409).json({
        error: `Este pedido não pode mais ser pago (status atual: ${order.status}).`
      });
    }

    const isSandbox = mpAccessToken.startsWith("TEST-");
    const isPixOrder = order.payment_method === "pix";
    const requestedMethod = String(formData.payment_method_id || "").trim();

    if (isPixOrder && requestedMethod !== "pix") {
      return res.status(400).json({
        error: "Este pedido foi criado para pagamento via Pix."
      });
    }
    if (!isPixOrder && (!requestedMethod || requestedMethod === "pix")) {
      return res.status(400).json({
        error: "Método de pagamento incompatível com o pedido selecionado (Cartão de Crédito)."
      });
    }

    const fullName = String(order.customer_name || "Cliente").trim();
    const nameParts = fullName.split(/\s+/);
    const firstName = nameParts[0] || "Cliente";
    const lastName = nameParts.slice(1).join(" ") || "Cherry";

    const brickDocNumber = String(formData.payer?.identification?.number || "").replace(/\D/g, "");
    const orderDocNumber = String(order.customer_cpf || "").replace(/\D/g, "");
    const cleanDoc = orderDocNumber || brickDocNumber;
    const docType = cleanDoc.length === 14 ? "CNPJ" : "CPF";

    const payerEmail = String(order.customer_email || formData.payer?.email || "").trim();
    const amount = roundMoney(order.total);

    if (amount <= 0) {
      return res.status(400).json({ error: "Valor do pedido inválido." });
    }

    const mpBody = {
      transaction_amount: amount,
      description: `Pedido ${cleanProtocol}`,
      payment_method_id: isPixOrder ? "pix" : requestedMethod,
      external_reference: cleanProtocol,
      payer: {
        email: payerEmail,
        first_name: firstName,
        last_name: lastName,
        identification: {
          type: docType,
          number: cleanDoc
        }
      }
    };

    if (!baseUrl.includes("localhost") && !baseUrl.includes("127.0.0.1")) {
      mpBody.notification_url = `${baseUrl}/api/webhook-mp`;
    }

    let idempotencyKey = `${cleanProtocol}-pix`;

    if (!isPixOrder) {
      if (!formData.token) {
        return res.status(400).json({ error: "Token do cartão ausente." });
      }

      const storeSettings = await getStoreSettings();
      const maxInstallments = Number(storeSettings.max_installments || 3);
      const requestedInstallments = parseInt(formData.installments || 1, 10);
      const safeInstallments = Math.min(
        maxInstallments,
        Math.max(1, Number.isFinite(requestedInstallments) ? requestedInstallments : 1)
      );

      mpBody.token = String(formData.token);
      mpBody.installments = safeInstallments;

      const parsedIssuer = Number(formData.issuer_id);
      if (parsedIssuer && !Number.isNaN(parsedIssuer)) {
        mpBody.issuer_id = parsedIssuer;
      }

      if (!isSandbox) {
        mpBody.statement_descriptor = cleanEnv(process.env.MP_STATEMENT_DESCRIPTOR) || "CHERRY COMERCIO";
      }

      // Chave determinística por token de cartão: retentativa de rede não duplica cobrança,
      // mas uma nova tentativa com outro cartão (novo token) funciona normalmente.
      idempotencyKey = `${cleanProtocol}-card-${String(formData.token).slice(0, 48)}`;
    }

    const mpResponse = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${mpAccessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": idempotencyKey
      },
      body: JSON.stringify(mpBody)
    });

    const result = await mpResponse.json();

    if (!mpResponse.ok) {
      console.error("Erro Mercado Pago:", mpResponse.status, JSON.stringify(result));
      const causeCode = result?.cause?.[0]?.code ? `[${result.cause[0].code}] ` : "";
      const causeDesc = result?.cause?.[0]?.description || "";
      let friendlyError = result.message || "Pagamento recusado pelo Mercado Pago.";

      if (mpResponse.status === 401) {
        friendlyError = "Credenciais de pagamento rejeitadas pelo Mercado Pago.";
      } else if (
        causeDesc.toLowerCase().includes("without key") ||
        causeDesc.toLowerCase().includes("qr render")
      ) {
        friendlyError =
          "A conta do Mercado Pago precisa ter uma Chave Pix cadastrada e ativa no aplicativo para gerar QR Code Pix.";
      } else if (causeDesc) {
        friendlyError = `${friendlyError} (${causeCode}${causeDesc})`;
      }

      return res.status(400).json({ error: friendlyError });
    }

    const isApproved = result.status === "approved";
    let dbRes = { ok: true, error: null };

    if (isApproved) {
      dbRes = await markOrderAsPaidAndDecrementStock(result, adminUrl);
    } else {
      dbRes = await updatePendingOrderPaymentId(cleanProtocol, result.id);
    }

    const txData = result.point_of_interaction?.transaction_data || null;

    return res.status(200).json({
      id: result.id,
      status: result.status,
      status_detail: result.status_detail,
      dbUpdated: dbRes.ok,
      dbError: dbRes.error || null,
      pix: txData
        ? {
            qr_code: txData.qr_code,
            qr_code_base64: txData.qr_code_base64
          }
        : null
    });
  } catch (err) {
    console.error("Erro interno pagamento:", err);
    return res.status(500).json({ error: "Erro interno ao processar pagamento." });
  }
};
