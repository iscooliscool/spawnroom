const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const listen = ch => fn => { const f = (_e, ...a) => fn(...a); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };
contextBridge.exposeInMainWorld('sr', {
  info: () => call('info'),
  settings: { get: () => call('settings:get'), set: v => call('settings:set', v) },
  rooms: { list: () => call('rooms:list'), read: id => call('rooms:read', id), write: (id, json, thumb) => call('rooms:write', id, json, thumb), trash: id => call('rooms:trash', id) },
  chats: { list: room => call('chats:list', room), read: (room, id) => call('chats:read', room, id), write: (room, id, json, title) => call('chats:write', room, id, json, title), remove: (room, id) => call('chats:remove', room, id) },
  objects: { read: () => call('objects:read'), write: json => call('objects:write', json) },
  file: { open: () => call('file:open'), save: (name, kind, data) => call('file:save', name, kind, data), pdf: (name, html) => call('file:pdf', name, html), pathOf: f => webUtils.getPathForFile(f) },
  key: { status: () => call('key:status'), set: k => call('key:set', k), fromFile: () => call('key:file'), remove: () => call('key:remove'), reveal: () => call('key:reveal') },
  claude: { turn: req => call('claude:turn', req), stop: id => call('claude:stop', id), onEvent: listen('claude:event') },
  link: url => call('link', url),
  titlebar: colors => call('titlebar', colors),
  onOpenFile: listen('open-file'),
  onFlush: listen('flush'), flushed: () => ipcRenderer.send('flushed')
});
