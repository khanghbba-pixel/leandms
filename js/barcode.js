// Mã định danh, sinh mã vạch Code 128B (SVG sắc nét cho màn hình & bản in) và Quét nhanh QR / Barcode trên Trang chủ
(() => {
  'use strict';
  const D = window.DMS;
  const { esc, S } = D;

  // Bảng mã Code 128B chuẩn (107 mẫu độ rộng 6 vạch: bar-space-bar-space-bar-space)
  const C128 = [
    '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
    '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
    '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
    '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
    '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
    '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
    '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
    '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
    '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
    '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
    '114131','311141','411131','211412','211214','211232','2331112'
  ];

  D.barcodeSvg = (raw, opts = {}) => {
    const txt = String(raw || '').replace(/[^\x20-\x7e]/g, '').slice(0, 48);
    if (!txt) return '';
    const codes = [104]; // Start Code B
    let sum = 104;
    for (let i = 0; i < txt.length; i++) {
      const v = txt.charCodeAt(i) - 32;
      if (v < 0 || v > 95) continue;
      codes.push(v);
      sum += v * (i + 1);
    }
    codes.push(sum % 103, 106); // Checksum + Stop
    const h = opts.height || 34;
    let x = 8, rects = '';
    for (const c of codes) {
      const pat = C128[c];
      for (let j = 0; j < pat.length; j++) {
        const w = Number(pat[j]);
        if (j % 2 === 0) rects += `<rect x="${x}" y="2" width="${w}" height="${h}"/>`;
        x += w;
      }
    }
    const tw = x + 8;
    const label = opts.noText ? '' : `<text x="${tw / 2}" y="${h + 13}" text-anchor="middle" font-size="10" font-family="ui-monospace,monospace" fill="#111">${esc(txt)}</text>`;
    return `<svg class="bc-svg" viewBox="0 0 ${tw} ${h + (opts.noText ? 4 : 16)}" width="${opts.width || Math.min(220, Math.round(tw * 1.15))}" height="${opts.svgHeight || (opts.noText ? h + 4 : h + 16)}" fill="#111" aria-label="Mã vạch ${esc(txt)}">${rects}${label}</svg>`;
  };

  D.recordCode = (route, id, code) => code || (route && id ? `LDMS-${String(route).toUpperCase().replace(/[^A-Z0-9]+/g, '')}-${id}` : '');

  D.barcodeBlock = (route, id, code, label = 'Mã định danh') => {
    const cid = D.recordCode(route, id, code);
    if (!cid) return '';
    return `<div class="bc-box"><div class="bc-id"><small>${esc(label)}</small><b>${esc(cid)}</b></div>${D.barcodeSvg(cid, { height: 30 })}</div>`;
  };

  D.resolveScan = raw => {
    const q = String(raw || '').trim();
    if (!q) return null;
    // 1. URL hoặc hash trực tiếp (#/ban-hang/123)
    const hm = q.match(/#\/([a-z0-9-/]+)$/i);
    if (hm) return hm[1];
    // 2. Mã định danh dạng LDMS-<ROUTE>-<ID>
    const lm = q.match(/^LDMS-([A-Z0-9]+)-(\d+)$/i);
    if (lm) {
      const map = { BANHANG: 'ban-hang', MUAHANG: 'mua-hang', KHOPHIEU: 'kho/phieu', KHACHHANG: 'khach-hang', NHACUNGCAP: 'nha-cung-cap', SANPHAM: 'san-pham', BAOHANH: 'bao-hanh', CHUONGTRINH: 'chuong-trinh', GOPY: 'gop-y' };
      if (map[lm[1].toUpperCase()]) return `${map[lm[1].toUpperCase()]}/${lm[2]}`;
    }
    const u = q.toUpperCase();
    const eq = v => String(v || '').toUpperCase() === u;
    const ord = (S.orders || []).find(x => eq(x.code)); if (ord) return 'ban-hang/' + ord.id;
    const pur = (S.purchases || []).find(x => eq(x.code)); if (pur) return 'mua-hang/' + pur.id;
    const pk = (S.pickings || []).find(x => eq(x.code)); if (pk) return 'kho/phieu/' + pk.id;
    const pay = (S.payments || []).find(x => eq(x.code)); if (pay) return (pay.direction === 'chi' ? 'cong-no/chi/' : 'cong-no/thu/') + pay.id;
    const wc = (S.warranty_claims || []).find(x => eq(x.code)); if (wc) return 'bao-hanh/' + wc.id;
    const cus = (S.customers || []).find(x => eq(x.code)); if (cus) return 'khach-hang/' + cus.id;
    const sup = (S.suppliers || []).find(x => eq(x.code)); if (sup) return 'nha-cung-cap/' + sup.id;
    const prd = (S.products || []).find(x => eq(x.sku)); if (prd) return 'san-pham/' + prd.id;
    const prg = (S.sales_programs || []).find(x => eq(x.code)); if (prg) return 'chuong-trinh/' + prg.id;
    const gy = (window.DMS_GOPY?.items || []).find(x => eq(window.DMS_GOPY.codeOf(x))); if (gy) return 'gop-y/' + gy.id;
    return null;
  };

  D.scanQuick = () => {
    let stream = null, timer = null, dead = false;
    const stopCam = () => {
      dead = true;
      if (timer) { clearInterval(timer); timer = null; }
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    };
    const openFound = val => {
      const route = D.resolveScan(val);
      if (!route) return false;
      stopCam();
      const m = document.getElementById('modal'); if (m) m.innerHTML = '';
      D.go(route);
      D.toast('Đã mở ' + val, 'good');
      return true;
    };
    D.sheet({
      title: 'Quét nhanh QR / Barcode',
      sub: 'Quét camera, tải ảnh / dán ảnh (Ctrl+V) hoặc nhập mã phiếu.',
      submit: 'Mở phiếu',
      body: `<div class="scan-wrap">
        <div class="scan-cam" id="scan-cam"><video id="scan-vid" playsinline muted></video><div class="scan-line"></div></div>
        <p class="small muted" id="scan-st">Đang mở camera...</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <label class="btn sm tint">Chọn ảnh hoặc PDF<input type="file" accept="image/*,.pdf,application/pdf" hidden id="scan-file"></label>
          <span class="small muted">Hoặc dán ảnh (Ctrl+V / Cmd+V) trực tiếp vào khung này</span>
        </div>
        <label class="field"><span>Hoặc nhập / dán mã phiếu, SKU, link</span><input name="code" id="scan-in" placeholder="vd SO00123, PX00172, GY-1226-501..." autocomplete="off" style="font-size:16px"></label>
      </div>`,
      onOpen: async fm => {
        const vid = fm.querySelector('#scan-vid'), st = fm.querySelector('#scan-st'), inp = fm.querySelector('#scan-in'), fIn = fm.querySelector('#scan-file');
        const mo = new MutationObserver(() => { if (!fm.isConnected) { stopCam(); mo.disconnect(); } });
        mo.observe(document.getElementById('modal'), { childList: true });
        const scanImageFile = async file => {
          if (!file) return;
          if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name || '')) {
            try {
              st.textContent = 'Đang đọc mã phiếu trong file PDF...';
              const raw = new TextDecoder('latin1').decode(await file.arrayBuffer());
              const m = raw.match(/\b(LDMS-[A-Z0-9]+-\d+|(?:DH|BG|PO|PX|PN|PT|PC|BH)\d{4,}|GY-\d{4}-\d+)\b/i);
              if (m && openFound(m[1])) return;
              st.textContent = 'Không tìm thấy mã phiếu dạng chữ trong PDF (nếu PDF là ảnh scan, anh chụp ảnh mã vạch rồi dán Ctrl+V vào đây nhé).';
              D.toast('Chưa đọc được mã từ file PDF này', 'bad');
            } catch (_) {
              st.textContent = 'Không đọc được file PDF.';
            }
            return;
          }
          if (!('BarcodeDetector' in window)) {
            st.textContent = 'Trình duyệt này chưa hỗ trợ đọc mã từ ảnh. Anh nhập mã phiếu vào ô bên dưới nhé.';
            return D.toast('Trình duyệt chưa hỗ trợ đọc mã từ ảnh', 'bad');
          }
          try {
            st.textContent = 'Đang đọc mã từ ảnh...';
            const bmp = await createImageBitmap(file);
            const det = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'ean_13', 'ean_8', 'code_39'] });
            const res = await det.detect(bmp);
            bmp.close?.();
            if (res?.length && res[0].rawValue) {
              inp.value = res[0].rawValue;
              if (!openFound(res[0].rawValue)) st.textContent = `Đã đọc từ ảnh: ${res[0].rawValue} (không khớp phiếu nào)`;
            } else {
              st.textContent = 'Không tìm thấy mã QR / Barcode rõ nét trong ảnh.';
              D.toast('Không đọc được mã từ ảnh này', 'bad');
            }
          } catch (_) {
            st.textContent = 'Không đọc được ảnh. Thử ảnh rõ hơn hoặc nhập mã trực tiếp.';
          }
        };
        fIn?.addEventListener('change', e => { const fl = e.target.files?.[0]; e.target.value = ''; scanImageFile(fl); });
        fm.addEventListener('paste', e => {
          const fl = [...(e.clipboardData?.files || [])].find(x => /^image\//i.test(x.type));
          if (fl) { e.preventDefault(); scanImageFile(fl); }
        });
        fm.addEventListener('dragover', e => { e.preventDefault(); });
        fm.addEventListener('drop', e => {
          const fl = [...(e.dataTransfer?.files || [])].find(x => /^image\//i.test(x.type));
          if (fl) { e.preventDefault(); scanImageFile(fl); }
        });
        if (!navigator.mediaDevices?.getUserMedia) {
          st.textContent = 'Trình duyệt chưa mở được camera, anh chọn/dán ảnh hoặc nhập mã bên dưới nhé.';
          fm.querySelector('#scan-cam').hidden = true;
          setTimeout(() => inp?.focus(), 60);
          return;
        }
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
          if (dead) { stopCam(); return; }
          vid.srcObject = stream;
          await vid.play();
          if ('BarcodeDetector' in window) {
            st.textContent = 'Đang quét tự động...';
            const det = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'ean_13', 'ean_8', 'code_39'] });
            timer = setInterval(async () => {
              if (dead || vid.readyState < 2) return;
              try {
                const res = await det.detect(vid);
                if (res?.length && res[0].rawValue) {
                  inp.value = res[0].rawValue;
                  if (!openFound(res[0].rawValue)) st.textContent = `Đã đọc: ${res[0].rawValue} (không khớp phiếu nào)`;
                }
              } catch (_) {}
            }, 200);
          } else {
            st.textContent = 'Camera đã bật. Thiết bị chưa hỗ trợ tự nhận diện mã: anh nhập mã hoặc chọn ảnh bên dưới.';
          }
        } catch (_) {
          st.textContent = 'Không mở được camera (chưa cấp quyền). Anh chọn/dán ảnh hoặc nhập mã bên dưới nhé.';
          fm.querySelector('#scan-cam').hidden = true;
          setTimeout(() => inp?.focus(), 60);
        }
      },
      onSubmit: fm => {
        const v = (fm.code?.value || '').trim();
        if (!v) { D.toast('Nhập hoặc quét mã phiếu', 'bad'); return false; }
        if (!openFound(v)) { D.toast('Không tìm thấy phiếu/bản ghi có mã: ' + v, 'bad'); return false; }
        return true;
      }
    });
  };
  D.routes['quet-ma'] = v => {
    v.innerHTML = `<div class="page-head"><div><h1>Quét mã QR / Barcode</h1><p class="sub">Quét camera trực tiếp, chọn ảnh hoặc file PDF, dán ảnh (Ctrl+V) hoặc nhập mã phiếu.</p></div></div>
      <section class="card doc-sheet" style="max-width:640px">
        <div class="scan-wrap" id="qr-page">
          <div class="scan-cam" id="scan-cam"><video id="scan-vid" playsinline muted></video><div class="scan-line"></div></div>
          <p class="small muted" id="scan-st">Đang mở camera...</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <label class="btn sm tint">Chọn ảnh hoặc PDF<input type="file" accept="image/*,.pdf,application/pdf" hidden id="scan-file"></label>
            <span class="small muted">Hoặc dán ảnh (Ctrl+V / Cmd+V) trực tiếp vào trang này</span>
          </div>
          <form id="qr-f" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
            <label class="field" style="flex:1;min-width:200px"><span>Hoặc nhập / dán mã phiếu, SKU, link</span><input name="code" id="scan-in" placeholder="vd DH00001, PX00172, GY-1226-501..." autocomplete="off" style="font-size:16px"></label>
            <button type="submit" class="btn primary">Mở phiếu</button>
          </form>
        </div>
      </section>`;
    let stream = null, timer = null, dead = false;
    const stopCam = () => { dead = true; if (timer) { clearInterval(timer); timer = null; } if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } };
    const box = v.querySelector('#qr-page'), vid = v.querySelector('#scan-vid'), st = v.querySelector('#scan-st'), inp = v.querySelector('#scan-in'), fIn = v.querySelector('#scan-file');
    const openFound = val => { const r = D.resolveScan(val); if (!r) return false; stopCam(); D.go(r); D.toast('Đã mở ' + val, 'good'); return true; };
    const mo = new MutationObserver(() => { if (!box.isConnected) { stopCam(); mo.disconnect(); } });
    mo.observe(document.getElementById('view'), { childList: true });
    const scanFile = async file => {
      if (!file) return;
      if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name || '')) {
        try {
          st.textContent = 'Đang đọc mã phiếu trong file PDF...';
          const raw = new TextDecoder('latin1').decode(await file.arrayBuffer());
          const m = raw.match(/\b(LDMS-[A-Z0-9]+-\d+|(?:DH|BG|PO|PX|PN|PT|PC|BH)\d{4,}|GY-\d{4}-\d+)\b/i);
          if (m && openFound(m[1])) return;
          st.textContent = 'Không tìm thấy mã phiếu dạng chữ trong PDF.'; D.toast('Chưa đọc được mã từ file PDF này', 'bad');
        } catch (_) { st.textContent = 'Không đọc được file PDF.'; }
        return;
      }
      if (!('BarcodeDetector' in window)) { st.textContent = 'Trình duyệt chưa hỗ trợ đọc mã từ ảnh. Anh nhập mã vào ô bên dưới nhé.'; return D.toast('Trình duyệt chưa hỗ trợ đọc mã từ ảnh', 'bad'); }
      try {
        st.textContent = 'Đang đọc mã từ ảnh...';
        const bmp = await createImageBitmap(file), det = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'ean_13', 'ean_8', 'code_39'] }), res = await det.detect(bmp);
        bmp.close?.();
        if (res?.length && res[0].rawValue) { inp.value = res[0].rawValue; if (!openFound(res[0].rawValue)) st.textContent = `Đã đọc từ ảnh: ${res[0].rawValue} (không khớp phiếu nào)`; }
        else { st.textContent = 'Không tìm thấy mã QR / Barcode rõ nét trong ảnh.'; D.toast('Không đọc được mã từ ảnh này', 'bad'); }
      } catch (_) { st.textContent = 'Không đọc được ảnh.'; }
    };
    fIn?.addEventListener('change', e => { const fl = e.target.files?.[0]; e.target.value = ''; scanFile(fl); });
    box.addEventListener('paste', e => { const fl = [...(e.clipboardData?.files || [])].find(x => /^image\//i.test(x.type) || /pdf/i.test(x.type)); if (fl) { e.preventDefault(); scanFile(fl); } });
    v.querySelector('#qr-f').onsubmit = e => { e.preventDefault(); const val = (inp.value || '').trim(); if (!val) return D.toast('Nhập hoặc quét mã phiếu', 'bad'); if (!openFound(val)) D.toast('Không tìm thấy phiếu/bản ghi có mã: ' + val, 'bad'); };
    if (!navigator.mediaDevices?.getUserMedia) { st.textContent = 'Trình duyệt chưa mở được camera, anh chọn ảnh/PDF hoặc nhập mã bên dưới nhé.'; v.querySelector('#scan-cam').hidden = true; return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(async s => {
      if (dead) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s; vid.srcObject = s; await vid.play();
      if ('BarcodeDetector' in window) {
        st.textContent = 'Đang quét tự động...';
        const det = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'ean_13', 'ean_8', 'code_39'] });
        timer = setInterval(async () => { if (dead || vid.readyState < 2) return; try { const res = await det.detect(vid); if (res?.length && res[0].rawValue) { inp.value = res[0].rawValue; if (!openFound(res[0].rawValue)) st.textContent = `Đã đọc: ${res[0].rawValue}`; } } catch (_) {} }, 200);
      } else st.textContent = 'Camera đã bật. Thiết bị chưa hỗ trợ tự nhận diện mã: anh nhập mã hoặc chọn ảnh/PDF bên dưới.';
    }).catch(() => { st.textContent = 'Không mở được camera (chưa cấp quyền). Anh chọn ảnh/PDF hoặc nhập mã bên dưới nhé.'; v.querySelector('#scan-cam').hidden = true; });
  };
})();
