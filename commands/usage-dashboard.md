---
description: 打开本机 Air Outer 额度查询网页面板
---

请调用 `air-outer-usage-dashboard` 插件的 `open_usage_dashboard` 工具，为用户打开本机额度查询面板。

规则：
1. 不要索取、读取、记录或复述用户的 API Key。
2. 不要自行调用额度接口，也不要把任何凭据放入工具参数。
3. 工具成功后，简短提示用户已打开本机浏览器面板，Key 只会在网页与本地浏览器存储中使用。
4. 若工具失败，转述错误并建议用户直接打开插件目录中的 `web/index.html`。
