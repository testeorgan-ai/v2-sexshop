const {
  cleanEnv,
  getSupabaseConfig,
  buildSupabaseHeaders,
  getPublicOrigin
} = require("./_lib/utils");

const FALLBACK_SUPABASE_URL = "https://hnkguydlsqysggoaocpk.supabase.co";
const FALLBACK_SUPABASE_ANON_KEY = "sb_publishable_V94xqFUcz7esKCqlKGSKbQ_bNUSkb-j";

function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatIsoDate(rawDate) {
  if (!rawDate) return null;
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  const origin = getPublicOrigin(req);
  const { supabaseUrl, serviceKey } = getSupabaseConfig();
  const resolvedUrl = supabaseUrl || FALLBACK_SUPABASE_URL;
  const resolvedKey =
    serviceKey || cleanEnv(process.env.SUPABASE_ANON_KEY) || FALLBACK_SUPABASE_ANON_KEY;

  let products = [];
  try {
    const prodRes = await fetch(
      `${resolvedUrl}/rest/v1/products?active=eq.true&select=id,created_at&order=created_at.desc`,
      {
        method: "GET",
        headers: buildSupabaseHeaders(resolvedKey, false)
      }
    );
    if (prodRes.ok) {
      const rows = await prodRes.json();
      if (Array.isArray(rows)) {
        products = rows;
      }
    }
  } catch (err) {
    console.warn("Sitemap falhou ao consultar produtos:", err.message);
  }

  const urls = [
    `  <url>\n    <loc>${escapeXml(`${origin}/`)}</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`
  ];

  for (const prod of products) {
    const id = String(prod?.id || "").trim();
    if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) continue;

    const loc = escapeXml(`${origin}/p/${encodeURIComponent(id)}`);
    const lastmod = formatIsoDate(prod.created_at);
    const lastmodTag = lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : "";

    urls.push(
      `  <url>\n    <loc>${loc}</loc>${lastmodTag}\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
    );
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");

  if (req.method === "HEAD") {
    return res.status(200).end();
  }
  return res.status(200).send(xml);
};
