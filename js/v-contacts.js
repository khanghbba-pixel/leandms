// Liên hệ (như app Contacts của Odoo): 1 danh bạ chung cho khách hàng, nhà cung cấp, cộng tác viên.
// Cùng 1 người (trùng số điện thoại, không có số thì trùng tên) gộp thành 1 dòng có nhiều vai trò, như Odoo 1 đối tác vừa bán vừa mua.
// Đánh dấu thêm vai trò = tạo hồ sơ tương ứng (khách / NCC / CTV) chép tên, điện thoại, email, địa chỉ.
// Mặc định dạng Danh sách; mở hồ sơ dùng lại form khách / NCC (có Trao đổi, sổ công nợ) ngay trong module này.
(() => {
  'use strict';
  const D = window.DMS;
  const { $, esc, money, num, fmtDate, S } = D;

  const KIND = {
    customer: { label: 'Khách hàng', c: 'var(--indigo)', route: 'khach-hang', table: 'customers' },
    supplier: { label: 'Nhà cung cấp', c: 'var(--series-3)', route: 'nha-cung-cap', table: 'suppliers' },
    agent: { label: 'Cộng tác viên', c: 'var(--orange)', route: 'ctv', table: 'agents' }
  };
  const area = c => (c.address || '').split(',').map(x => x.trim()).filter(Boolean).slice(-2, -1)[0] || 'Chưa rõ';

  const ORDER = ['customer', 'supplier', 'agent'];
  // Khoá nhận diện 1 người: số điện thoại (từ 8 chữ số), không có thì tên đã bỏ dấu
  const personKey = r => { const ph = String(r.phone || '').replace(/\D/g, ''); return ph.length >= 8 ? 'p' + ph : 'n' + D.norm(String(r.name || '').trim()).replace(/\s+/g, ' '); };
  // Các hồ sơ cùng người với r: {customer, supplier, agent}
  D.contactRoles = r => {
    const k = personKey(r), out = {};
    [['customer', S.customers], ['supplier', S.suppliers], ['agent', D.isMgr() ? S.agents : []]].forEach(([kind, list]) => { const hit = list.find(x => personKey(x) === k); if (hit) out[kind] = hit; });
    return out;
  };
  // Gom 3 nguồn thành 1 danh bạ theo người, kèm số liệu giao dịch. prefer: vai trò ưu tiên mở hồ sơ (trang Khách hàng / NCC)
  const contacts = prefer => {
    const cl = D.calc.ledger('customer'), sl = D.calc.ledger('supplier');
    const lastOf = (list, id) => list.filter(d => d.partner_id === id && d.status !== 'huy').reduce((m, d) => (d.order_date > m ? d.order_date : m), '');
    const by = new Map();
    const add = (kind, r) => { const k = personKey(r); if (!by.has(k)) by.set(k, { key: k, recs: {} }); const g = by.get(k); if (!g.recs[kind]) g.recs[kind] = r; };
    S.customers.forEach(r => add('customer', r));
    S.suppliers.forEach(r => add('supplier', r));
    if (D.isMgr()) S.agents.forEach(r => add('agent', r));
    return [...by.values()].map(g => {
      const roles = ORDER.filter(k => g.recs[k]);
      const kind = prefer && g.recs[prefer] ? prefer : roles[0];
      const main = g.recs[kind], c = g.recs.customer, sp = g.recs.supplier, ag = g.recs.agent;
      const pick = f => main[f] || roles.map(k => g.recs[k][f]).find(Boolean) || '';
      const sales = c ? cl[c.id]?.debit || 0 : 0, buys = sp ? sl[sp.id]?.debit || 0 : 0;
      const recv = c ? cl[c.id]?.balance || 0 : 0, pay = sp ? sl[sp.id]?.balance || 0 : 0;
      const nSale = c ? S.orders.filter(o => o.partner_id === c.id && o.status !== 'huy').length : 0;
      const nBuy = sp ? S.purchases.filter(o => o.partner_id === sp.id && o.status !== 'huy').length : 0;
      const nComm = ag ? (S.commissions || []).filter(l => l.agent_id === ag.id).length : 0;
      const last = [c ? lastOf(S.orders, c.id) : '', sp ? lastOf(S.purchases, sp.id) : ''].reduce((m, d) => (d > m ? d : m), '');
      return {
        uid: 'ct-' + g.key, id: main.id, kind, roles, recs: g.recs,
        name: main.name, phone: pick('phone'), email: pick('email'), address: pick('address'),
        created_by: main.created_by, created_at: main.created_at, active: ag && roles.length === 1 ? ag.active !== false : true,
        nSale, nBuy, nComm, deals: nSale + nBuy, sales, buys, turnover: sales + buys, recv, pay, balance: recv, last
      };
    });
  };
  const rolePills = c => c.roles.map(k => D.pill(KIND[k].label, KIND[k].c)).join(' ');
  const rolesLabel = c => c.roles.map(k => KIND[k].label).join(' + ');
  // Đánh dấu thêm vai trò: tạo hồ sơ mới chép thông tin liên hệ
  D.markContact = async (c, kind) => {
    const base = { name: c.name, phone: c.phone || '', email: c.email || '' };
    if (kind === 'customer') return D.Store.saveRow('customers', { ...base, address: c.address || '', note: '' });
    if (kind === 'supplier') return D.Store.saveRow('suppliers', { ...base, address: c.address || '', tax_code: '', note: '' });
    return D.Store.saveRow('agents', { ...base, bank_info: '', note: '', active: true });
  };
  // Nút trên hồ sơ khách / NCC: xem vai trò khác, đánh dấu thêm vai trò
  D.contactRoleBar = (kind, p) => {
    const has = D.contactRoles(p);
    const kinds = ORDER.filter(k => k !== kind && (k !== 'agent' || D.isMgr()));
    return kinds.map(k => has[k]
      ? (k === 'agent' ? `<button type="button" class="btn" data-ctv-open="${has[k].id}">Hồ sơ CTV</button>` : `<a class="btn" href="#/lien-he/${KIND[k].route}/${has[k].id}">Hồ sơ ${k === 'customer' ? 'khách hàng' : 'NCC'}</a>`)
      : `<button type="button" class="btn" data-mark="${k}">Đánh dấu là ${k === 'customer' ? 'khách hàng' : k === 'supplier' ? 'NCC' : 'CTV'}</button>`).join('');
  };
  D.bindContactRoleBar = (host, p) => {
    host.querySelectorAll('[data-mark]').forEach(b => { b.onclick = async () => {
      const k = b.dataset.mark;
      if (!(await D.confirm(`Đánh dấu ${p.name} là ${KIND[k].label.toLowerCase()}?`, `Tạo thêm hồ sơ ${KIND[k].label.toLowerCase()} cùng tên, điện thoại, email${k !== 'agent' ? ', địa chỉ' : ''}. Hai hồ sơ hiện chung 1 dòng trong Liên hệ.`, 'Đánh dấu', false))) return;
      const ok = await D.attempt(() => D.markContact(p, k), 'Đã đánh dấu là ' + KIND[k].label.toLowerCase());
      if (ok) { await D.refresh(true); D.route(); }
    }; });
    host.querySelectorAll('[data-ctv-open]').forEach(b => { b.onclick = () => D.editAgent?.(S.agents.find(a => a.id === +b.dataset.ctvOpen)); });
  };

  const card = c => {
    const k = KIND[c.kind];
    const foot = [c.recs.customer ? `${num(c.nSale)} đơn bán` : '', c.recs.supplier ? `${num(c.nBuy)} đơn mua` : '', c.recs.agent ? `${num(c.nComm)} dòng hoa hồng` : ''].filter(Boolean).join(' · ');
    return `<div class="ct-card">
      <span class="avatar ct-av" style="background:${k.c}">${esc(D.initials(c.name))}</span>
      <div class="ct-b"><b class="ct-n">${esc(c.name)}</b>
        <span class="ct-tags">${rolePills(c)}${c.recv > 0 ? D.pill('Còn nợ ' + D.short(c.recv), 'var(--bad)') : ''}${c.pay > 0 ? D.pill('Mình nợ ' + D.short(c.pay), 'var(--bad)') : ''}${c.active === false ? D.pill('Ngừng', 'var(--gray)') : ''}</span>
        ${c.phone ? `<span class="small">${esc(c.phone)}</span>` : ''}${c.email ? `<span class="small ct-clip">${esc(c.email)}</span>` : ''}
        ${c.address ? `<span class="small ct-clip">${esc(c.address)}</span>` : ''}
        <span class="small ct-foot">${foot}${c.last ? ' · gần nhất ' + fmtDate(c.last) : ''}</span>
      </div></div>`;
  };

  function list(v, kind, analysis) {
    D.nav = analysis ? 'lien-he/phan-tich' : kind ? 'lien-he/' + KIND[kind].route : 'lien-he';
    const mgr = D.isMgr();
    const title = analysis ? 'Phân tích liên hệ' : kind ? KIND[kind].label : 'Liên hệ';
    v.innerHTML = `<div class="page-head"><div><h1>${title}</h1><p class="sub">${analysis ? 'Số liên hệ, doanh số, công nợ theo loại, khu vực, người tạo. Chọn báo cáo có sẵn trong ô tìm → Yêu thích.' : 'Danh bạ chung: khách hàng, nhà cung cấp' + (mgr ? ', cộng tác viên' : '') + '. Cùng 1 người (trùng số điện thoại) hiện chung 1 dòng. Chọn dòng rồi "Đánh dấu là..." để thêm vai trò.'}</p></div></div><div id="lv"></div>`;
    D.listView($('#lv', v), {
      key: analysis ? 'an-contacts' : 'contacts', title,
      actions: analysis ? '' : '<button type="button" class="btn primary" data-new>+ Tạo mới</button>',
      rows: () => contacts(kind),
      massEdit: analysis ? [] : (() => {
        const T = { customer: 'customers', supplier: 'suppliers', agent: 'agents' };
        // Áp cho mọi hồ sơ cùng người (khách, NCC, CTV)
        const each = (c, f, x, kinds) => Promise.all(Object.entries(c.recs).filter(([k]) => kinds.includes(k)).map(([k, r]) => D.Store.saveRow(T[k], { id: r.id, [f]: x })));
        return [
          { key: 'address', label: 'Địa chỉ', type: 'text', only: c => c.recs.customer || c.recs.supplier, none: 'CTV không có địa chỉ.', apply: (c, x) => each(c, 'address', x, ['customer', 'supplier']) },
          { key: 'email', label: 'Email', type: 'text', apply: (c, x) => each(c, 'email', x, ['customer', 'supplier', 'agent']) },
          { key: 'note', label: 'Ghi chú', type: 'textarea', apply: (c, x) => each(c, 'note', x, ['customer', 'supplier', 'agent']) }
        ];
      })(),
      rowKey: c => c.uid,
      model: c => (c.kind === 'agent' ? null : c.kind),
      resName: c => c.name,
      init: st => { st.filters = st.filters.filter(k => !k.startsWith('k:')); if (kind) st.filters.push('k:' + kind); },
      card,
      defaultView: analysis ? 'graph' : 'list',
      ...(analysis ? { graphX: 'area', graphS: 'kind', graphMeasure: 'turnover', graphType: 'stack' } : {}),
      defaultOrder: (a, b) => a.name.localeCompare(b.name, 'vi'),
      rowHref: c => (c.kind === 'agent' ? '' : `#/lien-he/${KIND[c.kind].route}/${c.id}`),
      onRow: c => { if (c.kind === 'agent') D.editAgent?.(c.recs.agent); },
      bulk: analysis ? [] : ORDER.filter(k => mgr || k !== 'agent').map(k => ({
        label: 'Đánh dấu là ' + (k === 'customer' ? 'khách hàng' : k === 'supplier' ? 'NCC' : 'CTV'),
        only: c => !c.roles.includes(k), none: `Các liên hệ đã chọn đều đã là ${KIND[k].label.toLowerCase()}`,
        confirm: rs => [`Đánh dấu ${rs.length} liên hệ là ${KIND[k].label.toLowerCase()}?`, `Mỗi liên hệ được tạo thêm hồ sơ ${KIND[k].label.toLowerCase()} cùng tên, điện thoại, email. Liên hệ đã là ${KIND[k].label.toLowerCase()} được bỏ qua.`, 'Đánh dấu'],
        run: rs => D.bulkRun(rs, c => D.markContact(c, k), 'Đã đánh dấu')
      })),
      columns: [
        { key: 'name', label: 'Tên', get: c => c.name, render: c => `<span class="who"><span class="avatar sm" style="background:${KIND[c.kind].c}">${esc(D.initials(c.name))}</span><b>${esc(c.name)}</b></span>`, required: true },
        { key: 'kind', label: 'Vai trò', get: rolesLabel, render: rolePills },
        { key: 'phone', label: 'Điện thoại', get: c => c.phone || '' },
        { key: 'email', label: 'Email', get: c => c.email || '' },
        { key: 'address', label: 'Địa chỉ', get: c => c.address || '', cls: 'clip' },
        { key: 'area', label: 'Khu vực', get: area, optional: 'hide' },
        { key: 'deals', label: 'Số giao dịch', get: c => c.deals, align: 'r', fmt: num, sum: true },
        { key: 'sales', label: 'Doanh số bán', get: c => c.sales, align: 'r', sum: true },
        { key: 'buys', label: 'Giá trị mua', get: c => c.buys, align: 'r', sum: true, optional: 'hide' },
        { key: 'turnover', label: 'Tổng giao dịch', get: c => c.turnover, align: 'r', sum: true, optional: 'hide' },
        { key: 'balance', label: 'Phải thu', get: c => c.recv, align: 'r', sum: true, render: c => (c.recv > 0 ? `<b class="owe">${money(c.recv)}</b>` : `<span class="muted">${money(c.recv)}</span>`) },
        { key: 'pay', label: 'Phải trả', get: c => c.pay, align: 'r', sum: true, render: c => (c.pay > 0 ? `<b class="owe">${money(c.pay)}</b>` : `<span class="muted">${money(c.pay)}</span>`) },
        { key: 'last', label: 'Giao dịch gần nhất', get: c => c.last, fmt: fmtDate },
        { key: 'by', label: 'Người tạo', get: c => D.nameOf(c.created_by), optional: 'hide' }
      ],
      searchFields: [{ key: 'name', label: 'Tên', get: c => c.name }, { key: 'phone', label: 'Điện thoại', get: c => c.phone }, { key: 'email', label: 'Email', get: c => c.email }, { key: 'address', label: 'Địa chỉ', get: c => c.address }],
      filters: [
        ...Object.entries(KIND).filter(([k]) => mgr || k !== 'agent').map(([k, x]) => ({ key: 'k:' + k, group: 'Vai trò', label: x.label, fn: c => c.roles.includes(k) })),
        { key: 'multi', group: 'Vai trò', label: 'Nhiều vai trò', fn: c => c.roles.length > 1 },
        { key: 'owe', group: 'Công nợ', label: 'Khách còn nợ', fn: c => c.recv > 0 }, { key: 'oweus', group: 'Công nợ', label: 'Mình còn nợ', fn: c => c.pay > 0 },
        { key: 'act', group: 'Giao dịch', label: 'Có giao dịch', fn: c => c.deals > 0 }, { key: 'none', group: 'Giao dịch', label: 'Chưa giao dịch', fn: c => !c.deals },
        { key: 'recent', group: 'Giao dịch', label: 'Giao dịch trong 30 ngày', fn: c => c.last && D.daysSince(c.last) < 30 },
        { key: 'sleep', group: 'Giao dịch', label: 'Lâu không giao dịch (trên 60 ngày)', fn: c => c.last && D.daysSince(c.last) > 60 },
        { key: 'nophone', group: 'Thiếu thông tin', label: 'Thiếu điện thoại', fn: c => !c.phone }
      ],
      groupBys: [
        { key: 'kind', label: 'Vai trò', get: rolesLabel }, { key: 'area', label: 'Khu vực', get: area },
        { key: 'name', label: 'Tên liên hệ', get: c => c.name },
        { key: 'by', label: 'Người tạo', get: c => D.nameOf(c.created_by) },
        { key: 'seen', label: 'Lần giao dịch gần nhất', get: c => (!c.last ? 'Chưa giao dịch' : D.daysSince(c.last) < 30 ? 'Trong 30 ngày' : D.daysSince(c.last) <= 60 ? '31 - 60 ngày' : 'Trên 60 ngày') },
        ...D.dateGroups('created', 'Ngày tạo', c => (c.created_at || '').slice(0, 10))
      ],
      pivotRow: 'area', pivotCol: 'kind', pivotMeasure: 'sales',
      presets: [
        { label: 'Số liên hệ theo khu vực', view: 'graph', gv: { x: 'area', s: 'kind', m: '__count', type: 'stack' } },
        { label: 'Doanh số theo khách hàng', view: 'graph', filters: ['k:customer'], gv: { x: 'name', m: 'sales', type: 'hbar' } },
        { label: 'Công nợ theo khu vực', view: 'graph', filters: ['owe'], gv: { x: 'area', s: 'kind', m: 'balance', type: 'stack' } },
        { label: 'Khách lâu không mua', view: 'list', filters: ['k:customer', 'sleep'] },
        { label: 'Liên hệ mới theo tháng', view: 'graph', gv: { x: 'created:thang', s: 'kind', m: '__count', type: 'stack' } },
        { label: 'Thẻ theo loại', view: 'kanban', groups: ['kind'] }
      ]
    });
    $('#lv', v).addEventListener('click', e => {
      if (!e.target.closest('[data-new]')) return;
      D.sheet({
        title: 'Liên hệ mới', sub: 'Chọn loại liên hệ',
        body: `<div class="ct-new">${Object.entries(KIND).filter(([k]) => mgr || k !== 'agent').map(([k, x]) => `<button type="button" class="btn" data-k="${k}" style="justify-content:flex-start"><span class="avatar sm" style="background:${x.c}">${esc(x.label[0])}</span>${x.label}</button>`).join('')}</div>`,
        onOpen: f => f.querySelectorAll('[data-k]').forEach(b => { b.onclick = () => { $('#modal').innerHTML = ''; if (b.dataset.k === 'agent') D.editAgent?.(); else D.go(`lien-he/${KIND[b.dataset.k].route}/moi`); }; })
      });
    }, true);
  }

  D.routes['lien-he'] = (v, [a, b]) => {
    if (a === 'phan-tich') return list(v, null, true);
    const kind = Object.keys(KIND).find(k => KIND[k].route === a);
    if (kind && kind !== 'agent' && b) { D.nav = 'lien-he/' + a; return D.partnerView(v, kind, b === 'moi' ? null : Number(b), 'lien-he/' + a, KIND[kind].label); }
    if (kind === 'agent' && !D.isMgr()) return D.go('lien-he');
    return list(v, kind || null);
  };
})();
