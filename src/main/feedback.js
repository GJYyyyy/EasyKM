// 应用内反馈：生成 GitHub Issue 的标题、正文与预填链接。
// 只在这里组装文本与 URL，不在这里发起网络请求或写入 GitHub。
// 隐私边界：诊断信息只包含版本、系统、后端与识别引擎等非敏感字段，
// 不包含脚本内容、文件路径、日志或账号信息。

const FEEDBACK_REPO = 'GJYyyyy/EasyKM';
const REPO_URL = `https://github.com/${FEEDBACK_REPO}`;
const ISSUE_NEW_URL = `${REPO_URL}/issues/new`;

const MAX_CONTENT_LENGTH = 4000;
const MAX_CONTACT_LENGTH = 200;
// 浏览器/GitHub 对超长 URL 可能截断或返回 414；超过阈值时改为只预填标题并复制正文。
const MAX_PREFILL_URL_LENGTH = 6500;

const FEEDBACK_TYPES = {
    experience: '使用体验',
    problem: '问题反馈',
    suggestion: '功能建议',
};

function normalizeType(type) {
    return Object.prototype.hasOwnProperty.call(FEEDBACK_TYPES, type) ? type : 'experience';
}

function normalizeText(value, maxLength) {
    let text = typeof value === 'string' ? value : '';
    text = text.replace(/\r\n?/g, '\n').trim();
    if (text.length > maxLength) text = text.slice(0, maxLength);
    return text;
}

function firstLineSnippet(content, maxChars = 48) {
    const line = content.split('\n').map((item) => item.trim()).find(Boolean) || '反馈';
    const chars = Array.from(line);
    if (chars.length <= maxChars) return line;
    return `${chars.slice(0, maxChars).join('')}…`;
}

function backendLabel(value) {
    if (value === 'gbil') return '专用硬件（gbil）';
    if (value === 'win32') return 'Win32 模拟';
    return value ? String(value) : '未知';
}

function ocrEngineLabel(value) {
    if (value === 'windows') return 'Windows 内置 OCR';
    if (value === 'tesseract') return 'Tesseract 5';
    return value ? String(value) : '未知';
}

function imageEngineLabel(value) {
    if (value === 'opencv') return 'OpenCV';
    if (value === 'native') return '自研 NCC';
    return value ? String(value) : '未知';
}

function installTypeLabel(value) {
    if (value === 'install') return 'Setup 安装版';
    if (value === 'portable') return '免安装 zip 版';
    if (value === 'dev') return '开发模式';
    return value ? String(value) : '';
}

// 把主进程采集到的诊断字段整理成 Markdown 列表。入参是纯数据对象，便于单测。
function buildDiagnostics(raw = {}) {
    const lines = [];
    if (raw.appVersion) lines.push(`- 应用版本：v${raw.appVersion}`);
    if (raw.os) lines.push(`- 操作系统：${raw.os}`);
    if (raw.installType) lines.push(`- 版本类型：${installTypeLabel(raw.installType)}`);
    if (raw.backend) {
        const hardware = raw.hardware === true ? '已连接' : (raw.hardware === false ? '未检测到' : '');
        lines.push(`- 当前运行后端：${backendLabel(raw.backend)}${hardware ? `（gbil 硬件：${hardware}）` : ''}`);
    }
    if (raw.backendPreference) lines.push(`- 后端偏好：${backendLabel(raw.backendPreference)}`);
    if (raw.ocrEngine) lines.push(`- 文字识别引擎：${ocrEngineLabel(raw.ocrEngine)}`);
    if (raw.imageMatchEngine) lines.push(`- 图片识别引擎：${imageEngineLabel(raw.imageMatchEngine)}`);
    return lines.join('\n');
}

function buildFeedbackIssue(input = {}, context = {}) {
    const type = normalizeType(input.type);
    const typeLabel = FEEDBACK_TYPES[type];
    const rawContent = typeof input.content === 'string' ? input.content : '';
    if (rawContent.length > MAX_CONTENT_LENGTH) {
        return { ok: false, error: `反馈内容不能超过 ${MAX_CONTENT_LENGTH} 个字符` };
    }
    const content = normalizeText(rawContent, MAX_CONTENT_LENGTH);
    if (!content) {
        return { ok: false, error: '请填写反馈内容' };
    }
    const contact = normalizeText(input.contact, MAX_CONTACT_LENGTH);
    const includeDiagnostics = input.includeDiagnostics === undefined ? true : !!input.includeDiagnostics;
    const diagnosticsText = includeDiagnostics
        ? (typeof context.diagnosticsText === 'string'
            ? context.diagnosticsText.trim()
            : buildDiagnostics(context.diagnostics || {}))
        : '';

    const title = `[${typeLabel}] ${firstLineSnippet(content)}`;
    const sections = [
        '### 反馈类型',
        '',
        typeLabel,
        '',
        '### 反馈内容',
        '',
        content,
    ];
    if (contact) {
        sections.push('', '### 联系方式（可选）', '', contact);
    }
    if (includeDiagnostics && diagnosticsText) {
        sections.push('', '### 诊断信息（自动生成）', '', diagnosticsText);
    }
    sections.push('', '---', '', `来自 EasyKM${context.appVersion ? ` v${context.appVersion}` : ''} 应用内反馈`);
    const body = `${sections.join('\n')}\n`;

    const titleOnlyUrl = `${ISSUE_NEW_URL}?title=${encodeURIComponent(title)}`;
    const fullUrl = `${ISSUE_NEW_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
    const tooLong = fullUrl.length > MAX_PREFILL_URL_LENGTH;
    return {
        ok: true,
        type,
        typeLabel,
        title,
        body,
        url: tooLong ? titleOnlyUrl : fullUrl,
        titleOnlyUrl,
        fullUrl,
        urlLength: fullUrl.length,
        tooLong,
        copyText: `${title}\n\n${body}`,
    };
}

module.exports = {
    FEEDBACK_REPO,
    REPO_URL,
    ISSUE_NEW_URL,
    MAX_CONTENT_LENGTH,
    MAX_CONTACT_LENGTH,
    MAX_PREFILL_URL_LENGTH,
    FEEDBACK_TYPES,
    buildDiagnostics,
    buildFeedbackIssue,
};
