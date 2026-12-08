/* 无国界搜索 · 弹窗逻辑 */

const DEFAULT_SETTINGS = {
  google: true,
  bing: true,
  bingEnglish: false,
};

// 设置项 -> 对应开关元素
const SWITCHES = {
  google: 'opt-google',
  bing: 'opt-bing',
  bingEnglish: 'opt-bing-en',
};

const statusEl = document.getElementById('status');
const dotEl = document.getElementById('dot');
const bingRow = document.querySelector('.row.nested');

/* ---------------------------------------------------------------------------
 * 状态文案
 * -------------------------------------------------------------------------*/
function renderStatus(settings) {
  const parts = [];
  if (settings.google) parts.push('Google');
  if (settings.bing) parts.push('Bing');

  if (parts.length === 0) {
    dotEl.classList.remove('on');
    statusEl.textContent = '全部关闭，当前不拦截任何跳转';
  } else {
    dotEl.classList.add('on');
    statusEl.textContent = '已生效：' + parts.join(' + ') + ' 已锁定';
  }
}

/* ---------------------------------------------------------------------------
 * 初始化
 * -------------------------------------------------------------------------*/
async function init() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  const settings = Object.assign({}, DEFAULT_SETTINGS, stored);

  for (const key of Object.keys(SWITCHES)) {
    const el = document.getElementById(SWITCHES[key]);
    el.checked = !!settings[key];

    el.addEventListener('change', async (e) => {
      await chrome.storage.sync.set({ [key]: e.target.checked });
      settings[key] = e.target.checked;
      // 「英文偏好」依赖 Bing 主开关，关闭 Bing 时把它置灰
      bingRow.classList.toggle('disabled', !settings.bing);
      renderStatus(settings);
    });
  }

  bingRow.classList.toggle('disabled', !settings.bing);
  renderStatus(settings);
}

/* ---------------------------------------------------------------------------
 * 手动兜底按钮
 * -------------------------------------------------------------------------*/
document.getElementById('btn-ncr').addEventListener('click', () => {
  // 打开 Google 官方的 no-country-redirect 页，写入持久标记
  chrome.tabs.create({ url: 'https://www.google.com/ncr' });
});

document.getElementById('btn-bing').addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://www.bing.com/?cc=us&setlang=en' });
});

init();
