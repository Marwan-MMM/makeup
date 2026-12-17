/* ============================================================
   Khayal — Run 19: brand.js
   Centralized dynamic brand identity for EVERY storefront page:
     * browser tab title  -> "<Page> | <configured business name>"
       (Arabic brand name when the UI language is Arabic)
     * favicon            -> uploaded brand logo, or a generated
       initial-letter icon of the configured name (never a hardcoded B)
     * zero-flash: the saved settings are cached in localStorage by
       supabase-client.getSettings and applied SYNCHRONOUSLY on every
       page load, so "Blush Beauty" never flashes before "Leyl Store".
   Single source of truth: Brand Settings. No hardcoded names — when no
   custom name is configured the original defaults apply.
   ============================================================ */
(function () {
  'use strict';
  var CACHE = 'bb_settings_cache';

  function cached() {
    try {
      var raw = localStorage.getItem(CACHE);
      var s = raw ? JSON.parse(raw) : null;
      return (s && typeof s === 'object') ? s : null;
    } catch (e) { return null; }
  }
  function brandName(s, lang) {
    if (!s) return null;
    var en = s.brand_name_en || s.brand_name_ar || null;
    var ar = s.brand_name_ar || s.brand_name_en || null;
    return lang === 'ar' ? ar : en;
  }
  function lang() {
    return (document.documentElement.lang || 'en').indexOf('ar') === 0 ? 'ar' : 'en';
  }
  function applyTitle(s, l) {
    var name = brandName(s, l);
    if (!name) return; /* no settings yet: keep the page's default title */
    var t = String(document.title || '');
    /* page part = everything before the LAST brand separator; the separator
       may be "|" (preferred) or the legacy "—" */
    var m = t.split(/\s*[|\u2014]\s*/);
    var page = m.length > 1 ? m.slice(0, -1).join(' | ') : '';
    var next = page ? page + ' | ' + name : name;
    if (document.title !== next) document.title = next;
  }
  function applyFavicon(s, l) {
    var link = document.querySelector('link[rel="icon"]') || document.querySelector('link[rel="shortcut icon"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'icon');
      document.head.appendChild(link);
    }
    var logo = s && s.logo_url ? String(s.logo_url) : '';
    var href;
    if (logo) {
      /* uploaded logo; cache-busted so a changed logo is never stale.
         Run 37: cache-busting only applies to http(s) URLs — appending
         "?v=…" to a data: URI corrupts it. Data-URI logos render as-is. */
      href = logo.indexOf('data:') === 0
        ? logo
        : logo + (logo.indexOf('?') > -1 ? '&' : '?') + 'v=bb19';
    } else {
      var name = brandName(s, l) || 'Khayal';
      var ch = Array.from(String(name).trim())[0] || 'B';
      href = 'data:image/svg+xml,' +
        "%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E" +
        "%3Crect width='64' height='64' fill='%23F1E4E2'/%3E" +
        "%3Ctext x='32' y='44' font-family='Georgia,serif' font-size='36' fill='%232C2823' text-anchor='middle'%3E" +
        encodeURIComponent(ch) + '%3C/text%3E%3C/svg%3E';
    }
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  }
  /* ---------- Run 20: social sharing metadata (og/twitter) ----------
     Static defaults live in each page's <head> for crawlers; here the
     CONFIGURED sharing text/language updates the tags for browsers and
     in-app previews. WhatsApp/Facebook crawlers do not run JavaScript:
     they read the STATIC defaults unless the page is regenerated at
     deploy time — the admin Settings preview explains this limitation. */
  function setMeta(attr, key, content) {
    var el = document.querySelector('meta[' + attr + '="' + key + '"]');
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }
    if (el.getAttribute('content') !== content) el.setAttribute('content', content);
  }
  function applyShareMeta(s, l) {
    var name = brandName(s, l) || 'Khayal';
    var t = String(document.title || '');
    var m = t.split(/\s*[|\u2014]\s*/);
    var page = m.length > 1 ? m.slice(0, -1).join(' | ') : '';
    var shareTitle = (l === 'ar' ? (s.share_title_ar || s.share_title_en || '') : (s.share_title_en || s.share_title_ar || '')) ||
      (page ? page + ' \u2014 ' + name : name);
    var shareDesc = (l === 'ar' ? (s.share_desc_ar || s.share_desc_en || '') : (s.share_desc_en || s.share_desc_ar || ''));
    var img = s.share_image_url || '';
    setMeta('property', 'og:title', shareTitle);
    setMeta('property', 'og:site_name', name);
    if (shareDesc) setMeta('property', 'og:description', shareDesc);
    setMeta('property', 'og:url', window.location.origin + window.location.pathname);
    if (img) {
      setMeta('property', 'og:image', img);
      setMeta('name', 'twitter:image', img);
    }
    setMeta('name', 'twitter:title', shareTitle);
    if (shareDesc) setMeta('name', 'twitter:description', shareDesc);
  }
  function applyAll() {
    var s = cached();
    if (!s) return;
    var l = lang();
    applyTitle(s, l);
    applyFavicon(s, l);
    applyShareMeta(s, l);
  }

  /* 1. synchronous apply: brand.js loads in <head> after <title>, so the
        cached brand is in the tab before first paint — no default flash */
  applyAll();
  document.addEventListener('DOMContentLoaded', applyAll);
  /* 2. language switch (translations.js dispatches bb:lang) */
  window.addEventListener('bb:lang', applyAll);
  /* 3. settings refresh (supabase-client dispatches bb:settings) */
  window.addEventListener('bb:settings', applyAll);
  /* 4. after DB is ready, confirm with live settings (admin edits propagate) */
  function refresh() {
    if (window.DB && DB.getSettings) {
      DB.getSettings().then(function () { applyAll(); }).catch(function () { /* offline: cache wins */ });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh);
  else refresh();

  /* expose for main.js (wordmark) and product.js (titles) */
  window.BB_BRAND = {
    cached: cached,
    brandName: brandName,
    applyTitle: applyTitle,
    applyFavicon: applyFavicon,
    applyShareMeta: applyShareMeta,
    applyAll: applyAll
  };
})();
