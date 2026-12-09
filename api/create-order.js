const {
  getSupabaseConfig,
  buildSupabaseHeaders,
  getStoreSettings,
  roundMoney,
  isValidCpfOrCnpj,
  calculateShippingOptions,
  generateOrderProtocol
} = require("./_lib/utils");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  const { supabaseUrl, serviceKey } = getSupabaseConfig();
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: "Servidor de banco de dados não configurado." });
  }

  try {
    const body = req.body || {};

    const customer_name = String(body.customer_name || "").trim();
    const customer_cpf = String(body.customer_cpf || "").trim();
    const customer_whatsapp = String(body.customer_whatsapp || "").trim();
    const customer_email = String(body.customer_email || "").trim().toLowerCase();
    const shipping_cep = String(body.shipping_cep || "").replace(/\D/g, "");
    const payment_method = body.payment_method === "card" ? "card" : body.payment_method === "pix" ? "pix" : null;
    const shipping_service_id = String(body.shipping_service_id || "").trim();
    const isPickup = shipping_service_id === "pickup";

    const addr = body.shipping_address || {};
    const shipping_address = isPickup
      ? {
          pickup: true,
          street: "Retirada no Local",
          number: "-",
          comp: String(addr.comp || "").trim(),
          neighborhood: "-",
          city: "Retirada no Local"
        }
      : {
          street: String(addr.street || "").trim(),
          number: String(addr.number || "").trim(),
          comp: String(addr.comp || "").trim(),
          neighborhood: String(addr.neighborhood || "").trim(),
          city: String(addr.city || "").trim()
        };

    if (customer_name.length < 3) {
      return res.status(400).json({ error: "Informe seu nome completo." });
    }
    if (!isValidCpfOrCnpj(customer_cpf)) {
      return res.status(400).json({ error: "Informe um CPF válido." });
    }
    if (customer_whatsapp.replace(/\D/g, "").length < 10) {
      return res.status(400).json({ error: "Informe um WhatsApp válido com DDD." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer_email)) {
      return res.status(400).json({ error: "Informe um e-mail válido." });
    }
    if (!isPickup) {
      if (shipping_cep.length !== 8) {
        return res.status(400).json({ error: "Informe um CEP válido com 8 dígitos." });
      }
      if (!shipping_address.street || !shipping_address.number || !shipping_address.neighborhood || !shipping_address.city) {
        return res.status(400).json({ error: "Preencha todos os campos obrigatórios do endereço." });
      }
    }
    if (!payment_method) {
      return res.status(400).json({ error: "Forma de pagamento inválida." });
    }
    if (!shipping_service_id) {
      return res.status(400).json({ error: "Escolha retirada no local ou calcule o frete antes de finalizar." });
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: "Sua sacola está vazia." });
    }

    // Agrega quantidades por ID de produto e valida formato do ID (previne injeção no filtro PostgREST)
    const qtyById = new Map();
    for (const item of rawItems) {
      const id = String(item?.id || "").trim();
      const qty = parseInt(item?.qty, 10);
      if (!id || !/^[a-zA-Z0-9_-]+$/.test(id) || !Number.isInteger(qty) || qty <= 0 || qty > 99) {
        return res.status(400).json({ error: "Item inválido na sacola." });
      }
      qtyById.set(id, (qtyById.get(id) || 0) + qty);
    }

    const idsList = Array.from(qtyById.keys());
    const prodRes = await fetch(
      `${supabaseUrl}/rest/v1/products?id=in.(${idsList.join(",")})&active=eq.true&select=id,name,short_desc,image_url,price,stock,weight_kg,width_cm,height_cm,length_cm`,
      {
        method: "GET",
        headers: buildSupabaseHeaders(serviceKey, false)
      }
    );

    if (!prodRes.ok) {
      console.error("Erro ao consultar produtos no create-order:", prodRes.status, await prodRes.text());
      return res.status(500).json({ error: "Não foi possível validar os produtos no servidor." });
    }

    const dbProducts = await prodRes.json();
    const productMap = new Map((dbProducts || []).map((p) => [String(p.id), p]));

    const verifiedItems = [];
    for (const [id, qty] of qtyById.entries()) {
      const prod = productMap.get(id);
      if (!prod) {
        return res.status(400).json({ error: "Um ou mais produtos da sacola não estão mais disponíveis." });
      }

      const availableStock = Number(prod.stock || 0);
      if (availableStock < qty) {
        const msg =
          availableStock <= 0
            ? `O produto "${prod.name}" está esgotado.`
            : `Estoque insuficiente para "${prod.name}" (disponível: ${availableStock} un.).`;
        return res.status(400).json({ error: msg });
      }

      verifiedItems.push({
        id: prod.id,
        name: prod.name,
        short_desc: prod.short_desc || "",
        image_url: prod.image_url || null,
        price: roundMoney(prod.price),
        weight_kg: Number(prod.weight_kg || 0.25),
        width_cm: Number(prod.width_cm || 15),
        height_cm: Number(prod.height_cm || 8),
        length_cm: Number(prod.length_cm || 20),
        qty
      });
    }

    const storeSettings = await getStoreSettings();
    let selectedShipping = null;

    if (isPickup) {
      if (!storeSettings.pickup_enabled) {
        return res.status(400).json({
          error: "A opção de retirada no local não está disponível no momento. Informe seu CEP para calcular o frete."
        });
      }
      selectedShipping = {
        id: "pickup",
        name: storeSettings.pickup_label || "Retirada no Local / A Combinar",
        price: 0
      };
    } else {
      const shippingCalc = await calculateShippingOptions(shipping_cep, verifiedItems);
      selectedShipping = (shippingCalc.options || []).find(
        (opt) => String(opt.id) === shipping_service_id
      );

      if (!selectedShipping) {
        return res.status(400).json({
          error: "Opção de frete inválida ou desatualizada para este CEP/carrinho. Recalcule o frete."
        });
      }
    }

    const subtotal = roundMoney(verifiedItems.reduce((sum, item) => sum + item.price * item.qty, 0));
    const pixDiscountPercent = Number(storeSettings.pix_discount_percent || 0);
    const discount =
      payment_method === "pix" && pixDiscountPercent > 0
        ? roundMoney(subtotal * (pixDiscountPercent / 100))
        : 0;
    const shipping_cost = roundMoney(selectedShipping.price);
    const total = roundMoney(Math.max(0, subtotal - discount + shipping_cost));

    if (total <= 0) {
      return res.status(400).json({ error: "Valor total do pedido inválido." });
    }

    const protocol = generateOrderProtocol();
    const formattedCep = isPickup ? "Retirada" : `${shipping_cep.slice(0, 5)}-${shipping_cep.slice(5)}`;

    const orderPayload = {
      protocol,
      customer_name,
      customer_cpf,
      customer_whatsapp,
      customer_email,
      shipping_cep: formattedCep,
      shipping_address,
      shipping_method: selectedShipping.name,
      shipping_service_id: String(selectedShipping.id),
      shipping_cost,
      payment_method,
      subtotal,
      discount,
      total,
      items: verifiedItems,
      status: "Aguardando Pagamento"
    };

    const insertRes = await fetch(`${supabaseUrl}/rest/v1/orders`, {
      method: "POST",
      headers: buildSupabaseHeaders(serviceKey, true),
      body: JSON.stringify([orderPayload])
    });

    const insertText = await insertRes.text();
    let insertedRows = null;
    try {
      insertedRows = insertText ? JSON.parse(insertText) : null;
    } catch (_) {}

    if (!insertRes.ok) {
      console.error("Erro ao gravar pedido no Supabase:", insertRes.status, insertText);
      return res.status(500).json({ error: "Não foi possível registrar o pedido. Tente novamente." });
    }

    const savedOrder = Array.isArray(insertedRows) && insertedRows[0] ? insertedRows[0] : orderPayload;

    return res.status(201).json({
      protocol,
      order: {
        protocol: savedOrder.protocol,
        customer_name: savedOrder.customer_name,
        customer_cpf: savedOrder.customer_cpf,
        customer_email: savedOrder.customer_email,
        payment_method: savedOrder.payment_method,
        shipping_method: savedOrder.shipping_method,
        shipping_cost: savedOrder.shipping_cost,
        subtotal: savedOrder.subtotal,
        discount: savedOrder.discount,
        total: savedOrder.total,
        items: savedOrder.items
      }
    });
  } catch (err) {
    console.error("Erro interno em create-order:", err);
    return res.status(500).json({ error: "Erro interno ao iniciar pedido." });
  }
};

