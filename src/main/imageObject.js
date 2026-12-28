// 图片对象：{ imgName: "img_xxx.png" }（运行时对象；脚本参数中以 JSON 字符串保存）。
const IMAGE_NAME_RE = /^[A-Za-z0-9_-]+\.png$/;

function isImageName(value) {
    return typeof value === 'string' && IMAGE_NAME_RE.test(value);
}

function isImageObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value) && isImageName(value.imgName);
}

// 兼容旧脚本：早期图片对象直接是纯文件名 img_xxx.png。
// 新数据统一使用 { imgName } 对象；解析时仅在图片上下文接受旧纯文件名。
function parseImageValue(value, { allowLegacy = true } = {}) {
    if (isImageObject(value)) return { ok: true, name: value.imgName, object: value };
    if (typeof value === 'string') {
        const text = value.trim();
        if (!text) return { ok: false, error: '图片对象为空' };
        if (text.startsWith('{')) {
            try {
                const parsed = JSON.parse(text);
                if (isImageObject(parsed)) return { ok: true, name: parsed.imgName, object: parsed };
            } catch (_) { /* fallthrough */ }
            return { ok: false, error: '图片对象格式不合法，应为 {"imgName":"img_xxx.png"}' };
        }
        if (allowLegacy && isImageName(text)) return { ok: true, name: text, legacy: true };
    }
    return { ok: false, error: '图片对象格式不合法，应为 {"imgName":"img_xxx.png"}' };
}

module.exports = {
    IMAGE_NAME_RE,
    isImageName,
    isImageObject,
    parseImageValue,
};
