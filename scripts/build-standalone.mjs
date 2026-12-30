// 把分层 Skill 合并成一个可直接上传给聊天式 AI 的单文件文档。
// 用法：node scripts/build-standalone.mjs
// 输出：skills/easykm/SKILL-standalone.md
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillDir = path.join(root, 'skills', 'easykm');
const output = path.join(skillDir, 'SKILL-standalone.md');

const parts = [
    { file: 'SKILL.md', title: '主手册（SKILL.md）', stripFrontmatter: true },
    { file: 'references/script-json-generation.md', title: '从对话生成 JSON 脚本规范（script-json-generation.md）' },
    { file: 'references/script-authoring.md', title: '脚本编写指南（script-authoring.md）' },
    { file: 'references/commands.md', title: '命令字段参考（commands.md，自动生成）' },
    { file: 'references/cli.md', title: 'CLI 参考（cli.md）' },
];

const header = [
    '# EasyKM 单文件使用手册（供不支持自动读取关联文件的聊天式 AI 使用）',
    '',
    '> 本文件由 `node scripts/build-standalone.mjs` 合并 `SKILL.md` 与 `references/` 下全部说明文档自动生成，请勿手工修改。',
    '> 支持自动按需读取文件的 Agent（如 Claude Code、WorkBuddy）请使用分层版 `SKILL.md` + `references/`，避免一次加载全部内容。',
    '> **从用户对话生成脚本文件时，必须以本文件的「从对话生成 JSON 脚本规范」为准，输出应用内保存的原生脚本记录 JSON**（根字段 `id/name/createdAt/updatedAt/settings/commands`，不要 `format/version/script` 嵌套）。',
    '',
    '---',
    '',
].join('\n');

const sections = parts.map((part, index) => {
    const raw = fs.readFileSync(path.join(skillDir, part.file), 'utf8');
    let body = raw;
    if (part.stripFrontmatter && body.startsWith('---')) {
        const end = body.indexOf('\n---', 4);
        if (end !== -1) body = body.slice(end + 4).replace(/^\s+/, '');
    }
    const letter = String.fromCharCode(65 + index);
    return `## 附录 ${letter}：${part.title}\n\n${body.trim()}\n`;
});

fs.writeFileSync(output, header + '\n' + sections.join('\n---\n\n'), 'utf8');
console.log(`[standalone] ${path.relative(root, output)} <- ${parts.length} files, ${(fs.statSync(output).size / 1024).toFixed(1)} KiB`);
