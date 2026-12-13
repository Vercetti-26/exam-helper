const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('exam', {
  getState: () => ipcRenderer.invoke('exam:state'),
  select: index => ipcRenderer.invoke('exam:select', index),
  save: profile => ipcRenderer.invoke('exam:save', profile),
  toggleAnswer: () => ipcRenderer.invoke('exam:toggle-answer'),
  analyze: () => ipcRenderer.invoke('exam:analyze'),
  toggleSubjects: () => ipcRenderer.invoke('exam:subjects'),
  quit: () => ipcRenderer.invoke('exam:quit'),
  onUpdate: callback => ipcRenderer.on('exam:update', (_event, state) => callback(state)),
});
