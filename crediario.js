// ============================================================
//  CREDIÁRIO DE CLIENTES
//  Clientes, catálogo de produtos (nome + código de barras), compras
//  no crediário, recebimentos, extrato e lista de baixa no PDV.
//  Não mexe no Caixa: o crediário é um controle à parte.
// ============================================================
let clientesCred=[], vendasCred=[], pagCred=[], catalogoCred=[], itensCred={};
let credBusca='', credFiltro='todos', credErro=false;
// Rascunho da compra em andamento (mantido ao cadastrar um produto no meio)
let compraCli=null, compraItens=[], compraData='', compraObs='';

async function credCarregarCatalogo(){
  const todos=[]; const passo=1000;
  for(let i=0;i<20;i++){
    const r=await api('catalogo_produtos?select=*&ativo=eq.true&order=nome.asc,id.asc&limit='+passo+'&offset='+(i*passo));
    if(!r||!r.length) break;
    todos.push.apply(todos,r);
    if(r.length<passo) break;
  }
  return todos;
}
async function carregarCrediario(){
  if(typeof somenteScanner!=='undefined' && somenteScanner) return;
  try{
    const r=await Promise.all([
      api('clientes_crediario?select=*&ativo=eq.true&order=nome.asc&limit=5000'),
      api('vendas_crediario?select=*&order=data.desc,criado_em.desc&limit=5000'),
      api('pagamentos_crediario?select=*&order=data.desc,criado_em.desc&limit=5000'),
      credCarregarCatalogo()
    ]);
    clientesCred=r[0]||[]; vendasCred=r[1]||[]; pagCred=r[2]||[]; catalogoCred=r[3]||[];
    credErro=false;
  }catch(e){ credErro=true; console.error('Crediário:',e); }
}

// ---------- utilitários ----------
function credNorm(s){ return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(); }
function credData(iso){ return iso?String(iso).slice(8,10)+'/'+String(iso).slice(5,7)+'/'+String(iso).slice(0,4):''; }
function credArred(n){ return Math.round(Number(n||0)*100)/100; }
function credHoje(){ return hojeISO(); }
function credEmail(){ const s=Sessao.ler(); return (s&&s.email)||''; }
function gtinOk(c){
  if(!/^\d+$/.test(c) || [8,12,13,14].indexOf(c.length)<0) return false;
  const d=c.split('').map(Number), dv=d.pop(); let s=0;
  d.reverse().forEach(function(x,i){ s+=x*(i%2===0?3:1); });
  return (10-(s%10))%10===dv;
}
function credErroAmigavel(e){
  const t=String(e&&e.message||e);
  if(t.indexOf('clientes_crediario_nome_ativo')>=0) return 'Já existe um cliente com esse nome. Acrescente um sobrenome ou apelido para diferenciar.';
  if(t.indexOf('catalogo_produtos_barras')>=0) return 'Já existe um produto com esse código de barras.';
  if(t.indexOf('42501')>=0 || t.toLowerCase().indexOf('row-level')>=0) return 'Você não tem permissão para fazer isso. Fale com o administrador.';
  const m=t.match(/"message":"([^"]+)"/);
  return m?m[1]:t;
}
// Confirmação padrão em janela suspensa
function confirmarCred(titulo,msg,okTxt,perigo){
  return new Promise(function(resolve){
    const ov=document.createElement('div'); ov.className='overlay';
    ov.innerHTML='<div class="folha"><div class="folhaAlca"></div>'+
      '<div style="display:flex;align-items:center;gap:10px;margin-bottom:4px"><div class="iconC" style="background:#EEEAE9;color:var(--muted)">'+IC.alerta+'</div><span class="folhaTitulo">'+escapeHtml(titulo)+'</span></div>'+
      '<div class="dica" style="margin-top:10px">'+msg+'</div>'+
      '<button class="'+(perigo?'btnExcluir':'primario')+'" style="margin-top:18px" id="ccOk">'+escapeHtml(okTxt||'Confirmar')+'</button>'+
      '<button class="btnS" style="width:100%;margin-top:8px" id="ccNao">Cancelar</button></div>';
    document.body.appendChild(ov);
    function fechar(v){ ov.remove(); resolve(v); }
    ov.onclick=function(e){ if(e.target===ov) fechar(false); };
    ov.querySelector('#ccOk').onclick=function(){ fechar(true); };
    ov.querySelector('#ccNao').onclick=function(){ fechar(false); };
  });
}

// ---------- cálculos ----------
function credResumo(){
  const m={};
  clientesCred.forEach(function(c){ m[c.id]={comprado:0,pago:0,saldo:0,ultima:'',pend:0}; });
  vendasCred.forEach(function(v){
    const x=m[v.cliente_id]; if(!x||v.status!=='ATIVA') return;
    x.comprado+=Number(v.total);
    if(!x.ultima||v.data>x.ultima) x.ultima=v.data;
    if(!v.baixado_pdv) x.pend++;
  });
  pagCred.forEach(function(p){ const x=m[p.cliente_id]; if(x&&p.status==='ATIVO') x.pago+=Number(p.valor); });
  Object.keys(m).forEach(function(k){ m[k].saldo=credArred(m[k].comprado-m[k].pago); });
  return m;
}
function credPendentesBaixa(){ return vendasCred.filter(function(v){ return v.status==='ATIVA' && !v.baixado_pdv; }); }
function credCliente(id){ return clientesCred.filter(function(c){ return c.id===id; })[0]; }

async function credCarregarItens(ids){
  const falta=ids.filter(function(i){ return !itensCred[i]; });
  for(let i=0;i<falta.length;i+=80){
    const lote=falta.slice(i,i+80);
    const r=await api('itens_crediario?select=*&venda_id=in.('+lote.join(',')+')&order=id.asc&limit=5000')||[];
    lote.forEach(function(id){ itensCred[id]=[]; });
    r.forEach(function(it){ (itensCred[it.venda_id]=itensCred[it.venda_id]||[]).push(it); });
  }
}
function credItensTexto(vid){
  return (itensCred[vid]||[]).map(function(it){
    return Number(it.quantidade)+'× '+it.nome+(it.codigo_barras?' ('+it.codigo_barras+')':'');
  }).join('; ');
}

// ============================================================
//  ABA CREDIÁRIO
// ============================================================
function vCrediario(){
  if(!podeFazer('crediario')) return '<div class="vazio">Você não tem acesso ao crediário. Fale com o administrador.</div>';
  const res=credResumo();
  let aReceber=0, devedores=0;
  clientesCred.forEach(function(c){ const s=res[c.id].saldo; if(s>0){ aReceber+=s; devedores++; } });
  const pend=credPendentesBaixa().length;
  const chips=[['todos','Todos'],['devendo','Com saldo'],['baixa','Baixa no PDV'+(pend?' ('+pend+')':'')]];
  return (credErro?'<div class="aviso">Não consegui carregar o crediário agora. Saia e entre de novo se continuar assim.</div>':'')+
    '<div class="duo">'+
      '<div class="mini"><div class="l">A receber dos clientes</div><div class="v">'+brl(aReceber)+'</div></div>'+
      '<div class="mini"><div class="l">Clientes com saldo</div><div class="v">'+devedores+'</div></div>'+
    '</div>'+
    '<input id="crBusca" placeholder="Buscar cliente por nome ou telefone" value="'+escapeHtml(credBusca)+'" oninput="credBusca=this.value;credDesenharLista()" style="margin-top:12px"/>'+
    '<div class="chips" style="margin-top:8px">'+chips.map(function(c){
      return '<button class="chip '+(credFiltro===c[0]?'on':'')+'" onclick="credFiltro=\''+c[0]+'\';render()">'+c[1]+'</button>';
    }).join('')+'</div>'+
    '<div id="crLista">'+credLista()+'</div>'+
    '<button class="primario" style="margin-top:14px" onclick="abrirFormCliente()">+ Novo cliente</button>'+
    '<div class="grupoAcoes" style="margin-top:12px">'+linhaAcao('Catálogo de produtos','Nome e código de barras, para consulta e baixa no PDV','abrirCatalogoCred()')+'</div>';
}
function credDesenharLista(){ const el=document.getElementById('crLista'); if(el) el.innerHTML=credLista(); }

function credLista(){
  if(credFiltro==='baixa') return credListaBaixa();
  const res=credResumo(), q=credNorm(credBusca);
  let lista=clientesCred.filter(function(c){
    if(credFiltro==='devendo' && !(res[c.id].saldo>0)) return false;
    if(!q) return true;
    return credNorm(c.nome).indexOf(q)>=0 || String(c.telefone||'').replace(/\D/g,'').indexOf(q.replace(/\D/g,'')||'§')>=0;
  });
  if(credFiltro==='devendo') lista.sort(function(a,b){ return res[b.id].saldo-res[a.id].saldo; });
  if(!lista.length) return '<div class="vazio">'+(clientesCred.length?'Nenhum cliente encontrado.':'Nenhum cliente cadastrado. Toque em "Novo cliente".')+'</div>';
  return lista.map(function(c){
    const r=res[c.id];
    return '<div class="item" style="margin-top:8px;cursor:pointer" onclick="abrirCliente(\''+c.id+'\')"><div style="flex:1;min-width:0">'+
        '<div style="font-size:14.5px;font-weight:600">'+escapeHtml(c.nome)+'</div>'+
        '<div style="font-size:11.5px;color:var(--muted)">'+(c.telefone?escapeHtml(c.telefone)+' · ':'')+(r.ultima?'última compra '+credData(r.ultima):'sem compras')+(r.pend?' · '+r.pend+' sem baixa no PDV':'')+'</div></div>'+
      '<div style="text-align:right"><div class="val2">'+(r.saldo>0?brl(r.saldo):'<span style="color:var(--muted);font-weight:500">em dia</span>')+'</div></div></div>';
  }).join('');
}

// Lista de compras que ainda precisam ser baixadas no PDV
function credListaBaixa(){
  const pend=credPendentesBaixa().slice().sort(function(a,b){ return a.data<b.data?-1:a.data>b.data?1:0; });
  if(!pend.length) return '<div class="vazio">Nenhuma compra aguardando baixa no PDV.</div>';
  const falta=pend.filter(function(v){ return !itensCred[v.id]; }).map(function(v){ return v.id; });
  if(falta.length){
    credCarregarItens(falta).then(function(){ if(aba==='crediario'&&credFiltro==='baixa') credDesenharLista(); }).catch(function(){});
  }
  return '<div class="dica">Faça a baixa destes produtos no PDV e depois toque em "Baixa feita".</div>'+
    pend.map(function(v){
      const c=credCliente(v.cliente_id);
      const itens=itensCred[v.id];
      return '<div class="item" style="display:block;margin-top:8px">'+
        '<div style="display:flex;justify-content:space-between;gap:8px"><div><div style="font-size:14px;font-weight:600">'+escapeHtml(c?c.nome:'Cliente')+'</div>'+
          '<div style="font-size:11.5px;color:var(--muted)">'+credData(v.data)+'</div></div><div class="val2">'+brl(v.total)+'</div></div>'+
        (itens?itens.map(function(it){
          return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;margin-top:6px"><span>'+Number(it.quantidade)+'× '+escapeHtml(it.nome)+'</span>'+
            '<span style="color:var(--muted);font-variant-numeric:tabular-nums">'+escapeHtml(it.codigo_barras||'sem código')+'</span></div>';
        }).join(''):'<div class="dica">Carregando itens…</div>')+
        '<button class="primario" style="margin-top:12px" onclick="marcarBaixaPdv(\''+v.id+'\')">Baixa feita no PDV</button></div>';
    }).join('');
}
async function marcarBaixaPdv(vid){
  const v=vendasCred.filter(function(x){ return x.id===vid; })[0]; if(!v) return;
  try{
    await api('vendas_crediario?id=eq.'+vid,{method:'PATCH',body:JSON.stringify({baixado_pdv:true,baixado_em:new Date().toISOString(),baixado_por:credEmail()})});
    v.baixado_pdv=true;
    const c=credCliente(v.cliente_id);
    registrar('EDITOU','Crediário','Baixa no PDV — '+(c?c.nome:''),Number(v.total),{via:'crediario'});
    render();
    if(document.getElementById('overlay')){ abrirCliente(v.cliente_id,true); }
  }catch(e){ alert(credErroAmigavel(e)); }
}

// ============================================================
//  CLIENTE (cadastro)
// ============================================================
function abrirFormCliente(id){
  if(!podeFazer('crediario')){ bloqueado('crediario'); return; }
  const c=id?credCliente(id):null;
  fecharFolha();
  abrirFolha(c?'Editar cliente':'Novo cliente',
    '<label class="campo">Nome</label><input id="fcNome" placeholder="Nome completo" value="'+escapeHtml(c?c.nome:'')+'"/>'+
    '<label class="campo">Telefone (WhatsApp)</label><input id="fcTel" inputmode="tel" placeholder="(91) 99999-9999" value="'+escapeHtml(c&&c.telefone||'')+'"/>'+
    '<label class="campo">CPF (opcional)</label><input id="fcDoc" inputmode="numeric" placeholder="Somente números" value="'+escapeHtml(c&&c.documento||'')+'"/>'+
    '<label class="campo">Limite de crédito (opcional)</label><input id="fcLim" inputmode="numeric" placeholder="0,00" oninput="mascaraMoeda(this)" value="'+(c&&c.limite?Number(c.limite).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'')+'"/>'+
    '<label class="campo">Observação (opcional)</label><input id="fcObs" placeholder="Ex.: paga todo dia 10" value="'+escapeHtml(c&&c.observacao||'')+'"/>'+
    '<button class="primario" id="fcBtn">Salvar</button>'+
    (c&&podeFazer('excluir')?'<button class="btnExcluir" onclick="arquivarCliente(\''+c.id+'\')">Arquivar cliente</button>':''),
    function(){
      document.getElementById('fcBtn').onclick=function(){ salvarCliente(id); };
      document.getElementById('fcNome').focus();
    });
}
async function salvarCliente(id){
  const nome=document.getElementById('fcNome').value.trim().replace(/\s+/g,' ');
  const tel=document.getElementById('fcTel').value.trim();
  const doc=document.getElementById('fcDoc').value.replace(/\D/g,'');
  const limTxt=document.getElementById('fcLim').value.trim();
  const lim=limTxt?parseValor(limTxt):null;
  const obs=document.getElementById('fcObs').value.trim();
  if(nome.length<2){ alert('Informe o nome do cliente.'); return; }
  if(doc && doc.length!==11){ alert('O CPF deve ter 11 números. Deixe em branco se não quiser informar.'); return; }
  if(limTxt && (isNaN(lim)||lim<0)){ alert('Limite inválido.'); return; }
  const corpo={nome:nome,telefone:tel||null,documento:doc||null,limite:lim,observacao:obs||null};
  const b=document.getElementById('fcBtn'); b.textContent='Salvando…'; b.disabled=true;
  try{
    let novo;
    if(id){ await api('clientes_crediario?id=eq.'+id,{method:'PATCH',body:JSON.stringify(corpo)}); novo=id; registrar('EDITOU','Cliente crediário',nome,null); }
    else{
      corpo.criado_por=credEmail();
      const r=await api('clientes_crediario',{method:'POST',body:JSON.stringify(corpo)});
      novo=r&&r[0]&&r[0].id; registrar('CRIOU','Cliente crediário',nome,null);
    }
    await carregarCrediario(); fecharFolha(); render();
    if(novo) abrirCliente(novo);
  }catch(e){ b.textContent='Salvar'; b.disabled=false; alert(credErroAmigavel(e)); }
}
async function arquivarCliente(id){
  const c=credCliente(id); if(!c) return;
  const s=credResumo()[id];
  if(s&&Math.abs(s.saldo)>0.004){ alert('Este cliente ainda tem saldo de '+brl(s.saldo)+'. Receba ou ajuste antes de arquivar.'); return; }
  if(!await confirmarCred('Arquivar cliente','<strong>'+escapeHtml(c.nome)+'</strong> sai da lista. O histórico fica guardado.','Arquivar',true)) return;
  try{
    await api('clientes_crediario?id=eq.'+id,{method:'PATCH',body:JSON.stringify({ativo:false})});
    registrar('EXCLUIU','Cliente crediário',c.nome,null);
    await carregarCrediario(); fecharFolha(); render();
  }catch(e){ alert(credErroAmigavel(e)); }
}

// ============================================================
//  CLIENTE (tela com saldo e extrato)
// ============================================================
async function abrirCliente(id,jaAberta){
  const c=credCliente(id); if(!c) return;
  const vs=vendasCred.filter(function(v){ return v.cliente_id===id; });
  try{ await credCarregarItens(vs.map(function(v){ return v.id; })); }catch(e){}
  const r=credResumo()[id];
  const ps=pagCred.filter(function(p){ return p.cliente_id===id; });
  const mov=vs.map(function(v){ return {t:'V',d:v.data,c:v.criado_em,x:v}; }).concat(ps.map(function(p){ return {t:'P',d:p.data,c:p.criado_em,x:p}; }))
    .sort(function(a,b){ return a.d<b.d?1:a.d>b.d?-1:(a.c<b.c?1:-1); });
  const limite=c.limite?Number(c.limite):null;
  const html=
    '<section class="item" style="display:block">'+
      '<div style="font-size:12px;color:var(--muted)">Saldo em aberto</div>'+
      '<div class="val2" style="font-size:28px">'+brl(r.saldo)+'</div>'+
      '<div style="font-size:12.5px;color:var(--muted);margin-top:4px">Comprado '+brl(r.comprado)+' · Pago '+brl(r.pago)+'</div>'+
      (limite?'<div style="font-size:12.5px;color:var(--muted);margin-top:2px">Limite '+brl(limite)+' · disponível '+brl(Math.max(0,limite-r.saldo))+'</div>':'')+
      (c.telefone?'<div style="font-size:12.5px;margin-top:6px">'+escapeHtml(c.telefone)+'</div>':'')+
      (c.observacao?'<div style="font-size:12.5px;color:var(--muted);margin-top:2px">'+escapeHtml(c.observacao)+'</div>':'')+
    '</section>'+
    '<button class="primario" onclick="abrirCompraCred(\''+id+'\')">Registrar compra</button>'+
    '<button class="btnS" style="width:100%;margin-top:8px" onclick="abrirPagamentoCred(\''+id+'\')">Receber pagamento</button>'+
    '<h2 class="sec">Extrato</h2>'+
    (mov.length?mov.map(function(m){
      if(m.t==='V'){
        const v=m.x, canc=v.status==='CANCELADA';
        return '<div class="item" style="display:block;margin-top:8px;'+(canc?'opacity:.55':'')+'">'+
          '<div style="display:flex;justify-content:space-between;gap:8px"><div><strong style="font-size:14px">Compra</strong> <span style="font-size:12px;color:var(--muted)">'+credData(v.data)+(canc?' · cancelada':'')+'</span></div>'+
          '<div class="val2" '+(canc?'style="text-decoration:line-through"':'')+'>'+brl(v.total)+'</div></div>'+
          (itensCred[v.id]||[]).map(function(it){
            return '<div style="font-size:12.5px;color:var(--muted);margin-top:3px">'+Number(it.quantidade)+'× '+escapeHtml(it.nome)+' · '+brl(it.preco_unit)+(it.codigo_barras?' · '+escapeHtml(it.codigo_barras):'')+'</div>';
          }).join('')+
          (v.observacao?'<div style="font-size:12px;color:var(--muted);margin-top:3px">'+escapeHtml(v.observacao)+'</div>':'')+
          (!canc?'<div style="display:flex;gap:14px;margin-top:8px;font-size:12.5px;align-items:center">'+
            (v.baixado_pdv?'<span style="color:var(--muted)">Baixa no PDV feita</span>':'<button class="btnS" style="padding:6px 10px" onclick="marcarBaixaPdv(\''+v.id+'\')">Baixa feita no PDV</button>')+
            (podeFazer('excluir')?'<button class="btnS" style="padding:6px 10px" onclick="cancelarCompraCred(\''+v.id+'\')">Cancelar compra</button>':'')+'</div>':'')+
        '</div>';
      }
      const p=m.x, est=p.status==='ESTORNADO';
      return '<div class="item" style="display:block;margin-top:8px;'+(est?'opacity:.55':'')+'">'+
        '<div style="display:flex;justify-content:space-between;gap:8px"><div><strong style="font-size:14px">Pagamento</strong> <span style="font-size:12px;color:var(--muted)">'+credData(p.data)+' · '+credForma(p.forma)+(est?' · estornado':'')+'</span></div>'+
        '<div class="val2" '+(est?'style="text-decoration:line-through"':'')+'>− '+brl(p.valor)+'</div></div>'+
        (p.observacao?'<div style="font-size:12px;color:var(--muted);margin-top:3px">'+escapeHtml(p.observacao)+'</div>':'')+
        (!est&&podeFazer('excluir')?'<div style="margin-top:8px"><button class="btnS" style="padding:6px 10px" onclick="estornarPagCred(\''+p.id+'\')">Estornar pagamento</button></div>':'')+
      '</div>';
    }).join(''):'<div class="vazio">Nenhuma movimentação ainda.</div>')+
    '<div class="grupoAcoes" style="margin-top:14px">'+
      linhaAcao('Enviar extrato','Pelo WhatsApp ou copiar o texto','enviarExtratoCred(\''+id+'\')')+
      linhaAcao('Editar cliente','Nome, telefone, limite e observação','abrirFormCliente(\''+id+'\')')+
    '</div>';
  if(jaAberta||document.getElementById('overlay')) fecharFolha();
  abrirFolha(escapeHtml(c.nome),html);
}
function credForma(f){ return {DINHEIRO:'Dinheiro',PIX:'Pix',CARTAO:'Cartão',OUTRA:'Outra forma'}[f]||f; }

async function cancelarCompraCred(vid){
  if(!podeFazer('excluir')){ bloqueado('excluir'); return; }
  const v=vendasCred.filter(function(x){ return x.id===vid; })[0]; if(!v) return;
  if(!await confirmarCred('Cancelar compra','A compra de <strong>'+brl(v.total)+'</strong> deixa de contar no saldo do cliente. O registro continua no extrato.','Cancelar compra',true)) return;
  try{
    await api('vendas_crediario?id=eq.'+vid,{method:'PATCH',body:JSON.stringify({status:'CANCELADA'})});
    v.status='CANCELADA';
    const c=credCliente(v.cliente_id);
    registrar('EXCLUIU','Crediário','Compra cancelada — '+(c?c.nome:''),Number(v.total));
    render(); abrirCliente(v.cliente_id,true);
  }catch(e){ alert(credErroAmigavel(e)); }
}
async function estornarPagCred(pid){
  if(!podeFazer('excluir')){ bloqueado('excluir'); return; }
  const p=pagCred.filter(function(x){ return x.id===pid; })[0]; if(!p) return;
  if(!await confirmarCred('Estornar pagamento','O pagamento de <strong>'+brl(p.valor)+'</strong> deixa de abater o saldo do cliente.','Estornar',true)) return;
  try{
    await api('pagamentos_crediario?id=eq.'+pid,{method:'PATCH',body:JSON.stringify({status:'ESTORNADO'})});
    p.status='ESTORNADO';
    const c=credCliente(p.cliente_id);
    registrar('EXCLUIU','Crediário','Pagamento estornado — '+(c?c.nome:''),Number(p.valor));
    render(); abrirCliente(p.cliente_id,true);
  }catch(e){ alert(credErroAmigavel(e)); }
}

// ---------- extrato para enviar ao cliente ----------
function credExtratoTexto(id){
  const c=credCliente(id), r=credResumo()[id];
  const vs=vendasCred.filter(function(v){ return v.cliente_id===id && v.status==='ATIVA'; }).sort(function(a,b){ return a.data<b.data?-1:1; });
  const ps=pagCred.filter(function(p){ return p.cliente_id===id && p.status==='ATIVO'; }).sort(function(a,b){ return a.data<b.data?-1:1; });
  let t='*Farma Família — Extrato de crediário*\nCliente: '+c.nome+'\nData: '+credData(credHoje())+'\n\n*Saldo em aberto: '+brl(r.saldo)+'*\n';
  if(vs.length){ t+='\n*Compras*\n'+vs.map(function(v){ const it=credItensTexto(v.id); return credData(v.data)+' — '+brl(v.total)+(it?'\n   '+it:''); }).join('\n'); }
  if(ps.length){ t+='\n\n*Pagamentos*\n'+ps.map(function(p){ return credData(p.data)+' — '+brl(p.valor)+' ('+credForma(p.forma)+')'; }).join('\n'); }
  return t;
}
async function enviarExtratoCred(id){
  const c=credCliente(id); if(!c) return;
  const texto=credExtratoTexto(id);
  if(navigator.share){
    try{ await navigator.share({text:texto}); return; }catch(e){ if(e&&e.name==='AbortError') return; }
  }
  const dig=String(c.telefone||'').replace(/\D/g,'');
  if(dig.length>=10){ window.open('https://wa.me/'+(dig.length<=11?'55'+dig:dig)+'?text='+encodeURIComponent(texto),'_blank'); return; }
  try{ await navigator.clipboard.writeText(texto); alert('Extrato copiado. Cole na conversa com o cliente.'); }
  catch(e){ mostrarTextoCopia('Copie o extrato',texto); }
}

// ============================================================
//  PAGAMENTO
// ============================================================
let pagForma='DINHEIRO';
function abrirPagamentoCred(cid){
  if(!podeFazer('crediario')){ bloqueado('crediario'); return; }
  const c=credCliente(cid); if(!c) return;
  const saldo=credResumo()[cid].saldo; pagForma='DINHEIRO';
  fecharFolha();
  abrirFolha('Receber pagamento',
    '<div class="dica" style="margin-top:0"><strong>'+escapeHtml(c.nome)+'</strong> · saldo em aberto '+brl(saldo)+'</div>'+
    '<label class="campo">Valor recebido</label><input id="pgVal" inputmode="numeric" placeholder="0,00" oninput="mascaraMoeda(this)"/>'+
    (saldo>0?'<button class="btnS" style="margin-top:6px" onclick="porValorNoCampo(\'pgVal\','+saldo+')">Quitar tudo ('+brl(saldo)+')</button>':'')+
    '<label class="campo">Forma de pagamento</label><div class="chips" id="pgFormas">'+
      [['DINHEIRO','Dinheiro'],['PIX','Pix'],['CARTAO','Cartão'],['OUTRA','Outra']].map(function(f){
        return '<button class="chip '+(pagForma===f[0]?'on':'')+'" onclick="pagForma=\''+f[0]+'\';document.querySelectorAll(\'#pgFormas .chip\').forEach(function(x){x.classList.remove(\'on\')});this.classList.add(\'on\')">'+f[1]+'</button>';
      }).join('')+'</div>'+
    '<label class="campo">Data</label><input id="pgData" type="date" value="'+credHoje()+'" max="'+credHoje()+'"/>'+
    '<label class="campo">Observação (opcional)</label><input id="pgObs" placeholder="Ex.: parcela de dezembro"/>'+
    '<button class="primario" id="pgBtn">Registrar recebimento</button>',
    function(){ document.getElementById('pgBtn').onclick=function(){ salvarPagamentoCred(cid); }; document.getElementById('pgVal').focus(); });
}
async function salvarPagamentoCred(cid){
  const c=credCliente(cid); if(!c) return;
  const valor=parseValor(document.getElementById('pgVal').value);
  const data=document.getElementById('pgData').value||credHoje();
  const obs=document.getElementById('pgObs').value.trim();
  if(!valor||isNaN(valor)||valor<=0){ alert('Informe o valor recebido.'); return; }
  if(valor>=1000000){ alert('Valor alto demais. Confira.'); return; }
  if(data>credHoje()){ alert('A data não pode ser no futuro.'); return; }
  const saldo=credResumo()[cid].saldo;
  if(valor>saldo+0.004){
    if(!await confirmarCred('Valor maior que o saldo','O cliente deve <strong>'+brl(saldo)+'</strong> e você está registrando <strong>'+brl(valor)+'</strong>. A diferença fica como crédito dele.','Registrar mesmo assim')) return;
  }
  const b=document.getElementById('pgBtn'); b.textContent='Salvando…'; b.disabled=true;
  try{
    await api('pagamentos_crediario',{method:'POST',body:JSON.stringify({cliente_id:cid,data:data,valor:credArred(valor),forma:pagForma,observacao:obs||null,criado_por:credEmail()})});
    registrar('CRIOU','Crediário','Recebimento — '+c.nome,credArred(valor),{forma:pagForma});
    await carregarCrediario(); render(); abrirCliente(cid,true);
  }catch(e){ b.textContent='Registrar recebimento'; b.disabled=false; alert(credErroAmigavel(e)); }
}

// ============================================================
//  COMPRA NO CREDIÁRIO
// ============================================================
function abrirCompraCred(cid,manter){
  if(!podeFazer('crediario')){ bloqueado('crediario'); return; }
  const c=credCliente(cid); if(!c) return;
  if(!manter||compraCli!==cid){ compraCli=cid; compraItens=[]; compraData=credHoje(); compraObs=''; }
  fecharFolha();
  abrirFolha('Registrar compra',
    '<div class="dica" style="margin-top:0">Cliente: <strong>'+escapeHtml(c.nome)+'</strong></div>'+
    '<label class="campo">Produto (código de barras ou nome)</label>'+
    '<div style="display:flex;gap:8px"><input id="cpBusca" style="flex:1" placeholder="Leia o código ou digite o nome" autocomplete="off" oninput="compraSugerir()" onkeydown="if(event.key===\'Enter\'){event.preventDefault();compraAdicionarTexto();}"/>'+
      '<button class="btnS" style="padding:0 14px" onclick="compraLerCamera()">Ler código</button></div>'+
    '<div id="cpSug"></div>'+
    '<div id="cpItens"></div>'+
    '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:12px"><span style="color:var(--muted)">Total da compra</span><span class="val2" style="font-size:22px" id="cpTotal">R$ 0,00</span></div>'+
    '<label class="campo">Data</label><input id="cpData" type="date" value="'+compraData+'" max="'+credHoje()+'" onchange="compraData=this.value"/>'+
    '<label class="campo">Observação (opcional)</label><input id="cpObs" value="'+escapeHtml(compraObs)+'" oninput="compraObs=this.value"/>'+
    '<button class="primario" id="cpBtn">Registrar compra</button>'+
    '<button class="btnS" style="width:100%;margin-top:8px" onclick="abrirProdutoCred({},\'compra\')">Cadastrar produto novo</button>',
    function(){ compraDesenhar(); document.getElementById('cpBtn').onclick=salvarCompraCred; document.getElementById('cpBusca').focus(); });
}
function compraTotal(){ return credArred(compraItens.reduce(function(s,i){ return s+credArred(i.quantidade*i.preco_unit); },0)); }
function compraDesenhar(){
  const el=document.getElementById('cpItens'); if(!el) return;
  el.innerHTML=compraItens.length?compraItens.map(function(it,i){
    return '<div class="item" style="display:block;margin-top:8px">'+
      '<div style="display:flex;justify-content:space-between;gap:8px"><div style="flex:1;font-size:14px;font-weight:600">'+escapeHtml(it.nome)+'</div>'+
        '<button class="lixo" onclick="compraRemover('+i+')">'+IC.lixo+'</button></div>'+
      '<div style="font-size:11.5px;color:var(--muted);margin:2px 0 8px">'+(it.codigo_barras?escapeHtml(it.codigo_barras):'sem código de barras')+'</div>'+
      '<div style="display:flex;gap:8px;align-items:center">'+
        '<button class="btnS" style="width:38px;padding:8px 0" onclick="compraQtd('+i+',-1)">−</button>'+
        '<span id="cq'+i+'" style="min-width:26px;text-align:center;font-weight:600">'+it.quantidade+'</span>'+
        '<button class="btnS" style="width:38px;padding:8px 0" onclick="compraQtd('+i+',1)">+</button>'+
        '<input id="cpp'+i+'" inputmode="numeric" placeholder="Preço" style="flex:1;text-align:right" value="'+(it.preco_unit?Number(it.preco_unit).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'')+'" oninput="mascaraMoeda(this);compraPreco('+i+',this)"/>'+
        '<span id="cps'+i+'" style="min-width:74px;text-align:right;font-weight:600">'+brl(credArred(it.quantidade*it.preco_unit))+'</span>'+
      '</div></div>';
  }).join(''):'<div class="vazio" style="margin-top:8px">Nenhum produto ainda. Leia o código de barras ou digite o nome.</div>';
  compraAtualizarTotal();
}
function compraAtualizarTotal(){ const t=document.getElementById('cpTotal'); if(t) t.textContent=brl(compraTotal()); }
function compraQtd(i,d){
  const it=compraItens[i]; if(!it) return;
  it.quantidade=Math.max(1,Math.min(9999,Number(it.quantidade)+d));
  document.getElementById('cq'+i).textContent=it.quantidade;
  document.getElementById('cps'+i).textContent=brl(credArred(it.quantidade*it.preco_unit));
  compraAtualizarTotal();
}
function compraPreco(i,el){
  const it=compraItens[i]; if(!it) return;
  const v=parseValor(el.value); it.preco_unit=isNaN(v)?0:v;
  document.getElementById('cps'+i).textContent=brl(credArred(it.quantidade*it.preco_unit));
  compraAtualizarTotal();
}
function compraRemover(i){ compraItens.splice(i,1); compraDesenhar(); }
function compraAdicionarProduto(p){
  const jaTem=compraItens.filter(function(i){ return (p.id&&i.produto_id===p.id) || (p.codigo_barras&&i.codigo_barras===p.codigo_barras); })[0];
  if(jaTem) jaTem.quantidade=Math.min(9999,Number(jaTem.quantidade)+1);
  else compraItens.push({produto_id:p.id||null,nome:p.nome,codigo_barras:p.codigo_barras||null,quantidade:1,preco_unit:Number(p.preco||0)});
  const b=document.getElementById('cpBusca'); if(b){ b.value=''; b.focus(); }
  const s=document.getElementById('cpSug'); if(s) s.innerHTML='';
  compraDesenhar();
}
function compraSugerir(){
  const t=document.getElementById('cpBusca').value.trim(), s=document.getElementById('cpSug');
  if(t.length<2){ s.innerHTML=''; return; }
  const n=credNorm(t);
  const lista=catalogoCred.filter(function(p){ return credNorm(p.nome).indexOf(n)>=0 || (p.codigo_barras||'').indexOf(t)===0; }).slice(0,6);
  s.innerHTML=lista.map(function(p){
    return '<div class="item" style="margin-top:6px;cursor:pointer" onclick="compraEscolher(\''+p.id+'\')"><div style="flex:1"><div style="font-size:13.5px;font-weight:600">'+escapeHtml(p.nome)+'</div>'+
      '<div style="font-size:11.5px;color:var(--muted)">'+escapeHtml(p.codigo_barras||'sem código')+'</div></div><div class="val2">'+(p.preco?brl(p.preco):'')+'</div></div>';
  }).join('')+(lista.length?'':'<div class="dica">Nenhum produto com esse nome. Use "Cadastrar produto novo".</div>');
}
function compraEscolher(id){ const p=catalogoCred.filter(function(x){ return x.id===id; })[0]; if(p) compraAdicionarProduto(p); }
function compraAdicionarTexto(){
  const t=document.getElementById('cpBusca').value.trim(); if(!t) return;
  if(/^\d{8,14}$/.test(t)){
    const p=catalogoCred.filter(function(x){ return x.codigo_barras===t; })[0];
    if(p) compraAdicionarProduto(p); else abrirProdutoCred({codigo_barras:t},'compra');
    return;
  }
  const n=credNorm(t);
  const lista=catalogoCred.filter(function(p){ return credNorm(p.nome).indexOf(n)>=0; });
  if(lista.length===1) compraAdicionarProduto(lista[0]);
  else if(!lista.length) abrirProdutoCred({nome:t},'compra');
}
function compraLerCamera(){
  abrirScannerProduto(function(codigo){
    const p=catalogoCred.filter(function(x){ return x.codigo_barras===codigo; })[0];
    if(p) compraAdicionarProduto(p); else abrirProdutoCred({codigo_barras:codigo},'compra');
  });
}
async function salvarCompraCred(){
  const c=credCliente(compraCli); if(!c) return;
  if(!compraItens.length){ alert('Adicione ao menos um produto.'); return; }
  const semPreco=compraItens.filter(function(i){ return !(i.preco_unit>0); })[0];
  if(semPreco){ alert('Informe o preço de "'+semPreco.nome+'".'); return; }
  const total=compraTotal();
  if(!(total>0)||total>=1000000){ alert('Total inválido. Confira os valores.'); return; }
  const data=document.getElementById('cpData').value||credHoje();
  if(data>credHoje()){ alert('A data não pode ser no futuro.'); return; }
  const r=credResumo()[c.id];
  if(c.limite && r.saldo+total>Number(c.limite)+0.004){
    if(!await confirmarCred('Passa do limite','O limite de <strong>'+escapeHtml(c.nome)+'</strong> é '+brl(c.limite)+'. Com esta compra o saldo vai para <strong>'+brl(r.saldo+total)+'</strong>.','Registrar mesmo assim')) return;
  }
  const b=document.getElementById('cpBtn'); b.textContent='Salvando…'; b.disabled=true;
  try{
    await api('rpc/registrar_compra_crediario',{method:'POST',body:JSON.stringify({
      p_cliente:c.id,p_data:data,p_obs:compraObs||null,
      p_itens:compraItens.map(function(i){ return {produto_id:i.produto_id||'',nome:i.nome,codigo_barras:i.codigo_barras||'',quantidade:i.quantidade,preco_unit:credArred(i.preco_unit)}; })
    })});
    registrar('CRIOU','Crediário','Compra no crediário — '+c.nome,total,{itens:compraItens.length});
    compraCli=null; compraItens=[]; compraObs='';
    itensCred={};
    await carregarCrediario(); render(); abrirCliente(c.id,true);
  }catch(e){ b.textContent='Registrar compra'; b.disabled=false; alert(credErroAmigavel(e)); }
}

// ============================================================
//  LEITURA DO CÓDIGO DE BARRAS DO PRODUTO (câmera)
//  Exige dígito verificador válido e duas leituras iguais seguidas.
// ============================================================
async function abrirScannerProduto(aoLer){
  if(!window.isSecureContext || !(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia) || !('BarcodeDetector' in window)){
    alert('A leitura pela câmera não funciona neste aparelho. Use um leitor USB/Bluetooth ou digite o código.'); return;
  }
  const ov=document.createElement('div'); ov.className='scanner'; ov.id='scanner';
  ov.innerHTML='<div class="scGiro"><video id="scVideo" playsinline muted></video><div class="scMira"></div>'+
    '<div class="scAviso">Ler código de barras do produto<br><small style="font-weight:400;opacity:.85">aproxime até o código ficar nítido</small></div>'+
    '<button class="scFechar" onclick="pararScanner()">Cancelar</button></div>';
  document.body.appendChild(ov);
  try{
    scannerStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
  }catch(e){ pararScanner(); alert('Não consegui abrir a câmera. Verifique a permissão do navegador.'); return; }
  const video=document.getElementById('scVideo'); if(!video){ pararScanner(); return; }
  video.srcObject=scannerStream; try{ await video.play(); }catch(e){}
  let formatos=['ean_13','ean_8','upc_a','upc_e','code_128'];
  try{ const sup=await BarcodeDetector.getSupportedFormats(); const f=formatos.filter(function(x){ return sup.indexOf(x)>=0; }); if(f.length) formatos=f; }catch(e){}
  const detector=new BarcodeDetector({formats:formatos});
  let ultimo='', vezes=0, lendo=false;
  scannerLoop=setInterval(async function(){
    const v=document.getElementById('scVideo'); if(!v||v.readyState<2||lendo) return;
    lendo=true;
    try{
      const r=await detector.detect(v);
      const cod=(r.map(function(x){ return String(x.rawValue||'').replace(/\D/g,''); }).filter(gtinOk)[0])||'';
      if(!cod){ ultimo=''; vezes=0; }
      else if(cod===ultimo){ vezes++; } else { ultimo=cod; vezes=1; }
      if(vezes>=2){ pararScanner(); aoLer(cod); }
    }catch(e){}
    lendo=false;
  },250);
}

// ============================================================
//  CATÁLOGO DE PRODUTOS
// ============================================================
let catBusca='';
function abrirCatalogoCred(){
  if(!podeFazer('crediario')){ bloqueado('crediario'); return; }
  fecharFolha(); catBusca='';
  abrirFolha('Catálogo de produtos',
    '<div class="dica" style="margin-top:0">Produtos usados no crediário. O nome e o código de barras servem para a baixa no PDV.</div>'+
    '<input id="catBusca" placeholder="Buscar por nome ou código" oninput="catBusca=this.value;catDesenhar()"/>'+
    '<div id="catLista"></div>'+
    '<button class="primario" onclick="abrirProdutoCred({},\'catalogo\')">+ Novo produto</button>'+
    linhaAcao('Importar lista de produtos','Arquivo de conferência de estoque (XML)',"abrirImportarCatalogo()"),
    function(){ catDesenhar(); });
}
function catDesenhar(){
  const el=document.getElementById('catLista'); if(!el) return;
  const q=credNorm(catBusca);
  const lista=catalogoCred.filter(function(p){ return !q || credNorm(p.nome).indexOf(q)>=0 || (p.codigo_barras||'').indexOf(q)>=0; });
  el.innerHTML=lista.length?lista.slice(0,200).map(function(p){
    return '<div class="item" style="margin-top:8px;cursor:pointer" onclick="abrirProdutoCred(catalogoCred.filter(function(x){return x.id===\''+p.id+'\'})[0],\'catalogo\')"><div style="flex:1;min-width:0">'+
      '<div style="font-size:14px;font-weight:600">'+escapeHtml(p.nome)+'</div>'+
      '<div style="font-size:11.5px;color:var(--muted)">'+escapeHtml(p.codigo_barras||'sem código de barras')+'</div></div>'+
      '<div class="val2">'+(p.preco?brl(p.preco):'')+'</div></div>';
  }).join(''):'<div class="vazio">'+(catalogoCred.length?'Nenhum produto encontrado.':'Nenhum produto cadastrado ainda.')+'</div>';
}
function abrirProdutoCred(p,retorno){
  if(!podeFazer('crediario')){ bloqueado('crediario'); return; }
  p=p||{}; fecharFolha();
  abrirFolha(p.id?'Editar produto':'Novo produto',
    '<label class="campo">Nome do produto</label><input id="pdNome" placeholder="Como aparece no PDV" value="'+escapeHtml(p.nome||'')+'"/>'+
    '<label class="campo">Código de barras</label>'+
    '<div style="display:flex;gap:8px"><input id="pdBarras" style="flex:1" inputmode="numeric" placeholder="8 a 14 números" value="'+escapeHtml(p.codigo_barras||'')+'"/>'+
      '<button class="btnS" style="padding:0 14px" onclick="abrirScannerProduto(function(c){document.getElementById(\'pdBarras\').value=c})">Ler código</button></div>'+
    '<label class="campo">Preço de venda (opcional)</label><input id="pdPreco" inputmode="numeric" placeholder="0,00" oninput="mascaraMoeda(this)" value="'+(p.preco?Number(p.preco).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):'')+'"/>'+
    '<button class="primario" id="pdBtn">Salvar produto</button>'+
    '<button class="btnS" style="width:100%;margin-top:8px" id="pdVoltar">Voltar</button>'+
    (p.id&&podeFazer('excluir')?'<button class="btnExcluir" onclick="desativarProdutoCred(\''+p.id+'\')">Remover do catálogo</button>':''),
    function(){
      document.getElementById('pdBtn').onclick=function(){ salvarProdutoCred(p.id,retorno); };
      document.getElementById('pdVoltar').onclick=function(){ voltarProduto(retorno); };
      document.getElementById(p.nome?'pdBarras':'pdNome').focus();
    });
}
function voltarProduto(retorno){ if(retorno==='compra') abrirCompraCred(compraCli,true); else abrirCatalogoCred(); }
async function salvarProdutoCred(id,retorno){
  const nome=document.getElementById('pdNome').value.trim().replace(/\s+/g,' ');
  const barras=document.getElementById('pdBarras').value.replace(/\D/g,'');
  const precoTxt=document.getElementById('pdPreco').value.trim();
  const preco=precoTxt?parseValor(precoTxt):null;
  if(nome.length<2){ alert('Informe o nome do produto.'); return; }
  if(barras && (barras.length<8||barras.length>14)){ alert('O código de barras deve ter de 8 a 14 números.'); return; }
  if(precoTxt && (isNaN(preco)||preco<0)){ alert('Preço inválido.'); return; }
  if(barras){
    const igual=catalogoCred.filter(function(x){ return x.codigo_barras===barras && x.id!==id; })[0];
    if(igual){ alert('Esse código de barras já está cadastrado em "'+igual.nome+'".'); return; }
    if(!gtinOk(barras) && !await confirmarCred('Código de barras estranho','O dígito verificador de <strong>'+barras+'</strong> não confere. Pode ser um código interno ou um erro de digitação.','Salvar mesmo assim')) return;
  }
  const b=document.getElementById('pdBtn'); b.textContent='Salvando…'; b.disabled=true;
  try{
    const corpo={nome:nome,codigo_barras:barras||null,preco:preco};
    let salvo;
    if(id){ const r=await api('catalogo_produtos?id=eq.'+id,{method:'PATCH',body:JSON.stringify(corpo)}); salvo=r&&r[0]; registrar('EDITOU','Produto crediário',nome,null); }
    else{ corpo.criado_por=credEmail(); const r=await api('catalogo_produtos',{method:'POST',body:JSON.stringify(corpo)}); salvo=r&&r[0]; registrar('CRIOU','Produto crediário',nome,null); }
    if(salvo){
      catalogoCred=catalogoCred.filter(function(x){ return x.id!==salvo.id; }).concat([salvo]).sort(function(a,b){ return credNorm(a.nome)<credNorm(b.nome)?-1:1; });
    }
    if(retorno==='compra'){ abrirCompraCred(compraCli,true); if(salvo&&!id) compraAdicionarProduto(salvo); }
    else abrirCatalogoCred();
  }catch(e){ b.textContent='Salvar produto'; b.disabled=false; alert(credErroAmigavel(e)); }
}
async function desativarProdutoCred(id){
  const p=catalogoCred.filter(function(x){ return x.id===id; })[0]; if(!p) return;
  if(!await confirmarCred('Remover do catálogo','<strong>'+escapeHtml(p.nome)+'</strong> deixa de aparecer na busca. As compras já registradas continuam com o nome dele.','Remover',true)) return;
  try{
    await api('catalogo_produtos?id=eq.'+id,{method:'PATCH',body:JSON.stringify({ativo:false})});
    registrar('EXCLUIU','Produto crediário',p.nome,null);
    catalogoCred=catalogoCred.filter(function(x){ return x.id!==id; });
    abrirCatalogoCred();
  }catch(e){ alert(credErroAmigavel(e)); }
}


// ---------- Importação do catálogo a partir do relatório de estoque (XML) ----------
let impLista=[], impResumo=null;
function abrirImportarCatalogo(){
  if(!podeFazer('crediario')){ bloqueado('crediario'); return; }
  fecharFolha(); impLista=[]; impResumo=null;
  abrirFolha('Importar lista de produtos',
    '<div class="dica" style="margin-top:0">Escolha o arquivo XML da conferência de estoque. O arquivo é lido neste aparelho. Produtos que já têm o mesmo código de barras são ignorados, e produtos sem código de barras não são importados.</div>'+
    '<input id="impArq" type="file" accept=".xml,.jrpxml,text/xml,application/xml" style="margin-top:10px"/>'+
    '<div id="impSaida"></div>'+
    '<button class="btnS" style="margin-top:12px;width:100%" onclick="abrirCatalogoCred()">Voltar</button>',
    function(){ document.getElementById('impArq').onchange=lerArquivoImportacao; });
}
function impNomeLimpo(n){
  return String(n||'').replace(/\s+/g,' ').trim()
    .replace(/\s+\S+\s+%[A-Za-z]+:[\d.,]*$/,'').replace(/\s*%[A-Za-z]+:[\d.,]*$/,'')
    .replace(/^-\s+/,'').trim();
}
function impPreco(t){
  const n=parseFloat(String(t||'').replace(/\./g,'').replace(',','.'));
  return isNaN(n)||n<0||n>=1e6?null:Math.round(n*100)/100;
}
function impExtrair(xml){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length) throw new Error('Arquivo XML inválido.');
  const textos=doc.getElementsByTagName('text'); const paginas=new Map();
  for(let i=0;i<textos.length;i++){
    const t=textos[i]; const re=t.getElementsByTagName('reportElement')[0]; const c=t.getElementsByTagName('textContent')[0];
    if(!re||!c) continue;
    const pg=t.parentNode; if(!paginas.has(pg)) paginas.set(pg,new Map());
    const y=parseInt(re.getAttribute('y'),10), x=parseInt(re.getAttribute('x'),10);
    const m=paginas.get(pg); if(!m.has(y)) m.set(y,{}); m.get(y)[x]=(c.textContent||'').trim();
  }
  let cols=null; const itens=[];
  paginas.forEach(function(linhas){
    Array.from(linhas.keys()).sort(function(a,b){return a-b;}).forEach(function(y){
      const l=linhas.get(y);
      if(!cols){
        const k={}; Object.keys(l).forEach(function(x){
          const v=credNorm(l[x]); if(v==='barras')k.barras=+x; else if(v==='produto')k.nome=+x; else if(v==='preco')k.preco=+x;
        });
        if(k.barras!=null&&k.nome!=null) cols=k; return;
      }
      const xs=Object.keys(l).map(Number).sort(function(a,b){return a-b;});
      if(!xs.length||!/^\d+$/.test(l[xs[0]]||'')) return;
      if(l[cols.nome]==null) return;
      itens.push({nome:impNomeLimpo(l[cols.nome]),barras:String(l[cols.barras]||'').replace(/\D/g,''),preco:cols.preco!=null?impPreco(l[cols.preco]):null});
    });
  });
  if(!cols) throw new Error('Não encontrei as colunas "Barras" e "Produto" neste arquivo.');
  return itens;
}
async function lerArquivoImportacao(ev){
  const f=ev.target.files[0]; const el=document.getElementById('impSaida'); if(!f) return;
  el.innerHTML='<div class="dica">Lendo arquivo…</div>';
  try{
    const itens=impExtrair(await f.text());
    const ja={}; catalogoCred.forEach(function(p){ if(p.codigo_barras) ja[p.codigo_barras]=1; });
    const vistos={}; let semCod=0, existentes=0, repetidos=0, invalidos=0; impLista=[];
    itens.forEach(function(i){
      let b=i.barras; if(b.length===14&&b.charAt(0)==='0') b=b.slice(1);
      if(!b){ semCod++; return; }
      if(b.length<8||b.length>14||i.nome.length<2){ invalidos++; return; }
      if(ja[b]){ existentes++; return; }
      if(vistos[b]){ repetidos++; return; }
      vistos[b]=1; impLista.push({nome:i.nome,codigo_barras:b,preco:i.preco});
    });
    impResumo={total:itens.length,semCod:semCod,existentes:existentes,repetidos:repetidos,invalidos:invalidos};
    el.innerHTML='<div class="item" style="margin-top:12px;display:block">'+
      '<div style="font-weight:600">'+impLista.length+' produtos novos para importar</div>'+
      '<div class="dica">Lidos no arquivo: '+itens.length+'<br>Já cadastrados (ignorados): '+existentes+'<br>Sem código de barras (ignorados): '+semCod+
      (repetidos?'<br>Repetidos no arquivo: '+repetidos:'')+(invalidos?'<br>Código inválido: '+invalidos:'')+'</div></div>'+
      (impLista.length?'<button class="primario" id="impBtn" onclick="confirmarImportacao()">Importar '+impLista.length+' produtos</button>':'');
  }catch(e){ el.innerHTML='<div class="aviso">'+escapeHtml(e.message||String(e))+'</div>'; }
}
async function confirmarImportacao(){
  const b=document.getElementById('impBtn'); b.disabled=true;
  const lote=200; let feitos=0;
  try{
    for(let i=0;i<impLista.length;i+=lote){
      const parte=impLista.slice(i,i+lote).map(function(p){ return {nome:p.nome,codigo_barras:p.codigo_barras,preco:p.preco,criado_por:credEmail()}; });
      b.textContent='Importando… '+feitos+' de '+impLista.length;
      await api('catalogo_produtos',{method:'POST',body:JSON.stringify(parte)});
      feitos+=parte.length;
    }
    registrar('CRIOU','Catálogo crediário','Importação de '+feitos+' produtos',null);
    catalogoCred=await credCarregarCatalogo();
    alert(feitos+' produtos importados.'); abrirCatalogoCred();
  }catch(e){
    catalogoCred=await credCarregarCatalogo().catch(function(){return catalogoCred;});
    b.disabled=false; b.textContent='Tentar novamente';
    alert('Importados '+feitos+' produtos antes do erro. '+credErroAmigavel(e)+'\nAbra a importação de novo para continuar de onde parou.');
  }
}


// Escolha rápida do cliente para registrar uma compra (usada pelo atalho "+")
let escCliBusca='';
function abrirEscolhaClienteCred(){
  if(!podeFazer('crediario')){ bloqueado('crediario'); return; }
  escCliBusca=''; fecharFolha();
  abrirFolha('Compra no crediário',
    '<div class="dica" style="margin-top:0">Escolha o cliente.</div>'+
    '<input id="ecBusca" placeholder="Buscar cliente" oninput="escCliBusca=this.value;escCliDesenhar()"/>'+
    '<div id="ecLista"></div>'+
    '<button class="btnS" style="margin-top:12px;width:100%" onclick="abrirFormCliente()">+ Novo cliente</button>',
    function(){ escCliDesenhar(); });
}
function escCliDesenhar(){
  const el=document.getElementById('ecLista'); if(!el) return;
  const q=credNorm(escCliBusca);
  const l=clientesCred.filter(function(c){ return !q||credNorm(c.nome).indexOf(q)>=0; }).slice(0,50);
  el.innerHTML=l.length?'<div class="grupoAcoes" style="margin-top:8px">'+l.map(function(c){
    return linhaAcao(escapeHtml(c.nome),'', "abrirCompraCred('"+c.id+"')");
  }).join('')+'</div>':'<div class="vazio">'+(clientesCred.length?'Nenhum cliente encontrado.':'Nenhum cliente cadastrado ainda.')+'</div>';
}
