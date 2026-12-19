/* ============================================================
   Khayal — checkout.js
   Guest checkout. Collects contact + Egyptian governorate +
   address + the payment method. Order creation goes through the
   secure backend path (Edge Function / create_order database
   function) which re-validates stock and recalculates every total
   server-side — the browser never sends amounts.
   Run 29: the mandatory 50% InstaPay deposit system (screenshot
   upload, verification, remaining-balance tracking) is REMOVED.
   Payment methods: Cash on Delivery, or online card (Visa /
   Mastercard / Meeza) which activates only with a real gateway —
   on the live deployment the card options stay DISABLED with an
   honest notice until NO PUBLISH - PAYMENT GATEWAY INTEGRATION (Run 29).md steps are
   completed. In DEMO mode a clearly-labelled simulation (no card
   data collected) exercises the flow end to end.
   ============================================================ */
(function () {
  'use strict';

  var UI = window.UI, DB = window.DB, I = window.I18N;

  var rows = [];
  var shippingFee = 0;
  var submitting = false;

  function fillGovernorates() {
    var sel = document.getElementById('f-gov');
    I.GOVS.forEach(function (g) {
      var opt = document.createElement('option');
      opt.value = g[0];
      opt.textContent = I.lang === 'ar' ? g[1] : g[0];
      sel.appendChild(opt);
    });
  }

  /* ---------- Run 12: wheel coupon (validate preview only) ---------- */
  var appliedCoupon = null;
  function setCouponMsg(text, okClass) {
    var el = document.getElementById('co-coupon-msg');
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    el.classList.toggle('coupon-ok', !!okClass);
    el.classList.toggle('coupon-err', !okClass);
  }
  function wireCoupon() {
    var input = document.getElementById('co-coupon');
    var btn = document.getElementById('co-coupon-apply');
    if (!input || !btn) return;
    input.placeholder = I.t('coupon_ph');
    btn.textContent = I.t('coupon_apply');
    btn.addEventListener('click', function () {
      var code = input.value.trim();
      if (!code) {
        appliedCoupon = null;
        drawSummary();
        setCouponMsg(I.t('coupon_err_empty'));
        return;
      }
      btn.disabled = true;
      DB.validateCoupon(code).then(function (res) {
        btn.disabled = false;
        if (!res || !res.valid) {
          appliedCoupon = null;
          drawSummary();
          setCouponMsg(res && res.reason ? res.reason : I.t('coupon_err_generic'));
          return;
        }
        appliedCoupon = res;
        drawSummary();
        var msg;
        if (res.discount_type === 'percent') msg = I.t('coupon_ok_percent', { v: String(res.discount_value) });
        else if (res.discount_type === 'fixed') msg = I.t('coupon_ok_fixed', { m: UI.money(res.discount_value) });
        else if (res.discount_type === 'free_shipping') msg = I.t('coupon_ok_free');
        else msg = I.t('coupon_ok_gift');
        setCouponMsg(msg, true);
      }).catch(function (err) {
        btn.disabled = false;
        setCouponMsg(err && err.message ? err.message : I.t('coupon_err_generic'));
      });
    });
  }

  function render() {
    document.getElementById('co-empty-glyph').innerHTML = UI.icon('bag', 22);
    document.getElementById('sim-notice-icon').innerHTML = UI.icon('info', 16);
    fillGovernorates();
    wireCoupon();

    var items = UI.Cart.items();
    if (!items.length) {
      document.getElementById('checkout-root').querySelector('.checkout-layout').style.display = 'none';
      document.getElementById('co-empty').hidden = false;
      return;
    }
    document.getElementById('co-empty').hidden = true;

    var shadedIds = [];
    items.forEach(function (it) { if (it.shade && shadedIds.indexOf(it.id) === -1) shadedIds.push(it.id); });

    Promise.all([
      DB.getProducts({ ids: items.map(function (x) { return x.id; }), limit: 100, noLimit: true }),
      shadedIds.length
        ? Promise.all(shadedIds.map(function (pid) {
            return DB.getShades(pid).catch(function () { return []; });
          }))
        : Promise.resolve([])
    ]).then(function (res) {
      var prods = res[0].items;
      var shadesByProduct = {};
      res[1].forEach(function (list) {
        if (list.length) shadesByProduct[list[0].productId] = list;
      });
      rows = items.map(function (it) {
        var p = prods.find(function (x) { return x.id === it.id; });
        if (!p) return null;
        var shadeRow = null;
        if (it.shade && shadesByProduct[p.id]) {
          shadeRow = shadesByProduct[p.id].find(function (s) { return s.id === it.shade.id; }) || null;
          if (!shadeRow) return null;
        }
        var cap = shadeRow ? shadeRow.stock : p.stock;
        return { p: p, shade: it.shade || null, shadeRow: shadeRow, qty: Math.min(it.qty, cap) };
      }).filter(Boolean);
      if (!rows.length) {
        document.getElementById('co-empty').hidden = false;
        document.getElementById('checkout-root').querySelector('.checkout-layout').style.display = 'none';
        return;
      }
      drawSummary();
    })
      .catch(function (err) { UI.toast(err.message || I.t('error_generic'), 'error'); });
  }

  function shadeLabelOf(r) {
    var s = r.shadeRow;
    if (!s) return '';
    var name = I.lang === 'ar' ? (s.nameAr || s.nameEn) : (s.nameEn || s.nameAr);
    return I.t('shade_numbered', { n: s.number }) + (name ? ' \u2014 ' + name : '');
  }

  function drawSummary() {
    var host = document.getElementById('co-items');
    var subtotal = 0;
    host.innerHTML = rows.map(function (r) {
      /* Individual shade pricing: the line sells at the shade's own
         price when one is set; otherwise the product's discount logic. */
      var unit = DB.shadeUnitPrice(r.p, r.shadeRow);
      subtotal += unit * r.qty;
      var img = (r.shadeRow && r.shadeRow.images.length) ? r.shadeRow.images[0].url
        : (r.shade && r.shade.img ? r.shade.img : '');
      var thumb = img
        ? '<img src="' + UI.esc(img) + '" alt="" loading="lazy">'
        : UI.mediaHtml(r.p);
      return '<div class="summary-item">' +
        '<span class="thumb">' + thumb + '</span>' +
        '<span class="nm">' + UI.esc(DB.locName(r.p)) + ' <span class="q num">\u00d7 ' + r.qty + '</span>' +
        (r.shadeRow ? '<span class="summary-shade">' + UI.esc(shadeLabelOf(r)) + '</span>' : '') +
        '</span>' +
        '<span class="pr">' + UI.money(Math.round(unit * r.qty * 100) / 100) + '</span>' +
        '</div>';
    }).join('');
    subtotal = Math.round(subtotal * 100) / 100;

    /* Demo/production separation: preview items added while the site
       ran in demo mode stay visible (they resolve from the local
       catalog), but they can never be sent to the live order
       pipeline, whose product ids are UUIDs. */
    var hasDemoLines = rows.some(function (r) { return r.p.demo; });
    if (hasDemoLines && DB.mode === 'supabase') {
      var note = document.getElementById('co-demo-note');
      if (!note) {
        note = document.createElement('p');
        note.id = 'co-demo-note';
        note.className = 'co-demo-note';
        host.insertAdjacentElement('afterend', note);
      }
      note.innerHTML = UI.icon('alert', 14) + ' ' + UI.esc(I.t('co_demo_blocked'));
      note.hidden = false;
      var blockBtn = document.getElementById('place-order');
      if (blockBtn) blockBtn.disabled = true;
    } else {
      var note2 = document.getElementById('co-demo-note');
      if (note2) note2.hidden = true;
      var goBtn = document.getElementById('place-order');
      if (goBtn) goBtn.disabled = false;
    }

    DB.getSettings().then(function (s) {
      shippingFee = Number(s.shipping_fee) || 0;
      /* Run 12: coupon discount mirrors the server rule exactly
         (percent → subtotal × value; fixed → min(value, subtotal);
         free_shipping → shipping zeroed). Display only — create_order
         recomputes and enforces everything. */
      var couponDiscount = 0;
      var freeShipping = false;
      if (appliedCoupon) {
        if (appliedCoupon.discount_type === 'percent') couponDiscount = Math.round(subtotal * Number(appliedCoupon.discount_value || 0) / 100 * 100) / 100;
        else if (appliedCoupon.discount_type === 'fixed') couponDiscount = Math.min(Number(appliedCoupon.discount_value || 0), subtotal);
        else if (appliedCoupon.discount_type === 'free_shipping') freeShipping = true;
      }
      couponDiscount = Math.min(couponDiscount, subtotal);
      var chargedShipping = freeShipping ? 0 : shippingFee;
      var total = Math.round((subtotal - couponDiscount + chargedShipping) * 100) / 100;
      /* Product savings across cart lines (live discounts + cheaper
         shades vs the base price) shown as the discount row. */
      var discount = 0;
      rows.forEach(function (r) {
        var unit = DB.shadeUnitPrice(r.p, r.shadeRow);
        if (unit < r.p.price) discount += (r.p.price - unit) * r.qty;
      });
      discount = Math.round(discount * 100) / 100;
      document.getElementById('co-subtotal').textContent = UI.money(subtotal);
      document.getElementById('co-shipping').textContent = UI.money(chargedShipping);
      document.getElementById('co-total').textContent = UI.money(total);
      ipTotal = total; /* Run 36: InstaPay panel always shows the FULL total */
      lastTotal = total; /* Run 37: for the COD deposit split */
      updateCodDeposit(total, s); /* Run 37: COD deposit split (display only) */
      var discRow = document.getElementById('row-discount');
      discRow.hidden = !(discount > 0);
      document.getElementById('co-discount').textContent = '- ' + UI.money(discount);
      /* Run 12: coupon row */
      var cRow = document.getElementById('row-coupon');
      if (appliedCoupon && (couponDiscount > 0 || freeShipping)) {
        cRow.hidden = false;
        document.getElementById('co-coupon-label').textContent =
          I.t('coupon_row', { code: appliedCoupon.code });
        document.getElementById('co-coupon-discount').textContent =
          freeShipping && couponDiscount === 0 ? I.t('coupon_free') : '- ' + UI.money(couponDiscount);
      } else {
        cRow.hidden = true;
      }
    });
    document.getElementById('co-items-count').textContent = I.t('cart_items', {
      n: rows.reduce(function (a, r) { return a + r.qty; }, 0)
    });
  }

  /* ---------- validation ---------- */
  function setErr(field, msg) {
    var wrap = document.querySelector('[data-field="' + field + '"]');
    if (!wrap) return;
    var input = wrap.querySelector('.input');
    var err = wrap.querySelector('.field-error');
    if (msg) {
      if (input) input.classList.add('invalid');
      if (err) { err.textContent = msg; err.classList.add('show'); }
    } else {
      if (input) input.classList.remove('invalid');
      if (err) { err.textContent = ''; err.classList.remove('show'); }
    }
  }

  function validate() {
    var ok = true;
    var name = document.getElementById('f-name').value.trim();
    var phone = document.getElementById('f-phone').value.trim();
    var email = document.getElementById('f-email').value.trim();
    var gov = document.getElementById('f-gov').value;
    var city = document.getElementById('f-city').value.trim();
    var address = document.getElementById('f-address').value.trim();

    if (name.length < 3) { setErr('full_name', I.t('co_err_name')); ok = false; } else setErr('full_name', '');
    if (!/^01[0125][0-9]{8}$/.test(phone.replace(/[^0-9]/g, ''))) { setErr('phone', I.t('co_err_phone')); ok = false; } else setErr('phone', '');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setErr('email', I.t('co_err_email')); ok = false; } else setErr('email', '');
    if (!gov) { setErr('governorate', I.t('co_err_gov')); ok = false; } else setErr('governorate', '');
    if (city.length < 2) { setErr('city', I.t('co_err_city')); ok = false; } else setErr('city', '');
    if (address.length < 10) { setErr('address', I.t('co_err_address')); ok = false; } else setErr('address', '');
    return ok;
  }

  /* ---------- submission ---------- */
  function resetSubmit() {
    submitting = false;
    var btn = document.getElementById('place-order');
    if (btn) { btn.disabled = false; btn.textContent = I.t('co_place'); }
  }

  function placeOrder() {
    if (submitting) return;
    if (!validate()) {
      UI.toast(I.t('ad_required'), 'error');
      var firstBad = document.querySelector('.input.invalid');
      if (firstBad) firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!rows.length) return;
    /* Hard guard: demo ids must never reach the UUID-based order
       pipeline (defense in depth — the button is already disabled). */
    if (DB.mode === 'supabase' && rows.some(function (r) { return r.p.demo; })) {
      UI.toast(I.t('co_demo_blocked'), 'error');
      return;
    }

    var method = (document.querySelector('input[name="payment"]:checked') || {}).value;
    /* Run 39: the card gate follows the admin prototype setting — the
       disabled state stays authoritative even if the markup changed. */
    var cardMethod = method === 'visa' || method === 'mastercard' || method === 'meeza';
    if (cardMethod && !cardSimAllowed) {
      UI.toast(I.t('pay_card_not_live'), 'error');
      return;
    }
    /* Run 36: InstaPay needs no gateway and works on the live
       deployment — but the store must have configured its payment
       address in Settings before orders can be placed with it. */
    if (method === 'instapay' && !((ipSettings && ipSettings.instapay_address) || '')) {
      fillInstapayPanel();
      UI.toast(I.t('ip_need_config'), 'error');
      return;
    }
    /* Run 39: method-specific CONFIRMATION popups BEFORE any order is
       submitted. COD with the deposit feature enabled -> deposit
       confirmation with a MANDATORY screenshot. InstaPay -> full-amount
       payment confirmation with a MANDATORY screenshot. Every other
       path (COD with the feature off, cards in prototype mode) submits
       directly, exactly as before. */
    if (method === 'instapay') {
      openProofModal('instapay');
      return;
    }
    if (method === 'cod' && codEnabled) {
      openProofModal('cod');
      return;
    }
    submitOrder(null, null);
  }

  function submitOrder(proofPath, requestId) {
    if (submitting) return;
    var btn = document.getElementById('place-order');
    submitting = true;
    btn.disabled = true;
    btn.textContent = I.t('co_placing') + '\u2026';

    var method = (document.querySelector('input[name="payment"]:checked') || {}).value;
    var payload = {
      items: rows.map(function (r) {
        var line = { product_id: r.p.id, quantity: r.qty };
        if (r.shadeRow) line.shade_id = r.shadeRow.id;
        return line;
      }),
      customer: {
        full_name: document.getElementById('f-name').value.trim(),
        phone: document.getElementById('f-phone').value.trim(),
        email: document.getElementById('f-email').value.trim(),
        governorate: document.getElementById('f-gov').value,
        city: document.getElementById('f-city').value.trim(),
        address: document.getElementById('f-address').value.trim(),
        delivery_instructions: document.getElementById('f-instructions').value.trim()
      },
      payment_method: method,
      /* Run 12: wheel coupon code — validated and consumed server-side
         inside create_order (single-use, expiry + min order enforced
         there). The browser only forwards the code as a lookup key. */
      coupon_code: appliedCoupon ? appliedCoupon.code : ''
    };
    if (proofPath) {
      /* Run 39: the screenshot REFERENCE travels to create_order, which
         re-verifies it server-side (existence, MIME, size, and binding
         to THIS client_request_id). No amount is ever sent. The order
         is created 'unpaid' — the screenshot never marks it paid. */
      payload.payment = { proof_path: proofPath };
      payload.client_request_id = requestId;
    }

    DB.createOrder(payload).then(function (order) {
      sessionStorage.setItem('blush_last_order', JSON.stringify(order));
      if (method === 'cod' || method === 'instapay') {
        /* COD: paid in cash on delivery. InstaPay (Run 36 + Run 39): the
           screenshot is already uploaded and verified server-side; the
           order is created with payment_status 'unpaid' and the store
           verifies the transfer manually in Admin → Orders. */
        UI.Cart.clear();
        window.location.href = 'order-confirm.html?order=' + encodeURIComponent(order.order_number);
        return;
      }
      /* Online payment: clearly-labelled simulation — allowed on the
         live deployment ONLY while the admin prototype setting is on
         (Run 39). No real card data exists anywhere in this flow. */
      return UI.confirm({
        title: I.t('sim_title'),
        text: I.t('sim_text') + '\n\n' + I.t('cf_number') + ': ' + order.order_number + ' \u00b7 ' + UI.money(order.total),
        okLabel: I.t('sim_pay'),
        cancelLabel: I.t('sim_cancel')
      }).then(function (confirmed) {
        if (!confirmed) {
          UI.Cart.clear();
          window.location.href = 'order-confirm.html?order=' + encodeURIComponent(order.order_number);
          return;
        }
        return DB.confirmSimulatedPayment(order.order_number, order.payment_reference)
          .then(function () {
            var stored = JSON.parse(sessionStorage.getItem('blush_last_order'));
            if (stored) stored.payment_status = 'paid';
            sessionStorage.setItem('blush_last_order', JSON.stringify(stored));
            UI.toast(I.t('sim_success'), 'ok');
            UI.Cart.clear();
            window.location.href = 'order-confirm.html?order=' + encodeURIComponent(order.order_number);
          })
          .catch(function (err) {
            UI.toast(err.message || I.t('error_generic'), 'error');
            UI.Cart.clear();
            window.location.href = 'order-confirm.html?order=' + encodeURIComponent(order.order_number);
          });
      });
    }).catch(function (err) {
      resetSubmit();
      var msg = err && err.message ? err.message : I.t('error_generic');
      UI.toast(I.t('co_err_generic', { msg: msg }), 'error');
      /* Stock may have changed server-side — refresh what we know. */
      render();
    });
  }

  /* Run 39: card availability FOLLOWS the admin prototype setting
     (site_settings.payment_simulation — "Enable simulated card
     payments (prototype only)"). ROOT CAUSE of the stuck cards: the
     old gate disabled the three card options UNCONDITIONALLY on the
     live deployment, ignoring the setting entirely. Now:
       - prototype ENABLED -> Visa / Mastercard / Meeza are selectable
         (mouse + keyboard), the selection is highlighted by the same
         markup state, and checkout proceeds through the labelled
         simulation;
       - prototype DISABLED -> the cards stay unavailable with the
         honest "not available yet" notice, and the prototype notice is
         removed entirely (never shown while the feature is off);
       - demo mode -> the labelled simulation stays allowed. */
  var cardSimAllowed = false;
  function applyCardGate(s) {
    cardSimAllowed = DB.mode === 'demo' || !!(s && s.payment_simulation === true);
    var cardInputs = document.querySelectorAll('input[name="payment"][value="visa"],input[name="payment"][value="mastercard"],input[name="payment"][value="meeza"]');
    cardInputs.forEach(function (inp) {
      inp.disabled = !cardSimAllowed;
      if (!cardSimAllowed) inp.checked = false;
    });
    if (!cardSimAllowed) {
      var cur = document.querySelector('input[name="payment"]:checked');
      if (!cur || cur.value === 'visa' || cur.value === 'mastercard' || cur.value === 'meeza') {
        var cod = document.querySelector('input[name="payment"][value="cod"]');
        if (cod) cod.checked = true;
      }
    }
    var sim = document.getElementById('sim-notice');
    if (sim) sim.hidden = !cardSimAllowed;
    var note = document.getElementById('card-flow-note');
    if (note) {
      /* the note carries data-i18n="co_card_note"; I.apply() would
         overwrite the JS-controlled text on every rerender — drop the
         binding and keep control here */
      note.removeAttribute('data-i18n');
      note.hidden = cardSimAllowed;
      note.textContent = I.t(cardSimAllowed ? 'co_card_note' : 'pay_card_not_live');
    }
  }
  applyCardGate(null); /* synchronous default: live cards disabled until settings arrive */
  DB.getSettings().then(applyCardGate).catch(function () { /* stay disabled */ });
  UI.boot({ rerender: function () {
    var sel = document.getElementById('f-gov');
    var current = sel.value;
    sel.querySelectorAll('option:not([value=""])').forEach(function (o) { o.remove(); });
    fillGovernorates();
    sel.value = current;
    I.apply();
    if (rows.length) drawSummary();
  } });

  document.getElementById('place-order').addEventListener('click', placeOrder);
  /* ---------- Run 36: InstaPay (OPTIONAL fifth payment method) ----------
     Full-amount transfer — no percentage deposit, no screenshot
     upload, no approval workflow (that system was removed in Run 29).
     approval workflow (that system was removed completely in Run 29).
     Configuration comes from Admin → Settings (site_settings.instapay_*)
     and the method is hidden entirely when instapay_enabled is false. */
  var ipTotal = 0;
  var lastTotal = 0; /* Run 37: latest computed summary total for the COD deposit split */
  var ipSettings = null;
  function fillInstapayPanel() {
    DB.getSettings().then(function (s) {
      s = s || {};
      ipSettings = s;
      var addr = s.instapay_address || '';
      var hold = s.instapay_holder || '';
      var instr = I.lang === 'ar'
        ? (s.instapay_instructions_ar || '')
        : (s.instapay_instructions_en || '');
      document.getElementById('ip-address').textContent = addr || I.t('ip_need_config');
      document.getElementById('ip-holder').textContent = hold || '\u2014';
      document.getElementById('ip-amount').textContent = UI.money(ipTotal);
      document.getElementById('ip-instructions').textContent =
        instr || I.t('ip_default_instructions');
      document.getElementById('ip-copy-address').disabled = !addr;
      document.getElementById('ip-copy-holder').disabled = !hold;
    }).catch(function () {
      document.getElementById('ip-amount').textContent = UI.money(ipTotal);
      document.getElementById('ip-instructions').textContent = I.t('ip_default_instructions');
    });
  }
  function copyText(txt) {
    function done() { UI.toast(I.t('ip_copied'), 'ok'); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); }
      catch (e) { UI.toast(I.t('error_generic'), 'error'); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(fallback);
    } else fallback();
  }
  [['ip-copy-address', 'ip-address'],
   ['ip-copy-holder', 'ip-holder'],
   ['ip-copy-amount', 'ip-amount']].forEach(function (p) {
    var b = document.getElementById(p[0]);
    if (b) b.addEventListener('click', function () {
      copyText(document.getElementById(p[1]).textContent);
    });
  });

  document.querySelectorAll('input[name="payment"]').forEach(function (r) {
    r.addEventListener('change', function () {
      /* Run 36: method-aware panels — card methods keep the simulated-
         payment note (demo mode only), InstaPay shows the full-amount
         transfer instructions, COD shows nothing extra. Run 37: with the
         COD deposit feature enabled, selecting COD also reveals the
         deposit split (display only; server computes the amounts). */
      var v = this.value;
      var isCard = v === 'visa' || v === 'mastercard' || v === 'meeza';
      /* Run 39: the card note is JS-controlled by the prototype gate —
         when the prototype is on, the global sim-notice (not this hint)
         carries the notice; when off, the honest unavailable message. */
      document.getElementById('card-flow-note').hidden = !isCard || cardSimAllowed;
      document.getElementById('instapay-panel').hidden = v !== 'instapay';
      if (v === 'instapay') fillInstapayPanel();
      updateCodDeposit(lastTotal, null);
    });
  });

  /* Run 36: InstaPay availability comes from Settings — when disabled the
     option is hidden (a hidden choice is not a checkout restriction). If
     it somehow got pre-selected, fall back to COD. */
  DB.getSettings().then(function (s) {
    var opt = document.getElementById('pay-opt-instapay');
    if (!opt) return;
    var enabled = !!(s && s.instapay_enabled);
    opt.hidden = !enabled;
    if (!enabled) {
      var cur = document.querySelector('input[name="payment"]:checked');
      if (cur && cur.value === 'instapay') {
        document.getElementById('instapay-panel').hidden = true;
        document.getElementById('card-flow-note').hidden = true;
        var cod = document.querySelector('input[name="payment"][value="cod"]');
        if (cod) cod.checked = true;
      }
    }
  }).catch(function () { /* storefront keeps markup defaults */ });

  /* ---------- Run 37: optional 30% COD deposit ----------
     Feature-gated by site_settings.cod_deposit_enabled (OFF by default,
     database-side). The panel and summary rows are DISPLAY ONLY —
     create_order computes the authoritative deposit/remaining amounts
     server-side from site_settings; the browser never sends amounts.
     Applies to COD only: InstaPay stays a full-amount transfer and the
     card methods are untouched. When the setting is off (or the database
     predates the Run 37 migration, so the keys are absent) the panel
     stays hidden and COD behaves exactly as before. */
  var codEnabled = false;
  function codDepositOf(total) {
    var pct = Number((codSettings && codSettings.cod_deposit_percentage) || 30);
    var d = Math.round(Number(total) * pct / 100 * 100) / 100;
    if (d < 0) d = 0;
    if (d > Number(total)) d = Number(total);
    return { deposit: d, remaining: Math.round((Number(total) - d) * 100) / 100 };
  }
  function updateCodDeposit(total, s) {
    if (s) codSettings = s;
    var panel = document.getElementById('cod-deposit-panel');
    if (!panel) return;
    codEnabled = !!(codSettings && codSettings.cod_deposit_enabled === true);
    var method = (document.querySelector('input[name="payment"]:checked') || {}).value;
    var show = codEnabled && method === 'cod';
    panel.hidden = !show;
    if (show) fillCodDepositPanel(Number(total));
    /* summary split rows (under the total) */
    var dRow = document.getElementById('row-cod-deposit');
    var rRow = document.getElementById('row-cod-remaining');
    if (dRow && rRow) {
      dRow.hidden = !show;
      rRow.hidden = !show;
      if (show) {
        var split = codDepositOf(total);
        document.getElementById('co-cod-deposit').textContent = UI.money(split.deposit);
        document.getElementById('co-cod-remaining').textContent = UI.money(split.remaining);
      }
    }
  }
  function fillCodDepositPanel(total) {
    var addr = (codSettings && codSettings.instapay_address) || '';
    var hold = (codSettings && codSettings.instapay_holder) || '';
    var instr = I.lang === 'ar'
      ? ((codSettings && codSettings.instapay_instructions_ar) || '')
      : ((codSettings && codSettings.instapay_instructions_en) || '');
    var split = codDepositOf(total);
    document.getElementById('cd-total').textContent = UI.money(total);
    document.getElementById('cd-deposit').textContent = UI.money(split.deposit);
    document.getElementById('cd-remaining').textContent = UI.money(split.remaining);
    document.getElementById('cd-address').textContent = addr || I.t('ip_need_config');
    document.getElementById('cd-holder').textContent = hold || '\u2014';
    document.getElementById('cd-instructions').textContent =
      instr || I.t('ip_default_instructions');
    var bd = document.getElementById('cd-copy-deposit');
    var ba = document.getElementById('cd-copy-address');
    if (bd) bd.disabled = false;
    if (ba) ba.disabled = !addr;
  }
  var codSettings = null;
  DB.getSettings().then(function (s) {
    codSettings = s || {};
    /* drawSummary refreshes the split whenever totals change; here we
       only need the gate re-applied once settings arrive (also covers
       settings resolving after the first drawSummary). */
    updateCodDeposit(lastTotal, codSettings);
  }).catch(function () { /* feature stays hidden without settings */ });

  [['cd-copy-deposit', 'cd-deposit'],
   ['cd-copy-address', 'cd-address']].forEach(function (p) {
    var b = document.getElementById(p[0]);
    if (b) b.addEventListener('click', function () {
      copyText(document.getElementById(p[1]).textContent);
    });
  });

  /* ---------- Run 39: payment-screenshot confirmation modal ----------
     ONE shared popup for two flows:
       * COD + deposit feature enabled -> "Confirm your COD deposit"
         (deposit split from LIVE settings, InstaPay address, copy
         button, MANDATORY screenshot);
       * InstaPay -> "Complete Your InstaPay Payment" (FULL total, same
         mandatory screenshot).
     The confirm button stays disabled until a valid file is chosen
     (JPG/PNG/WebP, 5 MB — the same limits the Storage bucket enforces
     server-side). On confirm the file is WebP-converted (BB_WEBP proof
     profile) and uploaded to the PRIVATE payment-proofs bucket under
     orders/<client_request_id>.webp; create_order then re-verifies the
     object, its MIME/size and its binding to THIS order attempt before
     inserting the order (payment_status 'unpaid' — a screenshot never
     marks an order paid). Cancel never submits anything. */
  var ppState = { kind: null, requestId: null, file: null, busy: false };
  var ppUrl = null;
  function codDepositPct() {
    return Number((codSettings && codSettings.cod_deposit_percentage) || 30);
  }
  function ppSetErr(msg) {
    var el = document.getElementById('pp-file-err');
    if (el) { el.textContent = msg || ''; el.classList.toggle('show', !!msg); }
  }
  function openProofModal(kind) {
    ppState = { kind: kind, requestId: DB.newRequestId(), file: null, busy: false };
    var s = kind === 'cod' ? (codSettings || {}) : (ipSettings || {});
    var split = kind === 'cod' ? codDepositOf(lastTotal) : null;
    document.getElementById('pp-title').textContent =
      I.t(kind === 'cod' ? 'pp_title_cod' : 'pp_title_ip');
    document.getElementById('pp-explain').textContent = kind === 'cod'
      ? I.t('pp_explain_cod', { pct: String(codDepositPct()) })
      : I.t('pp_explain_ip');
    document.getElementById('pp-total-label').textContent =
      I.t(kind === 'cod' ? 'pp_row_total' : 'pp_row_amount');
    document.getElementById('pp-total').textContent = UI.money(lastTotal);
    document.getElementById('pp-row-deposit').hidden = kind !== 'cod';
    document.getElementById('pp-row-remaining').hidden = kind !== 'cod';
    if (kind === 'cod' && split) {
      document.getElementById('pp-deposit-label').textContent =
        I.t('pp_row_deposit', { pct: String(codDepositPct()) });
      document.getElementById('pp-deposit').textContent = UI.money(split.deposit);
      document.getElementById('pp-remaining').textContent = UI.money(split.remaining);
    }
    var addr = s.instapay_address || '';
    var hold = s.instapay_holder || '';
    var instr = I.lang === 'ar' ? (s.instapay_instructions_ar || '') : (s.instapay_instructions_en || '');
    document.getElementById('pp-address').textContent = addr || I.t('ip_need_config');
    document.getElementById('pp-holder').textContent = hold || '\u2014';
    document.getElementById('pp-instructions').textContent =
      instr || I.t('ip_default_instructions');
    document.getElementById('pp-copy-address').disabled = !addr;
    var fi = document.getElementById('pp-file');
    fi.value = '';
    ppSetErr('');
    document.getElementById('pp-preview').hidden = true;
    document.getElementById('pp-preview-img').removeAttribute('src');
    if (ppUrl) { try { URL.revokeObjectURL(ppUrl); } catch (e) { /* noop */ } ppUrl = null; }
    var confirmBtn = document.getElementById('pp-confirm');
    confirmBtn.disabled = true;
    confirmBtn.textContent = I.t(kind === 'cod' ? 'pp_confirm_cod' : 'pp_confirm_ip');
    document.body.classList.add('no-scroll');
    document.getElementById('pp-backdrop').hidden = false;
  }
  function closeProofModal() {
    document.getElementById('pp-backdrop').hidden = true;
    document.body.classList.remove('no-scroll');
    if (ppUrl) { try { URL.revokeObjectURL(ppUrl); } catch (e) { /* noop */ } ppUrl = null; }
  }
  (function wireProofModal() {
    var backdrop = document.getElementById('pp-backdrop');
    if (!backdrop) return;
    document.getElementById('pp-file').addEventListener('change', function () {
      var prev = document.getElementById('pp-preview');
      var img = document.getElementById('pp-preview-img');
      var confirmBtn = document.getElementById('pp-confirm');
      if (ppUrl) { try { URL.revokeObjectURL(ppUrl); } catch (e) { /* noop */ } ppUrl = null; }
      ppState.file = this.files && this.files[0] ? this.files[0] : null;
      if (!ppState.file) {
        prev.hidden = true; img.removeAttribute('src'); ppSetErr('');
        confirmBtn.disabled = true; return;
      }
      var okType = ppState.file.type === 'image/jpeg' ||
        ppState.file.type === 'image/png' || ppState.file.type === 'image/webp';
      if (!okType) {
        ppState.file = null; prev.hidden = true; img.removeAttribute('src');
        this.value = ''; ppSetErr(I.t('pp_err_type'));
        confirmBtn.disabled = true; return;
      }
      if (ppState.file.size > 5 * 1024 * 1024) {
        ppState.file = null; prev.hidden = true; img.removeAttribute('src');
        this.value = ''; ppSetErr(I.t('pp_err_size'));
        confirmBtn.disabled = true; return;
      }
      ppSetErr('');
      ppUrl = URL.createObjectURL(ppState.file);
      img.src = ppUrl;
      prev.hidden = false;
      confirmBtn.disabled = false;
    });
    document.getElementById('pp-cancel').addEventListener('click', closeProofModal);
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) closeProofModal(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !backdrop.hidden) closeProofModal();
    });
    document.getElementById('pp-copy-address').addEventListener('click', function () {
      copyText(document.getElementById('pp-address').textContent);
    });
    document.getElementById('pp-confirm').addEventListener('click', function () {
      if (ppState.busy) return;
      if (!ppState.file) { ppSetErr(I.t('pp_err_nofile')); return; }
      var btn = this;
      ppState.busy = true;
      btn.disabled = true;
      var prevLabel = btn.textContent;
      btn.textContent = I.t('pp_uploading');
      DB.uploadPaymentProof(ppState.file, ppState.requestId).then(function (path) {
        closeProofModal();
        submitOrder(path, ppState.requestId);
      }).catch(function (err) {
        ppState.busy = false;
        btn.disabled = false;
        btn.textContent = prevLabel;
        var msg = err && err.message ? err.message : '';
        ppSetErr(/type/i.test(msg) ? I.t('pp_err_type')
          : /larger|5 MB|size/i.test(msg) ? I.t('pp_err_size')
          : I.t('pp_err_upload'));
      });
    });
  })();

  render();
})();
