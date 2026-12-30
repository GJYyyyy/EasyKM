// 简洁视图 / 命令行布局回归检查（需先启动带 --remote-debugging-port 的 EasyKM 并进入自定义脚本页）。
// 用法：EASYKM_CDP_URL=http://127.0.0.1:9229 node scripts/check-ui-regression.mjs
// 检查项：同行简洁块水平对齐、组开头插入条存在且紧贴命令块、插入条与相邻命令紧贴（≤2px）、
//         命令行三栏垂直居中、摘要按可用宽度按需换行。
// 改动 CommandList.vue / CommandSummary.vue 后请运行本脚本，避免旧问题复发。

const cdpUrl = (process.env.EASYKM_CDP_URL || 'http://127.0.0.1:9229').trim();
const failures = [];
const checks = [];

function check(name, ok, detail = '') {
    checks.push({ name, ok, detail });
    if (!ok) failures.push(`${name}${detail ? ': ' + detail : ''}`);
}

async function evaluate(expression) {
    const res = await fetch(`${cdpUrl.replace(/\/$/, '')}/json`);
    const pages = await res.json();
    const page = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
    if (!page) throw new Error(`CDP 页面不可用: ${cdpUrl}`);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve);
        ws.addEventListener('error', reject);
    });
    const result = await new Promise((resolve, reject) => {
        const onMsg = (ev) => {
            const msg = JSON.parse(ev.data);
            if (msg.id === 1) {
                ws.removeEventListener('message', onMsg);
                resolve(msg);
            }
        };
        ws.addEventListener('message', onMsg);
        ws.addEventListener('error', reject);
        ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    });
    ws.close();
    if (result.result?.exceptionDetails) throw new Error(JSON.stringify(result.result.exceptionDetails));
    return result.result?.result?.value;
}

const probe = `(() => {
  const rows = [];
  const overlaps = [];
  const gaps = [];
  const missingGroupStarts = [];
  const round = (n) => Math.round(n * 10) / 10;

  for (const wrap of document.querySelectorAll('.compact-flow-wrap')) {
    const flow = wrap.querySelector(':scope > .compact-flow');
    if (!flow) continue;
    const items = [...flow.querySelectorAll(':scope > .command-item')];
    const blocks = items.map((item) => item.querySelector(':scope > .command-row, :scope > .compact-command'));
    const blockRects = blocks.map((b) => (b ? b.getBoundingClientRect() : null));

    // 1) 同一行（按 compact-command 顶部聚类）内所有简洁块等高 42px 且水平对齐
    const rowMap = new Map();
    blocks.forEach((block, i) => {
      if (!block || !block.classList.contains('compact-command')) return;
      const r = block.getBoundingClientRect();
      const key = String(Math.round(r.top));
      if (!rowMap.has(key)) rowMap.set(key, []);
      rowMap.get(key).push({ top: round(r.top), h: round(r.height) });
    });
    for (const [key, group] of rowMap) {
      if (group.length > 1) rows.push({ key, items: group });
    }

    // 2) 收集该列表内所有插入条（覆盖层组开头横线 + 完整命令自带的顶部插入条）
    //    按命令项边界（item rect）判断插入条与上下命令的间隙，要求紧贴（0~2px）。
    const itemRects = items.map((item) => item.getBoundingClientRect());
    const lines = [];
    for (const line of wrap.querySelectorAll(':scope > .compact-insert-overlay .insert-line')) {
      const lr = line.getBoundingClientRect();
      const ownerIndex = items.findIndex((item) => {
        if (!item.classList.contains('compact-group-start')) return false;
        const block = item.querySelector(':scope > .compact-command');
        return block && Math.abs(block.getBoundingClientRect().top - lr.bottom) <= 1.5;
      });
      lines.push({ rect: lr, overlay: true, ownerIndex });
    }
    items.forEach((item, i) => {
      const line = item.querySelector(':scope > .insert-line');
      if (line) lines.push({ rect: line.getBoundingClientRect(), overlay: false, ownerIndex: i });
    });

    for (const line of lines) {
      const lr = line.rect;
      let hit = false;
      for (const br of blockRects) {
        if (br && lr.right > br.left + 0.5 && lr.left < br.right - 0.5
          && lr.bottom > br.top + 0.5 && lr.top < br.bottom - 0.5) hit = true;
      }
      if (hit) overlaps.push({ top: round(lr.top), overlay: line.overlay });
      const i = line.ownerIndex;
      const above = i > 0 ? lr.top - itemRects[i - 1].bottom : null;
      const below = i >= 0 && blockRects[i] ? blockRects[i].top - lr.bottom : null;
      if (above !== null || below !== null) {
        gaps.push({ overlay: line.overlay, above: above === null ? null : round(above), below: below === null ? null : round(below) });
      }
    }

    // 3) 每个组开头简洁块上方都应有一条紧贴的覆盖层插入条
    items.forEach((item) => {
      if (!item.classList.contains('compact-group-start')) return;
      const block = item.querySelector(':scope > .compact-command');
      if (!block) return;
      const er = block.getBoundingClientRect();
      const hasLine = [...wrap.querySelectorAll(':scope > .compact-insert-overlay .insert-line')].some((line) => {
        const lr = line.getBoundingClientRect();
        return Math.abs(er.top - lr.bottom) <= 1.5;
      });
      if (!hasLine) missingGroupStarts.push({ top: round(er.top) });
    });
  }

  const rowCenters = [...document.querySelectorAll('.command-row')].map((r) => {
    const l = r.querySelector('.command-row-left')?.getBoundingClientRect();
    const s = r.querySelector('.command-summary')?.getBoundingClientRect();
    const rt = r.querySelector('.command-row-right')?.getBoundingClientRect();
    if (!l || !s || !rt) return null;
    return { left: Math.round(l.top + l.height / 2), mid: Math.round(s.top + s.height / 2), right: Math.round(rt.top + rt.height / 2) };
  }).filter(Boolean);

  const summaries = [...document.querySelectorAll('.command-summary')].map((s) => {
    const measure = s.querySelector('.summary-measure');
    return {
      available: s.clientWidth,
      needed: measure ? Math.round(measure.getBoundingClientRect().width) : 0,
      breaks: s.querySelectorAll('br').length,
      wrapCapable: s.dataset.wrapCapable === 'true',
      text: s.innerText,
    };
  });
  return JSON.stringify({ rows, overlaps, gaps, missingGroupStarts, rowCenters, summaries });
})()`;

const data = JSON.parse(await evaluate(probe));

const misaligned = data.rows.filter((row) => row.items.some((i) => Math.abs(i.top - row.items[0].top) > 1 || Math.abs(i.h - 42) > 0.5));
check('简洁块同行水平对齐且高 42px', misaligned.length === 0, JSON.stringify(misaligned));
check('插入条与命令块零重叠', data.overlaps.length === 0, JSON.stringify(data.overlaps));
check('每个连续简洁块组开头都有紧贴的插入条', data.missingGroupStarts.length === 0, JSON.stringify(data.missingGroupStarts));
const loose = data.gaps.filter((g) => (g.above !== null && g.above > 2.5) || (g.below !== null && g.below > 2.5));
check('插入条与上下命令紧贴（间隙 ≤ 2px）', loose.length === 0, JSON.stringify(loose));
const unevenCenters = data.rowCenters.filter((c) => Math.abs(c.left - c.mid) > 1 || Math.abs(c.mid - c.right) > 1);
check('命令行左中右三栏垂直居中', unevenCenters.length === 0, JSON.stringify(unevenCenters));
const badWrap = data.summaries.filter((s) => s.wrapCapable && (s.needed > s.available + 1 ? s.breaks === 0 : s.breaks > 0));
check('摘要按可用宽度按需换行', badWrap.length === 0, JSON.stringify(badWrap));

for (const item of checks) console.log(`${item.ok ? 'PASS' : 'FAIL'} ${item.name}${item.detail ? ' -> ' + item.detail : ''}`);
if (failures.length) {
    console.error(`[ui-regression] ${failures.length} check(s) failed`);
    process.exit(1);
}
console.log(`[ui-regression] all ${checks.length} checks passed`);
