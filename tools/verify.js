/* 本地自检脚本（不随扩展发布）
 * 目的：
 *   1. 校验 manifest.json 结构 / host_permissions 语法
 *   2. 用 domains.js 复现 background.js 的正则构造逻辑，验证典型 URL 的匹配与替换
 *
 * 运行：node tools/verify.js
 */

const fs = require('fs');
const path = require('path');

const root = path.dirname(__dirname);
let pass = 0;
let fail = 0;

function ok(cond, label, extra) {
  if (cond) {
    pass++;
    console.log('  \u2713 ' + label);
  } else {
    fail++;
    console.log('  \u2717 ' + label + (extra ? '\n      ' + extra : ''));
  }
}

/* ---------------- 1. manifest ---------------- */

console.log('\n[1] manifest.json');
const rawMf = fs.readFileSync(path.join(root, 'manifest.json'), 'utf8');
let mf;
try {
  mf = JSON.parse(rawMf);
  ok(true, 'JSON 可解析');
} catch (e) {
  ok(false, 'JSON 可解析', e.message);
  process.exit(1);
}

ok(mf.manifest_version === 3, 'manifest_version 为 3');
ok(!!mf.background && mf.background.service_worker === 'background.js', 'service_worker 指向 background.js');
ok(!!mf.action && mf.action.default_popup === 'popup.html', 'popup 已配置');

// 商店校验器的字段长度上限。这些限制本地不测就会打完包上传才被打回，
// short_name 曾在 Edge 上因 20 > 12 字符被拒。
const LIMITS = { name: 45, short_name: 12, description: 132 };
for (const [key, limit] of Object.entries(LIMITS)) {
  const len = String(mf[key] || '').length;
  ok(len > 0 && len <= limit, key + ' 长度 ' + len + ' ≤ ' + limit + '：' + mf[key]);
}

ok((mf.permissions || []).includes('declarativeNetRequest'), '含 declarativeNetRequest 权限');
ok((mf.permissions || []).includes('cookies'), '含 cookies 权限');
ok(!(mf.host_permissions || []).includes('<all_urls>'), '未申请 <all_urls>（权限最小化）');

for (const p of mf.host_permissions || []) {
  const valid = /^\*:\/\/\*\.[a-z0-9.-]+\/\*$/.test(p);
  if (!valid) {
    ok(false, 'host_permissions 语法：' + p);
  }
}
ok(true, 'host_permissions 全部形如 *://*.<host>/* （' + (mf.host_permissions || []).length + ' 条）');

for (const key of ['16', '48', '128']) {
  ok(!!mf.icons[key] && fs.existsSync(path.join(root, mf.icons[key])), '图标存在：' + mf.icons[key]);
}

/* ---------------- 2. 复现正则 ---------------- */

console.log('\n[2] 正则分组、覆盖与替换结果');
const domainsSrc = fs.readFileSync(path.join(root, 'domains.js'), 'utf8');
const sandbox = {};
new Function('exports', domainsSrc + '\nexports.GOOGLE_CC = GOOGLE_CC; exports.BING_CN = BING_CN_HOST; exports.BING_GLOBAL = BING_GLOBAL_HOST;')(sandbox);

const GOOGLE_CC = sandbox.GOOGLE_CC;
ok(Array.isArray(GOOGLE_CC) && GOOGLE_CC.length > 50, 'GOOGLE_CC 读到 ' + GOOGLE_CC.length + ' 个后缀');
ok(new Set(GOOGLE_CC).size === GOOGLE_CC.length, 'GOOGLE_CC 无重复项');

// 与 background.js 保持一致的分组策略（一条正则只放少量域名，
// 因为 Chrome 的 RE2 有编译内存上限，90 个分支会 memoryLimitExceeded）
const GROUP_SIZE = 6;
const groups = [];
for (let i = 0; i < GOOGLE_CC.length; i += GROUP_SIZE) {
  groups.push(GOOGLE_CC.slice(i, i + GROUP_SIZE));
}

const groupRegexes = groups.map((g) => {
  const body = g.map((c) => c.replace(/\./g, '\\.')).join('|');
  const src = '^https?://([a-z0-9-]+\\.)?google\\.(?:' + body + ')/(.*)$';
  return { names: g, src, len: src.length, re: new RegExp(src) };
});

const lens = groupRegexes.map((g) => g.len);
console.log('  分为 ' + groupRegexes.length + ' 组，单组正则长度 ' + Math.min(...lens) + '~' + Math.max(...lens) + ' 字符');
ok(Math.max(...lens) < 512, '单组正则长度足够小（最大 ' + Math.max(...lens) + ' 字符）');

function subGoogle(url) {
  for (const g of groupRegexes) {
    if (g.re.test(url)) return url.replace(g.re, 'https://$1google.com/$2');
  }
  return null;
}

// 覆盖完整性：每个域名都必须能被某一组命中
const uncovered = [];
for (const suffix of GOOGLE_CC) {
  const got = subGoogle('https://www.google.' + suffix + '/search?q=x');
  if (got !== 'https://www.google.com/search?q=x') uncovered.push(suffix + ' -> ' + got);
}
ok(uncovered.length === 0, '全部 ' + GOOGLE_CC.length + ' 个域名都被某组覆盖', uncovered.join('; '));

const googleCases = [
  ['https://www.google.com.hk/search?q=hello&hl=zh', 'https://www.google.com/search?q=hello&hl=zh'],
  ['https://google.com.hk/', 'https://google.com/'],
  ['https://www.google.com.tw/search?q=%E4%B8%AD%E6%96%87', 'https://www.google.com/search?q=%E4%B8%AD%E6%96%87'],
  ['https://images.google.com.hk/imghp', 'https://images.google.com/imghp'],
  ['https://maps.google.co.jp/maps?q=tokyo', 'https://maps.google.com/maps?q=tokyo'],
  // 明文 http 会被顺带升级为 https（有意的安全行为）
  ['http://www.google.com.sg/', 'https://www.google.com/'],
  ['https://www.google.co.uk/search?q=test', 'https://www.google.com/search?q=test'],
];

for (const [input, expect] of googleCases) {
  const got = subGoogle(input);
  ok(got === expect, 'Google: ' + input + '  ->  ' + got, '期望 ' + expect);
}

// 不该被拦截的
const googleNegative = [
  'https://www.google.com/search?q=abc',       // 已经是国际站
  'https://google.com.hk.evil.com/',           // 仿冒域名
  'https://www.google.com.evil.com.hk/',       // 后缀不在清单里
  'https://mygoogle.com.hk/',                  // 不是 google 主域
  'https://www.googleusercontent.com/',
];
for (const url of googleNegative) {
  ok(subGoogle(url) === null, 'Google 不误伤: ' + url);
}

/* ---------------- 3. Bing ---------------- */

console.log('\n[3] Bing 规则');
const bingReSrc = '^https?://' + sandbox.BING_CN.replace(/\./g, '\\.') + '/(.*)$';
const bingRe = new RegExp(bingReSrc);

function subBing(url) {
  if (!bingRe.test(url)) return null;
  return url.replace(bingRe, 'https://' + sandbox.BING_GLOBAL + '/$1');
}

ok(subBing('https://cn.bing.com/search?q=abc') === 'https://www.bing.com/search?q=abc',
  'Bing: cn.bing.com/search -> www.bing.com/search');
ok(subBing('https://cn.bing.com/') === 'https://www.bing.com/',
  'Bing: cn.bing.com 根路径');
ok(subBing('https://www.bing.com/search?q=abc') === null,
  'Bing 不误伤已经是国际站的请求');
ok(subBing('https://cn.bing.com.evil.com/') === null,
  'Bing 不误伤仿冒域名');

/* ---------------- 4. background.js 静态检查 ---------------- */

console.log('\n[4] background.js 引用检查');
const bg = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
ok(bg.includes("importScripts('domains.js')"), '已 importScripts domains.js');
ok(bg.includes('GOOGLE_CC') && bg.includes('BING_CN_HOST') && bg.includes('BING_GLOBAL_HOST'),
  '用到了 domains.js 导出的常量');
ok(bg.includes('_EDGE_CD'), '含 Bing 区域 cookie 处理');
ok(bg.includes('m=en-US&u=us'), 'cookie 值为国际版');

console.log('\n----------------------------------------');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail === 0 ? 0 : 1);
