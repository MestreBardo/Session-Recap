const ID = 'session-recap';
const CHANNEL = `module.${ID}`;
const emptyFrame = () => ({ title: 'Novo quadro', music: '', backgroundColor: '#211e2a', backgroundImage: '', elements: [] });
const emptyRecap = () => ({ frames: [emptyFrame()] });
let draft, frameIndex = 0, selection = -1, editor, presentation, audio;
const copy = value => foundry.utils.deepClone(value);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const frame = () => draft.frames[frameIndex];

Hooks.once('init', () => {
  game.settings.register(ID, 'recap', { scope: 'world', config: false, type: Object, default: emptyRecap() });
  game.settings.register(ID, 'presentation', { scope: 'world', config: false, type: Object, default: { active: false } });
  game.keybindings.register(ID, 'next', { name: 'Próximo passo do Session Recap', editable: [{key: 'ArrowRight'}], onDown: () => navigate(1), restricted: true });
  game.keybindings.register(ID, 'previous', { name: 'Passo anterior do Session Recap', editable: [{key: 'ArrowLeft'}], onDown: () => navigate(-1), restricted: true });
});

Hooks.on('renderSceneDirectory', (_app, element) => {
  if (!game.user.isGM) return;
  const root = element instanceof HTMLElement ? element : element?.[0];
  if (!root || root.querySelector('.sr-scenes-button')) return;
  const header = root.querySelector('.directory-header .action-buttons')
    ?? root.querySelector('.directory-header .header-actions')
    ?? root.querySelector('.directory-header')
    ?? root.querySelector('.header-actions');
  if (!header) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sr-scenes-button';
  button.innerHTML = '<i class="fa-solid fa-book-open" aria-hidden="true"></i> Session Recap';
  button.addEventListener('click', openEditor);
  header.append(button);
});

Hooks.once('ready', () => {
  game.socket.on(CHANNEL, message => {
    if (message?.type === 'state') showPresentation(message.state);
  });
  const state = game.settings.get(ID, 'presentation');
  if (state?.active) showPresentation(state);
  game.modules.get(ID).api = { open: openEditor };
});

function openEditor() {
  if (!game.user.isGM) return;
  draft = copy(game.settings.get(ID, 'recap'));
  if (!Array.isArray(draft.frames) || !draft.frames.length) draft = emptyRecap();
  frameIndex = 0; selection = -1;
  editor?.remove(); editor = document.createElement('section');
  editor.className = 'sr-editor'; document.body.append(editor); renderEditor();
}

function renderEditor() {
  const f = frame();
  editor.innerHTML = `<header><div class="sr-brand"><span class="sr-brand-icon">✦</span><div><strong>Session Recap</strong><small>ESTÚDIO DE HISTÓRIAS</small></div></div><button class="sr-close" data-action="close" title="Fechar">✕</button></header>
    <div class="sr-work"><aside><div class="sr-aside-title">SUA APRESENTAÇÃO</div><div class="sr-row"><strong>Quadros</strong><button data-action="add-frame" title="Adicionar quadro">+</button></div>
    ${draft.frames.map((x,i) => `<div class="sr-row"><button class="${i===frameIndex?'active':''}" data-frame="${i}">${escape(x.title || `Quadro ${i+1}`)}</button><button data-move-frame="${i}" data-direction="-1" title="Mover para cima">↑</button><button data-move-frame="${i}" data-direction="1" title="Mover para baixo">↓</button></div>`).join('')}
    <button data-action="delete-frame">Excluir quadro</button></aside>
    <main><div class="sr-section-label">CONFIGURAÇÕES DO QUADRO</div><div class="sr-settings"><label>Título <input data-field="title" value="${escape(f.title)}"></label><label>Música <input data-field="music" value="${escape(f.music)}" placeholder="Caminho ou URL do áudio"></label><label class="sr-color-field">Cor de fundo <input type="color" data-field="backgroundColor" value="${escape(validColor(f.backgroundColor))}"></label><label>Imagem de fundo <input data-field="backgroundImage" value="${escape(f.backgroundImage || '')}" placeholder="Caminho ou URL da imagem"></label></div>
    <div class="sr-toolbar"><div><button data-action="add-text">＋ Texto</button><button data-action="add-image">＋ Imagem</button></div><span>Arraste os elementos para compor a cena</span></div>
    <div class="sr-canvas">${f.elements.map((e,i) => elementMarkup(e,i,true)).join('')}${!f.elements.length ? '<div class="sr-empty"><span>✦</span><strong>Uma história começa aqui</strong><small>Adicione texto ou imagens para criar seu quadro.</small></div>' : ''}</div>
    <div class="sr-elements"><div class="sr-section-label">SEQUÊNCIA DA CENA</div><strong>Ordem de aparição</strong>${f.elements.map((e,i) => `<div class="sr-row"><button data-select="${i}">${i+1}. ${escape(e.type === 'text' ? e.content : e.src || 'Imagem')}</button><button data-move-element="${i}" data-direction="-1">↑</button><button data-move-element="${i}" data-direction="1">↓</button><button data-delete-element="${i}">✕</button></div>`).join('') || '<p class="sr-hint">Os elementos aparecerão aqui na ordem em que serão revelados.</p>'}</div>
    ${selection >= 0 && f.elements[selection] ? `<label>${f.elements[selection].type === 'text' ? 'Texto' : 'Caminho ou URL da imagem'} <input data-element-value value="${escape(f.elements[selection].type === 'text' ? f.elements[selection].content : f.elements[selection].src)}"></label>` : ''}
    </main></div><footer><button data-action="save">Salvar</button><button data-action="present">Salvar e apresentar</button><button data-action="stop">Encerrar apresentação</button></footer>`;
  editor.querySelectorAll('[data-frame]').forEach(b => b.onclick = () => { frameIndex = Number(b.dataset.frame); selection = -1; renderEditor(); });
  editor.querySelectorAll('[data-field]').forEach(input => input.onchange = () => { frame()[input.dataset.field] = input.value; renderEditor(); });
  editor.querySelectorAll('[data-move-frame]').forEach(b => b.onclick = () => { const from=Number(b.dataset.moveFrame), to=from+Number(b.dataset.direction); if(to<0||to>=draft.frames.length)return; [draft.frames[from],draft.frames[to]]=[draft.frames[to],draft.frames[from]]; if(frameIndex===from)frameIndex=to; else if(frameIndex===to)frameIndex=from; renderEditor(); });
  editor.querySelectorAll('[data-select]').forEach(b => b.onclick = () => { selection=Number(b.dataset.select); renderEditor(); });
  editor.querySelectorAll('[data-move-element]').forEach(b => b.onclick = () => { const from=Number(b.dataset.moveElement),to=from+Number(b.dataset.direction),list=frame().elements; if(to<0||to>=list.length)return; [list[from],list[to]]=[list[to],list[from]]; selection=to; renderEditor(); });
  editor.querySelectorAll('[data-delete-element]').forEach(b => b.onclick = () => { frame().elements.splice(Number(b.dataset.deleteElement),1); selection=-1; renderEditor(); });
  const input = editor.querySelector('[data-element-value]');
  if(input) input.onchange = () => { const e=frame().elements[selection]; e[e.type==='text'?'content':'src']=input.value; renderEditor(); };
  editor.querySelectorAll('[data-action]').forEach(b => b.onclick = async () => {
    switch(b.dataset.action) {
      case 'close': editor.remove(); editor=null; break;
      case 'add-frame': draft.frames.push(emptyFrame()); frameIndex=draft.frames.length-1; selection=-1; renderEditor(); break;
      case 'delete-frame': if(draft.frames.length===1) { ui.notifications.warn('É necessário manter ao menos um quadro.'); return; } draft.frames.splice(frameIndex,1); frameIndex=Math.min(frameIndex,draft.frames.length-1); selection=-1; renderEditor(); break;
      case 'add-text': frame().elements.push({type:'text',content:'Novo texto',x:10,y:10}); selection=frame().elements.length-1; renderEditor(); break;
      case 'add-image': frame().elements.push({type:'image',src:'',x:20,y:20}); selection=frame().elements.length-1; renderEditor(); break;
      case 'save': await save(); break;
      case 'present': await save(); await broadcast({active:true, recap:copy(draft), frame:0, step:0}); break;
      case 'stop': await broadcast({active:false}); break;
    }
  });
  const canvas=editor.querySelector('.sr-canvas');
  applyBackground(canvas, f);
  canvas.querySelectorAll('[data-item]').forEach(node => node.addEventListener('pointerdown', event => {
    event.preventDefault(); const index=Number(node.dataset.item), item=frame().elements[index], rect=canvas.getBoundingClientRect();
    const startX=event.clientX, startY=event.clientY, x=item.x, y=item.y; node.setPointerCapture(event.pointerId);
    node.onpointermove = e => { item.x=Math.max(0,Math.min(90,x+(e.clientX-startX)/rect.width*100)); item.y=Math.max(0,Math.min(90,y+(e.clientY-startY)/rect.height*100)); node.style.left=`${item.x}%`; node.style.top=`${item.y}%`; };
    node.onpointerup = () => { selection=index; renderEditor(); };
  }));
}
function validColor(value) { return /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#211e2a'; }
function applyBackground(target, f) {
  target.style.backgroundColor = validColor(f.backgroundColor);
  if (f.backgroundImage) target.style.backgroundImage = `url(${JSON.stringify(f.backgroundImage)})`;
}
function elementMarkup(e,i,editable=false) {
  const x=Math.max(0,Math.min(100,Number(e.x)||0)), y=Math.max(0,Math.min(100,Number(e.y)||0));
  const content=e.type==='image' ? (e.src ? `<img src="${escape(e.src)}" alt="">` : 'Imagem: selecione e informe o caminho') : escape(e.content);
  return `<div class="sr-item ${editable?'editable':''}" ${editable?`data-item="${i}"`:''} style="left:${x}%;top:${y}%">${content}</div>`;
}
async function save() { await game.settings.set(ID,'recap',copy(draft)); ui.notifications.info('Session Recap salvo.'); }
async function broadcast(state) { if(!game.user.isGM)return; await game.settings.set(ID,'presentation',state); game.socket.emit(CHANNEL,{type:'state',state}); showPresentation(state); }
async function navigate(direction) {
  if(!game.user.isGM || editor?.contains(document.activeElement) && ['INPUT','TEXTAREA'].includes(document.activeElement.tagName)) return false;
  const state=copy(game.settings.get(ID,'presentation')); if(!state.active || !state.recap?.frames?.length) return false;
  const frames=state.recap.frames; let {frame: index, step}=state;
  if(direction>0) { if(step<frames[index].elements.length) step++; else if(index<frames.length-1) {index++;step=0;} else return true; }
  else { if(step>0) step--; else if(index>0) {index--;step=frames[index].elements.length;} else return true; }
  broadcast({...state,frame:index,step}); return true;
}
function showPresentation(state) {
  if(!state?.active) { presentation?.remove(); presentation=null; stopAudio(); return; }
  const f=state.recap?.frames?.[state.frame]; if(!f)return;
  if(!presentation) { presentation=document.createElement('div'); presentation.className='sr-presentation'; document.body.append(presentation); }
  presentation.innerHTML=`<div class="sr-stage">${f.elements.slice(0,state.step).map((e,i)=>elementMarkup(e,i)).join('')}</div>${game.user.isGM?`<div class="sr-controls"><button data-prev>← Anterior</button><span>${escape(f.title)} · ${state.step}/${f.elements.length}</span><button data-next>Próximo →</button><button data-stop>Encerrar</button></div>`:''}`;
  applyBackground(presentation.querySelector('.sr-stage'), f);
  presentation.querySelector('[data-prev]')?.addEventListener('click',()=>navigate(-1));
  presentation.querySelector('[data-next]')?.addEventListener('click',()=>navigate(1));
  presentation.querySelector('[data-stop]')?.addEventListener('click',()=>broadcast({active:false}));
  if(presentation.dataset.music !== (f.music||'')) {
    stopAudio(); presentation.dataset.music=f.music||'';
    if(f.music) {
      audio=new Audio(f.music); audio.loop=true;
      const current=audio;
      current.play().catch(()=> {
        if (audio !== current || !presentation) return;
        const unlock=document.createElement('button'); unlock.className='sr-audio'; unlock.textContent='Ativar áudio';
        unlock.onclick=() => current.play().then(()=>unlock.remove()).catch(()=>ui.notifications.warn('Não foi possível reproduzir o áudio.'));
        presentation.append(unlock);
      });
    }
  }
}
function stopAudio() { if(audio) { audio.pause(); audio=null; } }
