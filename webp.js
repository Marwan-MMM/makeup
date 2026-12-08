/* ============================================================
   Blush Beauty — Run 18: centralized automatic WebP conversion
   ------------------------------------------------------------
   ONE utility used by EVERY image uploader in the project (all
   admin uploads go through DB.admin.uploadImage, customer payment
   proofs through DB.uploadPaymentProof — both call BB_WEBP.convert
   before touching Storage).

   Behaviour:
   - JPEG/JPG/PNG/BMP/GIF/AVIF/HEIC-attempts  -> WebP (quality ~85)
   - Already-WebP files pass through untouched (no recompression)
   - Transparency preserved (canvas alpha), EXIF orientation applied
     via createImageBitmap({imageOrientation:'from-image'})
   - Never upscales (only downscales above maxDim)
   - Animated GIFs are REJECTED with a clear message (never silently
     flattened); SVG/PDF/other non-rasters are NOT converted — the
     callers keep their existing accept-lists for those.
   - If conversion fails the upload is aborted: the original file is
     NEVER uploaded silently.
   - Shows a small bilingual status chip while optimizing.
   ============================================================ */
(function () {
  'use strict';

  var DEFAULTS = {
    maxDim: 1600,     /* storefront images never display wider than this */
    quality: 0.85,
    proofMaxDim: 2000,/* keep transaction screenshots legible */
    proofQuality: 0.95,
    logoMaxDim: 512,
    logoQuality: 0.9
  };

  var RASTER = {
    'image/jpeg': true, 'image/jpg': true, 'image/png': true,
    'image/bmp': true, 'image/gif': true, 'image/webp': true,
    'image/avif': true, 'image/heic': true, 'image/heif': true
  };

  /* ---------- status chip (bilingual, self-contained) ---------- */
  var chip = null, chipCount = 0;
  function chipShow() {
    chipCount += 1;
    if (!chip) {
      chip = document.createElement('div');
      chip.className = 'bb-webp-chip';
      chip.setAttribute('role', 'status');
      document.body.appendChild(chip);
    }
    var ar = (document.documentElement.lang || '').indexOf('ar') === 0;
    chip.textContent = ar ? '⏳ جارٍ تحسين الصورة إلى WebP…' : '⏳ Optimizing image to WebP…';
    chip.style.display = 'block';
  }
  function chipHide() {
    chipCount = Math.max(0, chipCount - 1);
    if (chipCount === 0 && chip) chip.style.display = 'none';
  }

  /* ---------- animated GIF detection (never silently flatten) ---------- */
  function isAnimatedGif(file) {
    return file.arrayBuffer().then(function (buf) {
      var b = new Uint8Array(buf.slice(0, Math.min(buf.byteLength, 262144)));
      var gce = 0;
      for (var i = 0; i < b.length - 3; i++) {
        if (b[i] === 0x21 && b[i + 1] === 0xF9 && b[i + 2] === 0x04) gce++;
        if (gce > 1) return true;
      }
      return false;
    });
  }

  /* ---------- decode with EXIF orientation ---------- */
  function decode(file) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(file, { imageOrientation: 'from-image' })
        .catch(function () { return createImageBitmap(file); });
    }
    /* legacy fallback: <img> (no EXIF handling) */
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode-failed')); };
      img.src = url;
    });
  }

  function drawScaled(bmp, maxDim) {
    var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    var scale = Math.min(1, maxDim / Math.max(w, h)); /* never upscale */
    var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
    var canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, cw, ch);
    if (bmp.close) try { bmp.close(); } catch (e) { /* noop */ }
    return { canvas: canvas, width: cw, height: ch };
  }

  function encodeWebp(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) {
          reject(new Error('This browser cannot encode WebP images. The upload was stopped — no original file was uploaded.'));
          return;
        }
        resolve(blob);
      }, 'image/webp', quality);
    });
  }

  function webpName(originalName) {
    var base = String(originalName || 'image').replace(/\.[a-z0-9]+$/i, '').replace(/[^a-zA-Z0-9._-]/g, '-').slice(-72);
    return (base || 'image') + '.webp';
  }

  /**
   * convert(file, opts) -> Promise<
   *   { passthrough: true }                        file already WebP — upload as-is
   *   | null                                       not a convertible raster (caller decides)
   *   | { blob, width, height, name, type }        converted WebP output
   * > — REJECTS on failure (callers must abort the upload, never fall back).
   */
  function convert(file, opts) {
    opts = opts || {};
    if (!file || !file.type) return Promise.resolve(null);
    if (!RASTER[file.type]) return Promise.resolve(null); /* SVG/PDF/etc: untouched */
    if (file.type === 'image/webp') return Promise.resolve({ passthrough: true });

    var maxDim = opts.maxDim || DEFAULTS.maxDim;
    var quality = opts.quality != null ? opts.quality : DEFAULTS.quality;

    var pre = Promise.resolve(false);
    if (file.type === 'image/gif') pre = isAnimatedGif(file);
    return pre.then(function (animated) {
      if (animated) {
        throw new Error('Animated GIF detected. Animated images are not supported — please upload a static image (JPG/PNG) or an animated WebP file. The upload was stopped.');
      }
      chipShow();
      return decode(file).then(function (bmp) {
        var drawn = drawScaled(bmp, maxDim);
        return encodeWebp(drawn.canvas, quality).then(function (blob) {
          chipHide();
          return {
            blob: blob,
            width: drawn.width,
            height: drawn.height,
            name: webpName(file.name),
            type: 'image/webp'
          };
        });
      }).catch(function (err) {
        chipHide();
        if (err && /WebP|Animated/.test(err.message || '')) throw err;
        var ar = (document.documentElement.lang || '').indexOf('ar') === 0;
        throw new Error(
          (ar ? 'تعذر تحويل الصورة إلى WebP، لم يتم رفع الملف الأصلي. الصيغة قد تكون غير مدعومة في هذا المتصفح (مثل HEIC) أو الملف تالف. جرّبي صيغة JPG أو PNG.'
              : 'The image could not be converted to WebP, so the original file was NOT uploaded. The format may be unsupported by this browser (e.g. HEIC) or the file may be corrupted. Please try a JPG or PNG file.')
        );
      });
    });
  }

  window.BB_WEBP = {
    convert: convert,
    webpName: webpName,
    DEFAULTS: DEFAULTS,
    options: function (kind) {
      if (kind === 'proof') return { maxDim: DEFAULTS.proofMaxDim, quality: DEFAULTS.proofQuality };
      if (kind === 'logo') return { maxDim: DEFAULTS.logoMaxDim, quality: DEFAULTS.logoQuality };
      return { maxDim: DEFAULTS.maxDim, quality: DEFAULTS.quality };
    }
  };
})();
