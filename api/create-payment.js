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

const UF_TO_STATE = {
  AC: "Acre",
  AL: "Alagoas",
  AP: "Amapá",
  AM: "Amazonas",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MT: "Mato Grosso",
  MS: "Mato Grosso do Sul",
  MG: "Minas Gerais",
  PA: "Pará",
  PB: "Paraíba",
  PR: "Paraná",
  PE: "Pernambuco",
  PI: "Piauí",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul",
  RO: "Rondônia",
  RR: "Roraima",
  SC: "Santa Catarina",
  SP: "São Paulo",
  SE: "Sergipe",
  TO: "Tocantins"
};

function sanitizeStatementDescriptor(raw) {
  const cleaned = String(raw || "CHERRY LOJA")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, 13)
    .trim();
  return cleaned || "CHERRY LOJA";
}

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
    const { protocol, formData, deviceId } = req.body || {};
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
    // No cartão, prioriza o CPF/CNPJ do titular digitado no Payment Brick (melhora aprovação antifraude)
    const cleanDoc = !isPixOrder
      ? brickDocNumber || orderDocNumber
      : orderDocNumber || brickDocNumber;
    const docType = cleanDoc.length === 14 ? "CNPJ" : "CPF";

    const payerEmail = String(
      (!isPixOrder ? formData.payer?.email : null) || order.customer_email || formData.payer?.email || ""
    ).trim();
    const amount = roundMoney(order.total);

    if (amount <= 0) {
      return res.status(400).json({ error: "Valor do pedido inválido." });
    }

    // Monta additional_info completo (itens, telefone, endereço e IP) para elevar score antifraude no MP
    const rawPhoneDigits = String(order.customer_whatsapp || "").replace(/\D/g, "");
    const phoneDigits =
      rawPhoneDigits.startsWith("55") && rawPhoneDigits.length >= 12
        ? rawPhoneDigits.slice(2)
        : rawPhoneDigits;
    const areaCode = phoneDigits.length >= 10 ? phoneDigits.slice(0, 2) : "";
    const localPhone = phoneDigits.length >= 10 ? phoneDigits.slice(2) : "";

    const addr = order.shipping_address || {};
    const isPickup = order.shipping_service_id === "pickup" || Boolean(addr.pickup);
    const cleanZip = String(order.shipping_cep || "").replace(/\D/g, "");
    const streetNumberNum = parseInt(String(addr.number || "").replace(/\D/g, ""), 10);

    const mpItems = Array.isArray(order.items)
      ? order.items.map((item, idx) => {
          const itemObj = {
            id: String(item.id || `item-${idx + 1}`),
            title: String(item.name || "Produto").slice(0, 250),
            description: String(item.short_desc || item.name || "Produto").slice(0, 250),
            category_id: "others",
            quantity: Math.max(1, parseInt(item.qty || 1, 10)),
            unit_price: roundMoney(item.price || 0)
          };
          if (typeof item.image_url === "string" && /^https?:\/\//i.test(item.image_url.trim())) {
            itemObj.picture_url = item.image_url.trim();
          }
          return itemObj;
        })
      : [];

    const clientIp = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "")
      .split(",")[0]
      .trim();

    const additionalInfo = {
      items: mpItems,
      payer: {
        first_name: firstName,
        last_name: lastName,
        ...(areaCode && localPhone
          ? { phone: { area_code: areaCode, number: localPhone } }
          : {}),
        ...(!isPickup && cleanZip.length === 8
          ? {
              address: {
                zip_code: cleanZip,
                street_name: String(addr.street || "").slice(0, 200),
                ...(Number.isFinite(streetNumberNum) ? { street_number: streetNumberNum } : {})
              }
            }
          : {})
      }
    };

    if (clientIp && /^[0-9a-fA-F.:]+$/.test(clientIp)) {
      additionalInfo.ip_address = clientIp;
    }

    if (isPickup) {
      additionalInfo.shipments = {
        local_pickup: true
      };
    } else if (cleanZip.length === 8) {
      const cityParts = String(addr.city || "").split("-").map((s) => s.trim());
      const ufKey = String(cityParts[1] || "").toUpperCase();
      const stateName = UF_TO_STATE[ufKey] || cityParts[1] || "";

      additionalInfo.shipments = {
        local_pickup: false,
        receiver_address: {
          zip_code: cleanZip,
          street_name: String(addr.street || "").slice(0, 200),
          ...(Number.isFinite(streetNumberNum) ? { street_number: streetNumberNum } : {}),
          ...(cityParts[0] ? { city_name: cityParts[0] } : {}),
          ...(stateName ? { state_name: stateName } : {})
        }
      };
    }

    const mpBody = {
      transaction_amount: amount,
      description: `Pedido ${cleanProtocol}`,
      payment_method_id: isPixOrder ? "pix" : requestedMethod,
      external_reference: cleanProtocol,
      additional_info: additionalInfo,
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
        mpBody.statement_descriptor = sanitizeStatementDescriptor(
          cleanEnv(process.env.MP_STATEMENT_DESCRIPTOR) || "CHERRY LOJA"
        );
      }

      // Chave determinística por token de cartão: retentativa de rede não duplica cobrança,
      // mas uma nova tentativa com outro cartão (novo token) funciona normalmente.
      idempotencyKey = `${cleanProtocol}-card-${String(formData.token).slice(0, 48)}`;
    }

    const mpHeaders = {
      Authorization: `Bearer ${mpAccessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": idempotencyKey
    };

    const cleanDeviceId = String(deviceId || "").trim().slice(0, 256);
    if (cleanDeviceId) {
      mpHeaders["X-meli-session-id"] = cleanDeviceId;
    }

    const mpResponse = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: mpHeaders,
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
