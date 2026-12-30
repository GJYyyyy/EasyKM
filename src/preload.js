const { contextBridge, ipcRenderer, webUtils } = require('electron')

// 键鼠控制 API：渲染进程 → 主进程 → C++ 子进程
// 无论底层是专用硬件还是 Win32 模拟，调用方式完全一致。
contextBridge.exposeInMainWorld('easykm', {
    setSelectedScript: (kind) => ipcRenderer.invoke('setSelectedScript', kind),
    configureScript: (kind, params) => ipcRenderer.invoke('configureScript', kind, params),
    startSelected: () => ipcRenderer.invoke('startSelected'),
    stopCurrent: () => ipcRenderer.invoke('stopCurrent'),

    // 录制
    setRecordingModalActive: (active) => ipcRenderer.invoke('recording:setModalActive', active),
    prepareRecording: (name, mode, delayMs) => ipcRenderer.invoke('recording:prepare', name, mode, delayMs),
    startRecording: (name, mode) => ipcRenderer.invoke('recording:start', name, mode),
    stopRecording: () => ipcRenderer.invoke('recording:stop'),
    createRecordedScript: (payload) => ipcRenderer.invoke('recording:create-script', payload),

    // 使用 AI：获取包含应用状态与 Skill 位置的提示词
    getAiPrompt: () => ipcRenderer.invoke('app:ai-prompt'),

    // 自定义脚本
    listCustomScripts: () => ipcRenderer.invoke('customScripts:list'),
    createCustomScript: (name) => ipcRenderer.invoke('customScripts:create', name),
    updateCustomScript: (id, patch) => ipcRenderer.invoke('customScripts:update', id, patch),
    removeCustomScript: (id) => ipcRenderer.invoke('customScripts:remove', id),
    listScriptImages: (scriptId) => ipcRenderer.invoke('customScripts:list-images', scriptId),
    readScriptImage: (scriptId, imageName) => ipcRenderer.invoke('customScripts:read-image', scriptId, imageName),

    // 脚本导入 / 导出
    exportScripts: (ids) => ipcRenderer.invoke('scripts:export-selected', ids),
    pickImportScripts: () => ipcRenderer.invoke('scripts:pick-import'),
    importScriptPaths: (paths) => ipcRenderer.invoke('scripts:import-paths', paths),
    commitScriptImport: (importId, decision) => ipcRenderer.invoke('scripts:commit-import', importId, decision),
    getPathForFile: (file) => webUtils.getPathForFile(file),

    // 脚本弹窗命令：渲染层显示 Modal 后把用户选择回传主进程
    respondCommandDialog: (id, payload) => ipcRenderer.invoke('command-dialog:respond', id, payload),
    onCommandDialogShow: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('command-dialog:show', listener);
        return () => ipcRenderer.removeListener('command-dialog:show', listener);
    },
    onCommandDialogCancel: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('command-dialog:cancel', listener);
        return () => ipcRenderer.removeListener('command-dialog:cancel', listener);
    },

    // 手动取色窗口
    openColorPicker: () => ipcRenderer.invoke('picker:open'),
    sampleColor: () => ipcRenderer.invoke('picker:sample'),

    // 窗口尺寸自适应：渲染层测量内容后请求主进程调整窗口
    resizeWindow: (width, height) => ipcRenderer.invoke('window:resize', width, height),

    // 启动提示（非管理员 Modal，每次进程启动仅消费一次）与以管理员重启
    getStartupNotice: () => ipcRenderer.invoke('app:startup-notice'),
    restartAsAdmin: () => ipcRenderer.invoke('app:restart-as-admin'),

    // 设置页
    getSettings: () => ipcRenderer.invoke('settings:get'),
    // 应用内更新（仅 Squirrel 安装版）
    getUpdateState: () => ipcRenderer.invoke('update:getState'),
    checkForUpdates: () => ipcRenderer.invoke('update:check'),
    installUpdate: () => ipcRenderer.invoke('update:install'),
    openReleasesPage: () => ipcRenderer.invoke('update:openReleases'),
    onUpdateState: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('update:state', listener);
        return () => ipcRenderer.removeListener('update:state', listener);
    },
    // 反馈与建议：应用内填表 → 系统默认浏览器打开预填 GitHub Issue
    openFeedbackDialog: () => ipcRenderer.invoke('feedback:open'),
    getFeedbackContext: () => ipcRenderer.invoke('feedback:getContext'),
    composeFeedback: (form) => ipcRenderer.invoke('feedback:compose', form),
    copyFeedback: (form) => ipcRenderer.invoke('feedback:copy', form),
    submitFeedback: (form) => ipcRenderer.invoke('feedback:submit', form),
    onOpenFeedback: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('feedback:open', listener);
        return () => ipcRenderer.removeListener('feedback:open', listener);
    },
    setHotkeys: (recordStartHotkey, recordStopHotkey, startHotkey, stopHotkey, pickerToggleHotkey) =>
        ipcRenderer.invoke('settings:setHotkeys', recordStartHotkey, recordStopHotkey, startHotkey, stopHotkey, pickerToggleHotkey),
    setBackend: (backend) => ipcRenderer.invoke('settings:setBackend', backend),
    respondBackendSwitchPrompt: (accept) => ipcRenderer.invoke('backend:respondSwitchPrompt', !!accept),
    onBackendSwitchPrompt: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('backend:switch-prompt', listener);
        return () => ipcRenderer.removeListener('backend:switch-prompt', listener);
    },
    // 脚本以 gbil 运行中硬件被拔出：提示是否切到 Win32 继续
    respondGbilLostPrompt: (accept) => ipcRenderer.invoke('backend:respondGbilLostPrompt', !!accept),
    onGbilLostPrompt: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('backend:gbil-lost-prompt', listener);
        return () => ipcRenderer.removeListener('backend:gbil-lost-prompt', listener);
    },
    onGbilLostCancelled: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('backend:gbil-lost-cancelled', listener);
        return () => ipcRenderer.removeListener('backend:gbil-lost-cancelled', listener);
    },
    chooseInstallDir: () => ipcRenderer.invoke('install:chooseDir'),
    migrateInstallDir: (targetDir) => ipcRenderer.invoke('install:migrate', targetDir),
    setHideWindowOnRun: (value) => ipcRenderer.invoke('settings:setHideWindowOnRun', !!value),
    setMaxRuntimeHours: (hours) => ipcRenderer.invoke('settings:setMaxRuntimeHours', hours),
    setLogEnabled: (value) => ipcRenderer.invoke('settings:setLogEnabled', !!value),
    setLogPort: (port) => ipcRenderer.invoke('settings:setLogPort', port),
    setCommandViewMode: (mode) => ipcRenderer.invoke('settings:setCommandViewMode', mode),
    setAutoStart: (value) => ipcRenderer.invoke('settings:setAutoStart', !!value),
    setOcrEngine: (engine) => ipcRenderer.invoke('settings:setOcrEngine', engine),
    setImageMatchEngine: (engine) => ipcRenderer.invoke('settings:setImageMatchEngine', engine),
    chooseScriptsDir: () => ipcRenderer.invoke('scriptsDir:choose'),
    resetScriptsDir: () => ipcRenderer.invoke('scriptsDir:resetDefault'),
    onScriptsDirChanged: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('scriptsDir:changed', listener);
        return () => ipcRenderer.removeListener('scriptsDir:changed', listener);
    },
    // 本地 CLI / 控制接口改动脚本列表或选中项后通知界面刷新
    onScriptsChanged: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('scripts:changed', listener);
        return () => ipcRenderer.removeListener('scripts:changed', listener);
    },
    // 脚本目录 JSON 被外部修改/删除/损坏时由主进程推送变更列表，界面实时刷新。
    onScriptsExternalChanged: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('scripts:external-changed', listener);
        return () => ipcRenderer.removeListener('scripts:external-changed', listener);
    },
    onSelectionChanged: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('selection:changed', listener);
        return () => ipcRenderer.removeListener('selection:changed', listener);
    },
    onSettingsChanged: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('settings:changed', listener);
        return () => ipcRenderer.removeListener('settings:changed', listener);
    },
    onScriptFinished: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('script:finished', listener);
        return () => ipcRenderer.removeListener('script:finished', listener);
    },
    // 主进程主动推送：托盘「设置」跳转、脚本运行态变化
    onNavigateSettings: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('navigate:settings', listener);
        return () => ipcRenderer.removeListener('navigate:settings', listener);
    },
    onNavigateRecord: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('navigate:record', listener);
        return () => ipcRenderer.removeListener('navigate:record', listener);
    },
    onScriptRunningChanged: (callback) => {
        const listener = (_event, running) => callback(running);
        ipcRenderer.on('script-running-changed', listener);
        return () => ipcRenderer.removeListener('script-running-changed', listener);
    },
    onScriptCountdown: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('script:countdown', listener);
        return () => ipcRenderer.removeListener('script:countdown', listener);
    },
    onRecordingStartHotkey: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('recording:start-hotkey', listener);
        return () => ipcRenderer.removeListener('recording:start-hotkey', listener);
    },
    onRecordingCountdown: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('recording:countdown', listener);
        return () => ipcRenderer.removeListener('recording:countdown', listener);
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
    // 取色窗口：虚拟桌面尺寸（未截屏时整体视图占位比例）
    getPickerScreenInfo: () => ipcRenderer.invoke('picker:screenInfo'),
    // 取色窗口：截屏（每次调用都重新抓屏，覆盖上一次快照）
    capturePickerScreen: () => ipcRenderer.invoke('picker:capture'),
    // 取色窗口「取区域取图片」：把选中的屏幕区域从定格截屏裁成 PNG（临时图片），返回文件名与图片对象
    savePickerRegionImage: (region) => ipcRenderer.invoke('picker:saveRegionImage', region),
    // 取色窗口：在截屏快照上移动准星（渲染层方向键 / 方向按钮调用）
    nudgePicker: (dx, dy) => ipcRenderer.invoke('picker:nudge', dx, dy),
    // 取色窗口：点击整体视图把准星定位到对应屏幕坐标
    movePickerTo: (x, y) => ipcRenderer.invoke('picker:moveTo', x, y),
    // 取色窗口：目标窗口列表 / 当前目标信息 / 切换目标 / 窗口控制（激活、移动、状态、关闭）
    listPickerWindows: () => ipcRenderer.invoke('picker:listWindows'),
    getPickerWindowInfo: () => ipcRenderer.invoke('picker:windowInfo'),
    setPickerTarget: (hwnd) => ipcRenderer.invoke('picker:setTarget', hwnd),
    pickerWindowAction: (action, payload) => ipcRenderer.invoke('picker:windowAction', action, payload),
    // 取色窗口：主进程推送截屏态采样结果（含坐标/颜色/放大镜像素矩阵/整体视图）
    onPickerState: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on('picker:state', listener);
        return () => ipcRenderer.removeListener('picker:state', listener);
    },
})