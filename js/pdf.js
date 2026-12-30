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

  D.taoPdf = async (html, kho) => {
    await nap();
    const k = KHO[kho || (html.includes('pr-toa-wrap') ? 'a5' : 'a4')];
    const o = document.createElement('div'); o.id = 'pdf-root'; o.style.width = k.rong + 'px';
    o.innerHTML = `<div class="pr">${html}</div>`;
    document.body.append(o);
    try {
      await document.fonts?.ready;
      const cao = Math.ceil(o.scrollHeight), trangCao = Math.floor(k.rong * (k.h - 2 * k.le) / (k.w - 2 * k.le));
      const y0 = o.getBoundingClientRect().top;
      // Chỉ cắt trang ở ranh giới dòng bảng hoặc khối, không cắt ngang chữ
      const cat = [...o.querySelectorAll('tr,p,.pr-sign,.pr-tot>div,.pr-top,.pr-sides,header')].map(e => Math.ceil(e.getBoundingClientRect().bottom - y0)).sort((a, b) => a - b);
      const doan = []; let tu = 0;
      while (cao - tu > trangCao && doan.length < 60) { const den = cat.filter(y => y > tu + 40 && y <= tu + trangCao).pop() || tu + trangCao; doan.push([tu, den]); tu = den; }
      doan.push([tu, cao]);
      const trang = [];
      for (const [a, b] of doan) {
        const c = await window.html2canvas(o, { scale: 2, backgroundColor: '#ffffff', logging: false, x: 0, y: a, width: k.rong, height: b - a, windowWidth: 1000,
          ignoreElements: e => e.parentElement === document.body && e !== o });
        const bl = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.92));
        if (!bl) throw new Error('Máy không tạo được trang PDF');
        trang.push({ w: c.width, h: c.height, b: new Uint8Array(await bl.arrayBuffer()) });
        c.width = c.height = 0;
      }
      return await dong(trang, k);
    } finally { o.remove(); }
  };

  const iOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const cham = matchMedia('(pointer:coarse)').matches;
  // Gói 1 bản in: tạo sẵn file khi vừa mở xem trước để lúc bấm là mở bảng chia sẻ được ngay (iPhone chỉ cho mở ngay sau cú chạm)
  D.goiPdf = (html, ten) => {
    let cho = null, file = null;
    const lam = () => (cho ||= D.taoPdf(html).then(b => (file = new File([b], ten.replace(/\.pdf$/i, '') + '.pdf', { type: 'application/pdf' }))).catch(e => { cho = null; throw e; }));
    const gui = async muc => {
      if (!file) { D.toast('Đang tạo file PDF…'); try { await lam(); } catch (e) { D.toast(e.message || 'Chưa tạo được PDF', 'bad'); return; } }
      if ((cham || iOS) && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); }
        catch (e) { if (e.name === 'NotAllowedError') D.toast(`File đã xong, bấm "${muc}" lần nữa`); else if (e.name !== 'AbortError') D.download(file.name, file); }
        return;
      }
      D.download(file.name, file); D.toast('Đã tải file ' + file.name, 'good');
    };
    return { san: () => lam().catch(() => {}), xuat: () => gui('Xuất PDF'), in: () => { if (iOS) return gui('In'); D.printHtml(html, ten); } };
  };
})();
