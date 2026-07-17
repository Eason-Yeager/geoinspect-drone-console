"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type LinkMode = "remote" | "bluetooth";
type LinkState = "idle" | "connecting" | "connected" | "error";

type Telemetry = {
  lat: number;
  lng: number;
  altitude: number;
  speed: number;
  battery: number;
  satellites: number;
  signal: number;
  heading: number;
};

type Detection = {
  id: string;
  type: string;
  confidence: number;
  lat: number;
  lng: number;
  severity: "正常" | "关注" | "告警";
  time: string;
};

type BluetoothDeviceLike = {
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{ connected: boolean }>;
    disconnect?: () => void;
  };
};

type BluetoothNavigator = Navigator & {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices: boolean;
      optionalServices?: string[];
    }) => Promise<BluetoothDeviceLike>;
  };
};

const initialTelemetry: Telemetry = {
  lat: 31.23037,
  lng: 121.4737,
  altitude: 42.8,
  speed: 7.4,
  battery: 76,
  satellites: 18,
  signal: 92,
  heading: 128,
};

const seedDetections: Detection[] = [
  {
    id: "MH-0241",
    type: "井盖破损",
    confidence: 0.94,
    lat: 31.23061,
    lng: 121.47342,
    severity: "告警",
    time: "14:32:18",
  },
  {
    id: "MH-0240",
    type: "井盖偏移",
    confidence: 0.89,
    lat: 31.23045,
    lng: 121.47358,
    severity: "关注",
    time: "14:31:44",
  },
  {
    id: "MH-0239",
    type: "井盖正常",
    confidence: 0.97,
    lat: 31.23023,
    lng: 121.47381,
    severity: "正常",
    time: "14:30:57",
  },
];

function formatState(state: LinkState) {
  if (state === "connecting") return "正在连接";
  if (state === "connected") return "链路在线";
  if (state === "error") return "连接失败";
  return "等待连接";
}

export default function Home() {
  const [mode, setMode] = useState<LinkMode>("remote");
  const [linkState, setLinkState] = useState<LinkState>("idle");
  const [deviceName, setDeviceName] = useState("未选择设备");
  const [signalingUrl, setSignalingUrl] = useState("wss://gateway.example.com/drone/geo-01");
  const [telemetry, setTelemetry] = useState(initialTelemetry);
  const [detections, setDetections] = useState(seedDetections);
  const [demoActive, setDemoActive] = useState(false);
  const [streamLabel, setStreamLabel] = useState("等待视频流");
  const [message, setMessage] = useState("请选择一种链路并连接无人机");

  const videoRef = useRef<HTMLVideoElement>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const bluetoothRef = useRef<BluetoothDeviceLike | null>(null);

  const averageConfidence = useMemo(() => {
    if (!detections.length) return "0.0";
    return (
      (detections.reduce((sum, item) => sum + item.confidence, 0) /
        detections.length) *
      100
    ).toFixed(1);
  }, [detections]);

  useEffect(() => {
    if (!demoActive) return;
    const timer = window.setInterval(() => {
      setTelemetry((current) => ({
        ...current,
        lat: current.lat + 0.000012,
        lng: current.lng + 0.000018,
        altitude: Math.max(38, current.altitude + (Math.random() - 0.48) * 0.7),
        speed: 6.8 + Math.random() * 1.4,
        battery: Math.max(12, current.battery - 0.04),
        signal: Math.round(88 + Math.random() * 8),
        heading: (current.heading + 2) % 360,
      }));
    }, 1200);
    return () => window.clearInterval(timer);
  }, [demoActive]);

  useEffect(() => {
    return () => disconnectAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateFromGateway(payload: Record<string, unknown>) {
    if (payload.type === "telemetry" && payload.data) {
      setTelemetry((current) => ({
        ...current,
        ...(payload.data as Partial<Telemetry>),
      }));
    }
    if (payload.type === "detection" && payload.data) {
      const incoming = payload.data as Detection;
      setDetections((current) => [incoming, ...current].slice(0, 20));
    }
  }

  async function connectRemote() {
    if (!signalingUrl.startsWith("ws")) {
      setLinkState("error");
      setMessage("请输入 ws:// 或 wss:// 信令地址");
      return;
    }

    setLinkState("connecting");
    setMessage("正在建立远程视频与遥测链路…");

    try {
      const peer = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      });
      const socket = new WebSocket(signalingUrl);
      peerRef.current = peer;
      socketRef.current = socket;

      peer.ontrack = (event) => {
        if (videoRef.current && event.streams[0]) {
          videoRef.current.srcObject = event.streams[0];
          setStreamLabel("WebRTC 实时视频");
        }
      };

      peer.onicecandidate = (event) => {
        if (event.candidate && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: "candidate", candidate: event.candidate }));
        }
      };

      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") {
          setLinkState("connected");
          setMessage("远程链路已建立，正在接收实时数据");
        }
        if (["failed", "disconnected", "closed"].includes(peer.connectionState)) {
          setLinkState("error");
          setMessage("远程链路已中断，请检查网关与网络");
        }
      };

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: "viewer-ready", role: "dashboard" }));
        setMessage("信令服务器已连接，等待无人机视频流");
      };

      socket.onmessage = async (event) => {
        const payload = JSON.parse(event.data) as Record<string, unknown>;
        if (payload.type === "offer") {
          await peer.setRemoteDescription(payload.sdp as RTCSessionDescriptionInit);
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          socket.send(JSON.stringify({ type: "answer", sdp: answer }));
        } else if (payload.type === "candidate" && payload.candidate) {
          await peer.addIceCandidate(payload.candidate as RTCIceCandidateInit);
        } else {
          updateFromGateway(payload);
        }
      };

      socket.onerror = () => {
        setLinkState("error");
        setMessage("无法连接信令服务器；可先启用演示模式查看页面");
      };
    } catch {
      setLinkState("error");
      setMessage("远程连接初始化失败，请检查地址与浏览器权限");
    }
  }

  async function connectBluetooth() {
    setLinkState("connecting");
    setMessage("正在打开附近蓝牙设备列表…");
    const bluetooth = (navigator as BluetoothNavigator).bluetooth;

    if (!bluetooth) {
      setLinkState("error");
      setMessage("当前浏览器不支持 Web Bluetooth，请使用桌面版 Chrome 或 Edge");
      return;
    }

    try {
      const device = await bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ["battery_service", "device_information"],
      });
      bluetoothRef.current = device;
      setDeviceName(device.name || "未命名无人机设备");
      if (device.gatt) await device.gatt.connect();
      setLinkState("connected");
      setMessage("蓝牙遥测链路已连接；视频仍需通过远程网络传输");
      setStreamLabel("蓝牙遥测在线 · 视频未接入");
    } catch {
      setLinkState("idle");
      setMessage("已取消设备选择或连接失败");
    }
  }

  async function startCameraPreview() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      localStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        setStreamLabel("本机摄像头 · 视频链路演示");
      }
      setLinkState("connected");
      setDemoActive(true);
      setMessage("演示模式已启动，遥测与检测数据为模拟数据");
    } catch {
      setDemoActive(true);
      setLinkState("connected");
      setStreamLabel("数字航拍画面 · 演示模式");
      setMessage("演示模式已启动，遥测与检测数据为模拟数据");
    }
  }

  function disconnectAll() {
    socketRef.current?.close();
    peerRef.current?.close();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    bluetoothRef.current?.gatt?.disconnect?.();
    socketRef.current = null;
    peerRef.current = null;
    localStreamRef.current = null;
    bluetoothRef.current = null;
    setDemoActive(false);
    setLinkState("idle");
    setStreamLabel("等待视频流");
    setMessage("链路已断开");
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  function exportEvents() {
    const header = "编号,类型,置信度,纬度,经度,等级,时间\n";
    const rows = detections
      .map((item) =>
        [
          item.id,
          item.type,
          item.confidence,
          item.lat,
          item.lng,
          item.severity,
          item.time,
        ].join(","),
      )
      .join("\n");
    const url = URL.createObjectURL(
      new Blob(["\ufeff" + header + rows], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `geoinspect-events-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">G</span>
          <div>
            <strong>井智巡 GeoInspect</strong>
            <span>无人机市政设施实时巡检平台</span>
          </div>
        </div>
        <div className="topbar-actions">
          <div className={`live-pill ${linkState}`}>
            <span className="status-dot" />
            {formatState(linkState)}
          </div>
          <button className="ghost-button" onClick={exportEvents}>
            导出巡检事件
          </button>
          <div className="operator">
            <span>WY</span>
            <div>
              <strong>巡检控制台</strong>
              <small>上海 · 任务 GEO-0718</small>
            </div>
          </div>
        </div>
      </header>

      <section className="workspace">
        <aside className="connection-panel panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">LINK CONTROL</span>
              <h2>无人机链路</h2>
            </div>
            <span className="panel-number">01</span>
          </div>

          <div className="mode-switch" role="tablist" aria-label="连接方式">
            <button
              className={mode === "remote" ? "active" : ""}
              onClick={() => setMode("remote")}
            >
              远程链路
            </button>
            <button
              className={mode === "bluetooth" ? "active" : ""}
              onClick={() => setMode("bluetooth")}
            >
              蓝牙遥测
            </button>
          </div>

          {mode === "remote" ? (
            <div className="connection-form">
              <label>
                信令服务器
                <input
                  value={signalingUrl}
                  onChange={(event) => setSignalingUrl(event.target.value)}
                  placeholder="wss://gateway.example.com/drone/id"
                />
              </label>
              <div className="protocol-row">
                <span>视频</span><strong>WebRTC</strong>
                <span>遥测</span><strong>WebSocket</strong>
              </div>
              <button
                className="primary-button"
                onClick={connectRemote}
                disabled={linkState === "connecting"}
              >
                {linkState === "connecting" ? "正在建立链路…" : "连接远程无人机"}
              </button>
            </div>
          ) : (
            <div className="connection-form">
              <div className="device-card">
                <span className="device-icon">⌁</span>
                <div>
                  <small>当前设备</small>
                  <strong>{deviceName}</strong>
                </div>
                <span className="device-type">BLE GATT</span>
              </div>
              <p className="helper">
                蓝牙用于近距离配对、状态与遥测；实时视频仍建议使用 Wi-Fi/4G/5G 远程链路。
              </p>
              <button
                className="primary-button"
                onClick={connectBluetooth}
                disabled={linkState === "connecting"}
              >
                搜索附近设备
              </button>
            </div>
          )}

          <div className="system-message">
            <span className="message-icon">i</span>
            <p>{message}</p>
          </div>

          <div className="quick-actions">
            <button onClick={startCameraPreview}>
              <span>▶</span>
              启动演示
            </button>
            <button onClick={disconnectAll}>
              <span>×</span>
              断开链路
            </button>
          </div>

          <div className="pipeline">
            <span>无人机端</span>
            <i />
            <span>边缘网关</span>
            <i />
            <span>浏览器</span>
          </div>
        </aside>

        <section className="video-panel panel">
          <div className="video-toolbar">
            <div>
              <span className="recording-dot" />
              <strong>CAM 01 · 主视角</strong>
              <span className="stream-label">{streamLabel}</span>
            </div>
            <div className="video-meta">
              <span>1080P</span>
              <span>25 FPS</span>
              <span>延迟 86 ms</span>
            </div>
          </div>

          <div className={`video-stage ${demoActive ? "demo-active" : ""}`}>
            <video ref={videoRef} autoPlay muted playsInline />
            <div className="synthetic-feed" aria-hidden="true">
              <div className="road road-a" />
              <div className="road road-b" />
              <div className="city-block block-a" />
              <div className="city-block block-b" />
              <div className="city-block block-c" />
              <div className="tree-cluster tree-a" />
              <div className="tree-cluster tree-b" />
            </div>

            <div className="flight-hud">
              <div className="hud-left">
                <span>ALT</span><strong>{telemetry.altitude.toFixed(1)} m</strong>
                <span>SPD</span><strong>{telemetry.speed.toFixed(1)} m/s</strong>
              </div>
              <div className="crosshair"><span /><i /></div>
              <div className="hud-right">
                <span>HDG</span><strong>{Math.round(telemetry.heading)}°</strong>
                <span>GPS</span><strong>RTK FIX</strong>
              </div>
            </div>

            <div className="detection-box detection-one">
              <span>井盖破损 · 94%</span>
            </div>
            <div className="detection-box detection-two">
              <span>井盖偏移 · 89%</span>
            </div>
            <div className="coordinate-chip">
              <span>实时坐标</span>
              <strong>{telemetry.lat.toFixed(6)}, {telemetry.lng.toFixed(6)}</strong>
            </div>
          </div>

          <div className="video-footer">
            <div className="timeline">
              <span>14:32:00</span>
              <div><i /></div>
              <span>LIVE</span>
            </div>
            <div className="model-status">
              <span>YOLO 推理</span>
              <strong>12.4 ms</strong>
              <span>置信度均值</span>
              <strong>{averageConfidence}%</strong>
            </div>
          </div>
        </section>

        <aside className="telemetry-column">
          <section className="map-panel panel">
            <div className="panel-heading compact">
              <div>
                <span className="eyebrow">LIVE POSITION</span>
                <h2>实时位置</h2>
              </div>
              <span className="map-mode">RTK FIX</span>
            </div>
            <div className="mini-map">
              <div className="map-road horizontal" />
              <div className="map-road vertical" />
              <div className="map-road diagonal" />
              <div className="route-segment route-one" />
              <div className="route-segment route-two" />
              <div className="route-segment route-three" />
              <span className="route-start" />
              <div className="drone-marker">
                <span>◆</span>
                <small>GEO-01</small>
              </div>
              {detections.slice(0, 2).map((item, index) => (
                <button
                  key={item.id}
                  className={`alert-marker marker-${index + 1}`}
                  title={`${item.type} ${Math.round(item.confidence * 100)}%`}
                >
                  !
                </button>
              ))}
              <div className="map-scale">50 m</div>
            </div>
            <div className="coordinate-row">
              <div><span>纬度</span><strong>{telemetry.lat.toFixed(6)}°</strong></div>
              <div><span>经度</span><strong>{telemetry.lng.toFixed(6)}°</strong></div>
            </div>
          </section>

          <section className="metrics-panel panel">
            <div className="metric">
              <span className="metric-symbol">◒</span>
              <div><small>电池电量</small><strong>{telemetry.battery.toFixed(0)}%</strong></div>
              <div className="meter"><i style={{ width: `${telemetry.battery}%` }} /></div>
            </div>
            <div className="metric-grid">
              <div><small>链路信号</small><strong>{telemetry.signal}%</strong><span>稳定</span></div>
              <div><small>卫星数量</small><strong>{telemetry.satellites}</strong><span>RTK 固定解</span></div>
              <div><small>巡检里程</small><strong>2.84</strong><span>km</span></div>
              <div><small>发现事件</small><strong>{detections.length}</strong><span>处待确认</span></div>
            </div>
          </section>
        </aside>

        <section className="events-panel panel">
          <div className="panel-heading events-heading">
            <div>
              <span className="eyebrow">INSPECTION EVENTS</span>
              <h2>实时识别事件</h2>
            </div>
            <div className="event-summary">
              <span><i className="danger" />告警 1</span>
              <span><i className="warning" />关注 1</span>
              <span><i className="normal" />正常 1</span>
            </div>
          </div>
          <div className="event-table">
            <div className="event-row table-head">
              <span>设施编号</span><span>识别结果</span><span>置信度</span>
              <span>地理位置</span><span>时间</span><span>状态</span>
            </div>
            {detections.map((item) => (
              <div className="event-row" key={item.id}>
                <strong>{item.id}</strong>
                <span>{item.type}</span>
                <span className="confidence"><i style={{ width: `${item.confidence * 100}%` }} />{Math.round(item.confidence * 100)}%</span>
                <span>{item.lat.toFixed(5)}, {item.lng.toFixed(5)}</span>
                <span>{item.time}</span>
                <span className={`severity ${item.severity}`}>{item.severity}</span>
              </div>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}
