const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('versions', {
    node: () => process.versions.node,
    chrome: () => process.versions.chrome,
    electron: () => process.versions.electron,
    // 除函数之外，我们也可以暴露变量
})

// 键鼠控制 API：渲染进程 → 主进程 → C++ 子进程
// 无论底层是专用硬件还是 Win32 模拟，调用方式完全一致。
contextBridge.exposeInMainWorld('easykm', {
    invoke: (method, params) => ipcRenderer.invoke('native:invoke', method, params),
    status: () => ipcRenderer.invoke('native:status'),
})