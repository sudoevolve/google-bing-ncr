#!/usr/bin/env node
/**
 * 无国界搜索 · Google / Bing 防区域跳转 —— 安装脚本
 *
 * 做的事：
 *   1. 从 GitHub 按文件清单拉取扩展文件（不下载 zip，避免引入解压依赖）
 *   2. 写入本机固定目录
 *   3. 把该目录复制到剪贴板
 *   4. 打开浏览器的扩展管理页
 *
 * 剩下 3 步必须人工完成 —— Chrome 没有提供「命令行安装未上架扩展」的公开接口：
 *   开发者模式 → 加载已解压的扩展程序 → 地址栏 Ctrl+V 回车
 *
 * 用法：
 *   node install.js                    # 正常安装
 *   node install.js --no-open          # 不打开浏览器
 *   node install.js --no-clipboard     # 不动剪贴板
 *   node install.js --dir "D:\ext"     # 自定义安装目录
 *   node install.js --ref v1.0.0       # 指定分支或 tag
 *
 * 要求：Node.js 18+（用到内置 fetch）
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

// ---------------------------------------------------------------------------
// 配置
// ---------------------------------------------------------------------------

const OWNER = 'sudoevolve';
const REPO = 'google-bing-ncr';

// 只装扩展运行必需的文件，docs / tools / preview 不落地
const FILES = [
  'manifest.json',
  'domains.js',
  'background.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png',
];

// ---------------------------------------------------------------------------
// 参数解析
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { ref: 'main', dir: null, open: true, clipboard: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-open') opts.open = false;
    else if (a === '--no-clipboard') opts.clipboard = false;
    else if (a === '--ref') opts.ref = argv[++i];
    else if (a === '--dir') opts.dir = argv[++i];
    else if (a === '-h' || a === '--help') {
      console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n/, ''));
      process.exit(0);
    }
  }
  if (!opts.ref) opts.ref = 'main';
  if (!opts.dir) opts.dir = defaultDir();
  return opts;
}

/** 按平台给一个合适的安装位置 */
function defaultDir() {
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'GoogleBingNCR', 'extension');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'GoogleBingNCR', 'extension');
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'google-bing-ncr', 'extension');
}

// ---------------------------------------------------------------------------
// 输出
// ---------------------------------------------------------------------------

const C = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
};
// 非 TTY（比如输出被重定向）时关掉颜色，避免日志里出现转义符
const color = process.stdout.isTTY
  ? (code, s) => `${code}${s}${C.reset}`
  : (_code, s) => s;

const step = (s) => console.log(color(C.yellow, `  ${s}`));
const ok = (s) => console.log(color(C.green, `  ${s}`));
const sub = (s) => console.log(color(C.dim, `    ${s}`));
const bad = (s) => console.error(color(C.red, `  ${s}`));

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  console.log('');
  console.log(color(C.cyan, '  无国界搜索 · Google / Bing 防区域跳转'));
  console.log(color(C.dim, '  ────────────────────────────────────────────'));
  console.log('');

  if (typeof fetch !== 'function') {
    bad(`当前 Node ${process.version} 太旧，需要 18 或更高版本（内置 fetch）`);
    process.exit(1);
  }

  // ---- 1) 下载 -----------------------------------------------------------
  step(`[1/4] 下载扩展文件（共 ${FILES.length} 个）…`);
  const base = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${opts.ref}/`;
  const fetched = [];
  let totalBytes = 0;

  for (const rel of FILES) {
    const url = base + rel;
    let res;
    try {
      res = await fetch(url);
    } catch (err) {
      bad(`网络错误：${rel} —— ${err.message}`);
      bad(`请检查网络，或浏览器直接访问 ${url} 确认可达`);
      process.exit(1);
    }
    if (!res.ok) {
      bad(`下载失败 ${res.status} ${rel}`);
      if (res.status === 404) {
        bad(`分支/tag「${opts.ref}」下没有这个文件，确认 --ref 是否写对`);
      }
      process.exit(1);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    totalBytes += buf.length;
    fetched.push({ rel, buf });
    sub(`✓ ${rel.padEnd(20)} ${String(buf.length).padStart(7)} B`);
  }
  ok(`      完成，共 ${(totalBytes / 1024).toFixed(0)} KB`);

  // ---- 2) 写入 -----------------------------------------------------------
  step(`[2/4] 写入 ${opts.dir}`);

  // 目录已存在时先判断能不能安全清理：
  // 只清理「确认是旧版本安装目录」的情况（里面有 manifest.json），
  // 其它情况一律停下来问人，避免误删用户自己的文件夹
  if (fs.existsSync(opts.dir)) {
    const entries = fs.readdirSync(opts.dir);
    const isOurs = entries.includes('manifest.json');
    if (entries.length > 0 && !isOurs) {
      bad(`目标目录已存在且不是本扩展的安装目录，已中止：${opts.dir}`);
      bad('换个位置：node install.js --dir "另一个路径"');
      process.exit(1);
    }
    fs.rmSync(opts.dir, { recursive: true, force: true });
    sub('已清掉旧版本');
  }

  for (const { rel, buf } of fetched) {
    const target = path.join(opts.dir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, buf);
  }
  ok('      完成');

  // ---- 2.5) 自检 ---------------------------------------------------------
  step('[3/4] 校验安装结果 …');
  const manifestPath = path.join(opts.dir, 'manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    bad(`manifest.json 解析失败：${err.message}`);
    process.exit(1);
  }
  if (manifest.manifest_version !== 3) {
    bad(`manifest_version 是 ${manifest.manifest_version}，本扩展要求 3`);
    process.exit(1);
  }

  // 统计域名覆盖数，确认 domains.js 确实落地了
  let domainCount = 0;
  try {
    const sandbox = {};
    new Function(
      'exports',
      fs.readFileSync(path.join(opts.dir, 'domains.js'), 'utf8') +
        '\nexports.GOOGLE_CC = GOOGLE_CC;'
    )(sandbox);
    domainCount = (sandbox.GOOGLE_CC || []).length;
  } catch {
    domainCount = 0;
  }
  ok(`      完成 —— v${manifest.version}，覆盖 ${domainCount} 个 Google 地区域名`);

  // ---- 3) 剪贴板 / 4) 打开浏览器 ------------------------------------------
  const asciiPath = /^[\x20-\x7E]*$/.test(opts.dir);
  let copied = false;
  if (opts.clipboard && asciiPath) {
    copied = copyToClipboard(opts.dir);
  } else if (opts.clipboard && !asciiPath) {
    sub('路径含非 ASCII 字符，跳过剪贴板（手动输入即可）');
  }

  let opened = false;
  if (opts.open) {
    opened = openExtensionsPage();
  }

  // ---- 收尾 ---------------------------------------------------------------
  console.log('');
  console.log(color(C.cyan, '  最后 3 步（必须手动完成）'));
  console.log(color(C.dim, '  ────────────────────────────────────────────'));
  console.log('    1. 在扩展页右上角打开「开发者模式」');
  console.log('    2. 点左上角「加载已解压的扩展程序」');
  if (copied) {
    console.log(color(C.green, '    3. 在文件选择框地址栏按 Ctrl+V（Mac 是 Cmd+Shift+G 后 Cmd+V）→ 回车'));
  } else {
    console.log(color(C.green, '    3. 在文件选择框里定位到下面这个目录 → 确定'));
    console.log(color(C.cyan, `       ${opts.dir}`));
  }
  console.log('');
  if (!opened) {
    sub('没自动打开浏览器的话，手动访问：chrome://extensions/  或  edge://extensions/');
  }
  console.log(color(C.dim, `  扩展目录：${opts.dir}`));
  console.log(color(C.dim, '  装好后点一次弹窗里的「打开 Google NCR 固定页」，只需一次。'));
  console.log('');
}

// ---------------------------------------------------------------------------
// 剪贴板：按平台选命令，失败不阻断安装
// ---------------------------------------------------------------------------

function copyToClipboard(text) {
  const table = {
    win32: ['clip'],
    darwin: ['pbcopy'],
  };
  let cmd = table[process.platform];
  if (!cmd) {
    // Linux 上 Wayland / X11 各有一套
    if (process.env.WAYLAND_DISPLAY) cmd = ['wl-copy'];
    else cmd = ['xclip', '-selection', 'clipboard'];
  }

  const r = spawnSync(cmd[0], cmd.slice(1), { input: text });
  if (r.error || r.status !== 0) {
    sub('剪贴板写入失败（不影响安装）');
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// 打开扩展管理页
// ---------------------------------------------------------------------------

function openExtensionsPage() {
  const url = 'chrome://extensions/';
  let exe = null;

  if (process.platform === 'win32') {
    const roots = [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA,
    ].filter(Boolean);
    const rels = [
      'Google\\Chrome\\Application\\chrome.exe',
      'Microsoft\\Edge\\Application\\msedge.exe',
    ];
    for (const rel of rels) {
      for (const root of roots) {
        const p = path.join(root, rel);
        if (fs.existsSync(p)) {
          exe = p;
          break;
        }
      }
      if (exe) break;
    }
  } else if (process.platform === 'darwin') {
    exe = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    if (!fs.existsSync(exe)) exe = null;
  }

  if (!exe) return false;

  try {
    // Chrome 已在运行时可能忽略命令行里的 chrome:// URL，失败也不影响后续手动操作
    const child = spawn(exe, [url], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

main().catch((err) => {
  bad(`安装异常：${err && err.message ? err.message : err}`);
  process.exit(1);
});
