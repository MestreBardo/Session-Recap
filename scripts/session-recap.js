const ID = 'session-recap';
const CHANNEL = `module.${ID}`;
const emptyFrame = () => ({ title: 'Novo quadro', music: '', backgroundColor: '#211e2a', backgroundImage: '', elements: [] });
const emptyRecap = () => ({ frames: [emptyFrame()] });
const emptyLibrary = () => ({ initialized: false, recaps: [] });
let draft, currentRecapId, frameIndex = 0, selection = -1, panel = 'list', editor, presentation;
let previousPresentation = null;
let previousPresentationSignature = null;
const audioTracks = { general: null, frame: null };
let localVolume = 1;
const copy = value => foundry.utils.deepClone(value);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const frame = () => draft.frames[frameIndex];
const FONT_OPTIONS = {
  sans: {label: 'Sem serifa', css: 'Arial, sans-serif'},
  serif: {label: 'Com serifa', css: 'Georgia, serif'},
  classic: {label: 'Clássica', css: 'Times, serif'},
  mono: {label: 'Máquina de escrever', css: 'Courier, monospace'},
  fantasy: {label: 'Fantasia', css: 'Palatino, serif'}
};
const fontKey = item => Object.hasOwn(FONT_OPTIONS, item.fontFamily) ? item.fontFamily : 'sans';
const fontSize = item => Number.isFinite(item.fontSize) && item.fontSize >= 8 && item.fontSize <= 160 ? item.fontSize : 32;
const textColor = item => /^#[0-9a-f]{6}$/i.test(item.textColor || '') ? item.textColor : (item.type === 'speech' ? '#25202a' : '#ffffff');
const itemLabel = e => e.type === 'text' ? (e.content || 'Texto') : ({image:'Imagem',circle:'Círculo',rectangle:'Retângulo',speech:'Balão de fala'}[e.type] || 'Elemento');
function createItem(type, x, y, step) {
  const base = {type, x, y, step};
  if (type === 'text') return {...base, content: 'Novo texto'};
  if (type === 'image') return {...base, src: ''};
  if (type === 'circle') return {...base, color:'#d6b98d', width:18, height:32};
  if (type === 'rectangle') return {...base, color:'#d6b98d', width:25, height:20};
  if (type === 'speech') return {...base, color:'#fff9ef', content:'Escreva aqui', width:25, height:20};
  return null;
}
function resizedDimension(original, delta, canvasSize, offset) {
  return Math.max(3, Math.min(Math.max(3, 100 - (Number(offset) || 0)), original + delta / canvasSize * 100));
}
const itemStep = (element, index) => Number.isInteger(element.step) && element.step >= 0 ? element.step : index + 1;
const frameSteps = f => [...new Set([0, ...f.elements.map(itemStep)])].sort((a, b) => a - b);
function nextPosition(frames, index, step, direction) {
  const steps = frameSteps(frames[index]);
  if (direction > 0) {
    const next = steps.find(value => value > step);
    if (next !== undefined) return { frame: index, step: next };
    return index + 1 < frames.length ? { frame: index + 1, step: 0 } : null;
  }
  const previous = steps.filter(value => value < step).pop();
  if (previous !== undefined) return { frame: index, step: previous };
  if (index === 0) return null;
  const priorSteps = frameSteps(frames[index - 1]);
  return { frame: index - 1, step: priorSteps[priorSteps.length - 1] };
}

Hooks.once('init', () => {
  game.settings.register(ID, 'recap', { scope: 'world', config: false, type: Object, default: emptyRecap() });
  game.settings.register(ID, 'library', { scope: 'world', config: false, type: Object, default: emptyLibrary() });
  game.settings.register(ID, 'localVolume', { scope: 'client', config: false, type: Number, default: 1 });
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
  document.addEventListener('keydown', event => {
    if (!game.user.isGM || !presentation || event.key !== 'Escape' || event.repeat) return;
    event.preventDefault();
    event.stopPropagation();
    broadcast({active:false}).catch(() => ui.notifications.error('Não foi possível encerrar a apresentação.'));
  }, true);
  localVolume = clampVolume(game.settings.get(ID, 'localVolume'));
  const state = game.settings.get(ID, 'presentation');
  if (state?.active) showPresentation(state);
  game.modules.get(ID).api = { open: openEditor };
});

async function loadLibrary() {
  const stored = copy(game.settings.get(ID, 'library'));
  if (stored.initialized) return stored;
  // Keep the original setting intact as a backup and import it once.
  const legacy = copy(game.settings.get(ID, 'recap'));
  const existing = legacy && Array.isArray(legacy.frames) && legacy.frames.length ? legacy : emptyRecap();
  const library = { initialized: true, recaps: [{...existing, id: foundry.utils.randomID(), name: 'Meu primeiro recap'}] };
  await game.settings.set(ID, 'library', library);
  return library;
}
async function openEditor() {
  if (!game.user.isGM) return;
  if (editor) { ui.notifications.info('O Session Recap já está aberto.'); return; }
  try {
    const library = await loadLibrary();
    editor = document.createElement('section'); editor.className = 'sr-editor'; document.body.append(editor);
    renderLibrary(library);
  } catch (error) {
    console.error('Session Recap | Não foi possível abrir a biblioteca', error);
    ui.notifications.error('Não foi possível abrir os recaps.');
  }
}
function renderLibrary(library) {
  currentRecapId = null; draft = null;
  editor.innerHTML = `<header><div class="sr-brand"><span class="sr-brand-icon">✦</span><div><strong>Session Recap</strong><small>ESTÚDIO DE HISTÓRIAS</small></div></div><button class="sr-close" data-library-close title="Fechar">✕</button></header><div class="sr-library"><div class="sr-section-label">SUA BIBLIOTECA</div><div class="sr-library-heading"><div><h1>Seus recaps</h1><p>Crie uma apresentação para cada sessão ou história.</p></div><button data-library-create>＋ Novo recap</button></div><div class="sr-library-grid">${library.recaps.map(recap => `<article class="sr-library-card"><button class="sr-library-open" data-recap-open="${escape(recap.id)}"><span class="sr-card-preview">✦</span><strong>${escape(recap.name || 'Recap sem nome')}</strong><small>${Array.isArray(recap.frames) ? recap.frames.length : 0} quadro(s)</small></button><button class="sr-library-delete" data-recap-delete="${escape(recap.id)}" title="Excluir recap" aria-label="Excluir ${escape(recap.name || 'recap')}">✕</button></article>`).join('')}<button class="sr-new-card" data-library-create><span>＋</span>Novo recap</button></div></div>`;
  editor.querySelector('[data-library-close]').onclick = () => { editor.remove(); editor = null; };
  editor.querySelectorAll('[data-library-create]').forEach(button => button.onclick = async () => {
    const fresh = copy(game.settings.get(ID, 'library'));
    const recap = {...emptyRecap(), id:foundry.utils.randomID(), name:'Novo recap'};
    fresh.recaps.push(recap);
    await game.settings.set(ID, 'library', fresh);
    selectRecap(recap);
  });
  editor.querySelectorAll('[data-recap-open]').forEach(button => button.onclick = () => {
    const current=game.settings.get(ID, 'library').recaps.find(entry => entry.id === button.dataset.recapOpen);
    if (!current) { ui.notifications.warn('Este recap não está mais disponível.'); return; }
    selectRecap(current);
  });
  editor.querySelectorAll('[data-recap-delete]').forEach(button => button.onclick = async () => {
    const fresh=copy(game.settings.get(ID, 'library'));
    const entry=fresh.recaps.find(recap => recap.id === button.dataset.recapDelete);
    if (!entry || !window.confirm(`Excluir o recap "${entry.name || 'Sem nome'}" e todos os seus quadros?`)) return;
    fresh.recaps=fresh.recaps.filter(recap => recap.id !== entry.id);
    await game.settings.set(ID, 'library', fresh);
    renderLibrary(fresh);
  });
}
function selectRecap(recap) {
  draft = copy(recap); currentRecapId = recap.id;
  if (!Array.isArray(draft.frames) || !draft.frames.length) draft.frames = [emptyFrame()];
  for (const f of draft.frames) f.elements.forEach((element, index) => { element.step = itemStep(element, index); });
  frameIndex = 0; selection = -1; panel = 'list'; renderEditor();
}

function renderEditor() {
  const f = frame();
  const item = f.elements[selection];
  if (panel === 'item' && !item) { panel = 'frame'; selection = -1; }
  const frameList = draft.frames.map((x, i) => `<div class="sr-frame-row"><button class="sr-frame-link" data-frame="${i}"><span class="sr-frame-number">${String(i + 1).padStart(2, '0')}</span><span>${escape(x.title || `Quadro ${i + 1}`)}</span></button><button data-move-frame="${i}" data-direction="-1" title="Mover quadro para cima">↑</button><button data-move-frame="${i}" data-direction="1" title="Mover quadro para baixo">↓</button></div>`).join('');
  const sequence = f.elements.map((element, index) => ({ element, index, step: itemStep(element, index) }))
    .sort((a, b) => a.step - b.step || a.index - b.index)
    .map(({element:e, index:i, step}) => `<div class="sr-sequence-row"><button class="sr-sequence-item" data-select="${i}"><span>${step === 0 ? 'INÍCIO' : `PASSO ${step}`}</span> ${escape(itemLabel(e))}</button></div>`).join('');
  let sidebar;
  if (panel === 'list') {
    sidebar = `<button class="sr-back" data-action="back-library">← Todos os recaps</button><div class="sr-aside-title">SUA APRESENTAÇÃO</div><div class="sr-fields"><label>Nome do recap<input data-recap-name value="${escape(draft.name || '')}"></label></div><div class="sr-sidebar-heading"><div><h2>Quadros</h2><p>Organize os momentos da sessão.</p></div><button data-action="add-frame" title="Novo quadro">＋</button></div><div class="sr-frame-list">${frameList}</div><button class="sr-add-frame" data-action="add-frame">＋ Novo quadro</button><div class="sr-side-sequence"><div class="sr-aside-title">TRILHA SONORA</div><h3>Música geral</h3><p>Toca durante toda a apresentação.</p>${musicControls(draft, 'general')}</div>`;
  } else if (panel === 'frame') {
    sidebar = `<button class="sr-back" data-action="back-list">← Todos os quadros</button><div class="sr-aside-title">QUADRO ${String(frameIndex + 1).padStart(2, '0')}</div><h2>Configurações</h2><div class="sr-fields"><label>Nome do quadro<input data-field="title" value="${escape(f.title)}"></label><label>Cor do fundo<input type="color" data-field="backgroundColor" value="${escape(validColor(f.backgroundColor))}"></label><div class="sr-file-field"><span>Imagem de fundo</span><button type="button" data-action="pick-background"><i class="fa-solid fa-image" aria-hidden="true"></i> ${f.backgroundImage ? 'Trocar imagem' : 'Escolher imagem'}</button><small>${escape(fileName(f.backgroundImage))}</small>${f.backgroundImage ? '<button type="button" class="sr-clear-file" data-action="clear-background">Remover imagem</button>' : ''}</div>${musicControls(f, 'frame')}</div><div class="sr-side-sequence"><div class="sr-aside-title">SEQUÊNCIA</div><h3>Ordem de aparição</h3><p>Itens no mesmo passo aparecem juntos. Passo 0 aparece desde o início.</p>${sequence || '<p>Nenhum item adicionado ainda.</p>'}</div><button class="sr-danger" data-action="delete-frame">Excluir quadro</button>`;
  } else {
    const isText = item.type === 'text', isSpeech = item.type === 'speech', isImage = item.type === 'image', isShape = ['circle','rectangle','speech'].includes(item.type);
    sidebar = `<button class="sr-back" data-action="back-frame">← Configurações do quadro</button><div class="sr-aside-title">ITEM ${String(selection + 1).padStart(2, '0')}</div><h2>${escape(itemLabel(item))}</h2><p class="sr-sidebar-description">Ajuste o conteúdo e arraste o item no quadro para mudar sua posição.</p><div class="sr-fields">${isText || isSpeech ? `<label>Conteúdo<textarea data-element-value rows="5">${escape(item.content || '')}</textarea></label>` : isImage ? `<div class="sr-file-field"><span>Imagem</span><button type="button" data-action="pick-image"><i class="fa-solid fa-image" aria-hidden="true"></i> ${item.src ? 'Trocar imagem' : 'Escolher imagem'}</button><small>${escape(fileName(item.src))}</small>${item.src ? '<button type="button" class="sr-clear-file" data-action="clear-image">Remover imagem</button>' : ''}</div>` : ''}${isShape ? `<label>Cor da forma <input type="color" data-item-color value="${escape(shapeColor(item))}"></label>` : ''}${isText || isSpeech ? `<label>Fonte<select data-text-font>${Object.entries(FONT_OPTIONS).map(([key, option]) => `<option value="${key}" ${key === fontKey(item) ? 'selected' : ''}>${option.label}</option>`).join('')}</select></label><label>Tamanho da fonte <input type="number" min="8" max="160" step="1" data-text-size value="${fontSize(item)}"></label><label>Cor do texto <input type="color" data-text-color value="${textColor(item)}"></label>` : ''}</div><div class="sr-item-step"><label>Quando aparece <input type="number" min="0" step="1" data-item-step value="${itemStep(item, selection)}"></label><small>0: já aparece no início. Itens com o mesmo número aparecem juntos.</small></div><button class="sr-danger" data-action="delete-item">Excluir item</button>`;
  }
  const workspace = panel === 'list'
    ? `<div class="sr-overview"><div class="sr-section-label">SUA HISTÓRIA</div><h1>${escape(draft.name || 'Recap sem nome')}</h1><p>Selecione um quadro para editar ou crie um novo.</p><div class="sr-frame-grid">${draft.frames.map((x,i) => `<button class="sr-frame-card" data-frame="${i}"><span class="sr-card-preview">✦</span><span class="sr-card-number">QUADRO ${String(i + 1).padStart(2,'0')}</span><strong>${escape(x.title || 'Sem título')}</strong><small>${x.elements.length} ${x.elements.length === 1 ? 'item' : 'itens'}</small></button>`).join('')}<button class="sr-new-card" data-action="add-frame"><span>＋</span>Novo quadro</button></div></div>`
    : `<div class="sr-workspace-header"><div><div class="sr-section-label">EDITANDO QUADRO ${String(frameIndex+1).padStart(2,'0')}</div><h1>${escape(f.title || 'Sem título')}</h1></div><span>Clique com o botão direito para adicionar · Arraste para posicionar</span></div><div class="sr-canvas" tabindex="0" aria-label="Quadro: clique com o botão direito para adicionar texto ou imagem">${f.elements.map((e,i) => elementMarkup(e,i,true, i === selection)).join('')}${!f.elements.length ? '<div class="sr-empty"><span>✦</span><strong>Seu quadro está vazio</strong><small>Clique com o botão direito para adicionar texto ou imagem.</small></div>' : ''}</div>`;
  editor.innerHTML = `<header><div class="sr-brand"><span class="sr-brand-icon">✦</span><div><strong>Session Recap</strong><small>ESTÚDIO DE HISTÓRIAS</small></div></div><button class="sr-close" data-action="close" title="Fechar">✕</button></header><div class="sr-work"><aside>${sidebar}</aside><main>${workspace}</main></div><footer><button data-action="stop">Encerrar apresentação</button><div><button data-action="save">Salvar</button><button data-action="present">Salvar e apresentar</button></div></footer>`;
  editor.querySelectorAll('[data-frame]').forEach(b => b.onclick = () => { frameIndex=Number(b.dataset.frame); selection=-1; panel='frame'; renderEditor(); });
  editor.querySelectorAll('[data-field]').forEach(input => input.onchange = () => { frame()[input.dataset.field]=input.value; renderEditor(); });
  editor.querySelectorAll('[data-move-frame]').forEach(b => b.onclick = () => { const from=Number(b.dataset.moveFrame), to=from+Number(b.dataset.direction); if(to<0||to>=draft.frames.length)return; [draft.frames[from],draft.frames[to]]=[draft.frames[to],draft.frames[from]]; if(frameIndex===from)frameIndex=to; else if(frameIndex===to)frameIndex=from; renderEditor(); });
  editor.querySelectorAll('[data-select]').forEach(b => b.onclick = () => { selection=Number(b.dataset.select); panel='item'; renderEditor(); });
  const recapName=editor.querySelector('[data-recap-name]');
  if (recapName) recapName.onchange=() => { draft.name=recapName.value.trim() || 'Recap sem nome'; renderEditor(); };
  const trackVolume=editor.querySelector('[data-track-volume]');
  if (trackVolume) trackVolume.oninput=() => { const target=trackVolume.dataset.trackVolume === 'general' ? draft : frame(); target.musicVolume=clampVolume(Number(trackVolume.value)/100); editor.querySelector('[data-track-value]').textContent=`${trackVolume.value}%`; };
  const stepInput = editor.querySelector('[data-item-step]');
  if (stepInput) stepInput.onchange = () => {
    const value = stepInput.valueAsNumber;
    if (!Number.isSafeInteger(value) || value < 0) { ui.notifications.warn('Use um número inteiro igual ou maior que zero.'); stepInput.value = itemStep(frame().elements[selection], selection); return; }
    frame().elements[selection].step = value; renderEditor();
  };
  const fontInput=editor.querySelector('[data-text-font]');
  if (fontInput) fontInput.onchange = () => { frame().elements[selection].fontFamily=Object.hasOwn(FONT_OPTIONS,fontInput.value) ? fontInput.value : 'sans'; renderEditor(); };
  const fontSizeInput=editor.querySelector('[data-text-size]');
  if (fontSizeInput) fontSizeInput.onchange = () => {
    const size=fontSizeInput.valueAsNumber;
    if (!Number.isInteger(size) || size < 8 || size > 160) { ui.notifications.warn('Escolha um tamanho de fonte entre 8 e 160.'); fontSizeInput.value=fontSize(frame().elements[selection]); return; }
    frame().elements[selection].fontSize=size; renderEditor();
  };
  const textColorInput=editor.querySelector('[data-text-color]');
  if (textColorInput) textColorInput.onchange = () => { frame().elements[selection].textColor=textColorInput.value; renderEditor(); };
  const colorInput = editor.querySelector('[data-item-color]');
  if (colorInput) colorInput.onchange = () => { frame().elements[selection].color=colorInput.value; renderEditor(); };
  const input=editor.querySelector('[data-element-value]');
  if(input) input.onchange=() => { const e=frame().elements[selection]; e.content=input.value; renderEditor(); };
  editor.querySelectorAll('[data-action]').forEach(b => b.onclick = async () => {
    switch(b.dataset.action) {
      case 'close': editor.remove(); editor=null; break;
      case 'back-library': await save(true); renderLibrary(copy(game.settings.get(ID, 'library'))); break;
      case 'back-list': panel='list'; selection=-1; renderEditor(); break;
      case 'back-frame': panel='frame'; selection=-1; renderEditor(); break;
      case 'add-frame': draft.frames.push(emptyFrame()); frameIndex=draft.frames.length-1; selection=-1; panel='frame'; renderEditor(); break;
      case 'delete-frame': if(draft.frames.length===1) { ui.notifications.warn('É necessário manter ao menos um quadro.'); return; } draft.frames.splice(frameIndex,1); frameIndex=Math.min(frameIndex,draft.frames.length-1); selection=-1; panel='list'; renderEditor(); break;
      case 'pick-general-music': chooseFile(draft, 'music', 'audio'); break;
      case 'clear-general-music': draft.music=''; renderEditor(); break;
      case 'pick-frame-music': chooseFile(f, 'music', 'audio'); break;
      case 'clear-frame-music': f.music=''; renderEditor(); break;
      case 'pick-background': chooseImage(f, 'backgroundImage'); break;
      case 'clear-background': f.backgroundImage=''; renderEditor(); break;
      case 'pick-image': chooseImage(item, 'src'); break;
      case 'clear-image': item.src=''; renderEditor(); break;
      case 'delete-item': frame().elements.splice(selection,1); selection=-1; panel='frame'; renderEditor(); break;
      case 'save': await save(); break;
      case 'present': await save(); await broadcast({active:true,recap:copy(draft),frame:0,step:0}); break;
      case 'stop': await broadcast({active:false}); break;
    }
  });
  const canvas=editor.querySelector('.sr-canvas');
  if (!canvas) return;
  applyBackground(canvas, f);
  canvas.addEventListener('contextmenu', event => {
    event.preventDefault();
    canvas.querySelector('.sr-context-menu')?.remove();
    const rect=canvas.getBoundingClientRect();
    const x=Math.max(0,Math.min(90,(event.clientX-rect.left)/rect.width*100));
    const y=Math.max(0,Math.min(90,(event.clientY-rect.top)/rect.height*100));
    const menu=document.createElement('div'); menu.className='sr-context-menu';
    menu.style.left=`${Math.min(x,75)}%`; menu.style.top=`${Math.min(y,80)}%`;
    menu.innerHTML='<span>ADICIONAR AO QUADRO</span><button type="button" data-add="text">＋ Texto</button><button type="button" data-add="image">＋ Imagem</button><button type="button" data-add="circle">● Círculo</button><button type="button" data-add="rectangle">■ Retângulo</button><button type="button" data-add="speech">◌ Balão de fala</button>';
    menu.querySelectorAll('[data-add]').forEach(button => button.onclick=() => { const type=button.dataset.add, step=Math.max(...frameSteps(frame()))+1; const newItem=createItem(type,x,y,step); if (!newItem) return; frame().elements.push(newItem); selection=frame().elements.length-1; panel='item'; renderEditor(); });
    canvas.append(menu);
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.sr-context-menu, [data-item]')) return;
    if (canvas.querySelector('.sr-context-menu')) { canvas.querySelector('.sr-context-menu').remove(); return; }
    if(panel==='item') { selection=-1; panel='frame'; renderEditor(); }
  });
  canvas.querySelectorAll('[data-resize]').forEach(handle => handle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const node=handle.closest('[data-item]'), index=Number(node.dataset.item), selected=frame().elements[index];
    const canvasRect=canvas.getBoundingClientRect(), itemRect=node.getBoundingClientRect();
    const startX=event.clientX, startY=event.clientY, width=itemRect.width/canvasRect.width*100, height=itemRect.height/canvasRect.height*100;
    handle.setPointerCapture(event.pointerId);
    handle.onpointermove = e => {
      selected.width=resizedDimension(width,e.clientX-startX,canvasRect.width,selected.x);
      selected.height=resizedDimension(height,e.clientY-startY,canvasRect.height,selected.y);
      node.style.width=`${selected.width}%`; node.style.height=`${selected.height}%`;
    };
    handle.onpointerup = () => { selection=index; panel='item'; renderEditor(); };
  }));
  canvas.querySelectorAll('[data-item]').forEach(node => node.addEventListener('pointerdown', event => {
    if(event.button!==0) return;
    event.preventDefault(); const index=Number(node.dataset.item), selected=frame().elements[index], rect=canvas.getBoundingClientRect();
    const startX=event.clientX,startY=event.clientY,x=selected.x,y=selected.y; node.setPointerCapture(event.pointerId);
    node.onpointermove = e => { selected.x=Math.max(0,Math.min(90,x+(e.clientX-startX)/rect.width*100)); selected.y=Math.max(0,Math.min(90,y+(e.clientY-startY)/rect.height*100)); node.style.left=`${selected.x}%`; node.style.top=`${selected.y}%`; };
    node.onpointerup = () => { selection=index; panel='item'; renderEditor(); };
  }));
}
function fileName(path) { return path ? path.split('/').pop() : 'Nenhuma imagem selecionada'; }
function clampVolume(value) { return Number.isFinite(value) ? Math.min(1,Math.max(0,value)) : 1; }
function musicControls(target, scope) {
  const name=target.music ? target.music.split('/').pop() : 'Nenhuma música selecionada';
  const volume=Math.round(clampVolume(target.musicVolume)*100);
  return `<div class="sr-file-field"><span>${scope === 'frame' ? 'Música deste quadro' : 'Arquivo de áudio'}</span><button type="button" data-action="pick-${scope}-music"><i class="fa-solid fa-music" aria-hidden="true"></i> ${target.music ? 'Trocar música' : 'Escolher música'}</button><small>${escape(name)}</small>${target.music ? `<button type="button" class="sr-clear-file" data-action="clear-${scope}-music">Remover música</button>` : ''}<label>Volume <strong data-track-value>${volume}%</strong><input type="range" min="0" max="100" value="${volume}" data-track-volume="${scope}"></label></div>`;
}
function chooseImage(target, property) {
  chooseFile(target, property, 'image');
}
function chooseFile(target, property, type) {
  const FilePicker = foundry.applications.apps.FilePicker.implementation;
  const picker = new FilePicker({
    type,
    current: target[property] || '',
    callback: path => { target[property] = path; if (editor) renderEditor(); }
  });
  picker.render({force: true});
}
function validColor(value) { return /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#211e2a'; }
function applyBackground(target, f) {
  target.style.backgroundColor = validColor(f.backgroundColor);
  if (f.backgroundImage) target.style.backgroundImage = `url(${JSON.stringify(f.backgroundImage)})`;
}
function shapeColor(e) { return /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : (e.type === 'speech' ? '#fff9ef' : '#d6b98d'); }
function elementMarkup(e,i,editable=false,selected=false,animate=false) {
  const x=Math.max(0,Math.min(100,Number(e.x)||0)), y=Math.max(0,Math.min(100,Number(e.y)||0));
  const shape=['circle','rectangle','speech'].includes(e.type);
  const sized = shape || (e.type === 'image' && Number.isFinite(e.width) && Number.isFinite(e.height));
  const width = Math.max(3,Math.min(100,Number(e.width)|| (e.type==='circle'?18:25)));
  const height = Math.max(3,Math.min(100,Number(e.height)|| (e.type==='circle'?32:20)));
  const sizeStyle = sized ? `width:${width}%;height:${height}%;` : '';
  const colorStyle = shape ? `--sr-shape-color:${shapeColor(e)};` : '';
  const textStyle = ['text','speech'].includes(e.type) ? `font-family:${FONT_OPTIONS[fontKey(e)].css};font-size:${fontSize(e)/19.2}cqw;color:${textColor(e)};` : '';
  const content = e.type === 'image' ? (e.src ? `<img src="${escape(e.src)}" alt="">` : 'Imagem: selecione um arquivo na lateral') : e.type === 'speech' ? `<span>${escape(e.content || '')}</span>` : shape ? '' : escape(e.content);
  const resize = editable && selected && (e.type === 'image' || shape) ? '<span class="sr-resize-handle" data-resize title="Arraste para redimensionar"></span>' : '';
  return `<div class="sr-item ${editable?'editable':''} ${selected?'selected':''} ${animate?'sr-appear':''} ${sized?'sr-sized':''} ${e.type==='image'?'sr-image':''} ${shape ? `sr-shape sr-shape-${e.type}` : ''}" ${editable?`data-item="${i}"`:''} style="left:${x}%;top:${y}%;${sizeStyle}${colorStyle}${textStyle}">${content}${resize}</div>`;
}
async function save(silent=false) {
  const library=copy(game.settings.get(ID, 'library'));
  const index=library.recaps.findIndex(recap => recap.id === currentRecapId);
  if (index < 0) { ui.notifications.error('Este recap não existe mais. As alterações não foram salvas.'); throw new Error('Recap removido'); }
  library.recaps[index]=copy(draft);
  await game.settings.set(ID, 'library', library);
  if (!silent) ui.notifications.info('Session Recap salvo.');
}
async function broadcast(state) { if(!game.user.isGM)return; await game.settings.set(ID,'presentation',state); game.socket.emit(CHANNEL,{type:'state',state}); showPresentation(state); }
async function navigate(direction) {
  if(!game.user.isGM || editor?.contains(document.activeElement) && ['INPUT','TEXTAREA'].includes(document.activeElement.tagName)) return false;
  const state=copy(game.settings.get(ID,'presentation')); if(!state.active || !state.recap?.frames?.length) return false;
  const frames=state.recap.frames;
  const position=nextPosition(frames, state.frame, state.step, direction);
  if (position) broadcast({...state,...position});
  return true;
}
function isNewlyVisible(previous, state, element, index) {
  if (!previous || previous.frame !== state.frame) return true;
  return state.step > previous.step && itemStep(element,index) > previous.step;
}
function showPresentation(state) {
  if(!state?.active) { presentation?.remove(); presentation=null; previousPresentation=null; previousPresentationSignature=null; stopAudio(); return; }
  const f=state.recap?.frames?.[state.frame]; if(!f)return;
  const signature=JSON.stringify(state);
  if (presentation && previousPresentationSignature === signature) return;
  if(!presentation) { presentation=document.createElement('div'); presentation.className='sr-presentation'; document.body.append(presentation); }
  presentation.innerHTML=`<div class="sr-display"><div class="sr-stage">${f.elements.map((e,i) => ({e,i})).filter(({e,i}) => itemStep(e,i) <= state.step).map(({e,i}) => elementMarkup(e,i,false,false,isNewlyVisible(previousPresentation,state,e,i))).join('')}</div></div><div class="sr-controls">${game.user.isGM ? `<button data-prev>← Anterior</button><span>${escape(f.title)} · ${state.step === 0 ? 'Início' : `Passo ${state.step}`}</span><button data-next>Próximo →</button><button data-stop>Encerrar</button>` : ''}<label class="sr-listener-volume">Seu volume <input type="range" min="0" max="100" value="${Math.round(localVolume*100)}" data-local-volume aria-label="Seu volume"><span data-local-value>${Math.round(localVolume*100)}%</span></label></div>`;
  previousPresentation = {frame:state.frame, step:state.step};
  previousPresentationSignature = signature;
  applyBackground(presentation.querySelector('.sr-stage'), f);
  presentation.querySelector('[data-prev]')?.addEventListener('click',()=>navigate(-1));
  presentation.querySelector('[data-next]')?.addEventListener('click',()=>navigate(1));
  presentation.querySelector('[data-stop]')?.addEventListener('click',()=>broadcast({active:false}));
  const volume= presentation.querySelector('[data-local-volume]');
  volume.addEventListener('input', () => { localVolume=clampVolume(Number(volume.value)/100); presentation.querySelector('[data-local-value]').textContent=`${volume.value}%`; applyAudioVolumes(); });
  volume.addEventListener('change', () => game.settings.set(ID,'localVolume',localVolume));
  syncAudio('general', state.recap.music, state.recap.musicVolume);
  syncAudio('frame', f.music, f.musicVolume);
  if (Object.values(audioTracks).some(track => track?.blocked)) showAudioUnlock();
}
function applyAudioVolumes() {
  for (const track of Object.values(audioTracks)) if (track) track.sound.volume=clampVolume(track.volume)*localVolume;
}
function syncAudio(key, path, volume) {
  let track=audioTracks[key]; path=path || '';
  if (track?.path !== path) {
    if (track) track.sound.pause();
    track=path ? {path, sound:new Audio(path), volume:clampVolume(volume), blocked:false} : null;
    audioTracks[key]=track;
    if (track) {
      track.sound.loop=true; applyAudioVolumes();
      track.sound.play().then(() => { track.blocked=false; }).catch(() => { if (audioTracks[key]===track && presentation) { track.blocked=true; showAudioUnlock(); } });
    }
  }
  if (track) track.volume=clampVolume(volume);
  applyAudioVolumes();
}
function showAudioUnlock() {
  if (!presentation || presentation.querySelector('.sr-audio')) return;
  const unlock=document.createElement('button'); unlock.className='sr-audio'; unlock.textContent='Ativar áudio';
  unlock.onclick=async () => {
    const blocked=Object.values(audioTracks).filter(track => track?.blocked);
    await Promise.all(blocked.map(track => track.sound.play().then(() => {track.blocked=false;}).catch(() => {})));
    if (Object.values(audioTracks).some(track => track?.blocked)) ui.notifications.warn('Não foi possível reproduzir o áudio.');
    else unlock.remove();
  };
  presentation.append(unlock);
}
function stopAudio() { for (const key of Object.keys(audioTracks)) { if (audioTracks[key]) audioTracks[key].sound.pause(); audioTracks[key]=null; } }
