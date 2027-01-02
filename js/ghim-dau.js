// Bản 1.1.98 (GY_1226_1024, 1033, 1039, 1054, 1058, 1061): một cách ghim chung cho mọi trang trên điện thoại.
// Các hàng đầu trang (tên, nút, tab, bộ lọc...) ghim ĐÚNG chỗ đang đứng nên cuộn không nhúc nhích,
// phía sau có một tấm nền liền nên không thấy chữ lọt qua khe giữa các hàng.
(function () {
  'use strict';
  const D = window.DMS;
  const mq = window.matchMedia('(max-width:899px)');
  const HANG = '.nt2-dau,.tc-tien,.vh-dang,.dx-seg,.dx-so:not(.dx-tn),.bc,.page-head,.doc-top,.actbar,.sp-bar-top,.dinh-dau,.dx-loc,.mt-dau,.mt-o,.tn-dau,.tn-tim,.tn-dang,.tn-loc,.topics,.tk-dau,.gy-head-dinh,.kh-me,.cp,.ftabs,.pipe-tim,.sg-dau,.sg-dau+.dx-tong,.vt-dem,.vs-open,.pk-bar';
  // khung bọc: đi tiếp vào trong để tìm hàng đầu
  const KHUNG = '.customer-detail,.rf,#rf,#lv,.lv,.khac,.split,.split-r,.grid,form';
  const an = e => !e.offsetHeight || getComputedStyle(e).display === 'none' || getComputedStyle(e).position === 'fixed';
  function tim(host, ds) {
    for (const e of host.children) {
      if (an(e)) continue;
      if (e.matches(HANG)) { ds.push(e); continue; }
      if (e.matches(KHUNG)) tim(e, ds);
      return;
    }
  }
  let nen = null, dangGhim = [];
  const ro = window.ResizeObserver ? new ResizeObserver(() => hen()) : null;
  function ghim() {
    const v = document.getElementById('view'); if (!v) return;
    if (!nen || !nen.isConnected) { nen = document.createElement('div'); nen.className = 'gd-nen'; nen.setAttribute('aria-hidden', 'true'); v.after(nen); }
    const cl = document.body.classList;
    const ds = [];
    if (mq.matches && !cl.contains('at-home') && !cl.contains('print-page')) tim(v, ds);
    // Trang vẽ lại lúc đang lướt: hàng mới có sẵn sticky của trang, phải thả ra hết rồi mới đo chỗ đứng thật (GY_1226_1317)
    ds.forEach(e => e.classList.add('gd-d')); v.classList.add('gd-do');
    dangGhim.filter(e => !ds.includes(e)).forEach(e => { e.classList.remove('gd'); e.style.removeProperty('--gd-t'); e.style.removeProperty('--gd-z'); });
    // GY_1226_1238: tên trên đầu hồ sơ dài thì giảm cỡ chữ, còn dài nữa mới xuống hai dòng
    const ten = v.querySelector(':scope .bc:not(:has(.bc-kh:not(:empty)))>b');
    if (ten && mq.matches) { ten.classList.remove('hai'); ten.style.fontSize = ''; let co = parseFloat(getComputedStyle(ten).fontSize) || 17; while (ten.scrollWidth > ten.clientWidth + 1 && co > 14) { co -= .5; ten.style.fontSize = co + 'px'; } if (ten.scrollWidth > ten.clientWidth + 1) ten.classList.add('hai'); }
    const goc = v.getBoundingClientRect().top, tran = window.innerHeight * .5;
    let day = parseFloat(getComputedStyle(v).paddingTop) || 0;
    const do_ = ds.map(e => { const r = e.getBoundingClientRect(); return [e, r.top - goc, r.bottom - goc]; });
    const moi = [];
    for (const [e, tren, duoi] of do_) { if (duoi > tran) break; moi.push([e, tren]); day = duoi; }
    ds.filter(e => !moi.some(x => x[0] === e)).forEach(e => { e.classList.remove('gd'); });
    moi.forEach(([e, tren], i) => { e.classList.add('gd'); e.style.setProperty('--gd-t', tren + 'px'); e.style.setProperty('--gd-z', String(20 - i)); });
    v.classList.remove('gd-do'); ds.forEach(e => e.classList.remove('gd-d'));
    nen.style.height = day + 'px';
    document.documentElement.style.setProperty('--gd-day', day + 'px');
    nen.hidden = !mq.matches || cl.contains('at-home');
    const cu = dangGhim; dangGhim = moi.map(x => x[0]);
    if (ro) { cu.filter(e => !dangGhim.includes(e)).forEach(e => ro.unobserve(e)); dangGhim.filter(e => !cu.includes(e)).forEach(e => ro.observe(e, { box: 'border-box' })); }
  }
  let raf = 0;
  function hen() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; ghim(); }); }
  D.ghimDau = hen;
  let dangXem = null;
  const gan = () => { const v = document.getElementById('view'); if (v && v !== dangXem) { dangXem = v; new MutationObserver(hen).observe(v, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); } hen(); };
  new MutationObserver(gan).observe(document.getElementById('app') || document.body, { childList: true });
  new MutationObserver(hen).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', hen);
  mq.addEventListener?.('change', hen);
  gan();
})();
