# 井智巡 GeoInspect

面向市政设施巡检场景的无人机实时监控前端。系统通过 WebRTC 接收无人机影像，通过 WebSocket 接收飞行遥测、RTK 坐标和目标检测结果，并在电脑端统一展示视频、位置、飞行状态与井盖异常事件。

> 本仓库目前是可运行的前端演示与通信协议接入框架。页面内置模拟巡检数据和本机摄像头预览；接入真实无人机时，需要根据设备厂商 SDK、视频网关及遥测协议完成服务端适配。

[在线演示](https://geoinspect-drone-console.mushers.chatgpt.site)

![井智巡 GeoInspect 项目预览](./public/og.png)

## 项目功能

- 远程链路：使用 WebSocket 完成信令与遥测数据传输，使用 WebRTC 接收实时视频流
- 蓝牙接入：通过 Web Bluetooth 搜索并连接附近设备，适合设备发现与低速遥测
- 实时监控：展示无人机画面、飞行高度、速度、航向、电量和链路信号
- RTK 定位：展示经纬度、卫星数量、定位状态和巡检轨迹
- 目标检测：可视化井盖检测框、异常类型、置信度和事件等级
- 事件管理：汇总检测结果，并支持导出 UTF-8 CSV 文件
- 演示模式：优先调用本机摄像头；无摄像头权限时使用数字航拍画面和模拟遥测
- 响应式界面：适配桌面端和不同宽度的浏览器窗口

## 系统结构

```mermaid
flowchart LR
    A["无人机 / 机载计算单元"] -->|视频流| B["WebRTC 网关"]
    A -->|RTK、姿态、设备状态| C["WebSocket 网关"]
    D["目标检测服务"] -->|检测事件| C
    B --> E["GeoInspect 电脑端"]
    C --> E
    F["蓝牙设备"] -->|设备发现 / 低速遥测| E
    E --> G["实时影像"]
    E --> H["GIS 与 RTK 位置"]
    E --> I["检测事件与 CSV"]
```

## 技术栈

- React 19
- TypeScript
- Next.js / vinext
- Vite
- WebRTC
- WebSocket
- Web Bluetooth
- Cloudflare Workers 兼容构建

## 本地运行

### 环境要求

- Node.js `>= 22.13.0`
- pnpm（推荐）或 npm
- 桌面版 Chrome / Edge（使用 Web Bluetooth 时）

### 使用 pnpm

```bash
pnpm install
pnpm exec vinext dev
```

浏览器访问：

```text
http://localhost:3000
```

生产构建：

```bash
pnpm exec vinext build
```

也可以使用 npm：

```bash
npm install
npx vinext dev
```

## 远程网关协议

前端默认将远程地址视为 WebSocket 信令服务器。连接建立后，浏览器会发送：

```json
{
  "type": "viewer-ready",
  "role": "dashboard"
}
```

### WebRTC 信令

网关向浏览器发送 Offer：

```json
{
  "type": "offer",
  "sdp": {
    "type": "offer",
    "sdp": "..."
  }
}
```

浏览器返回 Answer：

```json
{
  "type": "answer",
  "sdp": {
    "type": "answer",
    "sdp": "..."
  }
}
```

双方通过以下格式交换 ICE Candidate：

```json
{
  "type": "candidate",
  "candidate": {
    "candidate": "...",
    "sdpMid": "0",
    "sdpMLineIndex": 0
  }
}
```

### 遥测消息

```json
{
  "type": "telemetry",
  "data": {
    "lat": 31.230391,
    "lng": 121.473701,
    "altitude": 42.6,
    "speed": 7.4,
    "battery": 86,
    "satellites": 24,
    "signal": 93,
    "heading": 128
  }
}
```

### 目标检测消息

```json
{
  "type": "detection",
  "data": {
    "id": "MH-2026-0042",
    "type": "井盖破损",
    "confidence": 0.94,
    "lat": 31.230391,
    "lng": 121.473701,
    "severity": "高",
    "time": "14:32:08"
  }
}
```

## 目录说明

```text
geoinspect-frontend/
├─ app/
│  ├─ page.tsx          # 仪表盘页面与连接逻辑
│  ├─ globals.css       # 页面视觉样式
│  └─ layout.tsx        # 页面元信息
├─ public/
│  └─ og.png            # 项目预览图
├─ tests/               # 页面构建测试
├─ package.json
└─ README.md
```


