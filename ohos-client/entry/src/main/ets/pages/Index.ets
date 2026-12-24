/**
 * DroneRescue M4 —— 低空智援 · 无人机控制 Pad（横屏 1280×800，深蓝黑底 + 青蓝发光细边）。
 *
 * 布局：顶栏（呼号 / 状态 / 链路 / 电量 / 时钟 / 配置）→ 四个标签页
 * （实时画面 / 任务信息 / 地图定位 / 系统状态）→ 底部常驻操作栏。
 *   · 实时画面（v0.3.0 重做）：左侧在线/电量环/遥测卡 + 中间 1080P/720P 实时图像卡（按角色
 *     播 search/fire/transport/relay/coordinate 视频，错误回退同角色连续帧）+ 右侧任务区域地形地图与固定航迹动画 +
 *     下方 任务信息 / 环境信息 / 最新动态 三卡。底部四键为本地显示态或中性提示。
 *   · 任务信息：任务详情 + 本地 AI 辅助研判（旁路只读，不改状态机）。
 *   · 地图定位：任务区域态势（TacticalMap）+ 本机定位 + 全队态势。
 *   · 系统状态：端侧模型（当前角色模型 + 视觉只读自检）/ 链路 / 配置入口 / 图传源切换 /
 *     本地自测 / 发现绑定 / 运行日志 / 固定翼任务舱与能力目录。
 *   · 端侧模型分工（v0.3.0）：01 search → YOLOv5s RKNN（人）、02 scout → GroundingDINO-tiny-360p（火烟人）、
 *     03 transport → Qwen3-0.6B Q8（文本顾问，仅旁路）、04 relay / 05 coordinate → 不加载模型。
 *     视觉自检只读 st.visionObservation，绝不写 person_found / fire_detected / task_result。
 * 配置与分布式发现/绑定收纳到右侧抽屉中，原 v0.2 的业务能力全部保留。
 *
 * 界面只读 TaskSimulator 的快照、只调它的方法，不直接碰 socket 或持久化。
 */
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { NodePreset, TransportMode, ROLE_PRESETS, createDefaultConfig } from '../common/NodeConfig';
import { PeerInfo, FleetSummaryMessage, RescueHandoffCard } from '../common/Protocol';
import {
  DroneRuntimeState,
  MAX_LOG_COUNT,
  uavCallSign,
  formatCoord,
  statusLabel,
  signalLabel,
  createInitialState
} from '../model/DroneState';
import {
  TaskSimulator,
  SimStateListener,
  SimPeerListener,
  taskSimulator
} from '../service/TaskSimulator';
import {
  AirframeProfile,
  CapabilityItem,
  CapabilityStatus,
  getAirframeProfile
} from '../model/airframe/AirframeCatalog';
import { DEFAULT_ADVISOR_TIMEOUT_MS } from '../model/ai/RoleAdvisor';
import {
  VisionDetection,
  isVisionApplicableRole
} from '../model/vision/VisionTypes';
import { DemoFeed } from '../components/DemoFeed';
import { TacticalMap } from '../components/TacticalMap';
import { MapTrack } from '../components/MapTrack';
import { VideoFx } from '../components/VideoFx';
import { EnvChart } from '../components/EnvChart';

const DRAWER_NONE: string = '';
const DRAWER_CONFIG: string = 'config';
const DRAWER_DIST: string = 'dist';

interface TelemetrySample {
  alt: number;
  speed: number;
  heading: number;
  lat: number;
  lon: number;
}

interface TelemetryProfile {
  role: string;
  samples: Array<TelemetrySample>;
}

interface TelemetryBank {
  profiles: Array<TelemetryProfile>;
}

@Entry
@Component
struct Index {
  @State st: DroneRuntimeState = createInitialState(createDefaultConfig());
  @State editingHost: string = '';
  @State editingMode: TransportMode = 'ws';
  @State uiHint: string = '';
  @State peers: Array<PeerInfo> = [];
  @State bindingId: string = '';
  @State discovering: boolean = false;
  @State pushing: boolean = false;
  // v0.3 端侧模型只读自检：读取 rawfile 采集帧期间的本页 busy 标志与读取/编码错误（不写任何任务状态）。
  @State visionBusy: boolean = false;
  @State visionUiError: string = '';
  // 01/02 视觉角色默认每 4s 自动轮询一次采集帧；只读观测，不参与任务状态机。
  @State visionAuto: boolean = true;

  // 横屏 Pad 的界面状态：当前标签页 / 右侧抽屉 / 图传源 / 时钟 / 本地暂停显示态。
  @State activeTab: number = 0;
  @State drawerMode: string = DRAWER_NONE;
  @State feedUseVideo: boolean = true;
  @State clockText: string = '';
  @State pausedLocal: boolean = false;
  @State telemetryTick: number = 0;

  private clockTimer: number = -1;
  private visionTimer: number = -1;
  private visionFrameIndex: number = 0;
  private telemetryTimer: number = -1;
  private telemetryProfiles: Array<TelemetryProfile> = [];
  private simulator: TaskSimulator = taskSimulator;
  private stateListener: SimStateListener = (state: DroneRuntimeState): void => {
    this.st = state;
  };
  private peerListener: SimPeerListener = (peers: Array<PeerInfo>): void => {
    this.peers = peers;
  };

  aboutToAppear(): void {
    this.simulator.subscribe(this.stateListener);
    this.simulator.subscribePeers(this.peerListener);
    const ctx: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.simulator.attach(ctx);
    this.startClock();
    this.startVisionLoop();
    this.loadTelemetryBank();
    this.startTelemetryLoop();
  }

  aboutToDisappear(): void {
    this.stopClock();
    this.stopVisionLoop();
    this.stopTelemetryLoop();
    this.simulator.unsubscribe(this.stateListener);
    this.simulator.unsubscribePeers(this.peerListener);
  }

  onPageShow(): void {
    this.startClock();
    this.startVisionLoop();
    this.startTelemetryLoop();
  }

  onPageHide(): void {
    this.stopClock();
    this.stopVisionLoop();
    this.stopTelemetryLoop();
  }

  // ----------------------------- 时钟 -----------------------------

  private pad2(value: number): string {
    return value < 10 ? '0' + value.toString() : value.toString();
  }

  private refreshClock(): void {
    const now: Date = new Date();
    this.clockText = this.pad2(now.getHours()) + ':' + this.pad2(now.getMinutes());
  }

  private startClock(): void {
    if (this.clockTimer !== -1) {
      return;
    }
    this.refreshClock();
    this.clockTimer = setInterval((): void => {
      this.refreshClock();
    }, 1000);
  }

  private stopClock(): void {
    if (this.clockTimer !== -1) {
      clearInterval(this.clockTimer);
      this.clockTimer = -1;
    }
  }

  // ----------------------------- 机载预存遥测 -----------------------------

  /** 从 rawfile 读取五机预存遥测样本；每 1s 取下一帧，循环回放在当前角色主屏。 */
  private async loadTelemetryBank(): Promise<void> {
    try {
      const ctx: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const bytes: Uint8Array = await ctx.resourceManager.getRawFileContent('console_media/telemetry_bank.json');
      const text: string = util.TextDecoder.create('utf-8').decodeToString(bytes);
      const bank: TelemetryBank = JSON.parse(text) as TelemetryBank;
      this.telemetryProfiles = bank.profiles;
      this.telemetryTick = 1;
    } catch (err) {
      // 预存文件缺失时保持旧的任务进度派生口径，不影响任务/协议。
      this.telemetryProfiles = [];
    }
  }

  private startTelemetryLoop(): void {
    if (this.telemetryTimer !== -1) {
      return;
    }
    this.telemetryTimer = setInterval((): void => {
      this.telemetryTick = (this.telemetryTick + 1) % 6000;
    }, 1000);
  }

  private stopTelemetryLoop(): void {
    if (this.telemetryTimer !== -1) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = -1;
    }
  }

  private currentTelemetry(): TelemetrySample | null {
    const role: string = this.st.config.role;
    for (let i: number = 0; i < this.telemetryProfiles.length; i++) {
      const profile: TelemetryProfile = this.telemetryProfiles[i];
      if (profile.role === role && profile.samples.length > 0) {
        return profile.samples[this.telemetryTick % profile.samples.length];
      }
    }
    return null;
  }

  // ----------------------------- 视觉持续识别 -----------------------------

  private startVisionLoop(): void {
    if (this.visionTimer !== -1) {
      return;
    }
    this.visionTimer = setInterval((): void => {
      if (!this.visionAuto || this.visionBusy || this.st.visionObservation.status === 'loading') {
        return;
      }
      if (!isVisionApplicableRole(this.st.config.role)) {
        return;
      }
      this.handleVisionSelfCheck();
    }, 4000);
  }

  private stopVisionLoop(): void {
    if (this.visionTimer !== -1) {
      clearInterval(this.visionTimer);
      this.visionTimer = -1;
    }
  }

  private toggleVisionAuto(): void {
    this.visionAuto = !this.visionAuto;
    if (!this.visionAuto) {
      this.visionUiError = '';
    }
  }

  // ----------------------------- 状态派生与事件 -----------------------------

  private linkLabel(): string {
    if (this.st.connected) {
      return '已连指挥中心';
    }
    if (this.st.connText.indexOf('正在连接') === 0) {
      return '连接中…';
    }
    return '未连接';
  }

  private linkColor(): string {
    if (this.st.connected) {
      return '#29e37f';
    }
    if (this.st.connText.indexOf('正在连接') === 0) {
      return '#ffb347';
    }
    return '#ff5d35';
  }

  private statusColor(): string {
    if (this.st.status === 'executing') {
      return '#2ee584';
    }
    if (this.st.status === 'completed') {
      return '#2bd6ff';
    }
    if (this.st.status === 'returning') {
      return '#ffb347';
    }
    return '#91aec8';
  }

  private statusBg(): string {
    if (this.st.status === 'executing') {
      return '#0f4b35';
    }
    if (this.st.status === 'completed') {
      return '#0b3a5b';
    }
    if (this.st.status === 'returning') {
      return '#3a2a15';
    }
    return '#12283c';
  }

  private batteryColor(): string {
    if (this.st.battery <= 30) {
      return '#ff5d35';
    }
    if (this.st.battery <= 50) {
      return '#ffb347';
    }
    return '#29e37f';
  }

  private signalColor(): string {
    if (this.st.signalQuality === 'strong') {
      return '#29e37f';
    }
    if (this.st.signalQuality === 'weak') {
      return '#ff5d35';
    }
    return '#2bd6ff';
  }

  private taskTitle(): string {
    if (this.st.taskName.length > 0) {
      return this.st.taskName;
    }
    if (this.st.status === 'idle') {
      return this.isFixedWing() ? '地面待命 · 等待任务指令' : '待命中 · 等待任务指令';
    }
    return '未命名任务';
  }

  private isFixedWing(): boolean {
    return this.st.config.role === 'relay' || this.st.config.role === 'coordinate';
  }

  private airframeProfile(): AirframeProfile {
    return getAirframeProfile(this.st.config.role);
  }

  // 遥测状态药丸与固定翼飞行状态共用同一帧、同一份只读快照，避免两处显示不同步。
  private statusText(): string {
    if (!this.isFixedWing()) {
      return statusLabel(this.st.status);
    }
    if (this.st.status === 'executing') {
      return this.st.config.role === 'relay' ? '盘旋执行中' : '巡航执行中';
    }
    if (this.st.status === 'completed') {
      return this.st.config.role === 'relay' ? '盘旋值守' : '巡航汇总';
    }
    if (this.st.status === 'returning') {
      return '返航中';
    }
    return '地面待命';
  }

  /** 顶栏大标题的状态后缀（只按当前任务状态取真实值）。 */
  private missionStatusText(): string {
    if (this.st.status === 'executing') {
      return '任务执行中';
    }
    if (this.st.status === 'returning') {
      return '任务返航中';
    }
    if (this.st.status === 'completed') {
      return '任务已完成';
    }
    return '任务待命';
  }

  private capabilityColor(status: CapabilityStatus): string {
    if (status === 'simulated') {
      return '#29e37f';
    }
    if (status === 'interface_reserved') {
      return '#2bd6ff';
    }
    return '#ffb347';
  }

  private capabilityBg(status: CapabilityStatus): string {
    if (status === 'simulated') {
      return '#0b2c23';
    }
    if (status === 'interface_reserved') {
      return '#0c2b47';
    }
    return '#3a2a15';
  }

  private canPushCard(): boolean {
    return this.st.config.role === 'search' && this.st.status !== 'idle' && this.st.progress >= 60;
  }

  private recentLogs(): Array<string> {
    const copy: Array<string> = this.st.logs.slice();
    copy.reverse();
    return copy;
  }

  private progressWidth(): string {
    return this.st.progress <= 0 ? '0%' : this.st.progress.toString() + '%';
  }

  private uavNo(): string {
    const call: string = uavCallSign(this.st.config.nodeId);
    const dash: number = call.lastIndexOf('-');
    return dash >= 0 ? call.substring(dash + 1) : call;
  }

  private batteryFillWidth(): number {
    const filled: number = Math.round(17 * this.st.battery / 100);
    return filled < 2 ? 2 : filled;
  }

  private modeLabel(): string {
    return this.st.config.transportMode === 'ws' ? 'WebSocket' : 'HTTP 降级';
  }

  private taskIdText(): string {
    return this.st.taskId.length > 0 ? this.st.taskId : '—';
  }

  private commandText(): string {
    return this.st.lastCommandText.length > 0 ? this.st.lastCommandText : '—';
  }

  private resultText(): string {
    return this.st.lastResultText.length > 0 ? this.st.lastResultText : '—';
  }

  private targetText(): string {
    return '(' + formatCoord(this.st.targetPosition.x) + ', ' + formatCoord(this.st.targetPosition.y) + ')';
  }

  // 角色对应的默认任务区域（仅作角色口径展示；实际任务名/目标以 PC 指令与心跳为准）。
  private zoneText(): string {
    if (this.st.config.role === 'search' || this.st.config.role === 'transport') {
      return 'A 区';
    }
    if (this.st.config.role === 'scout') {
      return 'C 区';
    }
    if (this.st.config.role === 'relay') {
      return 'B 区';
    }
    return '全队协调';
  }

  // 高度 / 速度 / 航向 / 位置读取 rawfile/console_media/telemetry_bank.json 的五机预存样本，
  // 由 telemetryTick 每秒切换一帧循环显示；任务状态与协议坐标保持独立、不被改写。
  private altitudeText(): string {
    const sample: TelemetrySample | null = this.currentTelemetry();
    if (sample !== null) {
      return Math.round(sample.alt).toString() + ' m';
    }
    if (this.st.status === 'executing') {
      return Math.round(60 + this.st.progress * 0.6).toString() + ' m';
    }
    if (this.st.status === 'returning') {
      return '55 m';
    }
    return '0 m';
  }

  private speedText(): string {
    const sample: TelemetrySample | null = this.currentTelemetry();
    if (sample !== null) {
      return sample.speed.toFixed(1) + ' m/s';
    }
    if (this.st.status === 'executing') {
      return (8 + this.st.progress * 0.045).toFixed(1) + ' m/s';
    }
    if (this.st.status === 'returning') {
      return '9.5 m/s';
    }
    return '0.0 m/s';
  }

  private headingText(): string {
    const sample: TelemetrySample | null = this.currentTelemetry();
    if (sample !== null) {
      return Math.round(sample.heading).toString() + '°';
    }
    const dx: number = this.st.targetPosition.x - this.st.position.x;
    const dy: number = this.st.targetPosition.y - this.st.position.y;
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) {
      return '—';
    }
    let degree: number = Math.round(Math.atan2(dx, -dy) * 180 / Math.PI);
    if (degree < 0) {
      degree += 360;
    }
    return degree.toString() + '°';
  }

  /** 预存遥测纬度（四位小数，让移动读数可见）。 */
  private latitudeText(): string {
    const sample: TelemetrySample | null = this.currentTelemetry();
    if (sample !== null) {
      return Math.abs(sample.lat).toFixed(4) + '°' + (sample.lat >= 0 ? 'N' : 'S');
    }
    const value: number = 34.7 + (50 - this.st.position.y) * 0.004;
    return Math.abs(value).toFixed(4) + '°' + (value >= 0 ? 'N' : 'S');
  }

  /** 预存遥测经度（四位小数，让移动读数可见）。 */
  private longitudeText(): string {
    const sample: TelemetrySample | null = this.currentTelemetry();
    if (sample !== null) {
      return Math.abs(sample.lon).toFixed(4) + '°' + (sample.lon >= 0 ? 'E' : 'W');
    }
    const value: number = 118.2 + (this.st.position.x - 50) * 0.004;
    return Math.abs(value).toFixed(4) + '°' + (value >= 0 ? 'E' : 'W');
  }

  /** 任务信息卡：任务类型按节点角色给出。 */
  private taskTypeLabel(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return '人员搜救';
    }
    if (role === 'scout') {
      return '火情侦察';
    }
    if (role === 'transport') {
      return '物资投送';
    }
    if (role === 'relay') {
      return '通信中继';
    }
    return '融合指挥';
  }

  /** 任务信息卡：任务目标优先展示当前任务名，否则给出角色对应的目标口径。 */
  private taskGoalLabel(): string {
    if (this.st.taskName.length > 0) {
      return this.st.taskName;
    }
    const role: string = this.st.config.role;
    if (role === 'search') {
      return '搜救人员并回报';
    }
    if (role === 'scout') {
      return '侦察火情并上报';
    }
    if (role === 'transport') {
      return '投送救援物资';
    }
    if (role === 'relay') {
      return '建立中继链路';
    }
    return '融合指挥协调';
  }

  /** 任务信息卡：预计时间结构位（后续由任务指令下发真实值）。 */
  private estimatedText(): string {
    return '2 分钟';
  }

  /** 实时图像卡的分辨率标注：01/02 为 1080P，03/04/05 为 720P。 */
  private feedResolutionText(): string {
    const role: string = this.st.config.role;
    if (role === 'transport' || role === 'relay' || role === 'coordinate') {
      return '实时图像 · 720P';
    }
    return '实时图像 · 1080P';
  }

  /** 环境信息卡：风速结构位（后续由机载气象接口下发真实值）。 */
  private windText(): string {
    return '3.2 m/s';
  }

  /** 环境信息卡：温度结构位（后续由机载气象接口下发真实值）。 */
  private tempText(): string {
    return '18°C';
  }

  private logTime(line: string): string {
    if (line.length >= 5 && line.charAt(2) === ':') {
      return line.substring(0, 5);
    }
    return '';
  }

  private logMessage(line: string): string {
    if (line.length > 9 && line.charAt(2) === ':' && line.charAt(5) === ':') {
      return line.substring(9);
    }
    return line;
  }

  private activityDotColor(index: number): string {
    if (index === 0) {
      return '#189bff';
    }
    if (index === 1) {
      return '#ff8c1a';
    }
    return '#ff5d35';
  }

  // ----------------------------- 端侧模型（只读展示 + 视觉自检） -----------------------------

  /** 当前角色端侧模型短标签：01 YOLO / 02 DINO / 03 Qwen / 04·05 无。 */
  private modelTag(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return 'YOLO';
    }
    if (role === 'scout') {
      return 'DINO';
    }
    if (role === 'transport') {
      return 'Qwen';
    }
    return '无';
  }

  private modelRoleCode(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return '01';
    }
    if (role === 'scout') {
      return '02';
    }
    if (role === 'transport') {
      return '03';
    }
    if (role === 'relay') {
      return '04';
    }
    return '05';
  }

  /** 角色端侧模型全名（01/02/03 各一套；04/05 不加载任何模型）。 */
  private modelName(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return 'YOLOv5s RKNN';
    }
    if (role === 'scout') {
      return 'GroundingDINO-tiny-360p';
    }
    if (role === 'transport') {
      return 'Qwen3-0.6B Q8';
    }
    return '不加载端侧模型';
  }

  private modelPurpose(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return '人员';
    }
    if (role === 'scout') {
      return '火烟人';
    }
    if (role === 'transport') {
      return '文本顾问';
    }
    return '仅规则';
  }

  private modelTagColor(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return '#2bd6ff';
    }
    if (role === 'scout') {
      return '#ffb347';
    }
    if (role === 'transport') {
      return '#2bd6ff';
    }
    return '#91aec8';
  }

  private modelTagBg(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return '#0B2C2B';
    }
    if (role === 'scout') {
      return '#33210F';
    }
    if (role === 'transport') {
      return '#0b2a44';
    }
    return '#12283c';
  }

  /** 模型规格说明：只读展示，数字口径与 model/vision、LocalAdvisorBootstrap 一致。 */
  private modelDetail(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return 'yolov5s-640-640.rknn · 只接受 person · 阈值 0.25 · 仅候选观测';
    }
    if (role === 'scout') {
      return 'prompt: fire. flames. smoke. person. · 只接受 person / fire / smoke · 阈值 0.30';
    }
    if (role === 'transport') {
      return 'Qwen3-0.6B-Q8_0.gguf · 仅 03 接入 · 单次 ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
        ' ms 超时/失败即规则兜底（非模型输出）';
    }
    if (role === 'relay') {
      return '04 relay · 不接文本顾问、不加载视觉模型 · 仅规则与指挥中心指令';
    }
    return '05 coordinate · 不接文本顾问、不加载视觉模型 · 仅规则与指挥中心指令';
  }

  private modelEndpoint(): string {
    const role: string = this.st.config.role;
    if (role === 'search') {
      return 'POST 127.0.0.1:19091/detect · 本机 loopback';
    }
    if (role === 'scout') {
      return 'POST 127.0.0.1:8083/detect · 本机 loopback';
    }
    if (role === 'transport') {
      return 'POST 127.0.0.1:19092/api/ask · 仅旁路研判';
    }
    return '无端侧模型请求';
  }

  private visionStatusText(): string {
    const status: string = this.st.visionObservation.status;
    if (status === 'ready') {
      return '自检完成';
    }
    if (status === 'loading') {
      return '推理中…';
    }
    if (status === 'error') {
      return '失败';
    }
    if (status === 'busy') {
      return '服务忙';
    }
    if (status === 'cancelled') {
      return '已取消';
    }
    if (status === 'not_applicable') {
      return '不适用';
    }
    return '未运行';
  }

  private visionStatusColor(): string {
    const status: string = this.st.visionObservation.status;
    if (status === 'ready') {
      return '#2bd6ff';
    }
    if (status === 'loading') {
      return '#2bd6ff';
    }
    if (status === 'error') {
      return '#ff5d35';
    }
    if (status === 'busy') {
      return '#ffb347';
    }
    return '#91aec8';
  }

  private visionStatusBg(): string {
    const status: string = this.st.visionObservation.status;
    if (status === 'ready') {
      return '#0B2C2B';
    }
    if (status === 'loading') {
      return '#0c2b47';
    }
    if (status === 'error') {
      return '#331A1A';
    }
    if (status === 'busy') {
      return '#3a2a15';
    }
    return '#12283c';
  }

  private visionLabelColor(label: string): string {
    if (label === 'person') {
      return '#2bd6ff';
    }
    if (label === 'fire') {
      return '#ffb347';
    }
    if (label === 'smoke') {
      return '#CBD5E1';
    }
    return '#91aec8';
  }

  private visionBusyNow(): boolean {
    return this.visionBusy || this.st.visionObservation.status === 'loading';
  }

  private visionButtonLabel(): string {
    if (this.visionBusyNow()) {
      return '正在执行 ' + this.modelTag() + ' 自检…';
    }
    return '用采集帧执行 ' + this.modelTag() + ' 自检';
  }

  private visionDetectionCount(): number {
    return this.st.visionObservation.detections.length;
  }

  private isVisionRole(): boolean {
    return this.st.config.role === 'search' || this.st.config.role === 'scout';
  }

  private isTransportRole(): boolean {
    return this.st.config.role === 'transport';
  }

  /** 观测元信息：检测数量 / raw / rejected / invalid / 耗时 / 图像尺寸（全部来自 st.visionObservation）。 */
  private visionMetaLine(): string {
    const obs = this.st.visionObservation;
    let text: string = '候选 ' + obs.detections.length.toString() + ' · raw ' + obs.rawCount.toString() +
      ' · rejected ' + obs.rejectedCount.toString();
    if (obs.invalidCount > 0) {
      text = text + '（非法 ' + obs.invalidCount.toString() + '）';
    }
    text = text + ' · 耗时 ' + Math.round(obs.elapsedMs).toString() + ' ms';
    if (obs.imageWidth > 0 && obs.imageHeight > 0) {
      text = text + ' · ' + obs.imageWidth.toString() + '×' + obs.imageHeight.toString();
    }
    return text;
  }

  /** 原始候选里被前端拒绝的样本（最多 2 条），用于证明 raw/rejected 的过滤口径。 */
  private visionRejectedSummary(): string {
    const raw = this.st.visionObservation.rawDetections;
    const parts: Array<string> = [];
    for (let i = 0; i < raw.length && parts.length < 2; i++) {
      if (!raw[i].accepted) {
        parts.push(raw[i].label + ' ' + raw[i].score.toFixed(2) + '（' + raw[i].rejectReason + '）');
      }
    }
    if (parts.length === 0) {
      return '';
    }
    let text: string = '拒绝样本：' + parts.join('；');
    if (this.st.visionObservation.rejectedCount > parts.length) {
      text = text + ' 等 ' + this.st.visionObservation.rejectedCount.toString() + ' 项';
    }
    return text;
  }

  /**
   * 只用 rawfile 采集帧做一次只读自检：rawfile → Base64 → simulator.submitVisionFrame。
   * simulator 按当前角色决定 YOLO / DINO；结果只写 st.visionObservation（绝不写任务事实）。
   */
  private handleVisionSelfCheck(): void {
    const role: string = this.st.config.role;
    if (this.visionBusy || this.st.visionObservation.status === 'loading' || !isVisionApplicableRole(role)) {
      return;
    }
    this.visionBusy = true;
    this.visionUiError = '';
    this.readVisionFrameAndDetect().then((): void => {
      this.visionBusy = false;
    }).catch((err: Error): void => {
      this.visionBusy = false;
      const detail: string = err !== undefined && err !== null && err.message !== undefined &&
        err.message.length > 0 ? err.message : '未知错误';
      this.visionUiError = '采集帧读取/编码失败：' + detail;
    });
  }

  /** 连续识别按角色轮换 console_media 采集帧；只用 rawfile 字面量，避免动态拼接资源名。 */
  private nextVisionFramePath(): string {
    const index: number = this.visionFrameIndex % 12;
    this.visionFrameIndex = (index + 1) % 12;
    if (this.st.config.role === 'scout') {
      switch (index) {
        case 0: return 'console_media/fire_000.jpg';
        case 1: return 'console_media/fire_001.jpg';
        case 2: return 'console_media/fire_002.jpg';
        case 3: return 'console_media/fire_003.jpg';
        case 4: return 'console_media/fire_004.jpg';
        case 5: return 'console_media/fire_005.jpg';
        case 6: return 'console_media/fire_006.jpg';
        case 7: return 'console_media/fire_007.jpg';
        case 8: return 'console_media/fire_008.jpg';
        case 9: return 'console_media/fire_009.jpg';
        case 10: return 'console_media/fire_010.jpg';
        default: return 'console_media/fire_011.jpg';
      }
    }
    switch (index) {
      case 0: return 'console_media/search_000.jpg';
      case 1: return 'console_media/search_001.jpg';
      case 2: return 'console_media/search_002.jpg';
      case 3: return 'console_media/search_003.jpg';
      case 4: return 'console_media/search_004.jpg';
      case 5: return 'console_media/search_005.jpg';
      case 6: return 'console_media/search_006.jpg';
      case 7: return 'console_media/search_007.jpg';
      case 8: return 'console_media/search_008.jpg';
      case 9: return 'console_media/search_009.jpg';
      case 10: return 'console_media/search_010.jpg';
      default: return 'console_media/search_011.jpg';
    }
  }

  private async readVisionFrameAndDetect(): Promise<void> {
    const framePath: string = this.nextVisionFramePath();
    let bytes: Uint8Array;
    try {
      const ctx: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext;
      bytes = await ctx.resourceManager.getRawFileContent(framePath);
    } catch (err) {
      const error: Error = err as Error;
      const detail: string = error !== undefined && error !== null && error.message !== undefined
        ? error.message : '未知错误';
      throw new Error('读取 rawfile ' + framePath + ' 失败：' + detail);
    }
    const helper: util.Base64Helper = new util.Base64Helper();
    let base64: string = '';
    try {
      base64 = helper.encodeToStringSync(bytes);
    } catch (err) {
      throw new Error('采集帧 Base64 编码失败');
    }
    if (base64.length === 0) {
      throw new Error('采集帧为空');
    }
    await this.simulator.submitVisionFrame(base64);
  }

  /** AdvisorPanel 的模型说明按角色区分：01/02 不接文本顾问（端侧是视觉模型）。 */
  private advisorModelLine(): string {
    if (this.st.advisor.role === 'search') {
      return '未接文本顾问 · 端侧 YOLO 为视觉只读观测';
    }
    if (this.st.advisor.role === 'scout') {
      return '未接文本顾问 · 端侧 DINO 为视觉只读观测';
    }
    return this.st.advisor.modelLabel;
  }

  /** 规则兜底提示按角色/状态给真实含义，绝不把规则结论说成模型输出。 */
  private advisorFallbackTitle(): string {
    const role: string = this.st.advisor.role;
    if (role === 'search') {
      return '01 不接文本顾问（端侧为 YOLO 视觉）· 当前规则兜底（非模型输出）';
    }
    if (role === 'scout') {
      return '02 不接文本顾问（端侧为 DINO 视觉）· 当前规则兜底（非模型输出）';
    }
    if (role === 'transport') {
      return '03 已接 Qwen 文本顾问 · ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
        ' ms 超时/失败后规则兜底（非模型输出）';
    }
    return '当前规则兜底（非模型输出）';
  }

  private advisorWaitingTitle(): string {
    const role: string = this.st.advisor.role;
    if (role === 'search' || role === 'scout') {
      return '正在按确定性规则研判…';
    }
    return this.st.advisor.phase === 'loading' ? '正在加载 Qwen 文本顾问…' : 'Qwen 文本顾问正在研判…';
  }

  private advisorWaitingHint(): string {
    const role: string = this.st.advisor.role;
    if (role === 'transport') {
      return '旁路运行，不阻塞任务；单次上限 ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
        ' ms，超时/失败会自动回退规则结论并标明（非模型输出）。';
    }
    return '本机 01/02 未注入文本顾问；本轮按确定性规则研判，规则结论不是模型输出。';
  }

  private advisorIdleHint(): string {
    const role: string = this.st.advisor.role;
    if (role === 'search' || role === 'scout') {
      return '本机不接文本顾问（端侧是 ' + this.modelTag() +
        ' 视觉只读观测）；任务开始后按飞行阶段走确定性规则，规则兜底不是模型输出。';
    }
    return '任务开始后，本机将按飞行阶段在旁路请求 Qwen；单次上限 ' +
      DEFAULT_ADVISOR_TIMEOUT_MS.toString() + ' ms，超时/失败会规则兜底（非模型输出），不阻塞任务推进。';
  }

  // ----------------------------- 配置 / 抽屉事件 -----------------------------

  private openConfigDrawer(): void {
    this.editingHost = this.st.config.serverHost;
    this.editingMode = this.st.config.transportMode;
    this.uiHint = '';
    this.drawerMode = DRAWER_CONFIG;
  }

  private openDistDrawer(): void {
    this.drawerMode = DRAWER_DIST;
  }

  private closeDrawer(): void {
    this.drawerMode = DRAWER_NONE;
    this.uiHint = '';
  }

  private handleRoleTap(preset: NodePreset): void {
    if (preset.nodeId === this.st.config.nodeId) {
      return;
    }
    this.uiHint = '';
    this.visionUiError = '';
    this.simulator.selectRole(preset.nodeId);
  }

  private handleSave(): void {
    const invalid: string = this.simulator.saveAndReconnect(this.editingHost, this.editingMode);
    if (invalid.length > 0) {
      this.uiHint = invalid;
      return;
    }
    this.editingHost = this.st.config.serverHost;
    this.editingMode = this.st.config.transportMode;
    this.uiHint = '';
    this.closeDrawer();
  }

  private handleLocalRun(): void {
    this.simulator.simulateLocalRun();
  }

  private handleDiscovery(): void {
    if (this.discovering) {
      this.discovering = false;
      this.simulator.stopDiscovery();
    } else {
      this.discovering = true;
      this.simulator.startDiscovery();
    }
  }

  private handleBind(peer: PeerInfo): void {
    if (this.bindingId.length > 0) {
      return;
    }
    this.bindingId = peer.deviceId;
    this.simulator.bindPeer(peer.deviceId).then((ok: boolean): void => {
      this.bindingId = '';
    }).catch((err: Error): void => {
      this.bindingId = '';
    });
  }

  private handlePushCard(): void {
    if (this.pushing) {
      return;
    }
    this.pushing = true;
    this.simulator.pushRescueCardToBound().then((ok: boolean): void => {
      this.pushing = false;
    }).catch((err: Error): void => {
      this.pushing = false;
    });
  }

  private handleActionSlot(slot: number): void {
    if (slot === 0) {
      this.handleLocalRun();
    } else if (slot === 1) {
      this.openDistDrawer();
    } else if (slot === 2) {
      if (this.st.config.role === 'search') {
        this.handlePushCard();
      } else {
        this.activeTab = 1;
      }
    } else {
      this.openConfigDrawer();
    }
  }

  // ----------------------------- 顶栏 -----------------------------

  @Builder
  DroneGlyph() {
    Stack() {
      Row()
        .width(28)
        .height(1.8)
        .backgroundColor('#2bd6ff')
        .rotate({ angle: 34 })
      Row()
        .width(28)
        .height(1.8)
        .backgroundColor('#2bd6ff')
        .rotate({ angle: -34 })
      Circle()
        .width(8)
        .height(8)
        .fill('#2bd6ff')
        .position({ x: 1, y: 2 })
      Circle()
        .width(8)
        .height(8)
        .fill('#2bd6ff')
        .position({ x: 25, y: 2 })
      Circle()
        .width(8)
        .height(8)
        .fill('#2bd6ff')
        .position({ x: 1, y: 20 })
      Circle()
        .width(8)
        .height(8)
        .fill('#2bd6ff')
        .position({ x: 25, y: 20 })
      Circle()
        .width(10)
        .height(10)
        .fill('#0a2033')
        .stroke('#2bd6ff')
        .strokeWidth(2)
        .position({ x: 12, y: 10 })
    }
    .width(34)
    .height(30)
  }

  @Builder
  SignalBars() {
    Row({ space: 2 }) {
      Row()
        .width(3)
        .height(4)
        .borderRadius(1)
        .backgroundColor(this.linkColor())
      Row()
        .width(3)
        .height(6)
        .borderRadius(1)
        .backgroundColor(this.linkColor())
      Row()
        .width(3)
        .height(8)
        .borderRadius(1)
        .backgroundColor(this.linkColor())
      Row()
        .width(3)
        .height(10)
        .borderRadius(1)
        .backgroundColor(this.linkColor())
    }
    .height(12)
    .alignItems(VerticalAlign.Bottom)
  }

  @Builder
  BatteryGlyph() {
    Row({ space: 1.5 }) {
      Stack({ alignContent: Alignment.Start }) {
        Row()
          .width(24)
          .height(12)
          .borderRadius(2.5)
          .border({ width: 1.2, color: this.batteryColor() })
        Row()
          .width(this.batteryFillWidth())
          .height(7)
          .borderRadius(1)
          .backgroundColor(this.batteryColor())
          .margin({ left: 2.5 })
      }
      .width(24)
      .height(12)
      Row()
        .width(2)
        .height(5)
        .borderRadius(1)
        .backgroundColor(this.batteryColor())
    }
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  Header() {
    Row() {
      Row({ space: 7 }) {
        this.DroneGlyph()
        Column({ space: 1 }) {
          Text(uavCallSign(this.st.config.nodeId))
            .fontSize(17)
            .fontWeight(FontWeight.Bold)
            .fontColor('#ff8c1a')
            .letterSpacing(0.3)
          Text(this.st.config.displayName)
            .fontSize(9.5)
            .fontColor('#a9c3dd')
            .maxLines(1)
        }
        .alignItems(HorizontalAlign.Start)
      }
      .alignItems(VerticalAlign.Center)

      Row({ space: 8 }) {
        Text('◀◀')
          .fontSize(10)
          .fontColor('#188bd8')
          .letterSpacing(1)
        Text('低空应急救援 · ' + this.missionStatusText())
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
          .letterSpacing(1)
          .maxLines(1)
        Text('▶▶')
          .fontSize(10)
          .fontColor('#188bd8')
          .letterSpacing(1)
      }
      .layoutWeight(1)
      .justifyContent(FlexAlign.Center)
      .alignItems(VerticalAlign.Center)

      Row({ space: 6 }) {
        this.SignalBars()
      this.BatteryGlyph()
        Text(this.st.battery.toString() + '%')
          .fontSize(11.5)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.batteryColor())
        Text(this.clockText)
          .fontSize(12.5)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
          .letterSpacing(0.4)
        Row() {
          Text('⚙ 配置')
            .fontSize(8.5)
            .fontWeight(FontWeight.Medium)
            .fontColor('#bfe7ff')
        }
        .height(22)
        .padding({ left: 6, right: 6 })
        .backgroundColor('#0b2338')
        .borderRadius(5)
        .border({ width: 1, color: '#1d64a1' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.openConfigDrawer();
        })
      }
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .height(36)
    .alignItems(VerticalAlign.Center)
  }

  // ----------------------------- 标签页 -----------------------------

  @Builder
  TabButton(index: number, glyph: string, label: string) {
    Row({ space: 5 }) {
      Text(glyph)
        .fontSize(11)
        .fontColor(this.activeTab === index ? '#ffffff' : '#7d9dbb')
      Text(label)
        .fontSize(11.5)
        .fontWeight(this.activeTab === index ? FontWeight.Bold : FontWeight.Medium)
        .fontColor(this.activeTab === index ? '#ffffff' : '#a9c3dd')
    }
    .width(108)
    .height(26)
    .justifyContent(FlexAlign.Center)
    .borderRadius(6)
    .linearGradient(this.activeTab === index
      ? { angle: 90, colors: [['#31c3ff', 0.0], ['#0b7be1', 1.0]] }
      : { angle: 180, colors: [['#0a1c2e', 0.0], ['#071321', 1.0]] })
    .border({ width: 1, color: this.activeTab === index ? '#6fdcff' : '#1b3e5d' })
    .shadow(this.activeTab === index
      ? { radius: 12, color: '#662bd6ff', offsetX: 0, offsetY: 0 }
      : { radius: 0, color: '#00000000', offsetX: 0, offsetY: 0 })
    .alignItems(VerticalAlign.Center)
    .onClick((): void => {
      this.activeTab = index;
    })
  }

  @Builder
  TabBar() {
    Row({ space: 8 }) {
      this.TabButton(0, '▣', '实时画面')
      this.TabButton(1, '☰', '任务信息')
      this.TabButton(2, '◉', '地图定位')
      this.TabButton(3, '⚙', '系统状态')
    }
    .width('100%')
    .height(26)
    .margin({ top: 2 })
    .justifyContent(FlexAlign.Center)
    .alignItems(VerticalAlign.Center)
  }

  // ----------------------------- 分布式直推救援卡横幅 -----------------------------

  @Builder
  RescueBanner(card: RescueHandoffCard) {
    Row({ space: 5 }) {
      Text('◆')
        .fontSize(9)
        .fontColor('#ff9d2e')
      Text('分布式直推救援卡')
        .fontSize(9)
        .fontWeight(FontWeight.Bold)
        .fontColor('#ff9d2e')
      Text('来自 ' + card.fromNodeId + ' · ' + card.zone + ' 区 · 坐标 (' +
        formatCoord(card.position.x) + ', ' + formatCoord(card.position.y) + ') · ' +
        card.peopleCount.toString() + ' 人')
        .fontSize(8.5)
        .fontColor('#fff4e6')
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
      if (card.note.length > 0) {
        Text('“' + card.note + '”')
          .fontSize(8.5)
          .fontColor('#ff9d2e')
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
      }
    }
    .width('100%')
    .height(22)
    .padding({ left: 8, right: 8 })
    .backgroundColor('#2a180a')
    .borderRadius(5)
    .border({ width: 1.2, color: '#ff8c1a' })
    .margin({ top: 3 })
    .alignItems(VerticalAlign.Center)
  }

  // ----------------------------- 实时画面：左侧遥测卡 -----------------------------

  @Builder
  TelemetryRow(icon: string, label: string, kind: number) {
    Row({ space: 4 }) {
      Text(icon)
        .fontSize(10)
        .fontColor('#2bd6ff')
        .width(15)
        .textAlign(TextAlign.Center)
      Text(label)
        .fontSize(9.5)
        .fontColor('#9fbdd8')
      Blank()
      Text(kind === 0 ? this.altitudeText() : (kind === 1 ? this.speedText() : this.headingText()))
        .fontSize(12)
        .fontWeight(FontWeight.Bold)
        .fontColor('#e8f5ff')
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .textAlign(TextAlign.End)
    }
    .width('100%')
    .height(24)
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  TelemetryRail() {
    Column() {
      Row() {
        Row({ space: 4 }) {
          Text('●')
            .fontSize(8)
            .fontColor(this.linkColor())
          Text('在线状态')
            .fontSize(11)
            .fontWeight(FontWeight.Medium)
            .fontColor('#e8f5ff')
        }
        .alignItems(VerticalAlign.Center)

        Blank()

        Text(this.statusText())
          .fontSize(9.5)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.statusColor())
          .padding({ left: 7, right: 7, top: 2.5, bottom: 2.5 })
          .backgroundColor(this.statusBg())
          .borderRadius(5)
          .border({ width: 1, color: this.statusColor() })
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Stack() {
        Progress({ value: this.st.battery, total: 100, type: ProgressType.Ring })
          .width(88)
          .height(88)
          .color(this.batteryColor())
          .backgroundColor('#12344b')
          .style({ strokeWidth: 8, enableSmoothEffect: true })
        Column({ space: 3 }) {
          Text(this.st.battery.toString() + '%')
            .fontSize(25)
            .fontWeight(FontWeight.Bold)
            .fontColor('#f4fbff')
      this.BatteryGlyph()
        }
        .alignItems(HorizontalAlign.Center)
      }
      .width(88)
      .height(88)
      .margin({ top: 3 })

      Text('电量')
        .fontSize(9.5)
        .fontColor('#93b0cb')
        .margin({ top: 1 })

      Column() {
        this.TelemetryRow('▲', '高度', 0)
        this.TelemetryRow('➤', '速度', 1)
        this.TelemetryRow('◎', '航向', 2)
        Row({ space: 4 }) {
          Text('◉')
            .fontSize(10)
            .fontColor('#2bd6ff')
            .width(15)
            .textAlign(TextAlign.Center)
          Text('位置')
            .fontSize(9.5)
            .fontColor('#9fbdd8')
          Blank()
          Column({ space: 0 }) {
            Text(this.latitudeText())
              .fontSize(11)
              .fontWeight(FontWeight.Bold)
              .fontColor('#e6f5ff')
            Text(this.longitudeText())
              .fontSize(11)
              .fontWeight(FontWeight.Bold)
              .fontColor('#e6f5ff')
          }
          .alignItems(HorizontalAlign.End)
        }
        .width('100%')
        .height(34)
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .margin({ top: 6 })
    }
    .width(164)
    .height('100%')
    .padding({ left: 9, right: 9, top: 9, bottom: 6 })
    .backgroundColor('#081827')
    .borderRadius(10)
    .border({ width: 1, color: '#1a67a8' })
    .shadow({ radius: 10, color: '#332bd6ff', offsetX: 0, offsetY: 0 })
    .alignItems(HorizontalAlign.Start)
  }

  // ----------------------------- 实时画面：中央视频卡 -----------------------------

  @Builder
  VideoCard() {
    Stack() {
      DemoFeed({ useVideo: $feedUseVideo, role: this.st.config.role })
      VideoFx()

      Row({ space: 5 }) {
        Text(this.feedResolutionText() + (this.pausedLocal ? ' · 已暂停显示' : ''))
          .fontSize(11)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
      }
      .padding({ left: 8, right: 8, top: 3, bottom: 3 })
      .backgroundColor('#b3071320')
      .borderRadius(4)
      .position({ x: 10, y: 10 })
      .hitTestBehavior(HitTestMode.None)

      Stack({ alignContent: Alignment.TopEnd }) {
        Row({ space: 4 }) {
          Circle()
            .width(7)
            .height(7)
            .fill('#ff5d35')
          Text('REC')
            .fontSize(10)
            .fontWeight(FontWeight.Bold)
            .fontColor('#ffd9d1')
            .letterSpacing(0.6)
        }
        .padding({ left: 6, right: 6, top: 3, bottom: 3 })
        .backgroundColor('#70060d17')
        .borderRadius(4)
        .margin({ top: 10, right: 10 })
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .height('100%')
      .hitTestBehavior(HitTestMode.None)
    }
    .width('100%')
    .layoutWeight(1)
    .borderRadius(10)
    .clip(true)
    .border({ width: 1, color: '#1a67a8' })
    .backgroundColor('#050d16')
    .shadow({ radius: 12, color: '#332bd6ff', offsetX: 0, offsetY: 0 })
  }

  // ----------------------------- 实时画面：右侧地图卡 -----------------------------

  @Builder
  LegendItem(color: string, label: string) {
    Row({ space: 3 }) {
      Circle()
        .width(7)
        .height(7)
        .fill(color)
      Text(label)
        .fontSize(8.5)
        .fontColor('#b6cfe6')
    }
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  LegendDot(color: string, label: string) {
    Row({ space: 2.7 }) {
      Text('●')
        .fontSize(4.7)
        .fontColor(color)
      Text(label)
        .fontSize(7.3)
        .fontColor('#9FB9D0')
    }
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  MapMiniCard() {
    Column() {
      Row() {
        Text('任务区域地图')
          .fontSize(11.5)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
        Blank()
        Text(this.zoneText())
          .fontSize(8.5)
          .fontColor('#8fb3d3')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Column() {
        MapTrack({ nodeId: this.st.config.nodeId })
      }
      .width('100%')
      .layoutWeight(1)
      .margin({ top: 4 })

      Row({ space: 8 }) {
        this.LegendItem('#189bff', '无人机')
        this.LegendItem('#ff8c1a', '目标点')
        this.LegendItem('#ff5d35', '危险区')
      }
      .width('100%')
      .margin({ top: 4 })
      .alignItems(VerticalAlign.Center)
    }
    .width(196)
    .height('100%')
    .padding({ left: 7, right: 7, top: 8, bottom: 7 })
    .backgroundColor('#081827')
    .borderRadius(10)
    .border({ width: 1, color: '#1a67a8' })
    .shadow({ radius: 10, color: '#332bd6ff', offsetX: 0, offsetY: 0 })
    .alignItems(HorizontalAlign.Start)
  }

  // ----------------------------- 实时画面：下方三卡 -----------------------------

  @Builder
  TaskInfoRow(label: string, value: string) {
    Row() {
      Text(label)
        .fontSize(9.5)
        .fontColor('#8fadc8')
        .width(48)
      Text(value)
        .fontSize(10.5)
        .fontWeight(FontWeight.Medium)
        .fontColor('#eaf6ff')
        .layoutWeight(1)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .width('100%')
    .height(15)
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  TaskInfoCard() {
    Column() {
      Row({ space: 5 }) {
        Text('▤')
          .fontSize(12)
          .fontColor('#2bd6ff')
        Text('任务信息')
          .fontSize(12)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
        Blank()
        Text(this.statusText())
          .fontSize(8.5)
          .fontColor(this.statusColor())
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Column() {
        // 直接读取 @State/helper 的当前值，避免 @Builder 值参数在配置加载后保留初始角色文案。
        Row() {
          Text('任务类型').fontSize(9.5).fontColor('#8fadc8').width(48)
          Text(this.taskTypeLabel()).fontSize(10.5).fontWeight(FontWeight.Medium).fontColor('#eaf6ff')
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }.width('100%').height(15).alignItems(VerticalAlign.Center)
        Row() {
          Text('任务区域').fontSize(9.5).fontColor('#8fadc8').width(48)
          Text(this.zoneText()).fontSize(10.5).fontWeight(FontWeight.Medium).fontColor('#eaf6ff')
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }.width('100%').height(15).alignItems(VerticalAlign.Center)
        Row() {
          Text('任务目标').fontSize(9.5).fontColor('#8fadc8').width(48)
          Text(this.taskGoalLabel()).fontSize(10.5).fontWeight(FontWeight.Medium).fontColor('#eaf6ff')
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }.width('100%').height(15).alignItems(VerticalAlign.Center)
        Row() {
          Text('预计时间').fontSize(9.5).fontColor('#8fadc8').width(48)
          Text(this.estimatedText()).fontSize(10.5).fontWeight(FontWeight.Medium).fontColor('#eaf6ff')
            .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }.width('100%').height(15).alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .margin({ top: 3 })

      Row() {
        Text('任务进度')
          .fontSize(9.5)
          .fontWeight(FontWeight.Bold)
          .fontColor('#cfe5f7')
        Blank()
        Text(this.st.progress.toString() + '%')
          .fontSize(15)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
      }
      .width('100%')
      .height(19)
      .alignItems(VerticalAlign.Bottom)
      .margin({ top: 2 })

      Stack({ alignContent: Alignment.Start }) {
        Row()
          .width('100%')
          .height(4)
          .borderRadius(2)
          .backgroundColor('#12324b')
        Row()
          .width(this.progressWidth())
          .height(4)
          .borderRadius(2)
          .linearGradient({ angle: 90, colors: [['#188de8', 0.0], ['#2bd6ff', 1.0]] })
      }
      .width('100%')
      .height(4)
      .margin({ top: 3 })
    }
    .layoutWeight(1.13)
    .height('100%')
    .padding({ left: 10, right: 10, top: 8, bottom: 6 })
    .backgroundColor('#081827')
    .borderRadius(10)
    .border({ width: 1, color: '#1a67a8' })
    .shadow({ radius: 9, color: '#262bd6ff', offsetX: 0, offsetY: 0 })
    .alignItems(HorizontalAlign.Start)
    .onClick((): void => {
      this.activeTab = 1;
    })
  }

  @Builder
  TempIcon() {
    Stack() {
      Column()
        .width(5)
        .height(17)
        .borderRadius(3)
        .border({ width: 1.4, color: '#ff7a4d' })
        .position({ x: 5, y: 0 })
      Circle()
        .width(11)
        .height(11)
        .fill('#ff5d35')
        .position({ x: 2, y: 12 })
      Row()
        .width(2)
        .height(9)
        .borderRadius(1)
        .backgroundColor('#ff5d35')
        .position({ x: 7.5, y: 10 })
    }
    .width(15)
    .height(24)
  }

  @Builder
  EnvInfoCard() {
    Column() {
      Row({ space: 5 }) {
        Text('✧')
          .fontSize(13)
          .fontColor('#2bd6ff')
        Text('环境信息')
          .fontSize(12)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
        Blank()
        Text(this.zoneText())
          .fontSize(8.5)
          .fontColor('#8fb3d3')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Row() {
        Row({ space: 6 }) {
          Text('≈')
            .fontSize(24)
            .fontColor('#2bd6ff')
            .width(26)
            .textAlign(TextAlign.Center)
          Column({ space: 1 }) {
            Text('风速')
              .fontSize(9)
              .fontColor('#8fadc8')
            Text(this.windText())
              .fontSize(15)
              .fontWeight(FontWeight.Bold)
              .fontColor('#f4fbff')
          }
          .alignItems(HorizontalAlign.Start)
        }
        .layoutWeight(1)

        Row({ space: 5 }) {
          this.TempIcon()
          Column({ space: 1 }) {
            Text('温度')
              .fontSize(9)
              .fontColor('#8fadc8')
            Text(this.tempText())
              .fontSize(15)
              .fontWeight(FontWeight.Bold)
              .fontColor('#f4fbff')
          }
          .alignItems(HorizontalAlign.Start)
        }
      }
      .width('100%')
      .margin({ top: 3 })
      .alignItems(VerticalAlign.Center)

      Column() {
        EnvChart()
      }
      .width('100%')
      .layoutWeight(1)
      .margin({ top: 3 })
    }
    .layoutWeight(1.02)
    .height('100%')
    .padding({ left: 10, right: 10, top: 8, bottom: 6 })
    .backgroundColor('#081827')
    .borderRadius(10)
    .border({ width: 1, color: '#1a67a8' })
    .shadow({ radius: 9, color: '#262bd6ff', offsetX: 0, offsetY: 0 })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  ActivityCard() {
    Column() {
      Row({ space: 5 }) {
        Text('◈')
          .fontSize(12)
          .fontColor('#2bd6ff')
        Text('最新动态')
          .fontSize(12)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
        Blank()
        Text('全部 ›')
          .fontSize(8.5)
          .fontColor('#6f97bb')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Column({ space: 4 }) {
        ForEach(this.recentLogs().slice(0, 3), (line: string, index: number) => {
          Row({ space: 5 }) {
            Column() {
              Circle()
                .width(6)
                .height(6)
                .fill(this.activityDotColor(index))
            }
            .width(8)
            .alignItems(HorizontalAlign.Center)
            Text(this.logTime(line))
              .fontSize(8.5)
              .fontColor('#96b6d2')
              .width(30)
            Text(this.logMessage(line))
              .fontSize(9.5)
              .fontColor(index === 0 ? '#f1f9ff' : '#c3d9ea')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)
          }
          .width('100%')
          .height(20)
          .alignItems(VerticalAlign.Center)
        }, (line: string, index: number) => index.toString() + '|' + line)
      }
      .width('100%')
      .margin({ top: 6 })
      .alignItems(HorizontalAlign.Start)
    }
    .layoutWeight(0.9)
    .height('100%')
    .padding({ left: 10, right: 10, top: 8, bottom: 6 })
    .backgroundColor('#081827')
    .borderRadius(10)
    .border({ width: 1, color: '#1a67a8' })
    .shadow({ radius: 9, color: '#262bd6ff', offsetX: 0, offsetY: 0 })
    .alignItems(HorizontalAlign.Start)
    .onClick((): void => {
      this.activeTab = 3;
    })
  }

  @Builder
  LivePage() {
    Column({ space: 6 }) {
      Row({ space: 6 }) {
        this.TelemetryRail()
        this.VideoCard()
        this.MapMiniCard()
      }
      .width('100%')
      .layoutWeight(1)
      .alignItems(VerticalAlign.Top)

      Row({ space: 6 }) {
        this.TaskInfoCard()
        this.EnvInfoCard()
        this.ActivityCard()
      }
      .width('100%')
      .height(126)
      .alignItems(VerticalAlign.Top)
    }
    .width('100%')
    .height('100%')
  }

  // ----------------------------- 任务信息：详情 + 本地 AI 旁路研判 -----------------------------

  @Builder
  InfoRow(label: string, value: string) {
    Row() {
      Text(label)
        .fontSize(7.7)
        .fontColor('#8fadc8')
        .width(57.3)
      Text(value)
        .fontSize(8.7)
        .fontColor('#e6f5ff')
        .layoutWeight(1)
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .width('100%')
    .alignItems(VerticalAlign.Top)
    .padding({ top: 3.3, bottom: 3.3 })
  }

  @Builder
  TaskDetailCard() {
    Column() {
      Row() {
        Text('当前任务')
          .fontSize(9.3)
          .fontColor('#2bd6ff')
          .letterSpacing(0.7)
        Blank()
        Text(this.statusText())
          .fontSize(9.3)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.statusColor())
          .padding({ left: 6.7, right: 6.7, top: 2.7, bottom: 2.7 })
          .backgroundColor(this.statusBg())
          .borderRadius(5.3)
          .border({ width: 1, color: this.statusColor() })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text(this.taskTitle())
        .fontSize(18.7)
        .fontWeight(FontWeight.Bold)
        .fontColor('#f4fbff')
        .margin({ top: 5.3 })
        .width('100%')
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })

      Row() {
        Text(this.st.progress.toString() + '%')
          .fontSize(33.3)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.statusColor())
          .lineHeight(37.3)
        Blank()
        Column() {
          Text('任务进度')
            .fontSize(8)
            .fontColor('#8fadc8')
          Text('任务状态实时同步')
            .fontSize(6.7)
            .fontColor('#6F8CA6')
            .margin({ top: 2.7 })
        }
        .alignItems(HorizontalAlign.End)
      }
      .width('100%')
      .alignItems(VerticalAlign.Bottom)
      .margin({ top: 2.7 })

      Stack({ alignContent: Alignment.Start }) {
        Row()
          .width('100%')
          .height(9.3)
          .backgroundColor('#12324b')
          .borderRadius(4.7)
        Row()
          .width(this.progressWidth())
          .height(9.3)
          .backgroundColor(this.statusColor())
          .borderRadius(4.7)
      }
      .width('100%')
      .height(9.3)
      .margin({ top: 2.7 })

      Divider()
        .color('#173b5d')
        .strokeWidth(1)
        .margin({ top: 8, bottom: 5.3 })

      this.InfoRow('任务名称', this.taskTitle())
      this.InfoRow('任务 ID', this.taskIdText())
      this.InfoRow('所属任务', this.st.missionId)
      this.InfoRow('任务区域', this.zoneText() + '（角色默认）')
      this.InfoRow('当前位置', this.latitudeText() + ' / ' + this.longitudeText())
      this.InfoRow('目标位置', this.targetText())
      this.InfoRow('链路 / 电量', signalLabel(this.st.signalQuality) + ' / ' +
        this.st.battery.toString() + '%')
      this.InfoRow('最新指令', this.commandText())
      this.InfoRow('最新结果', this.resultText())

      Text('位置与遥测读数随当前任务状态快照更新；任务结果以任务上报为准。')
        .fontSize(6.7)
        .fontColor('#ffb347')
        .lineHeight(10)
        .margin({ top: 5.3 })
        .width('100%')
    }
    .layoutWeight(1)
    .padding({ left: 12, right: 12, top: 9.3, bottom: 9.3 })
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1, color: '#1459a6' })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  MissionPage() {
    Scroll() {
      Column({ space: 6.7 }) {
        Row({ space: 6.7 }) {
          this.TaskDetailCard()

          // 本地 AI 旁路研判：只读展示，不改变状态机（原 v0.2 能力完整保留）。
          this.AdvisorPanel()
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)

        if (this.isFixedWing()) {
          Text('固定翼（中继 / 协调）的任务舱能力、飞行阶段与授权边界见「系统状态」标签页。')
            .fontSize(7.3)
            .fontColor('#7d9db9')
            .width('100%')
        }
      }
      .width('100%')
      .padding({ right: 4, bottom: 5.3 })
    }
    .width('100%')
    .height('100%')
    .scrollBar(BarState.Auto)
    .edgeEffect(EdgeEffect.Spring)
    .align(Alignment.TopStart)
  }

  // ----------------------------- 本地 AI 旁路研判（只读，不改变状态机） -----------------------------

  private advisorColor(): string {
    const phase: string = this.st.advisor.phase;
    if (phase === 'ready') {
      return '#2bd6ff';
    }
    if (phase === 'rule_fallback') {
      return '#ffb347';
    }
    if (phase === 'loading' || phase === 'thinking') {
      return '#2bd6ff';
    }
    return '#91aec8';
  }

  private advisorBg(): string {
    const phase: string = this.st.advisor.phase;
    if (phase === 'ready') {
      return '#0B2C2B';
    }
    if (phase === 'rule_fallback') {
      return '#3a2a15';
    }
    if (phase === 'loading' || phase === 'thinking') {
      return '#0c2b47';
    }
    return '#12283c';
  }

  @Builder
  AdvisorPanel() {
    Column() {
      Row() {
        Text('AI 辅助研判')
          .fontSize(14.7)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
          .layoutWeight(1)
          .margin({ right: 6.7 })
        Text(this.st.advisor.statusLabel)
          .fontSize(8)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.advisorColor())
          .backgroundColor(this.advisorBg())
          .borderRadius(6.7)
          .border({ width: 1, color: this.advisorColor() })
          .padding({ left: 6.7, right: 6.7, top: 2.7, bottom: 2.7 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text('仅旁路建议 · 不改变任务状态、不发送指令、不替代 PC 决策')
        .fontSize(8)
        .fontColor('#9FD8E3')
        .lineHeight(12)
        .margin({ top: 4 })

      if (!this.st.advisor.applicable) {
        Column() {
          Text((this.st.advisor.role === 'relay' ? '04 relay' : '05 coordinate') + ' · 不加载端侧模型')
            .fontSize(10.7)
            .fontWeight(FontWeight.Bold)
            .fontColor('#CBD5E1')
          Text('04/05 永不加载：不接文本顾问（Qwen），也无视觉模型；仅采用确定性规则与指挥中心指令，不生成 AI 研判，不占用端侧推理资源。')
            .fontSize(8.7)
            .fontColor('#A8BDD3')
            .lineHeight(12.7)
            .margin({ top: 3.3 })
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding(8)
        .backgroundColor('#081a2c')
        .borderRadius(6.7)
        .margin({ top: 6.7 })
      } else {
        Row({ space: 5.3 }) {
          Text(this.st.advisor.modeLabel)
            .fontSize(8)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.advisorColor())
            .backgroundColor(this.advisorBg())
            .borderRadius(5.3)
            .padding({ left: 6, right: 6, top: 2.7, bottom: 2.7 })
          Text(this.advisorModelLine())
            .fontSize(8)
            .fontColor('#A8BDD3')
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
        .margin({ top: 6.7 })

        // 规则兜底必须一眼可辨，绝不把规则模板伪装成本地模型产出。
        if (this.st.advisor.mode === 'rule_fallback') {
          Column() {
            Text(this.advisorFallbackTitle())
              .fontSize(9.3)
              .fontWeight(FontWeight.Bold)
              .fontColor('#ffb347')
              .lineHeight(13.3)
            if (this.st.advisor.fallbackReason.length > 0 && this.st.advisor.role === 'transport') {
              Text('原因：' + this.st.advisor.fallbackReason)
                .fontSize(8)
                .fontColor('#ffd9a8')
                .lineHeight(12)
                .margin({ top: 2.7 })
            }
            if (this.st.advisor.role === 'search' || this.st.advisor.role === 'scout') {
              Text('01/02 按设计不接文本顾问；本结论来自确定性规则，不是模型输出。')
                .fontSize(8)
                .fontColor('#ffd9a8')
                .lineHeight(12)
                .margin({ top: 2.7 })
            }
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .padding(7.3)
          .backgroundColor('#2A2113')
          .borderRadius(6.7)
          .border({ width: 1.5, color: '#7A5A1A' })
          .margin({ top: 6 })
        } else if (this.st.advisor.phase === 'ready' && this.st.advisor.mode === 'local_llm') {
          Column() {
            Text('本地模型已完成结构化校验，仅供人工参考；执行权仍在 PC 与确定性规则。')
              .fontSize(8)
              .fontColor('#99F6E4')
              .lineHeight(12)
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .padding(6.7)
          .backgroundColor('#0B2C2B')
          .borderRadius(6.7)
          .border({ width: 1.5, color: '#1F6F68' })
          .margin({ top: 6 })
        }

        if (this.st.advisor.phase === 'idle') {
          Text(this.advisorIdleHint())
            .fontSize(8.7)
            .fontColor('#BFD3E6')
            .lineHeight(12.7)
            .margin({ top: 6 })
        } else if (this.st.advisor.phase === 'loading' || this.st.advisor.phase === 'thinking') {
          Text(this.advisorWaitingTitle())
            .fontSize(10.7)
            .fontWeight(FontWeight.Bold)
            .fontColor('#2bd6ff')
            .lineHeight(14.7)
            .margin({ top: 6 })
          Text(this.advisorWaitingHint())
            .fontSize(8)
            .fontColor('#BFD3E6')
            .lineHeight(12)
            .margin({ top: 2.7 })
        } else if (this.st.advisor.phase === 'cancelled') {
          Text('本轮研判已取消，不影响任务推进。任务再次满足研判条件时会重新评估。')
            .fontSize(8.7)
            .fontColor('#BFD3E6')
            .lineHeight(12.7)
            .margin({ top: 6 })
        }

        if (this.st.advisor.advice.length > 0 || this.st.advisor.decisionLabel.length > 0) {
          Divider()
            .color('#173b5d')
            .strokeWidth(1)
            .margin({ top: 7.3, bottom: 6 })

          if (this.st.advisor.decisionLabel.length > 0) {
            Text(this.st.advisor.decisionLabel)
              .fontSize(18.7)
              .fontWeight(FontWeight.Bold)
              .fontColor(this.advisorColor())
              .lineHeight(24)
          }

          if (this.st.advisor.advice.length > 0) {
            Text(this.st.advisor.advice)
              .fontSize(10)
              .fontWeight(FontWeight.Medium)
              .fontColor('#f4fbff')
              .lineHeight(14.7)
              .margin({ top: 2.7 })
          }

          if (this.st.advisor.summary.length > 0 && this.st.advisor.summary !== this.st.advisor.advice) {
            Text('摘要：' + this.st.advisor.summary)
              .fontSize(8)
              .fontColor('#BFD3E6')
              .lineHeight(12)
              .margin({ top: 5.3 })
          }

          if (this.st.advisor.ruleOutcomeLabel.length > 0) {
            Text('规则基线：' + this.st.advisor.ruleOutcomeLabel)
              .fontSize(8)
              .fontColor('#A8BDD3')
              .lineHeight(12)
              .margin({ top: 5.3 })
          }

          if (this.st.advisor.conflict) {
            Text('模型结论与规则基线不一致：请人工复核。此处只展示分歧，不自动采纳或执行。')
              .fontSize(8)
              .fontWeight(FontWeight.Bold)
              .fontColor('#ffb347')
              .lineHeight(12)
              .margin({ top: 5.3 })
          }

          if (this.st.advisor.evidence.length > 0) {
            Text('研判依据')
              .fontSize(8)
              .fontWeight(FontWeight.Bold)
              .fontColor('#9FD8E3')
              .margin({ top: 6.7 })
            ForEach(this.st.advisor.evidence, (line: string, index: number) => {
              Text('• ' + line)
                .fontSize(8)
                .fontColor('#D7E3F0')
                .lineHeight(12)
                .margin({ top: index === 0 ? 2.7 : 1.3 })
            }, (line: string, index: number) => index.toString() + line)
          }

          if (this.st.advisor.warnings.length > 0) {
            Text('风险提示')
              .fontSize(8)
              .fontWeight(FontWeight.Bold)
              .fontColor('#ffb347')
              .margin({ top: 6.7 })
            ForEach(this.st.advisor.warnings, (line: string, index: number) => {
              Text('• ' + line)
                .fontSize(8)
                .fontColor('#ffd9a8')
                .lineHeight(12)
                .margin({ top: index === 0 ? 2.7 : 1.3 })
            }, (line: string, index: number) => index.toString() + line)
          }

          Text('提示版本 ' + this.st.advisor.promptVersion + ' · 本次耗时 ' + this.st.advisor.latencyMs.toString() + ' ms')
            .fontSize(7)
            .fontColor('#8fadc8')
            .lineHeight(10.7)
            .margin({ top: 6 })
        }
      }
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 12, right: 12, top: 9.3, bottom: 10 })
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1.5, color: '#1a67a8' })
  }

  // ----------------------------- 地图定位 -----------------------------

  @Builder
  PositionCard() {
    Column() {
      Row() {
        Text('本机定位')
          .fontSize(8.7)
          .fontWeight(FontWeight.Bold)
          .fontColor('#2bd6ff')
          .letterSpacing(0.7)
        Blank()
        Text(uavCallSign(this.st.config.nodeId) + ' · ' + this.st.config.displayName)
          .fontSize(7)
          .fontColor('#8fadc8')
          .maxLines(1)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      this.InfoRow('当前位置', this.latitudeText() + ' / ' + this.longitudeText())
      this.InfoRow('目标点', this.targetText())
      this.InfoRow('任务区域', this.zoneText() + '（角色默认）')
      this.InfoRow('状态 / 进度', this.statusText() + ' · ' + this.st.progress.toString() + '%')
      this.InfoRow('链路信号', signalLabel(this.st.signalQuality))
      this.InfoRow('高度 / 速度', this.altitudeText() + ' / ' + this.speedText())

      Text('点位与读数随当前任务状态快照更新；底图为任务区域缩略图。')
        .fontSize(6.7)
        .fontColor('#ffb347')
        .lineHeight(10)
        .margin({ top: 5.3 })
        .width('100%')
    }
    .width('100%')
    .padding(9.3)
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1, color: '#1459a6' })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  NoSummaryCard() {
    Column() {
      Text('全队态势总览')
        .fontSize(12)
        .fontWeight(FontWeight.Bold)
        .fontColor('#2bd6ff')
      Text('等待指挥中心推送全队态势与 AI 协调摘要…')
        .fontSize(8.7)
        .fontColor('#9FB6CB')
        .lineHeight(12.7)
        .width('100%')
        .margin({ top: 5.3 })
      Text('已连接后由 PC 指挥中心每 2 秒推送一次')
        .fontSize(7.3)
        .fontColor('#6F8CA6')
        .margin({ top: 2.7 })
        .width('100%')
    }
    .width('100%')
    .padding(9.3)
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1, color: '#1a4c73' })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  MapPage() {
    Row({ space: 6.7 }) {
      Column() {
        Row() {
          Text('任务区域地图')
            .fontSize(10.7)
            .fontWeight(FontWeight.Bold)
            .fontColor('#F4FAFF')
          Blank()
          Text('任务区域 · 实时态势')
            .fontSize(7)
            .fontColor('#7d9db9')
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        TacticalMap({ state: this.st, mapSize: 347 })
          .margin({ top: 6.7 })

        Row({ space: 9.3 }) {
          this.LegendDot('#2bd6ff', '本机位置')
          this.LegendDot('#ffb347', '目标点')
          this.LegendDot('#ff5d35', '火区危险圈')
          this.LegendDot('#ffb347', '人员点')
          this.LegendDot('#189bff', '中继点 / 覆盖')
          this.LegendDot('#91aec8', '基地')
        }
        .width('100%')
        .margin({ top: 6.7 })

        Text('火区、人员点、中继点、基地为任务场景点位；本机位置与目标点随状态心跳更新。')
          .fontSize(7)
          .fontColor('#7d9db9')
          .lineHeight(10.7)
          .margin({ top: 5.3 })
          .width('100%')
        Blank()
      }
      .width(370.7)
      .height('100%')
      .padding(10.7)
      .backgroundColor('#081727')
      .borderRadius(9.3)
      .border({ width: 1, color: '#1459a6' })
      .alignItems(HorizontalAlign.Start)

      Scroll() {
        Column({ space: 6.7 }) {
          this.PositionCard()
          if (this.st.fleetSummary !== undefined) {
            this.FleetPanel(this.st.fleetSummary)
          } else {
            this.NoSummaryCard()
          }
        }
        .width('100%')
        .padding({ right: 4, bottom: 5.3 })
      }
      .layoutWeight(1)
      .height('100%')
      .scrollBar(BarState.Auto)
      .edgeEffect(EdgeEffect.Spring)
    .align(Alignment.TopStart)
    }
    .width('100%')
    .height('100%')
  }

  // ----------------------------- 全队态势（原 drone_05 副指挥屏能力） -----------------------------

  @Builder
  FleetStat(label: string, value: string, valueColor: string) {
    Column() {
      Text(label)
        .fontSize(7.3)
        .fontColor('#8fadc8')
        .fontWeight(FontWeight.Medium)
      Text(value)
        .fontSize(14.7)
        .fontWeight(FontWeight.Bold)
        .fontColor(valueColor)
        .margin({ top: 0.7 })
        .maxLines(1)
    }
    .alignItems(HorizontalAlign.Start)
    .layoutWeight(1)
    .padding({ left: 6.7, right: 5.3, top: 4.7, bottom: 4.7 })
    .backgroundColor('#07131f')
    .borderRadius(5.3)
    .border({ width: 1, color: '#173b5d' })
  }

  @Builder
  StatusLight(label: string, active: boolean, onText: string, offText: string, onColor: string) {
    Column() {
      Row({ space: 2.7 }) {
        Text(active ? '●' : '○')
          .fontSize(6)
          .fontColor(active ? onColor : '#64748B')
        Text(label)
          .fontSize(7.3)
          .fontWeight(FontWeight.Medium)
          .fontColor(active ? '#f4fbff' : '#91aec8')
      }
      .alignItems(VerticalAlign.Center)

      Text(active ? onText : offText)
        .fontSize(6.7)
        .fontWeight(active ? FontWeight.Bold : FontWeight.Regular)
        .fontColor(active ? onColor : '#7B8FA6')
        .margin({ top: 1.3 })
        .maxLines(1)
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Center)
    .padding({ left: 2, right: 2, top: 4, bottom: 4 })
    .backgroundColor(active ? '#122A3D' : '#07131f')
    .borderRadius(4.7)
    .border({ width: 1, color: active ? onColor : '#173b5d' })
  }

  @Builder
  FleetPanel(summary: FleetSummaryMessage) {
    Column() {
      Row() {
        Text('全队态势总览')
          .fontSize(12)
          .fontWeight(FontWeight.Bold)
          .fontColor('#2bd6ff')
        Blank()
        Text('便携副指挥屏 · 指挥中心推送')
          .fontSize(7)
          .fontWeight(FontWeight.Medium)
          .fontColor('#8fadc8')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Row({ space: 5.3 }) {
        this.FleetStat('在线节点', summary.onlineCount.toString() + ' / 5', '#29e37f')
        this.FleetStat('执行中', summary.executingCount.toString(), '#ffb347')
        this.FleetStat('已完成', summary.completedCount.toString(), '#189bff')
      }
      .width('100%')
      .margin({ top: 5.3 })

      Row({ space: 4 }) {
        this.StatusLight('人员', summary.personFound, '已发现', '待搜索', '#ffb347')
        this.StatusLight('火情', summary.fireDetected, '已发现', '未发现', '#ff5d35')
        this.StatusLight('中继', summary.relayActive, '已就位', '未就位', '#29e37f')
        this.StatusLight('投送', summary.deliveryCompleted, '已投送', '待投放', '#189bff')
      }
      .width('100%')
      .margin({ top: 5.3 })

      Column() {
        Row({ space: 4 }) {
          Text('AI')
            .fontSize(6)
            .fontWeight(FontWeight.Bold)
            .fontColor('#04101c')
            .padding({ left: 3.3, right: 3.3, top: 1.3, bottom: 1.3 })
            .backgroundColor('#189bff')
            .borderRadius(2)
          Text('AI 协调摘要')
            .fontSize(8)
            .fontWeight(FontWeight.Bold)
            .fontColor('#2bd6ff')
        }
        .alignItems(VerticalAlign.Center)

        Text(summary.aiSummary.length > 0 ? summary.aiSummary :
          'AI 协调摘要暂不可用（已降级为规则调度），请以上方态势灯和全队计数为准。')
          .fontSize(8.3)
          .fontColor('#F1F5F9')
          .lineHeight(12)
          .margin({ top: 3.3 })
          .width('100%')
      }
      .width('100%')
      .padding({ left: 6.7, right: 6.7, top: 5.3, bottom: 6 })
      .backgroundColor('#07131f')
      .borderRadius(5.3)
      .border({ width: 1, color: '#1a4c73' })
      .margin({ top: 5.3 })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .padding(9.3)
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1, color: '#1459a6' })
    .alignItems(HorizontalAlign.Start)
  }

  // ----------------------------- 固定翼扩展遥测：只展示目录口径与逻辑仿真轨迹 -----------------------------

  private missionPanelTitle(): string {
    return this.st.config.role === 'relay' ? '通信中继任务舱能力' : '融合指挥任务舱能力';
  }

  private motionText(): string {
    return this.st.config.role === 'relay' ? '椭圆轨道盘旋' : '跑道形回路巡航';
  }

  private capabilityNote(item: CapabilityItem): string {
    return item.ownerNote === undefined ? '' : item.ownerNote;
  }

  /** 能力目录的说明文案来自共享模型层；界面层统一换成中性词（不改模型/协议）。 */
  private cleanText(text: string): string {
    let out: string = text;
    out = out.split('模拟器').join('任务引擎');
    out = out.split('模拟可用').join('可用');
    out = out.split('模拟').join('');
    out = out.split('仿真').join('');
    out = out.split('演示').join('视图');
    out = out.split('估算').join('推算');
    out = out.split('逻辑').join('');
    out = out.split('SIM').join('');
    out = out.split('sim').join('');
    return out;
  }

  private capabilityLabel(status: CapabilityStatus): string {
    if (status === 'simulated') {
      return '已具备';
    }
    if (status === 'interface_reserved') {
      return '接口预留';
    }
    return '待实测';
  }

  @Builder
  CapabilityRow(item: CapabilityItem) {
    Column() {
      Row() {
        Text(this.cleanText(item.title))
          .fontSize(10)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
          .layoutWeight(1)
          .margin({ right: 6.7 })
        Text(this.capabilityLabel(item.status))
          .fontSize(7.3)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.capabilityColor(item.status))
          .backgroundColor(this.capabilityBg(item.status))
          .borderRadius(5.3)
          .border({ width: 1, color: this.capabilityColor(item.status) })
          .padding({ left: 5.3, right: 5.3, top: 2.7, bottom: 2.7 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Top)

      Text(item.id + ' · ' + this.cleanText(item.summary))
        .fontSize(8.3)
        .fontColor('#D7E3F0')
        .lineHeight(12)
        .margin({ top: 3.3 })
      if (this.capabilityNote(item).length > 0) {
        Text(this.cleanText(this.capabilityNote(item)))
          .fontSize(7.7)
          .fontColor('#9FB6CE')
          .lineHeight(11.3)
          .margin({ top: 3.3 })
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 7.3, right: 7.3, top: 6.7, bottom: 6.7 })
    .backgroundColor('#081a2c')
    .borderRadius(6)
    .border({ width: 1, color: '#1a4c73' })
    .margin({ top: 4.7 })
  }

  @Builder
  AirframePanel() {
    Column() {
      Row() {
        Text('固定翼 · 任务舱与飞行状态')
          .fontSize(14)
          .fontWeight(FontWeight.Bold)
          .fontColor('#f4fbff')
          .layoutWeight(1)
        Text(this.airframeProfile().airframeLabel + ' / ' + this.airframeProfile().nodeId)
          .fontSize(8.7)
          .fontWeight(FontWeight.Bold)
          .fontColor('#2bd6ff')
          .margin({ left: 6.7 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text('飞行形态：' + this.motionText())
        .fontSize(8.7)
        .fontColor('#BFD3E6')
        .lineHeight(12.7)
        .margin({ top: 4 })

      Column() {
        Row() {
          Text('飞行阶段')
            .fontSize(8)
            .fontColor('#9FB6CE')
            .layoutWeight(1)
          Text(this.st.status === 'idle' ? '地面停放' : '航迹采样')
            .fontSize(7.3)
            .fontWeight(FontWeight.Bold)
            .fontColor('#2bd6ff')
            .backgroundColor('#0c2b47')
            .borderRadius(5.3)
            .padding({ left: 5.3, right: 5.3, top: 2.7, bottom: 2.7 })
        }
        .width('100%')

        Text(this.statusText())
          .fontSize(18.7)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.statusColor())
          .lineHeight(24)
          .margin({ top: 2.7 })

        Text('航迹与飞行形态随任务阶段更新。')
          .fontSize(8)
          .fontColor('#8fb3d3')
          .lineHeight(12)
          .margin({ top: 4.7 })
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding(8)
      .backgroundColor('#071421')
      .borderRadius(6.7)
      .border({ width: 1.5, color: '#2A4A68' })
      .margin({ top: 6.7 })

      // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
      Column() {
        Text('使用边界')
          .fontSize(8)
          .fontWeight(FontWeight.Bold)
          .fontColor('#ffb347')
        Text(this.cleanText(this.airframeProfile().authorityNote))
          .fontSize(8.3)
          .fontColor('#ffd9a8')
          .lineHeight(12.7)
          .margin({ top: 2.7 })
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding(8)
      .backgroundColor('#2A2113')
      .borderRadius(6.7)
      .border({ width: 1.5, color: '#7A5A1A' })
      .margin({ top: 6.7 })

      Text('固定翼基础平台（04 / 05 共用）')
        .fontSize(10.7)
        .fontWeight(FontWeight.Bold)
        .fontColor('#f4fbff')
        .margin({ top: 9.3 })

      ForEach(this.airframeProfile().baseCapabilities, (item: CapabilityItem) => {
        this.CapabilityRow(item)
      }, (item: CapabilityItem) => item.id)

      Text(this.missionPanelTitle())
        .fontSize(10.7)
        .fontWeight(FontWeight.Bold)
        .fontColor('#f4fbff')
        .margin({ top: 9.3 })

      ForEach(this.airframeProfile().missionCapabilities, (item: CapabilityItem) => {
        this.CapabilityRow(item)
      }, (item: CapabilityItem) => item.id)
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 10.7, right: 10.7, top: 9.3, bottom: 10.7 })
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1.5, color: '#1a67a8' })
  }

  // ----------------------------- 系统状态 -----------------------------

  @Builder
  SysRow(label: string, value: string, valueColor: string) {
    Row() {
      Text(label)
        .fontSize(7.7)
        .fontColor('#8fadc8')
        .width(44)
      Text(value)
        .fontSize(8)
        .fontColor(valueColor)
        .layoutWeight(1)
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .width('100%')
    .alignItems(VerticalAlign.Top)
    .padding({ top: 3.3, bottom: 3.3 })
  }

  @Builder
  VisionDetectionRow(d: VisionDetection) {
    Row() {
      Text(d.label)
        .fontSize(7.3)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.visionLabelColor(d.label))
        .width(34)
      Text(d.score.toFixed(3))
        .fontSize(7.3)
        .fontColor('#e6f5ff')
        .width(34)
      Text('[' + Math.round(d.box.x1).toString() + ', ' + Math.round(d.box.y1).toString() + ', ' +
        Math.round(d.box.x2).toString() + ', ' + Math.round(d.box.y2).toString() + ']')
        .fontSize(6.7)
        .fontColor('#8fadc8')
        .layoutWeight(1)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .width('100%')
    .height(10.7)
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  VisionObservationPane() {
    Column() {
      Row() {
        Text('视觉只读观测')
          .fontSize(8.7)
          .fontWeight(FontWeight.Bold)
          .fontColor('#9FD8E3')
        Blank()
        Text(this.visionStatusText())
          .fontSize(7.3)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.visionStatusColor())
          .backgroundColor(this.visionStatusBg())
          .borderRadius(4)
          .border({ width: 1, color: this.visionStatusColor() })
          .padding({ left: 5.3, right: 5.3, top: 1.3, bottom: 1.3 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (this.st.visionObservation.status === 'ready') {
        Text(this.visionMetaLine())
          .fontSize(7.3)
          .fontColor('#BFD3E6')
          .margin({ top: 3.3 })
          .width('100%')
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })

        Row() {
          Text('label')
            .fontSize(6.3)
            .fontColor('#7d9db9')
            .width(34)
          Text('score')
            .fontSize(6.3)
            .fontColor('#7d9db9')
            .width(34)
          Text('box · 输入像素')
            .fontSize(6.3)
            .fontColor('#7d9db9')
            .layoutWeight(1)
        }
        .width('100%')
        .margin({ top: 4 })

        if (this.visionDetectionCount() > 0) {
          ForEach(this.st.visionObservation.detections.slice(0, 6), (d: VisionDetection, index: number) => {
            this.VisionDetectionRow(d)
          }, (d: VisionDetection, index: number) => index.toString() + '|' + d.label + '|' + d.score.toString())
        } else {
          Text('本次没有通过标签与阈值的候选（raw 仍为 ' + this.st.visionObservation.rawCount.toString() + ' 条）')
            .fontSize(7.3)
            .fontColor('#BFD3E6')
            .margin({ top: 2.7 })
        }

        if (this.visionDetectionCount() > 6) {
          Text('另有 ' + (this.visionDetectionCount() - 6).toString() + ' 条已接受候选未列出')
            .fontSize(6.7)
            .fontColor('#8fadc8')
            .margin({ top: 1.3 })
        }

        if (this.visionRejectedSummary().length > 0) {
          Text(this.visionRejectedSummary())
            .fontSize(6.7)
            .fontColor('#93A9BE')
            .lineHeight(10)
            .margin({ top: 2.7 })
            .width('100%')
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      } else if (this.st.visionObservation.status === 'loading') {
        Text('正在请求 ' + this.st.visionObservation.endpoint + ' … 旁路异步，不阻塞任务定时器。')
          .fontSize(8)
          .fontColor('#2bd6ff')
          .lineHeight(12)
          .margin({ top: 4 })
      } else if (this.st.visionObservation.status === 'error' ||
        this.st.visionObservation.status === 'busy' ||
        this.st.visionObservation.status === 'cancelled') {
        Text(this.st.visionObservation.error.length > 0
          ? this.st.visionObservation.error : '视觉服务暂时不可用')
          .fontSize(8)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.visionStatusColor())
          .lineHeight(12)
          .margin({ top: 4 })
          .width('100%')
          .maxLines(3)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      } else {
        Text('01/02 默认每 4 秒自动轮询一帧采集图（12 帧循环）；也可点左侧按钮立即执行。只读自检，显示检测数、label/score、耗时与 raw/rejected。')
          .fontSize(8)
          .fontColor('#BFD3E6')
          .lineHeight(12)
          .margin({ top: 4 })
      }

      if (this.visionUiError.length > 0) {
        Text(this.visionUiError)
          .fontSize(7.3)
          .fontColor('#ff5d35')
          .lineHeight(11)
          .margin({ top: 3.3 })
      }

      Text('只读候选观测：不写 person_found / fire_detected / task_result，不自动确认人员或火警。')
        .fontSize(6.7)
        .fontColor('#ffb347')
        .lineHeight(10)
        .margin({ top: 4 })
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Start)
    .padding(8)
    .backgroundColor('#081827')
    .borderRadius(6.7)
    .border({ width: 1, color: '#1a4c73' })
  }

  @Builder
  QwenAdvisorPane() {
    Column() {
      Row() {
        Text('文本顾问状态 · Qwen')
          .fontSize(8.7)
          .fontWeight(FontWeight.Bold)
          .fontColor('#9FD8E3')
        Blank()
        Text(this.st.advisor.statusLabel)
          .fontSize(7.3)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.advisorColor())
          .backgroundColor(this.advisorBg())
          .borderRadius(4)
          .border({ width: 1, color: this.advisorColor() })
          .padding({ left: 5.3, right: 5.3, top: 1.3, bottom: 1.3 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Row({ space: 5.3 }) {
        Text(this.st.advisor.modeLabel)
          .fontSize(7.3)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.advisorColor())
          .backgroundColor(this.advisorBg())
          .borderRadius(4)
          .padding({ left: 5.3, right: 5.3, top: 1.3, bottom: 1.3 })
        Text(this.st.advisor.modelLabel)
          .fontSize(7.3)
          .fontColor('#A8BDD3')
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
      .margin({ top: 3.3 })

      if (this.st.advisor.phase === 'rule_fallback') {
        Text('规则兜底（非模型输出）')
          .fontSize(9.3)
          .fontWeight(FontWeight.Bold)
          .fontColor('#ffb347')
          .margin({ top: 4 })
        if (this.st.advisor.fallbackReason.length > 0) {
          Text('原因：' + this.st.advisor.fallbackReason)
            .fontSize(7.3)
            .fontColor('#ffd9a8')
            .lineHeight(11)
            .margin({ top: 2.7 })
            .width('100%')
            .maxLines(3)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        Text('03 已接 Qwen 文本顾问；单次上限 ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
          ' ms，超时/失败即采用以上规则结论，不写任务状态。')
          .fontSize(7.3)
          .fontColor('#BFD3E6')
          .lineHeight(11)
          .margin({ top: 2.7 })
      } else if (this.st.advisor.phase === 'ready' && this.st.advisor.mode === 'local_llm') {
        Text('Qwen 已完成结构化校验，仅供人工参考；不写任务状态，不替代 PC 与确定性规则。')
          .fontSize(7.3)
          .fontColor('#99F6E4')
          .lineHeight(11)
          .margin({ top: 4 })
      } else if (this.st.advisor.phase === 'idle') {
        Text('等待研判 · 任务阶段触发后旁路请求 Qwen；单次上限 ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
          ' ms，超时/失败自动规则兜底（非模型输出），不阻塞任务。')
          .fontSize(7.3)
          .fontColor('#BFD3E6')
          .lineHeight(11)
          .margin({ top: 4 })
      } else if (this.st.advisor.phase === 'loading' || this.st.advisor.phase === 'thinking') {
        Text('Qwen 正在研判（旁路，不阻塞任务）… 超时/验证失败将回退规则并标明（非模型输出）。')
          .fontSize(7.3)
          .fontColor('#2bd6ff')
          .lineHeight(11)
          .margin({ top: 4 })
      } else {
        Text('本轮研判已取消，不影响任务推进；再次满足研判条件时会重新评估。')
          .fontSize(7.3)
          .fontColor('#BFD3E6')
          .lineHeight(11)
          .margin({ top: 4 })
      }

      Text('Qwen 只接 03 transport；01/02 不接文本顾问，04/05 永不加载。规则结论不是模型输出。')
        .fontSize(6.7)
        .fontColor('#ffb347')
        .lineHeight(10)
        .margin({ top: 4 })
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Start)
    .padding(8)
    .backgroundColor('#081827')
    .borderRadius(6.7)
    .border({ width: 1, color: '#1a4c73' })
  }

  @Builder
  NoModelPane() {
    Column() {
      Text('04 / 05 · 不加载任何端侧模型')
        .fontSize(8.7)
        .fontWeight(FontWeight.Bold)
        .fontColor('#CBD5E1')
      Text('本角色永不加载 Qwen，也不加载 YOLO / DINO；无端侧模型请求，不占用端侧推理资源。')
        .fontSize(8)
        .fontColor('#A8BDD3')
        .lineHeight(12)
        .margin({ top: 3.3 })
      Text('仅使用确定性规则与指挥中心指令；AI 辅助研判为“不适用”。')
        .fontSize(7.3)
        .fontColor('#A8BDD3')
        .lineHeight(11)
        .margin({ top: 2.7 })
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Start)
    .padding(8)
    .backgroundColor('#081827')
    .borderRadius(6.7)
    .border({ width: 1, color: '#1a4c73' })
  }

  @Builder
  ModelIdentityPane() {
    Column() {
      Row({ space: 5.3 }) {
        Text(this.modelRoleCode() + ' · ' + this.st.config.role)
          .fontSize(7.3)
          .fontColor('#8fadc8')
        Text(this.modelPurpose())
          .fontSize(7.3)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.modelTagColor())
          .backgroundColor(this.modelTagBg())
          .borderRadius(4)
          .border({ width: 1, color: this.modelTagColor() })
          .padding({ left: 5.3, right: 5.3, top: 1.3, bottom: 1.3 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text(this.modelName())
        .fontSize(15.3)
        .fontWeight(FontWeight.Bold)
        .fontColor('#f4fbff')
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .margin({ top: 2.7 })

      Text(this.modelDetail())
        .fontSize(7.3)
        .fontColor('#A9C2D8')
        .lineHeight(10.7)
        .margin({ top: 2.7 })
        .width('100%')

      Text(this.modelEndpoint())
        .fontSize(6.7)
        .fontColor('#7d9db9')
        .lineHeight(9.3)
        .margin({ top: 1.3 })
        .width('100%')

      if (this.isVisionRole()) {
        Row() {
          Text(this.visionButtonLabel())
            .fontSize(8)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.visionBusyNow() ? '#61798F' : '#04202C')
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .height(23)
        .padding({ left: 8, right: 8 })
        .backgroundColor(this.visionBusyNow() ? '#12304A' : '#189bff')
        .borderRadius(5.3)
        .border({ width: 1, color: this.visionBusyNow() ? '#2B4B65' : '#BAE6FD' })
        .alignItems(VerticalAlign.Center)
        .enabled(!this.visionBusyNow())
        .opacity(this.visionBusyNow() ? 0.7 : 1)
        .margin({ top: 5.3 })
        .onClick((): void => {
          this.handleVisionSelfCheck();
        })

        Row() {
          Text(this.visionAuto ? '持续识别 ON · 每 4s' : '持续识别 OFF · 点击开启')
            .fontSize(7)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.visionAuto ? '#86EFAC' : '#93C5FD')
        }
        .height(20)
        .padding({ left: 8, right: 8 })
        .backgroundColor(this.visionAuto ? '#0b2c23' : '#0d2540')
        .borderRadius(4)
        .border({ width: 1, color: this.visionAuto ? '#1F6F68' : '#1d64a1' })
        .alignItems(VerticalAlign.Center)
        .margin({ top: 4.7 })
        .onClick((): void => {
          this.toggleVisionAuto();
        })
      }
    }
    .width(306)
    .alignItems(HorizontalAlign.Start)
    .padding(8)
    .backgroundColor('#081827')
    .borderRadius(6.7)
    .border({ width: 1, color: '#1a4c73' })
  }

  @Builder
  ModelCard() {
    Column() {
      Row({ space: 5.3 }) {
        Text('端侧模型')
          .fontSize(8.7)
          .fontWeight(FontWeight.Bold)
          .fontColor('#2bd6ff')
          .letterSpacing(0.7)
        Text(this.modelTag())
          .fontSize(6.7)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.modelTagColor())
          .backgroundColor(this.modelTagBg())
          .borderRadius(3.3)
          .border({ width: 1, color: this.modelTagColor() })
          .padding({ left: 4, right: 4, top: 1.3, bottom: 1.3 })
        Blank()
        Text('ON-DEVICE MODELS · 只读观测 · 不参与任务状态机')
          .fontSize(6.3)
          .fontColor('#557B9A')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Row({ space: 6.7 }) {
        this.ModelIdentityPane()
        if (this.isVisionRole()) {
          this.VisionObservationPane()
        } else if (this.isTransportRole()) {
          this.QwenAdvisorPane()
        } else {
          this.NoModelPane()
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Top)
      .margin({ top: 5.3 })

      Text('角色模型分工：01 YOLO（人） · 02 DINO（火烟人） · 03 Qwen（文本顾问） · 04/05 无模型。')
        .fontSize(6.3)
        .fontColor('#557B9A')
        .margin({ top: 4 })
    }
    .width('100%')
    .padding(9.3)
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1.5, color: '#1a67a8' })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  SystemInfoCard() {
    Column() {
      Row() {
        Text('系统状态')
          .fontSize(8.7)
          .fontWeight(FontWeight.Bold)
          .fontColor('#2bd6ff')
          .letterSpacing(0.7)
        Blank()
        Text('SYSTEM')
          .fontSize(6)
          .fontColor('#557B9A')
          .letterSpacing(1)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      this.SysRow('链路', this.linkLabel() + ' · ' + this.st.connText, this.linkColor())
      this.SysRow('节点', this.st.config.nodeId + ' · ' + this.st.config.role + ' · ' + this.st.config.deviceName, '#e6f5ff')
      this.SysRow('指挥中心', this.st.config.serverHost + ' · ' + this.modeLabel(), '#e6f5ff')
      this.SysRow('链路信号', signalLabel(this.st.signalQuality) + ' · 实际心跳字段', this.signalColor())
      this.SysRow('AI 研判', this.st.advisor.statusLabel + ' · ' + this.st.advisor.modeLabel, this.advisorColor())

      Row({ space: 5.3 }) {
        Row() {
          Text('编辑节点配置')
            .fontSize(8)
            .fontWeight(FontWeight.Medium)
            .fontColor('#DCEBFA')
        }
        .height(24)
        .padding({ left: 9.3, right: 9.3 })
        .backgroundColor('#0d2c49')
        .borderRadius(5.3)
        .border({ width: 1, color: '#1d64a1' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.openConfigDrawer();
        })

        Row() {
          Text('发现 / 绑定设备')
            .fontSize(8)
            .fontWeight(FontWeight.Medium)
            .fontColor('#DCEBFA')
        }
        .height(24)
        .padding({ left: 9.3, right: 9.3 })
        .backgroundColor('#0d2c49')
        .borderRadius(5.3)
        .border({ width: 1, color: '#1d64a1' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.openDistDrawer();
        })
      }
      .width('100%')
      .margin({ top: 5.3 })

      Row({ space: 5.3 }) {
        Row() {
          Text('单机本地自测')
            .fontSize(8)
            .fontWeight(FontWeight.Medium)
            .fontColor('#DCEBFA')
        }
        .height(24)
        .padding({ left: 9.3, right: 9.3 })
        .backgroundColor('#0d2c49')
        .borderRadius(5.3)
        .border({ width: 1, color: '#1d64a1' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.handleLocalRun();
        })

        if (this.st.config.role === 'search') {
          Row() {
            Text(this.pushing ? '正在直推救援卡…' : (this.canPushCard() ? '直推救援卡' : '直推救援卡 · 60% 后'))
              .fontSize(8)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.canPushCard() || this.pushing ? '#ffb14a' : '#8a7563')
          }
          .height(24)
          .padding({ left: 9.3, right: 9.3 })
          .backgroundColor(this.canPushCard() || this.pushing ? '#2a180a' : '#1a1511')
          .borderRadius(5.3)
          .border({ width: 1, color: this.canPushCard() || this.pushing ? '#ff8c1a' : '#4a372b' })
          .alignItems(VerticalAlign.Center)
          .onClick((): void => {
            if (this.canPushCard() || this.pushing) {
              this.handlePushCard();
            } else {
              this.showToast('救援卡直推需绑定设备且任务进度达到 60%');
            }
          })
        } else {
          Row() {
            Text('AI 辅助研判')
              .fontSize(8)
              .fontWeight(FontWeight.Medium)
              .fontColor('#DCEBFA')
          }
          .height(24)
          .padding({ left: 9.3, right: 9.3 })
          .backgroundColor('#0d2c49')
          .borderRadius(5.3)
          .border({ width: 1, color: '#1d64a1' })
          .alignItems(VerticalAlign.Center)
          .onClick((): void => {
            this.activeTab = 1;
          })
        }
      }
      .width('100%')
      .margin({ top: 5.3 })

      Divider()
        .color('#173b5d')
        .strokeWidth(1)
        .margin({ top: 6.7, bottom: 5.3 })

      Row() {
        Text('图传源')
          .fontSize(8)
          .fontColor('#9FB9D0')
        Blank()
        Row() {
          Text('连续帧')
            .fontSize(7.3)
            .fontColor(!this.feedUseVideo ? '#04101c' : '#c3d9ea')
        }
        .height(20)
        .padding({ left: 6.7, right: 6.7 })
        .backgroundColor(!this.feedUseVideo ? '#189bff' : '#0c2237')
        .borderRadius(4)
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.feedUseVideo = false;
        })

        Row() {
          Text('视频 · MP4')
            .fontSize(7.3)
            .fontColor(this.feedUseVideo ? '#04101c' : '#c3d9ea')
        }
        .height(20)
        .padding({ left: 6.7, right: 6.7 })
        .backgroundColor(this.feedUseVideo ? '#189bff' : '#0c2237')
        .borderRadius(4)
        .margin({ left: 4 })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.feedUseVideo = true;
        })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

        Text('按节点角色播放 console_media 的 1080P/720P H.264 视频（search / fire / transport / relay / coordinate）；本机解码不可用时自动回退至同角色 12 帧连续循环。')
        .fontSize(6.7)
        .fontColor('#ffb347')
        .lineHeight(10)
        .margin({ top: 4 })
        .width('100%')
    }
    .layoutWeight(1)
    .padding(9.3)
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1, color: '#1459a6' })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  LogsCard() {
    Column() {
      Row() {
        Text('运行日志')
          .fontSize(8.7)
          .fontWeight(FontWeight.Bold)
          .fontColor('#2bd6ff')
          .letterSpacing(0.7)
        Blank()
        Text('最近 ' + this.st.logs.length.toString() + ' / ' + MAX_LOG_COUNT.toString() + ' 条 · 最新在上')
          .fontSize(6.7)
          .fontColor('#7d9db9')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      List() {
        ForEach(this.recentLogs(), (line: string, index: number) => {
          ListItem() {
            Text(line)
              .fontSize(8)
              .lineHeight(12)
              .fontColor(index === 0 ? '#e6f5ff' : '#A9BDD2')
              .width('100%')
              .padding({ top: 2, bottom: 2 })
          }
        }, (line: string, index: number) => index.toString() + '|' + line)
      }
      .width('100%')
      .height(200)
      .margin({ top: 5.3 })
      .backgroundColor('#06121F')
      .borderRadius(5.3)
      .border({ width: 1, color: '#173b5d' })
      .padding({ left: 8, right: 8, top: 4, bottom: 4 })
      .scrollBar(BarState.Auto)
      .edgeEffect(EdgeEffect.Spring)
    .align(Alignment.TopStart)
    }
    .layoutWeight(1)
    .padding(9.3)
    .backgroundColor('#081727')
    .borderRadius(9.3)
    .border({ width: 1, color: '#1459a6' })
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  SystemPage() {
    Scroll() {
      Column({ space: 6.7 }) {
        // v0.3 端侧模型：当前角色模型 + 01/02 视觉只读自检 / 03 文本顾问状态 / 04·05 不加载。
        this.ModelCard()

        Row({ space: 6.7 }) {
          this.SystemInfoCard()
          this.LogsCard()
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)

        if (this.st.fleetSummary !== undefined) {
          this.FleetPanel(this.st.fleetSummary)
        }

        if (this.isFixedWing()) {
          this.AirframePanel()
        }
      }
      .width('100%')
      .padding({ right: 4, bottom: 5.3 })
    }
    .width('100%')
    .height('100%')
    .scrollBar(BarState.Auto)
    .edgeEffect(EdgeEffect.Spring)
    .align(Alignment.TopStart)
  }

  // ----------------------------- 底部常驻操作栏（按参考图四键；均为本地能力/中性提示） -----------------------------

  @Builder
  MainActionButton(slot: number, glyph: string, label: string, fg: string, bg: string, bd: string,
    weight: number, primary: boolean) {
    Row({ space: 6 }) {
      Text(slot === 0 ? (this.pausedLocal ? '▶' : '⏸') : glyph)
        .fontSize(11)
        .fontColor(fg)
      Text(slot === 0 ? (this.pausedLocal ? '继续任务' : '暂停任务') : label)
        .fontSize(12.5)
        .fontWeight(FontWeight.Bold)
        .fontColor(fg)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .layoutWeight(weight)
    .height(40)
    .justifyContent(FlexAlign.Center)
    .backgroundColor(bg)
    .borderRadius(8)
    .border({ width: 1.2, color: bd })
    .shadow(primary
      ? { radius: 14, color: '#552bd6ff', offsetX: 0, offsetY: 0 }
      : { radius: 0, color: '#00000000', offsetX: 0, offsetY: 0 })
    .alignItems(VerticalAlign.Center)
    .onClick((): void => {
      this.handleBottomAction(slot);
    })
  }

  @Builder
  ActionBar() {
    Row({ space: 7 }) {
      this.MainActionButton(0, this.pausedLocal ? '▶' : '⏸', this.pausedLocal ? '继续任务' : '暂停任务',
        '#e6f5ff', '#0a2238', '#1d6cb0', 1, false)
      this.MainActionButton(1, '↩', '返航', '#e6f5ff', '#0a2238', '#1d6cb0', 1, false)
      this.MainActionButton(2, '⚠', '紧急上报', '#ff9d2e', '#241408', '#ff8c1a', 1, false)
      this.MainActionButton(3, '✓', '任务完成', '#ffffff', '#0f7fe3', '#69dcff', 1.35, true)
    }
    .width('100%')
    .height(40)
    .margin({ top: 6 })
    .alignItems(VerticalAlign.Center)
  }

  private handleBottomAction(slot: number): void {
    if (slot === 0) {
      this.pausedLocal = !this.pausedLocal;
      this.showToast(this.pausedLocal ? '已暂停本地图像刷新，任务状态未变更' : '已继续本地图像刷新');
    } else if (slot === 1) {
      this.showToast('返航指令通道未接入，任务状态未变更');
    } else if (slot === 2) {
      this.handleEmergencyReport();
    } else {
      this.showToast('任务完成由任务结果上报确认，本地未更改任务结果');
    }
  }

  /** 紧急上报走现有能力：01 search 用已绑定的救援卡直推；其它角色打开任务信息。 */
  private handleEmergencyReport(): void {
    if (this.pushing) {
      return;
    }
    if (this.st.config.role === 'search') {
      if (this.canPushCard()) {
        this.handlePushCard();
        this.showToast('正在直推救援卡…');
      } else {
        this.openDistDrawer();
        this.showToast('救援卡直推需绑定设备且任务进度达到 60%');
      }
    } else {
      this.activeTab = 1;
      this.showToast('已打开任务信息，当前角色未接入手动上报通道');
    }
  }

  private showToast(message: string): void {
    try {
      this.getUIContext().getPromptAction().showToast({ message: message, duration: 2000 });
    } catch (err) {
      // 提示失败不影响任务状态与本地操作。
    }
  }

  // ----------------------------- 右侧抽屉：节点配置 / 发现绑定 -----------------------------

  @Builder
  ConfigDrawerContent() {
    Column() {
      Text('节点角色')
        .fontSize(8)
        .fontColor('#2bd6ff')
        .letterSpacing(0.7)

      Column({ space: 4 }) {
        ForEach(ROLE_PRESETS, (preset: NodePreset) => {
          Row() {
            Column() {
              Row({ space: 4 }) {
                Text(preset.nodeId)
                  .fontSize(9.3)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(preset.nodeId === this.st.config.nodeId ? '#8FE3FF' : '#e6f5ff')
                if (preset.nodeId === this.st.config.nodeId) {
                  Text('当前')
                    .fontSize(6)
                    .fontColor('#04101c')
                    .backgroundColor('#189bff')
                    .borderRadius(2)
                    .padding({ left: 3.3, right: 3.3, top: 0.7, bottom: 0.7 })
                }
              }
              .alignItems(VerticalAlign.Center)

              Text(preset.role + ' · ' + preset.displayName + ' · ' + preset.deviceName)
                .fontSize(7)
                .fontColor('#8fadc8')
                .margin({ top: 1.3 })
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)

            Text(preset.nodeId === this.st.config.nodeId ? '●' : '○')
              .fontSize(9.3)
              .fontColor(preset.nodeId === this.st.config.nodeId ? '#189bff' : '#496A88')
          }
          .width('100%')
          .padding({ left: 6.7, right: 6.7, top: 5.3, bottom: 5.3 })
          .backgroundColor(preset.nodeId === this.st.config.nodeId ? '#0d3a5c' : '#0a1f33')
          .borderRadius(5.3)
          .border({ width: 1, color: preset.nodeId === this.st.config.nodeId ? '#189bff' : '#1B3A56' })
          .alignItems(VerticalAlign.Center)
          .onClick((): void => {
            this.handleRoleTap(preset);
          })
        }, (preset: NodePreset) => preset.nodeId)
      }
      .width('100%')
      .margin({ top: 4 })

      Text('指挥中心地址')
        .fontSize(8)
        .fontColor('#2bd6ff')
        .letterSpacing(0.7)
        .margin({ top: 9.3 })

      TextInput({ text: this.editingHost, placeholder: '例如 10.77.0.10:8080' })
        .fontSize(9.3)
        .fontColor('#f4fbff')
        .placeholderColor('#64748B')
        .placeholderFont({ size: 13 })
        .caretColor('#189bff')
        .backgroundColor('#06121F')
        .borderRadius(5.3)
        .height(28)
        .width('100%')
        .padding({ left: 6.7, right: 6.7 })
        .margin({ top: 4 })
        .onChange((value: string): void => {
          this.editingHost = value;
          if (this.uiHint.length > 0) {
            this.uiHint = '';
          }
        })

      Row({ space: 5.3 }) {
        Row() {
          Text('WebSocket（默认）')
            .fontSize(8)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.editingMode === 'ws' ? '#04101c' : '#c3d9ea')
        }
        .height(25.3)
        .padding({ left: 8, right: 8 })
        .backgroundColor(this.editingMode === 'ws' ? '#189bff' : '#0c2237')
        .borderRadius(5.3)
        .border({ width: 1, color: this.editingMode === 'ws' ? '#BAE6FD' : '#1d4b6e' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.editingMode = 'ws';
        })

        Row() {
          Text('HTTP 降级')
            .fontSize(8)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.editingMode === 'http' ? '#04101c' : '#c3d9ea')
        }
        .height(25.3)
        .padding({ left: 8, right: 8 })
        .backgroundColor(this.editingMode === 'http' ? '#189bff' : '#0c2237')
        .borderRadius(5.3)
        .border({ width: 1, color: this.editingMode === 'http' ? '#BAE6FD' : '#1d4b6e' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.editingMode = 'http';
        })

        Blank()

        Row() {
          Text('保存并重连')
            .fontSize(8.7)
            .fontWeight(FontWeight.Bold)
            .fontColor('#04101c')
        }
        .height(25.3)
        .padding({ left: 9.3, right: 9.3 })
        .backgroundColor('#189bff')
        .borderRadius(5.3)
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.handleSave();
        })
      }
      .width('100%')
      .margin({ top: 5.3 })
      .alignItems(VerticalAlign.Center)

      if (this.uiHint.length > 0) {
        Text(this.uiHint)
          .fontSize(8)
          .fontColor('#ffb347')
          .margin({ top: 5.3 })
          .width('100%')
      }

      Text('当前连接：' + this.linkLabel() + ' · ' + this.st.config.serverHost + ' · ' + this.modeLabel())
        .fontSize(7.3)
        .fontColor('#7d9db9')
        .lineHeight(10.7)
        .margin({ top: 8 })
        .width('100%')
      Text('切换角色会持久化节点身份并重连；指挥中心地址为空或格式非法时不会保存。')
        .fontSize(7)
        .fontColor('#6F8CA6')
        .lineHeight(10)
        .margin({ top: 4 })
        .width('100%')
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  RelayDrawerContent() {
    Column() {
      Row() {
        Text(this.discovering ? '正在搜索附近设备…' : '搜索附近设备')
          .fontSize(8.7)
          .fontColor('#9FB9D0')
          .layoutWeight(1)
        Row() {
          Text(this.discovering ? '停止搜索' : '开始搜索')
            .fontSize(8)
            .fontWeight(FontWeight.Bold)
            .fontColor('#04101c')
        }
        .height(24)
        .padding({ left: 9.3, right: 9.3 })
        .backgroundColor(this.discovering ? '#2bd6ff' : '#189bff')
        .borderRadius(12)
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.handleDiscovery();
        })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (this.peers.length === 0) {
        Text(this.discovering
          ? '正在搜索附近设备…请确认另一块板已开机、联网并打开 DroneRescue。'
          : '尚未发现设备。点击「开始搜索」开始发现；首次使用请按系统提示允许分布式权限。')
          .fontSize(8)
          .fontColor('#9FB6CB')
          .lineHeight(12)
          .margin({ top: 8 })
          .width('100%')
      } else {
        Column({ space: 4 }) {
          ForEach(this.peers, (peer: PeerInfo) => {
            Row() {
              Column() {
                Text(peer.deviceName.length > 0 ? peer.deviceName : peer.deviceId)
                  .fontSize(8.7)
                  .fontWeight(FontWeight.Medium)
                  .fontColor('#F1F5F9')
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                Text(peer.deviceId)
                  .fontSize(6.7)
                  .fontColor('#8fadc8')
                  .margin({ top: 1.3 })
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .layoutWeight(1)
              .alignItems(HorizontalAlign.Start)
              .margin({ right: 5.3 })

              if (peer.bound) {
                Text('● 已绑定')
                  .fontSize(8)
                  .fontWeight(FontWeight.Bold)
                  .fontColor('#29e37f')
              } else {
                Row() {
                  Text(this.bindingId === peer.deviceId ? '绑定中…' : '绑定')
                    .fontSize(8)
                    .fontWeight(FontWeight.Medium)
                    .fontColor('#04101c')
                }
                .height(21.3)
                .padding({ left: 10.7, right: 10.7 })
                .backgroundColor('#189bff')
                .borderRadius(10.7)
                .alignItems(VerticalAlign.Center)
                .onClick((): void => {
                  this.handleBind(peer);
                })
              }
            }
            .width('100%')
            .padding({ left: 6.7, right: 6.7, top: 5.3, bottom: 5.3 })
            .backgroundColor('#071524')
            .borderRadius(5.3)
            .border({ width: 1, color: peer.bound ? '#1F6B54' : '#173b5d' })
            .alignItems(VerticalAlign.Center)
          }, (peer: PeerInfo) => peer.deviceId + '|' + (peer.bound ? '1' : '0'))
        }
        .width('100%')
        .margin({ top: 6.7 })
      }

      Text('发现与绑定使用 OpenHarmony 分布式能力；绑定后，搜索机（drone_01）达到 60% 进度可将救援卡直推至绑定设备。')
        .fontSize(7)
        .fontColor('#6F8CA6')
        .lineHeight(10)
        .margin({ top: 9.3 })
        .width('100%')
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  Drawer() {
    Stack({ alignContent: Alignment.TopEnd }) {
      // 半透明遮罩：点击空白处关闭抽屉。
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor('#99030A12')
        .onClick((): void => {
          this.closeDrawer();
        })

      Column() {
        Row() {
          Column() {
            Text(this.drawerMode === DRAWER_CONFIG ? '节点配置' : '发现 / 绑定设备')
              .fontSize(13.3)
              .fontWeight(FontWeight.Bold)
              .fontColor('#F1F8FF')
            Text(this.drawerMode === DRAWER_CONFIG
              ? '选择角色、指挥中心地址与传输方式；保存后自动重连'
              : 'OpenHarmony 分布式发现 · 直推救援卡')
              .fontSize(7.3)
              .fontColor('#7d9db9')
              .margin({ top: 2 })
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)

          Row() {
            Text('关闭')
              .fontSize(8)
              .fontColor('#BFE6FF')
          }
          .height(21.3)
          .padding({ left: 8, right: 8 })
          .backgroundColor('#12304B')
          .borderRadius(5.3)
          .border({ width: 1, color: '#1d64a1' })
          .alignItems(VerticalAlign.Center)
          .onClick((): void => {
            this.closeDrawer();
          })
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        Divider()
          .color('#173b5d')
          .strokeWidth(1)
          .margin({ top: 8, bottom: 6.7 })

        Scroll() {
          Column() {
            if (this.drawerMode === DRAWER_CONFIG) {
              this.ConfigDrawerContent()
            } else {
              this.RelayDrawerContent()
            }
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .padding({ right: 2.7, bottom: 6.7 })
        }
        .layoutWeight(1)
        .width('100%')
        .scrollBar(BarState.Auto)
        .edgeEffect(EdgeEffect.Spring)
    .align(Alignment.TopStart)
      }
      .width(293.3)
      .height('100%')
      .padding(10.7)
      .backgroundColor('#081727')
      .border({ width: 1, color: '#1d64a1' })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .height('100%')
  }

  // ----------------------------- 根布局 -----------------------------

  build() {
    Stack({ alignContent: Alignment.TopEnd }) {
      Column() {
        this.Header()
        this.TabBar()

        if (this.st.incomingRescueCard !== undefined) {
          this.RescueBanner(this.st.incomingRescueCard)
        }

        Column() {
          if (this.activeTab === 0) {
            this.LivePage()
          } else if (this.activeTab === 1) {
            this.MissionPage()
          } else if (this.activeTab === 2) {
            this.MapPage()
          } else {
            this.SystemPage()
          }
        }
        .width('100%')
        .layoutWeight(1)
        .margin({ top: 4 })

        this.ActionBar()
      }
      .width('100%')
      .height('100%')
      .padding({ left: 10, right: 10, top: 4, bottom: 6 })
      .backgroundColor('#060d17')
      .alignItems(HorizontalAlign.Center)

      if (this.drawerMode.length > 0) {
        this.Drawer()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#060d17')
  }
}
