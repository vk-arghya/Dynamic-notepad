// Drawing coordinates use a shared 1000-unit page width across devices.
(() => {
const tools = {
  write:['type','Write note'], pan:['hand','Scroll page'], select:['mouse-pointer-2','Select and move'],
  pen:['pencil','Pencil'], line:['minus','Straight line'], arrow:['move-up-right','Arrow'],
  rect:['square','Rectangle or square'], circle:['circle','Circle or ellipse'],
  triangle:['triangle','Triangle'], box:['text-cursor-input','Text box'],
  photo:['image-plus','Insert photo'], ruler:['ruler','Measure in page units'],
  erase:['eraser','Erase object']
};
const panel = $('#options'), viewport = $('article'), sheet = $('#sheet');
const pageWidth = 1000;
editor.style.width = pageWidth + 'px';
const stage = new Konva.Stage({container:'drawing'});
const layer = new Konva.Layer();
stage.add(layer);
const handles = new Konva.Transformer({
  anchorSize:12, anchorCornerRadius:6, rotateAnchorOffset:24, flipEnabled:false,
  borderStroke:'#4285eb', anchorStroke:'#4285eb', padding:3
});
let mode = 'write', items = [], selected, draft, origin, zoom = 1;
let past = [], future = [], previous = '[]';
const defaults = {color:'#3876db', fill:'#ffffff', filled:false, border:3, size:28};
const images = new Map();
const buttons = {};
function button(parent, name, icon, action, caption = '') {
  const b = document.createElement('button');
  b.title = name;
  b.setAttribute('aria-label', name);
  b.innerHTML = '<i data-lucide="' + icon + '"></i>' + caption;
  b.onclick = action;
  parent.append(b);
  return b;
}
for (const [key,[icon,name]] of Object.entries(tools)) {
  buttons[key] = button($('aside'),name,icon,() => {
    if (key === 'photo') $('#photo').click();
    else use(key);
  });
}
function use(key, item) {
  if (mode !== key || selected !== item) panel.scrollLeft = 0;
  mode = key;
  selected = item;
  draft = null;
  sheet.classList.toggle('pan', mode === 'pan');
  sheet.classList.toggle('sketch', mode !== 'write' && mode !== 'pan');
  for (const k in buttons) buttons[k].setAttribute('aria-pressed', k === mode);
  controls();
  render();
}
window.writeMode = () => { if (mode !== 'write') use('write'); };
window.boxTexts = () => items.filter(o => o.kind === 'box').map(o => o.text);
function controls() {
  panel.replaceChildren();
  panel.hidden = mode === 'write' || mode === 'pan';
  const obj = selected || defaults;
  const kind = selected?.kind || mode;
  if (!selected && ['pen','arrow','line'].includes(kind)) obj.border ||= 3;
  const add = (name,icon,fn,label) => button(panel,name,icon,fn,label);
  if (selected) {
    const label = obj.locked ? 'Unlock' : 'Lock';
    add(label,obj.locked ? 'lock-keyhole-open':'lock-keyhole',() => {
      obj.locked = !obj.locked;
      save(obj);
    },label);
  }
  function field(name, key, options) {
    const label = document.createElement('label');
    label.textContent = name;
    const input = document.createElement(options ? 'select' : 'input');
    if (options) {
      for (const n of options) input.add(new Option(n + ' px', n));
    } else input.type = 'color';
    input.setAttribute('aria-label', name);
    input.value = obj[key];
    input.onchange = () => {
      obj[key] = options ? Number(input.value) : input.value;
      if (key === 'fill') obj.filled = true;
      if (selected) save(selected);
      else controls();
    };
    label.append(input);
    panel.append(label);
  }
  if (obj.locked) {
    panel.append('Locked');
  } else if (kind === 'select' || kind === 'erase' || kind === 'ruler') {
    panel.append({select:'Select an object to edit',erase:'Tap an unlocked object to remove it',ruler:'Drag to measure'}[kind]);
  } else {
    if (kind === 'photo') {
      add('Crop','crop',() => crop(obj),'Crop');
      add('Flip horizontally','flip-horizontal-2',() => { obj.flip = !obj.flip; save(obj); });
    }
    if (selected) add('Rotate 90 degrees','rotate-cw',() => {
      const node = handles.nodes()[0];
      const center = node.getClientRect({relativeTo:layer});
      node.rotation(node.rotation()+90);
      const after = node.getClientRect({relativeTo:layer});
      obj.x += center.x-after.x+(center.width-after.width)/2;
      obj.y += center.y-after.y+(center.height-after.height)/2;
      obj.rotation = node.rotation();
      save(obj);
    });
    if (kind === 'box') {
      if (selected) add('Edit text','pencil',() => editBox(obj),'Edit');
      field('Text size','size',[16,20,24,28,32,40,48,64,80]);
    }
    if (kind !== 'photo') {
      field('Color','color');
      const closed = ['rect','circle','triangle','box'].includes(kind);
      field(closed ? 'Border' : 'Width','border', closed ? [0,1,2,3,4,6,8,12] : [1,2,3,4,6,8,12]);
      if (closed) {
        field('Fill','fill');
        add('Toggle fill',obj.filled ? 'paint-bucket':'ban',() => {
          obj.filled = !obj.filled;
          if (selected) save(obj);
          else controls();
        }, obj.filled ? 'Filled':'No fill');
      }
    }
    if (selected) {
      add('Bring forward','bring-to-front',() => {
        items = items.filter(o => o !== obj).concat(obj);
        save(obj);
      });
      add('Duplicate','copy',() => insert({...obj,x:obj.x+20,y:obj.y+20}));
      add('Delete object','trash-2',() => remove(obj));
    }
  }
  lucide.createIcons();
}

function save(item) {
  if (item && !item.locked) {
    // Keep a rotated or dragged object reachable at the page edges.
    const probe = makeNode(item);
    layer.add(probe);
    const bounds = probe.getClientRect({relativeTo:layer});
    item.x += Math.max(0,Math.min(bounds.x,1000-bounds.width))-bounds.x;
    item.y += Math.max(0,8/zoom-bounds.y);
    probe.destroy();
  }
  const json = JSON.stringify(items);
  if (items.length > 500 || new Blob([json]).size > 7900000) {
    items = JSON.parse(previous);
    use('select');
    alert('Drawing limit reached. Remove an object or use a smaller photo.');
    return;
  }
  if (json !== previous) {
    past.push(previous);
    while (past.length > 30 || past.reduce((n,s)=>n+s.length,0)>24000000) past.shift();
    future = [];
    sync(json);
  }
  use(item ? 'select' : mode,item);
}
function sync(json) {
  previous = json;
  refresh(Date.now());
  socket.emit('drawing',items);
}
function insert(item) {
  items.push(item);
  save(item);
}
function remove(obj) {
  if (obj.locked) return;
  items = items.filter(o => o !== obj);
  save();
}
window.drawingHistory = command => {
  if (mode === 'write' || !['undo','redo'].includes(command)) return false;
  const [from,to] = command === 'undo' ? [past,future] : [future,past];
  if (from.length) {
    to.push(previous);
    const json = from.pop();
    items = JSON.parse(json);
    sync(json);
    use('select');
  }
  return true;
};
socket.on('cleared', () => {
  for (const modal of document.querySelectorAll('#boxDialog[open], #cropDialog[open]')) {
    modal.close('cancel');
  }
  use('write');
  viewport.scrollTo(0, 0);
});
socket.on('drawing',(data,updated) => {
  if (!Array.isArray(data)) return;
  items = data.filter(o => o && ['pen','arrow','line','rect','circle','triangle','box','photo'].includes(o.kind)
    && [o.x,o.y,o.w,o.h,o.sx,o.sy,o.rotation,o.border,o.size].every(v => Number.isFinite(v) && Math.abs(v)<100000)
    && /^#[0-9a-f]{6}$/i.test(o.color) && /^#[0-9a-f]{6}$/i.test(o.fill)
    && (o.kind !== 'photo' || (typeof o.src === 'string' && o.src.startsWith('data:image/jpeg;base64,')))
    && (o.kind !== 'box' || typeof o.text === 'string')
    && (o.kind !== 'pen' || (Array.isArray(o.points) && o.points.every(Number.isFinite))));
  previous = JSON.stringify(items);
  past = []; future = [];
  use(mode);
  if (updated) refresh(updated);
});

// Render only the visible slice of the page, even for long notes.
const pageZoom = $('#pageZoom');
let fitWidth = false;
let previousLeft = 0;
let dragStart;
sheet.addEventListener('pointerdown', event => {
  if (mode !== 'pan' || event.pointerType !== 'mouse' || event.button !== 0) return;
  sheet.setPointerCapture(event.pointerId);
  dragStart = {x:event.clientX + viewport.scrollLeft, y:event.clientY + viewport.scrollTop};
});
sheet.addEventListener('pointermove', event => {
  if (dragStart && sheet.hasPointerCapture(event.pointerId)) {
    viewport.scrollTo(dragStart.x - event.clientX, dragStart.y - event.clientY);
  }
});
sheet.addEventListener('lostpointercapture', () => { dragStart = null; });
pageZoom.onclick = () => {
  const top = viewport.scrollTop / zoom;
  if (!fitWidth) previousLeft = viewport.scrollLeft;
  fitWidth = !fitWidth;
  resize();
  viewport.scrollTo(fitWidth ? 0 : previousLeft, top * zoom);
  moveViewport();
};
function resize() {
  const width = viewport.clientWidth;
  if (!width) return;
  // Scroll the shared page at normal size instead of reflowing only the text.
  const displayWidth = fitWidth ? width : Math.max(width, pageWidth);
  zoom = displayWidth / pageWidth;
  sheet.style.width = displayWidth + 'px';
  pageZoom.hidden = width >= pageWidth;
  pageZoom.textContent = fitWidth ? '100%' : 'Fit';
  pageZoom.title = fitWidth ? 'Show at normal size' : 'Fit whole page width';
  pageZoom.setAttribute('aria-label', pageZoom.title);
  editor.style.transform = 'scale(' + zoom + ')';
  stage.size({width:displayWidth,height:viewport.clientHeight});
  layer.scale({x:zoom,y:zoom});
  const compact = viewport.clientWidth < 550;
  handles.anchorSize(compact ? 11 : 12);
  handles.enabledAnchors(compact ? ['top-left','top-right','bottom-left','bottom-right'] :
    ['top-left','top-center','top-right','middle-left','middle-right','bottom-left','bottom-center','bottom-right']);
  handles.rotateAnchorOffset(compact ? 20 : 28);
  moveViewport();
  fitPage();
}
function moveViewport() {
  $('#drawing').style.top = viewport.scrollTop + 'px';
  layer.y(-viewport.scrollTop);
}
function fitPage() {
  let bottom = 0;
  for (const node of layer.getChildren()) {
    if (node === handles) continue;
    const r = node.getClientRect({relativeTo:layer});
    bottom = Math.max(bottom, r.y+r.height);
  }
  const height = Math.max(viewport.clientHeight, Math.min(100000,bottom*zoom + 48));
  editor.style.minHeight = height / zoom + 'px';
  // Transforms don't resize the scroll area. Include the scaled text height.
  sheet.style.minHeight = Math.max(height, Math.ceil(editor.getBoundingClientRect().height)) + 'px';
}
new ResizeObserver(fitPage).observe(editor);
new ResizeObserver(resize).observe(viewport);
viewport.addEventListener('scroll',moveViewport);
function makeNode(o) {
  const group = new Konva.Group({x:o.x,y:o.y,rotation:o.rotation,scaleX:o.sx,scaleY:o.sy,
    draggable:mode === 'select' && !o.locked});
  group.item = o;
  const w = o.w, h = o.h;
  const style = {stroke:o.color,strokeWidth:o.border,fill:o.filled ? o.fill : 'transparent',
    hitStrokeWidth:Math.max(12,o.border),lineCap:'round',lineJoin:'round'};
  if (o.kind === 'photo') {
    let img = images.get(o.src);
    if (!img) {
      img = new Image();
      img.onload = () => layer.batchDraw();
      img.src = o.src;
      images.set(o.src,img);
    }
    group.add(new Konva.Image({image:img,width:w,height:h,scaleX:o.flip?-1:1,x:o.flip?w:0}));
  } else if (o.kind === 'box') {
    const text = new Konva.Text({text:o.text,width:w,padding:12,fontSize:o.size,
      fill:o.color,fontFamily:'Inter, sans-serif',lineHeight:1.3});
    group.add(new Konva.Rect({...style,width:w,height:Math.max(h,text.height()),cornerRadius:6}),text);
  } else if (o.kind === 'rect') group.add(new Konva.Rect({...style,width:w,height:h}));
  else if (o.kind === 'circle') group.add(new Konva.Ellipse({...style,x:w/2,y:h/2,radiusX:w/2,radiusY:h/2}));
  else if (o.kind === 'triangle') group.add(new Konva.Line({...style,points:[w/2,0,w,h,0,h],closed:true}));
  else if (o.kind === 'arrow') group.add(new Konva.Arrow({...style,points:[0,0,w,h],fill:o.color}));
  else group.add(new Konva.Line({...style,points:o.points || [0,0,w,h],dash:o.kind==='ruler'?[8,6]:[]}));
  group.on('transformend dragend',() => {
    Object.assign(o,{x:group.x(),y:group.y(),sx:group.scaleX(),sy:group.scaleY(),rotation:group.rotation()});
    save(o);
  });
  group.on('dblclick dbltap',() => { if (o.kind === 'box' && !o.locked) editBox(o); });
  return group;
}
function selectNode(node) {
  selected = node?.item;
  handles.nodes(selected && !selected.locked ? [node] : []);
  controls();
}
function render() {
  handles.nodes([]);
  handles.remove();
  layer.destroyChildren();
  for (const src of images.keys()) if (!items.some(o => o.src === src)) images.delete(src);
  for (const item of items) {
    const node = makeNode(item);
    layer.add(node);
    if (item === selected && !item.locked) handles.nodes([node]);
  }
  layer.add(handles);
  fitPage();
}
function newObject(kind,x,y) {
  return {...defaults,kind,x,y,w:1,h:1,sx:1,sy:1,rotation:0,locked:false};
}
stage.on('mousedown touchstart',event => {
  if (mode === 'write' || handles.isAncestorOf(event.target)) return;
  const target = event.target.getParent();
  if (mode === 'select') {
    selectNode(target?.item ? target : null);
    return;
  }
  if (mode === 'erase') {
    if (target?.item) remove(target.item);
    return;
  }
  origin = layer.getRelativePointerPosition();
  draft = newObject(mode,origin.x,origin.y);
  if (mode === 'box' && zoom < 0.6) draft.size = Math.max(40,defaults.size);
  if (mode === 'pen') draft.points = [0,0];
  if (mode === 'box') {
    const obj = draft;
    draft = null;
    obj.w = Math.min(850,Math.max(260,200/zoom));
    obj.x = Math.min(obj.x,990-obj.w);
    editBox(obj,true);
  }
});
stage.on('mousemove touchmove',() => {
  if (!draft) return;
  const point = layer.getRelativePointerPosition();
  const dx = point.x-origin.x, dy = point.y-origin.y;
  if (draft.kind === 'pen') draft.points.push(dx,dy);
  if (['rect','circle','triangle'].includes(mode)) {
    draft.x = Math.min(origin.x,point.x);
    draft.y = Math.min(origin.y,point.y);
    draft.w = Math.abs(dx);
    draft.h = Math.abs(dy);
  } else {
    draft.w = dx;
    draft.h = dy;
  }
  if (mode === 'ruler') panel.textContent = Math.round(Math.hypot(dx,dy)) + ' page units · ' + Math.round(Math.atan2(dy,dx)*180/Math.PI) + '°';
  layer.findOne('.preview')?.destroy();
  const preview = makeNode(draft);
  preview.name('preview');
  layer.add(preview);
});
function finish() {
  if (!draft) return;
  const obj = draft;
  draft = null;
  if (mode === 'ruler') { render(); return; }
  if (mode === 'pen') {
    if (obj.points.length < 4) obj.points.push(1,1);
    items.push(obj);
    save();
    return;
  }
  if (Math.hypot(obj.w,obj.h)*zoom < 6) {
    obj.w = Math.max(150,82/zoom);
    obj.h = ['line','arrow'].includes(mode) ? 0 : obj.w;
    obj.x = Math.min(990-obj.w,obj.x);
  }
  insert(obj);
}
window.addEventListener('mouseup',finish);
window.addEventListener('touchend',finish);
window.addEventListener('touchcancel',finish);
document.addEventListener('keydown',e => {
  if ($('dialog[open]') || e.target.closest('input,textarea,select,[contenteditable]')) return;
  if (e.key === 'Escape') use('write');
  if (selected && ['Backspace','Delete'].includes(e.key)) remove(selected);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='z' && mode !== 'write') {
    e.preventDefault();
    window.drawingHistory(e.shiftKey ? 'redo':'undo');
  }
});

function editBox(obj,isNew=false) {
  const modal = $('#boxDialog'), input = $('textarea');
  input.value = obj.text || '';
  modal.returnValue = '';
  modal.onclose = () => {
    if (modal.returnValue !== 'ok' || !input.value.trim()) return;
    obj.text = input.value;
    if (isNew) insert(obj);
    else save(obj);
  };
  modal.showModal();
  input.focus();
}
function jpeg(source,x,y,width,height) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,1600/Math.max(width,height));
  canvas.width = Math.max(1,Math.round(width*scale));
  canvas.height = Math.max(1,Math.round(height*scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(source,x,y,width,height,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',.87);
}
$('#photo').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  try {
    const bitmap = await createImageBitmap(file);
    const obj = newObject('photo',0,(viewport.scrollTop+36)/zoom);
    obj.src = jpeg(bitmap,0,0,bitmap.width,bitmap.height);
    obj.w = Math.min(600,viewport.clientWidth*.85/zoom,viewport.clientHeight*.6/zoom*bitmap.width/bitmap.height);
    obj.h = obj.w*bitmap.height/bitmap.width;
    obj.x = (viewport.scrollLeft + viewport.clientWidth/2)/zoom - obj.w/2;
    bitmap.close();
    insert(obj);
  } catch {
    alert('Unable to open this photo. Try a JPEG, PNG or WebP image.');
  }
};
function crop(obj) {
  const img = images.get(obj.src);
  if (!img?.naturalWidth) return;
  const modal = $('#cropDialog'), edges = $('#edges'), canvas = $('#cropDialog canvas');
  const ctx = canvas.getContext('2d');
  const scale = Math.min(canvas.width/img.width,canvas.height/img.height);
  const w = img.width*scale,h = img.height*scale;
  const x = (canvas.width-w)/2,y = (canvas.height-h)/2;
  const offsets = [0,0,0,0];
  function preview() {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,x,y,w,h);
    ctx.fillStyle = 'rgba(0,0,0,.65)';
    ctx.beginPath();
    ctx.rect(x,y,w,h);
    const [l,t,r,b] = offsets;
    ctx.rect(x+l*w,y+t*h,(1-l-r)*w,(1-t-b)*h);
    ctx.fill('evenodd');
  }
  edges.replaceChildren();
  ['Left','Top','Right','Bottom'].forEach((side,i) => {
    const row = document.createElement('label');
    row.textContent = side;
    const range = document.createElement('input');
    range.type = 'range';
    range.max = 95;
    range.value = 0;
    range.oninput = () => {
      range.value = Math.min(+range.value,95-offsets[(i+2)%4]*100);
      offsets[i] = range.value/100;
      preview();
    };
    row.append(range);
    edges.append(row);
  });
  preview();
  modal.returnValue = '';
  modal.onclose = () => {
    if (modal.returnValue !== 'ok') return;
    const [l,t,r,b] = offsets;
    obj.src = jpeg(img,l*img.width,t*img.height,(1-l-r)*img.width,(1-t-b)*img.height);
    obj.w *= 1-l-r;
    obj.h *= 1-t-b;
    save(obj);
  };
  modal.showModal();
}
resize();
use('write');
document.fonts.load('17px Inter').then(() => {
  if (!draft && items.some(item => item.kind === 'box')) render();
});
})();
