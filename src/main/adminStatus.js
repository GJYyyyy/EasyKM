// 检测当前进程是否以管理员（提升的）令牌运行。
//
// 实现方式：调用 Windows 内置的 whoami /groups，读取当前进程令牌里的
// 强制完整性级别（Mandatory Integrity Level）SID：
//   S-1-16-8192  = Medium（普通权限，UAC 未提权）
//   S-1-16-12288 = High（已提权管理员）
//   S-1-16-16384 = System
// SID 是固定二进制标识，不受系统语言影响，比 net session 之类依赖服务的方式可靠。
//
// 进程完整性级别在运行期不会改变，因此只检测一次并缓存。
// 检测失败时保守地按“非管理员”处理，让界面给出风险提示而不是误报已提权。

const { execFileSync } = require('node:child_process')

const ELEVATED_SIDS = ['S-1-16-12288', 'S-1-16-16384']

let cached = null

function isAdmin() {
    if (cached !== null) return cached

    try {
        const output = execFileSync('whoami', ['/groups'], {
            encoding: 'utf8',
            timeout: 3000,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'ignore'],
        })
        cached = ELEVATED_SIDS.some((sid) => output.includes(sid))
    } catch (err) {
        cached = false
    }

    return cached
}

module.exports = { isAdmin };
