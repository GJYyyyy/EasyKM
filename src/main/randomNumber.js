// 随机数命令：按指定小数位数在闭区间 [minValue, maxValue] 内均匀生成随机数。
//
// 精度处理：不使用 min + Math.random() * (max - min) 这类浮点算式，而是把区间端点
// 按 10^decimals 精确换算成整数刻度（端点的小数位超过 decimals 时向内取整），
// 在整数刻度上用 crypto.randomInt 均匀取随机整数，再除以 10^decimals 还原为小数。
// 一次 IEEE-754 正确舍入的除法结果与 JavaScript 解析同字面量十进制小数的结果一致
// （例如 3 / 10 === 0.3），因此结果与条件里输入的固定值 0.3 用 == / === 比较都相等，
// 不会出现 0.30000000000000004 这类误差。

const crypto = require('node:crypto');

const MAX_DECIMALS = 10;
// crypto.randomInt(min, max) 要求 max - min <= 2^48 - 1。
const MAX_RANDOM_SPAN = (1n << 48n) - 1n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = -MAX_SAFE_BIGINT;

// 把十进制数值解析为 sign × digits × 10^exp（digits 为非负整数，不丢精度）。
function parseDecimalParts(value, label) {
    if (value === undefined || value === null || value === '') {
        return { ok: false, error: `请填写${label}` };
    }
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
        return { ok: false, error: `${label}必须是有效数字` };
    }
    const text = typeof value === 'number' ? String(value) : String(value).trim();
    const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(text);
    if (!match) {
        return { ok: false, error: `${label}必须是有效数字` };
    }
    const sign = match[1] === '-' ? -1 : 1;
    const intPart = match[2] || '';
    const fracPart = match[3] !== undefined ? match[3] : (match[4] || '');
    const exponent = match[5] ? Number(match[5]) : 0;
    const digitsText = (intPart + fracPart).replace(/^0+/, '');
    if (!digitsText) {
        return { ok: true, sign: 1, digits: 0n, exp: 0 };
    }
    if (!Number.isFinite(exponent) || Math.abs(exponent) > 400) {
        return { ok: false, error: `${label}超出可处理范围` };
    }
    return {
        ok: true,
        sign,
        digits: BigInt(digitsText),
        exp: exponent - fracPart.length,
    };
}

// 计算 value × 10^decimals 的整数刻度：mode='ceil' 向上取整、mode='floor' 向下取整。
function scaledBound(parts, decimals, mode) {
    if (parts.digits === 0n) return 0n;
    const power = parts.exp + decimals;
    let absScaled;
    let hasRemainder = false;
    if (power >= 0) {
        absScaled = parts.digits * (10n ** BigInt(power));
    } else {
        const divisor = 10n ** BigInt(-power);
        absScaled = parts.digits / divisor;
        hasRemainder = (parts.digits % divisor) !== 0n;
    }
    if (hasRemainder) {
        // 正数：ceil 远离 0（加 1）、floor 靠近 0；负数相反。
        const roundAwayFromZero = mode === 'ceil' ? parts.sign > 0 : parts.sign < 0;
        if (roundAwayFromZero) absScaled += 1n;
    }
    if (absScaled === 0n) return 0n;
    return parts.sign < 0 ? -absScaled : absScaled;
}

/**
 * 生成随机数。
 * @param {object} params { minValue, maxValue, decimals }
 * @param {object} [options] { randomInt } 仅测试时注入；默认使用 crypto.randomInt
 * @returns {{ok:true,value:number}|{ok:false,error:string}}
 */
function generateRandomNumber(params, options = {}) {
    const p = params && typeof params === 'object' ? params : {};
    // 省略参数时按命令默认范围 0~10、小数位 0（整数）处理，兼容手写或旧版脚本。
    const decimalsRaw = p.decimals === undefined || p.decimals === null || p.decimals === '' ? 0 : p.decimals;
    const decimals = Number(decimalsRaw);
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
        return { ok: false, error: `随机数小数位数必须是 0 到 ${MAX_DECIMALS} 的整数` };
    }

    const minRaw = p.minValue === undefined || p.minValue === null || p.minValue === '' ? 0 : p.minValue;
    const maxRaw = p.maxValue === undefined || p.maxValue === null || p.maxValue === '' ? 10 : p.maxValue;
    const minParts = parseDecimalParts(minRaw, '随机数最小值');
    if (!minParts.ok) return minParts;
    const maxParts = parseDecimalParts(maxRaw, '随机数最大值');
    if (!maxParts.ok) return maxParts;
    if (Number(minRaw) > Number(maxRaw)) {
        return { ok: false, error: '随机数最小值不能大于最大值' };
    }

    const lower = scaledBound(minParts, decimals, 'ceil');
    const upper = scaledBound(maxParts, decimals, 'floor');
    if (lower > upper) {
        return { ok: false, error: `在指定范围内没有可用的小数位数为 ${decimals} 的数值` };
    }
    // 给 crypto.randomInt(min, maxExclusive) 的上下界必须是安全整数，且 maxExclusive = upper + 1 也需安全。
    if (lower < MIN_SAFE_BIGINT || upper >= MAX_SAFE_BIGINT) {
        return { ok: false, error: '随机数范围超出安全整数精度范围，请缩小范围或减少小数位数' };
    }
    const span = upper - lower + 1n;
    if (span > MAX_RANDOM_SPAN) {
        return { ok: false, error: '随机数可选范围过大，请缩小最小值与最大值的差距或减少小数位数' };
    }

    const randomInt = typeof options.randomInt === 'function' ? options.randomInt : crypto.randomInt;
    const lowNumber = Number(lower);
    const highNumber = Number(upper);
    const picked = randomInt(lowNumber, highNumber + 1);
    if (!Number.isInteger(picked) || picked < lowNumber || picked > highNumber) {
        return { ok: false, error: '随机数生成失败' };
    }

    if (decimals === 0) return { ok: true, value: picked };
    const factor = Number(10n ** BigInt(decimals));
    return { ok: true, value: picked / factor };
}

module.exports = { generateRandomNumber, MAX_DECIMALS };
