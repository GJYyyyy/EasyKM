const { app, BrowserWindow, ipcMain, Menu } = require('electron/main')
const path = require('node:path')

// 判断是否是 Squirrel 安装器的启动事件，如果是，则退出应用程序
if (require('electron-squirrel-startup')) {
    app.quit();
} else {

    Menu.setApplicationMenu(null); // 隐藏菜单栏

    const createWindow = () => {
        const win = new BrowserWindow({
            width: 800,
            height: 600,
            webPreferences: {
                preload: path.join(__dirname, 'preload.js')
            }
        })

        win.loadFile(path.join(__dirname, './renderer/index.html'))
    }

    app.whenReady().then(() => {
        createWindow()

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                createWindow()
            }
        })
    })

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') {
            app.quit()
        }
    })
}
