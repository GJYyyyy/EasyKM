const { contextBridge, ipcRenderer } = require('electron')

// 键鼠控制 API：渲染进程 → 主进程 → C++ 子进程
// 无论底层是专用硬件还是 Win32 模拟，调用方式完全一致。
contextBridge.exposeInMainWorld('easykm', {
    setSelectedScript: (kind) => ipcRenderer.invoke('setSelectedScript', kind),
    configureScript: (kind, params) => ipcRenderer.invoke('configureScript', kind, params),
    startSelected: () => ipcRenderer.invoke('startSelected'),
    stopCurrent: () => ipcRenderer.invoke('stopCurrent'),

    // 录制
    setRecordingModalActive: (active) => ipcRenderer.invoke('recording:setModalActive', active),
    startRecording: (name) => ipcRenderer.invoke('recording:start', name),
    stopRecording: () => ipcRenderer.invoke('recording:stop'),

    // 自定义脚本
    listCustomScripts: () => ipcRenderer.invoke('customScripts:list'),
    createCustomScript: (name) => ipcRenderer.invoke('customScripts:create', name),
    updateCustomScript: (source, id, patch) => ipcRenderer.invoke('customScripts:update', source, id, patch),
    removeCustomScript: (source, id) => ipcRenderer.invoke('customScripts:remove', source, id),

    // 窗口尺寸自适应：渲染层测量内容后请求主进程调整窗口
    resizeWindow: (width, height) => ipcRenderer.invoke('window:resize', width, height),

    // 设置页
    getSettings: () => ipcRenderer.invoke('settings:get'),
    setHotkeys: (recordStartHotkey, recordStopHotkey, startHotkey, stopHotkey) =>
        ipcRenderer.invoke('settings:setHotkeys', recordStartHotkey, recordStopHotkey, startHotkey, stopHotkey),
    setBackend: (backend) => ipcRenderer.invoke('settings:setBackend', backend),
    // 主进程主动推送：托盘「设置」跳转、脚本运行态变化
    onNavigateSettings: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('navigate:settings', listener);
        return () => ipcRenderer.removeListener('navigate:settings', listener);
    },
    onScriptRunningChanged: (callback) => {
        const listener = (_event, running) => callback(running);
        ipcRenderer.on('script-running-changed', listener);
        return () => ipcRenderer.removeListener('script-running-changed', listener);
    },
    onRecordingStartHotkey: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('recording:start-hotkey', listener);
        return () => ipcRenderer.removeListener('recording:start-hotkey', listener);
    },
    onRecordingStarted: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('recording:started', listener);
        return () => ipcRenderer.removeListener('recording:started', listener);
    },
    onRecordingFinished: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('recording:finished', listener);
        return () => ipcRenderer.removeListener('recording:finished', listener);
    },
    // 未选中脚本却尝试启动时，主进程推送的提示
    onStartRejected: (callback) => {
        const listener = (_event, message) => callback(message);
        ipcRenderer.on('start-rejected', listener);
        return () => ipcRenderer.removeListener('start-rejected', listener);
    },
})