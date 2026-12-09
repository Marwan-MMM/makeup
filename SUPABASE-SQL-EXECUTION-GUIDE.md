# Supabase SQL Execution Guide — Run 25

> **TL;DR: Run 18 requires ONE corrective SQL execution —
> `NO PUBLISH Migration - Corrective Settings Columns.sql`** — it adds the
> Settings columns your database is missing (show_shade_prices & co.), which
> is what made every Settings save fail and kept the Store Configuration
> warning on screen. Idempotent; on an up-to-date DB it is a no-op; it does
> NOT re-run any migration you already executed. WebP conversion (Run 18)
> needs NO database or Storage-policy changes. Run 17's Preset Descriptions
> migration is still required if not yet run.

---

## 0. Run 28 — Homepage Banner "Shop Now" Position — NO new SQL

Run 28 is a pure presentation change (one scoped CSS rule in styles.css).
**No migration is needed; no manual Supabase action.**

---

## 0-bis. Run 27 — Brand Logo Removal — NO new SQL

Run 27 fixes the Brand logo removal (pending-state UX + the disabled-save
root cause) and verifies the existing DB-first, refcounted Storage cleanup.
It writes only the existing `site_settings.logo_url` column and reuses the
`brand` bucket, its Storage policies, RLS and the failed-cleanup retry
queue. **No migration is needed; no manual Supabase action.**

---

## 0-ter. Run 26 — TUT Store Brand Defaults (one migration, conditional)

Run 26 changes the default business identity to English **TUT Store** /
Arabic **توت ستور**. Code defaults (HTML metadata, JS fallbacks, demo
catalog, schema defaults) were updated in code. ONE migration file is
provided for the LIVE database:

- File: `NO PUBLISH Migration - TUT Store Brand Defaults.sql`
- When: ONLY if the live `site_settings` row still stores the old
  defaults ("Blush Beauty" / "بلاش بيوتي" / "بلَش بيوتي" and the matching
  WhatsApp greetings). If the operator already saved custom names, those
  are preserved and the migration changes nothing for them.
- How: Supabase Dashboard → SQL Editor → paste → Run (idempotent).
- Safety: guarded UPDATEs touching ONLY the exact old-default strings;
  custom names, logos, social-sharing text, RLS and all other settings
  are untouched. A verification SELECT is included at the end.

---

## 0-ter. Run 25 — NO new SQL

Run 25 (product image ordering & main image selection) requires NO
database migration: the existing `product_images.position` column is the
single ordering column (reused — no new ordering columns or tables), and
reordering writes ONLY that column. The Supabase Storage layout, the
centralized WebP conversion and the reference-counted cleanup are
untouched.

---

## 0-ter. Run 24 — NO new SQL

Run 24 is a mobile-only storefront fix (shade-product availability and
breadcrumb/title alignment). NO database migration is required: the data
layer changes live in `supabase-client.js` (the legacy in-stock filter now
applies the same shade-aware rule client-side), and the migrated
`shop_product_ids()` RPC from the Run 22 SQL file below ALREADY implements
the shade-aware in-stock rule server-side — executing that file remains
the owner's pending manual step from the earlier run.

---

## 0-ter. Run 23 — NO new SQL

Run 23 is a storefront UI + color-preset run (shade-button readability,
mobile product gallery swipe, three burgundy preset palettes). It needs NO
database migration: the presets live in `theme.js` (built-in definitions)
and the editor/preview/reset flows are unchanged. The Run 22 migration file
below is still pending YOUR manual execution from the previous run.

---

## 0-ter. Run 22 — NEW SQL requiring your manual execution (1 file)

**File: `NO PUBLISH Migration - New Product Position One.sql`**

Execute it in the Supabase SQL Editor (same procedure as every previous
migration; idempotent — safe to run again). It contains TWO corrections:

1. **New-product ordering (the main fix).** A BEFORE trigger on `products`
   places a newly created (or newly ACTIVATED) product at manual position #1
   of the default storefront ordering and shifts every existing active
   product down by one, preserving their relative order (no duplicates, no
   gaps). It reuses the existing `products.display_order` column — no new
   ordering column, no new RPC. Plain edits of already-active products never
   re-trigger, and `admin_reorder_product()` / the row-level ordering UI keep
   working unchanged.
2. **Availability fix (part of the same run).** `shop_product_ids()` is
   updated IN PLACE so the Shop's "In stock only" filter judges products
   WITH shades by their ACTIVE shades only (the disabled main stock field
   never overrides shade inventory); products without shades keep using the
   main stock field. This mirrors the client-side rule exactly.

After executing, hard-refresh the admin dashboard and the shop once. No
product rows are modified at migration time; RLS policies and admin-only
permissions are unchanged. **Do not run this against production before
approving it** (deliverable only).

---

## 0-ter. Run 21 — NO new SQL

Run 21 is an admin-interface correction only: the Product ordering panel was
replaced by an editable position field + Save control inside every product
row. It reuses the SAME `products.display_order` column and the SAME
`admin_reorder_product(p_product_id, p_target)` RPC — **no migration is
required**. If you have already executed Run 20's two files, nothing further
is needed. (If not, execute them — they are listed below.)

---

## 0-bis. Run 20 — NEW SQL requiring your manual execution (2 files)

**Files (both idempotent, in this order):**

1. `NO PUBLISH Migration - Product Manual Ordering.sql`
   - Adds `products.display_order` (nullable) + `products_display_order_idx`.
   - Creates `admin_reorder_product(p_product_id uuid, p_target integer)` —
     ONE atomic, admin-only RPC (gated on `is_admin()` INSIDE; execute granted
     to `authenticated` only). It re-ranks ACTIVE products only (manual
     positions are SHOP positions) using the deterministic rule
     `display_order ASC NULLS LAST, created_at DESC` — no gaps, no duplicates,
     no product rows touched beyond their `display_order`.
   - Updates `shop_product_ids()`: the default listing (and any sort that is
     not an explicit price/bestseller choice) now leads with the manual order,
     then newest-first. Explicit price sorting and Bestsellers behave exactly
     as before; Flash Sales / featured / category filtering keep their logic.

2. `NO PUBLISH Migration - Social Sharing Settings.sql`
   - Adds `share_title_en`, `share_title_ar`, `share_desc_en`, `share_desc_ar`,
     `share_image_url` to `site_settings` (empty default = keep the website's
     existing static sharing text — no invented marketing copy).

**Verification:**
```sql
select proname, pronargs from pg_proc
  where pronamespace='public'::regnamespace and proname='admin_reorder_product';
-- one row, pronargs = 2
select column_name from information_schema.columns
  where table_name='site_settings' and column_name like 'share_%';
-- five rows
```
Then: Admin → Products → "Product ordering" panel (search → pick → Move to
position; or the arrows in the Order column) and Admin → Settings → Social
Sharing / Website Link Preview.

**Run 19's corrective migration** (`Corrective Demo Cleanup Function.sql`) and
**Run 18's** (`Corrective Settings Columns.sql`) are still required if not yet
executed.

---

## 1. Scripts you have ALREADY executed (do NOT run again)

| File | Status |
|---|---|
| `NO PUBLISH Migration - Homepage Category Caption.sql` (Run 15) | ▶ Run this if you have NOT executed it yet; it is independent of Run 16. |
| `NO PUBLISH Hotfix - Wheel Randomness no pgcrypto.sql` (Run 14.1) | ✅ Executed during the Run 14.1 session. |
| `NO PUBLISH Migration - Wheel Enhancements and Order Spin.sql` (Run 13) | ✅ Executed by you (corrected copy shipped for fresh installs). |
| `NO PUBLISH Migration - Wheel of Fortune.sql` (Run 12, M2) | ✅ Executed (corrected copy shipped). |
| `NO PUBLISH Migration - Homepage Popup Settings.sql` (Run 12, M1) | ✅ Executed. |
| `NO PUBLISH Migration - Product Cost and Inventory Valuation.sql` (Run 12, M3) | ✅ Executed. |
| `NO PUBLISH Database Schema.sql`, shade-pricing and create_order-fix migrations (Runs 1–12 chain) | ✅ Executed. |

## 1. Scripts you have ALREADY executed (do NOT run again)

| File | Status |
|---|---|
| `NO PUBLISH Migration - Homepage Category Caption.sql` (Run 15) | ▶ Run this if you have NOT executed it yet; it is independent of Run 16. |
| `NO PUBLISH Hotfix - Wheel Randomness no pgcrypto.sql` (Run 14.1) | ✅ Executed during the Run 14.1 session. |
| `NO PUBLISH Migration - Wheel Enhancements and Order Spin.sql` (Run 13) | ✅ Executed by you (corrected copy shipped for fresh installs). |
| `NO PUBLISH Migration - Wheel of Fortune.sql` (Run 12, M2) | ✅ Executed (corrected copy shipped). |
| `NO PUBLISH Migration - Homepage Popup Settings.sql` (Run 12, M1) | ✅ Executed. |
| `NO PUBLISH Migration - Product Cost and Inventory Valuation.sql` (Run 12, M3) | ✅ Executed. |
| `NO PUBLISH Database Schema.sql`, shade-pricing and create_order-fix migrations (Runs 1–12 chain) | ✅ Executed. |

## 1. Scripts you have ALREADY executed (do NOT run again)

| File | Status |
|---|---|
| `NO PUBLISH Migration - Homepage Category Caption.sql` (Run 15) | ▶ Run this if you have NOT executed it yet; it is independent of Run 16. |
| `NO PUBLISH Hotfix - Wheel Randomness no pgcrypto.sql` (Run 14.1) | ✅ Executed during the Run 14.1 session. |
| `NO PUBLISH Migration - Wheel Enhancements and Order Spin.sql` (Run 13) | ✅ Executed by you (corrected copy shipped for fresh installs). |
| `NO PUBLISH Migration - Wheel of Fortune.sql` (Run 12, M2) | ✅ Executed (corrected copy shipped). |
| `NO PUBLISH Migration - Homepage Popup Settings.sql` (Run 12, M1) | ✅ Executed. |
| `NO PUBLISH Migration - Product Cost and Inventory Valuation.sql` (Run 12, M3) | ✅ Executed. |
| `NO PUBLISH Database Schema.sql`, shade-pricing and create_order-fix migrations (Runs 1–12 chain) | ✅ Executed. |

## 1. Scripts you have ALREADY executed (do NOT run again)

| File | Status |
|---|---|
| `NO PUBLISH Migration - Homepage Category Caption.sql` (Run 15) | ▶ Run this if you have NOT executed it yet; it is independent of Run 16. |
| `NO PUBLISH Hotfix - Wheel Randomness no pgcrypto.sql` (Run 14.1) | ✅ Executed during the Run 14.1 session. |
| `NO PUBLISH Migration - Wheel Enhancements and Order Spin.sql` (Run 13) | ✅ Executed by you (corrected copy shipped for fresh installs). |
| `NO PUBLISH Migration - Wheel of Fortune.sql` (Run 12, M2) | ✅ Executed (corrected copy shipped). |
| `NO PUBLISH Migration - Homepage Popup Settings.sql` (Run 12, M1) | ✅ Executed. |
| `NO PUBLISH Migration - Product Cost and Inventory Valuation.sql` (Run 12, M3) | ✅ Executed. |
| `NO PUBLISH Database Schema.sql`, shade-pricing and create_order-fix migrations (Runs 1–12 chain) | ✅ Executed. |

## 2. Execution order for a FRESH database

1. `NO PUBLISH Database Schema.sql`
2. `NO PUBLISH Migration - Shade Pricing and Flash Sale.sql`
3. `NO PUBLISH Migration - Fix create_order Function.sql`
4. `NO PUBLISH Migration - Homepage Popup Settings.sql` (M1)
5. `NO PUBLISH Migration - Product Cost and Inventory Valuation.sql` (M3)
6. `NO PUBLISH Migration - Wheel of Fortune.sql` (M2)
7. `NO PUBLISH Migration - Wheel Enhancements and Order Spin.sql` (M13)
8. `NO PUBLISH Migration - Homepage Category Caption.sql` (M15)
9. `NO PUBLISH Migration - Promo Ribbon Settings.sql`
10. `NO PUBLISH Migration - Shade Price Display and Flash Sale Data Flow.sql`
11. `NO PUBLISH Migration - Storage Cleanup Log.sql`
12. `NO PUBLISH Migration - Public Read Grants and Policies.sql`
13. `NO PUBLISH Migration - Theme Customization.sql` (Run 16)
14. `NO PUBLISH Migration - Preset Descriptions.sql` (Run 17)
15. `NO PUBLISH Migration - Corrective Settings Columns.sql` (Run 18)
16. `NO PUBLISH Migration - Corrective Demo Cleanup Function.sql` (Run 19)
17. `NO PUBLISH Migration - Product Manual Ordering.sql` (Run 20)
18. `NO PUBLISH Migration - Social Sharing Settings.sql` (Run 20)

pgcrypto is NEVER needed (Run 14.1 correction).

## 3. Edge Functions (NOT SQL)

SQL Editor work does not deploy Edge Functions. `wheel-spin` and `create-order`
are deployed; `storage-cleanup` still needs one command (see
`NO PUBLISH - Edge Function Audit (Run 15).md`):

```bash
npx supabase functions deploy storage-cleanup
```

## 3. Edge Functions (NOT SQL)

SQL Editor work does not deploy Edge Functions. `wheel-spin` and `create-order`
are deployed; `storage-cleanup` still needs one command (see
`NO PUBLISH - Edge Function Audit (Run 15).md`):

```bash
npx supabase functions deploy storage-cleanup
```

## 3. Edge Functions (NOT SQL)

SQL Editor work does not deploy Edge Functions. `wheel-spin` and `create-order`
are deployed; `storage-cleanup` still needs one command (see
`NO PUBLISH - Edge Function Audit (Run 15).md`):

```bash
npx supabase functions deploy storage-cleanup
```

## 3. Edge Functions (NOT SQL)

SQL Editor work does not deploy Edge Functions. `wheel-spin` and `create-order`
are deployed; `storage-cleanup` still needs one command (see
`NO PUBLISH - Edge Function Audit (Run 15).md`):

```bash
npx supabase functions deploy storage-cleanup
```

## 4. Verification queries (read-only, safe)

```sql
-- a) Run 17: preset descriptions
select column_name from information_schema.columns
  where table_name='theme_presets' and column_name='description';

-- b) Run 16: theme column + presets table
select column_name, data_type from information_schema.columns
  where table_name in ('site_settings','theme_presets')
    and column_name in ('theme_config','config','name','description')
  order by table_name, column_name;
select theme_config from site_settings where id = 1;

-- c) Settings fields (all must exist — verified by scripts/test_run17_migrations.mjs)
select column_name from information_schema.columns where table_name='site_settings'
  and column_name in ('promo_ribbon_enabled','show_shade_prices','shipping_fee','whatsapp_message_en');
select column_name from information_schema.columns where table_name='homepage_settings'
  and column_name in ('flash_title_en','home_categories_sub_ar');

-- d) Run 15: caption columns
select id, home_categories_sub_en, home_categories_sub_ar from homepage_settings;

-- e) Run 14.1: wheel_spin is pgcrypto-free
select pg_get_functiondef('public.wheel_spin(uuid,text,uuid,text,boolean)'::regprocedure);
```

## 5. Dependencies & order

M16 depends only on `site_settings` (original schema) and `public.is_admin()`
(original schema). No other object is touched. Fresh installs: §2.

## 5. Dependencies & order

M16 depends only on `site_settings` (original schema) and `public.is_admin()`
(original schema). No other object is touched. Fresh installs: §2.

## 6. Security notes

- The theme configuration contains ONLY color values — no secrets, no PII.
- `theme_presets` is admin-only via `is_admin()`; verified in PGlite
  (`scripts/test_run16_migrations.mjs`, 21/21): anon denied read/write on
  presets, public read of the active config intact, admin CRUD works.
- The Default Theme is immutable IN CODE (`theme.js` THEME_DEFAULTS + CSS
  fallbacks) — no database value can overwrite it.
