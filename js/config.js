// CONFIGURAÇÃO DO SUPABASE E MERCADO PAGO — CHERRY SEX SHOP
const SUPABASE_URL = "https://hnkguydlsqysggoaocpk.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_V94xqFUcz7esKCqlKGSKbQ_bNUSkb-j";
const MP_PUBLIC_KEY = "APP_USR-d9b673fa-5956-4a01-94e8-63364fbbd195";

window.supabaseClient = null;
window.MP_PUBLIC_KEY = MP_PUBLIC_KEY;

if (
  SUPABASE_URL.startsWith("https://") &&
  SUPABASE_ANON_KEY.length > 20 &&
  window.supabase
) {
  window.supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );
}