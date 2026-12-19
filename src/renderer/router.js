import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from './views/HomeView.vue'
import MouseView from './views/MouseView.vue'
import KeyboardView from './views/KeyboardView.vue'
import SettingsView from './views/SettingsView.vue'
import CustomScriptsView from './views/CustomScriptsView.vue'
import ColorPickerView from './views/ColorPickerView.vue'

// Electron 打包后用 file:// 加载，hash 模式才能正常刷新与前进后退
const router = createRouter({
    history: createWebHashHistory(),
    routes: [
        { path: '/', name: 'home', component: HomeView },
        { path: '/mouse', name: 'mouse', component: MouseView },
        { path: '/keyboard', name: 'keyboard', component: KeyboardView },
        { path: '/settings', name: 'settings', component: SettingsView },
        { path: '/custom', name: 'custom', component: CustomScriptsView },
        { path: '/picker', name: 'picker', component: ColorPickerView },
    ],
})

export default router
