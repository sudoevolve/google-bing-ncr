# 无国界搜索 · Google / Bing 防区域跳转

一个 Chrome / Edge 扩展（Manifest V3），让 Google 始终停留在 `google.com`、让 Bing 始终停留在国际版 `www.bing.com`，不再被按 IP 或地区自动跳到本地站。

![弹窗预览](preview.png)

---

## 一、为什么需要它

| 站点 | 行为 | 官方方案 |
| --- | --- | --- |
| Google | 从大陆/香港访问 `google.com` 会被 302 到 `google.com.hk` 等本地域名 | 有：`https://www.google.com/ncr`（no country redirect） |
| Bing | 访问 `www.bing.com` 会被 302 到 `cn.bing.com`（中国特供版） | **没有** `ncr` 这类端点，只靠 cookie + IP 判定 |

Bing 确实没有 `/ncr`。它的区域判定主要看三样东西：

1. `_EDGE_CD` cookie（值形如 `m=zh-CN&u=cn`）
2. 出口 IP 归属地
3. `Accept-Language` 请求头

所以本扩展对 Bing 采取的是「cookie 层」的方案，而不是参数层。

---

## 二、安装

1. 打开 `chrome://extensions/`（Edge 是 `edge://extensions/`）
2. 右上角打开 **开发者模式**
3. 点 **加载已解压的扩展程序**，选择本目录 `google-bing-ncr`
4. 固定到工具栏

首次安装后建议点一次弹窗里的 **「打开 Google NCR 固定页」**，这一步是写 Google 持久标记，只做一次即可。

---

## 三、功能与开关

| 开关 | 默认 | 作用 |
| --- | --- | --- |
| Google 锁定 google.com | 开 | `google.com.hk`、`google.com.tw`、`google.co.jp` 等 90 个地区域名，全部弹回 `google.com` |
| Bing 锁定国际版 | 开 | `cn.bing.com` 弹回 `www.bing.com`，并维护 `_EDGE_CD` cookie |
| 附带英文语言偏好 | 关 | 向 Bing 附加 `Accept-Language: en-US`，界面会变英文，但区域判定更稳 |

改开关后立即生效，不需要重启浏览器。

---

## 四、实现原理

### 1. Google：正则重定向，保留子域和参数

`background.js` 在运行时用 `domains.js` 里的后缀拼正则：

```
^https?://([a-z0-9-]+\.)?google\.(?:com\.hk|com\.tw|...)/(.*)$
```

替换为 `https://\1google.com/\2`，因此：

- `www.google.com.hk/search?q=abc` → `www.google.com/search?q=abc`
- `images.google.com.hk/xxx` → `images.google.com/xxx`（子域不丢失）
- `google.com.hk` → `google.com`

只作用于 `main_frame`（顶层导航），不影响页面内的子资源请求。

**关于分组下发**（踩过的坑）：Chrome 的 RE2 引擎编译正则有内存上限。把 90 个后缀塞进**一条**正则，`isRegexSupported` 会返回 `memoryLimitExceeded`，整条规则被丢弃，扩展静默失效。所以改为每 6 个域名一条规则（共 15 条），并在运行时逐组用 `isRegexSupported` 校验：某组通不过就容量减半重试，最坏情况退到「一个域名一条规则」也能全部下发。这个自适应逻辑不依赖具体阈值，Chrome 怎么改上限都能收敛。

### 2. Google：为什么还要 `/ncr`

域名重定向只能拦住「地址跳转」，拦不住 Google **服务端返回的 302**。
访问一次 `https://www.google.com/ncr` 会让 Google 在 cookie 中记住「不要跳国家站」，从根上断掉 302 → 被弹回 → 再 302 的循环。

扩展在 `onInstalled` 时会静默请求一次该页面；若网络不通则跳过，用户可以在弹窗里手动点按钮。

### 3. Bing：cookie 自愈

扩展把 `.bing.com` 域下的 `_EDGE_CD` 写成 `m=en-US&u=us`，并且：

- 监听 `chrome.cookies.onChanged`，一旦 Bing 把它改回 `zh-CN / cn`，立刻纠回
- 顺便清除挂在 `cn.bing.com` 等错误域上的同名 cookie，避免新旧 cookie 打架
- cookie 有效期 400 天，浏览器启动时重新校准

### 4. 权限说明

| 权限 | 用途 |
| --- | --- |
| `declarativeNetRequest` | 下发重定向规则（浏览器内核层执行，比 JS 拦截快且不闪） |
| `cookies` | 读写 Bing 的 `_EDGE_CD` |
| `storage` | 保存三个开关 |

`host_permissions` 只声明了 Google 各国域名和 `bing.com`，**没有** `<all_urls>`，安装时不会提示「读取所有网站数据」。

---

## 五、已知限制

1. **出口 IP 在大陆时**，Google 部分服务（如 `google.com/ncr` 本身）可能直接不可达，此时只能靠域名重定向兜底。
2. **Bing 的 `www.bing.com` 仍可能按 IP 返回中国版内容**（搜索结果本地化），扩展能保证域名不被替换，但无法改变服务端基于 IP 的内容决策。开启「英文语言偏好」可进一步降低概率。
3. 若出现 **`ERR_TOO_MANY_REDIRECTS`**，说明 Google / Bing 在服务端坚持跳转、而扩展又弹回来形成了拉锯。处理方式：
   - Google：点弹窗的「NCR 固定页」，等页面加载完再刷新
   - Bing：先在 `bing.com` 上随便搜一次，让 cookie 落地
   - 仍不行就临时关掉对应开关
4. 只处理 `main_frame`。页面内嵌的 iframe 跳转不做干预，避免影响 Google 登录、reCAPTCHA 等流程。

---

## 六、目录结构

```
google-bing-ncr/
├── manifest.json      # 由 tools/build.py 生成，勿手改
├── domains.js         # 由 tools/build.py 生成，勿手改
├── background.js      # Service Worker：规则下发 + cookie 维护
├── popup.html         # 弹窗界面
├── popup.css
├── popup.js
├── icons/             # 16 / 48 / 128
└── tools/
    ├── build.py       # 域名清单的唯一数据源，生成 manifest + domains.js
    └── make_icons.py  # 重新生成图标
```

### 增删要拦截的域名

只改 `tools/build.py` 里的 `GOOGLE_CC` 列表，然后：

```bash
python tools/build.py
```

再回到 `chrome://extensions/` 点一下扩展卡片上的刷新按钮。**不要**直接改 `manifest.json` 或 `domains.js`，下次构建会被覆盖。

---

## 七、调试

- `chrome://extensions/` → 扩展卡片 → **Service Worker** 查看 `[NCR]` 开头的日志
  正常会看到类似：`Google 规则 15 条，覆盖 90 个域名，平均每条 6.0 个`
  若「平均每条」接近 1，说明你的 Chrome 版本正则内存上限更低，规则被自动拆得更碎——功能不受影响。
  若看到 `memoryLimitExceeded` 且伴随「已跳过」，说明某个域名连单独一条规则都建不起来，把日志发出来。
- `chrome://net-export/` 抓包看实际 302 链路
- 检查 Bing cookie：DevTools → Application → Cookies → `https://www.bing.com` → `_EDGE_CD`

### 自检脚本

```bash
node tools/verify.js
```

会检查 manifest 结构、分组覆盖率、90 个域名的替换结果、仿冒域名不误伤、Bing 规则。

注意：它用 Node 的 `RegExp` 做匹配校验，**无法**复现 Chrome RE2 的内存限制——正则体积问题只能靠运行时 `isRegexSupported` 兜底，这也是扩展里保留自适应降级的原因。
