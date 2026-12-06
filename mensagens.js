/* Mensagens automáticas de WhatsApp — complemento do admin.html.
   Carregado no FINAL do admin.html. Não precisa editar mais nada no admin. */
(function () {
  'use strict';
  // ---------- painel instalável (PWA) ----------
  [['manifest', 'manifest.webmanifest'], ['apple-touch-icon', 'icone-180.png']].forEach(([rel, href]) => {
    const l = document.createElement('link'); l.rel = rel; l.href = href; document.head.appendChild(l);
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './admin.html' }).catch(() => {});
  const PADRAO = {
    autoSend: false,
    reminderHours: [24],
    msgReminder: '{saudacao}, {cliente}! Lembrete: seu horário no {estudio} é {quando}, às {hora} ({servico}). Se precisar remarcar, é só me avisar. 💗',
    msgPromo: '{saudacao}, {cliente}! Aqui é do {estudio}. Tenho uma novidade para você: ',
    sendFrom: '08:00', sendTo: '20:00', promoLimit: 30
  };
  const S = () => Object.assign({}, PADRAO, state.settings);
  TABELAS.push('messages');
  state.messages = [];
  let filtro = 'todas';

  const saud = () => {
    const h = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' })) % 24;
    return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  };
  const fill = (t, v) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
  const inicio = a => new Date(`${a.date}T${a.time}:00-03:00`).getTime();
  const quando = h => (h < 12 ? 'hoje' : h < 48 ? 'amanhã' : 'em breve');
  const dh = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

  function enfileirar(m) {
    state.messages.push(Object.assign({ id: generateId('msg'), status: 'pendente', tries: 0, createdAt: new Date().toISOString() }, m));
  }
  function variaveis(a, q) {
    const c = state.clients.find(x => x.id === a.clientId);
    const sv = servicoDe(a);
    return { c, v: { cliente: c ? c.name.split(' ')[0] : '', servico: sv ? sv.name : 'atendimento', estudio: state.settings.studioName,
      data: formatDateBR(a.date), hora: a.time, quando: q || ('dia ' + formatDateBR(a.date)) } };
  }

  function enfileirarConfirmacao(a) {
    const key = a.id + '|conf';
    if (state.messages.some(m => m.key === key)) return false;
    const { c, v } = variaveis(a);
    if (!c || !c.phone) return false;
    const tpl = state.settings.whatsappMessageConfirm || '{saudacao}, {cliente}! Seu horário no {estudio} está confirmado para {data} às {hora}.';
    enfileirar({ key, kind: 'confirmacao', clientId: c.id, aptId: a.id, to: c.phone, name: c.name, text: fill(tpl, v), sendAt: new Date().toISOString(), expiresAt: null });
    return true;
  }

  // cria, atualiza e cancela lembretes conforme a agenda
  function garantir() {
    const s = S();
    if (!s.autoSend) return;
    const agora = Date.now();
    state.messages.forEach(m => {
      if (m.kind !== 'lembrete' || m.status !== 'pendente') return;
      const a = state.appointments.find(x => x.id === m.aptId);
      if (!a || a.status !== 'confirmado') { m.status = 'cancelada'; m.error = 'agendamento cancelado'; }
    });
    state.appointments.filter(a => a.status === 'confirmado' && inicio(a) > agora).forEach(a => {
      const c = state.clients.find(x => x.id === a.clientId);
      if (!c || !c.phone) return;
      s.reminderHours.forEach(h => {
        const key = a.id + '|' + h, sendAt = inicio(a) - h * 36e5, m = state.messages.find(x => x.key === key);
        const { v } = variaveis(a, quando(h));
        const campos = { aptStamp: a.date + a.time, text: fill(s.msgReminder, v), expiresAt: new Date(inicio(a)).toISOString() };
        if (!m) {
          if (sendAt > agora) enfileirar(Object.assign({ key, kind: 'lembrete', clientId: c.id, aptId: a.id, to: c.phone, name: c.name, sendAt: new Date(sendAt).toISOString() }, campos));
        } else if ((m.status === 'pendente' || (m.status === 'cancelada' && m.error === 'agendamento cancelado')) && m.aptStamp !== campos.aptStamp + '' ) {
          if (sendAt > agora) { Object.assign(m, campos, { sendAt: new Date(sendAt).toISOString(), status: 'pendente', error: '' }); }
          else { m.status = 'cancelada'; m.error = 'horário muito próximo'; }
        } else if (m.status === 'cancelada' && m.error === 'agendamento cancelado' && sendAt > agora) {
          Object.assign(m, campos, { sendAt: new Date(sendAt).toISOString(), status: 'pendente', error: '' });
        }
      });
    });
  }

  let ocupado = false;
  const _salvar = saveState;
  saveState = function () {
    if (!ocupado) { ocupado = true; try { garantir(); } finally { ocupado = false; } }
    return _salvar();
  };
  const _carregar = carregar;
  carregar = async function () {
    await _carregar();
    state.messages = state.messages || [];
    const antes = JSON.stringify(state.messages);
    garantir();
    if (JSON.stringify(state.messages) !== antes) saveState();
  };
  atualizar = async function () {
    if (!db || pendentes || !document.getElementById('login').classList.contains('hidden')) return;
    if (!document.getElementById('modal-backdrop').classList.contains('hidden') || (currentTab !== 'agenda' && currentTab !== 'mensagens')) return;
    try { await carregar(); renderCurrentTab(); } catch (e) { console.error(e); }
  };

  const _confirmar = sendWhatsAppConfirmation;
  sendWhatsAppConfirmation = function (id) {
    const a = state.appointments.find(x => x.id === id);
    if (!a) return;
    const { c, v } = variaveis(a);
    if (!c || !c.phone) { showToast('Esta cliente não possui telefone WhatsApp cadastrado.', 'warning'); return; }
    if (S().autoSend) {
      if (a.status === 'pendente') a.status = 'confirmado';
      const novo = enfileirarConfirmacao(a);
      saveState(); renderCurrentTab();
      showToast(novo ? 'Confirmado! A mensagem entrou na fila de envio.' : 'Já estava na fila de envio.');
      return;
    }
    if (a.status === 'pendente') { a.status = 'confirmado'; saveState(); renderCurrentTab(); }
    const tpl = state.settings.whatsappMessageConfirm || '{saudacao}, {cliente}! Seu horário no {estudio} está confirmado para {data} às {hora}.';
    window.open(`https://wa.me/${cleanPhone(c.phone)}?text=${encodeURIComponent(fill(tpl, Object.assign(v, { saudacao: saud() })))}`, '_blank');
  };

  // ---------- aba Mensagens ----------
  const ROT = { pendente: ['Na fila', 'bg-amber-50 text-amber-700 border-amber-200'], enviada: ['Enviada', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
    falhou: ['Falhou', 'bg-rose-50 text-rose-700 border-rose-200'], cancelada: ['Cancelada', 'bg-slate-100 text-slate-500 border-slate-200'] };
  const TIPO = { confirmacao: 'Confirmação', lembrete: 'Lembrete', promocao: 'Promoção' };

  function renderMensagens() {
    const todas = [...state.messages].sort((a, b) => b.sendAt.localeCompare(a.sendAt));
    const n = st => todas.filter(m => m.status === st).length;
    const lista = todas.filter(m => filtro === 'todas' || (filtro === 'pendente' && m.status === 'pendente') ||
      (filtro === 'enviada' && m.status === 'enviada') || (filtro === 'problema' && (m.status === 'falhou' || m.status === 'cancelada')));
    const chip = (f, r) => `<button onclick="setMsgFiltro('${f}')" class="px-3 py-2 rounded-xl text-xs font-semibold ${filtro === f ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700'}">${r}</button>`;
    const cards = lista.map(m => {
      const [rot, cor] = ROT[m.status] || ROT.pendente;
      return `<div class="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          ${m.status !== 'pendente' ? `<input type="checkbox" class="msg-sel w-4 h-4" value="${m.id}" onchange="atualizarSel()">` : ''}
          <h4 class="font-bold text-slate-900">${m.name || 'Cliente'}</h4>
          <span class="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${cor}">${rot}</span>
          <span class="text-[11px] text-slate-500">${TIPO[m.kind] || m.kind} • ${m.status === 'enviada' && m.sentAt ? 'enviada ' + dh(m.sentAt) : 'para ' + dh(m.sendAt)}${m.manual ? ' (manual)' : ''}</span>
        </div>
        <p class="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2 whitespace-pre-wrap">${m.text}</p>
        ${m.error ? `<p class="text-xs text-rose-600">⚠️ ${m.error}</p>` : ''}
        <div class="flex flex-wrap gap-2">
          ${m.status !== 'pendente' ? `<button onclick="msgReenviar('${m.id}')" class="px-3 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold">Reenviar</button>` : `<button onclick="msgCancelar('${m.id}')" class="px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-semibold">Cancelar envio</button>`}
          <button onclick="msgManual('${m.id}')" class="px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">Enviar pelo meu WhatsApp</button>
        </div></div>`;
    }).join('') || '<div class="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Nenhuma mensagem aqui ainda.</div>';
    return `<div class="animate-fade space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div><h2 class="text-2xl font-extrabold text-slate-900">Mensagens</h2>
          <p class="text-sm text-slate-500">Servidor: <span id="worker-status">verificando…</span></p></div>
        <button onclick="abrirPromo()" class="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold">+ Nova promoção</button>
      </div>
      ${S().autoSend ? '' : '<div class="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs text-amber-900">Envio automático desligado. Ligue em Ajustes → Mensagens automáticas.</div>'}
      <div class="grid grid-cols-3 gap-3 text-center">
        <div class="bg-white rounded-2xl border p-3"><p class="text-[11px] text-slate-400 font-bold uppercase">Na fila</p><p class="text-xl font-extrabold">${n('pendente')}</p></div>
        <div class="bg-white rounded-2xl border p-3"><p class="text-[11px] text-slate-400 font-bold uppercase">Enviadas</p><p class="text-xl font-extrabold text-emerald-600">${n('enviada')}</p></div>
        <div class="bg-white rounded-2xl border p-3"><p class="text-[11px] text-slate-400 font-bold uppercase">Falhas</p><p class="text-xl font-extrabold text-rose-600">${n('falhou')}</p></div>
      </div>
      <div class="flex gap-1.5 flex-wrap">${chip('todas', 'Todas')}${chip('pendente', 'Na fila')}${chip('enviada', 'Enviadas')}${chip('problema', 'Falhas e canceladas')}</div>
      ${lista.some(m => m.status !== 'pendente') ? `<div class="flex flex-wrap items-center gap-2 bg-white rounded-2xl border border-slate-200/90 p-3">
        <label class="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" class="w-4 h-4" onchange="msgSelTodas(this.checked)"> Selecionar todas</label>
        <button id="msg-apagar" onclick="msgApagarSel()" disabled class="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold opacity-40">Apagar selecionadas (0)</button>
        <button onclick="msgApagarEnviadas()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">Apagar todas as enviadas</button>
      </div>` : ''}
      <div class="space-y-3">${cards}</div></div>`;
  }
  async function statusServidor() {
    const el = document.getElementById('worker-status');
    if (!el) return;
    const { data } = await db.from('config').select('data').eq('id', 'worker').maybeSingle();
    const t = data && data.data && data.data.lastSeen ? new Date(data.data.lastSeen) : null;
    el.innerHTML = t && Date.now() - t < 180000 ? '<b class="text-emerald-600">🟢 online</b>'
      : `<b class="text-rose-600">🔴 parado</b>${t ? ' (visto por último ' + dh(t) + ')' : ''}`;
  }
  window.setMsgFiltro = f => { filtro = f; renderCurrentTab(); };
  window.msgReenviar = id => {
    const m = state.messages.find(x => x.id === id); if (!m) return;
    Object.assign(m, { status: 'pendente', tries: 0, error: '', sendAt: new Date().toISOString(), expiresAt: null, manual: false });
    saveState(); renderCurrentTab(); showToast('Voltou para a fila de envio.');
  };
  window.msgCancelar = id => {
    const m = state.messages.find(x => x.id === id); if (!m) return;
    m.status = 'cancelada'; m.error = 'cancelada por você';
    saveState(); renderCurrentTab();
  };
  window.atualizarSel = () => {
    const n = document.querySelectorAll('.msg-sel:checked').length, b = document.getElementById('msg-apagar');
    if (b) { b.textContent = 'Apagar selecionadas (' + n + ')'; b.disabled = !n; b.classList.toggle('opacity-40', !n); }
  };
  window.msgSelTodas = v => { document.querySelectorAll('.msg-sel').forEach(x => { x.checked = v; }); atualizarSel(); };
  function apagarMsgs(ids) {
    const s = new Set(ids);
    state.messages = state.messages.filter(m => !s.has(m.id) || m.status === 'pendente');
    saveState(); renderCurrentTab(); showToast(ids.length + ' mensagem(ns) apagada(s).', 'info');
  }
  window.msgApagarSel = () => {
    const ids = [...document.querySelectorAll('.msg-sel:checked')].map(x => x.value);
    if (!ids.length) return;
    if (confirm('Apagar ' + ids.length + ' mensagem(ns)? Não dá para desfazer.')) apagarMsgs(ids);
  };
  window.msgApagarEnviadas = () => {
    const ids = state.messages.filter(m => m.status === 'enviada').map(m => m.id);
    if (!ids.length) { showToast('Não há mensagens enviadas.', 'info'); return; }
    if (confirm('Apagar todas as ' + ids.length + ' mensagens enviadas? Não dá para desfazer.')) apagarMsgs(ids);
  };
  window.msgManual = id => {
    const m = state.messages.find(x => x.id === id); if (!m) return;
    window.open(`https://wa.me/${cleanPhone(m.to)}?text=${encodeURIComponent(fill(m.text, { saudacao: saud() }))}`, '_blank');
    if (confirm('Você enviou a mensagem? Marcar como enviada?')) {
      Object.assign(m, { status: 'enviada', manual: true, sentAt: new Date().toISOString(), error: '' });
      saveState(); renderCurrentTab();
    }
  };

  window.abrirPromo = () => {
    const cl = state.clients.filter(c => c.phone);
    openModal(`<div class="p-6"><div class="flex justify-between pb-3 border-b"><h3 class="text-lg font-bold">Nova promoção</h3>
      <button onclick="closeModal()" class="text-2xl leading-none text-slate-400">&times;</button></div>
      <form onsubmit="enviarPromo(event)" class="mt-4 space-y-3">
        <label class="block text-xs font-bold uppercase">Mensagem</label>
        <textarea id="promo-txt" rows="4" required class="w-full px-3 py-2 rounded-xl border text-sm">${S().msgPromo}</textarea>
        <p class="text-[11px] text-slate-400">Use {saudacao}, {cliente} e {estudio}. Escreva a promoção depois do texto inicial.</p>
        <div class="flex justify-between items-center"><label class="text-xs font-bold uppercase">Clientes</label>
          <button type="button" onclick="document.querySelectorAll('.promo-cli').forEach(x=>x.checked=!x.checked)" class="text-xs text-brand-600 font-semibold">Marcar / desmarcar todas</button></div>
        <div class="max-h-56 overflow-y-auto border rounded-xl p-2 space-y-1">${cl.map(c => `<label class="flex items-center gap-2 text-sm"><input type="checkbox" class="promo-cli" value="${c.id}"> ${c.name}</label>`).join('') || '<p class="text-xs text-slate-500 p-2">Nenhuma cliente com WhatsApp.</p>'}</div>
        <p class="text-[11px] text-amber-700">Dica: comece com poucas clientes. As mensagens saem devagar, com intervalo, e respeitando o limite diário.</p>
        <div class="flex gap-2"><button type="button" onclick="closeModal()" class="flex-1 py-3 rounded-xl bg-slate-100 text-sm font-semibold">Cancelar</button>
          <button class="flex-1 py-3 rounded-xl bg-brand-600 text-white text-sm font-semibold">Colocar na fila</button></div>
      </form></div>`);
  };
  window.enviarPromo = e => {
    e.preventDefault();
    const tpl = document.getElementById('promo-txt').value.trim();
    const ids = [...document.querySelectorAll('.promo-cli:checked')].map(x => x.value);
    if (!ids.length) { showToast('Marque pelo menos uma cliente.', 'warning'); return; }
    ids.forEach(id => {
      const c = state.clients.find(x => x.id === id);
      enfileirar({ kind: 'promocao', clientId: c.id, to: c.phone, name: c.name, text: fill(tpl, { cliente: c.name.split(' ')[0], estudio: state.settings.studioName }), sendAt: new Date().toISOString(), expiresAt: null });
    });
    saveState(); closeModal(); switchTab('mensagens');
    showToast(ids.length + ' mensagem(ns) na fila.');
  };

  // ---------- Ajustes: mensagens automáticas ----------
  function formAuto() {
    const s = S();
    return `<form onsubmit="salvarAuto(event)" class="bg-white p-5 rounded-3xl border border-slate-200/90 space-y-4 shadow-xs mt-6">
      <h3 class="font-bold text-slate-900 text-base border-b pb-2">Mensagens automáticas (WhatsApp)</h3>
      <label class="flex items-center gap-2 text-sm"><input type="checkbox" id="au-on" ${s.autoSend ? 'checked' : ''}> Enviar automaticamente pelo servidor</label>
      <label class="block text-xs font-bold text-slate-700">Lembretes: quantas horas antes (separe por vírgula, ex.: 24, 2)
        <input id="au-horas" value="${s.reminderHours.join(', ')}" class="mt-1 w-full px-3 py-2 rounded-xl border text-sm font-medium"></label>
      <div class="grid grid-cols-3 gap-3">
        <label class="text-xs font-bold text-slate-700">Enviar a partir de<input type="time" id="au-de" value="${s.sendFrom}" class="mt-1 w-full px-3 py-2 rounded-xl border text-sm"></label>
        <label class="text-xs font-bold text-slate-700">Enviar até<input type="time" id="au-ate" value="${s.sendTo}" class="mt-1 w-full px-3 py-2 rounded-xl border text-sm"></label>
        <label class="text-xs font-bold text-slate-700">Promoções por dia<input type="number" min="1" id="au-lim" value="${s.promoLimit}" class="mt-1 w-full px-3 py-2 rounded-xl border text-sm"></label>
      </div>
      <label class="block text-xs font-bold text-slate-700">Modelo do lembrete
        <textarea id="au-lemb" rows="3" class="mt-1 w-full px-3 py-2 rounded-xl border text-xs">${s.msgReminder}</textarea></label>
      <label class="block text-xs font-bold text-slate-700">Modelo inicial de promoção
        <textarea id="au-promo" rows="2" class="mt-1 w-full px-3 py-2 rounded-xl border text-xs">${s.msgPromo}</textarea></label>
      <p class="text-[11px] text-slate-400">Variáveis: {saudacao} (bom dia, boa tarde, boa noite na hora do envio), {cliente}, {servico}, {estudio}, {data}, {hora}, {quando}. A confirmação usa o modelo de confirmação acima.</p>
      <button class="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold">Salvar mensagens automáticas</button></form>`;
  }
  window.salvarAuto = e => {
    e.preventDefault();
    const c = state.settings, g = id => document.getElementById(id);
    c.autoSend = g('au-on').checked;
    c.reminderHours = g('au-horas').value.split(/[\s,;]+/).map(Number).filter(h => h > 0 && h <= 168);
    c.sendFrom = g('au-de').value || '08:00'; c.sendTo = g('au-ate').value || '20:00';
    c.promoLimit = Math.max(1, parseInt(g('au-lim').value, 10) || 30);
    c.msgReminder = g('au-lemb').value.trim(); c.msgPromo = g('au-promo').value.trim();
    saveState(); renderCurrentTab(); showToast('Mensagens automáticas salvas!');
  };

  // ---------- excluir cliente ----------
  const _formCliente = openClientFormModal;
  openClientFormModal = function (id) {
    _formCliente(id);
    if (!id) return;
    const f = document.querySelector('#modal-content form');
    if (f) f.insertAdjacentHTML('beforeend', `<button type="button" onclick="excluirCliente('${id}')" class="w-full mt-1 py-2.5 rounded-xl text-rose-600 hover:bg-rose-50 text-sm font-semibold">Excluir esta cliente</button>`);
  };
  window.excluirCliente = id => {
    const c = state.clients.find(x => x.id === id);
    if (!c) return;
    const hoje = getLocalDateStr(0);
    const futuros = state.appointments.filter(a => a.clientId === id && a.status !== 'cancelado' && a.status !== 'concluido' && a.date >= hoje);
    if (futuros.length) { showToast('Esta cliente tem ' + futuros.length + ' agendamento(s) futuro(s). Cancele antes de excluir.', 'warning'); return; }
    const hist = state.appointments.filter(a => a.clientId === id).length;
    if (!confirm('Excluir ' + c.name + '?' + (hist ? '\nO histórico de ' + hist + ' atendimento(s) continua na agenda e no caixa, mas sem o nome dela.' : '') + '\nEssa ação não pode ser desfeita.')) return;
    state.clients = state.clients.filter(x => x.id !== id);
    state.messages.forEach(m => { if (m.clientId === id && m.status === 'pendente') { m.status = 'cancelada'; m.error = 'cliente excluída'; } });
    saveState(); closeModal(); renderCurrentTab(); showToast('Cliente excluída.', 'info');
  };

  // ---------- apagar agendamentos cancelados ----------
  function decorarAgenda() {
    const cont = document.getElementById('view-container');
    let achou = 0;
    cont.querySelectorAll('button[onclick^="openAppointmentModal(\'"]').forEach(btn => {
      const m = /openAppointmentModal\('([^']+)'\)/.exec(btn.getAttribute('onclick') || '');
      const a = m && state.appointments.find(x => x.id === m[1]);
      const card = btn.closest('.border-l-4');
      if (!a || !card || a.status !== 'cancelado') return;
      achou++;
      card.insertAdjacentHTML('afterbegin', `<label class="flex items-center gap-2 text-xs font-semibold text-slate-600 mb-2"><input type="checkbox" class="apt-sel w-4 h-4" value="${a.id}" onchange="atualizarSelApt()"> Selecionar</label>`);
      btn.insertAdjacentHTML('afterend', `<button onclick="apagarAgendamento('${a.id}')" class="px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-semibold transition">Apagar</button>`);
    });
    const total = state.appointments.filter(a => a.status === 'cancelado').length;
    const lista = cont.querySelector('.animate-fade > .space-y-3');
    if (lista && total) lista.insertAdjacentHTML('beforebegin', `<div class="flex flex-wrap items-center gap-2 bg-white rounded-2xl border border-slate-200/90 p-3">
      ${achou ? `<button id="apt-apagar" onclick="apagarSelecionados()" disabled class="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold opacity-40">Apagar selecionados (0)</button>` : ''}
      <button onclick="apagarTodosCancelados()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">Apagar todos os cancelados (${total})</button>
    </div>`);
  }
  window.atualizarSelApt = () => {
    const n = document.querySelectorAll('.apt-sel:checked').length, b = document.getElementById('apt-apagar');
    if (b) { b.textContent = 'Apagar selecionados (' + n + ')'; b.disabled = !n; b.classList.toggle('opacity-40', !n); }
  };
  function apagarApts(ids) {
    const s = new Set(ids);
    state.appointments = state.appointments.filter(a => !s.has(a.id) || a.status !== 'cancelado');
    state.messages.forEach(m => { if (s.has(m.aptId) && m.status === 'pendente') { m.status = 'cancelada'; m.error = 'agendamento apagado'; } });
    saveState(); renderCurrentTab(); showToast(ids.length + ' agendamento(s) apagado(s).', 'info');
  }
  window.apagarAgendamento = id => { if (confirm('Apagar este agendamento cancelado? Não dá para desfazer.')) apagarApts([id]); };
  window.apagarSelecionados = () => {
    const ids = [...document.querySelectorAll('.apt-sel:checked')].map(x => x.value);
    if (ids.length && confirm('Apagar ' + ids.length + ' agendamento(s) cancelado(s)? Não dá para desfazer.')) apagarApts(ids);
  };
  window.apagarTodosCancelados = () => {
    const ids = state.appointments.filter(a => a.status === 'cancelado').map(a => a.id);
    if (ids.length && confirm('Apagar TODOS os ' + ids.length + ' agendamentos cancelados, de todos os dias? Não dá para desfazer.')) apagarApts(ids);
  };

  const _render = renderCurrentTab;
  renderCurrentTab = function () {
    if (currentTab === 'mensagens') { document.getElementById('view-container').innerHTML = renderMensagens(); statusServidor(); return; }
    _render();
    if (currentTab === 'agenda') decorarAgenda();
    if (currentTab === 'config') document.getElementById('view-container').insertAdjacentHTML('beforeend', formAuto());
  };

  document.getElementById('desktop-nav').insertAdjacentHTML('beforeend',
    `<button onclick="switchTab('mensagens')" data-tab="mensagens" class="nav-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-semibold transition-all">💬 Mensagens</button>`);
  const topo = document.querySelector('header > div:last-child');
  if (topo) topo.insertAdjacentHTML('afterbegin', `<button onclick="switchTab('mensagens')" class="p-2 rounded-xl bg-brand-50 text-brand-700 text-xs font-semibold">💬 Msgs</button>`);
})();
