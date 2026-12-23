/**
 * DroneRescue M4 · 无人机 Pad —— 任务区域“逻辑坐标地图”。
 *
 * 这是一个纯 ArkUI 声明的 0–100 逻辑坐标示意图，不依赖地图 SDK / 瓦片服务 / 定位权限。
 * 本机位置、目标点来自 DroneRuntimeState（由 TaskSimulator / 协议心跳驱动）；
 * 火区、人员点、中继点、基地是 DroneState 中的场景常量点位（协议契约），
 * 只表示场景布局，不代表实时探测结论，也不是 WGS84 经纬度。
 */
import {
  DroneRuntimeState,
  BASE_X,
  BASE_Y,
  PERSON_X,
  PERSON_Y,
  FIRE_X,
  FIRE_Y,
  FIRE_RADIUS,
  RELAY_X,
  RELAY_Y,
  RELAY_RADIUS,
  uavCallSign,
  createInitialState
} from '../model/DroneState';
import { createDefaultConfig } from '../common/NodeConfig';

@Component
export struct TacticalMap {
  @Prop state: DroneRuntimeState = createInitialState(createDefaultConfig());
  @Prop mapSize: number = 184;
  private gridTicks: Array<number> = [20, 40, 60, 80];

  // 逻辑坐标 (x,y) → 地图内像素（y 向下，x 向右）。
  private px(value: number): number {
    return Math.round(this.mapSize * value / 100);
  }

  private py(value: number): number {
    return Math.round(this.mapSize * value / 100);
  }

  private zoneSize(radius: number): number {
    return Math.round(this.mapSize * radius * 2 / 100);
  }

  private hasPath(): boolean {
    return Math.abs(this.state.targetPosition.x - this.state.position.x) > 0.05 ||
      Math.abs(this.state.targetPosition.y - this.state.position.y) > 0.05;
  }

  private uavLabelLeft(): number {
    const right: number = this.px(this.state.position.x) + 6;
    const limit: number = this.mapSize - 37;
    return right > limit ? limit : right;
  }

  private uavLabelTop(): number {
    const top: number = this.py(this.state.position.y) - 15;
    return top < 3 ? this.py(this.state.position.y) + 5 : top;
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      // 底色 + 细网格（20% 间隔，仅装饰与对位）。
      Column().width('100%').height('100%').backgroundColor('#061420')

      ForEach(this.gridTicks, (tick: number) => {
        Row()
          .width('100%')
          .height(0.7)
          .backgroundColor('#102E44')
          .position({ x: 0, y: Math.round(this.mapSize * tick / 100) })
      }, (tick: number) => 'h' + tick.toString())

      ForEach(this.gridTicks, (tick: number) => {
        Column()
          .width(0.7)
          .height('100%')
          .backgroundColor('#102E44')
          .position({ x: Math.round(this.mapSize * tick / 100), y: 0 })
      }, (tick: number) => 'v' + tick.toString())

      // 中继覆盖圈（场景常量，蓝色虚线）。
      Circle()
        .width(this.zoneSize(RELAY_RADIUS))
        .height(this.zoneSize(RELAY_RADIUS))
        .fill('#0D38BDF8')
        .stroke('#2F719F')
        .strokeWidth(1)
        .strokeDashArray([4, 4])
        .position({
          x: this.px(RELAY_X) - Math.round(this.zoneSize(RELAY_RADIUS) / 2),
          y: this.py(RELAY_Y) - Math.round(this.zoneSize(RELAY_RADIUS) / 2)
        })
      Text('中继覆盖 · B 区')
        .fontSize(6.3)
        .fontColor('#6FA8CE')
        .position({ x: this.px(RELAY_X) - 8, y: this.py(RELAY_Y) - Math.round(this.zoneSize(RELAY_RADIUS) / 2) + 2.7 })

      // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
      Circle()
        .width(this.zoneSize(FIRE_RADIUS))
        .height(this.zoneSize(FIRE_RADIUS))
        .fill('#26F87171')
        .stroke('#F87171')
        .strokeWidth(1.5)
        .strokeDashArray([5, 4])
        .position({
          x: this.px(FIRE_X) - Math.round(this.zoneSize(FIRE_RADIUS) / 2),
          y: this.py(FIRE_Y) - Math.round(this.zoneSize(FIRE_RADIUS) / 2)
        })
      Text('火区 · C')
        .fontSize(7.3)
        .fontWeight(FontWeight.Bold)
        .fontColor('#FEE2E2')
        .position({ x: this.px(FIRE_X) - 10, y: this.py(FIRE_Y) - 3.3 })

      // 场景预设点位：人员点 / 中继点 / 基地。
      Circle()
        .width(6.7)
        .height(6.7)
        .fill('#F59E0B')
        .stroke('#FDE68A')
        .strokeWidth(1)
        .position({ x: this.px(PERSON_X) - 3.3, y: this.py(PERSON_Y) - 3.3 })
      Text('人员 · A')
        .fontSize(6.3)
        .fontColor('#FCD9A0')
        .position({ x: this.px(PERSON_X) + 4.7, y: this.py(PERSON_Y) - 5.3 })

      Text('◆')
        .fontSize(8.3)
        .fontColor('#38BDF8')
        .position({ x: this.px(RELAY_X) - 3.3, y: this.py(RELAY_Y) - 4.7 })
      Text('中继 · B')
        .fontSize(6.3)
        .fontColor('#8CC9EE')
        .position({ x: this.px(RELAY_X) + 4.7, y: this.py(RELAY_Y) - 5.3 })

      Text('▣')
        .fontSize(8.3)
        .fontColor('#94A3B8')
        .position({ x: this.px(BASE_X) - 3.3, y: this.py(BASE_Y) - 4.7 })
      Text('基地')
        .fontSize(6.3)
        .fontColor('#8FA9C2')
        .position({ x: this.px(BASE_X) + 4.7, y: this.py(BASE_Y) - 5.3 })

      // 本机 → 目标点的逻辑连线（仅当二者不重合）。
      if (this.hasPath()) {
        Line()
          .width(this.mapSize)
          .height(this.mapSize)
          .startPoint([this.px(this.state.position.x), this.py(this.state.position.y)])
          .endPoint([this.px(this.state.targetPosition.x), this.py(this.state.targetPosition.y)])
          .stroke('#5AC8FA')
          .strokeWidth(1.5)
          .strokeDashArray([5, 4])
          .opacity(0.9)

        // 目标点：琥珀色空心圈。
        Circle()
          .width(12)
          .height(12)
          .fill('#00000000')
          .stroke('#FBBF24')
          .strokeWidth(2)
          .position({ x: this.px(this.state.targetPosition.x) - 6, y: this.py(this.state.targetPosition.y) - 6 })
        Text('目标')
          .fontSize(6.3)
          .fontColor('#FDE68A')
          .position({ x: this.px(this.state.targetPosition.x) - 6, y: this.py(this.state.targetPosition.y) + 6.7 })
      }

      // 本机：外圈光晕 + 高亮实心点 + 呼号。
      Circle()
        .width(16)
        .height(16)
        .fill('#3338BDF8')
        .position({ x: this.px(this.state.position.x) - 8, y: this.py(this.state.position.y) - 8 })
      Circle()
        .width(6.7)
        .height(6.7)
        .fill('#7DD3FC')
        .stroke('#F0F9FF')
        .strokeWidth(1.5)
        .position({ x: this.px(this.state.position.x) - 3.3, y: this.py(this.state.position.y) - 3.3 })
      Text(uavCallSign(this.state.config.nodeId))
        .fontSize(7.3)
        .fontWeight(FontWeight.Bold)
        .fontColor('#BAE6FD')
        .padding({ left: 2.7, right: 2.7, top: 0.7, bottom: 0.7 })
        .backgroundColor('#CC0A2134')
        .borderRadius(2)
        .position({ x: this.uavLabelLeft(), y: this.uavLabelTop() })

      // 逻辑坐标轴提示。
      Text('x →')
        .fontSize(6.3)
        .fontColor('#4F728E')
        .position({ x: this.mapSize - 16, y: this.mapSize - 8.7 })
      Text('y ↓')
        .fontSize(6.3)
        .fontColor('#4F728E')
        .position({ x: 3.3, y: this.mapSize - 8.7 })
    }
    .width(this.mapSize)
    .height(this.mapSize)
    .backgroundColor('#061420')
    .borderRadius(5.3)
    .border({ width: 1, color: '#1D4466' })
    .clip(true)
  }
}
