// Lương thưởng Sales (theo "Chính sách lương thưởng Sales" của NTK):
// - Viếng thăm đại lý: check-in có GPS + ảnh + kết quả làm việc, rời đi thì check-out (bản 1.1.5; KPI chỉ cần check-in hợp lệ), làm căn cứ KPI "Đại lý tiếp cận" và ngày công tính phụ cấp
// - Chỉ tiêu tháng từng Sales, KPI tháng 5 tiêu chí (tổng 3.000.000đ), thưởng vượt doanh số (không giới hạn)
// - Thưởng năng suất theo tiền thực thu trước VAT × mức chiết khấu khách × thời gian thu tiền (tính từ ngày giao hàng)
// - Nợ quá hạn ≥ 30 ngày: tạm giữ 50% thưởng năng suất, hoàn trả kỳ sau khi đã thu hết
// - Bảng lương tháng: chốt (lưu số liệu), chi lương (sinh phiếu chi "Lương, thưởng"), mở lại khi chưa chi
(() => {
  'use strict';
  const D = window.DMS;
  const { $, $$, esc, money, num, fmtDate, fmtDT, S, sum, ymd, today } = D;

  // ================= Chính sách (mặc định theo tài liệu NTK, Quản lý sửa được) =================
  const DEFAULT_POLICY = {
    base_salary: 6000000, meal_per_day: 50000, fuel_per_day: 50000, allowance_note: 'Áp dụng cho Sales địa bàn TP.HCM',
    kpi_total: 3000000, kpi_mode: 'ty_le', over_rate: 40,
    visit_per_day: 8, new_dealers: 3, new_min_order: 5000000, rebuy_share: 50, rebuy_min_order: 10000000,
    weights: { tiep_can: 15, mo_moi: 15, tai_mua: 20, doanh_so: 40, cap_nhat: 10 },
    day_bands: [15, 29, 60],
    tiers: [{ max_ck: 15, rates: [3, 2, 0, -1] }, { max_ck: 18, rates: [2, 1.5, 0, -0.5] }, { max_ck: 23, rates: [1, 1, 0, -0.3] },
      { max_ck: 24, ck_txt: '20+5', rates: [0, 0, 0, 0] }, { max_ck: 27.25, ck_txt: '25+3', rates: [0, 0, 0, 0] }],
    vat_pct: 0, hold_pct: 50, overdue_days: 30,
    visit_radius_m: 10 // bản 8.7: check-in phải cách vị trí cửa hàng tối đa chừng này (cộng sai số GPS, tối đa 50 m)
  };
  // Bản 9.5: chính sách đã lưu còn đúng bộ bậc cũ (15, 25, 29) thì đổi sang bộ bậc mới; Quản lý đã tự sửa số thì giữ nguyên
  const OLD_BANDS = '[15,25,29]', OLD_TIERS = '[{"max_ck":15,"rates":[3,2,1,0]},{"max_ck":18,"rates":[2,1.5,1,0]},{"max_ck":23,"rates":[1,1,1,0]}]';
  // Bản 1.1.10 (GY-1226-017): chính sách đã lưu còn đúng 3 bậc mặc định thì thêm 2 bậc chiết khấu chồng (20+5, 25+3) thưởng 0%
  const TIERS3 = '[{"max_ck":15,"rates":[3,2,0,-1]},{"max_ck":18,"rates":[2,1.5,0,-0.5]},{"max_ck":23,"rates":[1,1,0,-0.3]}]';
  const policy = () => {
    let p = S.settings?.sales_policy || {};
    if (JSON.stringify(p.day_bands) === OLD_BANDS && (!p.tiers || JSON.stringify(p.tiers) === OLD_TIERS)) p = { ...p, day_bands: DEFAULT_POLICY.day_bands, tiers: DEFAULT_POLICY.tiers };
    if (p.tiers && JSON.stringify(p.tiers) === TIERS3) p = { ...p, tiers: DEFAULT_POLICY.tiers };
    return { ...DEFAULT_POLICY, ...p, weights: { ...DEFAULT_POLICY.weights, ...(p.weights || {}) }, day_bands: p.day_bands || DEFAULT_POLICY.day_bands, tiers: p.tiers || DEFAULT_POLICY.tiers };
  };
  D.salesPolicy = policy;
  const KPI = [
    { k: 'tiep_can', label: 'Đại lý tiếp cận', goal: P => `Viếng thăm ≥ ${num(P.visit_per_day)} đại lý/ngày, check-in có GPS, hình ảnh` },
    { k: 'mo_moi', label: 'Đại lý mở mới', goal: P => `≥ ${num(P.new_dealers)} đại lý/tháng có đơn hàng thứ 2 ≥ ${D.short(P.new_min_order)}/lần` },
    { k: 'tai_mua', label: 'Đại lý tái mua', goal: P => `≥ ${num(P.rebuy_share)}% khách đã mở bán các tháng trước tái mua ≥ ${D.short(P.rebuy_min_order)}/lần, hoặc đạt doanh số được giao` },
    { k: 'doanh_so', label: 'Đạt doanh số tháng', goal: () => 'Theo chỉ tiêu doanh số tháng được giao' },
    { k: 'cap_nhat', label: 'Quản lý cập nhật tiến độ', goal: () => 'Tiếp cận, mở mới, tái mua, doanh số bán, tiền thu: Quản lý chấm điểm cuối tháng' }
  ];

  // ================= Tiện ích ngày, tháng =================
  const curMonth = () => today().slice(0, 7);
  const monthEnd = m => { const [y, mo] = m.split('-').map(Number); return ymd(new Date(y, mo, 0)); };
  const monthLabel = m => `${m.slice(5)}/${m.slice(0, 4)}`;
  const prevMonth = m => { const [y, mo] = m.split('-').map(Number); return ymd(new Date(y, mo - 2, 1)).slice(0, 7); };
  const localDay = iso => (iso ? ymd(new Date(iso)) : '');
  const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
  // Ngày tính: tháng đang chạy thì tính tới hôm nay, tháng cũ thì tới cuối tháng
  const asOf = m => (m === curMonth() ? today() : monthEnd(m));
  const mapUrl = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;
  // Bản 9.6: người không tính lương (CTV ăn chia lợi nhuận, vd An và anh Thái nhỏ) đặt ở Chính sách lương thưởng
  const noPay = () => new Set((S.settings?.sales_policy?.no_payroll || []).map(String));
  const salesList = () => S.profiles.filter(p => p.active !== false && !noPay().has(String(p.id)));
  const nameOf = id => D.nameOf(id);

  // ================= Viếng thăm =================
  const visits = () => S.sales_visits || [];
  const visitValid = x => !!(x.check_in_at && x.in_lat != null && x.photo);
  const visitState = x => (visitValid(x) ? { label: 'Hợp lệ', c: 'var(--good)' } : { label: 'Thiếu GPS / ảnh', c: 'var(--bad)' });
  // Kết quả làm việc ghi ngay lúc check-in (như "kết quả hoạt động" của Odoo)
  const RESULT = { co_don: 'Có đơn / báo giá', thu_tien: 'Thu tiền', hen_lai: 'Hẹn quay lại', gioi_thieu: 'Giới thiệu sản phẩm', cham_soc: 'Chăm sóc, bảo hành', khong_nhu_cau: 'Chưa có nhu cầu', dong_cua: 'Đại lý đóng cửa', khac: 'Khác' };
  D.VISIT_RESULT = RESULT;
  const resultLabel = x => (x.result ? RESULT[x.result] || x.result : 'Chưa ghi kết quả');
  // Toạ độ của khách: vị trí cửa hàng đã ghim (bản 8.7), chưa ghim thì lấy lần check-in có GPS gần nhất
  const custPos = cid => { const c = S.customers.find(y => y.id === cid); if (c && c.lat != null) return { lat: Number(c.lat), lng: Number(c.lng) }; const x = visits().filter(v => v.customer_id === cid && v.in_lat != null).sort((a, b) => String(b.check_in_at).localeCompare(String(a.check_in_at)))[0]; return x ? { lat: Number(x.in_lat), lng: Number(x.in_lng) } : null; };
  const custAddr = c => [c.address, c.province].filter(Boolean).join(', ');
  // Mở Google Maps: có toạ độ thì ghim đúng chỗ, không thì tìm theo địa chỉ (hoặc tên khách)
  const mapOf = c => { const p = custPos(c.id); return p ? mapUrl(p.lat, p.lng) : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(custAddr(c) || c.name); };
  const dirOf = c => { const p = custPos(c.id); return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(p ? `${p.lat},${p.lng}` : custAddr(c) || c.name); };
  D.custMapUrl = mapOf;
  const distKm = (a, b) => { const R = 6371, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const kmTxt = d => (d < 1 ? `${num(Math.round(d * 1000))} m` : `${String(Math.round(d * 10) / 10).replace('.', ',')} km`);
  // Bản 8.7: bán kính check-in cho phép = chính sách + sai số GPS máy báo (tối đa 50 m), cùng luật với máy chủ (supabase/08)
  const allowedM = acc => Number(policy().visit_radius_m ?? 10) + Math.min(Math.max(Number(acc) || 0, 0), 50);
  const storeOf = c => (c && c.lat != null ? { lat: Number(c.lat), lng: Number(c.lng) } : null);
  const distCheck = (c, pos) => {
    const st = storeOf(c);
    if (!c || !pos) return null;
    if (!st) return { ok: true, txt: 'Cửa hàng chưa ghim vị trí: lần check-in này sẽ ghim vị trí cửa hàng.' };
    const m = distKm(st, pos) * 1000, lim = allowedM(pos.acc);
    return { ok: m <= lim, m, lim, txt: m <= lim ? `Cách cửa hàng ${num(Math.round(m))} m, đúng chỗ.` : `Cách cửa hàng ${num(Math.round(m))} m, xa hơn mức cho phép ${num(Math.round(lim))} m. Tới đúng cửa hàng rồi bấm Lấy vị trí.` };
  };

  // GY_1226_1291: iPhone hay báo lỗi hoặc chờ mãi ở lần lấy đầu. Nghe vị trí liên tục, đủ chính xác thì dừng;
  // hết giờ mà đã có số thì dùng số tốt nhất; chưa có số nào thì thử thêm một lần bằng sóng di động, wifi.
  const LOI_VT = { 1: 'Máy đang chặn app lấy vị trí.', 2: 'Máy chưa bắt được vị trí. Ra chỗ thoáng, bật wifi hoặc 4G rồi bấm lấy lại.', 3: 'Lấy vị trí lâu quá. Ra chỗ thoáng rồi bấm lấy lại.' };
  const getPos = () => new Promise((ok, fail) => {
    const geo = navigator.geolocation; if (!geo) return fail(new Error('Máy không hỗ trợ định vị GPS'));
    let tot = null, xong = false, ma = 0, loi = 3;
    const gon = p => ({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, acc: Math.round(p.coords.accuracy) });
    const dung = () => { xong = true; geo.clearWatch(ma); clearTimeout(het); };
    const hong = m => { const e = new Error(LOI_VT[m] || LOI_VT[2]); e.chan = m === 1; fail(e); };
    const chot = () => {
      if (xong) return; dung();
      if (tot) return ok(tot);
      geo.getCurrentPosition(p => ok(gon(p)), e => hong(e.code || loi), { enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 });
    };
    const het = setTimeout(chot, 12000);
    ma = geo.watchPosition(p => { if (xong) return; const x = gon(p); if (!tot || x.acc < tot.acc) tot = x; if (tot.acc <= 25) { dung(); ok(tot); } },
      e => { if (xong) return; loi = e.code; if (e.code === 1) { dung(); hong(1); } }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  });
  // Bị chặn thì chỉ đúng chỗ bật trên máy đang dùng
  const loiVt = e => { const ios = /iPhone|iPad/.test(navigator.userAgent); return `<span class="vt-loi"><b>${esc(e.message)}</b>${e.chan ? `<ol>${(ios ? ['Mở Cài đặt của iPhone', 'Quyền riêng tư & Bảo mật, Dịch vụ định vị, bật lên', 'Kéo xuống Trang web Safari, chọn Khi dùng ứng dụng, bật Vị trí chính xác', 'Quay lại app, bấm lấy lại, chọn Cho phép'] : ['Bấm biểu tượng cạnh địa chỉ trang web', 'Cho phép Vị trí', 'Bấm lấy lại']).map(x => `<li>${x}</li>`).join('')}</ol>` : ''}</span>`; };
  // Chụp ảnh bằng camera sau (điện thoại), máy tính thì chọn file; thu nhỏ trước khi lưu
  const takePhoto = (max = 1000) => new Promise((ok, fail) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
    inp.onchange = () => {
      const file = inp.files?.[0]; if (!file) return fail(new Error('Chưa chụp ảnh'));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
        let out = cv.toDataURL('image/webp', 0.8); if (!out.startsWith('data:image/webp')) out = cv.toDataURL('image/jpeg', 0.82);
        ok(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); fail(new Error(D.imgErr(file))); };
      img.src = url;
    };
    inp.click();
  });

  // Bản 1.1.5 (ticket GY-1226-005): check-in phải có check-out. Lượt đang mở = lượt hôm nay của mình chưa check-out
  // (lượt các ngày trước, thời chỉ check-in, bỏ qua). Đang dùng thử thì chỉ tính lượt dùng thử vì lượt thật không sửa được.
  const openVisit = () => visits().filter(x => x.profile_id === S.me?.id && !x.check_out_at && x.visit_date === today() && (!D.inTrial?.() || x.is_trial))
    .sort((a, b) => String(b.check_in_at).localeCompare(String(a.check_in_at)))[0] || null;
  const hm = t => (t ? new Date(t).toTimeString().slice(0, 5) : '');
  const durTxt = (a, b) => { const m = Math.max(0, Math.round((new Date(b || Date.now()) - new Date(a)) / 60000)); return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ${m % 60 ? ' ' + (m % 60) + ' phút' : ''}`; };
  function checkOutSheet(x, then) {
    let pos = null;
    D.sheet({
      title: 'Check-out', sub: `${esc(x.partner_name)} · vào lúc ${esc(hm(x.check_in_at))}, đã ở ${esc(durTxt(x.check_in_at))}`, submit: 'Check-out',
      body: `<div class="form-grid">
        <div class="field wide"><span>Vị trí GPS lúc rời đi</span><div class="img-row"><span id="ogps" class="small muted">Đang lấy vị trí...</span><button type="button" class="btn sm" id="oloc">Lấy lại</button></div><p class="small muted" style="margin:6px 0 0">Không lấy được vị trí vẫn check-out được.</p></div>
        <div class="field wide"><span>Kết quả làm việc</span><div class="vr-chips">${Object.entries(RESULT).map(([k, t]) => `<label class="chip"><input type="radio" name="res" value="${k}" ${x.result === k ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></div>
        <label class="field wide"><span>Ghi chú</span><textarea name="note" rows="2" placeholder="Nội dung trao đổi, nhu cầu, hẹn ngày...">${esc(x.note || '')}</textarea></label></div>`,
      onOpen: form => {
        const loc = async () => { const b = $('#oloc', form); b.disabled = true; $('#ogps', form).textContent = 'Đang lấy vị trí...'; try { pos = await getPos(); $('#ogps', form).innerHTML = `<a href="${mapUrl(pos.lat, pos.lng)}" target="_blank" rel="noopener">${pos.lat}, ${pos.lng}</a> · sai số ${num(pos.acc)} m`; } catch (e) { $('#ogps', form).innerHTML = loiVt(e); } finally { b.disabled = false; } };
        $('#oloc', form).onclick = loc; loc();
      },
      onSubmit: async form => {
        const row = { id: x.id, check_out_at: new Date().toISOString(), result: form.res.value || x.result || null, note: form.note.value.trim() };
        if (pos) Object.assign(row, { out_lat: pos.lat, out_lng: pos.lng });
        const ok = await D.attempt(() => D.Store.saveRow('sales_visits', row), 'Đã check-out ' + x.partner_name);
        if (!ok) return false;
        await D.refresh(true); D.systray?.();
        if (then) setTimeout(then, 0); else D.route();
        return true;
      }
    });
  }
  const openBar = () => { const o = openVisit(); return o ? `<div class="vs-on"><span class="vs-dot" aria-hidden="true"></span><span class="vs-t"><span class="small">Đang check-in từ ${esc(hm(o.check_in_at))}</span><b>${esc(o.partner_name)}</b></span><button type="button" class="btn primary" data-vout>Check-out</button></div>` : ''; };
  const bindOpenBar = v => $$('[data-vout]', v).forEach(b => { b.onclick = () => { const o = openVisit(); if (o) checkOutSheet(o); }; });
  // Nút trên khách / trang chủ: đang ở khách này thì check-out, còn lại thì check-in
  const visitAct = c => { const o = openVisit(); if (o && c && o.customer_id === c.id) checkOutSheet(o); else checkInSheet(c); };
  function checkInSheet(presetCustomer) {
    const open = openVisit();
    if (open) {
      D.confirm(`Bạn đang ở ${esc(open.partner_name)}`, `Check-in từ ${hm(open.check_in_at)}. Check-out ở đây trước rồi mới check-in khách khác.`, 'Check-out', false)
        .then(ok => { if (ok) checkOutSheet(open, () => checkInSheet(presetCustomer)); });
      return;
    }
    let cust = presetCustomer || null, photo = '', pos = null;
    D.sheet({
      title: 'Check-in đại lý', submit: 'Check-in',
      body: `<div class="form-grid">
        <label class="field wide"><span>Đại lý / khách hàng</span><input name="cust" placeholder="Gõ tên hoặc số điện thoại" value="${esc(cust?.name || '')}"></label>
        <div class="wide ci-brief" id="vbrief" hidden></div>
        <div class="field wide"><span>Ảnh tại đại lý (bắt buộc)</span><div class="img-row"><span id="vph">${D.thumb('', '?', 72)}</span><button type="button" class="btn sm" id="vshot">Chụp ảnh</button></div></div>
        <div class="field wide"><span>Vị trí GPS (bắt buộc)</span><div class="img-row"><span id="vgps" class="small muted">Chưa lấy vị trí</span><button type="button" class="btn sm" id="vloc">Lấy vị trí</button></div><p id="vdist" class="small" style="margin:6px 0 0" hidden></p></div>
        <div class="field wide"><span>Kết quả làm việc</span><div class="vr-chips">${Object.entries(RESULT).map(([k, t]) => `<label class="chip"><input type="radio" name="res" value="${k}"><span>${esc(t)}</span></label>`).join('')}</div></div>
        <label class="field wide"><span>Ghi chú</span><textarea name="note" rows="2" placeholder="Nội dung trao đổi, nhu cầu, hẹn ngày..."></textarea></label></div>`,
      onOpen: form => {
        const showBrief = () => {
          const box = $('#vbrief', form);
          if (!cust) { box.hidden = true; return; }
          const bal = D.calc.balanceOf('customer', cust.id);
          const mks = (S.customer_markets || []).filter(m => m.customer_id === cust.id).sort((a, b) => String(b.seen_date || '').localeCompare(String(a.seen_date || '')));
          const lastMk = mks[0];
          const prodMap = {};
          (S.orders || []).filter(o => o.partner_id === cust.id && D.DOCS.order.counted.includes(o.status))
            .forEach(o => (o.items || []).forEach(i => { prodMap[i.product_name] = (prodMap[i.product_name] || 0) + Number(i.qty || 0); }));
          const top3 = Object.entries(prodMap).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, q]) => `${n} (${num(q)})`).join(', ');
          box.innerHTML = `<b>Nhắc nhanh trước khi vào gặp</b>
            <span>Công nợ: <b class="${bal > 0 ? 'owe' : ''}">${bal > 0 ? money(bal) : 'Không có nợ'}</b></span>
            ${lastMk ? `<span>Thị trường gần nhất (${fmtDate(lastMk.seen_date)}): ${esc(lastMk.supplier_name || lastMk.product_name)}${lastMk.note ? ' · ' + esc(lastMk.note.split('\n')[0]) : ''}</span>` : ''}
            ${top3 ? `<span>Hay mua nhất: ${esc(top3)}</span>` : ''}`;
          box.hidden = false;
        };
        const showDist = () => { const r = distCheck(cust, pos), el = $('#vdist', form); el.hidden = !r; if (r) { el.textContent = r.txt; el.style.color = r.ok ? 'var(--good)' : 'var(--bad)'; } };
        D.m2o(form.cust, { items: () => S.customers, value: cust?.id, label: c => c.name, sub: c => [c.phone, c.province].filter(Boolean).join(' · '), onPick: c => { cust = c; showDist(); showBrief(); } });
        showBrief();
        D.micAttach?.(form.note);
        const loc = async () => { const b = $('#vloc', form); b.disabled = true; $('#vgps', form).textContent = 'Đang lấy vị trí...'; try { pos = await getPos(); $('#vgps', form).innerHTML = `<a href="${mapUrl(pos.lat, pos.lng)}" target="_blank" rel="noopener">${pos.lat}, ${pos.lng}</a> · sai số ${num(pos.acc)} m`; } catch (e) { $('#vgps', form).innerHTML = loiVt(e); } finally { b.disabled = false; showDist(); } };
        $('#vloc', form).onclick = loc;
        $('#vshot', form).onclick = async () => { try { const raw = await takePhoto(); photo = await D.saveImage('visits', raw, 900); $('#vph', form).innerHTML = `<img class="thumb" src="${esc(photo)}" alt="" width="72" height="72">`; } catch (e) { D.toast(e.message, 'bad'); } };
        loc();
      },
      onSubmit: async form => {
        if (!cust) { D.toast('Chọn đại lý đang viếng thăm', 'bad'); return false; }
        if (!photo) { D.toast('Chụp ảnh tại đại lý trước khi check-in', 'bad'); return false; }
        if (!pos) { D.toast('Chưa có vị trí GPS', 'bad'); return false; }
        const dc = distCheck(cust, pos);
        if (dc && !dc.ok) { D.toast(dc.txt, 'bad'); return false; }
        const res = form.res.value;
        if (!res) { D.toast('Chọn kết quả làm việc', 'bad'); return false; }
        const at = new Date().toISOString();
        const ok = await D.attempt(() => D.Store.saveRow('sales_visits', { profile_id: S.me.id, customer_id: cust.id, partner_name: cust.name, visit_date: today(), check_in_at: at, in_lat: pos.lat, in_lng: pos.lng, in_acc: pos.acc, photo, result: res, note: form.note.value.trim() }), 'Đã check-in ' + cust.name);
        if (!ok) return false;
        await D.refresh(true); D.systray?.();
        if (res === 'co_don' && await D.confirm('Lập báo giá cho ' + cust.name + '?', 'Mở báo giá mới đã chọn sẵn khách này.', 'Lập báo giá', false)) D.go('ban-hang/moi?doi_tac=' + cust.id);
        else D.route();
        return true;
      }
    });
  }
  function visitSheet(x) {
    const mgr = D.isMgr(), st = visitState(x);
    D.sheet({
      title: x.partner_name || 'Viếng thăm', sub: `${esc(nameOf(x.profile_id))} · ${esc(fmtDate(x.visit_date))}`,
      body: `<div class="vs-sheet">${x.photo ? `<img src="${esc(x.photo)}" alt="Ảnh tại đại lý" class="vs-photo">` : '<p class="muted">Không có ảnh</p>'}
        <div class="list">
          <div class="item static"><span class="main"><b>Check-in ${esc(fmtDT(x.check_in_at))}</b><span>${x.in_lat != null ? `<a href="${mapUrl(x.in_lat, x.in_lng)}" target="_blank" rel="noopener">Xem vị trí trên bản đồ</a> · sai số ${num(x.in_acc || 0)} m${x.dist_m != null ? ` · cách cửa hàng ${num(Math.round(x.dist_m))} m` : ''}` : 'Không có GPS'}</span></span></div>
          ${x.check_out_at ? `<div class="item static"><span class="main"><b>Check-out ${esc(fmtDT(x.check_out_at))}</b><span>Ở ${esc(durTxt(x.check_in_at, x.check_out_at))}${x.out_lat != null ? ` · <a href="${mapUrl(x.out_lat, x.out_lng)}" target="_blank" rel="noopener">Vị trí lúc rời đi</a>` : ''}</span></span></div>`
            : openVisit()?.id === x.id ? `<div class="item static"><span class="main"><b>Đang ở đây, ${esc(durTxt(x.check_in_at))}</b><span><button type="button" class="btn primary sm" id="vout">Check-out</button></span></span></div>` : ''}
        </div>
        <p style="margin:10px 0 0">${D.pill(st.label, st.c)} ${x.result ? D.pill(resultLabel(x), x.result === 'co_don' || x.result === 'thu_tien' ? 'var(--good)' : 'var(--gray)') : ''}</p>${x.note ? `<p class="small" style="margin-top:8px">${esc(x.note)}</p>` : ''}
        ${x.customer_id ? `<p class="small" style="margin-top:8px"><a href="#/khach-hang/${x.customer_id}">Mở hồ sơ khách</a></p>` : ''}</div>`,
      onOpen: form => { const b = $('#vout', form); if (b) b.onclick = () => { $('#modal').innerHTML = ''; checkOutSheet(x); }; },
      danger: mgr ? { label: 'Xoá', run: async () => { if (!(await D.confirm('Xoá lượt viếng thăm?', 'KPI tiếp cận và ngày công sẽ tính lại.', 'Xoá'))) return false; const ok = await D.attempt(() => D.Store.deleteRow('sales_visits', x.id), 'Đã xoá'); if (ok) { await D.refresh(true); D.route(); } return ok; } } : null
    });
  }

  // GY_1226_1131, 1132, 1134: thẻ hôm nay, dòng lượt ghé và hàng chọn kỳ dùng chung cho ba trang Viếng thăm
  const homNayThe = (n, can) => `<section class="card vt-nay"><div class="vt-nay-t"><span>Hôm nay</span><b class="num">${num(n)}<small> / ${num(can)} đại lý</small></b></div>
      <span class="vt-thanh"><i style="width:${Math.min(100, can ? n / can * 100 : 0)}%"></i></span>${openVisit() ? openBar() : '<button type="button" class="btn primary" id="vin">Check-in đại lý</button>'}</section>`;
  const dongVt = x => { const s = visitState(x), kq = resultLabel(x);
    return `<div class="vt-dong">${x.photo ? `<img src="${esc(x.photo)}" alt="" width="46" height="46" loading="lazy">` : `<span class="vt-chu" aria-hidden="true">${esc(D.initials(x.partner_name || '?'))}</span>`}
      <div><b>${esc(x.partner_name)}</b><small>${esc(fmtDate(x.visit_date))} · ${esc(hm(x.check_in_at))}${x.check_out_at ? `, ở ${esc(durTxt(x.check_in_at, x.check_out_at))}` : ''}${D.isMgr() ? ' · ' + esc(nameOf(x.profile_id)) : ''}</small>
      <span class="vt-nhan">${D.pill(s.label, s.c)}${x.result ? D.pill(kq, x.result === 'co_don' || x.result === 'thu_tien' ? 'var(--good)' : 'var(--gray)') : ''}</span></div></div>`; };
  const KY_VT = [['today', 'Hôm nay'], ['w:cur', 'Tuần này'], ['m:cur', 'Tháng này'], ['m:prev', 'Tháng trước'], ['', 'Tất cả']];
  const TUAN = { key: 'w:cur', group: 'Thời gian', label: 'Tuần này', fn: x => { const d = new Date(today() + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return x.visit_date >= D.ymd(d) && x.visit_date <= today(); } };
  function kyVt(v, kho, phu) {
    const loc = D.filter(kho, {}), ky = KY_VT.find(([k]) => k && loc.filters?.includes(k))?.[0] || '', tt = ['ok', 'bad'].find(k => loc.filters?.includes(k)) || '', kq = (loc.filters || []).find(k => k.startsWith('r:')) || '';
    D.boLoc($('.vt-loc', v), { tieuDe: 'Xem lượt nào', phu, chon: { ky, tt, kq },
      nhom: [{ k: 'ky', ten: 'Kỳ', ds: KY_VT }, { k: 'tt', ten: 'Tình trạng', ds: [['', 'Mọi lượt'], ['ok', 'Hợp lệ'], ['bad', 'Thiếu GPS hoặc ảnh']] }, ...(kho === 'lv-visit-report' ? [{ k: 'kq', ten: 'Kết quả', an: !kq, ds: [['', 'Mọi kết quả'], ...Object.entries(RESULT).map(([k, t]) => ['r:' + k, t])] }] : [])],
      xong: c => { loc.filters = [...(loc.filters || []).filter(x => !KY_VT.some(y => y[0] === x) && !['ok', 'bad'].includes(x) && !x.startsWith('r:')), ...[c.ky, c.tt, c.kq].filter(Boolean)]; loc.off = 0; D.route(); } });
  }
  function visitsPage(v) {
    D.nav = 'vieng-tham';
    const mgr = D.isMgr(), me = S.me.id, P = policy();
    const todayMine = visits().filter(x => x.profile_id === me && x.visit_date === today());
    const okToday = new Set(todayMine.filter(visitValid).map(x => x.customer_id || x.partner_name)).size;
    const thang = visits().filter(x => (mgr || x.profile_id === me) && String(x.visit_date).slice(0, 7) === curMonth());
    v.innerHTML = `<div class="page-head"><div><h1>Viếng thăm đại lý</h1></div></div>
      ${homNayThe(okToday, P.visit_per_day)}
      ${D.oSo([['Lượt tháng này', num(thang.length)], ['Hợp lệ', num(thang.filter(visitValid).length), thang.length ? D.pct(thang.filter(visitValid).length, thang.length) : '', 'tot'], ['Đại lý đã ghé', num(new Set(thang.map(x => x.customer_id || x.partner_name)).size)], ['Có đơn', num(thang.filter(x => x.result === 'co_don').length)]])}
      <div class="vt-loc"></div><div id="lv" class="vt-ds"></div>`;
    const bi = $('#vin', v); if (bi) bi.onclick = () => D.go('vieng-tham/chon');
    bindOpenBar(v);
    D.listView($('#lv', v), {
      key: 'visits', title: 'Viếng thăm', hideTitle: true, phoneRow: dongVt,
      rows: () => (mgr ? visits() : visits().filter(x => x.profile_id === me)),
      defaultFilters: ['m:cur'],
      defaultOrder: (a, b) => String(b.check_in_at).localeCompare(String(a.check_in_at)),
      onRow: x => visitSheet(x),
      card: x => `<div class="ct-card">${x.photo ? `<img class="thumb ct-av" src="${esc(x.photo)}" alt="" width="56" height="56" loading="lazy">` : D.thumb('', x.partner_name, 56, 'ct-av')}<div class="ct-b"><b class="ct-n">${esc(x.partner_name)}</b><span class="small">${esc(fmtDT(x.check_in_at))}${x.check_out_at ? ' → ' + esc(hm(x.check_out_at)) : ''}${mgr ? ' · ' + esc(nameOf(x.profile_id)) : ''}</span><span class="ct-tags">${D.pill(visitState(x).label, visitState(x).c)}</span></div></div>`,
      columns: [
        { key: 'date', label: 'Ngày', get: x => x.visit_date, fmt: fmtDate, required: true },
        ...(mgr ? [{ key: 'who', label: 'Sales', get: x => nameOf(x.profile_id) }] : []),
        { key: 'cust', label: 'Đại lý', get: x => x.partner_name, render: x => `<b>${esc(x.partner_name)}</b>`, cls: 'clip' },
        { key: 'in', label: 'Giờ check-in', get: x => (x.check_in_at ? new Date(x.check_in_at).toTimeString().slice(0, 5) : '') },
        { key: 'out', label: 'Giờ check-out', get: x => hm(x.check_out_at), render: x => (x.check_out_at ? esc(hm(x.check_out_at)) : openVisit()?.id === x.id ? D.pill('Đang ở', 'var(--accent)') : '<span class="muted">-</span>') },
        { key: 'dur', label: 'Thời gian ở', get: x => (x.check_out_at ? Math.round((new Date(x.check_out_at) - new Date(x.check_in_at)) / 60000) : null), align: 'r', render: x => (x.check_out_at ? esc(durTxt(x.check_in_at, x.check_out_at)) : '<span class="muted">-</span>'), optional: 'hide' },
        { key: 'gps', label: 'GPS', get: x => (x.in_lat != null ? 'Có' : 'Không'), render: x => (x.in_lat != null ? `<a href="${mapUrl(x.in_lat, x.in_lng)}" target="_blank" rel="noopener">Bản đồ</a>` : '<span class="muted">Không</span>') },
        { key: 'dist', label: 'Cách cửa hàng', get: x => (x.dist_m != null ? Number(x.dist_m) : null), align: 'r', render: x => (x.dist_m != null ? `${num(Math.round(x.dist_m))} m` : '<span class="muted">-</span>'), optional: 'hide' },
        { key: 'photo', label: 'Ảnh', get: x => (x.photo ? 'Có' : 'Không'), render: x => (x.photo ? `<img class="thumb" src="${esc(x.photo)}" alt="" width="28" height="28" loading="lazy">` : '<span class="muted">Không</span>') },
        { key: 'state', label: 'Tình trạng', get: x => visitState(x).label, render: x => D.pill(visitState(x).label, visitState(x).c) },
        { key: 'result', label: 'Kết quả', get: resultLabel },
        { key: 'note', label: 'Ghi chú', get: x => x.note || '', optional: 'hide', cls: 'clip' }
      ],
      searchFields: [{ key: 'cust', label: 'Đại lý', get: x => x.partner_name }, { key: 'note', label: 'Ghi chú', get: x => x.note || '' }, ...(mgr ? [{ key: 'who', label: 'Sales', get: x => nameOf(x.profile_id) }] : [])],
      filters: [
        { key: 'today', group: 'Thời gian', label: 'Hôm nay', fn: x => x.visit_date === today() }, TUAN,
        { key: 'm:cur', group: 'Thời gian', label: 'Tháng này', fn: x => String(x.visit_date).slice(0, 7) === curMonth() },
        { key: 'm:prev', group: 'Thời gian', label: 'Tháng trước', fn: x => String(x.visit_date).slice(0, 7) === prevMonth(curMonth()) },
        { key: 'ok', group: 'Tình trạng', label: 'Hợp lệ', fn: visitValid }, { key: 'bad', group: 'Tình trạng', label: 'Chưa hợp lệ', fn: x => !visitValid(x) },
        ...(mgr ? [{ key: 'mine', group: 'Sales', label: 'Của tôi', fn: x => x.profile_id === me }] : [])
      ],
      groupBys: [...(mgr ? [{ key: 'who', label: 'Sales', get: x => nameOf(x.profile_id) }] : []), { key: 'cust', label: 'Đại lý', get: x => x.partner_name }, { key: 'result', label: 'Kết quả', get: resultLabel }, { key: 'state', label: 'Tình trạng', get: x => visitState(x).label }, ...D.dateGroups('date', 'Ngày', x => x.visit_date)]
    });
    kyVt(v, 'lv-visits');
  }

  // ================= Chọn nhanh khách để check-in (như màn kiosk của Odoo Attendances) =================
  const net = d => `<svg class="tic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const IC_ZALO = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.500h16v11H10l-4.500 3.500v-3.500H4z"/><path d="M9.500 8.800h5l-5 4.600h5"/></svg>';   // GY_0127_546
  const IC_DUONG = net('M20.500 3.500 3.500 10.500l7 3 3 7z'), IC_GOI = net('M6 3.500h3l1.500 4.500-2 1.500a12 12 0 0 0 6 6l1.500-2 4.500 1.500v3a2 2 0 0 1-2 2A15.500 15.500 0 0 1 4 5.500a2 2 0 0 1 2-2z');
  function pickPage(v) {
    D.nav = 'vieng-tham/chon';
    const st = D.filter('vt-pick', { q: '', tab: 'cua_toi' });
    const me = S.me.id;
    const mine = new Set(S.customers.filter(c => c.salesperson_id === me).map(c => c.id));
    S.orders.filter(o => D.salesOf(o) === me && o.partner_id).forEach(o => mine.add(o.partner_id));
    visits().filter(x => x.profile_id === me && x.customer_id).forEach(x => mine.add(x.customer_id));
    // Video anh Hai 06/12: Quản lý không phụ trách khách nào thì tab Khách của tôi luôn trống, mở sẵn Tất cả
    if (!mine.size && st.tab === 'cua_toi' && !st.tabSet) st.tab = 'tat_ca';
    const lastV = {}; visits().forEach(x => { if (x.customer_id && (!lastV[x.customer_id] || x.check_in_at > lastV[x.customer_id].check_in_at)) lastV[x.customer_id] = x; });
    const okNay = new Set(visits().filter(x => x.profile_id === me && x.visit_date === today() && visitValid(x)).map(x => x.customer_id || x.partner_name));
    v.innerHTML = `<div class="page-head"><div><h1>Check-in khách hàng</h1></div></div>
      ${openVisit() ? `<div class="card vs-open">${openBar()}</div>` : `<div class="vt-dem"><span>Hôm nay <b class="num">${num(okNay.size)}/${num(policy().visit_per_day)}</b> đại lý</span><span class="vt-thanh"><i style="width:${Math.min(100, okNay.size / (policy().visit_per_day || 1) * 100)}%"></i></span></div>`}
      <div class="pk-bar">${D.searchBox('pq', 'Tìm tên, số điện thoại, địa chỉ', st.q)}
        <div class="seg pk-tab" role="group" aria-label="Lọc khách">${[['cua_toi', 'Khách của tôi'], ['gan', 'Gần tôi'], ['tat_ca', 'Tất cả']].map(([k, t]) => `<button type="button" data-t="${k}" aria-pressed="${st.tab === k}">${t}</button>`).join('')}</div></div>
      <div id="pkl" class="pk-list pk2"></div><p class="small muted pk-ghi">Đứng tại cửa hàng để check-in: cách vị trí đã ghim tối đa ${num(policy().visit_radius_m ?? 10)} m, cộng sai số GPS.</p>`;
    let here = null;
    const draw = () => {
      let cs = S.customers.filter(c => D.match(st.q, c.name, c.phone || '', c.address || '', c.province || ''));
      if (st.tab === 'cua_toi' && !st.q) cs = cs.filter(c => mine.has(c.id));
      const dist = c => { const p = here && custPos(c.id); return p ? distKm(here, p) : null; };
      if (st.tab === 'gan' && here) cs.sort((a, b) => (dist(a) ?? 1e9) - (dist(b) ?? 1e9));
      else cs.sort((a, b) => String(lastV[b.id]?.check_in_at || '').localeCompare(String(lastV[a.id]?.check_in_at || '')) || a.name.localeCompare(b.name, 'vi'));
      const list = cs.slice(0, 60);
      $('#pkl', v).innerHTML = list.length ? list.map(c => { const lv = lastV[c.id], d = dist(c); return `<div class="pk-card">
          <div class="pk-main"><b>${esc(c.name)}</b><span>${esc(custAddr(c) || 'Chưa có địa chỉ')}</span>
            <small>${okNay.has(c.id) ? '<em>Đã ghé hôm nay</em>' : lv ? `Ghé ${esc(fmtDate(lv.visit_date))} · ${esc(nameOf(lv.profile_id))}${lv.result ? ' · ' + esc(RESULT[lv.result] || '') : ''}` : 'Chưa ghé lần nào'}${d != null ? ` · cách ${kmTxt(d)}` : ''}</small></div>
          ${openVisit()?.customer_id === c.id ? '<button type="button" class="btn primary pk-ci" data-co="1">Check-out</button>' : `<button type="button" class="btn primary pk-ci" data-ci="${c.id}">Check-in</button>`}
          <div class="pk-phu"><a href="${esc(mapOf(c))}" target="_blank" rel="noopener">${D.tic('pin')}Bản đồ</a><a href="${esc(dirOf(c))}" target="_blank" rel="noopener">${IC_DUONG}Chỉ đường</a>${c.phone ? `<a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}">${IC_GOI}Gọi</a>` : ''}${c.phone ? `<a href="https://zalo.me/${esc(String(c.phone).replace(/[^\d+]/g, '').replace(/^\+?84/, '0').replace(/\D/g, ''))}" target="_blank" rel="noopener noreferrer">${IC_ZALO}Zalo</a>` : ''}</div></div>`; }).join('')
        + (cs.length > 60 ? `<p class="small muted" style="margin:8px 4px">Đang hiện 60 / ${num(cs.length)} khách, gõ tên để tìm.</p>` : '')
        : `<div class="card">${D.empty(st.tab === 'cua_toi' && !st.q ? 'Chưa có khách của bạn' : 'Không tìm thấy khách', st.tab === 'cua_toi' && !st.q ? 'Khách bạn phụ trách, đã bán hoặc đã ghé sẽ hiện ở đây. Chọn "Tất cả" để tìm mọi khách.' : '')}</div>`;
      $$('[data-ci]', v).forEach(b => { b.onclick = () => checkInSheet(S.customers.find(c => c.id === Number(b.dataset.ci))); });
      $$('[data-co]', v).forEach(b => { b.onclick = () => { const o = openVisit(); if (o) checkOutSheet(o); }; });
    };
    $('#pq', v).oninput = e => { st.q = e.target.value; draw(); };
    $$('[data-t]', v).forEach(b => { b.onclick = async () => {
      st.tab = b.dataset.t; st.tabSet = true; $$('[data-t]', v).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      if (st.tab === 'gan' && !here) { try { here = await getPos(); } catch (e) { D.toast(e.message, 'bad'); } }
      draw();
    }; });
    bindOpenBar(v);
    if (st.tab === 'gan') getPos().then(p => { here = p; draw(); }).catch(() => draw()); else draw();
  }

  // ================= Báo cáo viếng thăm (listview phân tích: biểu đồ, pivot) =================
  function reportPage(v) {
    D.nav = 'vieng-tham/bao-cao';
    const mgr = D.isMgr(), me = S.me.id;
    const custOf = x => S.customers.find(c => c.id === x.customer_id);
    // Đơn chốt của khách trong 7 ngày sau lần ghé (đo hiệu quả viếng thăm)
    const sold7 = x => (x.customer_id ? sum(S.orders.filter(o => o.partner_id === x.customer_id && D.DOCS.order.counted.includes(o.status) && o.order_date >= x.visit_date && dayDiff(x.visit_date, o.order_date) <= 7), 'total') : 0);
    v.innerHTML = `<div class="page-head"><div><h1>Báo cáo viếng thăm</h1></div></div><div class="vt-loc"></div><div class="vt-tong"></div><div id="lv" class="vt-ds"></div>`;
    D.listView($('#lv', v), {
      key: 'visit-report', title: 'Báo cáo viếng thăm', hideTitle: true, phoneRow: dongVt,
      rows: () => (mgr ? visits() : visits().filter(x => x.profile_id === me)),
      // Bản 1.1.82 (GY_1226_757): mở ra là danh sách, lọc kỳ bằng một chạm; biểu đồ vẫn ở góc phải
      defaultView: 'list', graphX: 'date:ngay', graphMeasure: 'ok', graphType: 'bar',
      defaultFilters: ['m:cur'],
      defaultOrder: (a, b) => String(b.check_in_at).localeCompare(String(a.check_in_at)),
      onRow: x => visitSheet(x),
      columns: [
        { key: 'date', label: 'Ngày', get: x => x.visit_date, fmt: fmtDate, required: true },
        ...(mgr ? [{ key: 'who', label: 'Sales', get: x => nameOf(x.profile_id) }] : []),
        { key: 'cust', label: 'Đại lý', get: x => x.partner_name, render: x => `<b>${esc(x.partner_name)}</b>`, cls: 'clip' },
        { key: 'prov', label: 'Tỉnh / thành', get: x => custOf(x)?.province || '', optional: 'hide' },
        { key: 'in', label: 'Giờ check-in', get: x => (x.check_in_at ? new Date(x.check_in_at).toTimeString().slice(0, 5) : '') },
        { key: 'out', label: 'Giờ check-out', get: x => hm(x.check_out_at), render: x => (x.check_out_at ? esc(hm(x.check_out_at)) : openVisit()?.id === x.id ? D.pill('Đang ở', 'var(--accent)') : '<span class="muted">-</span>') },
        { key: 'dur', label: 'Thời gian ở', get: x => (x.check_out_at ? Math.round((new Date(x.check_out_at) - new Date(x.check_in_at)) / 60000) : null), align: 'r', render: x => (x.check_out_at ? esc(durTxt(x.check_in_at, x.check_out_at)) : '<span class="muted">-</span>'), optional: 'hide' },
        { key: 'n', label: 'Lượt ghé', get: () => 1, align: 'r', fmt: num, sum: true, optional: 'hide' },
        { key: 'ok', label: 'Lượt hợp lệ', get: x => (visitValid(x) ? 1 : 0), align: 'r', fmt: num, sum: true },
        { key: 'result', label: 'Kết quả', get: resultLabel },
        { key: 'sold', label: 'Doanh số 7 ngày', get: sold7, align: 'r', fmt: money, sum: true, optional: mgr ? undefined : 'hide' },
        { key: 'map', label: 'Bản đồ', get: x => (x.in_lat != null ? 'Có' : ''), render: x => (x.in_lat != null ? `<a href="${mapUrl(x.in_lat, x.in_lng)}" target="_blank" rel="noopener">Mở</a>` : '<span class="muted">-</span>') },
        { key: 'note', label: 'Ghi chú', get: x => x.note || '', cls: 'clip', optional: 'hide' }
      ],
      searchFields: [{ key: 'cust', label: 'Đại lý', get: x => x.partner_name }, { key: 'note', label: 'Ghi chú', get: x => x.note || '' }, ...(mgr ? [{ key: 'who', label: 'Sales', get: x => nameOf(x.profile_id) }] : [])],
      filters: [
        { key: 'today', group: 'Thời gian', label: 'Hôm nay', fn: x => x.visit_date === today() },
        TUAN,
        { key: 'm:cur', group: 'Thời gian', label: 'Tháng này', fn: x => String(x.visit_date).slice(0, 7) === curMonth() },
        { key: 'm:prev', group: 'Thời gian', label: 'Tháng trước', fn: x => String(x.visit_date).slice(0, 7) === prevMonth(curMonth()) },
        { key: 'ok', group: 'Tình trạng', label: 'Hợp lệ', fn: visitValid }, { key: 'bad', group: 'Tình trạng', label: 'Chưa hợp lệ (thiếu GPS hoặc ảnh)', fn: x => !visitValid(x) },
        ...Object.entries(RESULT).map(([k, t]) => ({ key: 'r:' + k, group: 'Kết quả', label: t, fn: x => x.result === k })),
        ...(mgr ? [{ key: 'mine', group: 'Sales', label: 'Của tôi', fn: x => x.profile_id === me }] : [])
      ],
      groupBys: [...(mgr ? [{ key: 'who', label: 'Sales', get: x => nameOf(x.profile_id) }] : []), { key: 'cust', label: 'Đại lý', get: x => x.partner_name }, { key: 'result', label: 'Kết quả', get: resultLabel }, { key: 'prov', label: 'Tỉnh / thành', get: x => custOf(x)?.province || 'Chưa rõ tỉnh' }, ...D.dateGroups('date', 'Ngày', x => x.visit_date)],
      presets: [
        { label: 'Lượt hợp lệ theo ngày', view: 'graph', filters: ['m:cur'], gv: { x: 'date:ngay', m: 'ok', type: 'bar' } },
        ...(mgr ? [{ label: 'Theo Sales, từng ngày', view: 'graph', filters: ['m:cur'], gv: { x: 'date:ngay', s: 'who', m: 'ok', type: 'stack' } },
          { label: 'Pivot: Sales × ngày (lượt hợp lệ)', view: 'pivot', filters: ['m:cur'], pv: { rows: ['who'], cols: ['date:ngay'], m: 'ok' } }] : []),
        { label: 'Theo kết quả', view: 'graph', filters: ['m:cur'], gv: { x: 'result', m: '__count', type: 'hbar' } },
        { label: 'Đại lý ghé nhiều nhất', view: 'graph', filters: ['m:cur'], gv: { x: 'cust', m: '__count', type: 'hbar' } },
        { label: 'Theo tỉnh / thành', view: 'graph', filters: ['m:cur'], gv: { x: 'prov', m: '__count', type: 'hbar' } },
        { label: 'Danh sách theo Sales › ngày', view: 'list', filters: ['m:cur'], groups: [...(mgr ? ['who'] : []), 'date:ngay'] }
      ],
      pivotRow: mgr ? 'who' : 'cust', pivotCol: 'date:ngay', pivotMeasure: 'ok'
    });
    const loc = D.filter('lv-visit-report', {}), LOC = { today: x => x.visit_date === today(), 'w:cur': TUAN.fn, 'm:cur': x => String(x.visit_date).slice(0, 7) === curMonth(), 'm:prev': x => String(x.visit_date).slice(0, 7) === prevMonth(curMonth()), ok: visitValid, bad: x => !visitValid(x) };
    const ds = visits().filter(x => (mgr || x.profile_id === me) && (loc.filters || []).every(k => (k.startsWith('r:') ? x.result === k.slice(2) : LOC[k] ? LOC[k](x) : true)));
    const hl = ds.filter(visitValid).length, ds7 = sum([...new Map(ds.filter(x => x.customer_id).sort((a, b) => a.visit_date.localeCompare(b.visit_date)).map(x => [x.customer_id, x])).values()], sold7);
    const xep = (ten, f, mau) => { const m = {}; ds.forEach(x => { const k = f(x); m[k] = (m[k] || 0) + 1; }); const l = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6), max = l[0]?.[1] || 1;
      return `<section class="card vt-xep"><h2>${ten}</h2>${l.map(([k, n]) => `<div><span>${esc(k)}</span><b class="num">${num(n)}</b><i><u style="width:${n / max * 100}%;background:${mau}"></u></i></div>`).join('')}</section>`; };
    $('.vt-tong', v).innerHTML = D.oSo([['Lượt ghé', num(ds.length)], ['Hợp lệ', ds.length ? D.pct(hl, ds.length) : '-', `${num(hl)} lượt`, 'tot'], ['Đại lý đã ghé', num(new Set(ds.map(x => x.customer_id || x.partner_name)).size)], ['Doanh số 7 ngày', D.short(ds7), 'sau lần ghé cuối']])
      + (ds.length ? `<div class="vt-hai">${xep('Kết quả làm việc', x => resultLabel(x) || 'Chưa ghi', '#14b08f')}${mgr ? xep('Theo Sales', x => nameOf(x.profile_id), '#4f6bed') : ''}</div>` : '');
    kyVt(v, 'lv-visit-report', `${num(ds.length)} lượt ghé`);
  }

  // Bản 8.0: nút Check-in và Tuyển Sales không còn trên thanh trên cùng; Check-in nằm ở thao tác nhanh (trang Hôm nay, nút + trên điện thoại), Tuyển Sales là link trên trang Hôm nay và trong "Thêm"

  // ================= Tính KPI và thu nhập =================
  const targets = () => S.sales_targets || [];
  const targetOf = (pid, m) => targets().find(t => t.profile_id === pid && t.month === m) || null;
  const counted = o => D.DOCS.order.counted.includes(o.status);
  const goodsAmt = o => Number(o.total) - Number(o.shipping_fee || 0);
  // Ngày giao hàng: phiếu xuất kho của đơn hoàn tất sớm nhất
  const deliveredOn = () => {
    const m = {};
    (S.pickings || []).forEach(pk => { if (pk.src_type === 'order' && pk.type === 'xuat' && pk.status === 'hoan_tat' && pk.done_at) { const d = localDay(pk.done_at); if (!m[pk.src_id] || d < m[pk.src_id]) m[pk.src_id] = d; } });
    return m;
  };
  // Đơn bị khách trả hàng (có phiếu nhập "Khách trả" đã hoàn tất)
  const returnedSet = () => new Set((S.pickings || []).filter(pk => pk.src_type === 'order' && pk.type === 'nhap' && pk.status === 'hoan_tat').map(pk => pk.src_id));
  // Chiết khấu thực tế của đơn so với đơn giá niêm yết trên đơn
  const orderCk = o => { const list = sum(o.items || [], i => Number(i.qty) * Number(i.price)); return list > 0 ? Math.max(0, (1 - goodsAmt(o) / list) * 100) : 0; };
  // Phân bổ tiền thu vào đơn: phiếu gắn đơn vào đúng đơn, phiếu không gắn đơn trừ dần đơn cũ nhất (giống công nợ)
  const collections = () => {
    const orders = S.orders.filter(o => counted(o) && o.partner_id).sort((a, b) => a.order_date.localeCompare(b.order_date) || a.id - b.id);
    const left = {}; orders.forEach(o => { left[o.id] = Number(o.total); });
    const byCust = {}; orders.forEach(o => (byCust[o.partner_id] ||= []).push(o));
    const out = [];
    const pays = S.payments.filter(p => p.direction === 'thu' && (p.category || 'ban_hang') === 'ban_hang' && (p.customer_id || p.order_id) && Number(p.amount) > 0).sort((a, b) => a.pay_date.localeCompare(b.pay_date) || a.id - b.id);
    pays.forEach(p => {
      let amt = Number(p.amount);
      const take = o => { if (amt <= 0 || !(left[o.id] > 0)) return; const use = Math.min(amt, left[o.id]); left[o.id] -= use; amt -= use; out.push({ order: o, date: p.pay_date, amount: use, pay: p }); };
      if (p.order_id) { const o = orders.find(x => x.id === p.order_id); if (o) take(o); }
      const cid = p.customer_id || orders.find(x => x.id === p.order_id)?.partner_id;
      (byCust[cid] || []).forEach(take);
    });
    return { out, left };
  };

  // Toàn bộ số liệu lương thưởng của 1 Sales trong 1 tháng
  function calc(pid, m, ctx) {
    const P = policy(), t = targetOf(pid, m) || {}, end = asOf(m), mStart = m + '-01';
    const W = P.weights;
    const inM = d => String(d || '').slice(0, 7) === m;
    const my = S.orders.filter(o => counted(o) && D.salesOf(o) === pid);
    // Ngày công, viếng thăm
    const vs = visits().filter(x => x.profile_id === pid && inM(x.visit_date));
    const byDay = {}; vs.filter(visitValid).forEach(x => { (byDay[x.visit_date] ||= new Set()).add(x.customer_id || x.partner_name); });
    const autoDays = new Set(vs.map(x => x.visit_date)).size;
    const days = t.work_days != null && t.work_days !== '' ? Number(t.work_days) : autoDays;
    const visitPts = sum(Object.values(byDay), s => Math.min(s.size, P.visit_per_day));
    const validVisits = sum(Object.values(byDay), s => s.size);
    // Doanh số tháng (đơn đã chốt, không tính phí ship)
    const revenue = sum(my.filter(o => inM(o.order_date) && o.order_date <= end), goodsAmt);
    const target = Number(t.revenue_target || 0);
    // Mở mới: khách có đơn thứ 2 trong tháng, đơn đó ≥ mức tối thiểu và do Sales này bán
    const allByCust = {}; S.orders.filter(counted).sort((a, b) => a.order_date.localeCompare(b.order_date) || a.id - b.id).forEach(o => { if (o.partner_id) (allByCust[o.partner_id] ||= []).push(o); });
    const newDealers = Object.values(allByCust).map(os => os[1]).filter(o => o && D.salesOf(o) === pid && inM(o.order_date) && goodsAmt(o) >= P.new_min_order);
    // Tái mua: khách đã mua của Sales này trước tháng, trong tháng có đơn ≥ mức tối thiểu
    const base = [...new Set(my.filter(o => o.order_date < mStart && o.partner_id).map(o => o.partner_id))];
    const rebuy = base.filter(cid => my.some(o => o.partner_id === cid && inM(o.order_date) && goodsAmt(o) >= P.rebuy_min_order));
    const hitTarget = target > 0 && revenue >= target;
    const cap = x => Math.max(0, Math.min(1, x || 0));
    const ach = {
      tiep_can: days ? cap(visitPts / (P.visit_per_day * days)) : 0,
      mo_moi: cap(newDealers.length / (P.new_dealers || 1)),
      tai_mua: hitTarget ? 1 : base.length ? cap(rebuy.length / base.length / (P.rebuy_share / 100)) : 0,
      doanh_so: target > 0 ? cap(revenue / target) : 0,
      cap_nhat: t.update_score != null && t.update_score !== '' ? cap(Number(t.update_score) / 100) : 0
    };
    const detail = {
      tiep_can: `${num(validVisits)} lượt hợp lệ / ${num(days)} ngày công (cần ${num(P.visit_per_day)}/ngày)`,
      mo_moi: `${num(newDealers.length)} / ${num(P.new_dealers)} đại lý${newDealers.length ? ': ' + newDealers.map(o => o.partner_name).join(', ') : ''}`,
      tai_mua: hitTarget ? 'Đạt doanh số được giao nên tính đủ' : base.length ? `${num(rebuy.length)} / ${num(base.length)} khách cũ tái mua (${D.pct(rebuy.length, base.length)}, cần ${num(P.rebuy_share)}%)` : 'Chưa có khách mở bán các tháng trước',
      doanh_so: target > 0 ? `${money(revenue)} / ${money(target)} (${D.pct(revenue, target)})` : 'Chưa giao chỉ tiêu doanh số',
      cap_nhat: t.update_score != null && t.update_score !== '' ? `Quản lý chấm ${num(t.update_score)}%` : 'Quản lý chưa chấm'
    };
    const kpis = KPI.map(k => { const a = P.kpi_mode === 'dat' ? (ach[k.k] >= 0.9999 ? 1 : 0) : ach[k.k]; return { ...k, weight: W[k.k], ach: ach[k.k], money: Math.round(P.kpi_total * W[k.k] / 100 * a), detail: detail[k.k] }; });
    const kpiMoney = sum(kpis, 'money');
    const over = target > 0 && revenue > target ? Math.round((revenue / target - 1) * (P.over_rate / 100) * P.kpi_total) : 0;
    // Thưởng năng suất trên tiền thu trong tháng
    const col = ctx.col.out.filter(c => D.salesOf(c.order) === pid && inM(c.date) && c.date <= end);
    const band = d => (d <= P.day_bands[0] ? 0 : d <= P.day_bands[1] ? 1 : d <= P.day_bands[2] ? 2 : 3);
    const prodLines = col.map(c => {
      const dv = ctx.deliv[c.order.id];
      const d = dv ? Math.max(0, dayDiff(dv, c.date)) : 0;
      const ck = orderCk(c.order);
      const tier = P.tiers.find(x => ck <= Number(x.max_ck) + 0.005);
      const returned = ctx.ret.has(c.order.id);
      const rate = returned || !tier ? 0 : Number(tier.rates[band(d)] || 0);
      const baseAmt = c.amount / (1 + Number(P.vat_pct || 0) / 100);
      const why = returned ? 'Đơn bị trả hàng' : !tier ? `CK ${D.num(Math.round(ck * 10) / 10)}% vượt mức cao nhất` : rate < 0 ? `Thu sau ${num(d)} ngày: trừ thưởng` : rate === 0 && band(d) >= 2 ? `Thu sau ${num(d)} ngày` : '';
      return { code: c.order.code, oid: c.order.id, partner: c.order.partner_name, date: c.date, delivered: dv || '', days: d, ck, amount: c.amount, base: Math.round(baseAmt), rate, bonus: Math.round(baseAmt * rate / 100), why };
    });
    const prod = sum(prodLines, 'bonus');
    // Nợ quá hạn của khách do Sales này bán (tính từ ngày giao hàng)
    const overdue = my.filter(o => (ctx.col.leftAt(o.id, end) > 0) && ctx.deliv[o.id] && dayDiff(ctx.deliv[o.id], end) >= P.overdue_days)
      .map(o => ({ code: o.code, oid: o.id, partner: o.partner_name, left: ctx.col.leftAt(o.id, end), days: dayDiff(ctx.deliv[o.id], end) }));
    const held = overdue.length && prod > 0 ? Math.round(prod * P.hold_pct / 100) : 0;
    const prevHeld = sum((S.payroll_runs || []).filter(r => r.month < m), r => sum((r.lines || []).filter(l => l.profile_id === pid), l => Number(l.held || 0) - Number(l.released || 0)));
    const released = !overdue.length && prevHeld > 0 ? prevHeld : 0;
    const baseSalary = t.base_salary != null && t.base_salary !== '' ? Number(t.base_salary) : P.base_salary;
    const allowance = t.allowance === false ? 0 : days * (Number(P.meal_per_day) + Number(P.fuel_per_day));
    const adjust = Number(t.adjust || 0);
    const total = baseSalary + allowance + kpiMoney + over + prod - held + released + adjust;
    return { profile_id: pid, name: nameOf(pid), month: m, hasTarget: !!t.id, days, autoDays, revenue, target, kpis, kpi: kpiMoney, over, prodLines, prod, overdue, held, prevHeld, released, base: baseSalary, allowance, adjust, adjust_note: t.note || '', total: Math.round(total) };
  }
  // Ngữ cảnh dùng chung cho cả bảng (tránh tính lại phân bổ tiền thu cho từng người)
  const makeCtx = () => {
    const c = collections();
    // Còn nợ của đơn tính tới 1 ngày: tổng đơn trừ tiền thu tới ngày đó
    const paidTo = {}; c.out.forEach(x => { (paidTo[x.order.id] ||= []).push(x); });
    c.leftAt = (oid, day) => { const o = S.orders.find(x => x.id === oid); return Math.max(0, Number(o.total) - sum((paidTo[oid] || []).filter(x => x.date <= day), 'amount')); };
    return { col: c, deliv: deliveredOn(), ret: returnedSet() };
  };
  D.salesPayCalc = (pid, m) => calc(pid, m, makeCtx());
  const runOf = m => (S.payroll_runs || []).find(r => r.month === m) || null;
  // Người có trong bảng lương tháng: có chỉ tiêu tháng đó
  const payPeople = m => targets().filter(t => t.month === m && !noPay().has(String(t.profile_id))).map(t => t.profile_id).filter((x, i, a) => a.indexOf(x) === i);

  // ================= Trang KPI tháng =================
  const monthPicker = (st, onChange) => `<span class="dates"><input type="month" id="mon" value="${esc(st.m)}" aria-label="Tháng"></span>`;
  const bindMonth = (v, st) => { const i = $('#mon', v); if (i) i.onchange = () => { if (i.value) { st.m = i.value; D.route(); } }; };
  // Chọn tháng bằng hai mũi tên
  const thangNut = m => `<div class="th-nut"><button type="button" data-th="-1" aria-label="Tháng trước">‹</button><label><b>Tháng ${esc(monthLabel(m))}</b><input type="month" id="mon" value="${esc(m)}" aria-label="Chọn tháng"></label><button type="button" data-th="1" aria-label="Tháng sau">›</button></div>`;
  const ganThang = (v, st) => { bindMonth(v, st); $$('[data-th]', v).forEach(b => { b.onclick = () => { const [y, m] = st.m.split('-').map(Number), d = new Date(y, m - 1 + Number(b.dataset.th), 1, 12); st.m = D.ymd(d).slice(0, 7); D.route(); }; }); };
  const bar = a => `<span class="kp-bar"><i style="width:${Math.round(a * 100)}%"></i></span>`;

  function kpiPage(v) {
    D.nav = 'luong-thuong/kpi';
    const st = D.filter('lt-kpi', { m: curMonth() }), mgr = D.isMgr(), P = policy();
    const ctx = makeCtx();
    const people = mgr ? payPeople(st.m) : payPeople(st.m).filter(x => x === S.me.id);
    const rows = people.map(pid => calc(pid, st.m, ctx));
    v.innerHTML = `<div class="page-head"><div><h1>KPI tháng ${esc(monthLabel(st.m))}</h1><p class="sub">KPI tổng ${money(P.kpi_total)}/tháng, ${P.kpi_mode === 'dat' ? 'từng tiêu chí phải đạt đủ mới được tính' : 'mỗi tiêu chí tính theo tỷ lệ hoàn thành (tối đa 100%)'}. Vượt doanh số: thưởng = tỷ lệ vượt × ${num(P.over_rate)}% × ${money(P.kpi_total)}, không giới hạn.</p></div>
        <div class="acts">${monthPicker(st)}${mgr ? '<a class="btn" href="#/luong-thuong/chi-tieu">Chỉ tiêu tháng</a>' : ''}</div></div>
      ${!rows.length ? `<div class="card">${D.empty('Chưa giao chỉ tiêu tháng này', mgr ? 'Vào "Chỉ tiêu tháng" để thêm Sales và giao doanh số.' : 'Quản lý chưa giao chỉ tiêu tháng này cho bạn.')}</div>` : ''}
      <div class="grid g2">${rows.map(r => `<div class="card kp-card">
        <div class="card-head"><h2>${esc(r.name)}</h2><span class="small">KPI <b>${money(r.kpi)}</b>${r.over ? ` · vượt <b>${money(r.over)}</b>` : ''}</span></div>
        <table class="lines kp-tbl"><thead><tr><th>KPI</th><th class="r">Tỷ trọng</th><th>Hoàn thành</th><th class="r">Tiền</th></tr></thead><tbody>
          ${r.kpis.map(k => `<tr><td><b>${esc(k.label)}</b><div class="small muted">${esc(k.detail)}</div></td><td class="r">${num(k.weight)}%</td><td>${bar(k.ach)} <span class="small">${D.num(Math.round(k.ach * 100))}%</span></td><td class="r">${money(k.money)}</td></tr>`).join('')}
        </tbody></table>
        ${mgr || r.profile_id === S.me.id ? `<p class="small" style="margin:10px 0 0">Thu nhập tạm tính: <b>${money(r.total)}</b>${mgr ? ` · <a href="#/luong-thuong?m=${esc(st.m)}&ct=${encodeURIComponent(r.profile_id)}">Xem cách tính</a>` : ''} (lương ${D.short(r.base)}, phụ cấp ${D.short(r.allowance)}, KPI ${D.short(r.kpi + r.over)}, năng suất ${D.short(r.prod - r.held + r.released)})</p>` : ''}
      </div>`).join('')}</div>`;
    bindMonth(v, st);
  }

  // ================= Chỉ tiêu tháng (Quản lý) =================
  function targetsPage(v) {
    D.nav = 'luong-thuong/chi-tieu';
    if (!D.isMgr()) return D.go('luong-thuong/kpi');
    const st = D.filter('lt-kpi', { m: curMonth() }), P = policy();
    const run = runOf(st.m), locked = !!run;
    const rows = targets().filter(t => t.month === st.m && !noPay().has(String(t.profile_id)));
    const ctx = makeCtx(), k = locked ? 'disabled' : '', dat = pid => calc(pid, st.m, ctx).revenue;
    const o = (ten, cls, val, ph, mode = 'numeric') => `<label><span>${ten}</span><input class="${cls} money" inputmode="${mode}" value="${val}" placeholder="${ph}" ${k}></label>`;
    const rowHtml = t => { const d = dat(t.profile_id), g = Number(t.revenue_target) || 0, p = g ? Math.round(d / g * 100) : null;
      const doi = [t.base_salary != null && t.base_salary !== '' ? 'lương riêng' : '', t.allowance === false ? 'không phụ cấp' : '', t.work_days != null && t.work_days !== '' ? `${t.work_days} ngày công` : '', t.update_score != null && t.update_score !== '' ? `tiến độ ${t.update_score}%` : '', Number(t.adjust) ? 'có điều chỉnh' : ''].filter(Boolean).join(', ');
      return `<section class="card tg-the" data-pid="${esc(t.profile_id)}" data-id="${t.id || ''}">
      <header><span class="avatar">${esc(D.initials(nameOf(t.profile_id)))}</span><div><b>${esc(nameOf(t.profile_id))}</b><small>Đã bán ${money(d)}${p == null ? '' : ` · đạt ${p}%`}</small></div>${locked ? '' : '<button type="button" class="icon-btn" aria-label="Bỏ khỏi tháng">×</button>'}</header>
      <label class="tg-ds"><span>Doanh số giao</span><input class="rt money" inputmode="numeric" value="${D.fmtMoneyInput(t.revenue_target)}" placeholder="0" ${k}></label>
      <span class="vt-thanh"><i style="width:${Math.min(100, p || 0)}%"></i></span>
      <details ${doi ? '' : ''}><summary>Lương, ngày công, điều chỉnh<small>${esc(doi || 'theo chính sách chung')}</small></summary><div class="tg-luoi">
        ${o('Lương cơ bản', 'bs', t.base_salary != null && t.base_salary !== '' ? D.fmtMoneyInput(t.base_salary) : '', esc(D.fmtMoneyInput(P.base_salary)))}
        ${o('Ngày công', 'wd qty', t.work_days != null && t.work_days !== '' ? esc(String(t.work_days)) : '', 'Tự tính')}
        ${o('Cập nhật tiến độ (%)', 'us qty', t.update_score != null && t.update_score !== '' ? esc(String(t.update_score)) : '', '0 - 100')}
        ${o('Điều chỉnh (+/-)', 'ad qty', Number(t.adjust) ? esc(String(t.adjust)) : '', 'vd -200000', 'text')}
        <label class="tg-rong"><span>Lý do điều chỉnh</span><input class="nt" value="${esc(t.note || '')}" ${k}></label>
        <label class="check tg-rong"><input type="checkbox" class="al" ${t.allowance === false ? '' : 'checked'} ${k}> Hưởng phụ cấp cơm, xăng</label></div></details></section>`; };
    const notIn = salesList().filter(p => !rows.some(t => t.profile_id === p.id));
    const giao = sum(rows, t => Number(t.revenue_target) || 0), ban = sum(rows, t => dat(t.profile_id));
    v.innerHTML = `<div class="page-head"><div><h1>Chỉ tiêu tháng</h1></div></div>${thangNut(st.m)}
      ${D.oSo([['Sales', num(rows.length)], ['Tổng giao', D.short(giao)], ['Đã bán', D.short(ban), giao ? D.pct(ban, giao) + ' chỉ tiêu' : '', 'tot']])}
      ${locked ? '<div class="card warnbox" style="margin-bottom:12px">Bảng lương tháng này đã chốt nên chỉ tiêu không sửa được. Mở lại bảng lương nếu cần sửa.</div>' : ''}
      ${!locked && !rows.length && targets().some(t => t.month === prevMonth(st.m)) ? '<button type="button" class="btn tint tg-chep" id="cpy">Chép từ tháng trước</button>' : ''}
      <form id="tgf" novalidate><div id="tgr" class="tg-ds2">${rows.map(rowHtml).join('')}</div>
        ${!rows.length ? '<p class="small muted tg-trong">Chưa có Sales nào trong tháng. Chọn người ở ô bên dưới để giao chỉ tiêu.</p>' : ''}
        ${!locked ? `${notIn.length ? `<select id="addp" aria-label="Thêm Sales"><option value="">+ Thêm Sales vào tháng</option>${notIn.map(p => `<option value="${esc(p.id)}">${esc(p.full_name)}</option>`).join('')}</select>` : ''}<div class="luu-dinh"><button type="submit" class="btn primary">Lưu chỉ tiêu</button></div>` : ''}
      </form>
      <p class="small muted">Chỉ Sales có trong trang này mới được tính KPI và lương. Ngày công để trống thì tính theo số ngày có viếng thăm.</p>`;
    // moneyBlur bỏ dấu trừ: ô Điều chỉnh (.ad) mang lớp qty để không bị định dạng, số âm là khoản trừ lương
    ganThang(v, st); D.moneyBlur?.($('#tgf', v));
    const tb = $('#tgr', v);
    const bindRow = tr => { const x = $('.icon-btn', tr); if (x) x.onclick = () => tr.remove(); };
    $$('.tg-the', tb).forEach(bindRow);
    const ap = $('#addp', v); if (ap) ap.onchange = () => { if (!ap.value) return; tb.insertAdjacentHTML('beforeend', rowHtml({ profile_id: ap.value, revenue_target: 0, allowance: true })); bindRow(tb.lastElementChild); $('.tg-trong', v)?.remove(); ap.querySelector(`option[value="${CSS.escape(ap.value)}"]`)?.remove(); ap.value = ''; };
    const cp = $('#cpy', v); if (cp) cp.onclick = async () => {
      const src = targets().filter(t => t.month === prevMonth(st.m));
      const ok = await D.attempt(async () => { for (const t of src) await D.Store.saveRow('sales_targets', { profile_id: t.profile_id, month: st.m, revenue_target: t.revenue_target, base_salary: t.base_salary ?? null, allowance: t.allowance !== false, work_days: null, update_score: null, adjust: 0, note: '' }); }, `Đã chép ${num(src.length)} Sales từ tháng trước`);
      if (ok) { await D.refresh(true); D.route(); }
    };
    const f = $('#tgf', v);
    f.onsubmit = async e => {
      e.preventDefault(); if (locked) return;
      const keep = [];
      const numOrNull = s => (String(s).trim() === '' ? null : D.parseQty(s));
      const ok = await D.attempt(async () => {
        for (const tr of $$('.tg-the', tb)) {
          const us = numOrNull($('.us', tr).value);
          if (us != null && (us < 0 || us > 100)) throw new Error('Điểm cập nhật tiến độ từ 0 đến 100');
          const adj = Number(String($('.ad', tr).value).replace(/[^\d-]/g, '')) || 0;
          const row = { id: Number(tr.dataset.id) || undefined, profile_id: tr.dataset.pid, month: st.m, revenue_target: D.parseMoney($('.rt', tr).value),
            base_salary: $('.bs', tr).value.trim() ? D.parseMoney($('.bs', tr).value) : null, allowance: $('.al', tr).checked,
            work_days: numOrNull($('.wd', tr).value), update_score: us, adjust: adj, note: $('.nt', tr).value.trim() };
          const sv = await D.Store.saveRow('sales_targets', row); keep.push(sv.id || row.id);
        }
        for (const t of rows) if (!keep.includes(t.id)) await D.Store.deleteRow('sales_targets', t.id);
      }, 'Đã lưu chỉ tiêu');
      if (ok) { await D.refresh(true); D.route(); }
    };
  }

  // ================= Bảng lương =================
  let ctFor = null;
  function payrollPage(v) {
    D.nav = 'luong-thuong';
    if (!D.isMgr()) return D.go('luong-thuong/kpi');
    const st = D.filter('lt-kpi', { m: curMonth() });
    const run = runOf(st.m);
    const ctx = makeCtx();
    const lines = run ? run.lines || [] : payPeople(st.m).map(pid => calc(pid, st.m, ctx));
    const stLabel = !run ? D.pill('Tạm tính', 'var(--gray)') : run.status === 'da_chi' ? D.pill('Đã chi lương', 'var(--good)') : D.pill('Đã chốt', 'var(--s-xn)');
    const T = k => sum(lines, k);
    v.innerHTML = `<div class="page-head"><div><h1>Bảng lương Sales ${esc(monthLabel(st.m))} ${stLabel}</h1><p class="sub">Thực lĩnh = lương cơ bản + phụ cấp (cơm, xăng × ngày công) + KPI + thưởng vượt doanh số + thưởng năng suất - tạm giữ + hoàn trả tạm giữ kỳ trước + điều chỉnh. ${run ? 'Số liệu đã chốt, không tự đổi theo dữ liệu mới.' : 'Đang tạm tính theo dữ liệu hiện tại.'}</p></div>
        <div class="acts">${monthPicker(st)}
          ${!run && lines.length ? '<button type="button" class="btn primary" id="lock">Chốt bảng lương</button>' : ''}
          ${run && run.status !== 'da_chi' ? '<button type="button" class="btn primary" id="pay">Chi lương</button><button type="button" class="btn" id="reopen">Mở lại</button>' : ''}
          <a class="btn" href="#/luong-thuong/chi-tieu">Chỉ tiêu tháng</a></div></div>
      ${!lines.length ? `<div class="card">${D.empty('Chưa có Sales trong tháng', 'Vào "Chỉ tiêu tháng" để thêm Sales và giao doanh số.')}</div>` : `<div class="card"><div class="sp-wrap"><table class="lines pr-tbl"><thead><tr>
          <th>Sales</th><th class="r">Lương cơ bản</th><th class="r">Ngày công</th><th class="r">Phụ cấp</th><th class="r">KPI</th><th class="r">Thưởng vượt</th><th class="r">Năng suất</th><th class="r">Tạm giữ</th><th class="r">Hoàn trả</th><th class="r">Điều chỉnh</th><th class="r">Thực lĩnh</th></tr></thead>
        <tbody>${lines.map((l, i) => `<tr class="click" data-i="${i}" tabindex="0"><td><b>${esc(l.name)}</b>${l.overdue?.length ? ` ${D.pill('Nợ ≥ ' + num(policy().overdue_days) + ' ngày', 'var(--bad)')}` : ''}</td><td class="r">${money(l.base)}</td><td class="r">${num(l.days)}</td><td class="r">${money(l.allowance)}</td><td class="r">${money(l.kpi)}</td><td class="r">${money(l.over)}</td><td class="r">${money(l.prod)}</td><td class="r ${l.held ? 'owe' : ''}">${l.held ? '-' + money(l.held) : money(0)}</td><td class="r">${money(l.released)}</td><td class="r">${money(l.adjust)}</td><td class="r"><b>${money(l.total)}</b></td></tr>`).join('')}</tbody>
        <tfoot><tr><td><b>Tổng (${num(lines.length)})</b></td><td class="r">${money(T('base'))}</td><td></td><td class="r">${money(T('allowance'))}</td><td class="r">${money(T('kpi'))}</td><td class="r">${money(T('over'))}</td><td class="r">${money(T('prod'))}</td><td class="r">${T('held') ? '-' + money(T('held')) : money(0)}</td><td class="r">${money(T('released'))}</td><td class="r">${money(T('adjust'))}</td><td class="r"><b>${money(T('total'))}</b></td></tr></tfoot></table></div>
        <p class="small muted" style="margin:8px 0 0">Bấm 1 dòng để xem cách tính.</p></div>`}`;
    bindMonth(v, st);
    $$('tr.click', v).forEach(tr => { tr.onclick = () => lineSheet(lines[Number(tr.dataset.i)]); tr.onkeydown = e => { if (e.key === 'Enter') lineSheet(lines[Number(tr.dataset.i)]); }; });
    const lk = $('#lock', v); if (lk) lk.onclick = async () => {
      if (lines.some(l => !l.target)) { if (!(await D.confirm('Có Sales chưa giao doanh số', 'KPI doanh số và tái mua của người đó sẽ là 0. Vẫn chốt?', 'Vẫn chốt', false))) return; }
      if (!(await D.confirm(`Chốt bảng lương tháng ${monthLabel(st.m)}?`, `Tổng thực lĩnh ${money(T('total'))}. Số liệu được lưu lại, dữ liệu bán hàng đổi sau đó không làm đổi bảng lương. Mở lại được khi chưa chi.`, 'Chốt', false))) return;
      const snap = lines.map(l => ({ ...l, prodLines: l.prodLines.map(x => ({ ...x })), kpis: l.kpis.map(k => ({ k: k.k, label: k.label, weight: k.weight, ach: k.ach, money: k.money, detail: k.detail })) }));
      const ok = await D.attempt(() => D.Store.saveRow('payroll_runs', { month: st.m, status: 'chot', lines: snap, note: '' }), 'Đã chốt bảng lương');
      if (ok) { await D.refresh(true); D.route(); }
    };
    const ro = $('#reopen', v); if (ro) ro.onclick = async () => {
      if (!(await D.confirm('Mở lại bảng lương?', 'Bảng lương quay về tạm tính theo dữ liệu hiện tại.', 'Mở lại', false))) return;
      const ok = await D.attempt(() => D.Store.deleteRow('payroll_runs', run.id), 'Đã mở lại'); if (ok) { await D.refresh(true); D.route(); }
    };
    const py = $('#pay', v); if (py) py.onclick = () => paySheet(run);
    // Mở thẳng cách tính của 1 Sales (link từ trang KPI)
    const ct = ctFor; ctFor = null;
    if (ct) { const l = lines.find(x => x.profile_id === ct); if (l) lineSheet(l); }
  }
  function paySheet(run) {
    const pay = (run.lines || []).filter(l => l.total > 0);
    D.sheet({
      title: `Chi lương tháng ${monthLabel(run.month)}`, submit: 'Ghi phiếu chi',
      body: `<p class="small" style="margin:0 0 10px">Mỗi Sales 1 phiếu chi nhóm "Lương, thưởng", ghi vào Sổ quỹ và Lời lỗ. ${num(pay.length)} phiếu, tổng ${money(sum(pay, 'total'))}.</p>
        <div class="form-grid"><label class="field"><span>Ngày chi</span><input type="date" name="d" value="${esc(today())}"></label>
        <label class="field"><span>Hình thức</span><select name="m">${Object.entries(D.METHOD).map(([k, t]) => `<option value="${k}" ${k === 'chuyen_khoan' ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div>`,
      onSubmit: async form => {
        const ok = await D.attempt(async () => {
          const lines = (run.lines || []).map(l => ({ ...l }));
          for (const l of lines) {
            if (!(l.total > 0) || l.payment_id) continue;
            const p = await D.Store.saveRow('payments', { pay_date: form.d.value || today(), direction: 'chi', category: 'luong', partner_name: l.name, amount: l.total, method: form.m.value, note: `Lương thưởng Sales tháng ${monthLabel(run.month)}` });
            l.payment_id = p?.id || null;
          }
          await D.Store.saveRow('payroll_runs', { id: run.id, status: 'da_chi', lines });
        }, 'Đã ghi phiếu chi lương');
        if (ok) { await D.refresh(true); D.route(); }
        return !!ok;
      }
    });
  }
  function lineSheet(l) {
    const P = policy();
    D.sheet({
      title: `${l.name} · tháng ${monthLabel(l.month)}`, wide: true, submit: 'Đóng', onSubmit: () => true,
      body: `<div class="pr-sum">
          <div><span>Lương cơ bản</span><b>${money(l.base)}</b></div>
          <div><span>Phụ cấp cơm, xăng · ${num(l.days)} ngày công${l.days !== l.autoDays ? ` (tự tính ${num(l.autoDays)})` : ''}</span><b>${money(l.allowance)}</b></div>
          <div><span>KPI tháng</span><b>${money(l.kpi)}</b></div>
          <div><span>Thưởng vượt doanh số</span><b>${money(l.over)}</b></div>
          <div><span>Thưởng năng suất</span><b>${money(l.prod)}</b></div>
          ${l.held ? `<div class="owe"><span>Tạm giữ ${num(P.hold_pct)}% năng suất (có nợ ≥ ${num(P.overdue_days)} ngày)</span><b>-${money(l.held)}</b></div>` : ''}
          ${l.released ? `<div><span>Hoàn trả tạm giữ kỳ trước</span><b>${money(l.released)}</b></div>` : l.prevHeld ? `<div class="muted"><span>Đang tạm giữ từ kỳ trước (chưa hoàn vì còn nợ quá hạn)</span><b>${money(l.prevHeld)}</b></div>` : ''}
          ${l.adjust ? `<div><span>Điều chỉnh${l.adjust_note ? ': ' + esc(l.adjust_note) : ''}</span><b>${money(l.adjust)}</b></div>` : ''}
          <div class="tot"><span>Thực lĩnh</span><b>${money(l.total)}</b></div></div>
        <h3>KPI</h3><table class="lines"><tbody>${(l.kpis || []).map(k => `<tr><td><b>${esc(k.label)}</b> <span class="small muted">${num(k.weight)}%</span><div class="small muted">${esc(k.detail)}</div></td><td>${bar(k.ach)}</td><td class="r">${money(k.money)}</td></tr>`).join('')}</tbody></table>
        <h3 style="margin-top:14px">Thưởng năng suất theo tiền thu (${num((l.prodLines || []).length)} lần thu)</h3>
        ${(l.prodLines || []).length ? `<div class="sp-wrap"><table class="lines"><thead><tr><th>Đơn</th><th>Khách</th><th>Ngày giao</th><th>Ngày thu</th><th class="r">Số ngày</th><th class="r">CK đơn</th><th class="r">Tiền thu trước VAT</th><th class="r">Mức</th><th class="r">Thưởng</th></tr></thead><tbody>
          ${l.prodLines.map(x => `<tr><td><a href="#/ban-hang/${x.oid}">${esc(x.code)}</a></td><td>${esc(x.partner)}</td><td>${esc(fmtDate(x.delivered) || 'Chưa giao')}</td><td>${esc(fmtDate(x.date))}</td><td class="r">${num(x.days)}</td><td class="r">${D.num(Math.round(x.ck * 10) / 10)}%</td><td class="r">${money(x.base)}</td><td class="r">${D.num(x.rate)}%${x.why ? `<div class="small muted">${esc(x.why)}</div>` : ''}</td><td class="r"><b>${money(x.bonus)}</b></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Không có tiền thu trong tháng.</p>'}
        ${(l.overdue || []).length ? `<h3 style="margin-top:14px">Nợ quá ${num(P.overdue_days)} ngày (tính từ ngày giao)</h3><div class="list">${l.overdue.slice(0, 15).map(o => `<a class="item" href="#/ban-hang/${o.oid}"><span class="main"><b>${esc(o.code)} · ${esc(o.partner)}</b><span>${num(o.days)} ngày</span></span><span class="side"><b class="owe">${money(o.left)}</b></span></a>`).join('')}</div>${l.overdue.length > 15 ? `<p class="small" style="margin:6px 0 0">và ${num(l.overdue.length - 15)} đơn khác, tổng nợ quá hạn ${money(sum(l.overdue, 'left'))}. Xem đủ ở Kế toán > Tuổi nợ phải thu.</p>` : ''}` : ''}`
    });
  }

  // ================= Chính sách =================
  function policyPage(v) {
    D.nav = 'luong-thuong/chinh-sach';
    const mgr = D.isMgr(), P = policy(), dis = mgr ? '' : 'disabled';
    const W = P.weights, B = P.day_bands;
    const inp = (n, val, ph = '') => `<input name="${n}" class="money" inputmode="numeric" value="${esc(D.fmtMoneyInput(val))}" placeholder="${esc(ph)}" ${dis}>`;
    const pct = (n, val) => `<input name="${n}" class="money qty" inputmode="decimal" value="${esc(String(val).replace('.', ','))}" ${dis}>`;
    const dv = (html, u) => `<span class="cs-i">${html}<i>${u}</i></span>`;
    const o = (ten, phu, html, u) => `<label class="cs-o"><span>${ten}${phu ? `<small>${phu}</small>` : ''}</span>${dv(html, u)}</label>`;
    const nh = [`Thu trong ${B[0]} ngày`, `${B[0] + 1} đến ${B[1]} ngày`, `${B[1] + 1} đến ${B[2]} ngày`, `Từ ${B[2] + 1} ngày`];
    // Bậc chiết khấu: ô CK nhận 15 hoặc 20+5 (chiết khấu chồng); bậc thêm mới thưởng 0%
    const tierRow = t => `<div class="pol-tier"><div class="cs-b"><span>Chiết khấu đến</span>${dv(`<input class="money qty t-ck" inputmode="text" value="${esc(t.ck_txt || String(t.max_ck).replace('.', ','))}" aria-label="Chiết khấu tối đa, vd 15 hoặc 20+5" ${dis}>`, '%')}${t.ck_txt ? `<small>= ${D.pctTxt(t.max_ck)}%</small>` : ''}${mgr ? '<button type="button" class="icon-btn t-x" aria-label="Xoá mức">×</button>' : ''}</div>
      <div class="cs-4">${t.rates.map((r, i) => `<label><small>${nh[i]}</small>${dv(`<input class="money qty t-r" inputmode="text" value="${esc(String(r).replace('.', ','))}" aria-label="${nh[i]}: tỷ lệ thưởng, số âm là trừ" ${dis}>`, '%')}</label>`).join('')}</div></div>`;
    const kpi = (ten, w, mo) => `<div class="cs-k"><div><b>${ten}</b>${dv(pct(w, W[w.slice(2)]), '%')}</div><p>${mo}</p></div>`;
    const st = D.filter('chinh-sach', { mo: ['1'] });
    const phan = (n, ten, tom, than) => `<details class="card cs-p" data-p="${n}" ${st.mo.includes(n) ? 'open' : ''}><summary><i>${n}</i><span><b>${ten}</b><small>${tom}</small></span></summary><div>${than}</div></details>`;
    v.innerHTML = `<div class="page-head"><div><h1>Chính sách lương thưởng</h1></div></div>
      ${D.oSo([['Lương cơ bản', D.short(P.base_salary), 'mỗi tháng'], ['KPI đủ 100%', D.short(P.kpi_total), 'mỗi tháng'], ['Phụ cấp', D.short(Number(P.meal_per_day) + Number(P.fuel_per_day)), 'mỗi ngày công']])}
      <form id="pol" class="pol cs ${mgr ? '' : 'ro'}" novalidate>
        ${phan('1', 'Lương cơ bản và phụ cấp', `${money(P.base_salary)} mỗi tháng`, `${o('Lương cơ bản', 'mỗi tháng', inp('base_salary', P.base_salary), 'đ')}${o('Phụ cấp cơm', 'mỗi ngày công', inp('meal_per_day', P.meal_per_day), 'đ')}${o('Phụ cấp xăng xe', 'mỗi ngày công', inp('fuel_per_day', P.fuel_per_day), 'đ')}
          <label class="cs-r"><span>Phạm vi phụ cấp</span><input name="allowance_note" value="${esc(P.allowance_note)}" ${dis}></label>
          <p class="cs-g">Ngày công là số ngày có viếng thăm đại lý. Sales ngoài địa bàn thì bỏ chọn phụ cấp ở Chỉ tiêu tháng.</p>`)}
        ${phan('2', 'KPI tháng', `${money(P.kpi_total)}, 5 tiêu chí`, `${o('Tổng tiền KPI', 'mỗi tháng', inp('kpi_total', P.kpi_total), 'đ')}${o('Bán kính check-in', '', pct('visit_radius_m', P.visit_radius_m ?? 10), 'm')}
          <label class="cs-r"><span>Cách tính từng tiêu chí</span><select name="kpi_mode" ${dis}><option value="ty_le" ${P.kpi_mode !== 'dat' ? 'selected' : ''}>Theo tỷ lệ hoàn thành (tối đa 100%)</option><option value="dat" ${P.kpi_mode === 'dat' ? 'selected' : ''}>Phải đạt đủ mới được tính</option></select></label>
          <h3>Tỷ trọng từng tiêu chí <em data-tong></em></h3>
          ${kpi('Đại lý tiếp cận', 'w_tiep_can', `Viếng thăm từ ${pct('visit_per_day', P.visit_per_day)} đại lý mỗi ngày, có GPS và hình ảnh`)}
          ${kpi('Đại lý mở mới', 'w_mo_moi', `Từ ${pct('new_dealers', P.new_dealers)} đại lý mỗi tháng có đơn thứ 2 từ ${inp('new_min_order', P.new_min_order)} đ`)}
          ${kpi('Đại lý tái mua', 'w_tai_mua', `Từ ${pct('rebuy_share', P.rebuy_share)}% khách cũ mua lại từ ${inp('rebuy_min_order', P.rebuy_min_order)} đ mỗi lần, hoặc đạt doanh số được giao`)}
          ${kpi('Đạt doanh số tháng', 'w_doanh_so', 'Theo chỉ tiêu doanh số tháng được giao')}
          ${kpi('Cập nhật tiến độ mục tiêu', 'w_cap_nhat', 'Quản lý chấm % ở Chỉ tiêu tháng')}
          ${o('Thưởng vượt doanh số', `tỷ lệ vượt × mức này × ${money(P.kpi_total)}, không giới hạn`, pct('over_rate', P.over_rate), '%')}`)}
        ${phan('3', 'Thưởng năng suất', `${P.tiers.length} mức chiết khấu, tính trên tiền thực thu`, `<div class="cs-t">${P.tiers.map(tierRow).join('')}</div>
          ${mgr ? '<button type="button" class="btn tint sm" id="addtier">+ Thêm mức chiết khấu</button>' : ''}
          <label class="cs-r"><span>Mốc khoảng ngày thu</span><input name="day_bands" value="${esc(B.join(', '))}" ${dis}></label>
          ${o('Thuế GTGT gồm trong tiền thu', '', pct('vat_pct', P.vat_pct), '%')}${o('Nợ quá hạn từ', '', pct('overdue_days', P.overdue_days), 'ngày')}${o('Tạm giữ lương năng suất', 'khi có nợ quá hạn', pct('hold_pct', P.hold_pct), '%')}
          <ul class="cs-g"><li>Tính trên tiền thực thu trước VAT của từng đơn, đếm ngày từ lúc giao hàng tới lúc thu. Thu càng nhanh, thưởng càng cao.</li>
            <li>Mức chiết khấu là chiết khấu thực tế của đơn so với giá niêm yết. 20+5 là giảm 20% rồi giảm tiếp 5%, tức 24%. Đơn chiết khấu cao hơn mức cuối thì không có thưởng.</li>
            <li>Đơn bị trả lại không tính. Số âm là mức trừ khi thu từ ngày thứ ${num(B[2] + 1)}.</li>
            <li>Có nợ từ ${num(P.overdue_days)} ngày thì tạm giữ tối đa ${num(P.hold_pct)}% lương năng suất, trả lại vào kỳ lương sau khi thu hết nợ đó.</li></ul>`)}
        ${phan('4', 'Người không tính lương', `${num((P.no_payroll || []).length)} người`, `<p class="cs-g">Người được chọn không có trong Chỉ tiêu tháng và Bảng lương, ví dụ cộng tác viên chỉ ăn chia lợi nhuận.</p>
          <div class="np-list">${S.profiles.filter(p => p.active !== false).map(p => `<label class="check"><input type="checkbox" name="np" value="${esc(p.id)}" ${(P.no_payroll || []).map(String).includes(String(p.id)) ? 'checked' : ''} ${dis}> ${esc(D.nameOf(p.id))}</label>`).join('')}</div>`)}
        ${phan('5', 'Điều kiện chung', '6 điều', `<ul class="cs-g"><li>Hoàn thành KPI được giao.</li><li>Tuân thủ chính sách giá.</li><li>Không bán sai khu vực, khách hàng được phân công.</li><li>Báo cáo đầy đủ, đúng hạn: viếng thăm, hoạt động, đơn hàng trên app.</li>
          <li>Không phát sinh công nợ quá hạn do lỗi quản lý.</li><li>Tuân thủ nội quy, quy trình của nhà phân phối.</li></ul>
          <p><b>Thu nhập của Sales không giới hạn, phụ thuộc năng lực, kết quả bán hàng và tốc độ thu hồi công nợ.</b></p>`)}
        ${mgr ? '<div class="luu-dinh"><button type="submit" class="btn primary">Lưu chính sách</button><button type="button" class="btn" id="pdef">Về mặc định</button></div>' : ''}
      </form>`;
    $$('.cs-p', v).forEach(d => { d.ontoggle = () => { st.mo = $$('.cs-p[open]', v).map(x => x.dataset.p); }; });
    const f = $('#pol', v);
    if (!mgr) return;
    D.moneyBlur?.(f);
    const q = n => D.parseQty(f[n].value), m = n => D.parseMoney(f[n].value);
    const tongW = () => { const t = ['w_tiep_can', 'w_mo_moi', 'w_tai_mua', 'w_doanh_so', 'w_cap_nhat'].reduce((x, n) => x + D.parseQty(f[n].value), 0), e = $('[data-tong]', f); e.textContent = `Tổng ${D.num(t)}%`; e.className = Math.abs(t - 100) < 0.001 ? 'ok' : 'bad'; };
    f.addEventListener('input', tongW); tongW();
    const tbody = $('.cs-t', f);
    const bindTier = tr => { const x = $('.t-x', tr); if (x) x.onclick = () => tr.remove(); };
    $$('.pol-tier', f).forEach(bindTier);
    const at = $('#addtier', f); if (at && tbody) at.onclick = () => { tbody.insertAdjacentHTML('beforeend', tierRow({ max_ck: '', rates: [0, 0, 0, 0] })); bindTier(tbody.lastElementChild); $('.t-ck', tbody.lastElementChild).focus(); };
    f.onsubmit = async e => {
      e.preventDefault();
      const bands = f.day_bands.value.split(/[,;\s]+/).map(Number).filter(x => x > 0);
      if (bands.length !== 3 || !(bands[0] < bands[1] && bands[1] < bands[2])) return D.toast('Mốc khoảng ngày cần 3 số tăng dần, ví dụ 15, 29, 60', 'bad');
      const weights = { tiep_can: q('w_tiep_can'), mo_moi: q('w_mo_moi'), tai_mua: q('w_tai_mua'), doanh_so: q('w_doanh_so'), cap_nhat: q('w_cap_nhat') };
      const tw = Object.values(weights).reduce((s, x) => s + x, 0);
      if (Math.abs(tw - 100) > 0.001) { $('.cs-p[data-p="2"]', f).open = true; return D.toast(`Tổng tỷ trọng KPI phải bằng 100% (đang ${D.num(tw)}%)`, 'bad'); }
      const tiers = [];
      for (const [i, tr] of $$('.pol-tier', f).entries()) {
        const c = D.chainPct($('.t-ck', tr).value); if (!c) return D.toast(`Mức chiết khấu dòng ${i + 1}: ghi dạng 15 hoặc 20+5`, 'bad');
        tiers.push({ max_ck: c.eff, ...(c.txt ? { ck_txt: c.txt } : {}), rates: $$('.t-r', tr).map(x => D.parseQty(x.value)) });
      }
      if (!tiers.length) return D.toast('Cần ít nhất 1 mức chiết khấu', 'bad');
      if (tiers.some((t, i) => i && t.max_ck <= tiers[i - 1].max_ck)) return D.toast('Mức chiết khấu phải tăng dần (20+5 tính là 24%)', 'bad');
      const np = { base_salary: m('base_salary'), meal_per_day: m('meal_per_day'), fuel_per_day: m('fuel_per_day'), allowance_note: f.allowance_note.value.trim(), kpi_total: m('kpi_total'), kpi_mode: f.kpi_mode.value, over_rate: q('over_rate'),
        visit_per_day: q('visit_per_day'), new_dealers: q('new_dealers'), new_min_order: m('new_min_order'), rebuy_share: q('rebuy_share'), rebuy_min_order: m('rebuy_min_order'),
        weights, day_bands: bands, tiers, vat_pct: q('vat_pct'), hold_pct: Math.min(100, q('hold_pct')), overdue_days: q('overdue_days'), visit_radius_m: Math.max(1, q('visit_radius_m') || 10), no_payroll: Array.from(f.querySelectorAll('input[name=np]:checked')).map(x => x.value) };
      const ok = await D.attempt(() => D.Store.saveSetting('sales_policy', np), 'Đã lưu chính sách');
      if (ok) { await D.refresh(true); D.route(); }
    };
    $('#pdef', v).onclick = async () => {
      if (!(await D.confirm('Đưa chính sách về mặc định?', 'Dùng lại số theo tài liệu NTK (lương 6 triệu, KPI 3 triệu...).', 'Về mặc định', false))) return;
      const ok = await D.attempt(() => D.Store.saveSetting('sales_policy', null), 'Đã về mặc định'); if (ok) { await D.refresh(true); D.route(); }
    };
  }

  // Khách hàng 360: tóm tắt viếng thăm (gọi từ v-partners)
  D.visitSummary = cid => {
    const xs = visits().filter(x => x.customer_id === cid).sort((a, b) => String(b.check_in_at).localeCompare(String(a.check_in_at)));
    return { n90: xs.filter(x => D.daysSince(x.visit_date) <= 90).length, last: xs[0] || null };
  };
  D.checkInAt = c => visitAct(c);
  D.openVisit = openVisit;
  D.checkOut = () => { const o = openVisit(); if (o) checkOutSheet(o); else checkInSheet(); };

  // Bản 8.7: ghim vị trí cửa hàng (đứng tại cửa hàng lấy GPS, hoặc dán toạ độ / link Google Maps)
  const parseLatLng = t => { const m = String(t || '').match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/); if (!m) return null; const lat = Number(m[1]), lng = Number(m[2]); return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null; };
  D.pinStoreSheet = c => {
    let pos = null;
    const mgr = D.isMgr();
    D.sheet({
      title: c.lat != null ? 'Ghim lại vị trí cửa hàng' : 'Ghim vị trí cửa hàng', sub: esc(c.name), submit: 'Ghim vị trí',
      body: `<p class="small" style="margin:0 0 10px">Đứng tại cửa hàng rồi bấm Lấy vị trí. Sau khi ghim, check-in khách này phải ở gần vị trí đã ghim.${mgr ? '' : ' Đã ghim thì chỉ Quản lý sửa được.'}</p>
        <div class="form-grid"><div class="field wide"><span>Vị trí GPS hiện tại</span><div class="img-row"><span id="pgps" class="small muted">Chưa lấy vị trí</span><button type="button" class="btn sm" id="ploc">Lấy vị trí</button></div></div>
        ${mgr ? '<label class="field wide"><span>Hoặc dán toạ độ / link Google Maps</span><input name="paste" placeholder="10.7769, 106.7009" autocomplete="off"></label>' : ''}</div>`,
      danger: mgr && c.lat != null ? { label: 'Bỏ ghim', run: async () => { const ok = await D.attempt(() => D.Store.saveRow('customers', { id: c.id, lat: null, lng: null }), 'Đã bỏ ghim vị trí'); if (ok) { await D.refresh(true); D.route(); } return ok; } } : null,
      onOpen: form => {
        const loc = async () => { const b = $('#ploc', form); b.disabled = true; $('#pgps', form).textContent = 'Đang lấy vị trí...'; try { pos = await getPos(); $('#pgps', form).innerHTML = `<a href="${mapUrl(pos.lat, pos.lng)}" target="_blank" rel="noopener">${pos.lat}, ${pos.lng}</a> · sai số ${num(pos.acc)} m`; } catch (e) { $('#pgps', form).textContent = e.message; } finally { b.disabled = false; } };
        $('#ploc', form).onclick = loc;
      },
      onSubmit: async form => {
        const typed = form.paste && form.paste.value.trim();
        const p = typed ? parseLatLng(typed) : pos;
        if (typed && !p) { D.toast('Không đọc được toạ độ. Dán dạng "10.7769, 106.7009" hoặc link Google Maps có toạ độ.', 'bad'); return false; }
        if (!p) { D.toast('Bấm Lấy vị trí khi đang đứng tại cửa hàng', 'bad'); return false; }
        if (!typed && pos.acc > 100 && !(await D.confirm('GPS đang sai số lớn', `Sai số ${num(pos.acc)} m, vị trí ghim có thể lệch. Ra chỗ thoáng lấy lại sẽ chính xác hơn.`, 'Vẫn ghim', false))) return false;
        const ok = await D.attempt(() => D.Store.saveRow('customers', { id: c.id, lat: p.lat, lng: p.lng }), 'Đã ghim vị trí cửa hàng');
        if (!ok) return false;
        await D.refresh(true); D.route();
        return true;
      }
    });
  };

  // Bản 8.7: trang Tuyển Sales trong app (anh Hai quên chỗ mở trang tuyển dụng): mở hoặc sao chép link gửi ứng viên
  function hirePage(v) {
    D.nav = 'tuyen-dung';
    const url = new URL('landing/', location.href.split('#')[0]).href, P = policy();
    v.innerHTML = `<div class="page-head"><div><h1>Tuyển Sales</h1><p class="sub">Trang công khai giới thiệu sản phẩm và chính sách lương thưởng, không cần đăng nhập. Gửi link này cho ứng viên qua Zalo, Facebook.</p></div></div>
      <div class="card"><div class="kpis">
          <div class="kpi"><div class="k">Lương cơ bản</div><div class="v">${money(P.base_salary)}</div><div class="d">mỗi tháng</div></div>
          <div class="kpi"><div class="k">KPI tháng</div><div class="v">${money(P.kpi_total)}</div><div class="d">thêm thưởng vượt, năng suất</div></div>
          <div class="kpi"><div class="k">Viếng thăm</div><div class="v">${num(P.visit_per_day)} đại lý</div><div class="d">mỗi ngày, check-in GPS + ảnh</div></div></div>
        <p class="small" style="word-break:break-all;margin:12px 0">${esc(url)}</p>
        <div class="actbar"><a class="btn primary" href="landing/" target="_blank" rel="noopener">Mở trang tuyển Sales ↗</a><button type="button" class="btn" id="cpy">Sao chép link</button><a class="btn" href="#/luong-thuong/chinh-sach">Chính sách lương thưởng</a></div></div>`;
    $('#cpy', v).onclick = async () => { try { await navigator.clipboard.writeText(url); D.toast('Đã chép link, dán vào Zalo để gửi', 'good'); } catch (e) { D.toast('Máy không cho chép tự động, nhấn giữ link ở trên để chép', 'bad'); } };
  }
  D.routes['tuyen-dung'] = v => hirePage(v);
  D.routes['vieng-tham'] = (v, [b]) => (b === 'chon' ? pickPage(v) : b === 'bao-cao' ? reportPage(v) : visitsPage(v));
  D.routes['luong-thuong'] = (v, [b], params) => (/^\d{4}-\d{2}$/.test(params?.get?.('m') || '') && (D.filter('lt-kpi', { m: curMonth() }).m = params.get('m')), (ctFor = params?.get?.('ct') || null), b === 'kpi' ? kpiPage(v) : b === 'chi-tieu' ? targetsPage(v) : b === 'chinh-sach' ? policyPage(v) : D.isMgr() ? payrollPage(v) : kpiPage(v));
})();
