'use strict';
const STORE = 'financas-familia-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = c => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
const uid = () => Math.random().toString(36).slice(2, 10);
const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const nome = i => { const { y, m } = Calc.ym(i); return `${MESES[m - 1]} ${y}`; };
const curto = i => { const { y, m } = Calc.ym(i); return `${MESES[m - 1].slice(0, 3)}/${String(y).slice(2)}`; };
const br = s => s.split('-').reverse().join('/');
/* ?hoje=AAAA-MM-DD simula a data (usado nos testes) */
const hoje = () => {
  const q = new URLSearchParams(location.search).get('hoje');
  if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) return q;
  const d = new Date(); return Calc.iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
};

const GRUPOS = { essencial: 'Essencial', outros: 'Outros', dividas: 'Dívidas' };
const FORMAS = { pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', boleto: 'Boleto', transferencia: 'Transferência', outro: 'Outro' };
const isCard = v => !!(v && db.cards.find(c => c.id === v));
const payLabel = v => !v ? '' : v in FORMAS ? FORMAS[v] : (db.cards.find(c => c.id === v) ? 'Cartão ' + db.cards.find(c => c.id === v).n : '');
const novoDB = () => ({
  v: 1,
  cfg: { inicio: 1, tema: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', pct: 10, plano: 'equilibrio', acumula: true, sobre: false },
  cats: [['Moradia','essencial'],['Mercado','essencial'],['Contas da casa','essencial'],['Transporte','essencial'],['Saúde','essencial'],['Educação','essencial'],['Lazer','outros'],['Assinaturas','outros'],['Cartão','outros'],['Outros','outros'],['Empréstimos e parcelas','dividas']].map(([n, g]) => ({ id: n, n, g })),
  cards: [], entries: [], reserva: { inicial: 0, meta: 0, manual: {} }
});

/* valida tudo o que vem do armazenamento ou de um backup */
function validar(o) {
  const int = v => Number.isSafeInteger(v);
  const str = v => typeof v === 'string' && v.length <= 80;
  const obj = v => v && typeof v === 'object' && !Array.isArray(v);
  const data = v => typeof v === 'string' && /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);
  const id = v => str(v) && /^[^"'<>&]+$/.test(v);
  const ok = obj(o) && o.v === 1 && obj(o.cfg) && int(o.cfg.inicio) && o.cfg.inicio >= 1 && o.cfg.inicio <= 28
    && ['light','dark'].includes(o.cfg.tema) && int(o.cfg.pct) && o.cfg.pct >= 0 && o.cfg.pct <= 100
    && Array.isArray(o.cats) && o.cats.length && o.cats.every(c => id(c.id) && str(c.n) && c.g in GRUPOS)
    && Array.isArray(o.cards) && o.cards.every(c => id(c.id) && str(c.n) && int(c.fecha) && int(c.vence) && c.fecha >= 1 && c.fecha <= 28 && c.vence >= 1 && c.vence <= 28)
    && o.entries.every(e => !e.card || e.card in FORMAS || o.cards.some(c => c.id === e.card)) /* forma válida */
    && Array.isArray(o.entries) && o.entries.length <= 20000 && o.entries.every(e => obj(e) && id(e.id) && ['entrada','gasto'].includes(e.tipo)
      && str(e.desc) && str(e.cat) && int(e.cents) && e.cents >= 0 && data(e.date) && int(e.dur) && e.dur >= 0 && e.dur <= 600
      && ['skip','rec','pago'].every(m => !e[m] || obj(e[m]))
      && (!e.over || (obj(e.over) && Object.values(e.over).every(x => obj(x) && (x.cents == null || (int(x.cents) && x.cents >= 0)) && (x.desc == null || str(x.desc)) && (x.cat == null || str(x.cat))))))
    && obj(o.reserva) && int(o.reserva.inicial) && int(o.reserva.meta) && obj(o.reserva.manual) && Object.values(o.reserva.manual).every(v => int(v) && v >= 0);
  return ok;
}
let db = novoDB(), aviso = '';
try {
  const raw = localStorage.getItem(STORE);
  if (raw) { const o = JSON.parse(raw); if (validar(o)) db = o; else { localStorage.setItem(STORE + '-danificado', raw); aviso = 'Os dados salvos estavam com problema. Restaure um backup em Ajustes.'; } }
} catch (e) { aviso = 'Não foi possível ler os dados salvos neste navegador.'; }
function salvar() {
  try { localStorage.setItem(STORE, JSON.stringify(db)); }
  catch (e) { toast('Não foi possível salvar. Verifique o armazenamento do celular.'); }
}

let tab = 'inicio', sel = null, periodo = 'diario', edit = null, form = null;
function toast(t) { const el = $('#toast'); el.textContent = t; el.className = 'show'; clearTimeout(toast.t); toast.t = setTimeout(() => el.className = '', 3500); }
/* "1.234,56" → 123456 */
function lerValor(s) {
  s = String(s).replace(/R\$|\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
const campoValor = c => c ? (c / 100).toFixed(2).replace('.', ',') : '';
const catNome = id => (db.cats.find(c => c.id === id) || { n: 'Outros' }).n;
const catGrupo = id => (db.cats.find(c => c.id === id) || { g: 'outros' }).g;

/* diálogo com botões; devolve o valor escolhido */
function perguntar(titulo, html, botoes) {
  return new Promise(res => {
    const d = $('#dlg');
    d.innerHTML = `<h2>${titulo}</h2>${html}${botoes.map(([v, t, cls]) => `<button class="btn full ${cls || ''}" data-v="${v}">${t}</button>`).join('')}`;
    d.onclick = ev => { const b = ev.target.closest('[data-v]'); if (b) { const inp = d.querySelector('input'); d.close(); res({ v: b.dataset.v, input: inp && inp.value }); } };
    d.oncancel = () => res({ v: '' });
    d.showModal();
  });
}

function resumo() {
  const M = Calc.months(db, hoje(), sel);
  return { M, r: M.R[sel] || { i: sel, it: [], entrou: 0, prev: 0, aReceber: 0, gastos: 0, anterior: 0, antes: 0, guardar: 0, sugestao: 0, sobra: 0, livre: 0, dias: 0, diario: 0, semanal: 0, menorSaldo: 0 } };
}

function alertas(r) {
  let h = '';
  const falta = r.sobra < 0 ? -r.sobra : r.menorSaldo < 0 ? -r.menorSaldo : 0;
  const reserva = falta ? Calc.reservaHoje(db, resumo().M) : 0;
  if (r.sobra < 0) h += `<div class="warn"><b>Faltam ${money(-r.sobra)} em ${nome(r.i)}.</b> O limite fica em zero. Veja o que pode cortar, adiar ou negociar.</div>`;
  else if (r.menorSaldo < 0) h += `<div class="warn"><b>Atenção: faltam ${money(-r.menorSaldo)} em ${nome(r.apertoMes)}.</b> Por isso não há dinheiro livre agora. Guarde o que sobra para essa conta.</div>`;
  else if (r.livre < r.sobra) h += `<div class="warn">Parte da sobra (${money(r.sobra - r.livre)}) está separada para as contas até ${nome(r.apertoMes)}.</div>`;
  if (falta && reserva > 0) h += `<p class="sub" style="margin-top:8px">${reserva >= falta ? `Sua reserva de emergência (${money(reserva)}) cobre esse valor.` : `Sua reserva de emergência (${money(reserva)}) cobre só uma parte.`}</p>`;
  if (!r.manual && r.guardar < r.sugestao) h += `<div class="warn">O ideal é guardar ${money(r.sugestao)}, mas isso faria faltar dinheiro para as contas. Sugestão agora: ${money(r.guardar)}.</div>`;
  return h;
}

function linhaItem(x) {
  const venc = !x.due ? 'sem data' : !x.pago && x.due < hoje() ? `venceu ${br(x.due).slice(0, 5)}` : `vence ${br(x.due).slice(0, 5)}`;
  const info = [x.tipo === 'gasto' ? catNome(x.cat) : (x.talvez ? 'ainda não é certo' : x.recebido ? 'recebida' : 'prevista'),
    x.tipo === 'gasto' ? venc : '', x.parcela ? `${isCard(x.card) ? 'parcela' : 'mês'} ${x.parcela.replace('/', ' de ')}` : '', payLabel(x.card)].filter(Boolean).map(esc).join(' · ');
  const d = `data-id="${esc(x.id)}"`;
  const acao = x.talvez ? `<button class="btn" data-a="certo" ${d}>Agora é certo</button>`
    : x.tipo === 'entrada' ? `<button class="btn ${x.recebido ? 'on' : ''}" data-a="rec" ${d}>${x.recebido ? '✓ Recebi' : 'Recebi'}</button>`
    : `<button class="btn ${x.pago ? 'on' : ''}" data-a="pago" ${d}>${x.pago ? '✓ Paguei' : 'Paguei'}</button>`;
  return `<div class="item"><div class="row"><span>${esc(x.desc)}<br><span class="sub">${info}</span></span><b>${money(x.cents)}</b></div>
  <div class="acts">${acao}<button class="btn" data-a="editar" ${d}>Editar</button><button class="btn danger" data-a="excluir" ${d}>Excluir</button></div></div>`;
}

function telaInicio() {
  const { M, r } = resumo(), atual = sel === M.cur;
  const gastos = r.it.filter(x => x.tipo === 'gasto').sort((a, b) => a.pago - b.pago || String(a.due || '9').localeCompare(String(b.due || '9')));
  const entradas = r.it.filter(x => x.tipo === 'entrada');
  const faturas = db.cards.map(c => [c.n, Calc.sum(gastos.filter(x => x.card === c.id))]).filter(([,v]) => v > 0);
  if (!db.entries.length) return `<section><h2>Vamos começar</h2><p>Toque em <b>+ Lançar</b> para registrar o que entra e o que sai. Se você já tem um backup, importe em <b>Ajustes</b>.</p><button class="btn pri full" data-a="ir" data-t="lancar">Lançar o primeiro item</button></section>`;
  return `<section><h2>${atual ? 'Posso gastar hoje' : sel > M.cur ? 'Livre por dia neste mês' : 'Mês encerrado'}</h2>
    <div class="big ${r.diario ? 'ok' : ''}" id="hojeValor">${money(r.diario)}</div>
    <p class="sub">Além das contas já lançadas.</p>${alertas(r)}</section>
  <section>
    ${db.cfg.acumula ? `<div class="row"><span>Veio do mês anterior</span><span>${money(r.anterior)}</span></div>` : ''}
    <div class="row"><span>Entrou</span><span class="ok" id="vEntrou">${money(r.entrou)}</span></div>
    ${r.aReceber ? `<div class="row sub"><span>Ainda a receber</span><span>${money(r.aReceber)}</span></div>` : ''}
    <div class="row"><span>Saiu (contas do mês)</span><span id="vSaiu">${money(r.gastos)}</span></div>
    <div class="row"><span>Guardar na reserva</span><span id="vGuardar">${money(r.guardar)}</span></div>
    <div class="row"><b>Sobra</b><b class="${r.sobra < 0 ? 'bad' : 'ok'}" id="vSobra">${money(r.sobra)}</b></div></section>
  ${faturas.length ? `<section><h2>Faturas do mês</h2>${faturas.map(([n, v]) => `<div class="row"><span>${esc(n)}</span><b>${money(v)}</b></div>`).join('')}</section>` : ''}
  <section><h2>Contas a pagar (${money(Calc.sum(gastos.filter(x => !x.pago)))} em aberto)</h2>${gastos.map(linhaItem).join('') || '<p class="sub">Nenhum gasto neste mês.</p>'}</section>
  <section><h2>Entradas</h2>${entradas.map(linhaItem).join('') || '<p class="sub">Nenhuma entrada neste mês.</p>'}</section>`;
}

function novoForm() {
  const { M } = resumo();
  return { tipo: 'gasto', desc: '', valor: '', cat: db.cats[0].id, date: sel === M.cur ? hoje() : Calc.cycleFirst(sel, db.cfg.inicio), semVenc: false, card: '', durTipo: '1', dur: '2', rec: false, talvez: false };
}
function telaLancar() {
  const f = form || (form = novoForm()), g = f.tipo === 'gasto';
  const opt = (v, t, s) => `<option value="${esc(v)}" ${v === s ? 'selected' : ''}>${esc(t)}</option>`;
  return `<section><h2>${edit ? 'Editar' : 'Novo lançamento'}</h2>
  <div class="seg"><button class="btn ${g ? 'on' : ''}" data-a="tipo" data-t="gasto">Gasto</button><button class="btn ${g ? '' : 'on'}" data-a="tipo" data-t="entrada">Entrada</button></div>
  <form id="form" novalidate>
  <label>Descrição<input name="desc" maxlength="60" value="${esc(f.desc)}" placeholder="${g ? 'Ex.: Mercado' : 'Ex.: Serviço feito'}"></label>
  <label>${edit && edit.escopo === 'mes' ? 'Valor neste mês (R$)' : isCard(f.card) && f.durTipo !== '0' ? 'Valor total da compra (R$)' : 'Valor (R$)'}<input name="valor" inputmode="decimal" value="${esc(f.valor)}" placeholder="0,00"></label>
  ${g ? `<label>Categoria<select name="cat">${db.cats.map(c => opt(c.id, c.n, f.cat)).join('')}</select></label>
  <label>Forma de pagamento<select name="card">${opt('', '— escolha —', f.card)}${Object.entries(FORMAS).map(([k, v]) => opt(k, v, f.card)).join('')}${db.cards.length ? `<optgroup label="Cartão de crédito">${db.cards.map(c => opt(c.id, c.n, f.card)).join('')}</optgroup>` : ''}</select>${!db.cards.length ? '<p class="sub" style="margin:6px 0 0">Para cartão de crédito com fatura, cadastre o cartão em <b>Ajustes → Cartões</b>.</p>' : ''}</label>` : ''}
  <label>${g ? (f.card ? 'Data da compra' : 'Data de vencimento') : 'Data da entrada'}<input type="date" name="date" value="${esc(f.date)}" min="2000-01-01" max="2099-12-31"></label>
  ${g && !isCard(f.card) ? `<label class="chk"><input type="checkbox" name="semVenc" ${f.semVenc ? 'checked' : ''}> Não tem data certa</label>` : ''}
  <label>Por quanto tempo?<select name="durTipo">${opt('1', isCard(f.card) ? 'À vista (1 parcela)' : 'Só uma vez', f.durTipo)}${opt('n', isCard(f.card) ? 'Parcelado' : 'Por alguns meses', f.durTipo)}${opt('0', 'Todo mês', f.durTipo)}</select></label>
  ${f.durTipo === 'n' ? `<label>Quantos meses, contando o primeiro?<input name="dur" inputmode="numeric" value="${esc(f.dur)}"></label>` : ''}
  ${!g ? `<label class="chk"><input type="checkbox" name="rec" ${f.rec ? 'checked' : ''}> Já recebi (o primeiro mês)</label><label class="chk"><input type="checkbox" name="talvez" ${f.talvez ? 'checked' : ''}> Ainda não é certo (não entra nas contas)</label>` : ''}
  <p class="err" id="erro" role="alert"></p>
  <button class="btn pri full" type="submit">Salvar</button>
  ${edit ? '<button class="btn full" type="button" data-a="cancelar">Cancelar</button>' : ''}
  </form></section>`;
}

const PLANOS = {
  aperto: ['Aperto', 'Para renda incerta ou sem emprego: pague primeiro o essencial e corte o resto.', { essencial: 90, outros: 0, dividas: null }],
  equilibrio: ['Equilíbrio', '60% essenciais, 30% outros, 10% reserva.', { essencial: 60, outros: 30, dividas: null }],
  dividas: ['Sair das dívidas', '60% essenciais, 30% dívidas, 10% reserva.', { essencial: 60, outros: 0, dividas: 30 }]
};
function telaPlano() {
  const { M, r } = resumo();
  const valor = { diario: r.diario, semanal: r.semanal, mensal: r.livre }[periodo];
  const p = PLANOS[db.cfg.plano] || PLANOS.equilibrio;
  const por = g => Calc.sum(r.it.filter(x => x.tipo === 'gasto' && catGrupo(x.cat) === g));
  const linhas = Object.keys(GRUPOS).map(g => {
    const gasto = por(g), pc = p[2][g], alvo = pc == null ? null : Math.floor(r.entrou * pc / 100);
    return `<div class="item"><div class="row"><span>${GRUPOS[g]}</span><b class="${alvo != null && gasto > alvo ? 'bad' : ''}">${money(gasto)}</b></div>
    <div class="sub">${alvo == null ? 'Este plano não define limite' : `Limite do plano: ${money(alvo)}${gasto > alvo ? ` · passou ${money(gasto - alvo)}` : ' · dentro'}`}</div></div>`;
  }).join('');
  const guardado = Calc.reservaHoje(db, M), meta = db.reserva.meta;
  let tabela = '';
  for (let i = sel; i < sel + 6; i++) { const m = M.R[i]; if (m) tabela += `<tr><td>${curto(i)}</td><td>${num(m.entrou)}</td><td>${num(m.gastos)}</td><td class="${m.sobra < 0 ? 'bad' : ''}">${num(m.sobra)}</td></tr>`; }
  return `<section><h2>Quanto posso gastar</h2>
    <div class="seg">${[['diario','Por dia'],['semanal','Por semana'],['mensal','No mês']].map(([v, t]) => `<button class="btn ${periodo === v ? 'on' : ''}" data-a="periodo" data-t="${v}">${t}</button>`).join('')}</div>
    <div class="big" id="planoValor">${money(valor)}</div><p class="sub">${r.dias ? `${r.dias} dia(s) até o fim do mês` : 'Mês encerrado'}</p>${alertas(r)}</section>
  <section><h2>Escolha um plano</h2><div class="seg">${Object.entries(PLANOS).map(([k, v]) => `<button class="btn ${db.cfg.plano === k ? 'on' : ''}" data-a="plano" data-t="${k}">${v[0]}</button>`).join('')}</div>
    <p>${p[1]}</p>${r.entrou ? linhas : '<p class="warn">Sem entrada neste mês, não há como calcular os limites. Priorize moradia, comida, água e luz.</p>' + linhas}</section>
  <section><h2>Reserva de emergência</h2><div class="big">${money(guardado)}</div>
    <p class="sub">${meta ? `Meta: ${money(meta)}` : 'Defina uma meta abaixo.'}</p>${meta ? `<progress max="${meta}" value="${Math.min(guardado, meta)}"></progress>` : ''}
    <div class="row"><span>Sugestão (${db.cfg.pct}% da receita)</span><b>${money(r.sugestao)}</b></div>
    <div class="row"><span>Separar em ${curto(sel)}</span><b>${money(r.guardar)}</b></div>
    <p class="sub">O saldo da reserva só aumenta quando você confirma que guardou.</p><div class="acts">${!r.manual && r.guardar > 0 && sel <= M.cur ? '<button class="btn pri" data-a="confirmar">Guardei este valor</button>' : ''}<button class="btn" data-a="guardar">Mudar valor do mês</button>${r.manual ? '<button class="btn" data-a="auto">Voltar à sugestão</button>' : ''}<button class="btn" data-a="reserva">Meta e saldo</button></div></section>
  <section><h2>Próximos 6 meses (R$)</h2><table><tr><th>Mês</th><th>Entra</th><th>Sai</th><th>Sobra</th></tr>${tabela}</table>
    <p class="sub">Considera só o que está lançado. Meses futuros usam as entradas previstas.</p></section>`;
}

function telaAjustes() {
  return `<section><h2>Aparência</h2><div class="seg"><button class="btn ${db.cfg.tema === 'light' ? 'on' : ''}" data-a="tema" data-t="light">Claro</button><button class="btn ${db.cfg.tema === 'dark' ? 'on' : ''}" data-a="tema" data-t="dark">Escuro</button></div></section>
  <section><h2>Seu mês</h2><label>O mês começa no dia<select id="inicio">${Array.from({ length: 28 }, (_, n) => `<option ${db.cfg.inicio === n + 1 ? 'selected' : ''}>${n + 1}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" id="acumula" ${db.cfg.acumula ? 'checked' : ''}> Levar a sobra (ou a falta) para o mês seguinte</label></section>
  <section><h2>Categorias</h2>${db.cats.map(c => `<div class="item"><div class="row"><span>${esc(c.n)}<br><span class="sub">${GRUPOS[c.g]}</span></span></div><div class="acts"><button class="btn" data-a="cat" data-id="${esc(c.id)}">Editar</button>${db.entries.some(e => e.cat === c.id) ? '' : `<button class="btn danger" data-a="delcat" data-id="${esc(c.id)}">Excluir</button>`}</div></div>`).join('')}<button class="btn full" data-a="cat">Nova categoria</button></section>
  <section><h2>Cartões</h2>${db.cards.map(c => `<div class="item"><div class="row"><span>${esc(c.n)}<br><span class="sub">fecha dia ${c.fecha}, vence dia ${c.vence}</span></span></div><div class="acts"><button class="btn" data-a="cartao" data-id="${esc(c.id)}">Editar</button><button class="btn danger" data-a="delcartao" data-id="${esc(c.id)}">Excluir</button></div></div>`).join('')}<button class="btn full" data-a="cartao">Novo cartão</button></section>
  <section><h2>Backup</h2><p class="sub">Salve uma cópia de vez em quando. O arquivo não é protegido por senha.</p><button class="btn full" data-a="exportar">Exportar backup</button>
    <label>Importar backup<input type="file" id="arquivo"></label><p class="sub" style="margin-top:4px">Escolha o arquivo <b>meu-backup-financas.json</b> salvo no celular (procure em Downloads).</p><button class="btn full" data-a="colar" style="margin-top:10px">Colar backup (texto)</button><p class="sub" style="margin-top:4px">Não achou o arquivo? Cole aqui o texto do backup.</p></section>
  <section><button class="btn full" data-a="sobre">Sobre e privacidade</button><button class="btn danger full" data-a="apagar">Apagar todos os dados</button></section>`;
}

function render() {
  document.documentElement.dataset.theme = db.cfg.tema;
  const cur = Calc.cycleOf(hoje(), db.cfg.inicio);
  if (sel == null) { /* abre no mês atual; se ainda não há nada nele, no primeiro com lançamento */
    sel = cur;
    if (db.entries.length && !Calc.items(db, cur).length) { const f = Math.min(...db.entries.map(e => Calc.firstCycle(e, db))); if (f > cur) sel = f; }
  }
  $('#mNome').textContent = nome(sel);
  const ini = Calc.cycleFirst(sel, db.cfg.inicio), fim = new Date(Date.parse(Calc.cycleFirst(sel + 1, db.cfg.inicio)) - 864e5).toISOString().slice(0, 10);
  $('#mPeriodo').textContent = `${br(ini).slice(0, 5)} a ${br(fim).slice(0, 5)}`;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $('#main').innerHTML = { inicio: telaInicio, lancar: telaLancar, plano: telaPlano, ajustes: telaAjustes }[tab]();
}
const ir = t => { tab = t; render(); scrollTo(0, 0); };

function lerForm() {
  const el = $('#form'); if (!el || !form) return;
  for (const i of el.querySelectorAll('[name]')) form[i.name] = i.type === 'checkbox' ? i.checked : i.value;
}

function enviar() {
  lerForm();
  const f = form, erro = t => { $('#erro').textContent = t; };
  const cents = lerValor(f.valor);
  if (!f.desc.trim()) return erro('Escreva uma descrição.');
  if (!cents) return erro('Digite um valor maior que zero. Ex.: 150,00');
  if (!/^20\d\d-\d\d-\d\d$/.test(f.date)) return erro('Escolha a data.');
  let dur = f.durTipo === 'n' ? Number(f.dur) : Number(f.durTipo);
  if (f.durTipo === 'n' && !(Number.isInteger(dur) && dur >= 2 && dur <= 600)) return erro('Informe de 2 a 600 meses.');
  const g = f.tipo === 'gasto';
  const dados = { tipo: f.tipo, desc: f.desc.trim(), cents, cat: g ? f.cat : '', date: f.date, dur, semVenc: g && !f.card && f.semVenc, card: g ? f.card || null : null, talvez: !g && f.talvez };
  const marcar = e => { if (!g) { e.rec = e.rec || {}; const k = Calc.key(Calc.firstCycle(e, db)); if (f.rec) e.rec[k] = true; else delete e.rec[k]; } };
  let alvo;
  if (!edit) { alvo = { id: uid(), ...dados }; marcar(alvo); db.entries.push(alvo); }
  else {
    const e = db.entries.find(x => x.id === edit.id);
    if (edit.escopo === 'mes') {
      e.over = e.over || {}; e.over[edit.k] = { cents, desc: dados.desc, cat: dados.cat };
      if (!g) { e.rec = e.rec || {}; if (f.rec) e.rec[edit.k] = true; else delete e.rec[edit.k]; }
      alvo = e;
    } else if (edit.escopo === 'frente') {
      alvo = { id: uid(), ...dados }; marcar(alvo);
      for (const mapa of ['rec', 'pago']) for (const [k, v] of Object.entries(e[mapa] || {})) if (k > edit.k) (alvo[mapa] = alvo[mapa] || {})[k] = v;
      e.dur = edit.n; db.entries.push(alvo);
    } else { Object.assign(e, dados); delete e.over; marcar(e); alvo = e; }
  }
  salvar();
  if (!(edit && edit.escopo === 'mes')) sel = Calc.firstCycle(alvo, db);
  edit = null; form = null; ir('inicio'); toast('Salvo.');
}

/* quando o item se repete, pergunta o alcance */
async function alcance(x, verbo) {
  const n = sel - Calc.firstCycle(x.e, db);
  if (x.e.dur === 1) return { escopo: 'tudo', n };
  const { v } = await perguntar(`${verbo} o quê?`, `<p>“${esc(x.desc)}” se repete.</p>`, [['mes', 'Só este mês'], ['frente', 'Deste mês em diante'], ['', 'Cancelar']]);
  if (!v) return null;
  return { escopo: v === 'frente' && n === 0 ? 'tudo' : v, n };
}

async function acao(a, el) {
  const id = el.dataset.id, t = el.dataset.t;
  const x = id && Calc.items(db, sel).find(i => i.id === id);
  const k = Calc.key(sel);
  if (a === 'ir') return ir(t);
  if (a === 'tipo') { lerForm(); form.tipo = t; if (t === 'entrada') form.card = ''; return render(); }
  if (a === 'cancelar') { edit = null; form = null; return ir('inicio'); }
  if (a === 'periodo') { periodo = t; return render(); }
  if (a === 'plano') db.cfg.plano = t;
  if (a === 'tema') db.cfg.tema = t;
  if (a === 'rec' || a === 'pago') { const m = a === 'rec' ? 'rec' : 'pago'; x.e[m] = x.e[m] || {}; if (x.e[m][k]) delete x.e[m][k]; else x.e[m][k] = true; }
  if (a === 'certo') x.e.talvez = false;
  if (a === 'excluir') {
    const s = await alcance(x, 'Excluir'); if (!s) return;
    if (x.e.dur === 1 || s.escopo === 'tudo') {
      const { v } = await perguntar('Excluir?', `<p>“${esc(x.desc)}” será apagado.</p>`, [['sim', 'Excluir', 'danger'], ['', 'Cancelar']]);
      if (v !== 'sim') return;
      db.entries = db.entries.filter(e => e.id !== id);
    } else if (s.escopo === 'mes') (x.e.skip = x.e.skip || {})[k] = true;
    else x.e.dur = s.n;
    toast('Excluído.');
  }
  if (a === 'editar') {
    const s = await alcance(x, 'Editar'); if (!s) return;
    const e = x.e, parc = e.card && e.dur > 0;
    const resto = e.dur === 0 ? 0 : s.escopo === 'frente' ? e.dur - s.n : e.dur;
    let valor = parc && s.escopo === 'tudo' ? e.cents : x.cents;
    if (parc && s.escopo === 'frente') { valor = 0; for (let n = s.n; n < e.dur; n++) valor += Math.floor(e.cents / e.dur) + (n < e.cents % e.dur ? 1 : 0); }
    let date = e.date;
    if (s.escopo === 'frente') { const p = Calc.parse(e.date), m = Calc.ym(Calc.idx(p.y, p.m) + s.n); date = Calc.iso(m.y, m.m, Math.min(p.d, 28)); }
    edit = { id, k, ...s };
    form = { tipo: e.tipo, desc: x.desc, valor: campoValor(valor), cat: x.cat || db.cats[0].id, date, semVenc: !!e.semVenc, card: e.card || '', durTipo: resto === 0 ? '0' : resto === 1 ? '1' : 'n', dur: String(resto > 1 ? resto : 2), rec: !!(e.rec && e.rec[k]), talvez: !!e.talvez };
    ir('lancar');
    if (s.escopo === 'mes') { document.querySelectorAll('#form [name]').forEach(i => { if (!['desc','valor','cat','rec'].includes(i.name)) i.disabled = true; }); document.querySelectorAll('[data-a=tipo]').forEach(b => b.disabled = true); $('#erro').textContent = 'Mudando só este mês: descrição, valor e categoria.'; }
    else document.querySelectorAll('[data-a=tipo]').forEach(b => b.disabled = true);
    return;
  }
  if (a === 'guardar') {
    const { r } = resumo();
    const { v, input } = await perguntar(`Guardar em ${nome(sel)}`, `<label>Valor (R$)<input inputmode="decimal" value="${campoValor(r.guardar)}"></label>`, [['ok', 'Salvar', 'pri'], ['', 'Cancelar']]);
    if (v !== 'ok') return;
    const c = input.trim() === '' ? 0 : lerValor(input);
    if (c == null) return toast('Valor inválido.');
    db.reserva.manual[k] = c;
  }
  if (a === 'confirmar') db.reserva.manual[k] = resumo().r.guardar;
  if (a === 'auto') delete db.reserva.manual[k];
  if (a === 'reserva') {
    const d = $('#dlg');
    const p = perguntar('Reserva de emergência', `<label>Quanto já tinha antes dos lançamentos (R$)<input id="rIni" inputmode="decimal" value="${campoValor(db.reserva.inicial)}"></label><label>Meta (R$)<input id="rMeta" inputmode="decimal" value="${campoValor(db.reserva.meta)}"></label>`, [['ok', 'Salvar', 'pri'], ['', 'Cancelar']]);
    const ini = d.querySelector('#rIni'), meta = d.querySelector('#rMeta');
    if ((await p).v !== 'ok') return;
    const a1 = ini.value.trim() ? lerValor(ini.value) : 0, a2 = meta.value.trim() ? lerValor(meta.value) : 0;
    if (a1 == null || a2 == null) return toast('Valor inválido.');
    db.reserva.inicial = a1; db.reserva.meta = a2;
  }
  if (a === 'cat') {
    const c = db.cats.find(c => c.id === id), d = $('#dlg');
    const p = perguntar(c ? 'Editar categoria' : 'Nova categoria', `<label>Nome<input id="cN" maxlength="40" value="${c ? esc(c.n) : ''}"></label><label>Tipo<select id="cG">${Object.entries(GRUPOS).map(([g, n]) => `<option value="${g}" ${c && c.g === g ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`, [['ok', 'Salvar', 'pri'], ['', 'Cancelar']]);
    const n = d.querySelector('#cN'), g = d.querySelector('#cG');
    if ((await p).v !== 'ok') return;
    if (!n.value.trim()) return toast('Escreva o nome.');
    if (c) { c.n = n.value.trim(); c.g = g.value; } else db.cats.push({ id: uid(), n: n.value.trim(), g: g.value });
  }
  if (a === 'cartao') {
    const c = db.cards.find(c => c.id === id), d = $('#dlg');
    const p = perguntar(c ? 'Editar cartão' : 'Novo cartão', `<label>Nome<input id="kN" maxlength="30" value="${c ? esc(c.n) : ''}"></label><label>Dia de fechamento (1 a 28)<input id="kF" inputmode="numeric" value="${c ? c.fecha : ''}"></label><label>Dia de vencimento (1 a 28)<input id="kV" inputmode="numeric" value="${c ? c.vence : ''}"></label>`, [['ok', 'Salvar', 'pri'], ['', 'Cancelar']]);
    const [n, f, v] = ['#kN', '#kF', '#kV'].map(s => d.querySelector(s));
    if ((await p).v !== 'ok') return;
    const dia = s => /^\d{1,2}$/.test(s) && +s >= 1 && +s <= 28;
    if (!n.value.trim() || !dia(f.value) || !dia(v.value)) return toast('Preencha o nome e dias de 1 a 28.');
    const novo = { n: n.value.trim(), fecha: +f.value, vence: +v.value };
    if (c) Object.assign(c, novo); else db.cards.push({ id: uid(), ...novo });
  }
  if (a === 'delcat') {
    if (db.cats.length === 1) return toast('Mantenha pelo menos uma categoria.');
    if ((await perguntar('Excluir categoria?', '', [['sim', 'Excluir', 'danger'], ['', 'Cancelar']])).v !== 'sim') return;
    db.cats = db.cats.filter(c => c.id !== id);
  }
  if (a === 'delcartao') {
    if (db.entries.some(e => e.card === id)) return toast('Há compras neste cartão. Exclua-as antes.');
    if ((await perguntar('Excluir cartão?', '', [['sim', 'Excluir', 'danger'], ['', 'Cancelar']])).v !== 'sim') return;
    db.cards = db.cards.filter(c => c.id !== id);
  }
  if (a === 'colar') {
    const prom = perguntar('Colar backup', `<p class="sub">Cole o texto do backup no campo abaixo e toque em Importar.</p><textarea id="bktxt" rows="7" style="width:100%;font:13px/1.3 monospace;padding:10px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--txt);resize:vertical" placeholder="Cole aqui"></textarea>`, [['ok', 'Importar', 'pri'], ['', 'Cancelar']]);
    const ta = $('#dlg').querySelector('#bktxt');
    if ((await prom).v !== 'ok') return;
    try {
      const o = JSON.parse(ta.value);
      if (!validar(o)) throw 0;
      if (db.entries.length && (await perguntar('Substituir os dados?', '<p>O backup vai trocar tudo o que está neste aparelho.</p>', [['sim', 'Substituir', 'pri'], ['', 'Cancelar']])).v !== 'sim') return render();
      o.cfg.sobre = true; db = o; sel = null; form = null; salvar(); ir('inicio'); return toast('Backup importado.');
    } catch (e) { return toast('O texto colado não é um backup válido. Nada foi alterado.'); }
  }
  if (a === 'exportar') {
    const url = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
    const l = document.createElement('a'); l.href = url; l.download = `grana-da-casa-backup-${hoje()}.json`; l.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); return toast('Backup gerado.');
  }
  if (a === 'sobre') return sobre();
  if (a === 'apagar') {
    if ((await perguntar('Apagar tudo?', '<p>Todos os lançamentos serão apagados deste aparelho. Sem backup, não há como recuperar.</p>', [['sim', 'Apagar tudo', 'danger'], ['', 'Cancelar']])).v !== 'sim') return;
    try { localStorage.removeItem(STORE); localStorage.removeItem(STORE + '-danificado'); } catch (e) {}
    db = novoDB(); db.cfg.sobre = true; sel = null; form = null; toast('Dados apagados.');
  }
  salvar(); render();
}

async function sobre() {
  await perguntar('Sobre o Grana da Casa', `<p>Ferramenta <b>educativa</b> e gratuita para organizar o dinheiro da casa.</p><p><b>Não é consultoria</b> financeira nem indica investimentos. Os resultados dependem do que você lança, e as decisões são suas.</p><p><b>Privacidade:</b> os dados ficam só neste aparelho. Não há cadastro, anúncios, rastreamento nem envio de informações.</p><p>O backup <b>não é criptografado</b>: guarde-o com cuidado. Limpar os dados do navegador apaga tudo.</p><p>Para apagar: Ajustes → Apagar todos os dados.</p>`, [['ok', 'Entendi', 'pri']]);
  db.cfg.sobre = true; salvar();
}

document.addEventListener('click', ev => {
  const nav = ev.target.closest('nav button');
  if (nav) { edit = null; form = null; return ir(nav.dataset.tab); }
  const b = ev.target.closest('main [data-a]');
  if (b) acao(b.dataset.a, b);
});
document.addEventListener('submit', ev => { if (ev.target.id === 'form') { ev.preventDefault(); enviar(); } });
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.closest('#form') && ['card', 'durTipo'].includes(t.name)) { lerForm(); return render(); }
  if (t.id === 'inicio') {
    const antes = db.entries.map(e => Calc.firstCycle(e, db));
    db.cfg.inicio = +t.value;
    db.entries.forEach((e, n) => {
      const delta = Calc.firstCycle(e, db) - antes[n];
      if (delta) for (const m of ['over', 'skip', 'rec', 'pago']) if (e[m]) e[m] = Object.fromEntries(Object.entries(e[m]).map(([k, v]) => { const [y, mm] = k.split('-').map(Number); return [Calc.key(Calc.idx(y, mm) + delta), v]; }));
    });
    sel = null; salvar(); return render();
  }
  if (t.id === 'acumula') { db.cfg.acumula = t.checked; salvar(); return render(); }
  if (t.id === 'arquivo' && t.files[0]) {
    try {
      if (t.files[0].size > 5e6) throw 0;
      const o = JSON.parse(await t.files[0].text());
      if (!validar(o)) throw 0;
      if (db.entries.length && (await perguntar('Substituir os dados?', '<p>O backup vai trocar tudo o que está neste aparelho.</p>', [['sim', 'Substituir', 'pri'], ['', 'Cancelar']])).v !== 'sim') return render();
      o.cfg.sobre = true; db = o; sel = null; form = null; salvar(); ir('inicio'); toast('Backup importado.');
    } catch (e) { toast('Este arquivo não é um backup válido. Nada foi alterado.'); render(); }
  }
});
$('#mPrev').onclick = () => { sel--; form = null; edit = null; render(); };
$('#mNext').onclick = () => { sel++; form = null; edit = null; render(); };

render();
if (aviso) toast(aviso);
if (!db.cfg.sobre) sobre();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
