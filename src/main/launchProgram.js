// 启动程序命令的主进程实现。
// 目标：尽量接近用户在资源管理器里双击的行为——
// - exe/com 无参数且无工作目录时走 shell.openPath（失败再退回系统 Shell）；带参数或工作目录时
//   以独立进程 spawn 启动，默认工作目录取程序所在目录；
// - 非 exe 文件（文档、.chm、快捷方式、批处理、目录等）与 URL 交给系统 Shell（PowerShell
//   Start-Process，ShellExecute 语义），由系统按文件关联找到默认打开程序（例如 .chm → hh.exe）；
//   实测 Electron shell.openPath 在 Windows 上对 .chm 会返回 "Failed to open path"，不能作为主路径；
// - 不等待被启动的程序退出，脚本继续执行；
// - 启动前校验路径/工作目录，失败时返回明确错误，由脚本层报错中止。
const { shell } = require('electron/main');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const URL_SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;
const EXECUTABLE_RE = /\.(exe|com)$/i;
const SHORTCUT_RE = /\.lnk$/i;
const NON_PROGRAM_FILE_RE = /\.(lnk|bat|cmd|ps1|vbs|js|msi|url|pdf|docx?|xlsx?|pptx?|txt)$/i;

function stripWrappingQuotes(text) {
    const trimmed = String(text ?? '').trim();
    if (trimmed.length >= 2
        && ((trimmed.startsWith('"') && trimmed.endsWith('"'))
            || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
        return trimmed.slice(1, -1).trim();
    }
    return trimmed;
}

// 解析启动参数文本：支持双引号包裹的完整参数，其余按空白拆分。
function parseArgumentString(text) {
    const source = String(text ?? '');
    const args = [];
    let current = '';
    let inQuote = false;
    let started = false;
    for (let i = 0; i < source.length; i += 1) {
        const ch = source[i];
        if (ch === '"') {
            inQuote = !inQuote;
            started = true;
            continue;
        }
        if (!inQuote && /\s/.test(ch)) {
            if (started) {
                args.push(current);
                current = '';
                started = false;
            }
            continue;
        }
        current += ch;
        started = true;
    }
    if (started) args.push(current);
    return args;
}

function quotePowerShell(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

async function runPowerShellStart(launchTarget, extraArgs, cwd) {
    const parts = [
        `Start-Process -FilePath ${quotePowerShell(launchTarget)}`,
    ];
    if (extraArgs) parts.push(`-ArgumentList ${quotePowerShell(extraArgs)}`);
    if (cwd) parts.push(`-WorkingDirectory ${quotePowerShell(cwd)}`);
    // Start-Process 失败（无关联程序、目标无法打开等）时必须让 PowerShell 以非 0 退出，
    // 否则默认只写错误流、退出码仍为 0，会被误判为启动成功。
    const command = `$ErrorActionPreference = 'Stop'; ${parts.join(' ')}`;
    const encoded = Buffer.from(command, 'utf16le').toString('base64');
    return await new Promise((resolve) => {
        let stderr = '';
        let settled = false;
        const child = spawn(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
            { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
        );
        const finish = (ret) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(ret);
        };
        const timer = setTimeout(() => finish({ ok: true }), 8000);
        child.stderr.on('data', (chunk) => {
            if (stderr.length < 4096) stderr += chunk.toString();
        });
        child.on('error', (err) => finish({ ok: false, error: err.message || String(err) }));
        child.on('close', (code) => {
            if (code === 0) finish({ ok: true });
            else finish({ ok: false, error: stderr.trim() || `PowerShell 退出码 ${code}` });
        });
    });
}

async function launchProgram(input = {}) {
    const target = stripWrappingQuotes(input.programPath);
    if (!target) return { ok: false, error: '请填写程序路径' };
    const extraArgs = String(input.args ?? '').trim();
    const cwdRaw = stripWrappingQuotes(input.workingDir);
    const isUrl = !/^[A-Za-z]:[\\/]/.test(target) && URL_SCHEME_RE.test(target);

    let cwd = '';
    if (cwdRaw) {
        cwd = path.resolve(cwdRaw);
        try {
            if (!fs.statSync(cwd).isDirectory()) {
                return { ok: false, error: `工作目录不是文件夹：${cwd}` };
            }
        } catch (_) {
            return { ok: false, error: `工作目录不存在：${cwd}` };
        }
    }

    let launchTarget = target;
    if (!isUrl) {
        const resolved = path.isAbsolute(target) ? target : path.resolve(cwd || process.cwd(), target);
        if (!fs.existsSync(resolved)) {
            return { ok: false, error: `程序或文件不存在：${target}` };
        }
        launchTarget = resolved;
    }

    try {
        const isExecutable = !isUrl && EXECUTABLE_RE.test(launchTarget);

        // exe/com：无参数且无工作目录时按资源管理器双击语义交给 shell.openPath；失败再退回系统 Shell。
        if (isExecutable && !extraArgs && !cwd) {
            const errorMessage = await shell.openPath(launchTarget);
            if (!errorMessage) return { ok: true, value: launchTarget };
            const ret = await runPowerShellStart(launchTarget, extraArgs, cwd);
            if (ret.ok) return { ok: true, value: launchTarget };
            return { ok: false, error: `启动失败：${errorMessage || ret.error || '未知错误'}` };
        }

        if (isExecutable) {
            // 指定了参数或工作目录时直接以独立进程启动可执行文件；
            // 未指定工作目录时默认取程序所在目录，贴近资源管理器双击启动的行为。
            const args = parseArgumentString(extraArgs);
            const child = spawn(launchTarget, args, {
                cwd: cwd || path.dirname(launchTarget),
                detached: true,
                stdio: 'ignore',
                windowsHide: false,
            });
            await new Promise((resolve, reject) => {
                let settled = false;
                const done = (err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (err) reject(err);
                    else resolve();
                };
                const timer = setTimeout(() => done(), 150);
                child.once('error', (err) => done(err));
                child.once('spawn', () => done());
            });
            child.unref();
            return { ok: true, value: launchTarget };
        }

        if (isUrl && !extraArgs && !cwd) {
            await shell.openExternal(launchTarget);
            return { ok: true, value: launchTarget };
        }

        // 非 exe 文件（.chm、.pdf、.docx 等文档、快捷方式、批处理、目录）以及带参数或工作目录的
        // 链接/快捷方式：统一交给系统 Shell（PowerShell Start-Process，即 ShellExecute 语义），
        // 让系统按文件关联找到默认打开程序（如 .chm → hh.exe）。
        const ret = await runPowerShellStart(launchTarget, extraArgs, cwd);
        if (ret.ok) return { ok: true, value: launchTarget };

        // PowerShell 不可用时，无参数、无工作目录再退回 shell.openPath 兜底。
        if (!extraArgs && !cwd) {
            const errorMessage = await shell.openPath(launchTarget);
            if (!errorMessage) return { ok: true, value: launchTarget };
            return { ok: false, error: `启动失败：${ret.error || errorMessage || '未知错误'}` };
        }
        return { ok: false, error: `启动失败：${ret.error || '未知错误'}` };
    } catch (err) {
        return { ok: false, error: `启动失败：${err?.message || err}` };
    }
}

// ── 查询程序是否已启动 ─────────────────────────────────────
// 判断方式：把输入解析为进程映像名（如 notepad.exe），再用系统 tasklist 查询进程是否在运行。
// 支持 exe/com 路径、指向 exe/com 的快捷方式（.lnk），或直接填写进程名（可省略 .exe）。
// 只按进程映像名匹配（同一映像名不同路径的进程视为已启动）；文档、批处理、URL 等无唯一进程名，不在此命令范围。
function normalizeImageName(raw) {
    const name = String(raw ?? '').trim().toLowerCase();
    if (!name || /[\\/:*?"<>|]/.test(name)) return '';
    if (EXECUTABLE_RE.test(name)) return name;
    if (path.extname(name)) return '';
    return `${name}.exe`;
}

function queryTaskList(imageName) {
    return new Promise((resolve) => {
        const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
        const absolute = path.join(systemRoot, 'System32', 'tasklist.exe');
        const command = fs.existsSync(absolute) ? absolute : 'tasklist.exe';
        execFile(
            command,
            ['/NH', '/FO', 'CSV', '/FI', `IMAGENAME eq ${imageName}`],
            { windowsHide: true, timeout: 5000, maxBuffer: 256 * 1024 },
            (error, stdout, stderr) => {
                if (error && !stdout) {
                    const detail = String(stderr || error.message || '').trim();
                    resolve({ ok: false, error: detail || '调用 tasklist 查询进程失败' });
                    return;
                }
                const target = imageName.toLowerCase();
                const running = String(stdout || '').split(/\r?\n/).some((line) => {
                    const matched = /^"([^"]+)"/.exec(line);
                    return matched && matched[1].trim().toLowerCase() === target;
                });
                resolve({ ok: true, value: running });
            },
        );
    });
}

async function isProgramRunning(input = {}) {
    const raw = stripWrappingQuotes(input.programPath ?? input.processName ?? '');
    if (!raw) return { ok: false, error: '请填写程序路径或进程名' };

    let imageName = '';
    const looksLikePath = /[\\/]/.test(raw) || /^[A-Za-z]:/.test(raw) || NON_PROGRAM_FILE_RE.test(raw);
    if (looksLikePath) {
        const resolved = path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
        let stat;
        try {
            stat = fs.statSync(resolved);
        } catch (_) {
            return { ok: false, error: `程序或文件不存在：${raw}` };
        }
        if (stat.isDirectory()) return { ok: false, error: `这是文件夹而不是程序：${resolved}` };
        if (EXECUTABLE_RE.test(resolved)) {
            imageName = normalizeImageName(path.basename(resolved));
        } else if (SHORTCUT_RE.test(resolved)) {
            if (typeof shell.readShortcutLink !== 'function') {
                return { ok: false, error: '当前环境无法读取快捷方式，请直接填写进程名' };
            }
            let target = '';
            try {
                const detail = shell.readShortcutLink(resolved);
                target = String(detail?.target ?? '').trim();
            } catch (err) {
                return { ok: false, error: `读取快捷方式失败：${err?.message || err}` };
            }
            imageName = normalizeImageName(path.basename(target));
            if (!imageName) {
                return { ok: false, error: `快捷方式目标不是 .exe/.com 程序：${target || '未知'}` };
            }
        } else {
            return { ok: false, error: '仅支持查询 .exe/.com 程序、其快捷方式或直接填写进程名（如 notepad.exe）' };
        }
    } else {
        imageName = normalizeImageName(raw);
        if (!imageName) return { ok: false, error: `进程名不合法：${raw}` };
    }
    if (!imageName) return { ok: false, error: `无法解析进程名：${raw}` };
    return await queryTaskList(imageName);
}

module.exports = { launchProgram, isProgramRunning, parseArgumentString, stripWrappingQuotes };
