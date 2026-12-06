const { calculateShippingOptions } = require("./_lib/utils");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  try {
    const body = req.body || {};
    const destCep = String(
      body.cep || body.toCep || body.destinationCep || body.postal_code || body.zipCode || ""
    ).replace(/\D/g, "");

    if (destCep.length !== 8) {
      return res.status(400).json({
        fallback: true,
        options: [],
        error: "CEP de destino inválido (precisa ter 8 dígitos)."
      });
    }

    const rawItems = Array.isArray(body.items) && body.items.length > 0 ? body.items : [{}];
    const result = await calculateShippingOptions(destCep, rawItems);

    return res.status(200).json({
      fallback: result.fallback,
      options: result.options
    });
  } catch (err) {
    console.error("Erro interno calculate-shipping:", err);
    return res.status(500).json({
      fallback: true,
      options: [],
      error: "Não foi possível calcular o frete agora."
    });
  }
};
