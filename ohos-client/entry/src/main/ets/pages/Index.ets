/**
 * DroneRescue M4 —— 低空智援 · 机载座舱（800×1280 竖屏优先，深海军蓝高对比）。
 * 五角色共用一套五区座舱：顶栏 / 可折叠配置 / 遥测主卡（05 含全队态势）/ 快捷操作 / 底部运行日志。
 * 界面只读 TaskSimulator 的快照、只调它的方法，不直接碰 socket 或持久化。
 */
import { common } from '@kit.AbilityKit';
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
  capabilityStatusLabel,
  getAirframeProfile
} from '../model/airframe/AirframeCatalog';
import { PointLike, describeFlight, SIMULATION_TRACK_NOTE } from '../model/airframe/FixedWingMotion';

@Entry
@Component
struct Index {
  @State st: DroneRuntimeState = createInitialState(createDefaultConfig());
  @State configOpen: boolean = false;
  @State editingHost: string = '';
  @State editingMode: TransportMode = 'ws';
  @State uiHint: string = '';
  @State distOpen: boolean = false;
  @State peers: Array<PeerInfo> = [];
  @State bindingId: string = '';
  @State discovering: boolean = false;
  @State pushing: boolean = false;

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
  }

  aboutToDisappear(): void {
    this.simulator.unsubscribe(this.stateListener);
    this.simulator.unsubscribePeers(this.peerListener);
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
      return '#34D399';
    }
    if (this.st.connText.indexOf('正在连接') === 0) {
      return '#FBBF24';
    }
    return '#F87171';
  }

  private statusColor(): string {
    if (this.st.status === 'executing') {
      return '#FBBF24';
    }
    if (this.st.status === 'completed') {
      return '#34D399';
    }
    if (this.st.status === 'returning') {
      return '#38BDF8';
    }
    return '#94A3B8';
  }

  private statusBg(): string {
    if (this.st.status === 'executing') {
      return '#33270F';
    }
    if (this.st.status === 'completed') {
      return '#0F3026';
    }
    if (this.st.status === 'returning') {
      return '#0E2A3E';
    }
    return '#17283B';
  }

  private batteryColor(): string {
    if (this.st.battery <= 30) {
      return '#F87171';
    }
    if (this.st.battery <= 50) {
      return '#FBBF24';
    }
    return '#34D399';
  }

  private signalColor(): string {
    if (this.st.signalQuality === 'strong') {
      return '#34D399';
    }
    if (this.st.signalQuality === 'weak') {
      return '#F87171';
    }
    return '#7DD3FC';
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

  // ArkTS 不认两个同名形状接口的结构兼容；在边界显式转成航迹模块的 PointLike。
  private flightPosition(): PointLike {
    return { x: this.st.position.x, y: this.st.position.y };
  }

  private flightTarget(): PointLike {
    return { x: this.st.targetPosition.x, y: this.st.targetPosition.y };
  }

  // 遥测状态药丸与固定翼飞行状态共用同一帧、同一份只读快照，避免两处显示不同步。
  private statusText(): string {
    if (!this.isFixedWing()) {
      return statusLabel(this.st.status);
    }
    return describeFlight(this.st.config.role, this.st.status, this.st.progress,
      this.flightPosition(), this.flightTarget()).flightLabel;
  }

  private capabilityColor(status: CapabilityStatus): string {
    if (status === 'simulated') {
      return '#34D399';
    }
    if (status === 'interface_reserved') {
      return '#7DD3FC';
    }
    return '#FBBF24';
  }

  private capabilityBg(status: CapabilityStatus): string {
    if (status === 'simulated') {
      return '#0F3026';
    }
    if (status === 'interface_reserved') {
      return '#0E2A3E';
    }
    return '#33270F';
  }

  private canPushCard(): boolean {
    return this.st.config.role === 'search' && this.st.status !== 'idle' && this.st.progress >= 60;
  }

  private recentLogs(): Array<string> {
    const copy: Array<string> = this.st.logs.slice();
    copy.reverse();
    return copy;
  }

  private toggleConfig(): void {
    const next: boolean = !this.configOpen;
    this.configOpen = next;
    if (next) {
      this.editingHost = this.st.config.serverHost;
      this.editingMode = this.st.config.transportMode;
      this.uiHint = '';
    }
  }

  private handleRoleTap(preset: NodePreset): void {
    if (preset.nodeId === this.st.config.nodeId) {
      return;
    }
    this.uiHint = '';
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
    this.configOpen = false;
  }

  private handleLocalRun(): void {
    this.simulator.simulateLocalRun();
  }

  private toggleDist(): void {
    this.distOpen = !this.distOpen;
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

  // ----------------------------- 顶栏 -----------------------------

  @Builder
  HeaderBar() {
    Row() {
      Column() {
        Text('DRONERESCUE · 低空智援')
          .fontSize(17)
          .fontColor('#7DD3FC')
          .letterSpacing(1.5)
          .fontWeight(FontWeight.Medium)
        Text(uavCallSign(this.st.config.nodeId) + ' · ' + this.st.config.displayName)
          .fontSize(30)
          .fontWeight(FontWeight.Bold)
          .fontColor('#F8FAFC')
          .margin({ top: 4 })
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
      .margin({ right: 10 })

      Row({ space: 10 }) {
        Row({ space: 7 }) {
          Text(this.st.connected ? '●' : '○')
            .fontSize(16)
            .fontColor(this.linkColor())
          Text(this.linkLabel())
            .fontSize(19)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.linkColor())
            .maxLines(1)
        }
        .height(48)
        .padding({ left: 13, right: 13 })
        .backgroundColor('#112338')
        .borderRadius(24)
        .border({ width: 1.5, color: this.linkColor() })
        .alignItems(VerticalAlign.Center)

        Row() {
          Text(this.configOpen ? '收起 ▴' : '配置 ▾')
            .fontSize(20)
            .fontWeight(FontWeight.Medium)
            .fontColor('#E2F3FF')
        }
        .height(48)
        .padding({ left: 17, right: 17 })
        .backgroundColor(this.configOpen ? '#1D4ED8' : '#16283D')
        .borderRadius(24)
        .border({ width: 1.5, color: this.configOpen ? '#60A5FA' : '#2A4A66' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.toggleConfig();
        })
      }
      .alignItems(VerticalAlign.Center)
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
  }

  // ----------------------------- 可折叠配置栏 -----------------------------

  @Builder
  ConfigPanel() {
    Column() {
      // 横向滚动：800×1280 竖屏下必须能滑动到 drone_04 / drone_05。
      Scroll() {
        Row({ space: 8 }) {
          Text('节点角色')
            .fontSize(19)
            .fontWeight(FontWeight.Medium)
            .fontColor('#A8BDD3')
            .margin({ right: 4 })
          ForEach(ROLE_PRESETS, (preset: NodePreset) => {
            Row() {
              Text(preset.nodeId)
                .fontSize(18)
                .fontWeight(preset.nodeId === this.st.config.nodeId ? FontWeight.Bold : FontWeight.Medium)
                .fontColor(preset.nodeId === this.st.config.nodeId ? '#061525' : '#C9DCEB')
            }
            .height(48)
            .padding({ left: 11, right: 11 })
            .backgroundColor(preset.nodeId === this.st.config.nodeId ? '#38BDF8' : '#15283F')
            .borderRadius(24)
            .border({ width: 1.5, color: preset.nodeId === this.st.config.nodeId ? '#BAE6FD' : '#28445E' })
            .alignItems(VerticalAlign.Center)
            .onClick((): void => {
              this.handleRoleTap(preset);
            })
          }, (preset: NodePreset) => preset.nodeId)
        }
        .height(54)
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Off)

      Row({ space: 8 }) {
        TextInput({ text: this.editingHost, placeholder: '指挥中心地址，如 192.168.100.10:8080' })
          .fontSize(20)
          .fontColor('#F8FAFC')
          .placeholderColor('#64748B')
          .placeholderFont({ size: 18 })
          .caretColor('#38BDF8')
          .backgroundColor('#0A1625')
          .borderRadius(12)
          .height(50)
          .layoutWeight(1)
          .padding({ left: 13, right: 13 })
          .onChange((value: string): void => {
            this.editingHost = value;
            if (this.uiHint.length > 0) {
              this.uiHint = '';
            }
          })

        Row() {
          Text('WS')
            .fontSize(19)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.editingMode === 'ws' ? '#061525' : '#C9DCEB')
        }
        .height(50)
        .padding({ left: 14, right: 14 })
        .backgroundColor(this.editingMode === 'ws' ? '#38BDF8' : '#15283F')
        .borderRadius(12)
        .border({ width: 1.5, color: this.editingMode === 'ws' ? '#BAE6FD' : '#28445E' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.editingMode = 'ws';
        })

        Row() {
          Text('HTTP降级')
            .fontSize(19)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.editingMode === 'http' ? '#061525' : '#C9DCEB')
        }
        .height(50)
        .padding({ left: 12, right: 12 })
        .backgroundColor(this.editingMode === 'http' ? '#38BDF8' : '#15283F')
        .borderRadius(12)
        .border({ width: 1.5, color: this.editingMode === 'http' ? '#BAE6FD' : '#28445E' })
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.editingMode = 'http';
        })

        Row() {
          Text('保存并重连')
            .fontSize(20)
            .fontWeight(FontWeight.Bold)
            .fontColor('#061525')
        }
        .height(50)
        .padding({ left: 15, right: 15 })
        .backgroundColor('#38BDF8')
        .borderRadius(12)
        .alignItems(VerticalAlign.Center)
        .onClick((): void => {
          this.handleSave();
        })
      }
      .width('100%')
      .margin({ top: 10 })
      .alignItems(VerticalAlign.Center)

      if (this.uiHint.length > 0) {
        Text(this.uiHint)
          .fontSize(19)
          .fontColor('#FDBA74')
          .margin({ top: 9 })
          .width('100%')
      }
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#101F32')
    .borderRadius(18)
    .border({ width: 1.5, color: '#2B4C6B' })
    .margin({ top: 12 })
  }

  // ----------------------------- 跨设备直推救援卡横幅 -----------------------------

  @Builder
  RescueBanner(card: RescueHandoffCard | undefined) {
    if (card !== undefined) {
      Column() {
        Row() {
          Text('◆')
            .fontSize(22)
            .fontColor('#FDBA74')
            .margin({ right: 9 })
          Text('收到 OpenHarmony 分布式直推救援卡')
            .fontSize(25)
            .fontWeight(FontWeight.Bold)
            .fontColor('#FDBA74')
            .layoutWeight(1)
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        Text('来自 ' + card.fromNodeId + '，' + card.zone + ' 区发现被困人员 (' + card.position.x + ', ' + card.position.y + ')')
          .fontSize(24)
          .fontWeight(FontWeight.Medium)
          .fontColor('#FFF7ED')
          .margin({ top: 8 })
          .width('100%')

        if (card.note.length > 0) {
          Text('“' + card.note + '”')
            .fontSize(20)
            .fontColor('#FDBA74')
            .margin({ top: 6 })
            .width('100%')
        }
      }
      .width('100%')
      .padding({ left: 18, right: 18, top: 14, bottom: 14 })
      .backgroundColor('#2B1B12')
      .borderRadius(18)
      .border({ width: 2, color: '#FB923C' })
      .margin({ top: 12 })
    }
  }

  // ----------------------------- 遥测主卡 -----------------------------

  @Builder
  MetricCell(label: string, value: string, valueColor: string, valueSize: number) {
    Column() {
      Text(label)
        .fontSize(18)
        .fontWeight(FontWeight.Medium)
        .fontColor('#8FA9C2')
      Text(value)
        .fontSize(valueSize)
        .fontWeight(FontWeight.Bold)
        .fontColor(valueColor)
        .margin({ top: 4 })
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .alignItems(HorizontalAlign.Start)
    .layoutWeight(1)
    .padding({ left: 13, right: 9, top: 12, bottom: 12 })
    .backgroundColor('#0A1828')
    .borderRadius(14)
    .border({ width: 1, color: '#18314A' })
  }

  @Builder
  TelemetryCard() {
    Column() {
      Row() {
        Column() {
          Text('当前任务')
            .fontSize(18)
            .fontColor('#7DD3FC')
            .letterSpacing(2)
            .fontWeight(FontWeight.Medium)
          Text(this.taskTitle())
            .fontSize(31)
            .fontWeight(FontWeight.Bold)
            .fontColor('#F8FAFC')
            .margin({ top: 5 })
            .maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        .margin({ right: 12 })

        Row() {
          Text(this.statusText())
            .fontSize(29)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.statusColor())
        }
        .height(58)
        .padding({ left: 19, right: 19 })
        .backgroundColor(this.statusBg())
        .borderRadius(18)
        .border({ width: 1.5, color: this.statusColor() })
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .alignItems(VerticalAlign.Top)

      Row() {
        Text('任务进度')
          .fontSize(21)
          .fontWeight(FontWeight.Medium)
          .fontColor('#A8BDD3')
        Blank()
        Text(this.st.progress.toString() + '%')
          .fontSize(64)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.statusColor())
          .lineHeight(68)
      }
      .width('100%')
      .alignItems(VerticalAlign.Bottom)
      .margin({ top: 8 })

      Stack({ alignContent: Alignment.Start }) {
        Row()
          .width('100%')
          .height(28)
          .backgroundColor('#1D334B')
          .borderRadius(14)
        Row()
          .width(this.st.progress <= 0 ? '0%' : this.st.progress.toString() + '%')
          .height(28)
          .backgroundColor(this.statusColor())
          .borderRadius(14)
      }
      .width('100%')
      .height(28)
      .margin({ top: 2 })

      Row({ space: 10 }) {
        this.MetricCell('模拟电量', this.st.battery.toString() + '%', this.batteryColor(), 36)
        this.MetricCell('当前坐标', '(' + formatCoord(this.st.position.x) + ', ' + formatCoord(this.st.position.y) + ')',
          '#F8FAFC', 27)
        this.MetricCell('链路信号', signalLabel(this.st.signalQuality), this.signalColor(), 36)
      }
      .width('100%')
      .margin({ top: 16 })

      if (this.st.config.role === 'coordinate') {
        this.FleetPanel(this.st.fleetSummary)
      }
    }
    .width('100%')
    .padding({ left: 22, right: 22, top: 20, bottom: 20 })
    .backgroundColor('#102136')
    .borderRadius(22)
    .border({ width: 1.5, color: '#21425E' })
    .margin({ top: 12 })
  }

  // ----------------------------- drone_05 全队态势副指挥屏 -----------------------------

  @Builder
  FleetStat(label: string, value: string, valueColor: string) {
    Column() {
      Text(label)
        .fontSize(18)
        .fontColor('#8FA9C2')
        .fontWeight(FontWeight.Medium)
      Text(value)
        .fontSize(32)
        .fontWeight(FontWeight.Bold)
        .fontColor(valueColor)
        .margin({ top: 2 })
        .maxLines(1)
    }
    .alignItems(HorizontalAlign.Start)
    .layoutWeight(1)
    .padding({ left: 13, right: 8, top: 9, bottom: 9 })
    .backgroundColor('#0A1828')
    .borderRadius(12)
    .border({ width: 1, color: '#18314A' })
  }

  @Builder
  StatusLight(label: string, active: boolean, onText: string, offText: string, onColor: string) {
    Column() {
      Row({ space: 6 }) {
        Text(active ? '●' : '○')
          .fontSize(20)
          .fontColor(active ? onColor : '#64748B')
        Text(label)
          .fontSize(21)
          .fontWeight(FontWeight.Medium)
          .fontColor(active ? '#F8FAFC' : '#94A3B8')
      }
      .alignItems(VerticalAlign.Center)

      Text(active ? onText : offText)
        .fontSize(20)
        .fontWeight(active ? FontWeight.Bold : FontWeight.Regular)
        .fontColor(active ? onColor : '#7B8FA6')
        .margin({ top: 4 })
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Center)
    .padding({ left: 4, right: 4, top: 9, bottom: 9 })
    .backgroundColor(active ? '#122A3D' : '#0A1828')
    .borderRadius(12)
    .border({ width: 1.5, color: active ? onColor : '#1A3047' })
  }

  @Builder
  FleetPanel(summary: FleetSummaryMessage | undefined) {
    Column() {
      Row()
        .width('100%')
        .height(1)
        .backgroundColor('#1C3650')
        .margin({ top: 16, bottom: 12 })

      Row() {
        Text('全队态势总览')
          .fontSize(24)
          .fontWeight(FontWeight.Bold)
          .fontColor('#7DD3FC')
        Blank()
        Text('便携副指挥屏')
          .fontSize(19)
          .fontWeight(FontWeight.Medium)
          .fontColor('#8FA9C2')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (summary === undefined) {
        Column() {
          Text('等待指挥中心推送全队态势与 AI 协调摘要…')
            .fontSize(21)
            .fontColor('#9FB6CB')
            .lineHeight(30)
            .width('100%')
          Text('已连接后由 PC 指挥中心每 2 秒推送一次')
            .fontSize(18)
            .fontColor('#6F8CA6')
            .margin({ top: 4 })
            .width('100%')
        }
        .width('100%')
        .padding({ left: 14, right: 14, top: 12, bottom: 12 })
        .backgroundColor('#0A1828')
        .borderRadius(14)
        .border({ width: 1, color: '#1E425C' })
        .margin({ top: 10 })
        .alignItems(HorizontalAlign.Start)
      } else {
        Row({ space: 9 }) {
          this.FleetStat('在线节点', summary.onlineCount.toString() + ' / 5', '#34D399')
          this.FleetStat('执行中', summary.executingCount.toString(), '#FBBF24')
          this.FleetStat('已完成', summary.completedCount.toString(), '#38BDF8')
        }
        .width('100%')
        .margin({ top: 10 })

        Row({ space: 8 }) {
          this.StatusLight('人员', summary.personFound, '已发现', '待搜索', '#FBBF24')
          this.StatusLight('火情', summary.fireDetected, '已发现', '未发现', '#F87171')
          this.StatusLight('中继', summary.relayActive, '已就位', '未就位', '#34D399')
          this.StatusLight('投送', summary.deliveryCompleted, '已投送', '待投放', '#38BDF8')
        }
        .width('100%')
        .margin({ top: 10 })

        Column() {
          Row({ space: 7 }) {
            Text('AI')
              .fontSize(17)
              .fontWeight(FontWeight.Bold)
              .fontColor('#061525')
              .padding({ left: 8, right: 8, top: 3, bottom: 3 })
              .backgroundColor('#38BDF8')
              .borderRadius(6)
            Text('AI 协调摘要')
              .fontSize(20)
              .fontWeight(FontWeight.Bold)
              .fontColor('#7DD3FC')
          }
          .alignItems(VerticalAlign.Center)

          Text(summary.aiSummary.length > 0 ? summary.aiSummary : 'AI 协调摘要暂不可用（已降级为规则调度），请以上方态势灯和全队计数为准。')
            .fontSize(23)
            .fontColor('#F1F5F9')
            .lineHeight(32)
            .margin({ top: 7 })
            .width('100%')
        }
        .width('100%')
        .padding({ left: 14, right: 14, top: 11, bottom: 12 })
        .backgroundColor('#0A1828')
        .borderRadius(14)
        .border({ width: 1, color: '#1E425C' })
        .margin({ top: 10 })
        .alignItems(HorizontalAlign.Start)
      }
    }
    .width('100%')
  }

  // ----------------------------- 快捷操作 -----------------------------

  // ----------------------------- 本地 AI 旁路研判：只读展示，不改变状态机 -----------------------------

  private advisorColor(): string {
    const phase: string = this.st.advisor.phase;
    if (phase === 'ready') {
      return '#5EEAD4';
    }
    if (phase === 'rule_fallback') {
      return '#FBBF24';
    }
    if (phase === 'loading' || phase === 'thinking') {
      return '#7DD3FC';
    }
    return '#94A3B8';
  }

  private advisorBg(): string {
    const phase: string = this.st.advisor.phase;
    if (phase === 'ready') {
      return '#0B2C2B';
    }
    if (phase === 'rule_fallback') {
      return '#33270F';
    }
    if (phase === 'loading' || phase === 'thinking') {
      return '#0E2A3E';
    }
    return '#17283B';
  }

  @Builder
  AdvisorPanel() {
    Column() {
      Row() {
        Text('AI 辅助研判')
          .fontSize(29)
          .fontWeight(FontWeight.Bold)
          .fontColor('#F8FAFC')
          .layoutWeight(1)
          .margin({ right: 10 })
        Text(this.st.advisor.statusLabel)
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.advisorColor())
          .backgroundColor(this.advisorBg())
          .borderRadius(13)
          .border({ width: 1, color: this.advisorColor() })
          .padding({ left: 12, right: 12, top: 6, bottom: 6 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text('仅旁路建议 · 不改变任务状态、不发送指令、不替代 PC 决策')
        .fontSize(21)
        .fontColor('#9FD8E3')
        .lineHeight(31)
        .margin({ top: 8 })

      if (!this.st.advisor.applicable) {
        Column() {
          Text('本机角色不加载本地模型')
            .fontSize(25)
            .fontWeight(FontWeight.Bold)
            .fontColor('#CBD5E1')
          Text('本角色仅采用确定性规则与指挥中心指令，不生成 AI 研判，也不占用端侧推理资源。')
            .fontSize(22)
            .fontColor('#A8BDD3')
            .lineHeight(32)
            .margin({ top: 7 })
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding(16)
        .backgroundColor('#0C1B2D')
        .borderRadius(16)
        .margin({ top: 13 })
      } else {
        Row({ space: 10 }) {
          Text(this.st.advisor.modeLabel)
            .fontSize(21)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.advisorColor())
            .backgroundColor(this.advisorBg())
            .borderRadius(12)
            .padding({ left: 12, right: 12, top: 6, bottom: 6 })
          Text(this.st.advisor.modelLabel)
            .fontSize(20)
            .fontColor('#A8BDD3')
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
        .margin({ top: 13 })

        // 规则兜底必须一眼可辨，绝不把规则模板伪装成本地模型产出。
        if (this.st.advisor.mode === 'rule_fallback') {
          Column() {
            Text('本地模型接口已预留 · 当前为规则模板兜底（非模型输出）')
              .fontSize(23)
              .fontWeight(FontWeight.Bold)
              .fontColor('#FBBF24')
              .lineHeight(33)
            if (this.st.advisor.fallbackReason.length > 0) {
              Text('原因：' + this.st.advisor.fallbackReason)
                .fontSize(20)
                .fontColor('#FDE7B0')
                .lineHeight(30)
                .margin({ top: 6 })
            }
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .padding(15)
          .backgroundColor('#2A2113')
          .borderRadius(15)
          .border({ width: 1.5, color: '#7A5A1A' })
          .margin({ top: 12 })
        } else if (this.st.advisor.phase === 'ready' && this.st.advisor.mode === 'local_llm') {
          Column() {
            Text('本地模型已完成结构化校验，仅供人工参考；执行权仍在 PC 与确定性规则。')
              .fontSize(21)
              .fontColor('#99F6E4')
              .lineHeight(31)
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .padding(14)
          .backgroundColor('#0B2C2B')
          .borderRadius(15)
          .border({ width: 1.5, color: '#1F6F68' })
          .margin({ top: 12 })
        }

        if (this.st.advisor.phase === 'idle') {
          Text('任务开始后，本机将按飞行阶段在旁路准备研判。研判不阻塞任务推进。')
            .fontSize(22)
            .fontColor('#BFD3E6')
            .lineHeight(33)
            .margin({ top: 12 })
        } else if (this.st.advisor.phase === 'loading' || this.st.advisor.phase === 'thinking') {
          Text(this.st.advisor.phase === 'loading' ? '正在加载本地模型…' : '本地模型正在研判…')
            .fontSize(25)
            .fontWeight(FontWeight.Bold)
            .fontColor('#7DD3FC')
            .lineHeight(35)
            .margin({ top: 12 })
          Text('旁路运行，不阻塞任务；模型接口不可用时会自动回退规则结论并标明。')
            .fontSize(21)
            .fontColor('#BFD3E6')
            .lineHeight(31)
            .margin({ top: 5 })
        } else if (this.st.advisor.phase === 'cancelled') {
          Text('本轮研判已取消，不影响任务推进。任务再次满足研判条件时会重新评估。')
            .fontSize(22)
            .fontColor('#BFD3E6')
            .lineHeight(33)
            .margin({ top: 12 })
        }

        if (this.st.advisor.advice.length > 0 || this.st.advisor.decisionLabel.length > 0) {
          Divider()
            .color('#24445F')
            .strokeWidth(1)
            .margin({ top: 15, bottom: 13 })

          if (this.st.advisor.decisionLabel.length > 0) {
            Text(this.st.advisor.decisionLabel)
              .fontSize(37)
              .fontWeight(FontWeight.Bold)
              .fontColor(this.advisorColor())
              .lineHeight(48)
          }

          if (this.st.advisor.advice.length > 0) {
            Text(this.st.advisor.advice)
              .fontSize(26)
              .fontWeight(FontWeight.Medium)
              .fontColor('#F8FAFC')
              .lineHeight(39)
              .margin({ top: 6 })
          }

          if (this.st.advisor.summary.length > 0 && this.st.advisor.summary !== this.st.advisor.advice) {
            Text('摘要：' + this.st.advisor.summary)
              .fontSize(22)
              .fontColor('#BFD3E6')
              .lineHeight(33)
              .margin({ top: 11 })
          }

          if (this.st.advisor.ruleOutcomeLabel.length > 0) {
            Text('规则基线：' + this.st.advisor.ruleOutcomeLabel)
              .fontSize(21)
              .fontColor('#A8BDD3')
              .lineHeight(31)
              .margin({ top: 11 })
          }

          if (this.st.advisor.conflict) {
            Text('模型结论与规则基线不一致：请人工复核。此处只展示分歧，不自动采纳或执行。')
              .fontSize(22)
              .fontWeight(FontWeight.Bold)
              .fontColor('#FBBF24')
              .lineHeight(33)
              .margin({ top: 11 })
          }

          if (this.st.advisor.evidence.length > 0) {
            Text('研判依据')
              .fontSize(22)
              .fontWeight(FontWeight.Bold)
              .fontColor('#9FD8E3')
              .margin({ top: 15 })
            ForEach(this.st.advisor.evidence, (line: string, index: number) => {
              Text('• ' + line)
                .fontSize(22)
                .fontColor('#D7E3F0')
                .lineHeight(33)
                .margin({ top: index === 0 ? 6 : 3 })
            }, (line: string, index: number) => index.toString() + line)
          }

          if (this.st.advisor.warnings.length > 0) {
            Text('风险提示')
              .fontSize(22)
              .fontWeight(FontWeight.Bold)
              .fontColor('#FBBF24')
              .margin({ top: 14 })
            ForEach(this.st.advisor.warnings, (line: string, index: number) => {
              Text('• ' + line)
                .fontSize(22)
                .fontColor('#FDE7B0')
                .lineHeight(33)
                .margin({ top: index === 0 ? 6 : 3 })
            }, (line: string, index: number) => index.toString() + line)
          }

          Text('提示版本 ' + this.st.advisor.promptVersion + ' · 本次耗时 ' + this.st.advisor.latencyMs.toString() + ' ms')
            .fontSize(19)
            .fontColor('#8FA9C2')
            .lineHeight(28)
            .margin({ top: 13 })
        }
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 22, right: 22, top: 20, bottom: 21 })
    .backgroundColor('#102136')
    .borderRadius(22)
    .border({ width: 1.5, color: '#2B6575' })
    .margin({ top: 12 })
  }

  // ----------------------------- 固定翼扩展遥测：只展示目录口径与逻辑仿真轨迹 -----------------------------

  private missionPanelTitle(): string {
    return this.st.config.role === 'relay' ? '通信中继任务舱能力' : '融合指挥任务舱能力';
  }

  private motionText(): string {
    return this.st.config.role === 'relay' ? '椭圆轨道盘旋（纯逻辑仿真）' : '跑道形回路巡航（纯逻辑仿真）';
  }

  private capabilityNote(item: CapabilityItem): string {
    return item.ownerNote === undefined ? '' : item.ownerNote;
  }

  @Builder
  CapabilityRow(item: CapabilityItem) {
    Column() {
      Row() {
        Text(item.title)
          .fontSize(24)
          .fontWeight(FontWeight.Bold)
          .fontColor('#F8FAFC')
          .layoutWeight(1)
          .margin({ right: 10 })
        Text(capabilityStatusLabel(item.status))
          .fontSize(19)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.capabilityColor(item.status))
          .backgroundColor(this.capabilityBg(item.status))
          .borderRadius(12)
          .border({ width: 1, color: this.capabilityColor(item.status) })
          .padding({ left: 11, right: 11, top: 6, bottom: 6 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Top)

      Text(item.id + ' · ' + item.summary)
        .fontSize(21)
        .fontColor('#D7E3F0')
        .lineHeight(31)
        .margin({ top: 8 })
      if (this.capabilityNote(item).length > 0) {
        Text(this.capabilityNote(item))
          .fontSize(19)
          .fontColor('#9FB6CE')
          .lineHeight(28)
          .margin({ top: 8 })
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 16, right: 16, top: 15, bottom: 15 })
    .backgroundColor('#0C1B2D')
    .borderRadius(16)
    .border({ width: 1, color: '#1D3B55' })
    .margin({ top: 12 })
  }

  @Builder
  AirframePanel() {
    Column() {
      Row() {
        Text('固定翼 · 任务舱与仿真状态')
          .fontSize(29)
          .fontWeight(FontWeight.Bold)
          .fontColor('#F8FAFC')
          .layoutWeight(1)
        Text(this.airframeProfile().airframeLabel + ' / ' + this.airframeProfile().nodeId)
          .fontSize(21)
          .fontWeight(FontWeight.Bold)
          .fontColor('#7DD3FC')
          .margin({ left: 10 })
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      Text('飞行形态：' + this.motionText())
        .fontSize(22)
        .fontColor('#BFD3E6')
        .lineHeight(32)
        .margin({ top: 8 })

      Column() {
        Row() {
          Text('飞行阶段')
            .fontSize(20)
            .fontColor('#9FB6CE')
            .layoutWeight(1)
          Text(describeFlight(this.st.config.role, this.st.status, this.st.progress,
            this.flightPosition(), this.flightTarget()).orbitSimulated ? '仿真轨迹采样' : '地面停放')
            .fontSize(19)
            .fontWeight(FontWeight.Bold)
            .fontColor('#7DD3FC')
            .backgroundColor('#0E2A3E')
            .borderRadius(12)
            .padding({ left: 12, right: 12, top: 5, bottom: 5 })
        }
        .width('100%')

        Text(this.statusText())
          .fontSize(38)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.statusColor())
          .lineHeight(48)
          .margin({ top: 6 })

        Text(describeFlight(this.st.config.role, this.st.status, this.st.progress,
          this.flightPosition(), this.flightTarget()).trackLabel)
          .fontSize(23)
          .fontColor('#F8FAFC')
          .lineHeight(34)
          .margin({ top: 4 })

        Text(SIMULATION_TRACK_NOTE)
          .fontSize(20)
          .fontColor('#FBBF24')
          .lineHeight(30)
          .margin({ top: 10 })
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding(17)
      .backgroundColor('#0A1626')
      .borderRadius(17)
      .border({ width: 1.5, color: '#2A4A68' })
      .margin({ top: 14 })

      // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
      Column() {
        Text('使用边界')
          .fontSize(21)
          .fontWeight(FontWeight.Bold)
          .fontColor('#FBBF24')
        Text(this.airframeProfile().authorityNote)
          .fontSize(21)
          .fontColor('#FDE7B0')
          .lineHeight(32)
          .margin({ top: 6 })
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding(16)
      .backgroundColor('#2A2113')
      .borderRadius(16)
      .border({ width: 1.5, color: '#7A5A1A' })
      .margin({ top: 14 })

      Text('固定翼基础平台（04 / 05 共用）')
        .fontSize(25)
        .fontWeight(FontWeight.Bold)
        .fontColor('#F8FAFC')
        .margin({ top: 22 })

      ForEach(this.airframeProfile().baseCapabilities, (item: CapabilityItem) => {
        this.CapabilityRow(item)
      }, (item: CapabilityItem) => item.id)

      Text(this.missionPanelTitle())
        .fontSize(25)
        .fontWeight(FontWeight.Bold)
        .fontColor('#F8FAFC')
        .margin({ top: 22 })

      ForEach(this.airframeProfile().missionCapabilities, (item: CapabilityItem) => {
        this.CapabilityRow(item)
      }, (item: CapabilityItem) => item.id)
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 22, right: 22, top: 20, bottom: 22 })
    .backgroundColor('#102136')
    .borderRadius(22)
    .border({ width: 1.5, color: '#2B5875' })
    .margin({ top: 12 })
  }

  @Builder
  QuickActions() {
    Column() {
      if (this.st.config.role === 'search') {
        Row() {
          Text(this.pushing ? '正在直推救援卡…' : (this.canPushCard() ? '跨设备直推救援卡给绑定节点' : '跨设备直推救援卡（进度 60% 后可用）'))
            .fontSize(24)
            .fontWeight(FontWeight.Bold)
            .fontColor(this.canPushCard() || this.pushing ? '#1A1206' : '#9A806B')
            .maxLines(1)
        }
        .width('100%')
        .height(58)
        .justifyContent(FlexAlign.Center)
        .backgroundColor(this.canPushCard() || this.pushing ? '#FB923C' : '#251D18')
        .borderRadius(16)
        .border({ width: 1.5, color: this.canPushCard() || this.pushing ? '#FDBA74' : '#4A372B' })
        .onClick((): void => {
          this.handlePushCard();
        })
      }

      Row({ space: 12 }) {
        Row() {
          Text(this.distOpen ? '收起发现 / 绑定' : '发现 / 绑定设备')
            .fontSize(23)
            .fontWeight(FontWeight.Medium)
            .fontColor('#E2F3FF')
        }
        .layoutWeight(1)
        .height(52)
        .justifyContent(FlexAlign.Center)
        .backgroundColor(this.distOpen ? '#173A56' : '#15283F')
        .borderRadius(14)
        .border({ width: 1.5, color: this.distOpen ? '#38BDF8' : '#2F5878' })
        .onClick((): void => {
          this.toggleDist();
        })

        Row() {
          Text('单机本地自测')
            .fontSize(23)
            .fontWeight(FontWeight.Medium)
            .fontColor('#E2F3FF')
        }
        .layoutWeight(1)
        .height(52)
        .justifyContent(FlexAlign.Center)
        .backgroundColor('#15283F')
        .borderRadius(14)
        .border({ width: 1.5, color: '#2F5878' })
        .onClick((): void => {
          this.handleLocalRun();
        })
      }
      .width('100%')
      .margin({ top: this.st.config.role === 'search' ? 10 : 0 })
    }
    .width('100%')
    .margin({ top: 12 })
  }

  // ----------------------------- 分布式发现 / 绑定面板 -----------------------------

  @Builder
  RelayPanel() {
    Column() {
      Row() {
        Text('分布式发现 / 绑定')
          .fontSize(24)
          .fontWeight(FontWeight.Bold)
          .fontColor('#E0F2FE')
          .layoutWeight(1)
        Row() {
          Text(this.discovering ? '停止搜索' : '搜索附近设备')
            .fontSize(21)
            .fontWeight(FontWeight.Bold)
            .fontColor('#061525')
        }
        .height(48)
        .padding({ left: 18, right: 18 })
        .backgroundColor(this.discovering ? '#7DD3FC' : '#38BDF8')
        .borderRadius(24)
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
          : '尚未发现设备。点击「搜索附近设备」开始发现；首次使用请按系统提示允许分布式权限。')
          .fontSize(20)
          .fontColor('#9FB6CB')
          .lineHeight(29)
          .margin({ top: 12 })
          .width('100%')
      } else {
        Column({ space: 8 }) {
          ForEach(this.peers, (peer: PeerInfo) => {
            Row() {
              Column() {
                Text(peer.deviceName.length > 0 ? peer.deviceName : peer.deviceId)
                  .fontSize(23)
                  .fontWeight(FontWeight.Medium)
                  .fontColor('#F1F5F9')
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                Text(peer.deviceId)
                  .fontSize(18)
                  .fontColor('#8FA9C2')
                  .margin({ top: 2 })
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .layoutWeight(1)
              .alignItems(HorizontalAlign.Start)
              .margin({ right: 10 })

              if (peer.bound) {
                Text('● 已绑定')
                  .fontSize(21)
                  .fontWeight(FontWeight.Bold)
                  .fontColor('#34D399')
              } else {
                Row() {
                  Text(this.bindingId === peer.deviceId ? '绑定中…' : '绑定')
                    .fontSize(21)
                    .fontWeight(FontWeight.Medium)
                    .fontColor('#061525')
                }
                .height(46)
                .padding({ left: 22, right: 22 })
                .backgroundColor('#38BDF8')
                .borderRadius(23)
                .alignItems(VerticalAlign.Center)
                .onClick((): void => {
                  this.handleBind(peer);
                })
              }
            }
            .width('100%')
            .padding({ left: 14, right: 14, top: 10, bottom: 10 })
            .backgroundColor('#0A1828')
            .borderRadius(14)
            .border({ width: 1, color: peer.bound ? '#1F6B54' : '#1E3A52' })
            .alignItems(VerticalAlign.Center)
          }, (peer: PeerInfo) => peer.deviceId + '|' + (peer.bound ? '1' : '0'))
        }
        .width('100%')
        .margin({ top: 10 })
      }
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 14, bottom: 14 })
    .backgroundColor('#0E1D30')
    .borderRadius(18)
    .border({ width: 1.5, color: '#2A4C6A' })
    .margin({ top: 10 })
  }

  // ----------------------------- 底部运行日志 -----------------------------

  @Builder
  LogsArea() {
    Column() {
      Row() {
        Text('运行日志')
          .fontSize(22)
          .fontWeight(FontWeight.Bold)
          .fontColor('#7DD3FC')
          .letterSpacing(1)
        Blank()
        Text('最近 ' + this.st.logs.length.toString() + ' / ' + MAX_LOG_COUNT.toString() + ' 条 · 最新在上')
          .fontSize(18)
          .fontColor('#7E97B0')
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
      .margin({ bottom: 8 })

      List() {
        ForEach(this.recentLogs(), (line: string, index: number) => {
          ListItem() {
            Text(line)
              .fontSize(19)
              .lineHeight(27)
              .fontColor(index === 0 ? '#E6F3FF' : '#A9BDD2')
              .width('100%')
              .padding({ top: 4, bottom: 4 })
          }
        }, (line: string, index: number) => index.toString() + '|' + line)
      }
      .width('100%')
      .layoutWeight(1)
      .backgroundColor('#08121F')
      .borderRadius(16)
      .border({ width: 1.5, color: '#183049' })
      .padding({ left: 16, right: 16, top: 8, bottom: 8 })
      .scrollBar(BarState.Auto)
      .edgeEffect(EdgeEffect.Spring)
    }
    .width('100%')
    .height(230)
    .margin({ top: 12 })
    .alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      // 配置、救援横幅、态势或设备列表同时展开时，上部内容纵向滚动，不把底部日志挤出 800×1280 视口。
      Scroll() {
        Column() {
          this.HeaderBar()

          if (this.configOpen) {
            this.ConfigPanel()
          }

          if (this.st.incomingRescueCard !== undefined) {
            this.RescueBanner(this.st.incomingRescueCard)
          }

          this.TelemetryCard()
          this.AdvisorPanel()
          if (this.isFixedWing()) {
            this.AirframePanel()
          }
          this.QuickActions()

          if (this.distOpen) {
            this.RelayPanel()
          }
        }
        .width('100%')
        .alignItems(HorizontalAlign.Center)
      }
      .width('100%')
      .layoutWeight(1)
      .scrollBar(BarState.Auto)
      .edgeEffect(EdgeEffect.Spring)

      // 底部常驻日志区：固定高度，内部 List 独立滚动最近 20 条。
      this.LogsArea()
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#0B1320')
    .padding({ left: 24, right: 24, top: 18, bottom: 16 })
    .alignItems(HorizontalAlign.Center)
  }
}
