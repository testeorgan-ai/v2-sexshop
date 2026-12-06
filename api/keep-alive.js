const { getSupabaseConfig, buildSupabaseHeaders } = require("./_lib/utils");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Método não permitido." });
  }

  const { supabaseUrl, serviceKey } = getSupabaseConfig();

  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({
      ok: false,
      error: "Configuração do Supabase ausente no servidor."
    });
  }

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/products?select=id&limit=1`, {
      method: "GET",
      headers: buildSupabaseHeaders(serviceKey, false)
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Keep-alive falhou no Supabase:", response.status, errorText);
      return res.status(502).json({
        ok: false,
        error: `Supabase retornou HTTP ${response.status}`
      });
    }

    return res.status(200).json({
      ok: true,
      status: "Supabase ativo",
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error("Erro no keep-alive:", err);
    return res.status(500).json({
      ok: false,
      error: "Falha de conexão ao consultar o Supabase."
    });
  }
};
