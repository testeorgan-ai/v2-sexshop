let adminProducts = [];
let adminOrders = [];
let knownOrderStatusMap = new Map();
let ordersPollTimer = null;
let unreadOrdersCount = 0;
let activeAdminTab = "products";
let alertsEnabled = true;

const DEFAULT_CATEGORIES = ["Cosméticos", "Vibradores", "Casais", "Lingeries", "Acessórios"];
let customCategories = [];

const formatBRL = (val) =>
  Number(val || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeWhatsAppPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("55") && digits.length >= 12 ? digits : `55${digits}`;
}

function isSafeImageUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

document.addEventListener("DOMContentLoaded", async () => {
  if (!window.supabaseClient) {
    window.cherryToast(
      "Configuração pendente",
      "Configure SUPABASE_URL e SUPABASE_ANON_KEY no arquivo js/config.js primeiro.",
      "warning"
    );
    return;
  }

  bindAdminEvents();
  await checkAuthSession();
});

async function checkAuthSession() {
  const { data } = await window.supabaseClient.auth.getSession();
  if (data && data.session) {
    showDashboard();
  } else {
    showLogin();
  }
}

function showLogin() {
  stopOrdersAutoRefresh();
  document.getElementById("loginSection").classList.remove("hidden");
  document.getElementById("dashboardSection").classList.add("hidden");
}

async function showDashboard() {
  document.getElementById("loginSection").classList.add("hidden");
  document.getElementById("dashboardSection").classList.remove("hidden");
  await Promise.all([loadAdminProducts(), loadAdminOrders(true), loadStoreSettings()]);
  startOrdersAutoRefresh();
}

function bindAdminEvents() {
  document.getElementById("adminLoginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("adminEmail").value.trim();
    const password = document.getElementById("adminPassword").value;
    const errorBox = document.getElementById("loginErrorMsg");
    const btn = document.getElementById("btnLoginSubmit");

    errorBox.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Verificando...";

    const { error } = await window.supabaseClient.auth.signInWithPassword({
      email,
      password
    });

    btn.disabled = false;
    btn.textContent = "Entrar no Painel";

    if (error) {
      errorBox.textContent = "E-mail ou senha inválidos. Verifique os dados cadastrados no Supabase.";
      errorBox.classList.remove("hidden");
      return;
    }

    showDashboard();
  });

  document.getElementById("btnAdminLogout").addEventListener("click", async () => {
    await window.supabaseClient.auth.signOut();
    showLogin();
  });

  document.querySelectorAll(".admin-nav-tabs .cat-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".admin-nav-tabs .cat-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeAdminTab = btn.dataset.tab;
      document.getElementById("tabProducts").classList.toggle("hidden", activeAdminTab !== "products");
      document.getElementById("tabOrders").classList.toggle("hidden", activeAdminTab !== "orders");
      document.getElementById("tabSettings").classList.toggle("hidden", activeAdminTab !== "settings");

      if (activeAdminTab === "orders") {
        unreadOrdersCount = 0;
        updateAlertBadges();
        loadAdminOrders(false);
      } else if (activeAdminTab === "settings") {
        loadStoreSettings();
      }
    });
  });

  const btnEnableAlerts = document.getElementById("btnEnableAlerts");
  if (btnEnableAlerts) {
    btnEnableAlerts.addEventListener("click", async () => {
      alertsEnabled = true;
      playNotificationSound();

      if ("Notification" in window && Notification.permission !== "granted") {
        try {
          await Notification.requestPermission();
        } catch (_) {}
      }

      btnEnableAlerts.textContent = "🔔 Alertas Ativos";
      showAdminToast("Alertas Ativados", "Você será avisada com som e pop-up sempre que entrar um novo pedido ou pagamento.", true);
    });
  }

  const btnRefreshOrders = document.getElementById("btnRefreshOrders");
  if (btnRefreshOrders) {
    btnRefreshOrders.addEventListener("click", () => {
      loadAdminOrders(false);
    });
  }

  document.getElementById("prodImageFile").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      document.getElementById("imagePreviewImg").src = ev.target.result;
      document.getElementById("imagePreviewBox").classList.remove("hidden");
    };
    reader.readAsDataURL(file);
  });

  document.getElementById("productForm").addEventListener("submit", handleSaveProduct);
  document.getElementById("btnCancelEdit").addEventListener("click", resetProductForm);
  document.getElementById("orderStatusFilter").addEventListener("change", renderAdminOrders);

  const prodCatSelect = document.getElementById("prodCategory");
  const btnToggleNewCat = document.getElementById("btnToggleNewCategory");
  const btnAddNewCat = document.getElementById("btnAddNewCategory");
  const prodNewCatInput = document.getElementById("prodNewCategory");
  const adminCatList = document.getElementById("adminCategoriesList");

  if (prodCatSelect) {
    prodCatSelect.addEventListener("change", () => {
      if (prodCatSelect.value === "__new__") {
        toggleNewCategoryInput(true);
      } else {
        toggleNewCategoryInput(false);
      }
    });
  }
  if (btnToggleNewCat) {
    btnToggleNewCat.addEventListener("click", () => {
      const row = document.getElementById("newCategoryRow");
      const shouldShow = row ? row.classList.contains("hidden") : true;
      toggleNewCategoryInput(shouldShow);
    });
  }
  if (btnAddNewCat) {
    btnAddNewCat.addEventListener("click", addNewCategoryFromInput);
  }
  if (prodNewCatInput) {
    prodNewCatInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addNewCategoryFromInput();
      }
    });
  }
  if (adminCatList) {
    adminCatList.addEventListener("click", (e) => {
      const btn = e.target.closest('button[data-action="rename-category"]');
      if (!btn) return;
      renameCategory(btn.dataset.category);
    });
  }
  refreshCategorySelect();

  const prodTagInput = document.getElementById("prodTag");
  const prodTagColorSelect = document.getElementById("prodTagColor");
  const tagPresetsRow = document.getElementById("tagPresetsRow");
  if (prodTagInput) prodTagInput.addEventListener("input", updateTagPreview);
  if (prodTagColorSelect) prodTagColorSelect.addEventListener("change", updateTagPreview);
  if (tagPresetsRow) {
    tagPresetsRow.addEventListener("click", (e) => {
      const btn = e.target.closest(".tag-preset-btn");
      if (!btn) return;
      if (prodTagInput) prodTagInput.value = btn.dataset.tag || "";
      if (prodTagColorSelect && btn.dataset.color) prodTagColorSelect.value = btn.dataset.color;
      updateTagPreview();
    });
  }
  updateTagPreview();

  const settingsForm = document.getElementById("storeSettingsForm");
  if (settingsForm) {
    settingsForm.addEventListener("submit", handleSaveStoreSettings);
  }
  const settingPixEnabled = document.getElementById("settingPixEnabled");
  const settingPixPercent = document.getElementById("settingPixPercent");
  const settingMaxInstallments = document.getElementById("settingMaxInstallments");

  if (settingPixEnabled && settingPixPercent) {
    settingPixEnabled.addEventListener("change", () => {
      if (settingPixEnabled.checked) {
        settingPixPercent.disabled = false;
        if (Number(settingPixPercent.value) <= 0) {
          settingPixPercent.value = "5";
        }
      } else {
        settingPixPercent.disabled = true;
      }
      updateSettingsPreview();
    });
    settingPixPercent.addEventListener("input", updateSettingsPreview);
  }
  if (settingMaxInstallments) {
    settingMaxInstallments.addEventListener("change", updateSettingsPreview);
  }
  const settingPickupEnabled = document.getElementById("settingPickupEnabled");
  const settingPickupLabel = document.getElementById("settingPickupLabel");
  if (settingPickupEnabled && settingPickupLabel) {
    settingPickupEnabled.addEventListener("change", () => {
      settingPickupLabel.disabled = !settingPickupEnabled.checked;
    });
  }

  document.getElementById("adminProductsList").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.action === "edit-product") window.editProduct(id);
    if (btn.dataset.action === "delete-product") window.deleteProduct(id);
  });

  document.getElementById("adminOrdersList").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    if (btn.dataset.action === "update-order") window.updateOrder(btn.dataset.id);
    if (btn.dataset.action === "notify-whatsapp") window.notifyCustomerWhatsApp(btn.dataset.id);
    if (btn.dataset.action === "sync-payment") {
      window.syncOrderPayment(btn.dataset.paymentId, btn.dataset.protocol);
    }
  });
}

// ALERTAS SONOROS, TOAST E NOTIFICAÇÃO DO NAVEGADOR
function playNotificationSound() {
  if (!alertsEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.42);
  } catch (_) {}
}

function showAdminToast(title, message, isPaid = false) {
  if (typeof window.cherryToast === "function") {
    window.cherryToast(title, message, isPaid ? "success" : "info", 7000);
    return;
  }
  const container = document.getElementById("adminToastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `admin-toast ${isPaid ? "toast-paid" : ""}`;
  const strong = document.createElement("strong");
  strong.textContent = String(title || "");
  const span = document.createElement("span");
  span.textContent = String(message || "");
  toast.appendChild(strong);
  toast.appendChild(span);
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 8000);
}

function notifyBrowser(title, body) {
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(title, { body });
    } catch (_) {}
  }
}

function updateAlertBadges() {
  const badge = document.getElementById("ordersAlertBadge");
  if (!badge) return;

  if (unreadOrdersCount > 0) {
    badge.textContent = unreadOrdersCount;
    badge.classList.remove("hidden");
    document.title = `(${unreadOrdersCount}) Painel Administrativo | Cherry Sex Shop`;
  } else {
    badge.classList.add("hidden");
    document.title = "Painel Administrativo | Cherry Sex Shop";
  }
}

function startOrdersAutoRefresh() {
  stopOrdersAutoRefresh();
  ordersPollTimer = setInterval(() => {
    loadAdminOrders(false);
  }, 10000);
}

function stopOrdersAutoRefresh() {
  if (ordersPollTimer) {
    clearInterval(ordersPollTimer);
    ordersPollTimer = null;
  }
}

// CONVERSÃO AUTOMÁTICA PARA WEBP LEVE ANTES DO UPLOAD
function convertImageToWebP(file, maxWidth = 900, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Falha ao converter imagem."));
        },
        "image/webp",
        quality
      );
    };
    img.onerror = reject;
    img.src = url;
  });
}

function extractStoragePathFromUrl(publicUrl) {
  if (!publicUrl || typeof publicUrl !== "string") return null;
  const marker = "/storage/v1/object/public/product-images/";
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  const pathPart = publicUrl.slice(idx + marker.length).split("?")[0];
  return pathPart ? decodeURIComponent(pathPart) : null;
}

async function removeStorageImageByUrl(publicUrl) {
  const filePath = extractStoragePathFromUrl(publicUrl);
  if (!filePath || !window.supabaseClient) return;
  try {
    const { error } = await window.supabaseClient.storage
      .from("product-images")
      .remove([filePath]);
    if (error) {
      console.warn("Não foi possível remover imagem antiga do Storage:", error.message);
    }
  } catch (err) {
    console.warn("Falha ao remover imagem antiga do Storage:", err);
  }
}

const ALLOWED_TAG_COLORS = ["pink", "emerald", "amber", "crimson", "gold", "purple", "cyan"];

function getAvailableCategories() {
  const seen = new Map();
  const add = (raw) => {
    const clean = String(raw || "").trim();
    if (!clean || clean === "__new__" || clean.toLowerCase() === "todos") return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };

  DEFAULT_CATEGORIES.forEach(add);
  adminProducts.forEach((p) => add(p.category));
  customCategories.forEach(add);

  return Array.from(seen.values());
}

function findMatchingCategory(rawName) {
  const clean = String(rawName || "").trim();
  if (!clean) return "";
  const lower = clean.toLowerCase();
  return getAvailableCategories().find((c) => c.toLowerCase() === lower) || "";
}

function refreshCategorySelect(preferredValue) {
  const select = document.getElementById("prodCategory");
  if (!select) return;

  const previous = preferredValue !== undefined ? preferredValue : select.value;
  const categories = getAvailableCategories();

  select.innerHTML = "";
  categories.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = cat;
    select.appendChild(opt);
  });

  const newOpt = document.createElement("option");
  newOpt.value = "__new__";
  newOpt.textContent = "+ Nova categoria...";
  select.appendChild(newOpt);

  const matched = findMatchingCategory(previous);
  if (matched) {
    select.value = matched;
  } else if (categories.length > 0) {
    select.value = categories[0];
  }
}

function toggleNewCategoryInput(show) {
  const row = document.getElementById("newCategoryRow");
  const input = document.getElementById("prodNewCategory");
  const btnToggle = document.getElementById("btnToggleNewCategory");
  if (!row || !input) return;

  row.classList.toggle("hidden", !show);
  if (btnToggle) {
    btnToggle.textContent = show ? "Cancelar" : "+ Nova";
  }
  if (show) {
    input.focus();
  } else {
    const select = document.getElementById("prodCategory");
    if (select && select.value === "__new__") {
      refreshCategorySelect();
    }
  }
}

function validateCategoryName(raw) {
  const clean = String(raw || "").replace(/\s+/g, " ").trim();
  if (clean.length < 2) {
    return { ok: false, error: "Informe pelo menos 2 caracteres para a categoria." };
  }
  if (clean.length > 40) {
    return { ok: false, error: "A categoria pode ter no máximo 40 caracteres." };
  }
  if (clean.toLowerCase() === "todos" || clean === "__new__") {
    return { ok: false, error: "Este nome de categoria é reservado." };
  }
  return { ok: true, value: clean };
}

function addNewCategoryFromInput() {
  const input = document.getElementById("prodNewCategory");
  if (!input) return;

  const check = validateCategoryName(input.value);
  if (!check.ok) {
    window.cherryToast("Categoria inválida", check.error, "warning");
    input.focus();
    return;
  }

  const existing = findMatchingCategory(check.value);
  if (existing) {
    refreshCategorySelect(existing);
    input.value = "";
    toggleNewCategoryInput(false);
    window.cherryToast("Categoria selecionada", `"${existing}" já estava na lista e foi selecionada.`, "info");
    return;
  }

  customCategories.push(check.value);
  refreshCategorySelect(check.value);
  input.value = "";
  toggleNewCategoryInput(false);
  window.cherryToast(
    "Categoria criada!",
    `A categoria "${check.value}" foi selecionada. Salve o produto para que ela apareça na vitrine.`,
    "success"
  );
}

function renderAdminCategoriesList() {
  const container = document.getElementById("adminCategoriesList");
  if (!container) return;

  const counts = new Map();
  adminProducts.forEach((p) => {
    const cat = String(p.category || "").trim();
    if (!cat) return;
    const entry = counts.get(cat) || { total: 0, active: 0 };
    entry.total += 1;
    if (p.active) entry.active += 1;
    counts.set(cat, entry);
  });

  if (counts.size === 0) {
    container.innerHTML = `<span class="results-subtitle">Nenhuma categoria em uso no catálogo ainda.</span>`;
    return;
  }

  container.innerHTML = Array.from(counts.entries())
    .map(([cat, info]) => {
      const safeCat = escapeHTML(cat);
      const countLabel =
        info.active === info.total
          ? `${info.total} ${info.total === 1 ? "item" : "itens"}`
          : `${info.active} ativo${info.active === 1 ? "" : "s"} / ${info.total}`;
      return `
        <div class="admin-cat-chip">
          <span><strong>${safeCat}</strong> <span class="admin-cat-count">(${countLabel})</span></span>
          <button type="button" class="admin-cat-rename-btn" data-action="rename-category" data-category="${safeCat}">
            Renomear
          </button>
        </div>
      `;
    })
    .join("");
}

async function renameCategory(oldName) {
  if (!oldName) return;
  const nextRaw = await window.cherryPrompt({
    title: "Renomear categoria",
    message: `Digite o novo nome para todos os produtos em "${oldName}":`,
    defaultValue: oldName,
    placeholder: "Ex: Plugs Anais",
    confirmText: "Salvar nome",
    cancelText: "Cancelar",
    maxLength: 40
  });
  if (nextRaw === null) return;

  const check = validateCategoryName(nextRaw);
  if (!check.ok) {
    window.cherryToast("Nome inválido", check.error, "warning");
    return;
  }
  const newName = check.value;
  if (newName === oldName) return;

  const { error } = await window.supabaseClient
    .from("products")
    .update({ category: newName })
    .eq("category", oldName);

  if (error) {
    window.cherryToast("Erro ao renomear", error.message || "Não foi possível renomear a categoria.", "error");
    return;
  }

  customCategories = customCategories.filter((c) => c.toLowerCase() !== oldName.toLowerCase());
  await loadAdminProducts();
  refreshCategorySelect(newName);
  window.cherryToast("Categoria renomeada!", `"${oldName}" foi atualizada para "${newName}".`, "success");
}

function updateTagPreview() {
  const tagInput = document.getElementById("prodTag");
  const colorSelect = document.getElementById("prodTagColor");
  const previewEl = document.getElementById("tagLivePreview");
  const emptyHint = document.getElementById("tagEmptyHint");
  if (!tagInput || !colorSelect || !previewEl || !emptyHint) return;

  const text = tagInput.value.trim();
  const color = ALLOWED_TAG_COLORS.includes(colorSelect.value) ? colorSelect.value : "pink";

  if (!text) {
    previewEl.classList.add("hidden");
    emptyHint.classList.remove("hidden");
  } else {
    previewEl.textContent = text;
    previewEl.className = `product-tag product-tag--${color}`;
    previewEl.classList.remove("hidden");
    emptyHint.classList.add("hidden");
  }
}

async function handleSaveProduct(e) {
  e.preventDefault();
  const btn = document.getElementById("btnSaveProduct");

  const selectCategory = document.getElementById("prodCategory").value;
  const newCatRow = document.getElementById("newCategoryRow");
  const newCatInput = document.getElementById("prodNewCategory");
  const typedNewCat = newCatInput ? newCatInput.value.trim() : "";

  let chosenCategory = selectCategory;
  if (selectCategory === "__new__" || (newCatRow && !newCatRow.classList.contains("hidden") && typedNewCat)) {
    const check = validateCategoryName(typedNewCat);
    if (!check.ok) {
      window.cherryToast("Categoria inválida", check.error, "warning");
      if (newCatInput) newCatInput.focus();
      return;
    }
    chosenCategory = findMatchingCategory(check.value) || check.value;
  }

  if (!chosenCategory || chosenCategory === "__new__") {
    window.cherryToast("Categoria obrigatória", "Selecione ou digite o nome da categoria do produto.", "warning");
    return;
  }

  if (!findMatchingCategory(chosenCategory)) {
    customCategories.push(chosenCategory);
  }

  btn.disabled = true;
  btn.textContent = "Salvando produto...";

  let uploadedNewImageUrl = null;

  try {
    const id = document.getElementById("prodId").value;
    const previousImageUrl = document.getElementById("prodExistingImage").value || null;
    let imageUrl = previousImageUrl;
    const fileInput = document.getElementById("prodImageFile");

    if (fileInput.files && fileInput.files[0]) {
      btn.textContent = "Otimizando e enviando foto...";
      const webpBlob = await convertImageToWebP(fileInput.files[0]);
      const fileName = `prod-${Date.now()}.webp`;

      const { error: uploadError } = await window.supabaseClient.storage
        .from("product-images")
        .upload(fileName, webpBlob, { contentType: "image/webp", upsert: true });

      if (uploadError) throw uploadError;

      const { data: pubData } = window.supabaseClient.storage
        .from("product-images")
        .getPublicUrl(fileName);

      imageUrl = pubData.publicUrl;
      uploadedNewImageUrl = imageUrl;
    }

    const specs = {};
    const mat = document.getElementById("specMaterial").value.trim();
    const pow = document.getElementById("specPower").value.trim();
    const ext = document.getElementById("specExtra").value.trim();
    if (mat) specs["Material"] = mat;
    if (pow) specs["Alimentação / Vol."] = pow;
    if (ext) specs["Detalhes"] = ext;

    const rawTag = document.getElementById("prodTag").value.trim();
    const rawColor = document.getElementById("prodTagColor")?.value || "pink";
    const safeTagColor = ALLOWED_TAG_COLORS.includes(rawColor) ? rawColor : "pink";
    if (rawTag) {
      specs._tag_color = safeTagColor;
    }

    const payload = {
      name: document.getElementById("prodName").value.trim(),
      category: chosenCategory,
      tag: rawTag || null,
      price: parseFloat(document.getElementById("prodPrice").value),
      stock: parseInt(document.getElementById("prodStock").value, 10),
      weight_kg: parseFloat(document.getElementById("prodWeight").value),
      length_cm: parseInt(document.getElementById("prodLength").value, 10),
      width_cm: parseInt(document.getElementById("prodWidth").value, 10),
      height_cm: parseInt(document.getElementById("prodHeight").value, 10),
      short_desc: document.getElementById("prodShortDesc").value.trim(),
      full_desc: document.getElementById("prodFullDesc").value.trim(),
      specs,
      image_url: imageUrl,
      active: document.getElementById("prodActive").checked
    };

    if (id) {
      const { error } = await window.supabaseClient
        .from("products")
        .update(payload)
        .eq("id", id);
      if (error) throw error;
    } else {
      const { error } = await window.supabaseClient
        .from("products")
        .insert([payload]);
      if (error) throw error;
    }

    // Remove a foto antiga do Storage apenas após o banco confirmar a atualização
    if (uploadedNewImageUrl && previousImageUrl && previousImageUrl !== uploadedNewImageUrl) {
      await removeStorageImageByUrl(previousImageUrl);
    }

    resetProductForm();
    await loadAdminProducts();
    window.cherryToast("Produto salvo!", "O produto já está atualizado na vitrine da loja.", "success");
  } catch (err) {
    // Se o upload subiu mas o banco falhou, limpa a imagem recém-enviada
    if (uploadedNewImageUrl) {
      await removeStorageImageByUrl(uploadedNewImageUrl);
    }
    console.error(err);
    window.cherryToast(
      "Erro ao salvar produto",
      err.message || "Verifique as permissões no Supabase.",
      "error",
      7000
    );
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar Produto na Loja";
  }
}

async function loadAdminProducts() {
  const { data, error } = await window.supabaseClient
    .from("products")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    return;
  }

  adminProducts = data || [];
  document.getElementById("adminProdCount").textContent = `${adminProducts.length} itens`;
  refreshCategorySelect();
  renderAdminCategoriesList();

  const list = document.getElementById("adminProductsList");
  if (adminProducts.length === 0) {
    list.innerHTML = `<p class="results-subtitle">Nenhum produto cadastrado ainda.</p>`;
    return;
  }

  list.innerHTML = adminProducts
    .map((p) => {
      const safeId = escapeHTML(p.id);
      const safeName = escapeHTML(p.name);
      const safeCategory = escapeHTML(p.category);
      const safeImg = isSafeImageUrl(p.image_url) ? escapeHTML(p.image_url) : "";

      return `
      <div class="admin-prod-item">
        <div class="admin-prod-left">
          ${
            safeImg
              ? `<img src="${safeImg}" alt="${safeName}" class="admin-prod-thumb" />`
              : `<div class="admin-prod-thumb">🍒</div>`
          }
          <div class="admin-prod-meta">
            <h4>
              ${safeName}
              <span class="status-pill ${p.active ? "status-active" : "status-inactive"}">
                ${p.active ? "Ativo" : "Oculto"}
              </span>
            </h4>
            <span>${safeCategory} • <strong>${formatBRL(p.price)}</strong> • Estoque: ${Number(p.stock || 0)} un. (${Number(p.weight_kg || 0)}kg)</span>
          </div>
        </div>
        <div class="admin-prod-actions">
          <button type="button" class="btn btn-outline btn-sm" data-action="edit-product" data-id="${safeId}">Editar</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="delete-product" data-id="${safeId}">Excluir</button>
        </div>
      </div>
    `;
    })
    .join("");
}

window.editProduct = function (id) {
  const p = adminProducts.find((item) => String(item.id) === String(id));
  if (!p) return;

  document.getElementById("formProductTitle").textContent = "Editar Produto";
  document.getElementById("btnCancelEdit").classList.remove("hidden");

  document.getElementById("prodId").value = p.id;
  document.getElementById("prodExistingImage").value = p.image_url || "";
  document.getElementById("prodName").value = p.name;
  toggleNewCategoryInput(false);
  if (document.getElementById("prodNewCategory")) {
    document.getElementById("prodNewCategory").value = "";
  }
  refreshCategorySelect(p.category);
  document.getElementById("prodTag").value = p.tag || "";
  document.getElementById("prodPrice").value = p.price;
  document.getElementById("prodStock").value = p.stock;
  document.getElementById("prodWeight").value = p.weight_kg || 0.25;
  document.getElementById("prodLength").value = p.length_cm || 20;
  document.getElementById("prodWidth").value = p.width_cm || 15;
  document.getElementById("prodHeight").value = p.height_cm || 8;
  document.getElementById("prodShortDesc").value = p.short_desc || "";
  document.getElementById("prodFullDesc").value = p.full_desc || "";
  document.getElementById("prodActive").checked = p.active;

  const specs = p.specs || {};
  document.getElementById("specMaterial").value = specs["Material"] || "";
  document.getElementById("specPower").value = specs["Alimentação / Vol."] || specs["Alimentação"] || specs["Volume"] || "";
  document.getElementById("specExtra").value = specs["Detalhes"] || specs["Resistência"] || specs["Indicação"] || "";

  const colorSelect = document.getElementById("prodTagColor");
  if (colorSelect) {
    colorSelect.value = ALLOWED_TAG_COLORS.includes(specs._tag_color) ? specs._tag_color : "pink";
  }
  updateTagPreview();

  if (p.image_url) {
    document.getElementById("imagePreviewImg").src = p.image_url;
    document.getElementById("imagePreviewBox").classList.remove("hidden");
  } else {
    document.getElementById("imagePreviewBox").classList.add("hidden");
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
};

window.deleteProduct = async function (id) {
  const prod = adminProducts.find((item) => String(item.id) === String(id));
  const confirmed = await window.cherryConfirm({
    title: "Excluir produto?",
    message: prod?.name
      ? `Tem certeza que deseja excluir "${prod.name}" permanentemente da vitrine?`
      : "Tem certeza que deseja excluir este produto permanentemente?",
    confirmText: "Sim, excluir",
    cancelText: "Cancelar",
    danger: true
  });
  if (!confirmed) return;

  const { error } = await window.supabaseClient.from("products").delete().eq("id", id);
  if (error) {
    window.cherryToast("Erro ao excluir", error.message || "Não foi possível excluir o produto.", "error");
    return;
  }
  if (prod && prod.image_url) {
    await removeStorageImageByUrl(prod.image_url);
  }
  await loadAdminProducts();
  window.cherryToast("Produto excluído", "O item foi removido do catálogo com sucesso.", "success");
};

function resetProductForm() {
  document.getElementById("productForm").reset();
  document.getElementById("prodId").value = "";
  document.getElementById("prodExistingImage").value = "";
  document.getElementById("prodTag").value = "";
  if (document.getElementById("prodNewCategory")) {
    document.getElementById("prodNewCategory").value = "";
  }
  toggleNewCategoryInput(false);
  refreshCategorySelect(DEFAULT_CATEGORIES[0]);
  const colorSelect = document.getElementById("prodTagColor");
  if (colorSelect) colorSelect.value = "pink";
  document.getElementById("formProductTitle").textContent = "Cadastrar Novo Produto";
  document.getElementById("btnCancelEdit").classList.add("hidden");
  document.getElementById("imagePreviewBox").classList.add("hidden");
  updateTagPreview();
}

// GESTÃO DE PEDIDOS + DETECÇÃO AUTOMÁTICA
async function loadAdminOrders(isInitialLoad = false) {
  const { data, error } = await window.supabaseClient
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(150);

  if (error) {
    console.error(error);
    return;
  }

  const incomingOrders = data || [];

  if (!isInitialLoad) {
    incomingOrders.forEach((order) => {
      const prevStatus = knownOrderStatusMap.get(order.id);
      if (prevStatus === undefined) {
        playNotificationSound();
        const msg = `${order.protocol} — ${order.customer_name} (${formatBRL(order.total)})`;
        showAdminToast("🛍️ Novo Pedido Recebido!", msg, order.status === "Pago");
        notifyBrowser("Novo Pedido — Cherry Sex Shop", msg);
        if (activeAdminTab !== "orders") {
          unreadOrdersCount += 1;
        }
      } else if (prevStatus !== "Pago" && order.status === "Pago") {
        playNotificationSound();
        const msg = `${order.protocol} confirmado (${formatBRL(order.total)}) — pronto para envio discreto.`;
        showAdminToast("💰 Pagamento Aprovado!", msg, true);
        notifyBrowser("Pagamento Confirmado — Cherry Sex Shop", msg);
        if (activeAdminTab !== "orders") {
          unreadOrdersCount += 1;
        }
      }
    });
    updateAlertBadges();
  }

  knownOrderStatusMap.clear();
  incomingOrders.forEach((o) => knownOrderStatusMap.set(o.id, o.status));

  adminOrders = incomingOrders;

  const focusedInsideOrders =
    document.activeElement &&
    document.getElementById("adminOrdersList")?.contains(document.activeElement) &&
    (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "SELECT");

  if (!focusedInsideOrders) {
    renderAdminOrders();
  }
}

function getStatusBadgeClass(status) {
  if (status === "Pago" || status === "Entregue") return "status-active";
  if (status === "Cancelado") return "status-inactive";
  return "status-pending";
}

function renderAdminOrders() {
  const filter = document.getElementById("orderStatusFilter").value;
  const list = document.getElementById("adminOrdersList");

  const filtered = adminOrders.filter((o) => filter === "Todos" || o.status === filter);

  if (filtered.length === 0) {
    list.innerHTML = `<p class="results-subtitle">Nenhum pedido encontrado neste filtro.</p>`;
    return;
  }

  list.innerHTML = filtered
    .map((order) => {
      const addr = order.shipping_address || {};
      const dateStr = escapeHTML(new Date(order.created_at).toLocaleString("pt-BR"));
      const itemsText = (order.items || [])
        .map((i) => `${Number(i.qty || 0)}x ${escapeHTML(i.name)}`)
        .join("<br/>");
      const fullPhone = normalizeWhatsAppPhone(order.customer_whatsapp);
      const isPaid = order.status === "Pago";

      const safeOrderId = escapeHTML(order.id);
      const safeProtocol = escapeHTML(order.protocol);
      const safeStatus = escapeHTML(order.status);
      const safePayMethod = escapeHTML(String(order.payment_method || "").toUpperCase());
      const safeCustomerName = escapeHTML(order.customer_name);
      const safeCustomerCpf = escapeHTML(order.customer_cpf);
      const safeCustomerEmail = escapeHTML(order.customer_email || "Não informado");
      const safeCustomerWhatsapp = escapeHTML(order.customer_whatsapp || "Não informado");
      const safeStreet = escapeHTML(addr.street);
      const safeNumber = escapeHTML(addr.number);
      const safeComp = addr.comp ? ` - ${escapeHTML(addr.comp)}` : "";
      const safeNeighborhood = escapeHTML(addr.neighborhood);
      const safeCity = escapeHTML(addr.city);
      const safeCep = escapeHTML(order.shipping_cep);
      const safeShippingMethod = escapeHTML(order.shipping_method);
      const safeTracking = escapeHTML(order.tracking_code || "");
      const safeMpId = escapeHTML(order.mp_payment_id || "");

      const whatsappHTML = fullPhone
        ? `<a href="https://wa.me/${escapeHTML(fullPhone)}" target="_blank" rel="noopener noreferrer" style="color:#6EE7B7;">${safeCustomerWhatsapp}</a>`
        : safeCustomerWhatsapp;

      const syncBtnHTML =
        order.status === "Aguardando Pagamento" && order.mp_payment_id
          ? `<button type="button" class="btn btn-outline btn-sm" data-action="sync-payment" data-payment-id="${safeMpId}" data-protocol="${safeProtocol}">🔄 Conferir no MP</button>`
          : "";

      const isPickup = order.shipping_service_id === "pickup" || Boolean(addr.pickup);
      const addressLineHTML = isPickup
        ? `<p><strong>Entrega:</strong> 🤝 ${safeShippingMethod || "Retirada no Local"} (Frete Grátis — combinar no WhatsApp)</p>`
        : `<p><strong>Endereço Discreto:</strong> ${safeStreet}, ${safeNumber}${safeComp} — ${safeNeighborhood}, ${safeCity} (CEP: ${safeCep})</p>
           <p><strong>Frete Escolhido:</strong> ${safeShippingMethod} (${formatBRL(order.shipping_cost)})</p>`;

      return `
        <div class="order-card ${isPaid ? "order-paid-card" : ""}">
          <div class="order-card-top">
            <div>
              <strong style="color:var(--neon-pink);font-size:1.05rem;">${safeProtocol}</strong>
              <span class="status-pill ${getStatusBadgeClass(order.status)}">${safeStatus}</span>
              <span style="color:var(--text-muted);font-size:0.82rem;margin-left:10px;">${dateStr}</span>
            </div>
            <div>
              <strong>Total: ${formatBRL(order.total)}</strong> (${safePayMethod})
            </div>
          </div>

          <div class="order-grid-info">
            <div>
              <p><strong>Cliente:</strong> ${safeCustomerName} (CPF: ${safeCustomerCpf})</p>
              <p><strong>E-mail:</strong> ${safeCustomerEmail}</p>
              <p><strong>WhatsApp:</strong> ${whatsappHTML}</p>
              ${addressLineHTML}
            </div>
            <div>
              <p><strong>Itens do Pedido:</strong></p>
              <div style="margin-top:4px;color:#FFFFFF;">${itemsText}</div>
            </div>
          </div>

          <div class="order-controls-row">
            <select id="status-${safeOrderId}" class="admin-select" style="max-width:210px;">
              ${["Aguardando Pagamento", "Pago", "Em Separação", "Enviado", "Entregue", "Cancelado"]
                .map((st) => `<option value="${st}" ${order.status === st ? "selected" : ""}>${st}</option>`)
                .join("")}
            </select>

            <input
              type="text"
              id="track-${safeOrderId}"
              value="${safeTracking}"
              placeholder="Código de Rastreio (ex: AA123456789BR)"
              class="admin-select"
              style="max-width:260px;"
            />

            <button type="button" id="btn-update-${safeOrderId}" class="btn btn-primary btn-sm" data-action="update-order" data-id="${safeOrderId}">
              Salvar Pedido
            </button>

            <button
              type="button"
              class="btn btn-sm"
              style="background:#15803D;color:#FFFFFF;border:1px solid #22C55E;"
              data-action="notify-whatsapp"
              data-id="${safeOrderId}"
            >
              📲 Avisar no WhatsApp
            </button>

            ${syncBtnHTML}
          </div>
        </div>
      `;
    })
    .join("");
}

window.notifyCustomerWhatsApp = function (orderId) {
  const order = adminOrders.find((o) => String(o.id) === String(orderId));
  if (!order) return;

  const fullPhone = normalizeWhatsAppPhone(order.customer_whatsapp);
  if (fullPhone.length < 12) {
    window.cherryToast("WhatsApp inválido", "Este pedido não possui um número de WhatsApp válido.", "warning");
    return;
  }
  const firstName = String(order.customer_name || "Cliente").trim().split(/\s+/)[0];
  const status = document.getElementById(`status-${orderId}`)?.value || order.status;
  const tracking = (document.getElementById(`track-${orderId}`)?.value || order.tracking_code || "").trim();

  const isPickup = order.shipping_service_id === "pickup" || Boolean(order.shipping_address?.pickup);
  let msg = "";

  if (status === "Pago") {
    msg = isPickup
      ? `Olá, ${firstName}! Confirmamos o pagamento do seu pedido *${order.protocol}* (${formatBRL(order.total)}).\n\nEle já está sendo preparado em *embalagem 100% discreta*. Vamos combinar a retirada por aqui!`
      : `Olá, ${firstName}! Confirmamos o pagamento do seu pedido *${order.protocol}* (${formatBRL(order.total)}).\n\nEle já entrou em preparação com *embalagem 100% discreta* (caixa parda neutra). Assim que for postado, enviamos o código de rastreio por aqui!`;
  } else if (status === "Em Separação") {
    msg = isPickup
      ? `Olá, ${firstName}! Passando para avisar que o seu pedido *${order.protocol}* já está sendo separado em embalagem discreta. Logo te avisamos para combinar a retirada!`
      : `Olá, ${firstName}! Passando para avisar que o seu pedido *${order.protocol}* já está sendo separado e embalado com total sigilo.\n\nAssim que sair para entrega, te mandamos o código de rastreio por aqui.`;
  } else if (status === "Enviado") {
    msg = isPickup
      ? `Olá, ${firstName}! Ótima notícia: o seu pedido *${order.protocol}* já está prontinho em embalagem discreta para retirada/entrega combinada!`
      : `Olá, ${firstName}! Ótima notícia: o seu pedido *${order.protocol}* já foi enviado em embalagem 100% discreta!`;
    if (tracking) {
      msg += `\n\n📦 *Código de rastreio:* ${tracking}\n🔎 *Acompanhe a entrega:* https://melhorrastreio.com.br/rastreio/${encodeURIComponent(tracking)}`;
    }
  } else if (status === "Entregue") {
    msg = `Olá, ${firstName}! Consta aqui que o seu pedido *${order.protocol}* foi entregue. Esperamos que você aproveite muito! Qualquer dúvida, estamos à disposição com total discrição.`;
  } else if (status === "Cancelado") {
    msg = `Olá, ${firstName}! Informamos que o pedido *${order.protocol}* foi cancelado. Se precisar de ajuda ou quiser refazer sua compra, é só chamar por aqui.`;
  } else {
    msg = `Olá, ${firstName}! Recebemos o seu pedido *${order.protocol}* no valor de ${formatBRL(order.total)}. Assim que o pagamento for confirmado, iniciamos o preparo em embalagem 100% discreta.`;
  }

  if (tracking && status !== "Enviado") {
    msg += `\n\n📦 *Código de rastreio:* ${tracking}\n🔎 *Acompanhe aqui:* https://melhorrastreio.com.br/rastreio/${encodeURIComponent(tracking)}`;
  }

  window.open(`https://wa.me/${fullPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
};

window.syncOrderPayment = async function (paymentId, protocol) {
  try {
    const res = await fetch(
      `/api/create-payment?paymentId=${encodeURIComponent(paymentId)}&protocol=${encodeURIComponent(protocol)}`
    );
    const data = await res.json();

    if (!res.ok) {
      window.cherryToast("Erro no Mercado Pago", data.error || "Falha na consulta.", "error");
      return;
    }

    if (data.status === "approved") {
      if (data.dbUpdated === false) {
        window.cherryToast(
          "Aprovado no MP, mas não sincronizado",
          data.dbError || "Verifique SUPABASE_SERVICE_ROLE_KEY na Vercel.",
          "warning",
          8000
        );
      } else {
        showAdminToast("💰 Pagamento Sincronizado!", `Pedido ${protocol} atualizado para Pago.`, true);
        await loadAdminOrders(false);
      }
    } else {
      window.cherryToast(
        "Status no Mercado Pago",
        `${data.status} (${data.status_detail || "aguardando"}).`,
        "info"
      );
    }
  } catch (err) {
    window.cherryToast("Falha de conexão", "Não foi possível consultar o pagamento agora.", "error");
  }
};

window.updateOrder = async function (orderId) {
  const status = document.getElementById(`status-${orderId}`).value;
  const tracking_code = document.getElementById(`track-${orderId}`).value.trim();
  const btn = document.getElementById(`btn-update-${orderId}`);

  if (btn) {
    btn.disabled = true;
    btn.textContent = "Salvando...";
  }

  try {
    const { error } = await window.supabaseClient
      .from("orders")
      .update({ status, tracking_code })
      .eq("id", orderId);

    if (error) {
      window.cherryToast("Erro ao atualizar pedido", error.message, "error");
      return;
    }

    showAdminToast("Pedido Atualizado", `Status salvo como "${status}". Clique em "Avisar no WhatsApp" se quiser notificar o cliente.`, true);
    await loadAdminOrders(true);
  } catch (err) {
    console.error(err);
    window.cherryToast("Erro ao salvar", "Não foi possível salvar a atualização do pedido.", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Salvar Pedido";
    }
  }
};

// CONFIGURAÇÕES DA LOJA (DESCONTO PIX & PARCELAMENTO)
function updateSettingsPreview() {
  const enabledEl = document.getElementById("settingPixEnabled");
  const pctEl = document.getElementById("settingPixPercent");
  const instEl = document.getElementById("settingMaxInstallments");
  const previewEl = document.getElementById("settingsPreviewText");
  if (!enabledEl || !pctEl || !instEl || !previewEl) return;

  const rawPct = enabledEl.checked ? Number(pctEl.value || 0) : 0;
  const pixPct = Number.isFinite(rawPct) ? Math.min(50, Math.max(0, rawPct)) : 0;
  const maxInst = Math.min(12, Math.max(1, parseInt(instEl.value || "3", 10)));

  const samplePrice = 100;
  const pixPrice = samplePrice * (1 - pixPct / 100);
  const installment = samplePrice / maxInst;

  const mainText =
    pixPct > 0
      ? `${formatBRL(pixPrice)} no Pix (${pixPct}% OFF)`
      : `${formatBRL(samplePrice)} à vista (sem desconto extra no Pix)`;

  const cardText =
    maxInst > 1
      ? `ou ${maxInst}x de ${formatBRL(installment)} sem juros no cartão`
      : "à vista no cartão";

  previewEl.textContent = `${mainText} • ${cardText}`;
}

async function loadStoreSettings() {
  const enabledEl = document.getElementById("settingPixEnabled");
  const pctEl = document.getElementById("settingPixPercent");
  const instEl = document.getElementById("settingMaxInstallments");
  const pickupEnabledEl = document.getElementById("settingPickupEnabled");
  const pickupLabelEl = document.getElementById("settingPickupLabel");
  if (!enabledEl || !pctEl || !instEl) return;

  try {
    const { data, error } = await window.supabaseClient
      .from("store_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (!error && data) {
      const pct = Number(data.pix_discount_percent ?? 5);
      const maxInst = parseInt(data.max_installments ?? 3, 10);
      const pickupEnabled =
        typeof data.pickup_enabled === "boolean" ? data.pickup_enabled : true;
      const pickupLabel =
        String(data.pickup_label || "").trim() || "Retirada no Local / A Combinar";

      enabledEl.checked = pct > 0;
      pctEl.disabled = pct <= 0;
      pctEl.value = pct > 0 ? String(pct) : "0";
      instEl.value = String(Math.min(12, Math.max(1, Number.isInteger(maxInst) ? maxInst : 3)));

      if (pickupEnabledEl) pickupEnabledEl.checked = pickupEnabled;
      if (pickupLabelEl) {
        pickupLabelEl.value = pickupLabel;
        pickupLabelEl.disabled = !pickupEnabled;
      }
    }
  } catch (err) {
    console.warn("Não foi possível carregar store_settings:", err);
  }

  updateSettingsPreview();
}

async function handleSaveStoreSettings(e) {
  e.preventDefault();
  const enabledEl = document.getElementById("settingPixEnabled");
  const pctEl = document.getElementById("settingPixPercent");
  const instEl = document.getElementById("settingMaxInstallments");
  const pickupEnabledEl = document.getElementById("settingPickupEnabled");
  const pickupLabelEl = document.getElementById("settingPickupLabel");
  const btn = document.getElementById("btnSaveSettings");

  const rawPct = enabledEl.checked ? parseFloat(pctEl.value) : 0;
  const pix_discount_percent = Number.isFinite(rawPct)
    ? Math.min(50, Math.max(0, Math.round(rawPct * 100) / 100))
    : 0;
  const max_installments = Math.min(12, Math.max(1, parseInt(instEl.value || "3", 10)));
  const pickup_enabled = pickupEnabledEl ? pickupEnabledEl.checked : true;
  const pickup_label =
    String(pickupLabelEl?.value || "").trim().slice(0, 80) || "Retirada no Local / A Combinar";

  btn.disabled = true;
  btn.textContent = "Salvando configurações...";

  try {
    const { error } = await window.supabaseClient
      .from("store_settings")
      .upsert(
        [
          {
            id: 1,
            pix_discount_percent,
            max_installments,
            pickup_enabled,
            pickup_label,
            updated_at: new Date().toISOString()
          }
        ],
        { onConflict: "id" }
      );

    if (error) throw error;

    enabledEl.checked = pix_discount_percent > 0;
    pctEl.disabled = pix_discount_percent <= 0;
    pctEl.value = String(pix_discount_percent);
    if (pickupLabelEl) pickupLabelEl.value = pickup_label;
    updateSettingsPreview();

    const pixSummary =
      pix_discount_percent > 0
        ? `Pix ${pix_discount_percent}% OFF`
        : "Pix sem desconto";
    const pickupSummary = pickup_enabled ? "Retirada ativada" : "Retirada desativada";

    showAdminToast(
      "Configurações Salvas",
      `${pixSummary} • Cartão até ${max_installments}x • ${pickupSummary}.`,
      true
    );
  } catch (err) {
    console.error("Erro ao salvar store_settings:", err);
    window.cherryToast(
      "Erro ao salvar configurações",
      err.message || "Verifique se a tabela store_settings e as permissões RLS foram configuradas no Supabase.",
      "error",
      7500
    );
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar Configurações da Loja";
  }
}