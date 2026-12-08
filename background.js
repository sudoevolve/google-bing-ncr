/* ============================================================================
 * 无国界搜索 · 后台服务（Manifest V3 Service Worker）
 * ----------------------------------------------------------------------------
 * 干三件事：
 *   1. 把 google.<国家域名> 的顶层导航重定向回 google.com（保留子域与路径/参数）
 *      —— 效果等同于 Google 官方的 "no country redirect"
 *   2. 把 cn.bing.com 的顶层导航重定向回 www.bing.com
 *   3. 维护 Bing 的 _EDGE_CD cookie（区域标记），被 Bing 改回去就自动纠回
 *
 * 规则全部是「动态规则」，随用户开关实时重建，无需重启浏览器。
 * ==========================================================================*/

importScripts('domains.js');

// ---- 规则 ID ----
// Google 规则按域名分组下发，条数不固定，占用 1000 起的号段
const RID_GOOGLE_BASE = 1000;
const RID_BING_HOST = 2;   // cn.bing.com      -> www.bing.com
const RID_BING_LANG = 3;   // 向 Bing 声明 en-US 语言偏好

// 一条正则能容纳多少个域名后缀。
// Chrome 的 RE2 编译正则有内存上限，把 90 个后缀塞进一条会直接
// memoryLimitExceeded，所以必须分组；下面的自适应逻辑会按需再拆。
const GOOGLE_GROUP_START = 6;
const GOOGLE_GROUP_MAX = 8;

// ---- 默认设置 ----
const DEFAULT_SETTINGS = {
  google: true,        // 拦截 Google 区域跳转
  bing: true,          // 拦截 Bing 区域跳转
  bingEnglish: false,  // 附带 en-US 语言头（界面可能变英文）
};

// Bing 判定「国际版」用的区域 cookie
const BING_EDGE_CD = { name: '_EDGE_CD', value: 'm=en-US&u=us' };

/* ---------------------------------------------------------------------------
 * 读取用户设置
 * -------------------------------------------------------------------------*/
async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return Object.assign({}, DEFAULT_SETTINGS, stored);
}

/* ---------------------------------------------------------------------------
 * 构造 Google 重定向正则（为一小组域名生成一条）
 * ---------------------------------------------------------------------------
 * 形如： ^https?://([a-z0-9-]+\.)?google\.(?:com\.hk|com\.tw|...)/(.*)$
 *   \1 = 子域前缀（可能为空，也可能是 "www." / "images." 等）
 *   \2 = 路径 + 查询串
 *
 * 用分组保留子域，避免 images.google.com.hk 被压平成 www.google.com/imghp。
 * -------------------------------------------------------------------------*/
function googleRegexFor(group) {
  const cc = group.map((c) => c.replace(/\./g, '\\.')).join('|');
  return '^https?://([a-z0-9-]+\\.)?google\\.(?:' + cc + ')/(.*)$';
}

/* 询问 Chrome 这条正则能不能用（内存 / 语法都在这关） */
async function checkRegex(regex) {
  try {
    return await chrome.declarativeNetRequest.isRegexSupported({
      regex,
      isCaseSensitive: false,
    });
  } catch (e) {
    return { isSupported: false, reason: String(e) };
  }
}

/* ---------------------------------------------------------------------------
 * Google 规则：按域名分组批量生成
 * ---------------------------------------------------------------------------
 * RE2 对单条正则的编译内存有限制，90 个后缀塞成一条会 memoryLimitExceeded。
 * 这里按「贪心分组 + 失败二分」的方式自动寻找每条规则的容量：
 *   - 一组能通过 -> 生成规则，下一组尝试稍微放大
 *   - 一组通不过 -> 容量减半重试
 *   - 退到单个域名仍通不过 -> 跳过并记录，不影响其它域名
 * 这样无论 Chrome 的内存上限是多少，都能收敛到可用的分组。
 * -------------------------------------------------------------------------*/
async function buildGoogleRules() {
  const rules = [];
  const pending = GOOGLE_CC.slice();
  let nextId = RID_GOOGLE_BASE;
  let size = GOOGLE_GROUP_START;
  let skipped = 0;

  while (pending.length > 0) {
    const take = Math.min(size, pending.length);
    const group = pending.slice(0, take);
    const regex = googleRegexFor(group);
    const check = await checkRegex(regex);

    if (check.isSupported) {
      rules.push({
        id: nextId++,
        priority: 1,
        action: {
          type: 'redirect',
          // \1 子域 + \2 路径，主机统一换成 google.com
          redirect: { regexSubstitution: 'https://\\1google.com/\\2' },
        },
        condition: { regexFilter: regex, resourceTypes: ['main_frame'] },
      });
      pending.splice(0, take);
      // 成功后略微放大，减少规则条数
      size = Math.min(size + 2, GOOGLE_GROUP_MAX);
    } else if (size > 1) {
      size = Math.max(1, Math.floor(size / 2));
    } else {
      console.error('[NCR] 该域名无法构建规则，已跳过：', pending[0], check.reason);
      pending.shift();
      skipped++;
    }
  }

  const covered = GOOGLE_CC.length - skipped;
  const avg = rules.length ? (covered / rules.length).toFixed(1) : '0';
  console.log(
    '[NCR] Google 规则 ' + rules.length + ' 条，覆盖 ' + covered +
    ' 个域名，平均每条 ' + avg + ' 个'
  );

  if (skipped > 0) {
    console.warn('[NCR] 共跳过 ' + skipped + ' 个域名（不影响其它域名）');
  }
  return rules;
}

function ruleBingHost() {
  return {
    id: RID_BING_HOST,
    priority: 1,
    action: {
      type: 'redirect',
      redirect: {
        // cn.bing.com/search?q=x -> www.bing.com/search?q=x
        regexSubstitution: 'https://' + BING_GLOBAL_HOST + '/\\1',
      },
    },
    condition: {
      regexFilter: '^https?://' + BING_CN_HOST.replace(/\./g, '\\.') + '/(.*)$',
      resourceTypes: ['main_frame'],
    },
  };
}

function ruleBingLang() {
  return {
    id: RID_BING_LANG,
    priority: 2,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        { header: 'Accept-Language', operation: 'set', value: 'en-US,en;q=0.9' },
      ],
    },
    condition: {
      // 覆盖 bing.com 及其所有子域
      requestDomains: ['bing.com'],
      resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest'],
    },
  };
}

/* ---------------------------------------------------------------------------
 * 按当前设置重建全部动态规则
 * -------------------------------------------------------------------------*/
async function rebuildRules() {
  const s = await getSettings();

  const nextRules = [];

  if (s.google) {
    // 已内置分组与可用性校验
    nextRules.push(...(await buildGoogleRules()));
  }

  if (s.bing) {
    const hostRule = ruleBingHost();
    const hostCheck = await checkRegex(hostRule.condition.regexFilter);
    if (hostCheck.isSupported) {
      nextRules.push(hostRule);
    } else {
      console.error('[NCR] Bing 重定向规则不可用，已跳过：', hostCheck.reason);
    }

    if (s.bingEnglish) nextRules.push(ruleBingLang());
  }

  const oldRules = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: oldRules.map((r) => r.id),
    addRules: nextRules,
  });

  console.log('[NCR] 规则已更新，共 ' + nextRules.length + ' 条');
}

/* ---------------------------------------------------------------------------
 * 维护 Bing 的区域 cookie
 * ---------------------------------------------------------------------------
 * Bing 把你的 _EDGE_CD 改回 cn 之后就会往 cn.bing.com 走，
 * 所以这里每次都清掉「值不对」的和「域不对」的，只留 .bing.com 上正确的那个。
 *
 * writing 是个防重入标记：cookies.set 会触发 onChanged，
 * 不加标记会和监听器互相触发。
 * -------------------------------------------------------------------------*/
let writingCookie = false;

async function ensureBingCookie() {
  if (writingCookie) return;
  writingCookie = true;
  try {
    const all = await chrome.cookies.getAll({ name: BING_EDGE_CD.name });

    const isGood = (c) =>
      (c.domain === '.bing.com' || c.domain === 'bing.com') &&
      c.value === BING_EDGE_CD.value;

    const kept = all.find(isGood);
    const trash = all.filter((c) => c !== kept);

    for (const c of trash) {
      try {
        await chrome.cookies.remove({
          url: 'https://' + c.domain.replace(/^\./, '') + c.path,
          name: c.name,
          storeId: c.storeId,
        });
      } catch (e) {
        // 某些 cookie 属于其他 store，删不掉就算了
      }
    }

    if (!kept) {
      await chrome.cookies.set({
        url: 'https://www.bing.com/',
        domain: '.bing.com',
        path: '/',
        name: BING_EDGE_CD.name,
        value: BING_EDGE_CD.value,
        secure: true,
        httpOnly: false,
        sameSite: 'unspecified',
        expirationDate: Math.floor(Date.now() / 1000) + 400 * 24 * 3600,
      });
      console.log('[NCR] 已写入 Bing 区域 cookie');
    }
  } catch (e) {
    console.warn('[NCR] 维护 Bing cookie 失败', e);
  } finally {
    writingCookie = false;
  }
}

/* ---------------------------------------------------------------------------
 * 预置 Google 的 ncr 标记
 * ---------------------------------------------------------------------------
 * 域名重定向只能拦住「地址跳转」，拦不住 Google 服务端返回 302。
 * 访问一次 /ncr 会让 Google 在 cookie 里记住「别再给我跳国家站」，
 * 从而从根上断掉 302 循环。失败不影响主功能。
 * -------------------------------------------------------------------------*/
async function primeGoogleNcr() {
  try {
    await fetch('https://www.google.com/ncr', {
      credentials: 'include',
      mode: 'no-cors',
      cache: 'no-store',
    });
    console.log('[NCR] 已尝试写入 Google ncr 标记');
  } catch (e) {
    // 网络不通时静默跳过，用户仍可点弹窗里的按钮手动处理
  }
}

/* ---------------------------------------------------------------------------
 * 事件绑定
 * -------------------------------------------------------------------------*/
chrome.runtime.onInstalled.addListener(() => {
  rebuildRules();
  ensureBingCookie();
  primeGoogleNcr();
});

chrome.runtime.onStartup.addListener(() => {
  rebuildRules();
  ensureBingCookie();
});

// 弹窗里改开关 -> 立即重建规则
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  if (!Object.keys(changes).some((k) => k in DEFAULT_SETTINGS)) return;
  rebuildRules();
  ensureBingCookie();
});

// Bing 改回区域 cookie 时自动纠偏
chrome.cookies.onChanged.addListener(async (info) => {
  if (info.removed) return;
  const cookie = info.cookie;
  if (cookie.name !== BING_EDGE_CD.name) return;

  const isGood =
    (cookie.domain === '.bing.com' || cookie.domain === 'bing.com') &&
    cookie.value === BING_EDGE_CD.value;
  if (isGood) return;

  const s = await getSettings();
  if (!s.bing) return;
  ensureBingCookie();
});

// 供弹窗查询当前实际生效的规则数（便于自检）
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'getRuleCount') {
    chrome.declarativeNetRequest.getDynamicRules().then((rules) => {
      sendResponse({ count: rules.length, ids: rules.map((r) => r.id) });
    });
    return true; // 异步响应
  }
  return false;
});
