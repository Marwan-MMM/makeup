/* ============================================================
   Blush Beauty — product.js
   Product details: gallery, prices with discount display,
   stock-aware quantity selector, add to cart / wishlist,
   related products, and colour shades.

   Shades: one product may expose several colour variations
   (product_shades). Each shade has independent stock and its own
   image gallery; selecting a shade swaps the entire gallery to
   that shade's images, caps the quantity by that shade's stock
   and stores the shade on the cart line. Products without shades
   keep the exact previous behaviour. Quantity is re-validated
   server-side at order time.
   ============================================================ */
(function () {
  'use strict';

  var UI = window.UI, DB = window.DB, I = window.I18N;

  var product = null;
  var shades = [];       /* active shades of this product (mapped) */
  var shade = null;      /* currently selected shade or null */
  var selectedImg = 0;   /* index inside the active gallery */
  var qty = 1;

  function idFromUrl() {
    var u = new URLSearchParams(window.location.search);
    return u.get('id') || '';
  }

  function shadeParam() {
    var u = new URLSearchParams(window.location.search);
    return u.get('shade');
  }

  /* Unknown / deactivated product id (bad link, deleted product):
     replace the skeleton with a friendly empty state instead of
     crashing with a ReferenceError (the old catch called a function
     that never existed). */
  function notFound() {
    var root = document.getElementById('pdp-root');
    if (!root) return;
    root.innerHTML = '<div class="pdp-notfound" style="text-align:center;padding:64px 16px">' +
      '<h1 class="pdp-name" style="margin-bottom:8px">' + UI.esc(I.t('pdp_not_found_title')) + '</h1>' +
      '<p style="color:var(--ink-2);margin-bottom:20px">' + UI.esc(I.t('pdp_not_found_text')) + '</p>' +
      '<a class="btn btn-primary b-continue-filled" href="shop.html">' + UI.esc(I.t('continue_shopping')) + '</a>' +
      '</div>';
    document.title = (window.BB_BRAND && BB_BRAND.brandName(BB_BRAND.cached(), I.lang)) || 'Blush Beauty';
  }

  function render() {
    var id = idFromUrl();
    if (!id) { notFound(); return; }

    /* Product + settings load TOGETHER: the Store Configuration switch
       "Show Individual Shade Prices" must be settled before the shade
       buttons first paint (settings are cached, so this adds no extra
       round trip on most pages). */
    Promise.all([
      DB.getProduct(id),
      DB.getSettings().catch(function () { return {}; })
    ]).then(function (res) {
      var p = res[0];
      if (!p) { notFound(); return Promise.reject(new Error('not-found')); }
      product = p;
      qty = 1;
      selectedImg = 0;
      shade = null;
      UI.registerShareProduct(p); /* for the PDP share button */
      var bn = (window.BB_BRAND && BB_BRAND.brandName(BB_BRAND.cached(), I.lang)) || 'Blush Beauty';
      document.title = p.nameEn + ' | ' + bn;
      /* Shades load independently: if the shades migration has not run
         yet (or the product simply has none) the PDP works unchanged. */
      return DB.getShades(p.id).catch(function () { return []; });
    }).then(function (list) {
      shades = list || [];
      pickInitialShade();
      drawPdp();
      return DB.getRelated(product, 4);
    }).then(function (related) {
      if (!related || !related.length) return;
      var sec = document.getElementById('section-related');
      sec.hidden = false;
      document.getElementById('related-row').innerHTML = related.map(UI.productCard).join('');
    }).catch(function (err) {
      if (err && err.message === 'not-found') return;
      UI.toast(err.message || I.t('error_generic'), 'error');
      notFound();
    });
  }

  function pickInitialShade() {
    if (!shades.length) return;
    var wanted = shadeParam();
    if (wanted !== null && wanted !== '') {
      shade = shades.find(function (s) {
        return String(s.number) === wanted || s.id === wanted;
      }) || null;
    }
    if (!shade && shades.length === 1) {
      shade = shades[0]; /* single available shade: select automatically */
    }
    /* Run 24 (MOBILE ONLY): a shaded product must never open on a dead
       end. Without a preselection the stock line reads "select a shade
       first" and both add-to-cart buttons sit disabled — which on a
       phone reads as the product being sold out even when shades are in
       stock. Two mobile cases are fixed here:
       1. multi-shade products open with the first PURCHASABLE shade
          preselected, so the stock line and the CTA show real
          availability immediately;
       2. a deep link / URL param pointing at an OUT-OF-STOCK shade
          switches to the first purchasable shade instead of presenting
          the whole product as out of stock — one unavailable shade must
          never mark the entire product sold out.
       Availability always comes from the per-shade stock (the same
       effective-stock rule used app-wide); shade-less products and the
       desktop flow are untouched (desktop keeps the neutral
       "select a shade" state it has always had). */
    if (window.innerWidth < 900) {
      var purch = function (s) { return !!(s && s.stock > 0); };
      if (shades.some(purch) && (!shade || !purch(shade))) {
        shade = shades.find(purch) || shade;
      }
    }
    if (shade) selectedImg = 0;
  }

  function hasShades() { return shades.length > 0; }

  /* Images of the active gallery: the selected shade's images when a
     shade with images is selected; otherwise the product's own images
     (also the fallback for a shade without images — never another
     shade's images). */
  function galleryImages() {
    var p = product;
    if (shade && shade.images.length) {
      return shade.images.map(function (im) { return im.url; }).filter(Boolean);
    }
    return p.images || [];
  }

  function shadeName(s) {
    return I.lang === 'ar' ? (s.nameAr || s.nameEn) : (s.nameEn || s.nameAr);
  }

  function shadeLineLabel(s) {
    var name = shadeName(s);
    return I.t('shade_numbered', { n: s.number }) + (name ? ' \u2014 ' + name : '');
  }

  /* Individual shade pricing: a shade with its own DB price IS the
     selling price for that selection (the product discount never
     stacks on top, so nothing is discounted twice). Shades without an
     individual price keep the product's live-discount price. drawPdp()
     re-renders on every shade switch, so the displayed price follows
     the selection immediately. */
  function priceOverride() {
    return !!(shade && DB.shadePriceOverride(product, shade));
  }
  function displayPrice() {
    return priceOverride() ? Number(shade.price) : product.finalPrice;
  }

  /* Stock label for shaded products follows the selected shade. */
  function currentStock() {
    return shade ? shade.stock : (product ? product.stock : 0);
  }

  function stockLine() {
    var p = product;
    if (hasShades() && !shade) {
      /* Run 24 (MOBILE ONLY): with no shade preselected yet the neutral
         "select a shade first" line still makes sense — EXCEPT when the
         whole product is sold out (every active shade at zero). There the
         label must say Out of stock (the card badge already does), never
         a soft prompt. Desktop keeps its exact previous wording. */
      if (DB.effectiveStock(p) <= 0 && window.innerWidth < 900) {
        return '<p class="pdp-stock is-out"><span class="stock-dot dot-out"></span>' + UI.esc(I.t('out_of_stock')) + '</p>';
      }
      return '<p class="pdp-stock"><span class="stock-dot dot-low"></span>' + UI.esc(I.t('shade_required')) + '</p>';
    }
    var stock = currentStock();
    if (stock <= 0) {
      return '<p class="pdp-stock is-out"><span class="stock-dot dot-out"></span>' + I.t('out_of_stock') + '</p>';
    }
    /* Shade stock quantities stay private unless the shade reaches its
       own low-stock alert level (per-shade threshold). */
    if (stock <= (shade ? shade.lowThreshold : p.lowThreshold)) {
      return '<p class="pdp-stock"><span class="stock-dot dot-low"></span>' + I.t('low_stock', { n: stock }) + '</p>';
    }
    return '<p class="pdp-stock"><span class="stock-dot dot-ok"></span>' + I.t('in_stock') + '</p>';
  }

  function shadeSectionHtml() {
    if (!hasShades()) return '';
    /* Prices show only when the shades' selling prices differ AND the
       Store Configuration switch "Show Individual Shade Prices" is on. */
    var showPrices = DB.shadePriceDisplay(product);
    var btns = shades.map(function (s) {
      var selectable = s.stock > 0;
      var cls = 'shade-btn' + (shade && shade.id === s.id ? ' active' : '') + (selectable ? '' : ' is-out');
      /* Per-shade low-stock alert: show the remaining quantity ONLY
         when the shade reaches its own threshold; out-of-stock shades
         are already flagged separately. */
      var low = selectable && s.stock <= s.lowThreshold
        ? '<span class="shade-btn-low">' + UI.esc(I.t('low_stock', { n: s.stock })) + '</span>' : '';
      var price = showPrices
        ? '<span class="shade-btn-price num">' + UI.esc(UI.money(DB.shadeUnitPrice(product, s))) + '</span>' : '';
      var aria = shadeLineLabel(s) +
        (price ? ' \u00b7 ' + UI.money(DB.shadeUnitPrice(product, s)) : '') +
        (low ? ' \u00b7 ' + I.t('low_stock', { n: s.stock }) : '') +
        (selectable ? '' : ' \u00b7 ' + I.t('shade_unavailable'));
      return '<button type="button" class="' + cls + '" data-shade-id="' + UI.esc(s.id) + '"' +
        (selectable ? '' : ' disabled aria-disabled="true"') +
        ' aria-pressed="' + (shade && shade.id === s.id ? 'true' : 'false') + '"' +
        ' aria-label="' + UI.esc(aria) + '">' +
        '<span class="shade-btn-num num">' + UI.esc(s.number) + '</span>' +
        (shadeName(s) ? '<span class="shade-btn-name">' + UI.esc(shadeName(s)) + '</span>' : '') +
        price +
        low +
        (selectable ? '' : '<span class="shade-btn-out">' + I.t('shade_unavailable') + '</span>') +
        '</button>';
    }).join('');
    /* Selected-shade line: quantities appear only when the shade is low
       or out of stock (per-shade low-stock alert level). */
    var label = shade
      ? '<p class="shade-selected">' + UI.esc(shadeLineLabel(shade)) +
        (shade.stock <= 0
          ? ' \u00b7 <span class="num">' + UI.esc(I.t('shade_unavailable')) + '</span>'
          : (shade.stock <= shade.lowThreshold
            ? ' \u00b7 <span class="num">' + UI.esc(I.t('low_stock', { n: shade.stock })) + '</span>'
            : '')) +
        '</p>'
      : '';
    return '<div class="pdp-shades">' +
      '<p class="overline pdp-shades-title">' + I.t('shades_title') + '</p>' +
      '<div class="shade-btns">' + btns + '</div>' +
      label +
      '</div>';
  }

  function drawPdp() {
    var p = product;
    var root = document.getElementById('pdp-root');
    var rootSec = document.getElementById('pdp-root');

    /* breadcrumb tail — REPLACED on every draw: drawPdp re-renders on
       each shade selection, and the previous insertAdjacentHTML here
       APPENDED "Category / Product" again for every switch, so three
       shade clicks produced three duplicated breadcrumb segments. The
       static Home/Shop anchors stay untouched; only this tail span is
       rewritten, in both LTR and RTL. */
    var bc = document.getElementById('pdp-breadcrumb');
    var bcTail = document.getElementById('pdp-breadcrumb-tail');
    if (!bcTail) {
      bcTail = document.createElement('span');
      bcTail.id = 'pdp-breadcrumb-tail';
      bc.appendChild(bcTail);
    }
    var catName = I.lang === 'ar' ? (p.catNameAr || p.catNameEn || '') : (p.catNameEn || p.catNameAr || '');
    bcTail.innerHTML = (catName
      ? '<span class="sep">/</span><a href="shop.html?cat=' + UI.esc(p.catSlug) + '">' + UI.esc(catName) + '</a>'
      : '') +
      '<span class="sep">/</span><span>' + UI.esc(DB.locName(p)) + '</span>';

    var images = galleryImages();
    var out = hasShades() ? (!shade || shade.stock <= 0) : (p.stock <= 0);
    var purchasable = !out;
    var wished = UI.Wish.has(p.id);
    var max = Math.max(1, hasShades() && shade ? shade.stock : p.stock);

    var gallery = '' +
      '<div class="pdp-gallery">' +
      '<div class="pdp-main-img">' + mainImage(images) + '</div>' +
      (images.length > 1 ? '<div class="pdp-thumbs">' + images.map(function (src, i) {
        return '<button type="button" class="pdp-thumb' + (i === selectedImg ? ' active' : '') + '" data-img="' + i + '">' +
          '<img src="' + UI.esc(src) + '" alt="' + UI.esc(DB.locName(p)) + '"></button>';
      }).join('') + '</div>' : '') +
      '</div>';

    var info = '' +
      '<div class="pdp-info">' +
      '<p class="pdp-cat">' + UI.esc(UI.catLabel(p)) + '</p>' +
      '<h1 class="pdp-name">' + UI.esc(DB.locName(p)) + '</h1>' +
      '<div class="pdp-prices">' +
      '<span class="price-now">' + UI.money(displayPrice()) + '</span>' +
      /* Discount display — computed from the SELECTED shade's effective
         selling price, never a frozen product-level number:
           pct    = round((base price - effective price) / base price * 100)
           saved  = base price - effective price
         The effective price is the shade's own price when one is set
         (it REPLACES the product discount — never stacked) or the
         product's live-discount price otherwise. The badge, struck
         original price and savings re-render on every shade switch, so
         differently priced shades each show their own percentage (e.g.
         base 150 with shades 85/90/100/110 -> 43/40/33/27% OFF). When
         the effective price is not below the base price there is no
         discount and no badge is shown. */
      (function () {
        var eff = displayPrice();
        var base = p.price;
        if (!(base > 0) || !(eff < base)) return '';
        var pct = Math.round(((base - eff) / base) * 100);
        return '<span class="badge badge-off">' + I.t('off_badge', { p: pct }) + '</span>' +
          '<span class="price-old">' + UI.money(base) + '</span>' +
          '<span class="pdp-save">' + I.t('save_amount', { amount: UI.money(base - eff) }) + '</span>';
      })() +
      (priceOverride() ? '<span class="pdp-shade-price-note">' + UI.esc(I.t('shade_price_note')) + '</span>' : '') +
      '</div>' +
      stockLine() +
      (out ? '<p class="muted small">' + I.t('pdp_out_note') + '</p>' : '') +
      shadeSectionHtml() +
      '<div class="pdp-actions">' +
      (purchasable ? UI.qtyStepperHtml(qty, max, 'pdp') : '') +
      '<button type="button" class="btn btn-primary b-add-cart" id="pdp-add"' + (purchasable ? '' : ' disabled') + '>' + UI.icon('bag', 16) + I.t('add_to_cart') + '</button>' +
      '<button type="button" class="btn btn-ghost b-pdp-wish" id="pdp-wish">' + UI.icon(wished ? 'heartFill' : 'heart', 16) +
      '<span id="pdp-wish-label">' + (wished ? I.t('pdp_in_wish') : I.t('pdp_add_wish')) + '</span></button>' +
      '<button type="button" class="btn btn-ghost b-pdp-share" id="pdp-share" data-share-id="' + UI.esc(p.id) + '">' + UI.icon('share', 16) +
      '<span>' + I.t('share_product') + '</span></button>' +
      '</div>' +
      '<div class="pdp-desc">' + UI.esc(DB.locDesc(p)) + '</div>' +
      '<div class="pdp-attrs">' +
      '<div class="row"><b>' + I.t('pdp_stock') + '</b><span>' + stockLine() + '</span></div>' +
      (shade ? '<div class="row"><b>' + I.t('shade_label') + '</b><span>' + UI.esc(shadeLineLabel(shade)) + '</span></div>' : '') +
      '</div>' +
      '</div>';

    rootSec.querySelector('.pdp-layout').innerHTML = gallery + info;

    /* sticky mobile CTA */
    var oldSticky = document.getElementById('pdp-sticky');
    if (oldSticky) oldSticky.remove();
    var sticky = document.createElement('div');
    sticky.className = 'pdp-sticky-cta';
    sticky.id = 'pdp-sticky';
    sticky.innerHTML =
      '<span class="sticky-price">' + UI.money(displayPrice()) + '</span>' +
      '<button type="button" class="btn btn-primary b-add-cart" id="pdp-add-sticky"' + (purchasable ? '' : ' disabled') + '>' + I.t('add_to_cart') + '</button>';
    document.body.appendChild(sticky);

    wireGallery();
    wireShadeButtons();
    wireActions();
    applyShadeBtnTone();
  }

  /* Run 23: readable label on the SELECTED shade button. The active
     background is a theme token (any light, dark, pastel or saturated
     color the admin picks), and the old stylesheet hardcoded the label
     to the brand pink — invisible on pink/burgundy backgrounds. The
     label color is now chosen per selected button by WCAG contrast
     among the theme's active-text token, white and the brand ink, and
     published as a custom property the CSS consumes. */
  function applyShadeBtnTone() {
    document.querySelectorAll('.shade-btn').forEach(function (b) {
      if (!b.classList.contains('active')) { b.style.removeProperty('--t-shade-active-fg'); return; }
      var cs = getComputedStyle(b);
      /* backgroundColor resolves the --t-btn-shade-active-bg token chain */
      var bg = cs.backgroundColor;
      var themeText = (cs.getPropertyValue('--t-btn-shade-active-text') || '').trim();
      b.style.setProperty('--t-shade-active-fg', UI.toneFor(bg, [themeText, '#FFFFFF', '#2C2823']));
    });
  }

  function mainImage(images) {
    var p = product;
    if (images && images.length) {
      return '<img id="pdp-main-src" src="' + UI.esc(images[selectedImg] || images[0]) + '" alt="' + UI.esc(DB.locName(p)) + '">';
    }
    return UI.phHtml(DB.locName(p), UI.seedOf(p));
  }

  function wireGallery() {
    document.querySelectorAll('.pdp-thumb').forEach(function (b) {
      b.addEventListener('click', function () {
        showImage(Number(b.dataset.img));
      });
    });
    wireSwipe();
  }

  /* Run 23: one image-swap path for thumbnails AND swipes — swaps the
     main image, syncs the active thumbnail and optionally plays a short
     directional slide so swiping feels like a modern shopping app. */
  function showImage(i, dir) {
    var imgs = galleryImages();
    if (!imgs || !imgs.length) return;
    var next = Math.max(0, Math.min(imgs.length - 1, i));
    if (next === selectedImg && !dir) return;
    selectedImg = next;
    var holder = document.querySelector('.pdp-main-img');
    if (holder) {
      holder.innerHTML = mainImage(imgs);
      if (dir) {
        var img = document.getElementById('pdp-main-src');
        if (img) {
          img.classList.add(dir === 'next' ? 'pdp-swipe-next' : 'pdp-swipe-prev');
          img.addEventListener('animationend', function () {
            img.classList.remove('pdp-swipe-next', 'pdp-swipe-prev');
          }, { once: true });
        }
      }
    }
    document.querySelectorAll('.pdp-thumb').forEach(function (x) {
      x.classList.toggle('active', Number(x.dataset.img) === selectedImg);
    });
  }

  /* Run 23: native touch swipe on the mobile product gallery. Swipe
     left = next image, swipe right = previous (clamped at the ends).
     The gesture only claims the interaction once the movement is clearly
     horizontal (first-intent lock at 10px), ignores two-finger pinch
     zoom, ignores sub-threshold jitters (<40px or >800ms), and never
     runs on desktop. Vertical intent keeps native page scrolling. */
  function wireSwipe() {
    var holder = document.querySelector('.pdp-main-img');
    if (!holder) return;
    var startX = 0, startY = 0, startT = 0, locked = null;
    holder.addEventListener('touchstart', function (e) {
      if (e.touches.length > 1) { locked = null; return; } /* pinch zoom */
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startT = Date.now();
      locked = null;
    }, { passive: true });
    holder.addEventListener('touchmove', function (e) {
      if (e.touches.length > 1) { locked = null; return; }
      var dx = e.touches[0].clientX - startX;
      var dy = e.touches[0].clientY - startY;
      /* first-intent lock: whichever axis crosses 10px first owns the gesture */
      if (locked === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      /* horizontal swipe: stop the page from scrolling under the thumb */
      if (locked === 'x' && e.cancelable) e.preventDefault();
    }, { passive: false });
    holder.addEventListener('touchend', function (e) {
      if (locked !== 'x') return;
      var t = e.changedTouches[0];
      var dx = t.clientX - startX;
      var dt = Date.now() - startT;
      if (Math.abs(dx) >= 40 && dt < 800) {
        showImage(selectedImg + (dx < 0 ? 1 : -1), dx < 0 ? 'next' : 'prev');
      }
    });
  }

  function wireShadeButtons() {
    document.querySelectorAll('.shade-btn').forEach(function (b) {
      if (b.disabled) return;
      b.addEventListener('click', function () {
        var s = shades.find(function (x) { return x.id === b.dataset.shadeId; });
        if (!s || s.stock <= 0) return;
        shade = s;
        selectedImg = 0;
        qty = 1;
        /* Keep the shade in the URL so sharing / reloading preserves
           the exact selection (PDP share shares the current URL). */
        var u = new URLSearchParams(window.location.search);
        u.set('shade', String(s.number));
        try { history.replaceState(null, '', window.location.pathname + '?' + u.toString()); } catch (e) { /* ignore */ }
        drawPdp();
      });
    });
  }

  function wireActions() {
    var p = product;
    UI.wireQtySteppers(document.getElementById('pdp-root'), function (v) { qty = v; });

    function addToCart() {
      if (!product) return;
      if (hasShades() && !shade) {
        UI.toast(I.t('shade_required'), 'info');
        var sec = document.querySelector('.pdp-shades');
        if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      var stock = hasShades() && shade ? shade.stock : p.stock;
      if (stock <= 0) return;
      var cap = Math.min(qty, stock);
      if (cap < qty) {
        UI.toast(I.t('cart_max_stock', { n: stock }), 'info');
      }
      /* Cart line identity = product id + shade id (null when the
         product has no shades). The shade snapshot keeps the label and
         thumbnail correct inside the cart. */
      UI.Cart.add(p.id, cap, shade ? {
        id: shade.id,
        number: shade.number,
        nameEn: shade.nameEn,
        nameAr: shade.nameAr,
        /* Individual shade price snapshot for the cart line display */
        price: shade.price,
        img: shade.images.length ? shade.images[0].url : ''
      } : null);
      UI.toast(I.t('added_cart'), 'ok');
    }

    ['pdp-add', 'pdp-add-sticky'].forEach(function (bid) {
      var b = document.getElementById(bid);
      if (b) b.addEventListener('click', addToCart);
    });

    var wishBtn = document.getElementById('pdp-wish');
    if (wishBtn) {
      wishBtn.addEventListener('click', function () {
        var added = UI.Wish.toggle(product.id);
        wishBtn.querySelector('svg').outerHTML = UI.icon(added ? 'heartFill' : 'heart', 16);
        document.getElementById('pdp-wish-label').textContent = added ? I.t('pdp_in_wish') : I.t('pdp_add_wish');
      });
    }

    document.addEventListener('wish:toggled', function (e) {
      if (product && e.detail.id === product.id) {
        var btn = document.getElementById('pdp-wish');
        if (btn) {
          btn.querySelector('svg').outerHTML = UI.icon(e.detail.added ? 'heartFill' : 'heart', 16);
          document.getElementById('pdp-wish-label').textContent = e.detail.added ? I.t('pdp_in_wish') : I.t('pdp_add_wish');
        }
      }
    });
  }

  UI.boot({ rerender: function () {
    /* language switch: redraw breadcrumb tail and full PDP */
    var bc = document.getElementById('pdp-breadcrumb');
    if (bc) {
      bc.innerHTML = '<a href="index.html" data-i18n="pdp_breadcrumb_home"></a><span class="sep">/</span>' +
        '<a href="shop.html" data-i18n="pdp_breadcrumb_shop"></a>';
    }
    if (product) drawPdp();
  } });
  render();
})();
