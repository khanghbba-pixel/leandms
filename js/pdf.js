// Xuất file PDF thật ngay trên máy (GY_1226_1143, 1144): vẽ bản in ra ảnh từng trang rồi đóng thành 1 file .pdf.
// iPhone cài app không có lệnh in: mở bảng Chia sẻ với file PDF, ở đó có In, Lưu vào Tệp, Zalo. Không gửi dữ liệu đi đâu.
(() => {
  const D = window.DMS;
  let lib = null;
  const nap = () => (window.html2canvas ? Promise.resolve() : (lib ||= new Promise((ok, fail) => {
    const s = document.createElement('script'); s.src = 'js/vendor/html2canvas-pro-1.5.8.min.js';
    s.onload = () => ok(); s.onerror = () => { lib = null; s.remove(); fail(new Error('Không tải được phần tạo PDF, kiểm tra mạng rồi thử lại')); };
    document.head.append(s);
  })));
  const PT = 72 / 25.4;
  const KHO = { a4: { w: 210, h: 297, le: 12, rong: 760 }, a5: { w: 210, h: 148, le: 7, rong: 760 } };

  // Ghép các ảnh JPEG thành PDF, mỗi ảnh 1 trang
  const dong = async (trang, k) => {
    const enc = new TextEncoder(), phan = [], vt = []; let dai = 0;
    const ghi = x => { const b = typeof x === 'string' ? enc.encode(x) : x; phan.push(b); dai += b.length; };
    const obj = (n, than) => { vt[n] = dai; ghi(`${n} 0 obj\n`); than(); ghi('\nendobj\n'); };
    ghi('%PDF-1.4\n');
    const W = (k.w * PT).toFixed(2), H = (k.h * PT).toFixed(2), n = trang.length;
    obj(1, () => ghi('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => ghi(`<< /Type /Pages /Count ${n} /Kids [${trang.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
    for (let i = 0; i < n; i++) {
      const t = trang[i], p = 3 + i * 3, iw = (k.w - 2 * k.le) * PT, ih = iw * t.h / t.w;
      const ve = `q ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${(k.le * PT).toFixed(2)} ${((k.h - k.le) * PT - ih).toFixed(2)} cm /A Do Q`;
      obj(p, () => ghi(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /A ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>`));
      obj(p + 1, () => { ghi(`<< /Type /XObject /Subtype /Image /Width ${t.w} /Height ${t.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${t.b.length} >>\nstream\n`); ghi(t.b); ghi('\nendstream'); });
      obj(p + 2, () => ghi(`<< /Length ${ve.length} >>\nstream\n${ve}\nendstream`));
    }
    const x = dai, so = 3 + n * 3;
    ghi(`xref\n0 ${so}\n0000000000 65535 f \n${Array.from({ length: so - 1 }, (_, i) => String(vt[i + 1]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${so} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`);
    return new Blob(phan, { type: 'application/pdf' });
  };

  const khungVe = (html, rong, gon) => { const o = document.createElement('div'); o.id = 'pdf-root'; o.className = 'kho-in' + (gon ? ' gon' : ''); o.style.width = rong + 'px'; o.innerHTML = `<div class="pr">${html}</div>`; document.body.append(o); return o; };
  const caoTrang = k => Math.floor(k.rong * (k.h - 2 * k.le) / (k.w - 2 * k.le));
  // GY_1226_1199: toa dài thì thu nhỏ dần cho vừa 1 trang A5 ngang; quá nhiều dòng (chữ sẽ nhỏ khó đọc) mới sang trang
  const CO = [[760, 0], [760, 1], [840, 1], [920, 1], [1000, 1], [1080, 1], [1160, 1], [1240, 1]];
  // cach: 'mot' = ép vừa 1 trang dù chữ nhỏ; 'nhieu' = chữ thường, dài thì sang trang; để trống = tự chọn
  D.khoToa = (html, cach = '') => {
    const o = khungVe(html, 760); let k, vua = false;
    const dat = ([r, gon]) => { k = { ...KHO.a5, rong: r, gon: !!gon }; o.style.width = r + 'px'; o.classList.toggle('gon', k.gon); return o.scrollHeight <= caoTrang(k); };
    try {
      const gon1 = dat([840, 1]);   // chữ thường mà đã vừa thì không cần hỏi
      if (!gon1 && cach === 'nhieu') dat([840, 1]);
      else { for (const c of CO) if ((vua = dat(c))) break;
        if (!vua && cach === 'mot') for (let r = 1320; r <= 6000 && !vua; r += 80) vua = dat([r, 1]);
        if (!vua) dat([840, 1]); }
      const mm = k.rong / (k.w - 2 * k.le);
      const doan = vua ? [[0, 0]] : catTrang(o, k);
      return { ...k, chon: !gon1, trang: doan.length, cat: doan.slice(1).map(x => x[0]), giay: Math.round(k.w * mm), giayCao: Math.round(k.h * mm), lePx: Math.round(k.le * mm) };
    } finally { o.remove(); }
  };
  // Chỉ cắt trang ở ranh giới dòng bảng hoặc khối, không cắt ngang chữ
  const catTrang = (o, k) => {
    const cao = Math.ceil(o.scrollHeight), trangCao = caoTrang(k), y0 = o.getBoundingClientRect().top;
    // bản gọn: phần cộng tiền và ký tên đứng cạnh nhau nên luôn đi liền một trang
    const cat = [...o.querySelectorAll(k.gon ? 'tr,.pr-top,header' : 'tr,p,.pr-sign,.pr-tot>div,.pr-top,.pr-sides,header')].map(e => Math.ceil(e.getBoundingClientRect().bottom - y0)).sort((a, b) => a - b);
    const doan = []; let tu = 0;
    while (cao - tu > trangCao && doan.length < 60) { const den = cat.filter(y => y > tu + 40 && y <= tu + trangCao).pop() || tu + trangCao; doan.push([tu, den]); tu = den; }
    doan.push([tu, cao]);
    return doan;
  };
  // Mỗi lần chỉ vẽ một bản, bản sau chờ bản trước. coHinh: làm thêm ảnh nguyên trang giấy
  let hang = Promise.resolve();
  D.taoPdf = (html, coHinh, cach) => { const viec = hang.then(() => veTrang(html, coHinh, cach)); hang = viec.catch(() => {}); return viec; };
  const nenAnh = c => new Promise((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(new Error('Máy không tạo được trang'))), 'image/jpeg', 0.92));
  const veTrang = async (html, coHinh, cach) => {
    await nap();
    const k = html.includes('pr-toa-wrap') ? D.khoToa(html, cach) : KHO.a4;
    const o = khungVe(html, k.rong, k.gon);
    try {
      await document.fonts?.ready;
      const trang = [], hinh = [];
      for (const [a, b] of k.trang === 1 ? [[0, Math.ceil(o.scrollHeight)]] : catTrang(o, k)) {
        const c = await window.html2canvas(o, { scale: 2, backgroundColor: '#ffffff', logging: false, x: 0, y: a, width: k.rong, height: b - a, windowWidth: 1000,
          ignoreElements: e => e.parentElement === document.body && e !== o });
        const bl = await nenAnh(c);
        trang.push({ w: c.width, h: c.height, b: new Uint8Array(await bl.arrayBuffer()) });
        if (coHinh) {
          const mm = c.width / (k.w - 2 * k.le), g = document.createElement('canvas'); g.width = Math.round(k.w * mm); g.height = Math.round(k.h * mm);
          const x = g.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, g.width, g.height); x.drawImage(c, Math.round(k.le * mm), Math.round(k.le * mm));
          hinh.push(await nenAnh(g)); g.width = g.height = 0;
        }
        c.width = c.height = 0;
      }
      return { pdf: await dong(trang, k), hinh };
    } finally { o.remove(); }
  };

  const iOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const cham = matchMedia('(pointer:coarse)').matches;
  // Gói 1 bản in: tạo sẵn file khi vừa mở xem trước để lúc bấm là mở bảng chia sẻ được ngay (iPhone chỉ cho mở ngay sau cú chạm)
  D.goiPdf = (html, ten, cach) => {
    const toa = html.includes('pr-toa-wrap'), goc = ten.replace(/\.pdf$/i, '');
    let cho = null, f = null;
    const lam = () => (cho ||= D.taoPdf(html, toa, cach).then(r => (f = { pdf: [new File([r.pdf], goc + '.pdf', { type: 'application/pdf' })], hinh: r.hinh.map((b, i) => new File([b], goc + (r.hinh.length > 1 ? ` - trang ${i + 1}` : '') + '.jpg', { type: 'image/jpeg' })) })).catch(e => { cho = null; throw e; }));
    const gui = async (muc, loai) => {
      if (!f) { D.toast('Đang tạo file…'); try { await lam(); } catch (e) { D.toast(e.message || 'Chưa tạo được file', 'bad'); return; } }
      const files = f[loai], tai = () => files.forEach(x => D.download(x.name, x));
      if ((cham || iOS) && navigator.canShare?.({ files })) {
        try { await navigator.share({ files }); }
        catch (e) { if (e.name === 'NotAllowedError') D.toast(`File đã xong, bấm "${muc}" lần nữa`); else if (e.name !== 'AbortError') tai(); }
        return;
      }
      tai(); D.toast('Đã tải file ' + files[0].name, 'good');
    };
    const inMay = () => D.printHtml(html, ten, toa ? D.khoToa(html, cach) : null);
    return { san: () => lam().catch(() => {}), xuat: () => gui('PDF', 'pdf'), hinh: () => gui('Hình', 'hinh'), in: () => (iOS ? gui('In', 'pdf') : inMay()) };
  };
})();
