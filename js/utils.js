// UTILITÁRIOS COMPARTILHADOS — CHERRY SEX SHOP
(function () {
  const DEFAULT_CATEGORIES = Object.freeze([
    "Cosméticos",
    "Vibradores",
    "Casais",
    "Lingeries",
    "Acessórios"
  ]);

  const ALLOWED_TAG_COLORS = Object.freeze([
    "pink",
    "emerald",
    "amber",
    "crimson",
    "gold",
    "purple",
    "cyan"
  ]);

  const DEFAULT_STORE_SETTINGS = Object.freeze({
    pix_discount_percent: 5,
    max_installments: 3,
    pickup_enabled: true,
    pickup_label: "Retirada no Local / A Combinar"
  });

  const brlFormatter = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL"
  });

  function formatBRL(value) {
    const num = Number(value);
    return brlFormatter.format(Number.isFinite(num) ? num : 0);
  }

  function formatPercent(value) {
    const num = Number(value || 0);
    if (!Number.isFinite(num)) return "0";
    return Number.isInteger(num)
      ? String(num)
      : num.toLocaleString("pt-BR", {
          minimumFractionDigits: 0,
          maximumFractionDigits: 2
        });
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

    return {
      pix_discount_percent,
      max_installments,
      pickup_enabled,
      pickup_label
    };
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

  function buildFallbackShippingOptions(uf) {
    const isSP = String(uf || "").toUpperCase() === "SP";
    return [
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

  function splitFullName(rawName, defaultFirst = "Cliente", defaultLast = "Cherry") {
    const fullName = String(rawName || defaultFirst).trim();
    const parts = fullName.split(/\s+/).filter(Boolean);
    return {
      firstName: parts[0] || defaultFirst,
      lastName: parts.slice(1).join(" ") || defaultLast
    };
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

  function normalizeWhatsAppPhone(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (!digits) return "";
    return digits.startsWith("55") && digits.length >= 12 ? digits : `55${digits}`;
  }

  function debounce(fn, delay = 200) {
    let timer = null;
    function debounced(...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, delay);
    }
    debounced.cancel = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    return debounced;
  }

  async function copyToClipboard(text) {
    const value = String(text ?? "");
    if (!value) return false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch (_) {}
    }

    try {
      const temp = document.createElement("textarea");
      temp.value = value;
      temp.setAttribute("readonly", "");
      temp.style.position = "fixed";
      temp.style.top = "-9999px";
      temp.style.opacity = "0";
      document.body.appendChild(temp);
      temp.focus();
      temp.select();
      temp.setSelectionRange(0, value.length);
      const ok = document.execCommand("copy");
      temp.remove();
      return Boolean(ok);
    } catch (_) {
      return false;
    }
  }

  async function fetchJSON(url, options = {}, timeoutMs = 15000) {
    const controller = new AbortController();
    const externalSignal = options.signal;
    let timedOut = false;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;

    try {
      const res = await fetch(url, {
        ...options,
        signal: controller.signal
      });

      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch (_) {
          const parseErr = new Error(
            res.ok
              ? "Resposta inválida recebida do servidor."
              : `Erro temporário no servidor (HTTP ${res.status}).`
          );
          parseErr.status = res.status;
          throw parseErr;
        }
      } else {
        data = {};
      }

      if (!res.ok) {
        const httpErr = new Error(
          data?.error || data?.message || `Não foi possível concluir a solicitação (HTTP ${res.status}).`
        );
        httpErr.status = res.status;
        httpErr.data = data;
        throw httpErr;
      }

      return data;
    } catch (err) {
      if (err && err.name === "AbortError" && timedOut) {
        const timeoutErr = new Error("O servidor demorou para responder. Tente novamente.");
        timeoutErr.code = "ETIMEDOUT";
        throw timeoutErr;
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  window.CherryUtils = Object.freeze({
    DEFAULT_CATEGORIES,
    ALLOWED_TAG_COLORS,
    DEFAULT_STORE_SETTINGS,
    sanitizeStoreSettings,
    formatBRL,
    formatPercent,
    escapeHTML,
    isSafeImageUrl,
    formatDaysLabel,
    buildFallbackShippingOptions,
    splitFullName,
    isValidCPF,
    maskCPF,
    maskPhone,
    maskCEP,
    normalizeWhatsAppPhone,
    debounce,
    copyToClipboard,
    fetchJSON
  });
})();
