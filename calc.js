/* Cálculos puros. Valores sempre em centavos. */
'use strict';
const Calc = (() => {
  const pad = n => String(n).padStart(2, '0');
  const idx = (y, m) => y * 12 + (m - 1);                 // índice do mês
  const ym = i => ({ y: Math.floor(i / 12), m: (i % 12) + 1 });
  const key = i => { const { y, m } = ym(i); return `${y}-${pad(m)}`; };
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
  const iso = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.toISOString().slice(0, 10); };
  const dayNum = s => { const { y, m, d } = parse(s); return Date.UTC(y, m - 1, d) / 864e5; };
  const cycleOf = (s, start) => { const { y, m, d } = parse(s); return idx(y, m) - (d < start ? 1 : 0); };
  const cycleFirst = (i, start) => { const { y, m } = ym(i); return iso(y, m, start); };
  const cycleDays = (i, start) => dayNum(cycleFirst(i + 1, start)) - dayNum(cycleFirst(i, start));
  const daysLeft = (i, today, start) => {
    const cur = cycleOf(today, start);
    if (i > cur) return cycleDays(i, start);
    if (i < cur) return 0;
    return dayNum(cycleFirst(i + 1, start)) - dayNum(today);
  };
  /* vencimento da 1ª fatura de uma compra */
  const invoiceDue = (date, card) => {
    const { y, m, d } = parse(date);
    let close = idx(y, m) + (d > card.fecha ? 1 : 0);
    const due = close + (card.vence > card.fecha ? 0 : 1);
    const t = ym(due);
    return iso(t.y, t.m, card.vence);
  };
  const cardOf = (e, db) => e.card && db.cards.find(c => c.id === e.card);
  const baseDate = (e, db) => { const c = cardOf(e, db); return c ? invoiceDue(e.date, c) : e.date; };
  const firstCycle = (e, db) => {
    if (e.semVenc && !e.card) { const p = parse(e.date); return idx(p.y, p.m); }   // vale o mês escolhido
    return cycleOf(baseDate(e, db), db.cfg.inicio);
  };

  /* itens de um mês, já com ajustes "só este mês" */
  function items(db, i) {
    const out = [], k = key(i);
    for (const e of db.entries) {
      const f = firstCycle(e, db), n = i - f;
      if (n < 0 || (e.dur > 0 && n >= e.dur) || (e.skip && e.skip[k])) continue;
      const o = (e.over && e.over[k]) || {};
      let cents = e.cents;
      const parcelado = !!cardOf(e, db) && e.dur > 0;
      if (parcelado) cents = Math.floor(e.cents / e.dur) + (n < e.cents % e.dur ? 1 : 0);
      if (o.cents != null) cents = o.cents;
      let due = null;
      if (!e.semVenc) {
        const b = parse(baseDate(e, db)), t = ym(idx(b.y, b.m) + n);
        const last = new Date(Date.UTC(t.y, t.m, 0)).getUTCDate();
        due = iso(t.y, t.m, Math.min(b.d, last));
      }
      out.push({
        e, id: e.id, tipo: e.tipo, desc: o.desc || e.desc, cat: o.cat || e.cat, card: e.card || null,
        cents, due, parcela: parcelado ? `${n + 1}/${e.dur}` : (e.dur > 1 ? `${n + 1}/${e.dur}` : ''),
        recebido: !!(e.rec && e.rec[k]), pago: !!(e.pago && e.pago[k]), talvez: !!e.talvez, k
      });
    }
    return out;
  }
  const sum = a => a.reduce((s, x) => s + x.cents, 0);

  function raw(db, i, cur) {
    const it = items(db, i);
    const inc = it.filter(x => x.tipo === 'entrada' && !x.talvez);
    const rec = sum(inc.filter(x => x.recebido));
    const prev = sum(inc.filter(x => !x.recebido));
    const future = i > cur;
    const entrou = future ? rec + prev : rec;      // mês atual e passados: só o recebido
    const gastos = sum(it.filter(x => x.tipo === 'gasto' && !x.talvez));
    return { i, it, rec, prev, entrou, gastos, aReceber: future ? 0 : prev,
             temEntrada: inc.length > 0 };
  }

  /* resumo mês a mês, com saldo que passa adiante e reserva protegida */
  function months(db, today, upto) {
    const start = db.cfg.inicio, cur = cycleOf(today, start);
    const firsts = db.entries.map(e => firstCycle(e, db));
    const first = Math.min(cur, ...firsts);
    const last = Math.max(upto, cur + 6) + 6;
    const R = {};
    for (let i = first; i <= last; i++) R[i] = raw(db, i, cur);
    let carry = 0;
    for (let i = first; i <= last; i++) {
      const r = R[i];
      /* horizonte: até o último mês (máx. 6 à frente) com entrada lançada */
      let h = i;
      if (db.cfg.acumula) for (let j = i + 1; j <= i + 6 && j <= last; j++) if (R[j].temEntrada) h = j;
      r.anterior = db.cfg.acumula ? carry : 0;
      r.antes = r.anterior + r.entrou - r.gastos;
      let run = r.antes, min = r.antes, minAt = i;
      for (let j = i + 1; j <= h; j++) {
        run += R[j].entrou - R[j].gastos;
        if (run < min) { min = run; minAt = j; }
      }
      r.sugestao = Math.floor(r.entrou * db.cfg.pct / 100);
      const manual = db.reserva.manual[key(i)];
      r.manual = manual != null;
      /* mês que já passou só conta o que foi confirmado */
      r.guardar = r.manual ? manual : i < cur ? 0 : Math.min(r.sugestao, Math.max(0, min));
      r.sobra = r.antes - r.guardar;
      const minDepois = min - r.guardar;
      r.livre = Math.max(0, Math.min(r.sobra, minDepois));
      r.apertoMes = minDepois < r.sobra && minDepois < r.antes ? minAt : (min < 0 ? minAt : null);
      r.menorSaldo = minDepois;
      carry = r.sobra;
      const dias = daysLeft(i, today, start);
      r.dias = dias;
      r.diario = dias ? Math.floor(r.livre / dias) : 0;
      r.semanal = dias ? Math.min(r.livre, Math.floor(r.livre * 7 / dias)) : 0;
    }
    return { R, cur, first };
  }

  function reservaHoje(db, M) {
    let t = db.reserva.inicial;
    for (let i = M.first; i <= M.cur; i++) if (M.R[i].manual) t += M.R[i].guardar;
    return t;
  }
  return { idx, ym, key, parse, iso, cycleOf, cycleFirst, cycleDays, daysLeft, invoiceDue, firstCycle, items, months, reservaHoje, sum, cardOf };
})();
if (typeof module !== 'undefined') module.exports = Calc;
