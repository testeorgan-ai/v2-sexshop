const crypto = require("crypto");

const DEFAULT_STORE_SETTINGS = {
  pix_discount_percent: 5,
  max_installments: 3,
  pickup_enabled: true,
  pickup_label: "Retirada no Local / A Combinar"
};

function sanitizeStoreSettings(row) {
  const rawPix = Number(row?.pix_discount_percent);
  const pix_discount_percent = Number.isFinite(rawPix)
    ? Math.min(50, Math.max(0, Math.round(rawPix * 100) / 100))
    : DEFAULT_STORE_SETTINGS.pix_discount_percent;

  const rawInst = parseInt(row?.max_installments, 10);
  const max_installments = Number.isInteger(rawInst)
    ? Math.min(12, Math.max(1, rawInst))
    : DEFAULT_STORE_SETTINGS.max_installments;

  const pickup_enabled =
    typeof row?.pickup_enabled === "boolean"
      ? row.pickup_enabled
      : DEFAULT_STORE_SETTINGS.pickup_enabled;

  const rawLabel = String(row?.pickup_label || "").trim().slice(0, 80);
  const pickup_label = rawLabel || DEFAULT_STORE_SETTINGS.pickup_label;

  return { pix_discount_percent, max_installments, pickup_enabled, pickup_label };
}

async function getStoreSettings() {
  const { supabaseUrl, serviceKey } = getSupabaseConfig();
  if (!supabaseUrl || !serviceKey) {
    return { ...DEFAULT_STORE_SETTINGS };
  }

  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/store_settings?id=eq.1&select=*&limit=1`,
      {
        method: "GET",
        headers: buildSupabaseHeaders(serviceKey, false)
      }
    );

    if (!res.ok) {
      return { ...DEFAULT_STORE_SETTINGS };
    }

    const rows = await res.json();
    const row = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    if (!row) return { ...DEFAULT_STORE_SETTINGS };
    return sanitizeStoreSettings(row);
  } catch (err) {
    console.warn("Falha ao ler store_settings (usando padrão):", err.message);
    return { ...DEFAULT_STORE_SETTINGS };
  }
}

function cleanEnv(val) {
  return String(val || "")
    .trim()
    .replace(/^["']|["']$/g, "");
}

function getCleanMpToken() {
  return cleanEnv(process.env.MP_ACCESS_TOKEN)
    .replace(/^Bearer\s+/i, "")
    .trim();
}

function getSupabaseConfig() {
  return {
    supabaseUrl: cleanEnv(process.env.SUPABASE_URL).replace(/\/+$/, ""),
    serviceKey: cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY)
  };
}

function buildSupabaseHeaders(serviceKey, preferRepresentation = true) {
  const headers = {
    apikey: serviceKey,
    "Content-Type": "application/json"
  };
  if (preferRepresentation) {
    headers.Prefer = "return=representation";
  }
  if (serviceKey.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return headers;
}

const brlFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL"
});

function formatBRL(value) {
  const num = Number(value);
  return brlFormatter.format(Number.isFinite(num) ? num : 0);
}

function isSafeImageUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function getSafeBaseUrl(req) {
  const configured = cleanEnv(process.env.SITE_URL || process.env.PUBLIC_URL);
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }

  const vercelProd = cleanEnv(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  if (vercelProd) {
    return `https://${vercelProd.replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;
  }

  const vercelUrl = cleanEnv(process.env.VERCEL_URL);
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;
  }

  const rawHost = String(req?.headers?.["x-forwarded-host"] || req?.headers?.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase();

  if (
    rawHost &&
    /^[a-z0-9.-]+(?::\d+)?$/.test(rawHost) &&
    (rawHost.endsWith(".vercel.app") ||
      rawHost.includes("cherry") ||
      rawHost.startsWith("localhost") ||
      rawHost.startsWith("127.0.0.1"))
  ) {
    const proto = rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1") ? "http" : "https";
    return `${proto}://${rawHost}`;
  }

  return "https://cherrysexshop.com.br";
}

function getPublicOrigin(req) {
  const configured = cleanEnv(process.env.SITE_URL || process.env.PUBLIC_URL);
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }

  const rawHost = String(req?.headers?.["x-forwarded-host"] || req?.headers?.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase();

  if (
    rawHost &&
    /^[a-z0-9.-]+(?::\d+)?$/.test(rawHost) &&
    (rawHost.endsWith(".vercel.app") ||
      rawHost.includes("cherry") ||
      rawHost.startsWith("localhost") ||
      rawHost.startsWith("127.0.0.1"))
  ) {
    const proto =
      rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1") ? "http" : "https";
    return `${proto}://${rawHost}`;
  }

  return getSafeBaseUrl(req);
}

function isValidCPF(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(digits[i]) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(digits[i]) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(digits[10]);
}

function isValidCNPJ(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;

  const calc = (base, weights) => {
    const sum = base.split("").reduce((acc, num, idx) => acc + Number(num) * weights[idx], 0);
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };

  const d1 = calc(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  if (d1 !== Number(digits[12])) return false;

  const d2 = calc(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d2 === Number(digits[13]);
}

function isValidCpfOrCnpj(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 11) return isValidCPF(digits);
  if (digits.length === 14) return isValidCNPJ(digits);
  return false;
}

function formatDeliveryDays(days) {
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return "Consulte prazo";
  return n === 1 ? "1 dia útil" : `${n} dias úteis`;
}

async function fetchViaCepUf(destCep) {
  try {
    const res = await fetch(`https://viacep.com.br/ws/${destCep}/json/`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || data.erro) return null;
    return data;
  } catch (_) {
    return null;
  }
}

function buildFallbackShippingOptions(uf) {
  const isSP = String(uf || "").toUpperCase() === "SP";
  return [
    {
      id: "pac",
      name: "Correios PAC Discreto",
      company: "Correios",
      service: "PAC Discreto",
      price: isSP ? 16.9 : 24.9,
      days: isSP ? "3 a 5 dias úteis" : "6 a 9 dias úteis",
      days_label: isSP ? "3 a 5 dias úteis" : "6 a 9 dias úteis",
      delivery_time: isSP ? 5 : 9
    },
    {
      id: "sedex",
      name: "Correios SEDEX Expresso",
      company: "Correios",
      service: "SEDEX Expresso",
      price: isSP ? 24.5 : 39.9,
      days: isSP ? "1 a 2 dias úteis" : "2 a 4 dias úteis",
      days_label: isSP ? "1 a 2 dias úteis" : "2 a 4 dias úteis",
      delivery_time: isSP ? 2 : 4
    }
  ];
}

async function calculateShippingOptions(destCep, rawItems) {
  const cleanCep = String(destCep || "").replace(/\D/g, "");
  if (cleanCep.length !== 8) {
    return {
      ok: false,
      fallback: true,
      options: [],
      error: "CEP de destino inválido (precisa ter 8 dígitos)."
    };
  }

  const token = cleanEnv(process.env.MELHOR_ENVIO_TOKEN)
    .replace(/^Bearer\s+/i, "")
    .trim();
  const originCep = cleanEnv(process.env.MELHOR_ENVIO_ORIGIN_CEP).replace(/\D/g, "");
  const isSandbox = cleanEnv(process.env.MELHOR_ENVIO_SANDBOX).toLowerCase() === "true";
  const userAgent =
    cleanEnv(process.env.MELHOR_ENVIO_USER_AGENT) ||
    "CherrySexShop (contato@cherrysexshop.com.br)";

  if (token && originCep.length === 8) {
    try {
      const itemsList = Array.isArray(rawItems) && rawItems.length > 0 ? rawItems : [{}];
      const products = itemsList.map((item, idx) => ({
        id: String(item.id || `item-${idx + 1}`),
        width: Math.max(11, Math.round(Number(item.width_cm || item.width || 15))),
        height: Math.max(2, Math.round(Number(item.height_cm || item.height || 8))),
        length: Math.max(16, Math.round(Number(item.length_cm || item.length || 20))),
        weight: Math.max(0.05, Number(item.weight_kg || item.weight || 0.25)),
        insurance_value: Math.max(1, Number(item.price || 50)),
        quantity: Math.max(1, parseInt(item.qty || item.quantity || 1, 10))
      }));

      const endpoint = isSandbox
        ? "https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate"
        : "https://melhorenvio.com.br/api/v2/me/shipment/calculate";

      const meResponse = await fetch(endpoint, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "User-Agent": userAgent
        },
        body: JSON.stringify({
          from: { postal_code: originCep },
          to: { postal_code: cleanCep },
          products,
          options: {
            receipt: false,
            own_hand: false
          }
        })
      });

      const responseText = await meResponse.text();
      let data = null;
      try {
        data = responseText ? JSON.parse(responseText) : null;
      } catch (_) {
        data = null;
      }

      if (meResponse.ok && Array.isArray(data)) {
        const options = data
          .filter((s) => !s.error && Number(s.custom_price || s.price) > 0)
          .map((s) => {
            const companyName = s.company?.name || "";
            const serviceName = s.name || "";
            const price = roundMoney(Number(s.custom_price || s.price));
            const daysNum = Number(s.custom_delivery_time || s.delivery_time || 0);
            const daysLabel = formatDeliveryDays(daysNum);

            return {
              id: String(s.id),
              name: companyName ? `${companyName} - ${serviceName}` : serviceName,
              company: companyName,
              service: serviceName,
              price,
              days: daysLabel,
              days_label: daysLabel,
              delivery_time: daysNum
            };
          })
          .sort((a, b) => a.price - b.price);

        if (options.length > 0) {
          return {
            ok: true,
            fallback: false,
            options
          };
        }
      } else {
        console.error("Erro Melhor Envio:", meResponse.status, responseText.slice(0, 400));
      }
    } catch (err) {
      console.error("Falha de rede Melhor Envio:", err);
    }
  } else {
    console.warn("Melhor Envio não configurado completamente; utilizando tabela fallback.");
  }

  const viaCep = await fetchViaCepUf(cleanCep);
  const fallbackOptions = buildFallbackShippingOptions(viaCep?.uf);

  return {
    ok: true,
    fallback: true,
    options: fallbackOptions
  };
}

async function sendNtfyPaidPush(order, adminUrl) {
  const topic = cleanEnv(process.env.NTFY_TOPIC);
  if (!topic || !order) return;

  const ntfyServer = cleanEnv(process.env.NTFY_SERVER) || "https://ntfy.sh";
  const itemsSummary = (order.items || [])
    .map((i) => `${Number(i.qty || 1)}x ${i.name}`)
    .join(", ");
  const city = order.shipping_address?.city || "";

  const message = [
    `Cliente: ${order.customer_name || "Cliente"}`,
    `Total: ${formatBRL(order.total)} (${String(order.payment_method || "").toUpperCase()})`,
    itemsSummary ? `Itens: ${itemsSummary}` : "",
    city ? `Destino: ${city}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const res = await fetch(ntfyServer, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic,
        title: `Novo Pedido Pago! ${order.protocol}`,
        message,
        priority: 4,
        tags: ["moneybag", "package"],
        click: adminUrl
      })
    });
    if (!res.ok) {
      console.error("Erro ntfy:", res.status, await res.text());
    }
  } catch (err) {
    console.error("Falha de rede ntfy:", err);
  }
}

async function getOrderByProtocol(protocol) {
  const { supabaseUrl, serviceKey } = getSupabaseConfig();
  if (!supabaseUrl || !serviceKey || !protocol) {
    return { ok: false, order: null, error: "Configuração do Supabase ausente ou protocolo inválido." };
  }

  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/orders?protocol=eq.${encodeURIComponent(protocol)}&limit=1`,
      {
        method: "GET",
        headers: buildSupabaseHeaders(serviceKey, false)
      }
    );

    if (!res.ok) {
      const txt = await res.text();
      console.error("Erro Supabase GET order:", res.status, txt);
      return { ok: false, order: null, error: "Erro ao consultar pedido no servidor." };
    }

    const rows = await res.json();
    const order = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    return { ok: true, order, error: null };
  } catch (err) {
    console.error("Falha de rede Supabase GET order:", err);
    return { ok: false, order: null, error: "Erro de conexão ao consultar pedido." };
  }
}

async function updatePendingOrderPaymentId(protocol, paymentId) {
  const { supabaseUrl, serviceKey } = getSupabaseConfig();
  if (!supabaseUrl || !serviceKey || !protocol || !paymentId) {
    return { ok: false, error: "Parâmetros ausentes para atualizar pedido." };
  }

  try {
    const filter = `protocol=eq.${encodeURIComponent(protocol)}&status=eq.${encodeURIComponent(
      "Aguardando Pagamento"
    )}`;
    const res = await fetch(`${supabaseUrl}/rest/v1/orders?${filter}`, {
      method: "PATCH",
      headers: buildSupabaseHeaders(serviceKey, true),
      body: JSON.stringify({
        mp_payment_id: String(paymentId)
      })
    });

    if (!res.ok) {
      const txt = await res.text();
      console.error("Erro Supabase PATCH pending payment:", res.status, txt);
      return { ok: false, error: "Erro ao registrar ID do pagamento no pedido." };
    }

    return { ok: true, error: null };
  } catch (err) {
    console.error("Falha de rede Supabase PATCH pending:", err);
    return { ok: false, error: "Erro de conexão ao atualizar pedido." };
  }
}

async function decrementOrderProductsStock(items) {
  const { supabaseUrl, serviceKey } = getSupabaseConfig();
  if (!supabaseUrl || !serviceKey || !Array.isArray(items) || items.length === 0) return;

  for (const item of items) {
    const prodId = String(item.id || "").trim();
    const qty = Math.max(0, parseInt(item.qty || 0, 10));
    if (!prodId || !/^[a-zA-Z0-9_-]+$/.test(prodId) || qty <= 0) continue;

    try {
      const getRes = await fetch(
        `${supabaseUrl}/rest/v1/products?id=eq.${encodeURIComponent(prodId)}&select=id,stock&limit=1`,
        {
          method: "GET",
          headers: buildSupabaseHeaders(serviceKey, false)
        }
      );

      if (!getRes.ok) continue;
      const rows = await getRes.json();
      const product = Array.isArray(rows) ? rows[0] : null;
      if (!product) continue;

      const currentStock = Number(product.stock || 0);
      const nextStock = Math.max(0, currentStock - qty);

      const patchRes = await fetch(
        `${supabaseUrl}/rest/v1/products?id=eq.${encodeURIComponent(prodId)}`,
        {
          method: "PATCH",
          headers: buildSupabaseHeaders(serviceKey, false),
          body: JSON.stringify({ stock: nextStock })
        }
      );

      if (!patchRes.ok) {
        console.error("Falha ao baixar estoque do produto:", prodId, patchRes.status);
      }
    } catch (err) {
      console.error("Erro ao decrementar estoque:", prodId, err);
    }
  }
}

async function markOrderAsPaidAndDecrementStock(paymentData, adminUrl) {
  const { supabaseUrl, serviceKey } = getSupabaseConfig();
  if (!supabaseUrl || !serviceKey) {
    return {
      ok: false,
      newlyPaid: false,
      order: null,
      error: "Variáveis do Supabase ausentes no servidor."
    };
  }

  const externalRef = String(paymentData?.external_reference || "").trim();
  if (!externalRef) {
    return {
      ok: false,
      newlyPaid: false,
      order: null,
      error: "Pagamento sem referência de protocolo."
    };
  }

  const existing = await getOrderByProtocol(externalRef);
  if (!existing.ok) {
    return { ok: false, newlyPaid: false, order: null, error: existing.error };
  }
  if (!existing.order) {
    return { ok: false, newlyPaid: false, order: null, error: "Pedido não encontrado." };
  }

  // Valida se o valor efetivamente pago no Mercado Pago corresponde ao total do pedido
  const paidAmount = roundMoney(paymentData.transaction_amount);
  const expectedAmount = roundMoney(existing.order.total);
  if (Math.abs(paidAmount - expectedAmount) > 0.05) {
    console.error(
      `Divergência de valor no pagamento ${paymentData.id} (${externalRef}): pago=${paidAmount}, esperado=${expectedAmount}`
    );
    return {
      ok: false,
      newlyPaid: false,
      order: null,
      error: "Valor pago diverge do total registrado para o pedido."
    };
  }

  // Transição atômica: só altera pedidos que ainda estão em "Aguardando Pagamento"
  // Impede regressão de status (ex: Enviado -> Pago) e evita dupla baixa de estoque / push duplicado
  try {
    const filter = `protocol=eq.${encodeURIComponent(externalRef)}&status=eq.${encodeURIComponent(
      "Aguardando Pagamento"
    )}`;
    const response = await fetch(`${supabaseUrl}/rest/v1/orders?${filter}`, {
      method: "PATCH",
      headers: buildSupabaseHeaders(serviceKey, true),
      body: JSON.stringify({
        status: "Pago",
        mp_payment_id: String(paymentData.id)
      })
    });

    const text = await response.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch (_) {}

    if (!response.ok) {
      const msg = parsed?.message || parsed?.hint || text || `HTTP ${response.status}`;
      console.error("Erro Supabase PATCH paid:", response.status, msg);
      return { ok: false, newlyPaid: false, order: null, error: "Falha ao atualizar status do pedido." };
    }

    const updatedOrder = Array.isArray(parsed) && parsed.length > 0 ? parsed[0] : null;
    const newlyPaid = Boolean(updatedOrder);

    if (newlyPaid) {
      await decrementOrderProductsStock(updatedOrder.items);
      await sendNtfyPaidPush(updatedOrder, adminUrl);
    }

    return {
      ok: true,
      newlyPaid,
      order: updatedOrder || existing.order,
      error: null
    };
  } catch (err) {
    console.error("Falha de rede Supabase PATCH paid:", err);
    return { ok: false, newlyPaid: false, order: null, error: "Erro de conexão ao confirmar pedido." };
  }
}

function verifyMpWebhookSignature(req, paymentId) {
  const secret = cleanEnv(process.env.MP_WEBHOOK_SECRET);
  if (!secret) {
    return { verified: true, enforced: false };
  }

  const xSignature = String(req.headers?.["x-signature"] || "");
  const xRequestId = String(req.headers?.["x-request-id"] || "");

  if (!xSignature) {
    return { verified: false, enforced: true, reason: "Header x-signature ausente." };
  }

  let ts = "";
  let v1 = "";
  for (const part of xSignature.split(",")) {
    const [k, v] = part.split("=").map((s) => String(s || "").trim());
    if (k === "ts") ts = v;
    if (k === "v1") v1 = v;
  }

  if (!ts || !v1) {
    return { verified: false, enforced: true, reason: "Header x-signature malformado." };
  }

  const manifestParts = [];
  if (paymentId) manifestParts.push(`id:${String(paymentId).toLowerCase()}`);
  if (xRequestId) manifestParts.push(`request-id:${xRequestId}`);
  if (ts) manifestParts.push(`ts:${ts}`);
  const manifest = `${manifestParts.join(";")};`;

  const expected = crypto.createHmac("sha256", secret).update(manifest).digest("hex");

  try {
    const a = Buffer.from(v1, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length) {
      return { verified: false, enforced: true, reason: "Assinatura inválida." };
    }
    const ok = crypto.timingSafeEqual(a, b);
    return { verified: ok, enforced: true, reason: ok ? null : "Assinatura divergente." };
  } catch (_) {
    return { verified: false, enforced: true, reason: "Formato de assinatura inválido." };
  }
}

function generateOrderProtocol() {
  return `#CHERRY-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

module.exports = {
  getStoreSettings,
  cleanEnv,
  getCleanMpToken,
  getSupabaseConfig,
  buildSupabaseHeaders,
  formatBRL,
  isSafeImageUrl,
  roundMoney,
  getSafeBaseUrl,
  getPublicOrigin,
  isValidCpfOrCnpj,
  calculateShippingOptions,
  getOrderByProtocol,
  updatePendingOrderPaymentId,
  markOrderAsPaidAndDecrementStock,
  verifyMpWebhookSignature,
  generateOrderProtocol
};

