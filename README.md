# Air Outer 额度查询面板

一个可直接在本机浏览器打开的 Step Code 插件。它提供优雅的额度查询页面，API Key 的输入与保存隔离在浏览器内，查询由浏览器直连官方额度接口。

## 功能

- 查询当前额度周期的 `total`、`used`、`remaining`、`cost_currency` 与 `period_key`。
- 环形额度仪表、分段用量条、摘要指标与本次会话余额趋势。
- 支持不限额账户，显示 `∞` 与已使用额度。
- 可选「在此设备记住 Key」，默认不持久保存。
- 15 秒请求超时、单请求锁、可见时自动刷新，避免重复请求和页面卡死。
- 刷新失败时保留上次成功数据，并显示明确的提示。
- 深色 / 浅色主题、响应式布局、Ctrl/Cmd + Enter 查询、键盘焦点与减少动画支持。
- 无外部字体、分析脚本、跟踪脚本或第三方运行时依赖。

## 隐私边界

- API Key 只由 `web/index.html` 页面读取。
- MCP 工具 `open_usage_dashboard` 不接收 Key，也不调用额度接口。
- Key 不会进入 Step Code 对话、模型上下文、MCP 参数或日志。
- 查询时，浏览器直接向 `https://co.air-outer.com/desk/v2/open/cost` 发送 `Authorization` 请求头。
- 仅当勾选「在此设备记住 Key」时，Key 才会写入该浏览器对应文件来源的 `localStorage`。本地存储不是加密保险箱；在共享设备上建议保持默认不记住。

## 环境要求

- 支持声明式插件与本地 MCP Server 的 Step Code。
- Node.js 20 或更高版本，用于启动插件的 stdio MCP Server。
- 现代 Chrome、Edge、Firefox 或 Safari。

## 安装

1. 打开 Step Code 的 **Plugins → New → Import plugin**。
2. 选择交付的 `air-outer-usage-dashboard-1.1.2.zip`。
3. 导入后在插件管理中确认 `air-outer-usage-dashboard` 已安装。
4. 按宿主提示重启客户端，并用 `/mcp` 确认 MCP Server 已启动。

也可以不安装插件，直接双击打开：

```text
web/index.html
```

页面使用 `file://` 本地运行；额度接口已返回允许跨域的响应头。

## 使用

安装后，在新会话中选择 `/usage-dashboard`，或直接说：

```text
打开 Air Outer 额度查询面板
```

预期结果：本机默认浏览器打开额度面板。随后在网页中粘贴 API Key 并点击「查询额度」。

## 设计参考

重构时参考了以下 GitHub 项目的交互与信息架构，仅借鉴设计模式，未复制其业务代码：

- [QuotaHub](https://github.com/lvmiao233/QuotaHub)：侧边导航、额度卡片、图表/表格切换思路。
- [glm-quota](https://github.com/vhxubo/glm-quota)：纯静态本地页面、CSP、Key 本地保存、原始数据视图。
- [agy-context-dashboard](https://github.com/wycocoyu/agy-context-dashboard)：额度进度、状态标签与紧凑信息层级。
- [cliproxyapi-usage-dashboard](https://github.com/zhanglunet/cliproxyapi-usage-dashboard)：摘要指标、趋势图与详情分区。

## 安全说明

- 不要将 Key 粘贴到 Step Code 聊天输入框。
- 清除本地 Key 只会删除当前浏览器保存的值，不会吊销 Key；如需吊销请到服务提供方操作。
- 自动刷新每 60 秒触发一次，页面不可见时暂停，且不会与正在执行的请求重叠。
- 会话趋势只保存数值与时间，不保存 API Key；关闭浏览器会话后自动清除。
