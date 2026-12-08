const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = require('@whiskeysockets/baileys');
const express = require('express');
const fs = require('fs');
const pino = require('pino');
const QRCode = require('qrcode');
const app = express();
const PORT = process.env.PORT || 3000;
let ultimoCodigo = '';
let conectado = false;
let tentouCodigo = false;
let aReiniciar = false;
app.get('/', (req,res)=>res.send('Bot v3 online! <a href="/codigo">/codigo</a> | '+(conectado?'CONECTADO':'A ESPERA')));
app.get('/codigo', (req,res)=>{ if(conectado) return res.send('<h1>CONECTADO</h1>'); if(!ultimoCodigo) return res.send('<h1>A gerar... refresh em 10s</h1>'); res.send('<h1 style="font-size:50px">'+ultimoCodigo+'</h1>'); });
app.get('/reset', (req,res)=>{ try{ fs.rmSync('data/sessao',{recursive:true, force:true}); }catch(e){} ultimoCodigo=''; conectado=false; tentouCodigo=false; res.send('Sessao apagada!'); });
app.listen(PORT, ()=>console.log('Porta '+PORT));
const DATA_DIR = process.env.DATA_DIR || './data';
try{ if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive:true}); }catch(e){}
function ler(a,p){ let caminhos=[DATA_DIR+'/'+a, a]; for(let c of caminhos){ try{ if(fs.existsSync(c)) return JSON.parse(fs.readFileSync(c)); }catch(e){} } return p; }
function salvar(a,d){ try{ fs.writeFileSync(DATA_DIR+'/'+a, JSON.stringify(d,null,2)); }catch(e){} try{ fs.writeFileSync(a, JSON.stringify(d,null,2)); }catch(e){} }
let config = ler('config.json', {dono:'258858867544', numeroBot:'258846830323', grupoDeComandos:''});
let rentals = ler('rentals.json', {});
let protecao = ler('protecao.json', {});
let welcome = ler('welcome.json', {});
let detector = ler('detector.json', {});
let nanos = ler('nanos.json', {});
let compras = ler('compras.json', {});
let usados = ler('comprovativos.json', {});
let gruposPareamento = ler('grupos-pareamento.json', {});
let guarito = ler('guarito.json', {grupo:''});
let backupGrupo = ler('backup-grupo.json', {grupo:''});
let limites = ler('limites.json', {});
let avisos = ler('avisos.json', {});
function normalizar(n){ n=String(n||'').split(':')[0].split('@')[0].replace(/[^0-9]/g,''); if(!n) return ''; if(n.startsWith('84')||n.startsWith('85')||n.startsWith('86')||n.startsWith('87')) n='258'+n; if(!n.startsWith('258') || n.length!==12) return ''; return n; }
function pegarNumero(jidPn, jidLid){ let n=normalizar(jidPn); if(n) return n; return ''; }
function limparNome(nome){ if(!nome) return ''; return String(nome).replace(/\s*\(.*?\)/g,'').trim(); }
function temPlano(gid){ if(!rentals[gid]) return false; return new Date(rentals[gid].vence).getTime() > Date.now(); }
function diasRestantes(gid){ if(!rentals[gid]) return 0; return Math.ceil((new Date(rentals[gid].vence).getTime() - Date.now())/86400000); }
function hoje(){ return new Date().toISOString().slice(0,10); }
function extrairTipo(txt){ let m=txt.match(/\{([^}]+)\}/); if(m) return m[1].trim().toUpperCase(); let m2=txt.match(/\b(MB|GB|SALDO|MT|MZN)\b/i); if(m2){ let t=m2[1].toUpperCase(); if(t==='MT'||t==='MZN') return 'SALDO'; return t; } return null; }
function extrairValor(txt, tipoPadrao){ let m=txt.match(/(\d+(?:[.,]\d+)?)/); if(!m) return null; let valor=parseFloat(m[1].replace(',','.')); let tipoExplicito=txt.match(/(\d+(?:[.,]\d+)?)\s*(MB|GB|SALDO|MT|MZN)/i); let tipo=tipoPadrao||'SALDO'; if(tipoExplicito){ tipo=tipoExplicito[2].toUpperCase(); if(tipo==='MT'||tipo==='MZN'){ if(tipoPadrao==='MB'||tipoPadrao==='GB') tipo=tipoPadrao; else tipo='SALDO'; } } return {valor, tipo}; }
function extrairDestino(texto){ let m=texto.match(/(84|85|86|87)\d{7}/); if(!m) return null; return '258'+m[0]; }
function detectarOperadora(texto, low){ if(low.includes('mkesh')) return 'Mkesh'; if(low.includes('e-mola')||low.includes('emola')||low.includes('id da transacao')||/PP\d+\./.test(texto)) return 'e-Mola'; return 'M-Pesa'; }
function extrairChave(texto){ let m1=texto.match(/ID da transacao\s*([A-Z0-9\.\-]+)/i); if(m1) return m1[1].toUpperCase(); let m2=texto.match(/(?:Confirmado|Chave|ID|Ref|Transacao)[:\s]*([A-Z0-9]{6,20})/i); if(m2) return m2[1].toUpperCase(); let m3=texto.match(/\b(PP\d+[\.\-A-Z0-9]+)\b/); if(m3) return m3[1].toUpperCase(); let m4=texto.match(/\b([A-Z0-9]{8,15})\b/); if(m4) return m4[1].toUpperCase(); return 'N/A'; }
async function registrarCompra(jid, sock, alvoNum, alvoJid, textoValor, tipoGrupo, reagir, nomePessoa, remetenteAtual){
  if(!alvoNum) return null;
  if(!compras[jid].users) compras[jid].users={};
  if(!compras[jid].ordem) compras[jid].ordem=[];
  if(!compras[jid].historico) compras[jid].historico=[];
  const info=extrairValor(textoValor, tipoGrupo); if(!info) return null;
  if(!compras[jid].users[alvoNum]){ compras[jid].ordem.push(alvoNum); compras[jid].users[alvoNum]={total:0,qtd:0,ultimoDia:'',hojeQtd:0, ultimaCompra:0, nome: limparNome(nomePessoa)||alvoNum}; }
  let u=compras[jid].users[alvoNum];
  if(nomePessoa && alvoNum===remetenteAtual) u.nome=limparNome(nomePessoa);
  let agora=Date.now(); let diasSemComprar=0; if(u.ultimaCompra) diasSemComprar=Math.floor((agora-u.ultimaCompra)/86400000);
  let primeiraHoje=false; if(u.ultimoDia!==hoje()){ u.ultimoDia=hoje(); u.hojeQtd=0; primeiraHoje=true; }
  u.hojeQtd+=1; u.qtd+=1; u.total+=info.valor; u.ultimaCompra=agora;
  let dc=new Date(agora); let diaSemana=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'][dc.getDay()];
  compras[jid].historico.push({num:alvoNum, valor:info.valor, tipo:info.tipo, dia:diaSemana, data:dc.toISOString().slice(0,10), hora:dc.getHours(), ts:agora});
  if(compras[jid].historico.length>500) compras[jid].historico=compras[jid].historico.slice(-500);
  salvar('compras.json', compras);
  let ordenados=Object.entries(compras[jid].users).sort((a,b)=>b[1].total-a[1].total);
  let numeroComprador=ordenados.findIndex(([n])=>n===alvoNum)+1; let maior=ordenados.length?ordenados[0][1].total:0;
  let totalMostrar=u.total, maiorMostrar=maior, unidade=info.tipo;
  if(info.tipo==='MB'){ totalMostrar=(u.total/1024).toFixed(2); maiorMostrar=(maior/1024).toFixed(2); unidade='GB'; }
  let mostrarNome=limparNome(u.nome)||alvoNum;
  let msg='Obrigado @'+alvoNum+' por comprar *'+info.valor+' '+info.tipo+'*!\n👤 '+mostrarNome;
  if(primeiraHoje) msg+='\nVocê está fazendo a sua primeira compra do dia!';
  if(diasSemComprar>=1) msg+='\nHá '+diasSemComprar+' dias que você não comprava. Bom tê-lo(a) de volta!';
  msg+='\n\nVocê é o comprador nº '+numeroComprador+' do grupo, com um total acumulado de '+totalMostrar+unidade+'.';
  msg+='\nO maior comprador já acumulou '+maiorMostrar+unidade+'.';
  msg+='\nRumo ao topo para desbloquear bônus!';
  await sock.sendMessage(jid,{text:msg, mentions:[alvoJid]}); if(reagir) await reagir('✅'); return true;
}
async function gerarCodeParaNumero(numero, sock, jid){
  let pasta=DATA_DIR+'/sessao-temp-'+numero; try{ fs.rmSync(pasta,{recursive:true, force:true}); }catch(e){}
  const { state, saveCreds } = await useMultiFileAuthState(pasta);
  const tempSock = makeWASocket({ auth: state, logger: pino({level:'silent'}), browser: Browsers.macOS('Safari') });
  tempSock.ev.on('creds.update', saveCreds);
  setTimeout(async ()=>{ try{ const codigo=await tempSock.requestPairingCode(numero); await sock.sendMessage(jid,{text:'🔑 *CÓDIGO DE PAREAMENTO*\n\nNúmero: '+numero+'\nCódigo: *'+codigo+'*\n\nWhatsApp > Aparelhos conectados > Conectar com número > Cola\n\n⏰ Expira em 60s!'}); setTimeout(()=>{ try{ tempSock.end(); fs.rmSync(pasta,{recursive:true, force:true}); }catch(e){} }, 90000); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui gerar código para '+numero+'\n'+e.message}); try{ tempSock.end(); }catch(e){} } }, 3000);
}
async function gerarQR(sock, jid){
  let pasta=DATA_DIR+'/sessao-qr-'+Date.now();
  const { state, saveCreds } = await useMultiFileAuthState(pasta);
  const tempSock = makeWASocket({ auth: state, logger: pino({level:'silent'}), browser: Browsers.macOS('Safari') });
  tempSock.ev.on('creds.update', saveCreds);
  tempSock.ev.on('connection.update', async (u)=>{ if(u.qr){ try{ let buffer=await QRCode.toBuffer(u.qr); await sock.sendMessage(jid,{image:buffer, caption:'📷 *ESCANEIA O QR*\n\nWhatsApp > Aparelhos conectados > Conectar um aparelho > Escaneia\n\n⏰ Expira em 60s!'}); }catch(e){} } if(u.connection==='open'){ await sock.sendMessage(jid,{text:'✅ Conectado via QR!'}); setTimeout(()=>{ try{ tempSock.end(); fs.rmSync(pasta,{recursive:true, force:true}); }catch(e){} }, 5000); } });
  setTimeout(()=>{ try{ tempSock.end(); fs.rmSync(pasta,{recursive:true, force:true}); }catch(e){} }, 90000);
}
async function iniciar(){
try{
const { state, saveCreds } = await useMultiFileAuthState(DATA_DIR+'/sessao');
const sock = makeWASocket({ auth: state, logger: pino({level:'silent'}), printQRInTerminal:false, browser: Browsers.macOS('Safari'), syncFullHistory:false });
sock.ev.on('creds.update', saveCreds);
if(!state.creds.registered && !tentouCodigo){ tentouCodigo=true; setTimeout(async ()=>{ try{ ultimoCodigo=await sock.requestPairingCode(normalizar(config.numeroBot)); console.log('CODIGO: '+ultimoCodigo); }catch(e){ console.log(e.message); tentouCodigo=false; } }, 8000); }
sock.ev.on('connection.update', async (u)=>{ const { connection, lastDisconnect }=u; if(connection==='close'){ conectado=false; const code=lastDisconnect?.error?.output?.statusCode; if(code===DisconnectReason.loggedOut){ try{ fs.rmSync(DATA_DIR+'/sessao',{recursive:true, force:true}); }catch(e){} ultimoCodigo=''; tentouCodigo=false; setTimeout(()=>iniciar(),5000); return; } if(!aReiniciar){ aReiniciar=true; ultimoCodigo=''; tentouCodigo=false; setTimeout(()=>{ aReiniciar=false; iniciar(); },15000); } return; } if(connection==='open'){ console.log('Bot pronto!'); conectado=true; ultimoCodigo=''; aReiniciar=false; } });
sock.ev.on('group-participants.update', async (u)=>{ try{ const gid=u.id; for(const p of u.participants){ if(p.includes(sock.user.id.split(':')[0])){ if(gid.replace('@g.us','')===guarito.grupo){ try{ await sock.groupSettingUpdate(gid,'announcement'); }catch(e){} } try{ await sock.groupParticipantsUpdate(gid,[p],'promote'); }catch(e){} continue; } if(!temPlano(gid) && gid.replace('@g.us','')!==guarito.grupo) continue; if(u.action==='add'){ if(welcome[gid]?.on){ let nomeGrupo='este grupo'; try{ let mg=await sock.groupMetadata(gid); nomeGrupo=mg.subject; }catch(e){} let pn=u.participantsPn?u.participantsPn[0]:p; let numLimpo=pegarNumero(pn,p); let t=(welcome[gid].texto||'Bem-vindo @user!').replaceAll('{nome}','@'+numLimpo).replaceAll('{@user}','@'+numLimpo).replaceAll('@user','@'+numLimpo).replaceAll('{numero}',numLimpo).replaceAll('{grupo}',nomeGrupo); let fotoUrl=null; try{ fotoUrl=await sock.profilePictureUrl(p,'image'); }catch(e){} if(fotoUrl) await sock.sendMessage(gid,{image:{url:fotoUrl}, caption:t, mentions:[p]}); else await sock.sendMessage(gid,{text:t, mentions:[p]}); } } } }catch(e){} });
sock.ev.on('messages.upsert', async ({messages})=>{
const m=messages[0]; if(!m.message || m.key.fromMe) return;
const jid=m.key.remoteJid; const isGrupo=jid.endsWith('@g.us');
const texto=(m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || m.message.documentMessage?.caption || m.message.videoMessage?.caption || '').trim();
const remetenteJid=m.key.participantPn || m.key.participant || jid;
const remetente=pegarNumero(m.key.participantPn, m.key.participant);
const nomePessoa=m.pushName || remetente;
const isDono=remetente===config.dono || (remetente && remetente.endsWith(config.dono.slice(-9)));
const isCmdComandos=jid===config.grupoDeComandos+'@g.us';
const reagir=async(e)=>{ try{ await sock.sendMessage(jid,{react:{text:e,key:m.key}});}catch(e){} };
const eAdm=async()=>{ if(!isGrupo) return false; try{ const meta=await sock.groupMetadata(jid); const p=meta.participants.find(x=>pegarNumero(x.pn,x.id)===remetente); return p?.admin==='admin' || p?.admin==='superadmin' || isDono; }catch(e){ return isDono; } };
if(isGrupo && protecao[jid] && !texto.startsWith('.')){ const adm=await eAdm(); if(!adm){ if(protecao[jid].antilink && (texto.includes('http')||texto.includes('chat.whatsapp.com')||texto.includes('www.'))){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'🚫 *LINK PROIBIDO!*\n\n👤 @'+remetente+' foi removido por enviar link!\n📛 Motivo: Links não são permitidos neste grupo.', mentions:[remetenteJid]}); try{ await sock.groupParticipantsUpdate(jid,[remetenteJid],'remove'); }catch(e){} return; } if(protecao[jid].antifoto && !!m.message.imageMessage){ try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} await sock.sendMessage(jid,{text:'Fotos nao permitidas!'}); return; } } }
if(isGrupo && nanos[jid]?.on && !texto.startsWith('.')){ const achou=nanos[jid].lista.find(n=>{ const t=texto.toLowerCase(); const g=n.gatilho.toLowerCase(); if(n.tipo==='exato') return t===g; if(n.tipo==='inicio') return t.startsWith(g); if(n.tipo==='fim') return t.endsWith(g); return false; }); if(achou){ let r=achou.resposta.replace(/@user/g,'@'+remetente); await sock.sendMessage(jid,{text:r, mentions:[remetenteJid]}); return; } }
if(isGrupo && detector[jid] && !texto.startsWith('.')){
  const low=texto.toLowerCase(); const temMidia=!!m.message.imageMessage || !!m.message.documentMessage || !!m.message.videoMessage;
  const ePagamento=temMidia || low.includes('m-pesa')||low.includes('mpesa')||low.includes('e-mola')||low.includes('emola')||low.includes('mkesh')||low.includes('confirmado')||low.includes('transferiste');
  if(ePagamento){
    let tipoPag=detectarOperadora(texto,low); let chave=extrairChave(texto); let valorM=texto.match(/(\d+(?:[.,]\d+)?)\s*(?:MT|MZN|Meticais)/i); let valor=valorM?valorM[1]+' MT':'N/A'; let destinoNum=extrairDestino(texto); let destino=destinoNum?destinoNum:'Não identificado'; let hora=new Date().toLocaleTimeString('pt-MZ',{hour:'2-digit',minute:'2-digit'});
    if(chave!=='N/A' && usados[chave]){ await sock.sendMessage(jid,{text:'❌ *Comprovativo já utilizado!*\n🔑 Chave: '+chave+'\n👤 Primeiro uso: @'+usados[chave].user, mentions:[usados[chave].userJid]}); if(guarito.grupo){ try{ await sock.sendMessage(guarito.grupo+'@g.us',{text:'❌ *TENTATIVA REPETIR!*\n🔑 '+chave+'\n👤 Tentou: @'+remetente, mentions:[remetenteJid]}); }catch(e){} } return; }
    if(chave!=='N/A'){ usados[chave]={user:remetente, userJid:remetenteJid, grupo:jid.replace('@g.us',''), hora:hora, data:hoje(), valor:valor, destino:destino}; salvar('comprovativos.json', usados); if(guarito.grupo){ try{ await sock.sendMessage(guarito.grupo+'@g.us',{text:'🧾 *COMPROVATIVO NOVO*\n👤 @'+remetente+'\n👥 Grupo: '+jid.replace('@g.us','')+'\n🔑 '+chave+'\n💵 '+valor+'\n🏦 '+destino+'\n🕒 '+hora, mentions:[remetenteJid]}); }catch(e){} } }
    await sock.sendMessage(jid,{text:'🧾 *Comprovativo detectado* ('+tipoPag+')\n🔑 Chave: '+chave+'\n🏦 Destino: '+destino+'\n💵 Valor: '+valor+'\n🕒 Hoje às '+hora});
  } return;
}
if(!texto.startsWith('.')) return;
const partes=texto.slice(1).split(' '); const cmd=partes[0].toLowerCase(); const argsTexto=partes.slice(1).join(' '); const args=partes.slice(1);
if(isGrupo && !isCmdComandos && !temPlano(jid) && jid.replace('@g.us','')!==guarito.grupo && !gruposPareamento[jid] && jid.replace('@g.us','')!==backupGrupo.grupo){ if(!['me','id','dono','grupodecomandos','qr','code','ping','menu','pareamento','guarito','backup'].includes(cmd)){ await sock.sendMessage(jid,{text:'Sem plano ativo! Fala com o dono: '+config.dono}); return; } }
const ctx=m.message.extendedTextMessage?.contextInfo || m.message.imageMessage?.contextInfo || m.message.videoMessage?.contextInfo || {};
const citadoJid=ctx.participantPn || ctx.participant; const citadoNum=citadoJid?pegarNumero(ctx.participantPn, ctx.participant):null;
const mencionado=ctx.mentionedJid?.[0]; const mencionadoNum=mencionado?pegarNumero(mencionado, mencionado):null;
const alvoNum=citadoNum || mencionadoNum || normalizar(args[0]||'');
const alvoJid=citadoJid || mencionado || (alvoNum?alvoNum+'@s.whatsapp.net':null);
if(cmd==='qr'){ if(isGrupo && !gruposPareamento[jid] && !isDono){ await sock.sendMessage(jid,{text:'❌ Este grupo não está autorizado! Dono manda: .pareamento on'}); return; } if(!limites[remetente]) limites[remetente]={dia:hoje(), qr:0, code:0}; if(limites[remetente].dia!==hoje()) limites[remetente]={dia:hoje(), qr:0, code:0}; if(limites[remetente].qr>=3 && !isDono){ await sock.sendMessage(jid,{text:'❌ Já usaste os teus 3 QR de hoje! Volta amanhã.'}); return; } limites[remetente].qr+=1; salvar('limites.json', limites); await sock.sendMessage(jid,{text:'⏳ A gerar teu QR... espera 5s ('+(limites[remetente].qr)+'/3 hoje)'}); gerarQR(sock,jid); return; }
if(cmd==='code'){ if(isGrupo && !gruposPareamento[jid] && !isDono){ await sock.sendMessage(jid,{text:'❌ Este grupo não está autorizado! Dono manda: .pareamento on'}); return; } if(!limites[remetente]) limites[remetente]={dia:hoje(), qr:0, code:0}; if(limites[remetente].dia!==hoje()) limites[remetente]={dia:hoje(), qr:0, code:0}; if(limites[remetente].code>=3 && !isDono){ await sock.sendMessage(jid,{text:'❌ Já usaste os teus 3 códigos de hoje! Volta amanhã.'}); return; } limites[remetente].code+=1; salvar('limites.json', limites); let num=(args[0]||'').replace(/[^0-9]/g,''); if(num.startsWith('84')||num.startsWith('85')||num.startsWith('86')||num.startsWith('87')) num='258'+num; if(!num || num.length<12){ await sock.sendMessage(jid,{text:'Usa: .code 847777777'}); return; } await sock.sendMessage(jid,{text:'⏳ A gerar código para '+num+'... ('+limites[remetente].code+'/3 hoje)'}); gerarCodeParaNumero(num,sock,jid); return; }
if(cmd==='ping'){ await sock.sendMessage(jid,{text:'✅ Bot online!'}); return; }
if(cmd==='pareamento'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o DONO!'}); return; } if(!isGrupo) return; const a=argsTexto.toLowerCase(); if(a.includes('on')){ gruposPareamento[jid]=true; salvar('grupos-pareamento.json',gruposPareamento); await sock.sendMessage(jid,{text:'✅ Pareamento LIGADO! Agora aqui pode usar .qr e .code'}); return; } if(a.includes('off')){ gruposPareamento[jid]=false; salvar('grupos-pareamento.json',gruposPareamento); await sock.sendMessage(jid,{text:'❌ Pareamento DESLIGADO!'}); return; } await sock.sendMessage(jid,{text:'Usa: .pareamento on / off'}); return; }
if(cmd==='guarito'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o DONO PRINCIPAL!'}); return; } if(!isGrupo) return; guarito.grupo=jid.replace('@g.us',''); salvar('guarito.json',guarito); try{ await sock.groupSettingUpdate(jid,'announcement'); }catch(e){} await sock.sendMessage(jid,{text:'✅ *GRUPO GUARITO GRÁTIS ATIVADO!*\n🔒 Grupo fechado para sempre\n📍 Centro de comprovativos.'}); return; }
if(cmd==='backup'){ if(!isDono){ await sock.sendMessage(jid,{text:'❌ Só o DONO!'}); return; } if(isGrupo && argsTexto.toLowerCase().includes('aqui')){ backupGrupo.grupo=jid.replace('@g.us',''); salvar('backup-grupo.json',backupGrupo); await sock.sendMessage(jid,{text:'✅ Grupo de Backup definido! Aqui vou mandar o backup.'}); return; } if(!backupGrupo.grupo){ await sock.sendMessage(jid,{text:'Primeiro vai no grupo Backup e manda: .backup aqui'}); return; } try{ let textoBackup='📦 *BACKUP - '+new Date().toLocaleDateString('pt-MZ')+'*\n\n• Compras: '+Object.keys(compras).length+' grupos\n• Comprovativos: '+Object.keys(usados).length+'\n• Aluguéis ativos: '+Object.keys(rentals).filter(g=>diasRestantes(g)>0).length; await sock.sendMessage(backupGrupo.grupo+'@g.us',{text:textoBackup}); for(let f of ['compras.json','comprovativos.json','rentals.json','config.json']){ try{ let conteudo=fs.readFileSync(DATA_DIR+'/'+f); await sock.sendMessage(backupGrupo.grupo+'@g.us',{document:conteudo, fileName:f, mimetype:'application/json', caption:'Backup '+f}); }catch(e){} } await sock.sendMessage(jid,{text:'✅ Backup enviado para o grupo Backup!'}); }catch(e){ await sock.sendMessage(jid,{text:'❌ Não consegui enviar backup.'}); } return; }
if(cmd==='entra'){ if(!isDono){ await sock.sendMessage(jid,{text:'So dono'}); return; } try{ let link=argsTexto.trim(); let codigo=link; if(link.includes('chat.whatsapp.com/')) codigo=link.split('chat.whatsapp.com/')[1]; codigo=codigo.split('?')[0].split('/')[0].split(' ')[0].trim(); const gid=await sock.groupAcceptInvite(codigo); await sock.sendMessage(jid,{text:'Entrei! ID: '+gid.replace('@g.us','')}); }catch(e){ await sock.sendMessage(jid,{text:'Link invalido ou ja estou no grupo.'}); } return; }
if(cmd==='botadm'){ if(!isGrupo) return; try{ const botJid=sock.user.id.split(':')[0]+'@s.whatsapp.net'; try{ await sock.groupParticipantsUpdate(jid,[botJid],'promote'); }catch(e){} const meta=await sock.groupMetadata(jid); const me=meta.participants.find(x=>pegarNumero(x.pn,x.id)===pegarNumero(sock.user.id,sock.user.id)); if(me?.admin==='admin'||me?.admin==='superadmin') await sock.sendMessage(jid,{text:'✅ Bot É ADM!'}); else await sock.sendMessage(jid,{text:'❌ Bot NÃO é ADM!'}); }catch(e){ await sock.sendMessage(jid,{text:'Não consegui ver.'}); } return; }
if(cmd==='apagar'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'So ADM'}); return; } if(!ctx.stanzaId){ await sock.sendMessage(jid,{text:'Responde à mensagem com .apagar'}); return; } try{ await sock.sendMessage(jid,{delete:{remoteJid:jid, fromMe:false, id:ctx.stanzaId, participant:citadoJid}}); try{ await sock.sendMessage(jid,{delete:m.key}); }catch(e){} }catch(e){ await sock.sendMessage(jid,{text:'Não consegui apagar. Bot é ADM?'}); } return; }
if(cmd==='aviso'||cmd==='warn'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; if(!alvoNum){ await sock.sendMessage(jid,{text:'Responde com .aviso'}); return; } if(!avisos[jid]) avisos[jid]={}; if(!avisos[jid][alvoNum]) avisos[jid][alvoNum]=0; avisos[jid][alvoNum]+=1; salvar('avisos.json', avisos); let qtd=avisos[jid][alvoNum]; if(qtd>=3){ await sock.sendMessage(jid,{text:'🚫 @'+alvoNum+' levou 3 avisos e foi BANIDO!', mentions:[alvoJid]}); try{ await sock.groupParticipantsUpdate(jid,[alvoJid],'remove'); }catch(e){} avisos[jid][alvoNum]=0; salvar('avisos.json', avisos); } else { await sock.sendMessage(jid,{text:'⚠️ *AVISO '+qtd+'/3*\n👤 @'+alvoNum+' levou aviso!\nMotivo: '+(argsTexto.replace(/@\S+/,'').trim()||'Quebrou regras')+'\nNo 3º és banido!', mentions:[alvoJid]}); } return; }
if(cmd==='avisos'){ if(!isGrupo) return; if(!alvoNum){ await sock.sendMessage(jid,{text:'Responde com .avisos'}); return; } let qtd=avisos[jid]?.[alvoNum]||0; await sock.sendMessage(jid,{text:'⚠️ @'+alvoNum+' tem '+qtd+'/3 avisos', mentions:[alvoJid]}); return; }
if(cmd==='tiraraviso'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; if(!alvoNum) return; if(!avisos[jid]) avisos[jid]={}; avisos[jid][alvoNum]=0; salvar('avisos.json', avisos); await sock.sendMessage(jid,{text:'✅ Avisos de @'+alvoNum+' zerados!', mentions:[alvoJid]}); return; }
if(cmd==='relatorio'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; let hist=compras[jid]?.historico||[]; let mesAtual=new Date().toISOString().slice(0,7); let histMes=hist.filter(h=>h.data && h.data.startsWith(mesAtual)); if(histMes.length===0){ await sock.sendMessage(jid,{text:'📊 Nenhuma venda este mês!'}); return; } let totalMes=histMes.reduce((s,h)=>s+h.valor,0); let porCliente={}; histMes.forEach(h=>{ porCliente[h.num]=(porCliente[h.num]||0)+h.valor; }); let topCliente=Object.entries(porCliente).sort((a,b)=>b[1]-a[1])[0]; let porDia={}; histMes.forEach(h=>{ porDia[h.dia]=(porDia[h.dia]||0)+1; }); let melhorDia=Object.entries(porDia).sort((a,b)=>b[1]-a[1])[0]; let tipo=compras[jid]?.tipo||'SALDO'; let unidade=tipo; let totalMostrar=totalMes; if(tipo==='MB'){ totalMostrar=(totalMes/1024).toFixed(2); unidade='GB'; } await sock.sendMessage(jid,{text:'📊 *RELATÓRIO DO MÊS*\n\n🛒 Total vendas: '+histMes.length+'\n💰 Total: '+totalMostrar+' '+unidade+'\n👑 Melhor cliente: @'+topCliente[0]+' - '+topCliente[1]+' '+tipo+'\n🔥 Melhor dia: '+melhorDia[0]+' - '+melhorDia[1]+' vendas\n📅 Mês: '+mesAtual, mentions:[topCliente[0]+'@s.whatsapp.net']}); return; }
if(cmd==='compras'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; if(!compras[jid]) compras[jid]={on:false, tipo:'SALDO', users:{}, ordem:[], historico:[]}; const a=argsTexto.toLowerCase(); if(a.includes('on')){ let tipo=extrairTipo(argsTexto)||compras[jid].tipo||'SALDO'; compras[jid].on=true; compras[jid].tipo=tipo; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'Compras LIGADO! Tipo: '+tipo}); return; } if(a.includes('off')){ compras[jid].on=false; salvar('compras.json',compras); await sock.sendMessage(jid,{text:'Compras DESLIGADO!'}); return; } await sock.sendMessage(jid,{text:'Compras: '+(compras[jid].on?'ON':'OFF')+' Tipo: '+compras[jid].tipo}); return; }
if(cmd==='compra'){ if(!isGrupo) return; if(!compras[jid]?.on) return; let ok=await registrarCompra(jid,sock,citadoNum||remetente,citadoJid||remetenteJid,argsTexto,compras[jid].tipo,reagir,nomePessoa,remetente); if(!ok) await sock.sendMessage(jid,{text:'Usa: .compra 512mb'}); return; }
if(cmd==='venda'){ if(!isGrupo) return; if(!compras[jid]?.on) return; const adm=await eAdm(); if(!adm) return; let ok=await registrarCompra(jid,sock,citadoNum||mencionadoNum||remetente,citadoJid||mencionado||remetenteJid,argsTexto.replace(/@\S+/,'').trim(),compras[jid].tipo,reagir,nomePessoa,remetente); if(!ok) await sock.sendMessage(jid,{text:'Usa: .venda 512mb'}); return; }
if(cmd==='ranking'||cmd==='top'){ if(!isGrupo) return; let lista=Object.entries(compras[jid]?.users||{}).sort((a,b)=>b[1].total-a[1].total).slice(0,10); if(lista.length===0){ await sock.sendMessage(jid,{text:'Nenhuma compra ainda!'}); return; } let t='TOP COMPRADORES - '+compras[jid].tipo+'\n\n'; lista.forEach(([num,d],i)=>{ t+=(i+1)+'. @'+num+' - '+d.total+' '+compras[jid].tipo+' ('+d.qtd+' compras)\n'; }); await sock.sendMessage(jid,{text:t, mentions:lista.map(([n])=>n+'@s.whatsapp.net')}); return; }
if(cmd==='p'||cmd==='meusaldo'||cmd==='saldo'){ if(!isGrupo) return; let u=compras[jid]?.users?.[remetente]; if(!u){ await sock.sendMessage(jid,{text:'Ainda nao compraste nada!'}); return; } if(u.nome!==limparNome(nomePessoa)){ u.nome=limparNome(nomePessoa); salvar('compras.json',compras); } let ordenados=Object.entries(compras[jid].users).sort((a,b)=>b[1].total-a[1].total); let pos=ordenados.findIndex(([n])=>n===remetente)+1; let totalMostrar=u.total, unidade=compras[jid].tipo; if(compras[jid].tipo==='MB'){ totalMostrar=(u.total/1024).toFixed(2); unidade='GB'; } await sock.sendMessage(jid,{text:'📊 *TUA POSIÇÃO*\n\n👤 '+limparNome(u.nome)+'\n🏆 Posição: nº '+pos+' de '+ordenados.length+'\n💰 Total: '+totalMostrar+' '+unidade+'\n🛒 Compras: '+u.qtd+'\n📅 Hoje: '+u.hojeQtd}); return; }
if(cmd==='pp'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm){ await sock.sendMessage(jid,{text:'So ADM'}); return; } if(!alvoNum){ await sock.sendMessage(jid,{text:'Responde com .pp'}); return; } let u=compras[jid]?.users?.[alvoNum]; if(!u){ await sock.sendMessage(jid,{text:'Esse cliente ainda não comprou!'}); return; } let ordenados=Object.entries(compras[jid].users).sort((a,b)=>b[1].total-a[1].total); let pos=ordenados.findIndex(([n])=>n===alvoNum)+1; let totalMostrar=u.total, unidade=compras[jid].tipo; if(compras[jid].tipo==='MB'){ totalMostrar=(u.total/1024).toFixed(2); unidade='GB'; } await sock.sendMessage(jid,{text:'📊 *SALDO DO CLIENTE*\n\n👤 '+limparNome(u.nome)+'\n📱 '+alvoNum+'\n🏆 Posição: nº '+pos+'\n💰 Total: '+totalMostrar+' '+unidade+'\n🛒 Compras: '+u.qtd+'\n📅 Hoje: '+u.hojeQtd, mentions:[alvoJid]}); return; }
if(cmd==='picos'){ if(!isGrupo) return; const adm=await eAdm(); if(!adm) return; let hist=compras[jid]?.historico||[]; if(hist.length===0){ await sock.sendMessage(jid,{text:'Ainda não há histórico!'}); return; } let porDia={}; hist.forEach(h=>{ porDia[h.dia]=(porDia[h.dia]||0)+1; }); let diasOrd=Object.entries(porDia).sort((a,b)=>b[1]-a[1]); let porHora={}; for(let i=0;i<24;i++) porHora[i]=0; hist.forEach(h=>{ porHora[h.hora]=(porHora[h.hora]||0)+1; }); let horasOrd=Object.entries(porHora).sort((a,b)=>b[1]-a[1]); let horasMortas=Object.entries(porHora).filter(([h,q])=>q===0).map(([h])=>h+'h').join(', '); let msgPicos='📈 *PICOS DE VENDAS*\n\n📊 Total: '+hist.length+'\n\n🔥 DIA MAIS VENDAS\n'+diasOrd[0][0]+' - '+diasOrd[0][1]+'\n\n📉 DIA MENOS VENDAS\n'+diasOrd[diasOrd.length-1][0]+' - '+diasOrd[diasOrd.length-1][1]+'\n\n⏰ HORA MAIS VENDAS\n'+horasOrd[0][0]+'h - '+horasOrd[0][1]+'\n\n💀 HORAS MORTAS\n'+(horasMortas||'Nenhuma!')+'\n\n📅 TODOS OS DIAS\n
