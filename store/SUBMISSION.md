# 商店提交材料

提交 Chrome Web Store / Microsoft Edge Add-ons 时要填的每一个字段，都在这里备好，直接复制粘贴。
Edge 与 Chrome 的字段几乎一致，差异在最后一节单独标出。

---

## 一、上传文件

| 用途 | 路径 |
| --- | --- |
| 扩展包 | `dist/google-bing-ncr-1.0.0.zip`（25,058 字节） |
| 截图 1（主界面） | `dist/screenshots/01-ui-1280x800.png` |
| 截图 2（工作原理） | `dist/screenshots/02-how-it-works-1280x800.png` |
| 小宣传图 440×280 | `dist/screenshots/promo-440x280.png` |
| 隐私政策 | `docs/privacy.html` → 部署后见第六节 |

包内只有 9 个运行文件，`tools/`、`docs/`、`install.js`、README 全部排除。
版本号取自 `manifest.json`，改版本后跑 `python tools/package.py` 重新生成。

---

## 二、基本信息

**名称**（Chrome 上限 45 字符，Edge 上限 45）

```
无国界搜索 · Google / Bing 防区域跳转
```

**简短描述**（Chrome 上限 132 字符）

```
锁定 Google 与 Bing 的国际站域名，阻止按国家自动跳转：90 个地区域名弹回 google.com，cn.bing.com 弹回国际版，可在弹窗内单独开关。
```

**英文简短描述**（备一份，便于审核与海外用户）

```
Keeps Google on google.com and Bing on its international edition. Blocks country redirects across 90 regional domains.
```

**分类**：生产力工具 / Productivity

**语言**：中文（简体）、English

**官方网站**（可选）：GitHub Pages 地址，见第六节

**支持链接**：`https://github.com/sudoevolve/google-bing-ncr/issues`

---

## 三、详细描述

```
【它解决什么】

Google：从大陆或香港访问 google.com，常被 302 跳转到 google.com.hk 等本地域名。
Google 官方提供了一个 /ncr 端点可以关闭这种跳转，但没有图形入口，知道的人很少。

Bing：访问 www.bing.com 会被 302 到 cn.bing.com（中国特供版）。
Bing 没有任何等同于 /ncr 的机制，它的区域判定依赖 _EDGE_CD cookie、出口 IP 和 Accept-Language。

本扩展把这两件事都处理掉：Google 走「域名重定向 + 预置 /ncr」，Bing 走「域名重定向 + cookie 自愈」。

【功能】

· Google 锁定 google.com
  覆盖 90 个国家/地区域名（google.com.hk、google.co.jp、google.de……），
  一律弹回 google.com，并且保留子域与查询参数：
  images.google.com.hk/xxx → images.google.com/xxx
  www.google.com.hk/search?q=abc → www.google.com/search?q=abc

· Bing 锁定国际版
  cn.bing.com 弹回 www.bing.com，同时把 bing.com 的 _EDGE_CD cookie 维持为
  m=en-US&u=us。一旦 Bing 把它改回 zh-CN，扩展会立刻纠正。

· 附带英文语言偏好（默认关闭）
  向 Bing 附加 Accept-Language: en-US，区域判定更稳，代价是界面变英文。

· 三个开关互相独立，切换后立即生效，不需要重启浏览器。

【实现方式】

重定向规则由 declarativeNetRequest 下发，在浏览器内核层执行，不注入脚本、
不修改页面 DOM，因此不会有刷新闪烁，也不影响 Google 登录、reCAPTCHA 等流程。
规则只作用于顶层导航（main_frame），不干预页面内的子资源请求。

权限只申请了 Google 各国域名和 bing.com，没有申请「读取所有网站数据」。

【必须说明的限制】

本扩展改的是域名、cookie 与请求头，不改变你的出口 IP。
而 IP 是 Google、Bing 判定区域的第一依据，因此域名锁定后，搜索结果内容
仍可能按 IP 做本地化。它保证的是「域名永远正确」，不是「内容一定是国际版」。
这一点请在安装前知悉。

【隐私】

不收集、不上传、不共享任何数据。没有服务器、没有统计、没有第三方 SDK。
详见隐私政策。
```

---

## 四、权限理由（审核必看，逐条填）

Chrome 后台会针对每一条权限要求填写「用途说明」，Edge 类似。用下面这段，一条一条贴。

**单一用途说明（Single purpose）**

```
本扩展只有一个用途：把 Google、Bing 的地区域名重定向到对应的国际站域名，
并维持 Bing 的区域 cookie。不涉及任何其它功能。
```

**`declarativeNetRequest`**

```
下发域名重定向规则。规则由浏览器内核执行，扩展不拦截请求、不读取请求内容，
也无法感知用户访问了哪些页面。仅针对 main_frame（顶层导航）。
```

**`cookies`**

```
读写 bing.com 域下名为 _EDGE_CD 的 cookie，把它维持为 m=en-US&u=us，
使用户停留在 Bing 国际版。这是 Bing 判定区域的唯一客户端依据，
不涉及任何其它站点的 cookie，也不读取 cookie 中的其它字段。
```

**`storage`**

```
保存三个功能开关（Google 锁定 / Bing 锁定 / 英文语言偏好）的布尔值，
除此之外不存储任何数据。
```

**站点访问权限（host_permissions）**

```
需要覆盖 90 个 Google 国家/地区域名与 bing.com，才能在这些域名上执行重定向。
申请的是精确域名列表，未使用 <all_urls> 通配。
清单随域名变化更新，集中在 domains.js 中维护。
```

**远程代码**

```
否。扩展不加载、不执行任何远程代码，全部逻辑包含在提交的安装包内。
```

---

## 五、数据使用披露（Chrome 表单逐项勾选）

Chrome 会列一张数据类型表，全部选 **No / 不收集**：

| 数据类型 | 是否收集 |
| --- | --- |
| 个人身份信息 | 否 |
| 健康信息 | 否 |
| 财务与支付信息 | 否 |
| 身份验证信息 | 否 |
| 个人通讯 | 否 |
| 位置信息 | 否 |
| 网页浏览历史 | 否 |
| 用户活动 | 否 |
| 网站内容 | 否 |

底部三条认证声明全部勾 **是**：

1. 未将用户数据出售或转让给第三方
2. 未将用户数据用于与核心功能无关的用途
3. 未将用户数据用于判定信用度或放贷

如果后台追问 cookie 的读写，用这句回答：

```
扩展在本机读写 bing.com 的 _EDGE_CD cookie 以维持用户选择的区域偏好，
该数据不出本机、不上传、不与任何第三方共享，不构成数据收集。
```

---

## 六、给审核员的备注（Reviewer notes）

后台一般有个「给审核人员的说明」输入框，把这段放进去，能显著减少来回：

```
Hi team,

1. What it does
   Redirects Google regional domains (google.com.hk, google.co.jp, ...) to google.com
   and cn.bing.com to www.bing.com. This mirrors Google's own "no country redirect"
   behavior, which is a legitimate Google feature.

2. What it does NOT do
   - Does not change the default search engine.
   - Does not inject, replace, or monetize search results.
   - Does not append affiliate / referral parameters.
   - Does not read page content, browsing history, or search queries.
   - Has no remote code, no analytics, no server.

3. Why 90 host permissions
   Each regional Google domain is a distinct host. We request them explicitly instead of
   using <all_urls>, precisely to keep the permission scope as narrow as possible.

4. Why the cookies permission
   Bing has no ncr equivalent. Its region is determined client-side by the _EDGE_CD cookie,
   which we set to m=en-US&u=us to keep the user on the international edition. Only that
   single cookie on bing.com is touched.

5. User control
   All behavior is opt-in via three toggles in the popup, and turning a toggle off removes
   the corresponding rule immediately.

6. Testing
   Load the package, open https://www.google.com.hk/ — you should land on google.com.
   Then open https://cn.bing.com/ — you should land on www.bing.com.
   Toggle either switch off to verify the redirect stops.

Happy to provide anything else needed.
```

---

## 七、Edge 与 Chrome 的差异

| 项目 | Chrome Web Store | Edge Add-ons |
| --- | --- | --- |
| 费用 | 一次性 5 美元（按账号，不按扩展数） | 免费 |
| 入口 | chromewebstore.google.com/devconsole | partner.microsoft.com/dashboard/microsoftedge |
| 账号 | Google 账号 + 强制两步验证 | Microsoft 账号（可用 GitHub 登录） |
| 包 | 同一个 zip | 同一个 zip |
| 截图 | 1280×800 或 640×400，1–5 张 | 同 |
| 小宣传图 | 440×280 | 440×280 |
| 图标 | 128×128 PNG | 128×128 PNG |

**Edge 额外注意**：Edge 是微软自家产品，扩展会写 `bing.com` 的 cookie。
提交时务必在审核备注里保留第 4 条说明，主动解释这是维持用户选择的区域偏好，
而不是干扰 Bing 的正常行为。

---

## 八、提交前检查清单

- [ ] `manifest.json` 的 `version` 比上一版大（首次提交跳过）
- [ ] `python tools/package.py` 已重跑，zip 是当前代码
- [ ] `python tools/make_screenshots.py` 已重跑（改了 UI 才需要）
- [ ] 隐私政策 URL 可访问（未登录状态能打开）
- [ ] 截图是 1280×800，且展示的是当前真实界面
- [ ] 三个权限理由都填了，不是空着
- [ ] 审核备注已粘贴
- [ ] 在干净的浏览器 profile 里，用 zip 解压后的目录实际加载过一次

---

## 九、隐私政策上线（GitHub Pages）

`docs/` 目录已就绪。开启方式：

1. 仓库 → Settings → Pages
2. Source 选 `Deploy from a branch`，Branch 选 `main`，目录选 `/docs`
3. 保存后等 1–2 分钟

之后可用的地址：

- 隐私政策：`https://sudoevolve.github.io/google-bing-ncr/privacy.html`
- 项目页：`https://sudoevolve.github.io/google-bing-ncr/`

填到商店后台的「隐私政策网址」字段即可。若仓库名或用户名有变，记得同步改这里。
