const fs=require('fs'),vm=require('vm'),assert=require('assert')
const ctx={Logger:{log(){}},Utilities:{},SpreadsheetApp:{},PropertiesService:{},UrlFetchApp:{}};vm.createContext(ctx)
vm.runInContext(fs.readFileSync(require('path').join(__dirname,'../../infra/leads-sync/leads-sync.gs'),'utf8'),ctx)
const leads=[{ID:'L661',Empresa:'Pizza Brew',WhatsApp:'',Telefone:'',Instagram:'@pizzabrew','Contato (pessoa)':''},{ID:'L662',Empresa:'Brunas Açaí',WhatsApp:'',Telefone:'',Instagram:'@brunas'}]
const cs=[{auditoriaPedida:1,negocio:'Pizza Brew',usuario:'pizzabrew',tel:''},
 {auditoriaPedida:1,negocio:'Padaria Nova Arujá',nome:'Ana',usuario:'padarianova',tel:'11 98888-7777',lead:{ramo:'Padaria',cidade:'Arujá',uf:'SP',pais:'Brasil'}},
 {auditoriaPedida:0,negocio:'Sem pedido',usuario:'x',tel:'11 97777-1111'}]
const r=ctx.linhasNovasDoApp_(leads,cs,'2026-12-30')
assert.strictEqual(r.length,1);assert.strictEqual(r[0].ID,'L663');assert.strictEqual(r[0].Empresa,'Padaria Nova Arujá');assert.strictEqual(r[0].Status,'Interessado');assert.strictEqual(r[0].Cidade,'Arujá')
console.log('ok: lead do app com auditoria pedida ganha linha L663, o que já está na planilha não duplica')
