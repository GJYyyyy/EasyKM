#!/usr/bin/env node
// EasyKM Skill 自检脚本：定位 EasyKM.exe 并调用其 CLI `doctor`，输出 JSON。
// 用法：node check-install.mjs [--exe <EasyKM.exe>] [--user-data-dir <目录>]
// 仅依赖 Node.js 内置模块（Node 18+），适用于任何能执行 Node 的 Agent/环境。
// 不会修改任何文件，也不会启动 EasyKM 实例（如需启动请运行 EasyKM.exe app start --hidden）。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillRoot = path.resolve(here, '..');
const repoRoot = path.resolve(skillRoot, '..', '..');

function parseArgs(argv) {
    const out = { exe: '', userDataDir: '' };
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (token === '--exe' && argv[i + 1]) out.exe = argv[++i];
        else if (token.startsWith('--exe=')) out.exe = token.slice('--exe='.length);
        else if (token === '--user-data-dir' && argv[i + 1]) out.userDataDir = argv[++i];
        else if (token.startsWith('--user-data-dir=')) out.userDataDir = token.slice('--user-data-dir='.length);
        else if (token === '--data-dir' && argv[i + 1]) out.userDataDir = argv[++i];
        else if (token === '--help' || token === '-h') out.help = true;
    }
    return out;
}

function compareVersionDesc(a, b) {
    const pa = String(a).split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
    const pb = String(b).split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i += 1) {
        const diff = (pb[i] || 0) - (pa[i] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

function findCandidates(override) {
    const list = [];
    const push = (value) => {
        if (!value) return;
        const resolved = path.resolve(String(value));
        if (!list.includes(resolved)) list.push(resolved);
    };
    if (override) push(override);
    if (process.env.EASYKM_EXE) push(process.env.EASYKM_EXE);

    // 仓库本地打包产物优先（开发/未安装场景，避免旧安装版把 --cli 当成普通启动）
    for (const dir of ['EasyKM-win32-x64', 'EasyKM-win32-arm64', 'EasyKM-win32-ia32']) {
        push(path.join(repoRoot, 'out', dir, 'EasyKM.exe'));
    }

    if (process.platform === 'win32') {
        const localAppData = process.env.LOCALAPPDATA || '';
        const installRoot = localAppData ? path.join(localAppData, 'EasyKM') : '';
        if (installRoot && fs.existsSync(installRoot)) {
            // 取版本号最高的 app-<版本>\EasyKM.exe（真正的应用入口，CLI 参数模式完整）
            const appDirs = fs.readdirSync(installRoot, { withFileTypes: true })
                .filter((entry) => entry.isDirectory() && /^app-/i.test(entry.name))
                .map((entry) => entry.name.replace(/^app-/i, '')) // 去掉前缀得到版本
                .sort(compareVersionDesc);
            for (const version of appDirs) {
                push(path.join(installRoot, `app-${version}`, 'EasyKM.exe'));
            }
            // Squirrel 根目录转发入口（会把参数转发给最新 app-<版本>\EasyKM.exe）
            push(path.join(installRoot, 'EasyKM.exe'));
        }
    }
    return list;
}

function extractJson(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (_) { /* 可能混有 Chromium 日志 */ }
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
        try { return JSON.parse(raw.slice(start, end + 1)); } catch (_) { /* ignore */ }
    }
    return null;
}

function runDoctor(exePath, userDataDir) {
    const args = ['--cli', 'doctor'];
    if (userDataDir) args.push('--user-data-dir', path.resolve(String(userDataDir)));
    const result = spawnSync(exePath, args, {
        encoding: 'utf8',
        timeout: 40000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const doctor = extractJson(result.stdout);
    return {
        exitCode: typeof result.status === 'number' ? result.status : null,
        error: result.error ? (result.error.message || String(result.error)) : '',
        doctor,
        stderrTail: String(result.stderr || '').trim().split(/\r?\n/).slice(-3).join('\n'),
    };
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        console.log(JSON.stringify({
            ok: true,
            usage: 'node check-install.mjs [--exe <EasyKM.exe>] [--user-data-dir <目录>]',
            note: '定位 EasyKM.exe 并调用其 CLI doctor；不会启动或修改 EasyKM',
        }, null, 2));
        return 0;
    }
    const candidates = findCandidates(args.exe);
    const existing = candidates.filter((p) => {
        try { return fs.statSync(p).isFile(); } catch (_) { return false; }
    });
    if (!existing.length) {
        console.log(JSON.stringify({
            ok: false,
            code: 'NOT_FOUND',
            error: '未找到 EasyKM.exe（含本机 CLI 的 3.6.0+ 构建）。请用 --exe 指定，或在仓库执行 electron-forge package 生成 out/EasyKM-win32-x64/EasyKM.exe',
            searched: candidates,
            repoRoot,
        }, null, 2));
        return 1;
    }
    const tried = [];
    for (const exePath of existing) {
        const run = runDoctor(exePath, args.userDataDir);
        tried.push({ exe: exePath, exitCode: run.exitCode, hasDoctorJson: !!run.doctor });
        if (run.doctor && typeof run.doctor === 'object' && 'checks' in run.doctor) {
            console.log(JSON.stringify({
                ok: run.doctor.ok !== false,
                ready: !!run.doctor.ready,
                running: !!run.doctor.running,
                exe: exePath,
                userDataDir: args.userDataDir ? path.resolve(String(args.userDataDir)) : undefined,
                doctor: run.doctor,
                hint: run.doctor.ready ? '' : 'EasyKM 未运行或控制接口不可用：先执行 EasyKM.exe app start --hidden，再重试',
            }, null, 2));
            return 0;
        }
    }
    console.log(JSON.stringify({
        ok: false,
        code: 'NO_CLI',
        error: '找到的 EasyKM.exe 未返回 doctor JSON（可能版本过旧不含 CLI）。请使用含本机控制接口的 3.6.0+ 打包产物',
        tried,
    }, null, 2));
    return 1;
}

process.exitCode = await main();
