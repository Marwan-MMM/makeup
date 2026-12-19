# Khayal — Run 39 Implementation Report
**Date:** 2026-12-19 · **Baseline:** Run 38 · **Migration:** ONE new SQL file · **Testing:** local (PGlite + static) — no live Supabase change was executed or verified

---

## 1. COD deposit popup + screenshot workflow (issue 1)

When **Admin → Settings → COD Deposit** is ENABLED, clicking "Place Order" with Cash on Delivery opens a confirmation popup (`#pp-backdrop` in checkout.html, driven by `openProofModal('cod')` in checkout.js): explanation with the percentage taken LIVE from `site_settings.cod_deposit_percentage` (never hardcoded), order total, "Deposit to transfer now (N%)" and "Remaining — paid in cash on delivery" computed from the FINAL total in EGP, the InstaPay address + account holder from settings with a copy-to-clipboard button, a MANDATORY **Upload Payment Screenshot** field (JPG/PNG/WebP, 5 MB, type+size validated, preview shown), Cancel / Confirm Order. Confirm uploads the screenshot first (BB_WEBP proof profile → private `payment-proofs` bucket at `orders/<client_request_id>.webp`) and only then submits the order with the proof REFERENCE. When the setting is DISABLED (the default) the popup never appears, no screenshot is requested, COD works exactly as before — both states are covered by SQL tests T1/T2/T5.

**Deposit calculation:** 100% server-side in `create_order` — `deposit = least(round(total × pct / 100, 2), total)`, `remaining = total − deposit` (T2: total 1000 at 30% → 300.00 / 700.00). The browser never sends an amount; the server validates everything.

## 2. InstaPay screenshot workflow (issue 2)

Selecting InstaPay + Place Order opens **"Complete Your InstaPay Payment"**: payment address, account holder, **full final order total** (no deposit percentage, no 50% system), the instructions text (settings override or bilingual default), copy button, mandatory screenshot, Confirm Payment / Cancel. The order is created `payment_status = 'unpaid'` — a screenshot never marks it paid (T4). No old mandatory-deposit logic was reused: the enforcement is a NEW conditional rule inside the Run 39 `create_order`.

## 3. Screenshot Storage architecture + manual deletion (issue 3)

- **Private bucket** `payment-proofs` (`public = false`), created Run 6, re-asserted + hardened by the Run 39 migration: `file_size_limit = 5 MB`, `allowed_mime_types = JPG/PNG/WebP` — enforced BY STORAGE at upload time.
- **Path stored, not the file:** `orders.payment_proof_path` + `payment_proof_uploaded_at`; the upload policy only accepts `orders/<8-64 chars>.(jpg|jpeg|png|webp)`.
- **Binding:** `create_order` rejects any proof whose file name does not carry the order's own `client_request_id` (T4: "does not belong to this order") and verifies existence, MIME and size in `storage.objects` (security definer).
- **Admin viewing:** short-lived signed URLs (5 min) via `paymentProofUrl` — requires the admin SELECT policy (`is_admin()`); screenshots are never public.
- **Manual deletion:** View screenshot / Delete screenshot in Admin → Order Details. Delete = confirmation dialog ("permanently removed from Storage") → `deleteProofObject` (admin-scoped DELETE policy, the order's OWN path only) → `admin_clear_payment_proof` RPC nulls the reference → success toast shown ONLY after Supabase confirms both; on failure the reference is retained and a meaningful error appears (T7). No automatic deletion exists; the cleanup helpers (`CLEANUP_ALLOWED_BUCKETS`) still exclude payment-proofs; product images, brand assets and other orders' files are unreachable.

## 4. Mobile InstaPay raw-key fix (issue 4)

**Root cause:** the `ip_*` keys exist in translations.js (EN + AR) and `I.t()` falls back to EN — raw keys on screen can only mean the deployed `translations.js` was OLDER than the deployed `checkout.html` (file skew from a partial upload). **Fix:** upload the whole refreshed DEPLOY READY folder, plus a hardening guard — `I.apply()` never writes a missing key onto an element, so raw internal keys can never reach a customer even if files skew again. The InstaPay/COD panels and the popup now wrap safely at 320px (`.ip-row { flex-wrap: wrap }`, `word-break`, `width: min(92vw, 460px)`); copy buttons unchanged and working; all labels remain translation-bound (EN + AR, RTL preserved).

## 5. Visa / Mastercard / Meeza prototype (issue 5)

**Root cause:** `gateCardMethods()` disabled the three cards UNCONDITIONALLY on the live deployment and never read `payment_simulation`. **Fix:** the gate now follows the admin setting — ENABLED: cards selectable (mouse + keyboard, same highlight markup), checkout proceeds through the labelled simulation (`confirm_simulated_payment` still validates the SIM- token); DISABLED: cards unavailable with the honest notice. No real card data is collected or stored (unchanged); simulated payments are never presented as real bank transactions (order keeps `SIM-` reference; T9 covers both setting states).

## 6. Prototype notice visibility (issue 5C)

`#sim-notice` ("Prototype notice: card payments run in simulation mode…") is shown ONLY while the setting is enabled; when disabled it is removed entirely and the honest "cards not available yet" notice carries the message instead.

## 7. Per-order manual delivery fee (issue 6)

Admin → Orders → Order Details has an editable **Delivery Fee (EGP)** field + "Update fee". Saving calls `admin_update_order_delivery_fee` (admin-only SECURITY DEFINER RPC): recalculates `Final Total = Subtotal − Discount + Fee` server-side, persists it, and returns before/after fee, total and COD-remaining so the UI shows exactly what changed (success only after Supabase confirms; invalid/negative input rejected; cancelled orders protected; other orders untouched). **Deposit interaction:** the deposit AMOUNT is historical and never recalculated — only the remaining-on-delivery balance tracks the new total (T6: fee 0→100 on a 1000/300/700 order → total 1100, deposit stays 300, remaining 800); if a screenshot was already uploaded against the previous total, a clear warning is displayed. InstaPay orders keep their instructed amount with the same warning. Refreshing the admin panel keeps the saved values (T6 persistence check).

## 8. Updated WhatsApp order confirmation (issue 6E)

New "WhatsApp confirmation" button in the order modal builds the message from SAVED server data only: store name (Khayal / خَيَال), order number, customer name, items with shade snapshots, subtotal, discount (only when > 0), delivery fee, **bold final total**, payment method, and the deposit/remaining split ONLY when it applies. Arabic orders build the Arabic message with Arabic product names; the customer's phone gets the Egyptian international format (wa.me).

## 9. Root causes of the original errors

See the changelog entry "Run 39 — ROOT CAUSES" (card gate ignored the setting; translation file skew; missing screenshot workflow; no per-order fee). One additional root cause found during this run: the Run 38 diagnostic v3 would have false-flagged the healthy Run 39 function as POISON (its conditional raises legitimately contain "payment screenshot is required") — fixed in v4 by requiring the deposit-era "50%" wording.

## 10. SQL migrations created (execution order)

1. `NO PUBLISH Migration - Payment Proofs and Per-Order Delivery Fee.sql` — **the only migration**, idempotent (verified by running it twice in the harness): orders +3 columns (`cod_deposit_percent`, `payment_proof_path`, `payment_proof_uploaded_at`) → storage hardening + admin delete policy → canonical `create_order` rebuild → 2 admin RPCs → verification queries.

## 11. SQL files to execute in Supabase SQL Editor

**`[RUN IN SUPABASE SQL EDITOR]` — `NO PUBLISH Migration - Payment Proofs and Per-Order Delivery Fee.sql`** (NEW, manual, idempotent, 1st and only). Everything else: ALREADY EXECUTED (historical migrations — the Run 37 repair is superseded and included in the Run 39 file) · MUST NOT EXECUTE (`NO PUBLISH Database Schema.sql` — fresh-install reference only; diagnostics/sanity scripts are read-only tools, safe but not migrations; `NO PUBLISH Demo Data.sql` — never on production) · LOCAL TEST ONLY (dev-scripts r37/r38/r39 suites, `scripts/verify_diagnostic.mjs`). Full table: SQL guide → "SUPABASE SQL EDITOR — FILES TO EXECUTE".

## 12. Edge Functions requiring deployment

- `create-order` — **REDEPLOY REQUIRED** (forwards `payload.payment` = proof reference): `npx supabase login` → `npx supabase link --project-ref <ref>` → `npx supabase functions deploy create-order`, run from the extracted Khayal-Run-39.zip folder.
- `wheel-spin` — unchanged; no redeploy.

## 13. Test results

| Suite | Result |
| --- | --- |
| r39 SQL behavioral (PGlite real PostgreSQL: deposit off/on math, percent snapshot, historical immutability, InstaPay proof, binding/MIME/size/existence, delivery-fee RPC incl. admin guard + deposit interaction + cancelled guard, proof-clear RPC, idempotency incl. running the migration twice, storage hardening, simulation states) | **40/40 PASS** |
| r39 source wiring (popup markup, flows, reference-only payload, client validation = storage limits, admin wrappers, 47 translation keys × EN/AR, i18n guard, Edge Function forwarding, migration invariants) | **48/48 PASS** |
| Run 37 regression | **28/28 PASS** |
| Run 38 regression (2 assertions evolved to the Run 39 invariant — proof REFERENCE allowed, amounts never sent — rationale documented in the file; nothing weakened) | **26/26 PASS** |
| Diagnostic v4 executed on four database vintages (poison / stale / Run 37 / Run 39) | **20/20 PASS** |

## 14. Remaining manual steps (store owner)

1. Back up → run the ONE `[RUN IN SUPABASE SQL EDITOR]` migration.
2. Redeploy `create-order` from the extracted zip (commands above).
3. Upload the FULL `DEPLOY READY - UPLOAD THESE FILES ONLY/` to Netlify.
4. Verify with the diagnostic + the manual scenario list (checklist "0-ter").

**Verification status: LOCAL TESTING ONLY.** Every SQL statement was executed on real PostgreSQL (PGlite WASM) and every wiring assertion checked against the sources — but NO change was applied to the live Supabase project, and nothing here claims production verification.

## 15. Deliverable

**`Khayal-Run-39.zip`** — complete project (site, NO PUBLISH SQL/docs/tests, `supabase/functions/create-order/index.ts`, updated guide/checklist/changelog/report; excludes node_modules, caches, credentials). Deployment output: `DEPLOY READY - UPLOAD THESE FILES ONLY/` (34 files, verified byte-identical to the repo copies, zero NO PUBLISH / SQL / supabase leakage). **Every file prefixed `NO PUBLISH` must NOT be published** — they are internal documentation, migrations and tests; the Netlify build excludes them automatically.

## POST-DELIVERY FIX (2026-12-19): blank white page on the GitHub deployment

**Reported:** `Uncaught SyntaxError: Unexpected identifier 'ip_full_note_r39'` (translations.js) + `main.js:722 Cannot read properties of undefined (reading 't')` — blank page.

**Root cause (mine):** the Run 39 admin-keys insert added `wa_cf_thanks:` as the LAST line of BOTH dictionary blocks (EN + AR) without a trailing comma, so `translations.js` failed to parse → `window.I18N` undefined → every `I.t()` call died → blank page. My `node --check` on translations.js had run BEFORE that last insert batch, so the slip reached the zip.

**Fix:** both commas restored. **Regression guard added:** the r39 source suite now LOADS `translations.js` in a Node VM (EN + AR, browser-stubbed) and asserts `window.I18N` boots and every Run 39 key resolves to real text — the negative test reproduced the EXACT field error before the fix; after the fix the suite is 50/50. All suites re-run green (r39 50/50, r38 26/26, r37 28/28). DEPLOY READY re-synced and `Khayal-Run-39.zip` rebuilt (sha256 `ee7ce62b…`, 141 files, deployed-copy syntax + commas verified inside the zip).

**Action required:** re-upload the corrected `translations.js` — or the whole `DEPLOY READY - UPLOAD THESE FILES ONLY/` folder (recommended). No SQL or Edge Function change; the migration/verification steps in sections 10–14 are unchanged.

## POST-DELIVERY FIX 2 (2026-12-19): "screenshot required" despite an uploaded screenshot

**Reported:** both confirmation popups accepted the screenshot, then the order failed with `We could not place your order. A payment screenshot is required: …` (InstaPay + COD-deposit variants).

**Diagnosis (deployment, not code):** every repo layer was verified correct — the browser sends `payment.proof_path` (checkout.js → supabase-client.js), the Edge Function SOURCE forwards `p_payment` (index.ts:135), and `create_order`'s proof enforcement + exact message texts are proven by the SQL suite (40/40 on PGlite). The two toasts the customer saw can only be raised by the NEW `create_order` — so the migration WAS executed — with `p_payment` NULL. The signature (`p_payment jsonb default null`) plus the pinned messages identify the one possible cause: the STILL-DEPLOYED Run 37-era `create-order` Edge Function, which had no screenshot flow and omits `p_payment` entirely. The SQL guide's redeploy step was skipped or silently failed.

**Fixes shipped:**
1. **Storefront self-healing** (`supabase-client.js`): one shared `rpcCreateOrder` helper backs all three RPC bail-out paths; when the Edge Function answers exactly "A payment screenshot is required…" while the client knows it attached a proof, it retries ONCE through the direct `create_order` RPC — which always forwards `p_payment` and is anon-granted; `client_request_id` keeps the retry idempotent. The retry never fires without an attached proof, so genuine validation errors surface unchanged.
2. **Docs:** symptom-matched warning boxes in the SQL guide (§0-quinquies step 3) and the deployment checklist (step 2): symptom match = redeploy skipped/failed; verify with `npx supabase functions list` + one test InstaPay order.
3. **Tests:** the exact server messages are pinned in the SQL suite (T2/T4) so future wording changes can't silently break the fallback; new S10 source block pins the helper + guard wiring.

**Verification:** all suites re-run green — r39 source **54/54** (incl. T0 VM boot guard + S10), r39 SQL behavioral **40/40** (incl. exact-message pins), r38 **26/26**, r37 **28/28**. DEPLOY READY re-synced; zip rebuilt.

**Action required:** re-upload the refreshed `DEPLOY READY - UPLOAD THESE FILES ONLY/` (self-healing ships immediately) **and** redeploy the create-order Edge Function from the zip — that restores the supported primary path; the checklist step 2 warning now names the exact symptom to watch for.
