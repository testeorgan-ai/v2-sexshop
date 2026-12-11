let PRODUCTS = [];
let STORE_SETTINGS = {
  pix_discount_percent: 5,
  max_installments: 3,
  pickup_enabled: true,
  pickup_label: "Retirada no Local / A Combinar"
};
let paymentBrickController = null;
let pixPollingInterval = null;
let lastShippingCep = "";

let state = {
  category: "Todos",
  search: "",
  sort: "featured",
  cart: (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("cherry_cart") || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  })(),
  deliveryMode: "shipping",
  shipping: null,
  cepData: null,
  paymentMethod: "pix"
};

const formatBRL = (value) =>
  Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function formatPercent(value) {
  const num = Number(value || 0);
  return Number.isInteger(num)
    ? String(num)
    : num.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeImageUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

function formatDaysLabel(days) {
  if (typeof days === "number" && Number.isFinite(days) && days > 0) {
    return days === 1 ? "1 dia útil" : `${days} dias úteis`;
  }
  const str = String(days || "").trim();
  if (!str) return "Consulte prazo";
  if (/^\d+$/.test(str)) {
    const n = Number(str);
    return n === 1 ? "1 dia útil" : `${n} dias úteis`;
  }
  return str;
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

function maskCPF(value) {
  const d = String(value || "").replace(/\D/g, "").slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function maskPhone(value) {
  const d = String(value || "").replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function maskCEP(value) {
  const d = String(value || "").replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

const getCategorySVG = (category) => {
  const stroke = "#FF1E8A";
  if (category === "Cosméticos") {
    return `<svg width="74" height="74" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.5">
      <path d="M10 2h4v3h-4z"/><path d="M8 5h8l1 3v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V8l1-3z"/>
      <path d="M12 11c1.5 1.8 2.5 2.9 2.5 4.2a2.5 2.5 0 0 1-5 0c0-1.3 1-2.4 2.5-4.2z" fill="rgba(217,4,41,0.35)"/>
    </svg>`;
  }
  if (category === "Vibradores") {
    return `<svg width="74" height="74" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.5">
      <rect x="9" y="2" width="6" height="14" rx="3" fill="rgba(217,4,41,0.3)"/>
      <path d="M12 16v6"/><path d="M5 7c-1 1.5-1 3.5 0 5"/><path d="M19 7c1 1.5 1 3.5 0 5"/>
    </svg>`;
  }
  if (category === "Lingeries") {
    return `<svg width="74" height="74" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.5">
      <path d="M6 4v5l-2 4 4 3 4-3 4 3 4-3-2-4V4"/>
      <path d="M6 9c2 1.5 4 1.5 6 0 2 1.5 4 1.5 6 0" fill="rgba(217,4,41,0.3)"/>
    </svg>`;
  }
  if (category === "Acessórios") {
    return `<svg width="74" height="74" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.5">
      <circle cx="7" cy="14" r="4" fill="rgba(217,4,41,0.28)"/><circle cx="17" cy="14" r="4" fill="rgba(217,4,41,0.28)"/>
      <path d="M10.5 12l3-3"/>
    </svg>`;
  }
  return `<svg width="74" height="74" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.5">
    <path d="M12 21s-7-4.35-9.33-8.28C.6 9.22 2.8 5 6.8 5c2.2 0 3.9 1.2 5.2 2.8C13.3 6.2 15 5 17.2 5c4 0 6.2 4.22 4.13 7.72C19 16.65 12 21 12 21z" fill="rgba(217,4,41,0.32)"/>
  </svg>`;
};

document.addEventListener("DOMContentLoaded", async () => {
  console.log("Cherry Checkout v3 (Pix Direto + Cartão Brick) carregado");
  initAgeGate();
  initLgpdBanner();
  bindEvents();
  await Promise.all([fetchStoreSettingsFromDatabase(), fetchProductsFromDatabase()]);
  applyStoreSettingsUI();
  renderCatalog();
  updateCartUI();
});

async function fetchStoreSettingsFromDatabase() {
  if (!window.supabaseClient) return;

  try {
    const { data, error } = await window.supabaseClient
      .from("store_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (error || !data) return;

    const rawPix = Number(data.pix_discount_percent);
    const rawInst = parseInt(data.max_installments, 10);
    const pickupEnabled =
      typeof data.pickup_enabled === "boolean" ? data.pickup_enabled : true;
    const pickupLabel =
      String(data.pickup_label || "").trim() || "Retirada no Local / A Combinar";

    STORE_SETTINGS = {
      pix_discount_percent: Number.isFinite(rawPix)
        ? Math.min(50, Math.max(0, Math.round(rawPix * 100) / 100))
        : 5,
      max_installments: Number.isInteger(rawInst) ? Math.min(12, Math.max(1, rawInst)) : 3,
      pickup_enabled: pickupEnabled,
      pickup_label: pickupLabel
    };
  } catch (_) {}
}

function setDeliveryMode(mode) {
  const nextMode = mode === "pickup" && STORE_SETTINGS.pickup_enabled ? "pickup" : "shipping";
  state.deliveryMode = nextMode;

  document.querySelectorAll('input[name="deliveryMode"]').forEach((r) => {
    r.checked = r.value === nextMode;
  });

  const cepArea = document.getElementById("cepShippingArea");
  const pickupBox = document.getElementById("pickupInfoBox");

  if (nextMode === "pickup") {
    if (cepArea) cepArea.classList.add("hidden");
    if (pickupBox) {
      pickupBox.innerHTML = `🤝 ${escapeHTML(STORE_SETTINGS.pickup_label)} — <strong>Frete Grátis</strong>. Combinamos a retirada pelo WhatsApp após o pagamento.`;
      pickupBox.classList.remove("hidden");
    }
    state.shipping = {
      id: "pickup",
      name: STORE_SETTINGS.pickup_label,
      price: 0,
      days: "A combinar"
    };
  } else {
    if (cepArea) cepArea.classList.remove("hidden");
    if (pickupBox) pickupBox.classList.add("hidden");
    if (state.shipping?.id === "pickup") {
      state.shipping = null;
      lastShippingCep = "";
    }
    const rawCep = (document.getElementById("cepInput")?.value || "").replace(/\D/g, "");
    if (!state.shipping && rawCep.length === 8 && state.cart.length > 0) {
      handleCepCalculation();
    }
  }

  recalculateTotals();
}

function applyStoreSettingsUI() {
  const pixPct = Number(STORE_SETTINGS.pix_discount_percent || 0);
  const maxInst = Number(STORE_SETTINGS.max_installments || 3);
  const pctLabel = formatPercent(pixPct);

  const deliveryToggle = document.getElementById("deliveryModeToggle");
  if (deliveryToggle) {
    deliveryToggle.classList.toggle("hidden", !STORE_SETTINGS.pickup_enabled);
  }
  if (!STORE_SETTINGS.pickup_enabled && state.deliveryMode === "pickup") {
    setDeliveryMode("shipping");
  } else if (state.deliveryMode === "pickup") {
    setDeliveryMode("pickup");
  }

  const trustBarPix = document.getElementById("trustBarPixLabel");
  if (trustBarPix) {
    trustBarPix.textContent =
      pixPct > 0
        ? `${pctLabel}% de Desconto Automático no Pix`
        : "Pix com Aprovação Imediata";
  }

  const cartPixLabel = document.getElementById("cartPixLabel");
  if (cartPixLabel) {
    cartPixLabel.textContent = pixPct > 0 ? `Pix (${pctLabel}% OFF)` : "Pix";
  }

  const cartCardLabel = document.getElementById("cartCardLabel");
  if (cartCardLabel) {
    cartCardLabel.textContent = maxInst > 1 ? `Cartão (até ${maxInst}x)` : "Cartão";
  }

  const pixDiscountLabel = document.getElementById("pixDiscountLabel");
  if (pixDiscountLabel) {
    pixDiscountLabel.textContent = `Desconto Pix (${pctLabel}%)`;
  }

  const footerPayment = document.getElementById("footerPaymentText");
  if (footerPayment) {
    const pixText =
      pixPct > 0
        ? `Pix com aprovação imediata (${pctLabel}% OFF)`
        : "Pix com aprovação imediata";
    const cardText =
      maxInst > 1
        ? `Cartão de Crédito em até ${maxInst}x sem juros`
        : "Cartão de Crédito à vista";
    footerPayment.textContent = `${pixText}, ${cardText}. Envios via Correios (PAC/SEDEX) e transportadoras.`;
  }
}

async function fetchProductsFromDatabase() {
  const resultsCount = document.getElementById("resultsCount");

  if (!window.supabaseClient) {
    resultsCount.textContent = "Configure js/config.js com as chaves do Supabase.";
    return;
  }

  const { data, error } = await window.supabaseClient
    .from("products")
    .select("*")
    .eq("active", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Erro ao buscar produtos:", error);
    resultsCount.textContent = "Não foi possível carregar os produtos agora.";
    return;
  }

  PRODUCTS = (data || []).map((item) => ({
    ...item,
    price: Number(item.price),
    stock: Number(item.stock || 0)
  }));

  renderCategoryNav();
  syncCartWithCatalog();
  renderCatalog();
}

const DEFAULT_CATEGORY_ORDER = ["Cosméticos", "Vibradores", "Casais", "Lingeries", "Acessórios"];
const CATEGORY_DISPLAY_LABELS = {
  Cosméticos: "Cosméticos & Géis",
  Casais: "Para Casais"
};

function renderCategoryNav() {
  const nav = document.getElementById("categoryNav");
  if (!nav) return;

  const activeSet = new Map();
  PRODUCTS.forEach((p) => {
    const cat = String(p.category || "").trim();
    if (!cat || cat.toLowerCase() === "todos") return;
    if (!activeSet.has(cat.toLowerCase())) {
      activeSet.set(cat.toLowerCase(), cat);
    }
  });

  let categories = [];
  if (activeSet.size === 0) {
    categories = [...DEFAULT_CATEGORY_ORDER];
  } else {
    DEFAULT_CATEGORY_ORDER.forEach((defCat) => {
      const key = defCat.toLowerCase();
      if (activeSet.has(key)) {
        categories.push(activeSet.get(key));
        activeSet.delete(key);
      }
    });
    const extra = Array.from(activeSet.values()).sort((a, b) => a.localeCompare(b, "pt-BR"));
    categories.push(...extra);
  }

  if (state.category !== "Todos" && !categories.includes(state.category)) {
    state.category = "Todos";
    const heading = document.getElementById("catalogHeading");
    if (heading) heading.textContent = "Destaques da Boutique";
  }

  const allBtn = `<li><button type="button" class="cat-btn ${state.category === "Todos" ? "active" : ""}" data-category="Todos">Todos os Produtos</button></li>`;
  const catBtns = categories
    .map((cat) => {
      const label = CATEGORY_DISPLAY_LABELS[cat] || cat;
      const isActive = state.category === cat ? "active" : "";
      return `<li><button type="button" class="cat-btn ${isActive}" data-category="${escapeHTML(cat)}">${escapeHTML(label)}</button></li>`;
    })
    .join("");

  nav.innerHTML = allBtn + catBtns;
}

function syncCartWithCatalog() {
  if (state.cart.length === 0 || PRODUCTS.length === 0) return;

  let changed = false;
  const synced = [];

  for (const cartItem of state.cart) {
    const live = PRODUCTS.find((p) => String(p.id) === String(cartItem.id));
    if (!live || live.stock <= 0) {
      changed = true;
      continue;
    }

    const clampedQty = Math.min(Math.max(1, parseInt(cartItem.qty || 1, 10)), live.stock);
    if (
      clampedQty !== cartItem.qty ||
      Number(cartItem.price) !== Number(live.price) ||
      cartItem.name !== live.name
    ) {
      changed = true;
    }

    synced.push({
      id: live.id,
      name: live.name,
      price: live.price,
      weight_kg: Number(live.weight_kg || 0.25),
      width_cm: Number(live.width_cm || 15),
      height_cm: Number(live.height_cm || 8),
      length_cm: Number(live.length_cm || 20),
      qty: clampedQty
    });
  }

  if (changed) {
    state.cart = synced;
    saveCart();
    updateCartUI();
  }
}

function initAgeGate() {
  const modal = document.getElementById("ageGateModal");
  let ageRedirectTimer = null;

  const clearAgeRedirect = () => {
    if (ageRedirectTimer) {
      clearInterval(ageRedirectTimer);
      ageRedirectTimer = null;
    }
  };

  if (localStorage.getItem("cherry_age_verified") === "true") {
    modal.classList.remove("active");
  }

  document.getElementById("btnConfirmAge").addEventListener("click", () => {
    clearAgeRedirect();
    localStorage.setItem("cherry_age_verified", "true");
    modal.classList.remove("active");
  });

  document.getElementById("btnDenyAge").addEventListener("click", () => {
    clearAgeRedirect();
    localStorage.removeItem("cherry_age_verified");
    const msg = document.getElementById("ageDeniedMsg");
    let secondsLeft = 8;

    const updateMsg = () => {
      if (!msg) return;
      const unidade = secondsLeft === 1 ? "segundo" : "segundos";
      msg.textContent = `Acesso permitido apenas para maiores de 18 anos conforme a legislação vigente. Redirecionando em ${secondsLeft} ${unidade}...`;
      msg.classList.remove("hidden");
    };

    updateMsg();
    ageRedirectTimer = setInterval(() => {
      secondsLeft -= 1;
      if (secondsLeft <= 0) {
        clearAgeRedirect();
        window.location.replace("https://www.google.com.br");
        return;
      }
      updateMsg();
    }, 1000);
  });

  document.getElementById("btnReopenAgeGate").addEventListener("click", () => {
    clearAgeRedirect();
    localStorage.removeItem("cherry_age_verified");
    document.getElementById("ageDeniedMsg").classList.add("hidden");
    modal.classList.add("active");
  });
}

function initLgpdBanner() {
  const banner = document.getElementById("lgpdBanner");
  if (localStorage.getItem("cherry_lgpd_ok") !== "true") {
    banner.classList.remove("hidden");
  }
  document.getElementById("btnAcceptLgpd").addEventListener("click", () => {
    localStorage.setItem("cherry_lgpd_ok", "true");
    banner.classList.add("hidden");
  });
}

function renderCatalog() {
  const grid = document.getElementById("productsGrid");
  const emptyState = document.getElementById("emptyState");
  const resultsCount = document.getElementById("resultsCount");

  let filtered = PRODUCTS.filter((p) => {
    const matchCat = state.category === "Todos" || p.category === state.category;
    const term = state.search.toLowerCase().trim();
    const matchSearch =
      !term ||
      p.name.toLowerCase().includes(term) ||
      (p.short_desc || "").toLowerCase().includes(term) ||
      p.category.toLowerCase().includes(term);
    return matchCat && matchSearch;
  });

  if (state.sort === "price-asc") {
    filtered.sort((a, b) => a.price - b.price);
  } else if (state.sort === "price-desc") {
    filtered.sort((a, b) => b.price - a.price);
  }

  resultsCount.textContent = `Exibindo ${filtered.length} ${filtered.length === 1 ? "produto" : "produtos"}`;

  if (filtered.length === 0) {
    grid.innerHTML = "";
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");
  const pixPct = Number(STORE_SETTINGS.pix_discount_percent || 0);
  const maxInst = Number(STORE_SETTINGS.max_installments || 3);

  const allowedTagColors = ["pink", "emerald", "amber", "crimson", "gold", "purple", "cyan"];

  grid.innerHTML = filtered
    .map((product) => {
      const pixPrice = product.price * (1 - pixPct / 100);
      const installment = product.price / maxInst;
      const outOfStock = Number(product.stock || 0) <= 0;
      const safeId = escapeHTML(product.id);
      const safeName = escapeHTML(product.name);
      const safeCategory = escapeHTML(product.category);
      const rawTag = String(product.tag || "").trim();
      const rawTagColor = String(product.specs?._tag_color || "pink");
      const safeTagColor = allowedTagColors.includes(rawTagColor) ? rawTagColor : "pink";
      const tagBadgeHTML = outOfStock
        ? `<span class="product-tag product-tag--out">Esgotado</span>`
        : rawTag
          ? `<span class="product-tag product-tag--${safeTagColor}">${escapeHTML(rawTag)}</span>`
          : "";
      const safeShortDesc = escapeHTML(product.short_desc || "");
      const hasPhoto = isSafeImageUrl(product.image_url);
      const visualContent = hasPhoto
        ? `<img src="${escapeHTML(product.image_url)}" alt="${safeName}" class="product-real-img" loading="lazy" />`
        : getCategorySVG(product.category);

      const mainPriceHTML =
        pixPct > 0
          ? `${formatBRL(pixPrice)} <span>no Pix</span>`
          : `${formatBRL(product.price)} <span>à vista</span>`;

      const secondaryPriceHTML =
        maxInst > 1
          ? `ou ${maxInst}x de ${formatBRL(installment)} sem juros`
          : pixPct > 0
            ? `ou ${formatBRL(product.price)} no cartão`
            : "no Pix ou Cartão de Crédito";

      return `
        <article class="product-card">
          <div class="product-visual ${hasPhoto ? "has-photo" : ""}" data-action="detail" data-id="${safeId}">
            ${tagBadgeHTML}
            ${visualContent}
            <span class="product-discreet-pill">📦 Envio Discreto</span>
          </div>
          <div class="product-body">
            <span class="product-category-label">${safeCategory}</span>
            <h3 class="product-title" data-action="detail" data-id="${safeId}">${safeName}</h3>
            <p class="product-short-desc">${safeShortDesc}</p>
            <div class="product-pricing">
              <div class="price-pix">${mainPriceHTML}</div>
              <div class="price-installments">${secondaryPriceHTML}</div>
            </div>
            <div class="product-actions">
              <button type="button" class="btn btn-primary btn-sm" ${outOfStock ? "disabled" : ""} data-action="add-cart" data-id="${safeId}">
                ${outOfStock ? "Indisponível" : "Adicionar à Sacola"}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="detail" data-id="${safeId}">
                Detalhes
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

window.openProductDetail = function (productId) {
  const product = PRODUCTS.find((p) => String(p.id) === String(productId));
  if (!product) return;

  const pixPct = Number(STORE_SETTINGS.pix_discount_percent || 0);
  const maxInst = Number(STORE_SETTINGS.max_installments || 3);
  const pixPrice = product.price * (1 - pixPct / 100);
  const specsObj = product.specs || {};
  const specsHTML = Object.entries(specsObj)
    .filter(([key]) => !key.startsWith("_"))
    .map(([key, val]) => `<li><strong>${escapeHTML(key.toUpperCase())}:</strong> ${escapeHTML(val)}</li>`)
    .join("");

  const safeId = escapeHTML(product.id);
  const safeName = escapeHTML(product.name);
  const safeCategory = escapeHTML(product.category);
  const safeDesc = escapeHTML(product.full_desc || product.short_desc || "");
  const hasPhoto = isSafeImageUrl(product.image_url);
  const visualContent = hasPhoto
    ? `<img src="${escapeHTML(product.image_url)}" alt="${safeName}" class="product-real-img" />`
    : getCategorySVG(product.category);

  const detailMainPriceHTML =
    pixPct > 0
      ? `${formatBRL(pixPrice)} <span>no Pix (${formatPercent(pixPct)}% OFF)</span>`
      : `${formatBRL(product.price)} <span>à vista</span>`;

  const detailInstallmentHTML =
    maxInst > 1
      ? `ou ${formatBRL(product.price)} em até ${maxInst}x sem juros no cartão`
      : pixPct > 0
        ? `ou ${formatBRL(product.price)} à vista no cartão`
        : "no Pix ou Cartão de Crédito";

  document.getElementById("productModalBody").innerHTML = `
    <div class="detail-grid">
      <div class="detail-visual-box ${hasPhoto ? "has-photo" : ""}">
        ${visualContent}
      </div>
      <div>
        <span class="hero-pill">${safeCategory}</span>
        <h2 style="font-family: var(--font-heading); font-size: 1.3rem; margin-bottom: 10px;">${safeName}</h2>
        <p style="color: var(--text-muted); font-size: 0.9rem; white-space: pre-line; line-height: 1.6;">${safeDesc}</p>
        ${specsHTML ? `<ul class="detail-specs">${specsHTML}</ul>` : ""}
        <div class="price-pix" style="margin-top:14px; margin-bottom: 4px;">${detailMainPriceHTML}</div>
        <div class="price-installments" style="margin-bottom: 16px;">${detailInstallmentHTML}</div>
        <button type="button" class="btn btn-primary btn-full" ${Number(product.stock || 0) <= 0 ? "disabled" : ""} data-action="modal-add-cart" data-id="${safeId}">
          ${Number(product.stock || 0) <= 0 ? "Produto Esgotado" : "Adicionar à Sacola Discreta"}
        </button>
      </div>
    </div>
  `;

  document.getElementById("productModal").classList.add("active");
  const card = document.querySelector("#productModal .product-detail-modal");
  if (card) card.scrollTop = 0;
};

function closeProductModal() {
  document.getElementById("productModal").classList.remove("active");
}

function invalidateShippingOnCartChange() {
  if (state.deliveryMode === "pickup" && STORE_SETTINGS.pickup_enabled) {
    state.shipping = {
      id: "pickup",
      name: STORE_SETTINGS.pickup_label,
      price: 0,
      days: "A combinar"
    };
    return;
  }

  state.shipping = null;
  lastShippingCep = "";
  const optionsList = document.getElementById("shippingOptionsList");
  const resultBox = document.getElementById("cepResultBox");
  if (optionsList) optionsList.innerHTML = "";

  const rawCep = (document.getElementById("cepInput")?.value || "").replace(/\D/g, "");
  if (state.cart.length > 0 && rawCep.length === 8) {
    handleCepCalculation();
  } else if (resultBox && state.cart.length === 0) {
    resultBox.classList.add("hidden");
  }
}

window.addToCart = function (productId) {
  const product = PRODUCTS.find((p) => String(p.id) === String(productId));
  if (!product) return;

  const availableStock = Number(product.stock || 0);
  if (availableStock <= 0) {
    window.cherryToast("Produto esgotado", "Este produto está indisponível no momento.", "warning");
    return;
  }

  const existing = state.cart.find((item) => String(item.id) === String(productId));
  if (existing) {
    if (existing.qty >= availableStock) {
      window.cherryToast(
        "Limite de estoque",
        `Quantidade máxima disponível para "${product.name}": ${availableStock} un.`,
        "warning"
      );
      openCartDrawer();
      return;
    }
    existing.qty += 1;
  } else {
    state.cart.push({
      id: product.id,
      name: product.name,
      price: product.price,
      weight_kg: Number(product.weight_kg || 0.25),
      width_cm: Number(product.width_cm || 15),
      height_cm: Number(product.height_cm || 8),
      length_cm: Number(product.length_cm || 20),
      qty: 1
    });
  }

  saveCart();
  invalidateShippingOnCartChange();
  updateCartUI();
  openCartDrawer();
};

window.changeQty = function (productId, delta) {
  const item = state.cart.find((i) => String(i.id) === String(productId));
  if (!item) return;

  if (delta > 0) {
    const product = PRODUCTS.find((p) => String(p.id) === String(productId));
    const maxStock = product ? Number(product.stock || 0) : 99;
    if (item.qty + delta > maxStock) {
      window.cherryToast(
        "Limite de estoque",
        `Estoque máximo disponível para "${item.name}": ${maxStock} un.`,
        "warning"
      );
      return;
    }
  }

  item.qty += delta;
  if (item.qty <= 0) {
    state.cart = state.cart.filter((i) => String(i.id) !== String(productId));
  }
  saveCart();
  invalidateShippingOnCartChange();
  updateCartUI();
};

window.removeFromCart = function (productId) {
  state.cart = state.cart.filter((i) => String(i.id) !== String(productId));
  saveCart();
  invalidateShippingOnCartChange();
  updateCartUI();
};

function saveCart() {
  localStorage.setItem("cherry_cart", JSON.stringify(state.cart));
}

function getCartSubtotal() {
  return state.cart.reduce((sum, item) => sum + item.price * item.qty, 0);
}

function updateCartUI() {
  const badge = document.getElementById("cartBadge");
  const container = document.getElementById("cartItemsContainer");
  const btnCheckout = document.getElementById("btnGoCheckout");

  const totalItems = state.cart.reduce((sum, i) => sum + i.qty, 0);
  badge.textContent = totalItems;

  if (state.cart.length === 0) {
    container.innerHTML = `<div class="cart-empty-msg">Sua sacola está vazia.<br/>Explore a vitrine para adicionar itens com envio 100% discreto.</div>`;
    btnCheckout.disabled = true;
  } else {
    btnCheckout.disabled = false;
    container.innerHTML = state.cart
      .map((item) => {
        const safeId = escapeHTML(item.id);
        const safeName = escapeHTML(item.name);
        return `
        <div class="cart-item-row">
          <div class="cart-item-info">
            <h4>${safeName}</h4>
            <div class="cart-item-price">${formatBRL(item.price * item.qty)}</div>
            <div class="qty-controls">
              <button type="button" class="qty-btn" data-action="qty-dec" data-id="${safeId}">-</button>
              <span>${Number(item.qty || 1)}</span>
              <button type="button" class="qty-btn" data-action="qty-inc" data-id="${safeId}">+</button>
            </div>
          </div>
          <button type="button" class="remove-item-btn" data-action="remove-cart" data-id="${safeId}">Remover</button>
        </div>
      `;
      })
      .join("");
  }

  recalculateTotals();
}

function recalculateTotals() {
  const subtotal = getCartSubtotal();
  const shippingCost = state.shipping ? state.shipping.price : 0;
  const isPix = state.paymentMethod === "pix";
  const pixPct = Number(STORE_SETTINGS.pix_discount_percent || 0);
  const discount = isPix && pixPct > 0 ? subtotal * (pixPct / 100) : 0;
  const total = Math.max(0, subtotal - discount + shippingCost);

  document.getElementById("subtotalValue").textContent = formatBRL(subtotal);
  document.getElementById("shippingValue").textContent = state.shipping
    ? state.shipping.id === "pickup"
      ? "Grátis (Retirada)"
      : `${state.shipping.name} (${formatBRL(shippingCost)})`
    : "Informe o CEP";

  const discountRow = document.getElementById("pixDiscountRow");
  if (isPix && discount > 0) {
    discountRow.classList.remove("hidden");
    document.getElementById("pixDiscountValue").textContent = `- ${formatBRL(discount)}`;
  } else {
    discountRow.classList.add("hidden");
  }

  document.getElementById("totalValue").textContent = formatBRL(total);
  return { subtotal, shippingCost, discount, total };
}

async function handleCepCalculation() {
  const rawCep = document.getElementById("cepInput").value.replace(/\D/g, "");
  const resultBox = document.getElementById("cepResultBox");
  const optionsList = document.getElementById("shippingOptionsList");

  if (rawCep.length !== 8) {
    resultBox.textContent = "Digite um CEP válido com 8 números.";
    resultBox.classList.remove("hidden");
    return;
  }

  resultBox.textContent = "Calculando opções de envio discreto...";
  resultBox.classList.remove("hidden");

  try {
    const viaCepRes = await fetch(`https://viacep.com.br/ws/${rawCep}/json/`);
    const viaCepData = await viaCepRes.json();

    if (viaCepData.erro) {
      resultBox.textContent = "CEP não encontrado. Verifique os números.";
      optionsList.innerHTML = "";
      return;
    }

    state.cepData = viaCepData;
    resultBox.textContent = `Entrega discreta para: ${viaCepData.localidade} - ${viaCepData.uf}`;

    let options = [];

    try {
      const shipRes = await fetch("/api/calculate-shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toCep: rawCep, items: state.cart })
      });
      if (shipRes.ok) {
        const shipData = await shipRes.json();
        if (Array.isArray(shipData.options) && shipData.options.length > 0) {
          options = shipData.options.map((opt) => ({
            ...opt,
            id: String(opt.id),
            days_label: opt.days_label || formatDaysLabel(opt.days)
          }));
        }
      }
    } catch (_) {}

    if (options.length === 0) {
      const isSP = viaCepData.uf === "SP";
      options = [
        {
          id: "pac",
          name: "Correios PAC Discreto",
          days: isSP ? "3 a 5 dias úteis" : "6 a 9 dias úteis",
          days_label: isSP ? "3 a 5 dias úteis" : "6 a 9 dias úteis",
          price: isSP ? 16.9 : 24.9
        },
        {
          id: "sedex",
          name: "Correios SEDEX Expresso",
          days: isSP ? "1 a 2 dias úteis" : "2 a 4 dias úteis",
          days_label: isSP ? "1 a 2 dias úteis" : "2 a 4 dias úteis",
          price: isSP ? 24.5 : 39.9
        }
      ];
    }

    state.shipping = options[0];
    lastShippingCep = rawCep;
    optionsList.innerHTML = options
      .map(
        (opt, idx) => `
        <label class="ship-option-label">
          <span>
            <input type="radio" name="shippingChoice" value="${escapeHTML(opt.id)}" ${idx === 0 ? "checked" : ""} />
            <strong>${escapeHTML(opt.name)}</strong> (${escapeHTML(opt.days_label || formatDaysLabel(opt.days))})
          </span>
          <strong>${formatBRL(opt.price)}</strong>
        </label>
      `
      )
      .join("");

    document.querySelectorAll('input[name="shippingChoice"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        const selected = options.find((o) => String(o.id) === String(e.target.value));
        if (selected) {
          state.shipping = selected;
          recalculateTotals();
        }
      });
    });

    recalculateTotals();
  } catch (err) {
    resultBox.textContent = "Não foi possível consultar o CEP online agora.";
  }
}

function openCheckoutModal() {
  if (state.cart.length === 0) return;

  const isPickup = state.deliveryMode === "pickup" && STORE_SETTINGS.pickup_enabled;

  if (isPickup) {
    state.shipping = {
      id: "pickup",
      name: STORE_SETTINGS.pickup_label,
      price: 0,
      days: "A combinar"
    };
  } else if (!state.shipping) {
    const resultBox = document.getElementById("cepResultBox");
    resultBox.textContent = "Informe seu CEP e clique em Calcular (ou selecione Retirar Grátis) antes de continuar.";
    resultBox.classList.remove("hidden");
    document.getElementById("cepInput").focus();
    return;
  }

  closeCartDrawer();
  clearPixPolling();
  refreshCheckoutSummary();

  const addressFields = document.getElementById("checkoutAddressFields");
  const pickupNotice = document.getElementById("checkoutPickupNotice");
  const pickupLabel = document.getElementById("checkoutPickupLabel");
  const step1Title = document.getElementById("checkoutStep1Title");
  const step1Desc = document.getElementById("checkoutStep1Desc");
  const requiredAddressIds = [
    "checkoutCep",
    "checkoutStreet",
    "checkoutNumber",
    "checkoutNeighborhood",
    "checkoutCity"
  ];

  if (isPickup) {
    if (addressFields) addressFields.classList.add("hidden");
    if (pickupNotice) pickupNotice.classList.remove("hidden");
    if (pickupLabel) pickupLabel.textContent = `🤝 ${STORE_SETTINGS.pickup_label} (Frete Grátis)`;
    if (step1Title) step1Title.textContent = "Dados para Retirada Discreta";
    if (step1Desc) {
      step1Desc.textContent = "Informe seus dados para confirmação do pagamento e combinarmos a retirada pelo WhatsApp.";
    }
    requiredAddressIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.required = false;
    });
  } else {
    if (addressFields) addressFields.classList.remove("hidden");
    if (pickupNotice) pickupNotice.classList.add("hidden");
    if (step1Title) step1Title.textContent = "Dados para Entrega Neutra";
    if (step1Desc) {
      step1Desc.textContent = "Preencha seu endereço. A caixa vai totalmente parda sem identificação da loja.";
    }
    requiredAddressIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.required = true;
    });

    if (state.cepData) {
      document.getElementById("checkoutCep").value = state.cepData.cep || maskCEP(lastShippingCep);
      document.getElementById("checkoutStreet").value = state.cepData.logradouro || "";
      document.getElementById("checkoutNeighborhood").value = state.cepData.bairro || "";
      document.getElementById("checkoutCity").value = `${state.cepData.localidade} - ${state.cepData.uf}`;
    }
  }

  document.getElementById("checkoutStep1").classList.remove("hidden");
  document.getElementById("checkoutStep2").classList.add("hidden");
  document.getElementById("checkoutSuccessView").classList.add("hidden");

  document.getElementById("checkoutModal").classList.add("active");
}

function refreshCheckoutSummary() {
  const { shippingCost, discount, total } = recalculateTotals();
  const lines = state.cart.map(
    (item) =>
      `<div style="display:flex;justify-content:space-between;font-size:0.84rem;color:var(--text-muted);margin-bottom:4px;"><span>${Number(item.qty || 1)}x ${escapeHTML(item.name)}</span><span>${formatBRL(item.price * item.qty)}</span></div>`
  );

  if (state.shipping) {
    const shipPriceText = state.shipping.id === "pickup" ? "Grátis" : formatBRL(shippingCost);
    lines.push(
      `<div style="display:flex;justify-content:space-between;font-size:0.84rem;color:var(--text-muted);margin-bottom:4px;"><span>${state.shipping.id === "pickup" ? escapeHTML(state.shipping.name) : `Frete (${escapeHTML(state.shipping.name)})`}</span><span>${shipPriceText}</span></div>`
    );
  }
  if (discount > 0) {
    const pctLabel = formatPercent(STORE_SETTINGS.pix_discount_percent);
    lines.push(
      `<div style="display:flex;justify-content:space-between;font-size:0.84rem;color:#6EE7B7;margin-bottom:4px;"><span>Desconto Pix (${pctLabel}%)</span><span>- ${formatBRL(discount)}</span></div>`
    );
  }

  document.getElementById("checkoutSummaryItems").innerHTML = lines.join("");
  document.getElementById("checkoutFinalTotal").textContent = formatBRL(total);
}

async function startPaymentFlow(protocol, orderData) {
  const container = document.getElementById("paymentBrick_container");
  document.getElementById("checkoutStep1").classList.add("hidden");
  document.getElementById("checkoutStep2").classList.remove("hidden");
  document.getElementById("pixQrView").classList.add("hidden");
  container.classList.remove("hidden");
  document.getElementById("paymentProtocolLabel").textContent = protocol;

  if (paymentBrickController) {
    try {
      await paymentBrickController.unmount();
    } catch (_) {}
    paymentBrickController = null;
  }

  // PIX DIRETO VIA API (sem precisar do Payment Brick)
  if (state.paymentMethod === "pix") {
    const pixPct = Number(STORE_SETTINGS.pix_discount_percent || 0);
    const pixLoadingMsg =
      pixPct > 0
        ? `Gerando seu QR Code Pix com ${formatPercent(pixPct)}% de desconto...`
        : "Gerando seu QR Code Pix...";
    container.innerHTML = `<p style="text-align:center;color:var(--text-muted);padding:28px 10px;">${pixLoadingMsg}</p>`;

    try {
      const response = await fetch("/api/create-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          protocol,
          deviceId: window.MP_DEVICE_SESSION_ID || null,
          formData: {
            payment_method_id: "pix"
          }
        })
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Não foi possível gerar o Pix no Mercado Pago.");
      }

      handlePaymentResult(protocol, result);
    } catch (err) {
      console.error("Erro ao gerar Pix:", err);
      container.innerHTML = `
        <div class="age-denied-msg" style="text-align:left;padding:16px;">
          <strong>Não foi possível gerar o Pix:</strong><br/>
          ${escapeHTML(err.message || "Erro ao comunicar com o Mercado Pago.")}
        </div>
      `;
    }
    return;
  }

  // CARTÃO DE CRÉDITO (Payment Brick)
  const publicKey = (window.MP_PUBLIC_KEY || "").trim();

  if (!window.MercadoPago) {
    container.innerHTML = `<div class="age-denied-msg">O script do Mercado Pago não carregou. Recarregue a página.</div>`;
    return;
  }

  if (!publicKey || publicKey.startsWith("COLE_AQUI")) {
    container.innerHTML = `
      <div class="age-denied-msg">
        A chave <strong>MP_PUBLIC_KEY</strong> ainda não foi definida em <code>js/config.js</code>.
      </div>`;
    return;
  }

  container.innerHTML = `<p style="text-align:center;color:var(--text-muted);padding:20px;">Carregando ambiente seguro para cartão...</p>`;

  try {
    const mp = new window.MercadoPago(publicKey, { locale: "pt-BR" });
    const bricksBuilder = mp.bricks();

    const fullName = String(orderData.customer_name || "Cliente").trim();
    const nameParts = fullName.split(/\s+/);
    const firstName = nameParts[0] || "Cliente";
    const lastName = nameParts.slice(1).join(" ") || "Cherry";

    const settings = {
      initialization: {
        amount: Number(Number(orderData.total).toFixed(2)),
        payer: {
          firstName: firstName,
          lastName: lastName,
          email: orderData.customer_email,
          entityType: "individual",
          identification: {
            type: "CPF",
            number: orderData.customer_cpf.replace(/\D/g, "")
          }
        }
      },
      customization: {
        visual: {
          style: {
            theme: "dark",
            customVariables: {
              baseColor: "#D90429"
            }
          }
        },
        paymentMethods: {
          creditCard: "all",
          maxInstallments: Number(STORE_SETTINGS.max_installments || 3)
        }
      },
      callbacks: {
        onReady: () => {
          const loadingText = container.querySelector("p");
          if (loadingText) loadingText.remove();
        },
        onSubmit: ({ formData }) => {
          return new Promise((resolve, reject) => {
            fetch("/api/create-payment", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                protocol,
                deviceId: window.MP_DEVICE_SESSION_ID || null,
                formData
              })
            })
              .then(async (r) => {
                const data = await r.json();
                if (!r.ok) throw new Error(data.error || "Falha no pagamento");
                return data;
              })
              .then((result) => {
                resolve();
                handlePaymentResult(protocol, result);
              })
              .catch((err) => {
                window.cherryToast(
                  "Pagamento não aprovado",
                  err.message || "Não foi possível processar o pagamento.",
                  "error"
                );
                reject();
              });
          });
        },
        onError: (error) => {
          console.error("Erro no Brick Cartão:", error);
          container.innerHTML = `<div class="age-denied-msg">Erro ao carregar formulário de cartão: ${escapeHTML(error?.message || "verifique a Public Key.")}</div>`;
        }
      }
    };

    paymentBrickController = await bricksBuilder.create(
      "payment",
      "paymentBrick_container",
      settings
    );
  } catch (err) {
    console.error("Falha ao criar Brick Cartão:", err);
    container.innerHTML = `<div class="age-denied-msg">Não foi possível iniciar o pagamento: ${escapeHTML(err?.message || "erro na Public Key.")}</div>`;
  }
}

function getFriendlyMpStatusMessage(status, statusDetail) {
  const map = {
    cc_rejected_high_risk:
      "Pagamento recusado pelo antifraude do Mercado Pago. Tente pagar via Pix ou utilize outro cartão.",
    cc_rejected_insufficient_amount:
      "Saldo ou limite insuficiente no cartão informado.",
    cc_rejected_bad_filled_security_code:
      "Código de segurança (CVV) inválido. Confira os dígitos atrás do cartão.",
    cc_rejected_bad_filled_date:
      "Data de validade do cartão inválida. Verifique mês e ano.",
    cc_rejected_bad_filled_card_number:
      "Número do cartão incorreto. Confira os dígitos e tente novamente.",
    cc_rejected_bad_filled_other:
      "Verifique os dados preenchidos do cartão e tente novamente.",
    cc_rejected_call_for_authorize:
      "Você precisa autorizar este pagamento junto ao banco emissor do cartão.",
    cc_rejected_card_disabled:
      "Cartão inativo ou bloqueado. Contate o banco ou utilize outro meio de pagamento.",
    cc_rejected_duplicated_payment:
      "Você já realizou um pagamento recente com este valor. Aguarde alguns instantes.",
    cc_rejected_max_attempts:
      "Limite de tentativas excedido neste cartão. Tente outro cartão ou pague via Pix.",
    cc_rejected_blacklist:
      "Pagamento não autorizado pelo emissor. Tente outro cartão ou pague via Pix.",
    cc_rejected_other_reason:
      "Cartão não autorizado pelo emissor. Tente outro cartão ou pague via Pix.",
    pending_contingency:
      "Pagamento em análise pelo Mercado Pago. Avisaremos pelo WhatsApp/e-mail assim que for aprovado.",
    pending_review_manual:
      "Pagamento em revisão de segurança pelo Mercado Pago. Avisaremos assim que for confirmado."
  };

  if (statusDetail && map[statusDetail]) {
    return map[statusDetail];
  }
  return `Status retornado: ${statusDetail || status}. Confira os dados informados ou tente pagar via Pix.`;
}

function handlePaymentResult(protocol, result) {
  if (result.status === "approved") {
    showOrderConfirmed(protocol);
    return;
  }

  if (result.status === "in_process") {
    window.cherryToast(
      "Pagamento em análise",
      getFriendlyMpStatusMessage(result.status, result.status_detail),
      "info",
      8500
    );
    return;
  }

  if (result.pix && result.pix.qr_code) {
    document.getElementById("paymentBrick_container").classList.add("hidden");
    const pixBox = document.getElementById("pixQrView");
    pixBox.classList.remove("hidden");

    document.getElementById("pixQrImage").src = `data:image/png;base64,${result.pix.qr_code_base64}`;
    document.getElementById("pixCopyPasteCode").value = result.pix.qr_code;

    const indicator = pixBox.querySelector(".polling-indicator");
    if (indicator) {
      indicator.innerHTML = `<span>●</span> Aguardando confirmação automática do banco...`;
    }

    const checkPixOnce = async () => {
      try {
        const res = await fetch(
          `/api/create-payment?paymentId=${encodeURIComponent(result.id)}&protocol=${encodeURIComponent(protocol)}`
        );
        if (res.ok) {
          const check = await res.json();
          if (check.status === "approved") {
            clearPixPolling();
            showOrderConfirmed(protocol);
            return true;
          }
        }
      } catch (_) {}
      return false;
    };

    clearPixPolling();
    const MAX_POLL_TICKS = 180; // 15 minutos (180 x 5s)
    let pollTicks = 0;

    pixPollingInterval = setInterval(async () => {
      pollTicks += 1;
      const confirmed = await checkPixOnce();
      if (!confirmed && pollTicks >= MAX_POLL_TICKS) {
        clearPixPolling();
        if (indicator) {
          indicator.innerHTML = `<span>●</span> Verificação automática pausada. <button type="button" id="btnManualPixCheck" class="btn-link-muted" style="margin:0 0 0 6px;color:#6EE7B7;">Já paguei — verificar</button>`;
          const manualBtn = document.getElementById("btnManualPixCheck");
          if (manualBtn) {
            manualBtn.addEventListener("click", async () => {
              manualBtn.textContent = "Verificando...";
              const ok = await checkPixOnce();
              if (!ok) manualBtn.textContent = "Ainda pendente — tentar novamente";
            });
          }
        }
      }
    }, 5000);
  } else {
    window.cherryToast(
      "Pagamento não aprovado",
      getFriendlyMpStatusMessage(result.status, result.status_detail),
      "warning",
      8000
    );
  }
}

function showOrderConfirmed(protocol) {
  clearPixPolling();
  document.getElementById("orderProtocol").textContent = protocol;
  document.getElementById("checkoutStep1").classList.add("hidden");
  document.getElementById("checkoutStep2").classList.add("hidden");
  document.getElementById("checkoutSuccessView").classList.remove("hidden");

  state.cart = [];
  state.shipping = null;
  lastShippingCep = "";
  saveCart();
  updateCartUI();
  fetchProductsFromDatabase();
}

function clearPixPolling() {
  if (pixPollingInterval) {
    clearInterval(pixPollingInterval);
    pixPollingInterval = null;
  }
}

function openCartDrawer() {
  document.getElementById("cartOverlay").classList.add("active");
  document.getElementById("cartDrawer").classList.add("active");
}

function closeCartDrawer() {
  document.getElementById("cartOverlay").classList.remove("active");
  document.getElementById("cartDrawer").classList.remove("active");
}

function bindEvents() {
  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderCatalog();
  });

  const categoryNav = document.getElementById("categoryNav");
  if (categoryNav) {
    categoryNav.addEventListener("click", (e) => {
      const btn = e.target.closest(".cat-btn");
      if (!btn) return;
      categoryNav.querySelectorAll(".cat-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.category = btn.dataset.category || "Todos";
      document.getElementById("catalogHeading").textContent =
        state.category === "Todos" ? "Destaques da Boutique" : state.category;
      renderCatalog();
    });
  }

  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderCatalog();
  });

  document.getElementById("btnResetFilters").addEventListener("click", () => {
    state.category = "Todos";
    state.search = "";
    document.getElementById("searchInput").value = "";
    document.getElementById("catalogHeading").textContent = "Destaques da Boutique";
    document.querySelectorAll("#categoryNav .cat-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.category === "Todos");
    });
    renderCatalog();
  });

  document.getElementById("productsGrid").addEventListener("click", (e) => {
    const target = e.target.closest("[data-action]");
    if (!target) return;
    const id = target.dataset.id;
    if (target.dataset.action === "detail") window.openProductDetail(id);
    if (target.dataset.action === "add-cart") window.addToCart(id);
  });

  document.getElementById("productModalBody").addEventListener("click", (e) => {
    const btn = e.target.closest('[data-action="modal-add-cart"]');
    if (!btn) return;
    window.addToCart(btn.dataset.id);
    closeProductModal();
  });

  document.getElementById("cartItemsContainer").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.action === "qty-dec") window.changeQty(id, -1);
    if (btn.dataset.action === "qty-inc") window.changeQty(id, 1);
    if (btn.dataset.action === "remove-cart") window.removeFromCart(id);
  });

  document.getElementById("closeProductModal").addEventListener("click", closeProductModal);
  document.getElementById("openCartBtn").addEventListener("click", openCartDrawer);
  document.getElementById("closeCartBtn").addEventListener("click", closeCartDrawer);
  document.getElementById("cartOverlay").addEventListener("click", closeCartDrawer);

  const cepInput = document.getElementById("cepInput");
  cepInput.addEventListener("input", (e) => {
    e.target.value = maskCEP(e.target.value);
  });
  document.getElementById("btnCalcCep").addEventListener("click", handleCepCalculation);

  const custCpfInput = document.getElementById("custCpf");
  custCpfInput.addEventListener("input", (e) => {
    e.target.value = maskCPF(e.target.value);
  });

  const custWhatsappInput = document.getElementById("custWhatsapp");
  custWhatsappInput.addEventListener("input", (e) => {
    e.target.value = maskPhone(e.target.value);
  });

  const checkoutCepInput = document.getElementById("checkoutCep");
  checkoutCepInput.addEventListener("input", (e) => {
    e.target.value = maskCEP(e.target.value);
  });
  checkoutCepInput.addEventListener("blur", async (e) => {
    const rawCep = e.target.value.replace(/\D/g, "");
    if (rawCep.length !== 8 || rawCep === lastShippingCep) return;

    document.getElementById("cepInput").value = maskCEP(rawCep);
    await handleCepCalculation();
    if (state.cepData) {
      document.getElementById("checkoutStreet").value = state.cepData.logradouro || "";
      document.getElementById("checkoutNeighborhood").value = state.cepData.bairro || "";
      document.getElementById("checkoutCity").value = `${state.cepData.localidade} - ${state.cepData.uf}`;
    }
    refreshCheckoutSummary();
  });

  document.querySelectorAll('input[name="deliveryMode"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      setDeliveryMode(e.target.value);
    });
  });

  document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
    radio.addEventListener("change", (e) => {
      state.paymentMethod = e.target.value;
      recalculateTotals();
    });
  });

  document.getElementById("btnGoCheckout").addEventListener("click", openCheckoutModal);
  document.getElementById("closeCheckoutModal").addEventListener("click", () => {
    clearPixPolling();
    document.getElementById("checkoutModal").classList.remove("active");
  });

  document.getElementById("productModal").addEventListener("click", (e) => {
    if (e.target.id === "productModal") closeProductModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (document.getElementById("productModal").classList.contains("active")) {
      closeProductModal();
    } else if (document.getElementById("cartDrawer").classList.contains("active")) {
      closeCartDrawer();
    }
  });

  document.getElementById("btnCopyPix").addEventListener("click", () => {
    const code = document.getElementById("pixCopyPasteCode").value;
    navigator.clipboard.writeText(code);
    const btn = document.getElementById("btnCopyPix");
    btn.textContent = "✓ Código Pix Copiado!";
    setTimeout(() => {
      btn.textContent = "Copiar Código Pix";
    }, 3000);
  });

  document.getElementById("checkoutForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("btnSubmitOrder");

    const customer_name = document.getElementById("custName").value.trim();
    const customer_cpf = document.getElementById("custCpf").value.trim();
    const customer_whatsapp = document.getElementById("custWhatsapp").value.trim();
    const customer_email = document.getElementById("custEmail").value.trim();
    const isPickup = state.deliveryMode === "pickup" && STORE_SETTINGS.pickup_enabled;
    const checkoutCepRaw = document.getElementById("checkoutCep").value.replace(/\D/g, "");

    if (!isValidCPF(customer_cpf)) {
      window.cherryToast("CPF inválido", "Verifique os números digitados e tente novamente.", "warning");
      document.getElementById("custCpf").focus();
      return;
    }

    if (customer_whatsapp.replace(/\D/g, "").length < 10) {
      window.cherryToast("WhatsApp inválido", "Informe um número válido com DDD.", "warning");
      document.getElementById("custWhatsapp").focus();
      return;
    }

    if (!isPickup) {
      if (checkoutCepRaw.length !== 8) {
        window.cherryToast("CEP inválido", "Informe um CEP válido com 8 dígitos.", "warning");
        document.getElementById("checkoutCep").focus();
        return;
      }

      if (!state.shipping || state.shipping.id === "pickup" || checkoutCepRaw !== lastShippingCep) {
        document.getElementById("cepInput").value = maskCEP(checkoutCepRaw);
        await handleCepCalculation();
        refreshCheckoutSummary();
        if (!state.shipping) {
          window.cherryToast(
            "Frete indisponível",
            "Não foi possível calcular o frete para este CEP. Verifique o número e tente novamente.",
            "warning"
          );
          return;
        }
      }
    }

    btn.disabled = true;
    btn.textContent = "Validando pedido...";

    const requestBody = {
      customer_name,
      customer_cpf,
      customer_whatsapp,
      customer_email,
      shipping_cep: isPickup ? "" : checkoutCepRaw,
      shipping_address: isPickup
        ? { pickup: true }
        : {
            street: document.getElementById("checkoutStreet").value.trim(),
            number: document.getElementById("checkoutNumber").value.trim(),
            comp: document.getElementById("checkoutComp").value.trim(),
            neighborhood: document.getElementById("checkoutNeighborhood").value.trim(),
            city: document.getElementById("checkoutCity").value.trim()
          },
      shipping_service_id: isPickup ? "pickup" : String(state.shipping.id),
      payment_method: state.paymentMethod,
      items: state.cart.map((item) => ({
        id: item.id,
        qty: item.qty
      }))
    };

    try {
      const orderRes = await fetch("/api/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody)
      });

      const orderResult = await orderRes.json();
      if (!orderRes.ok) {
        throw new Error(orderResult.error || "Não foi possível registrar o pedido.");
      }

      document.getElementById("checkoutFinalTotal").textContent = formatBRL(orderResult.order.total);
      await startPaymentFlow(orderResult.protocol, orderResult.order);
    } catch (err) {
      console.error(err);
      window.cherryToast(
        "Erro ao iniciar pedido",
        err.message || "Tente novamente em instantes.",
        "error",
        7000
      );
    } finally {
      btn.disabled = false;
      btn.textContent = "Continuar para Pagamento Seguro →";
    }
  });

  document.getElementById("btnFinishOrder").addEventListener("click", () => {
    document.getElementById("checkoutModal").classList.remove("active");
  });
}