const fs = require("fs");
const path = require("path");
const {
  cleanEnv,
  getSupabaseConfig,
  buildSupabaseHeaders,
  getStoreSettings,
  getPublicOrigin,
  formatBRL,
  isSafeImageUrl
} = require("./_lib/utils");

const FALLBACK_SUPABASE_URL = "https://hnkguydlsqysggoaocpk.supabase.co";
const FALLBACK_SUPABASE_ANON_KEY = "sb_publishable_V94xqFUcz7esKCqlKGSKbQ_bNUSkb-j";

let cachedBaseHtml = null;

function getBaseHtml() {
  if (cachedBaseHtml) return cachedBaseHtml;

  const candidates = [
    path.join(__dirname, "..", "index.html"),
    path.join(process.cwd(), "index.html")
  ];

  let rawHtml = "";
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      rawHtml = fs.readFileSync(filePath, "utf8");
      break;
    }
  }

  if (!rawHtml) {
    throw new Error("Template index.html não encontrado.");
  }

  cachedBaseHtml = rawHtml.replace(
    /\b(href|src)="(assets\/|css\/|js\/|admin\.html)/g,
    '$1="/$2'
  );
  return cachedBaseHtml;
}

function escapeAttr(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function fetchPublicSettings(resolvedUrl, resolvedKey, hasServiceKey) {
  if (hasServiceKey) {
    return getStoreSettings();
  }

  try {
    const res = await fetch(
      `${resolvedUrl}/rest/v1/store_settings?id=eq.1&select=pix_discount_percent,max_installments&limit=1`,
      {
        method: "GET",
        headers: buildSupabaseHeaders(resolvedKey, false)
      }
    );
    if (res.ok) {
      const rows = await res.json();
      const row = Array.isArray(rows) ? rows[0] : null;
      if (row) {
        const rawPix = Number(row.pix_discount_percent);
        const rawInst = parseInt(row.max_installments, 10);
        return {
          pix_discount_percent: Number.isFinite(rawPix) ? Math.min(50, Math.max(0, rawPix)) : 5,
          max_installments: Number.isInteger(rawInst) ? Math.min(12, Math.max(1, rawInst)) : 3
        };
      }
    }
  } catch (_) {}

  return { pix_discount_percent: 5, max_installments: 3 };
}

function sendNotFoundHtml(req, res, baseHtml, cacheHeader) {
  const html = baseHtml.replace(
    "</head>",
    '  <meta name="robots" content="noindex" />\n</head>'
  );
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (cacheHeader) {
    res.setHeader("Cache-Control", cacheHeader);
  }
  if (req.method === "HEAD") {
    return res.status(404).end();
  }
  return res.status(404).send(html);
}

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  let html;
  try {
    html = getBaseHtml();
  } catch (err) {
    console.error("Erro ao carregar index.html para prévia de produto:", err);
    return res.status(500).send("Erro interno ao carregar página.");
  }

  const rawId = String(req.query?.id || "").trim();
  if (!rawId || !/^[a-zA-Z0-9_-]+$/.test(rawId)) {
    return sendNotFoundHtml(req, res, html, null);
  }

  const origin = getPublicOrigin(req);
  const { supabaseUrl, serviceKey } = getSupabaseConfig();
  const resolvedUrl = supabaseUrl || FALLBACK_SUPABASE_URL;
  const resolvedKey =
    serviceKey || cleanEnv(process.env.SUPABASE_ANON_KEY) || FALLBACK_SUPABASE_ANON_KEY;

  let product = null;
  const [prodResult, settings] = await Promise.all([
    fetch(
      `${resolvedUrl}/rest/v1/products?id=eq.${encodeURIComponent(rawId)}&active=eq.true&select=id,name,category,short_desc,full_desc,price,stock,image_url&limit=1`,
      {
        method: "GET",
        headers: buildSupabaseHeaders(resolvedKey, false)
      }
    )
      .then(async (r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetchPublicSettings(resolvedUrl, resolvedKey, Boolean(serviceKey))
  ]);

  if (Array.isArray(prodResult) && prodResult.length > 0) {
    product = prodResult[0];
  }

  if (!product) {
    return sendNotFoundHtml(req, res, html, "public, s-maxage=15, stale-while-revalidate=60");
  }

  const productUrl = `${origin}/p/${encodeURIComponent(String(product.id))}`;
  const hasCustomImage = isSafeImageUrl(product.image_url);
  const imageUrl = hasCustomImage
    ? product.image_url.trim()
    : `${origin}/assets/img/android-chrome-512x512.png`;

  const basePrice = Number(product.price || 0);
  const pixPct = Number(settings?.pix_discount_percent || 0);
  const pixPrice = basePrice * (1 - pixPct / 100);
  const inStock = Number(product.stock || 0) > 0;
  const priceCallout =
    pixPct > 0 ? `${formatBRL(pixPrice)} no Pix` : formatBRL(basePrice);

  const pageTitle = `${product.name} | Cherry Sex Shop`;
  const socialTitle = `${product.name} — ${priceCallout}`;
  const summaryText = String(
    product.short_desc ||
      product.full_desc ||
      "Envio 100% discreto em embalagem neutra."
  )
    .replace(/\s+/g, " ")
    .trim();
  const metaDesc = `${priceCallout} • ${summaryText}`.slice(0, 200);

  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: summaryText,
    image: [imageUrl],
    sku: String(product.id),
    category: product.category,
    brand: { "@type": "Brand", name: "Cherry Sex Shop" },
    offers: {
      "@type": "Offer",
      url: productUrl,
      priceCurrency: "BRL",
      price: basePrice.toFixed(2),
      availability: inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition"
    }
  }).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

  const seoHead = [
    `  <title>${escapeAttr(pageTitle)}</title>`,
    `  <link rel="canonical" href="${escapeAttr(productUrl)}" />`,
    `  <meta property="og:type" content="product" />`,
    `  <meta property="og:site_name" content="Cherry Sex Shop" />`,
    `  <meta property="og:locale" content="pt_BR" />`,
    `  <meta property="og:title" content="${escapeAttr(socialTitle)}" />`,
    `  <meta property="og:description" content="${escapeAttr(metaDesc)}" />`,
    `  <meta property="og:image" content="${escapeAttr(imageUrl)}" />`,
    `  <meta property="og:url" content="${escapeAttr(productUrl)}" />`,
    `  <meta property="product:price:amount" content="${basePrice.toFixed(2)}" />`,
    `  <meta property="product:price:currency" content="BRL" />`,
    `  <meta name="twitter:card" content="summary_large_image" />`,
    `  <meta name="twitter:title" content="${escapeAttr(socialTitle)}" />`,
    `  <meta name="twitter:description" content="${escapeAttr(metaDesc)}" />`,
    `  <meta name="twitter:image" content="${escapeAttr(imageUrl)}" />`,
    `  <meta name="description" content="${escapeAttr(metaDesc)}" />`,
    `  <script id="productJsonLd" type="application/ld+json">${jsonLd}</script>`
  ].join("\n");

  const strippedHtml = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, "")
    .replace(/<meta\s+(?:property="(?:og|product):[^"]+"|name="(?:description|twitter:[^"]+)")[^>]*>\s*/gi, "");

  const viewportTag = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';
  const finalHtml = strippedHtml.includes(viewportTag)
    ? strippedHtml.replace(viewportTag, `${viewportTag}\n${seoHead}`)
    : strippedHtml.replace("</head>", `${seoHead}\n</head>`);

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");

  if (req.method === "HEAD") {
    return res.status(200).end();
  }
  return res.status(200).send(finalHtml);
};
