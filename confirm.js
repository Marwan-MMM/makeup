/* ============================================================
   Khayal — confirm.js
   Order confirmation page. Renders the order created in this
   session (sessionStorage). If the page is opened later, the
   customer is pointed to the tracking page (order number +
   phone). In demo mode an explicit note says the order lives
   in this browser only.
   Run 37: WhatsApp order sharing — a dynamically generated
   message (real order data from the server payload) opens via
   the store's configured WhatsApp number (wa.me click-to-chat).
   Placing the order never depends on this button, and a
   click-to-chat link cannot attach images: the hint tells the
   customer to attach any payment screenshot manually inside
   WhatsApp after it opens.
   ============================================================ */
(function () {
  'use strict';

  var UI = window.UI, DB = window.DB, I = window.I18N;

  function payLabel(order) {
    var base = {
      cod: I.t('cf_cod_label'),
      visa: 'Visa', mastercard: 'Mastercard', meeza: 'Meeza',
      instapay: 'InstaPay'
    }[order.payment_method] || order.payment_method;
    if (order.payment_method !== 'cod' && order.payment_status === 'paid') {
      return base + ' \u00b7 ' + I.t('cf_paid_sim');
    }
    /* Run 36: an InstaPay order is honestly unpaid until the store
       verifies the bank transfer — tell the customer what to do next. */
    if (order.payment_method === 'instapay') {
      return base + ' \u00b7 ' + I.t('cf_instapay_pending');
    }
    return base + ' \u00b7 ' + I.t('pay_unpaid');
  }

  /* ---------- Run 37: WhatsApp order message (real data only) ---------- */
  function waItemName(it) {
    return I.lang === 'ar'
      ? (it.product_name_ar || it.product_name_en || '')
      : (it.product_name_en || it.product_name_ar || '');
  }
  function waShadeLabel(it) {
    var num = it.shade_number;
    var name = I.lang === 'ar'
      ? (it.shade_name_ar || it.shade_name_en || '')
      : (it.shade_name_en || it.shade_name_ar || '');
    if (!num && !name) return '';
    var label = num ? I.t('shade_numbered', { n: num }) : '';
    if (name) label += (label ? ' \u2014 ' : '') + name;
    return ' (' + label + ')';
  }
  function waLine(it) {
    var qty = Number(it.quantity) || 1;
    var line = Number(it.line_total != null ? it.line_total : (Number(it.unit_price) * qty));
    var each = (qty > 1 && it.unit_price != null)
      ? ' \u2014 ' + UI.money(it.unit_price) + ' ' + I.t('wa_each_suffix')
      : '';
    return '- ' + waItemName(it) + waShadeLabel(it) + ' \u00d7 ' + qty +
      each + ' \u2014 ' + UI.money(line);
  }
  function buildWaMessage(order, storeName) {
    var L = [];
    var items = Array.isArray(order.items) ? order.items : [];
    L.push(I.t('wa_msg_intro', { store: storeName }));
    L.push('');
    L.push(I.t('wa_msg_number', { n: order.order_number || '' }));
    var name = order.full_name || order.customer_name || '';
    if (name) L.push(I.t('wa_msg_customer', { n: name }));
    L.push('');
    L.push(I.t('wa_msg_details'));
    items.forEach(function (it) { L.push(waLine(it)); });
    L.push('');
    L.push(I.t('wa_msg_subtotal', { m: UI.money(order.subtotal) }));
    var couponDisc = Number(order.coupon_discount) || 0;
    if (couponDisc > 0) {
      if (order.coupon_code) L.push(I.t('wa_msg_coupon', { c: order.coupon_code, m: UI.money(couponDisc) }));
      else L.push(I.t('wa_msg_discount', { m: UI.money(couponDisc) }));
    }
    L.push(I.t('wa_msg_delivery', { m: UI.money(order.shipping_fee) }));
    L.push(I.t('wa_msg_total', { m: UI.money(order.total) }));
    /* Run 37: deposit split — ONLY for COD orders created while the
       optional feature is enabled (the server payload carries the real
       amounts; historical orders never have these keys). */
    if (order.payment_method === 'cod' && order.cod_deposit_required) {
      L.push(I.t('wa_msg_deposit', { m: UI.money(order.cod_deposit_amount) }));
      L.push(I.t('wa_msg_remaining', { m: UI.money(order.cod_remaining_amount) }));
    }
    L.push('');
    L.push(I.t('wa_msg_payment', { pm: payLabel(order).split(' \u00b7 ')[0] }));
    L.push('');
    L.push(I.t('wa_msg_confirm'));
    return L.join('\n');
  }
  function wireWhatsApp(order) {
    var box = document.getElementById('confirm-wa');
    var btn = document.getElementById('cf-wa-btn');
    var hint = document.getElementById('cf-wa-hint');
    if (!box || !btn || !hint || !order) return;
    DB.getSettings().then(function (s) {
      s = s || {};
      var number = String(s.whatsapp_number || '').replace(/[^0-9]/g, '');
      var storeName = (I.lang === 'ar'
        ? (s.brand_name_ar || s.brand_name_en)
        : (s.brand_name_en || s.brand_name_ar)) || 'Khayal';
      box.hidden = false;
      hint.textContent = I.t('cf_wa_hint');
      if (!number) {
        /* The store never configured its WhatsApp number: hide the
           button and say why (no fake link, no hardcoded number). */
        btn.hidden = true;
        hint.textContent = I.t('cf_wa_missing_number');
        return;
      }
      btn.hidden = false;
      btn.innerHTML = UI.icon('whatsapp', 16) + ' ' + UI.esc(I.t('cf_wa_btn'));
      btn.onclick = function () {
        var text = buildWaMessage(order, storeName);
        window.open('https://wa.me/' + number + '?text=' + encodeURIComponent(text),
          '_blank', 'noopener');
        UI.toast(I.t('cf_wa_opened'), 'ok');
      };
    }).catch(function () {
      /* settings unavailable: the block stays hidden — no fake button */
    });
  }

  function render() {
    document.getElementById('confirm-icon').innerHTML = UI.icon('checkCircle', 30);
    document.getElementById('cf-demo-icon').innerHTML = UI.icon('info', 15);

    var raw = sessionStorage.getItem('blush_last_order');
    var orderNumber = new URLSearchParams(window.location.search).get('order') || '';
    var order = null;

    try { order = raw ? JSON.parse(raw) : null; } catch (e) { order = null; }
    if (order && orderNumber && order.order_number !== orderNumber) order = null;
    if (order && orderNumber) {
      /* Run 37: prefer the freshest payload — checkout stores the order
         right before redirecting here. */
    }
    if (!order && orderNumber) {
      /* Try to find the order without asking for the phone again
         only if it is the last order of this session; otherwise
         fall back to tracking. */
      order = null;
    }

    if (order) {
      document.getElementById('cf-number').textContent = order.order_number;
      document.getElementById('cf-date').textContent = I.fmtDateTime(order.created_at);
      document.getElementById('cf-payment').textContent = payLabel(order);
      document.getElementById('cf-total').textContent = UI.money(order.total);
      /* Run 37: COD deposit split — real amounts from the order payload. */
      var dRow = document.getElementById('cf-deposit-row');
      var rRow = document.getElementById('cf-remaining-row');
      var hasDeposit = order.payment_method === 'cod' && !!order.cod_deposit_required;
      if (dRow && rRow) {
        dRow.hidden = !hasDeposit;
        rRow.hidden = !hasDeposit;
        if (hasDeposit) {
          document.getElementById('cf-deposit').textContent = UI.money(order.cod_deposit_amount);
          document.getElementById('cf-remaining').textContent = UI.money(order.cod_remaining_amount);
        }
      }
      wireWhatsApp(order);
      if (DB.mode === 'demo') document.getElementById('cf-demo-note').hidden = false;
      var trackBtn = document.querySelector('.confirm-actions .btn-primary');
      trackBtn.href = 'track-order.html';
    } else if (orderNumber) {
      /* Order exists on the server but this session has no snapshot:
         show number and direct to tracking. */
      document.getElementById('cf-number').textContent = orderNumber;
      document.getElementById('cf-date').textContent = '';
      document.getElementById('cf-payment').textContent = '';
      document.getElementById('cf-total').textContent = '';
    } else {
      /* Nothing to confirm — send the customer to the shop. */
      window.location.replace('shop.html');
    }
  }

  UI.boot({ rerender: render });
  render();
})();
