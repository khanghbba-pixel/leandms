// Biểu đồ: cột (chồng / nhóm) và thanh ngang. Theo skill dataviz:
// 1 trục, cột mảnh bo 4px ở đầu dữ liệu, khe 2px giữa các phần, chú giải khi >= 2 chuỗi,
// tooltip khi rê chuột / chạm, luôn có bảng số liệu đi kèm.
(() => {
  'use strict';
  const D = window.DMS;
  const { esc } = D;

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }

  // data: [{label, values:{key:number}, extra?}], series: [{key,label,color}]
  // Cột chồng (stacked) chỉ nhận số dương; cột nhóm nhận cả số âm (vẽ dưới đường 0)
  function bars(el, { data, series, stacked = false, fmt = D.money, axisFmt = D.short, height = 220, empty = 'Chưa có số liệu trong kỳ' }) {
    const totals = data.map(d => series.reduce((s, x) => s + (d.values[x.key] || 0), 0));
    const all = data.flatMap(d => series.map(x => d.values[x.key] || 0));
    const peak = stacked ? Math.max(0, ...totals) : Math.max(0, ...all);
    const low = stacked ? 0 : Math.min(0, ...all);
    if (!peak && !low) { el.innerHTML = `<div class="viz-empty">${esc(empty)}</div>`; return; }
    const max = peak ? niceMax(peak) : 0, min = low ? -niceMax(-low) : 0;
    const range = max - min;
    const y = v => ((v - min) / range) * 100;            // % tính từ đáy khung
    // Bỏ vạch quá sát nhau để nhãn trục không đè lên nhau
    const ticks = [max, max / 2, 0, min / 2, min].filter((t, i, a) => a.indexOf(t) === i && (t === 0 || Math.abs(t) >= range * 0.12) && (t !== min / 2 || -min >= range * 0.3) && (t !== max / 2 || max >= range * 0.3));
    // Số nhãn trục ngang: thưa đủ để nhãn không đè nhau theo bề rộng thật của khung (điện thoại hẹp thì bỏ bớt nhãn)
    const plotW = Math.max(120, (el.clientWidth || 600) - 44);
    const labW = Math.max(...data.map(d => String(d.label).length)) * 6.4 + 10;
    const step = Math.max(Math.ceil(data.length / 10), Math.ceil(data.length * labW / plotW));
    const z = y(0);
    const bar = (v, color) => {
      if (!v) return `<span class="sb"><i class="z"></i></span>`;
      const h = Math.abs(v) / range * 100;
      return `<span class="sb"><i class="${v < 0 ? 'neg' : ''}" style="bottom:${v < 0 ? z - h : z}%;height:${h}%;background:${color}"></i></span>`;
    };
    el.innerHTML = `<div class="viz">
      ${series.length > 1 ? `<div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}</div>` : ''}
      <div class="plot" style="height:${height}px">
        <div class="grid-y">${ticks.map(t => `<div class="${t === 0 ? 'zero' : ''}" style="top:${100 - y(t)}%"><span>${esc(axisFmt(t))}</span></div>`).join('')}</div>
        <div class="cols">${data.map((d, i) => `<div class="c" data-i="${i}" tabindex="0" aria-label="${esc(d.label)}">
          ${stacked
            ? `<div class="bstack">${series.map(s => { const v = d.values[s.key] || 0; return `<i style="height:${(v / range) * 100}%;background:${s.color}" class="${v ? '' : 'z'}"></i>`; }).join('')}</div>`
            : `<div class="bgroup">${series.map(s => bar(d.values[s.key] || 0, s.color)).join('')}</div>`}</div>`).join('')}</div>
        <div class="tip glass" hidden></div>
      </div>
      <div class="xlab">${data.map((d, i) => `<span>${i % step === 0 ? esc(d.label) : ''}</span>`).join('')}</div>
      <details class="tbl"><summary>Xem bảng số liệu</summary><div class="tbl-wrap"><table>
        <thead><tr><th>Kỳ</th>${series.map(s => `<th class="r">${esc(s.label)}</th>`).join('')}${stacked && series.length > 1 ? '<th class="r">Tổng</th>' : ''}</tr></thead>
        <tbody>${data.map((d, i) => `<tr><td>${esc(d.label)}</td>${series.map(s => `<td class="r">${esc(fmt(d.values[s.key] || 0))}</td>`).join('')}${stacked && series.length > 1 ? `<td class="r">${esc(fmt(totals[i]))}</td>` : ''}</tr>`).join('')}</tbody>
      </table></div></details></div>`;
    const plot = el.querySelector('.plot'), tip = el.querySelector('.tip');
    const show = c => {
      const d = data[+c.dataset.i];
      tip.innerHTML = `<b>${esc(d.label)}</b>${series.map(s => `<div><i style="background:${s.color}"></i><span>${esc(s.label)}</span><b>${esc(fmt(d.values[s.key] || 0))}</b></div>`).join('')}${stacked && series.length > 1 ? `<div class="t"><span>Tổng</span><b>${esc(fmt(totals[+c.dataset.i]))}</b></div>` : ''}${d.extra ? `<div class="t"><span>${esc(d.extra)}</span></div>` : ''}`;
      tip.hidden = false;
      const pr = plot.getBoundingClientRect(), cr = c.getBoundingClientRect();
      let x = cr.left - pr.left + cr.width / 2 - tip.offsetWidth / 2;
      x = Math.max(0, Math.min(x, pr.width - tip.offsetWidth));
      tip.style.left = x + 'px';
      el.querySelectorAll('.c.on').forEach(o => o.classList.remove('on'));
      c.classList.add('on');
    };
    el.querySelectorAll('.c').forEach(c => {
      c.addEventListener('mouseenter', () => show(c));
      c.addEventListener('focus', () => show(c));
      c.addEventListener('click', () => show(c));
    });
    plot.addEventListener('mouseleave', () => { tip.hidden = true; el.querySelectorAll('.c.on').forEach(o => o.classList.remove('on')); });
  }

  // rows: [{name, value, sub, href, color, tag}]
  function hbars(rows, { fmt = D.money, color = 'var(--series-1)', empty = 'Chưa có số liệu' } = {}) {
    if (!rows.length) return `<p class="muted">${esc(empty)}</p>`;
    const max = Math.max(1, ...rows.map(r => Math.abs(r.value)));
    return `<ul class="hbars">${rows.map(r => {
      const nm = r.html || esc(r.name);
      const name = r.href ? `<a href="${r.href}">${nm}</a>` : nm;
      return `<li title="${esc(r.name)}: ${esc(fmt(r.value))}"><span class="nm" title="${esc(r.name)}">${name}</span><span class="tr"><i style="width:${(Math.abs(r.value) / max) * 100}%;background:${r.color || color}"></i></span><span class="vl">${esc(fmt(r.value))}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span></li>`;
    }).join('')}</ul>`;
  }

  // Chia kỳ theo ngày hoặc tháng
  function periodRange(p) {
    const t = new Date(); const to = D.ymd(t);
    const back = n => { const d = new Date(t); d.setDate(d.getDate() - n); return D.ymd(d); };
    if (p === 'hom-nay') return { from: to, to, unit: 'day' };
    if (p === 'tuan') { const d = new Date(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return { from: D.ymd(d), to, unit: 'day' }; }
    if (p === 'tuan-truoc') { const d = new Date(t); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7); const e = new Date(d); e.setDate(e.getDate() + 6); return { from: D.ymd(d), to: D.ymd(e), unit: 'day' }; }
    if (p === '7') return { from: back(6), to, unit: 'day' };
    if (p === '30') return { from: back(29), to, unit: 'day' };
    if (p === 'thang') return { from: D.ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to, unit: 'day' };
    if (p === 'thang-truoc') return { from: D.ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1)), to: D.ymd(new Date(t.getFullYear(), t.getMonth(), 0)), unit: 'day' };
    if (p === 'quy') { const qm = Math.floor(t.getMonth() / 3) * 3; return { from: D.ymd(new Date(t.getFullYear(), qm, 1)), to, unit: 'month' }; }
    if (p === 'quy-truoc') { const qm = Math.floor(t.getMonth() / 3) * 3; return { from: D.ymd(new Date(t.getFullYear(), qm - 3, 1)), to: D.ymd(new Date(t.getFullYear(), qm, 0)), unit: 'month' }; }
    if (p === '90') return { from: back(89), to, unit: 'week' };
    if (p === 'nam') return { from: `${t.getFullYear()}-01-01`, to, unit: 'month' };
    if (p === 'nam-truoc') { const y = t.getFullYear() - 1; return { from: `${y}-01-01`, to: `${y}-12-31`, unit: 'month' }; }
    const all = [...D.S.orders, ...D.S.purchases].map(o => o.order_date);
    const min = all.reduce((m, d) => (d < m ? d : m), to);
    return { from: min.slice(0, 7) + '-01', to, unit: 'month' };
  }
  function buckets(from, to, unit) {
    const out = [];
    if (unit === 'month') {
      let y = +from.slice(0, 4), m = +from.slice(5, 7);
      const ey = +to.slice(0, 4), em = +to.slice(5, 7);
      while (y < ey || (y === ey && m <= em)) { out.push({ k: `${y}-${String(m).padStart(2, '0')}`, label: `T${m}/${String(y).slice(2)}` }); m++; if (m > 12) { m = 1; y++; } }
      return out;
    }
    const d = new Date(from + 'T00:00:00'), e = new Date(to + 'T00:00:00');
    while (d <= e) {
      const k = D.ymd(d);
      out.push({ k, label: k.slice(8, 10) + '/' + k.slice(5, 7) });
      d.setDate(d.getDate() + (unit === 'week' ? 7 : 1));
    }
    return out;
  }
  // Trả về hàm tìm vị trí kỳ cho 1 ngày
  function bucketIndex(bs, unit) {
    if (unit === 'month') { const m = Object.fromEntries(bs.map((b, i) => [b.k, i])); return date => m[date.slice(0, 7)]; }
    if (unit === 'day') { const m = Object.fromEntries(bs.map((b, i) => [b.k, i])); return date => m[date.slice(0, 10)]; }
    return date => { let idx; for (let i = 0; i < bs.length; i++) if (bs[i].k <= date.slice(0, 10)) idx = i; return idx; };
  }
  D.PERIODS = [['hom-nay', 'Hôm nay'], ['tuan', 'Tuần này'], ['tuan-truoc', 'Tuần trước'], ['thang', 'Tháng này'], ['thang-truoc', 'Tháng trước'], ['quy', 'Quý này'], ['quy-truoc', 'Quý trước'], ['nam', 'Năm này'], ['nam-truoc', 'Năm trước'], ['tat-ca', 'Khoảng thời gian']];

  // ---------- Phễu: các bước nối tiếp, 1 sắc xanh đậm dần về đáy (thứ bậc), nhãn số trực tiếp ----------
  // stages: [{label, n, v, href}]; metric 'n' (số đơn) hoặc 'v' (giá trị)
  const FUNNEL_C = ['var(--fn-1)', 'var(--fn-2)', 'var(--fn-3)', 'var(--fn-4)', 'var(--fn-5)', 'var(--fn-6)'];
  function funnel(el, { stages, metric = 'n', note = '' }) {
    const val = s => (metric === 'v' ? s.v : s.n);
    const top = val(stages[0]) || 0;
    if (!top) { el.innerHTML = '<div class="viz-empty">Chưa có báo giá trong kỳ</div>'; return; }
    const fmt = x => (metric === 'v' ? D.money(x) : D.num(x) + ' đơn');
    const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : 0).toString().replace('.', ',') + '%';
    // GY_1226_1122, 1164: nhãn và số cùng một hàng, thanh mảnh có nền, màu đi từ xanh dương sang xanh lá; bước rớt nhiều nhất tô đỏ
    const MAU = ['#4f6bed', '#3b82f6', '#0ea5c6', '#14b08f', '#22a35a', '#15803d'];
    const rot = stages.map((s, i) => (i ? val(stages[i - 1]) - val(s) : 0)), nang = Math.max(...rot), viTri = nang > 0 ? rot.indexOf(nang) : -1;
    el.innerHTML = `<div class="viz fn fn2">
      <ol class="fn-list">${stages.map((s, i) => {
        const w = Math.max(val(s) / top * 100, val(s) ? 2 : 0), prev = i ? val(stages[i - 1]) : 0, xau = i === viTri;
        return `<li tabindex="0" title="${esc(s.label)}: ${esc(D.num(s.n))} đơn · ${esc(D.money(s.v))}">
          <span class="fn-l">${s.href ? `<a href="${s.href}">${esc(s.label)}</a>` : esc(s.label)}</span>
          <span class="fn-v"><b>${esc(fmt(val(s)))}</b></span>
          <span class="fn-t"><i style="width:${w}%;background:${MAU[i] || MAU[5]}"></i></span>
          <span class="fn-p">${i ? `<em class="${xau ? 'xau' : ''}">${pct(val(s), prev)} từ bước trước${xau ? ' · rớt nhiều nhất' : ''}</em>` : '<em>Điểm bắt đầu</em>'}<em>${metric === 'v' ? D.num(s.n) + ' đơn' : esc(D.short(s.v))}</em></span></li>`;
      }).join('')}</ol>
      ${note ? `<p class="small fn-note">${note}</p>` : ''}
      <details class="tbl"><summary>Xem bảng số liệu</summary><div class="tbl-wrap"><table>
        <thead><tr><th>Bước</th><th class="r">Số đơn</th><th class="r">Giá trị</th><th class="r">So với bước trước</th><th class="r">So với đầu phễu</th></tr></thead>
        <tbody>${stages.map((s, i) => `<tr><td>${esc(s.label)}</td><td class="r">${D.num(s.n)}</td><td class="r">${D.money(s.v)}</td><td class="r">${i ? pct(val(s), val(stages[i - 1])) : ''}</td><td class="r">${pct(val(s), top)}</td></tr>`).join('')}</tbody>
      </table></div></details></div>`;
  }

  // ---------- Radar (biểu đồ đa góc cạnh): so nhiều mặt của tối đa 4 đối tượng ----------
  // axes: [{key, label, fmt}]; series: [{label, color, values:{key:number}}]
  // Mỗi trục chia theo giá trị lớn nhất của trục đó (= vòng ngoài), nên đọc là "so với người dẫn đầu ở mặt này"
  function radar(el, { axes, series, size = 320 }) {
    if (!series.length || axes.length < 3) { el.innerHTML = '<div class="viz-empty">Chưa đủ số liệu để so sánh</div>'; return; }
    const R = size / 2 - 52, cx = size / 2, cy = size / 2;
    const max = Object.fromEntries(axes.map(a => [a.key, Math.max(0, ...series.map(s => s.values[a.key] || 0)) || 1]));
    const ang = i => -Math.PI / 2 + i * 2 * Math.PI / axes.length;
    const pt = (i, r) => [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
    const f1 = x => Math.round(x * 10) / 10;
    const rings = [0.25, 0.5, 0.75, 1].map(k => `<polygon class="rd-ring" points="${axes.map((_, i) => pt(i, R * k).map(f1).join(',')).join(' ')}"/>`).join('');
    const spokes = axes.map((a, i) => { const [x, y] = pt(i, R); return `<line class="rd-axis" x1="${cx}" y1="${cy}" x2="${f1(x)}" y2="${f1(y)}"/>`; }).join('');
    const labels = axes.map((a, i) => {
      const [x, y] = pt(i, R + 16); const c = Math.cos(ang(i));
      return `<text class="rd-lbl" x="${f1(x)}" y="${f1(y)}" text-anchor="${Math.abs(c) < 0.2 ? 'middle' : c > 0 ? 'start' : 'end'}" dominant-baseline="middle">${esc(a.label)}</text>`;
    }).join('');
    const polys = series.map((s, si) => {
      const ps = axes.map((a, i) => pt(i, R * Math.max(0, (s.values[a.key] || 0)) / max[a.key]));
      return `<g class="rd-s" data-s="${si}" style="--c:${s.color}"><polygon class="rd-area" points="${ps.map(p => p.map(f1).join(',')).join(' ')}"/>
        ${ps.map((p, i) => `<circle class="rd-dot" cx="${f1(p[0])}" cy="${f1(p[1])}" r="4.5" data-s="${si}" data-a="${i}" tabindex="0"/>`).join('')}</g>`;
    }).join('');
    el.innerHTML = `<div class="viz rd">
      ${series.length > 1 ? `<div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}</div>` : ''}
      <div class="rd-plot"><svg viewBox="-26 0 ${size + 52} ${size}" role="img" aria-label="Biểu đồ radar ${esc(axes.map(a => a.label).join(', '))}">${rings}${spokes}${polys}${labels}</svg><div class="tip glass" hidden></div></div>
      <p class="small rd-note">Vòng ngoài cùng là người cao nhất ở từng mặt. Rê chuột hoặc chạm vào điểm để xem số.</p>
      <details class="tbl"><summary>Xem bảng số liệu</summary><div class="tbl-wrap"><table>
        <thead><tr><th>Mặt so sánh</th>${series.map(s => `<th class="r">${esc(s.label)}</th>`).join('')}</tr></thead>
        <tbody>${axes.map(a => `<tr><td>${esc(a.label)}</td>${series.map(s => `<td class="r">${esc((a.fmt || D.num)(s.values[a.key] || 0))}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div></details></div>`;
    const plot = el.querySelector('.rd-plot'), tip = el.querySelector('.tip'), svg = el.querySelector('svg');
    const show = dot => {
      const s = series[+dot.dataset.s], a = axes[+dot.dataset.a];
      tip.innerHTML = `<b>${esc(a.label)}</b>${series.map(x => `<div><i style="background:${x.color}"></i><span>${esc(x.label)}</span><b>${esc((a.fmt || D.num)(x.values[a.key] || 0))}</b></div>`).join('')}`;
      tip.hidden = false;
      const pr = plot.getBoundingClientRect(), dr = dot.getBoundingClientRect();
      let x = dr.left - pr.left - tip.offsetWidth / 2, y = dr.top - pr.top - tip.offsetHeight - 10;
      x = Math.max(0, Math.min(x, pr.width - tip.offsetWidth)); if (y < 0) y = dr.bottom - pr.top + 10;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
      svg.querySelectorAll('.rd-s').forEach(g => g.classList.toggle('dim', g.dataset.s !== String(s && dot.dataset.s)));
    };
    const hide = () => { tip.hidden = true; svg.querySelectorAll('.rd-s').forEach(g => g.classList.remove('dim')); };
    el.querySelectorAll('.rd-dot').forEach(d => { d.addEventListener('mouseenter', () => show(d)); d.addEventListener('focus', () => show(d)); d.addEventListener('click', () => show(d)); d.addEventListener('blur', hide); });
    plot.addEventListener('mouseleave', hide);
  }
  D.chart = { bars, hbars, funnel, radar, periodRange, buckets, bucketIndex };
})();
