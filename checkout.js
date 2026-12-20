"use strict";

const PADDLE_CLIENT_TOKEN = "live_8844ce7d632471d682ac5b1c9ca";
const CLAIM_BASE = "https://polar-license-worker.x402-arbitrage-node.workers.dev/claim?transaction_id=";
const USDC_BASE = "https://polar-license-worker.x402-arbitrage-node.workers.dev/buy?product=";

const CATALOG = [
  { sku: "kerfnest-once",            product: "kerfnest-local", tier: "once",       priceId: "pri_01ma7wkazpp8tdx4dhg1882s51", label: "KerfNest Local — Single Export Pass (\.00)" },
  { sku: "kerfnest-pro",             product: "kerfnest-local", tier: "pro",        priceId: "pri_01ma7wksp0dm6ptkmq3a495a90", label: "KerfNest Local — Pro Monthly (\.00/mo)" },
  { sku: "kerfnest-lifetime",        product: "kerfnest-local", tier: "lifetime",   priceId: "pri_01ma7wkv91jmg2faq48fnem28j", label: "KerfNest Local — Lifetime (\.00)" },
  { sku: "framepulse-pro",           product: "framepulse-8k",  tier: "pro",        priceId: "pri_01ma7wm5mden2k85x9ghhzrxtd", label: "FramePulse 8K — Pro Lifetime (\.99)" },
  { sku: "morph-forge-pro",          product: "morph-forge",    tier: "pro",        priceId: "pri_01ma7wm7wntzn5j578n966wmpp", label: "MorphForge — Pro Lifetime (\.00)" },
  { sku: "quotient-gate-pro",        product: "quotient-gate",  tier: "pro",        priceId: "pri_01ma7wm9y2evbv83m9y5t9y175", label: "QuotientGate — Pro Monthly (\.00/mo)" },
  { sku: "quotient-gate-enterprise", product: "quotient-gate",  tier: "enterprise", priceId: "pri_01ma7wmbajnc1zx4fnahvnkpnj", label: "QuotientGate — Enterprise (\.00/mo)" }
];

const sel = document.getElementById("sku");
const payBtn = document.getElementById("payBtn");
const usdcLink = document.getElementById("usdcLink");
const statusEl = document.getElementById("status");

for (const item of CATALOG) {
  const opt = document.createElement("option");
  opt.value = item.sku;
  opt.textContent = item.label;
  sel.appendChild(opt);
}

const params = new URLSearchParams(location.search);
const qSku = (params.get("sku") || "").trim().toLowerCase();
const qProd = (params.get("product") || "").trim().toLowerCase();
const qTier = (params.get("tier") || "").trim().toLowerCase();
let initial = CATALOG.find(x => x.sku === qSku)
  || CATALOG.find(x => x.product === qProd && (!qTier || x.tier === qTier))
  || CATALOG[0];
sel.value = initial.sku;

function syncLinks() {
  const item = CATALOG.find(x => x.sku === sel.value) || CATALOG[0];
  usdcLink.href = USDC_BASE + encodeURIComponent(item.product);
}
sel.addEventListener("change", syncLinks);
syncLinks();

let initialized = false;
function ensurePaddle() {
  if (!window.Paddle) {
    statusEl.textContent = "Paddle.js failed to load. Check blocker settings or use Base USDC.";
    return false;
  }
  if (!initialized) {
    window.Paddle.Initialize({
      token: PADDLE_CLIENT_TOKEN,
      eventCallback(evt) {
        if (evt && evt.name === "checkout.completed" && evt.data && evt.data.transaction_id) {
          statusEl.textContent = "Payment completed. Issuing your offline Ed25519 key...";
          location.href = CLAIM_BASE + encodeURIComponent(evt.data.transaction_id);
        } else if (evt && evt.name === "checkout.error") {
          statusEl.textContent = "Checkout error: " + (evt.error?.detail || evt.data?.error || "unable to open checkout");
        }
      }
    });
    initialized = true;
  }
  return true;
}

function openCheckout() {
  statusEl.textContent = "";
  if (!ensurePaddle()) return;
  const item = CATALOG.find(x => x.sku === sel.value) || CATALOG[0];
  window.Paddle.Checkout.open({
    items: [{ priceId: item.priceId, quantity: 1 }],
    settings: {
      displayMode: "overlay",
      theme: "dark"
    }
  });
}

payBtn.addEventListener("click", openCheckout);

window.addEventListener("load", () => {
  ensurePaddle();
  if (params.get("auto") === "1") {
    openCheckout();
  }
});