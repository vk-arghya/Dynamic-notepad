const $ = selector => document.querySelector(selector);
const editor = $('#editor');
const titleField = $('#title');
const format = $('#format');
const socket = io();
const groups = {
  historyTools: [['undo','undo-2','Undo'], ['redo','redo-2','Redo']],
  typeTools: [['bold','bold','Bold'], ['italic','italic','Italic'], ['underline','underline','Underline'], ['strikeThrough','strikethrough','Strikethrough'], ['hiliteColor','highlighter','Highlight']],
  listTools: [['insertUnorderedList','list','Bullet list'], ['insertOrderedList','list-ordered','Numbered list']],
  alignTools: [['justifyLeft','align-left','Align left'], ['justifyCenter','align-center','Center'], ['justifyRight','align-right','Align right']]
};

function apply(command, value) {
  window.writeMode?.();
  editor.focus();
  document.execCommand(command, false, value);
  showSelection();
}

function highlighted() {
  return document.queryCommandValue('backColor') === 'rgb(255, 227, 122)';
}

for (const [group, tools] of Object.entries(groups)) {
  for (const [command, icon, label] of tools) {
    const button = document.createElement('button');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.dataset.command = command;
    button.innerHTML = '<i data-lucide="' + icon + '"></i>';
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => window.drawingHistory?.(command) || apply(command, command === 'hiliteColor' ? (highlighted() ? 'transparent' : '#ffe37a') : null);
    $('#' + group).append(button);
  }
}
format.onchange = () => apply('formatBlock', format.value);

function showSelection() {
  if (!editor.contains(getSelection().anchorNode)) return;
  for (const button of document.querySelectorAll('[data-command]')) {
    const cmd = button.dataset.command;
    if (cmd === 'undo' || cmd === 'redo') continue;
    button.setAttribute('aria-pressed', cmd === 'hiliteColor' ? highlighted() : document.queryCommandState(cmd));
  }
  const block = document.queryCommandValue('formatBlock').toLowerCase();
  format.value = ['h2','h3','blockquote'].includes(block) ? block : 'p';
}
document.addEventListener('selectionchange', showSelection);

function refresh(timestamp) {
  const text = editor.innerText.trim();
  const words = text ? text.split(/\s+/u).length : 0;
  const chars = Array.from(text).length;
  $('#counts').textContent = words + (words === 1 ? ' word' : ' words') + '   ·   ' + chars + (chars === 1 ? ' character' : ' characters');
  $('time').textContent = new Date(timestamp).toLocaleString('en-US', {month:'long', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit'});
}

let typingTimer;
function publish() {
  $('.activity').classList.add('typing');
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => $('.activity').classList.remove('typing'), 500);
  refresh(Date.now());
  socket.emit('text-change', { title:titleField.value, html:editor.innerHTML });
}
editor.oninput = titleField.oninput = publish;
titleField.onkeydown = event => { if (event.key === 'Enter') editor.focus(); };
editor.onpaste = event => {
  event.preventDefault();
  apply('insertText', event.clipboardData.getData('text/plain'));
};
editor.ondrop = event => event.preventDefault();

// Only keep styles produced by the toolbar when loading shared markup.
DOMPurify.addHook('uponSanitizeAttribute', (_, attr) => {
  if (attr.attrName === 'style') {
    attr.attrValue = attr.attrValue.split(';').filter(rule =>
      /^\s*(background-color:\s*(rgb\(255, 227, 122\)|transparent)|text-align:\s*(left|center|right))\s*$/i.test(rule)
    ).join(';');
  }
});
socket.on('text-update', note => {
  titleField.value = note.title;
  editor.innerHTML = DOMPurify.sanitize(note.html, {
    ALLOWED_TAGS:['p','div','br','b','strong','i','em','u','s','strike','span','ul','ol','li','h2','h3','blockquote'],
    ALLOWED_ATTR:['style','align'], ALLOW_DATA_ATTR:false
  });
  refresh(note.updated);
});
function showOnline(count) {
  const label = count == null ? 'Online count unavailable' :
    count + (count === 1 ? ' tab online' : ' tabs online') + ', including yours';
  $('#onlineCount').textContent = count ?? '?';
  $('#online').setAttribute('aria-label', label);
  $('#onlineDetails').textContent = label;
}
socket.on('online-count', showOnline);
function connection() {
  if (!socket.connected) showOnline(null);
  $('#clearAll').disabled = !socket.connected;
  $('#connection').textContent = socket.connected ? 'Live sync' : 'Offline';
  $('#connection').classList.toggle('live', socket.connected);
}
socket.on('connect', connection);
socket.on('disconnect', connection);
socket.on('connect_error', connection);
$('#clearAll').onclick = () => {
  if (confirm('Clear the title, text, drawings, text boxes and images for everyone? This cannot be undone.') && socket.connected) {
    socket.emit('clear-all');
  }
};
refresh(Date.now());

function setTheme(dark) {
  document.body.classList.toggle('dark', dark);
  $('#theme').innerHTML = dark ? '<i data-lucide="sun"></i>' : '<i data-lucide="moon"></i>';
  lucide.createIcons();
}
setTheme(localStorage.theme === 'dark');
$('#theme').onclick = () => {
  localStorage.theme = document.body.classList.contains('dark') ? 'light' : 'dark';
  setTheme(localStorage.theme === 'dark');
};
function toggleFocus() {
  const focused = document.body.classList.toggle('focused');
  $('#expand').innerHTML = focused ? '<i data-lucide="minimize-2"></i>' : '<i data-lucide="maximize-2"></i>';
  $('#expand').setAttribute('aria-pressed', focused);
  lucide.createIcons();
}
$('#expand').onclick = toggleFocus;
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('focused')) toggleFocus();
});
$('#download').onclick = () => {
  const link = document.createElement('a');
  const title = titleField.value.trim() || 'Untitled Note';
  link.download = title + '.txt';
  const contents = [title, 'Last edited: ' + $('time').textContent, '', editor.innerText, ...(window.boxTexts?.() || [])].join('\n');
  link.href = URL.createObjectURL(new Blob([contents], {type:'text/plain'}));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
const dialog = $('dialog');
const url = $('dialog input');
$('#share').onclick = () => {
  url.value = location.origin + '/';
  $('#copy').textContent = 'Copy link';
  dialog.showModal();
};
$('#close').onclick = () => dialog.close();
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(url.value);
    $('#copy').textContent = 'Copied';
  } catch {
    url.select();
    $('#copy').textContent = document.execCommand('copy') ? 'Copied' : 'Copy manually';
  }
};
