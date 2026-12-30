# IP 归属地查询工具

区县级精度的 IP 归属地查询工具。后端封装国内数据源，前端单文件页面。

> 仓库地址：https://github.com/zlalduene/ip-to-location

## 启动

**双击 `start.bat`**（推荐）——会自动启动服务并打开浏览器页面。

- 如果服务已在运行，会直接打开页面，不会重复启动、不会报错
- 如果 Node.js 未安装，会给出明确提示

其他方式：

```bash
node start.js          # 启动服务 + 自动打开浏览器（跨平台）
node server/server.js  # 只启动服务，手动访问
```

访问地址 <http://127.0.0.1:8848>，端口可用环境变量 `PORT` 覆盖。

> `start.bat` 和 `open.bat` 是纯 ASCII 内容的批处理文件，调用 `start.js` 完成实际逻辑——这样可以完全避开 Windows cmd 的中文编码问题。

## 为什么需要后端

ip.cn 的查询接口 `my.ip.cn/json` 需要一个 `ticket` 参数，该 ticket 明文内嵌在 ip.cn 首页 HTML 里（`var _ticket = "..."`，42 位十六进制）。ip.cn 首页**不返回 CORS 头**，浏览器跨域读不到 ticket，所以必须由本地后端抓取并代理。前端只与 `127.0.0.1:8848` 通信，不存在跨域问题。

## 数据源与精度

| 优先级 | 数据源 | 精度 | 说明 |
|---|---|---|---|
| 1 | ip.cn（ipip 同源国内库） | 省 / 市 / **区县** / 运营商 | 主源，唯一能到区县级 |
| 2 | myip.ipip.net | 省 / 市 / 运营商 | ipip 官方免登录接口 |
| 3 | ip-api.com | 国家 / 省 / 市 / 经纬度 | 海外库，含市级中心坐标 |

主源失败时自动降级到下一源，结果里会带 `fallback: true` 和 `fallbackFrom` 降级链，前端会显示降级提示。

**精度上限是区县级。** 所有免费接口都无法到街道 / 门牌级。

### district 字段的规律

- 运营商 IP（电信 / 联通 / 移动）→ 有区县
- 云厂商 / 泛播 IP（阿里云、腾讯云、谷歌云、Cloudflare）→ 无区县，精度降为地级市或国家级

判断"是不是真实家庭宽带"时，用 `isp` + `district` 是否有值组合判断：ISP 是"阿里云 / 腾讯云 / XX 数据中心"且 district 为空，说明是机房 IP。

## 接口

```bash
# 健康检查
curl http://127.0.0.1:8848/api/health

# 单个查询（省略 ip 则查自己）
curl "http://127.0.0.1:8848/api/query?ip=183.156.25.200"
curl "http://127.0.0.1:8848/api/query"

# 批量查询（最多 50 条）
curl -X POST http://127.0.0.1:8848/api/batch \
  -H "Content-Type: application/json" \
  -d '{"ips":["183.156.25.200","8.8.8.8"]}'
```

查询响应字段：

| 字段 | 说明 |
|---|---|
| `location` | 拼接好的完整归属地，如 `中国 浙江 杭州 萧山` |
| `precision` / `precisionLevel` | 精度等级文案 / 数值（1 国 / 2 省 / 3 市 / 4 区县） |
| `source` / `sourceLabel` | 实际命中的数据源 |
| `fallback` / `fallbackFrom` | 是否降级 / 降级链 |
| `version` | IPv4 或 IPv6 |

## 前端功能

- 单个查询 / 查我的 IP
- 批量查询（每行一个 IP，最多 50 条，表格展示并统计覆盖区县数）
- 结果卡片：IP、归属地、精度徽章、来源、IP 版本、分字段明细
- 查询历史（最多 12 条，存于页面内存，可单条删除或清空）
- 响应式布局，深色模式自适应

## 目录结构

```
ip-lookup/
├── start.js             # 启动器：检测端口 → 启动服务 → 自动打开浏览器
├── start.bat            # Windows 双击启动（纯 ASCII，转调 start.js）
├── open.bat             # 同上，保留的入口
├── server/
│   ├── server.js        # HTTP 服务：静态资源 + /api/query + /api/batch
│   ├── ip-lookup.js     # 数据源封装、ticket 缓存与刷新、多源降级
│   └── ip-validate.js   # IPv4 / IPv6 合法性校验
├── public/
│   └── index.html       # 前端单文件页面
└── README.md
```

## 已知限制

- ticket 缓存 10 分钟；接口返回 `ticket expire` / `auth error` 时会自动失效并重新抓取
- ticket 校验**与 Referer 无关**（实测无 Referer 也能通过），但仍保留 `Referer: https://ip.cn/` 以降低被风控的概率
- 海外接口的经纬度是**市级中心坐标**，不是 IP 实际位置，只作参考
- 前端历史记录存在页面内存，刷新即清空，不写入 localStorage
