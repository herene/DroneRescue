/**
 * DroneRescue M4 · 任务区域地图卡 —— 地形缩略图 + 固定航迹动画。
 *
 * 底图：console_media/task_map.jpg（来自 M2 V5 地形 albedo 的缩略图，非旧 simfire 地图）。
 * 航迹：本组件内置固定折线（演示航迹动画），UAV 标记沿折线循环移动；
 *       火区、目标点、指北针是同一张示意图的叠加图层。无人机呼号来自当前节点。
 */
import { uavCallSign } from '../model/DroneState';

interface RoutePoint {
  x: number;
  y: number;
}

const TRACK: Array<RoutePoint> = [
  { x: 0.12, y: 0.72 },
  { x: 0.21, y: 0.66 },
  { x: 0.30, y: 0.61 },
  { x: 0.39, y: 0.58 },
  { x: 0.49, y: 0.57 },
  { x: 0.58, y: 0.53 },
  { x: 0.67, y: 0.52 },
  { x: 0.76, y: 0.50 }
];

const TRACK_TICKS: number = 200;
const TICK_MS: number = 70;

@Component
export struct MapTrack {
  @Prop nodeId: string = 'drone_01';
  @State areaW: number = 0;
  @State areaH: number = 0;
  @State tick: number = 0;
  private timer: number = -1;

  aboutToAppear(): void {
    this.timer = setInterval((): void => {
      this.tick = (this.tick + 1) % TRACK_TICKS;
    }, TICK_MS);
  }

  aboutToDisappear(): void {
    if (this.timer !== -1) {
      clearInterval(this.timer);
      this.timer = -1;
    }
  }

  private phase(): number {
    return this.tick / TRACK_TICKS;
  }

  private routeAt(t: number): RoutePoint {
    const segCount: number = TRACK.length - 1;
    const scaled: number = t * segCount;
    let index: number = Math.floor(scaled);
    if (index >= segCount) {
      index = segCount - 1;
    }
    if (index < 0) {
      index = 0;
    }
    const f: number = scaled - index;
    const a: RoutePoint = TRACK[index];
    const b: RoutePoint = TRACK[index + 1];
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  }

  private uavX(): number {
    return this.areaW * this.routeAt(this.phase()).x;
  }

  private uavY(): number {
    return this.areaH * this.routeAt(this.phase()).y;
  }

  private labelX(): number {
    const x: number = this.uavX() - 26;
    return x < 4 ? 4 : (x > this.areaW - 66 ? this.areaW - 66 : x);
  }

  private labelY(): number {
    const y: number = this.uavY() + 15;
    return y > this.areaH - 26 ? this.uavY() - 34 : y;
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      Image($rawfile('console_media/task_map.jpg'))
        .width('100%')
        .height('100%')
        .objectFit(ImageFit.Cover)
        .interpolation(ImageInterpolation.Medium)

      // 轻微压暗，保证叠加的航迹/文字在明亮地形上仍清晰。
      Row()
        .width('100%')
        .height('100%')
        .backgroundColor('#1f060d17')

      if (this.areaW > 0 && this.areaH > 0) {
        // 固定航迹（橙色虚线）。
        ForEach(TRACK, (point: RoutePoint, index: number) => {
          if (index < TRACK.length - 1) {
            Line()
              .width(this.areaW)
              .height(this.areaH)
              .startPoint([this.areaW * point.x, this.areaH * point.y])
              .endPoint([this.areaW * TRACK[index + 1].x, this.areaH * TRACK[index + 1].y])
              .stroke('#ffb24a')
              .strokeWidth(1.6)
              .strokeDashArray([5, 4])
              .opacity(0.92)
          }
        }, (point: RoutePoint, index: number) => 'track-' + index.toString())

        // 火区：两层半透明的红色危险区。
        Ellipse({ width: this.areaW * 0.46, height: this.areaH * 0.21 })
          .fill('#33ff4b32')
          .stroke('#ccff7b52')
          .strokeWidth(1.2)
          .position({ x: this.areaW * 0.48, y: this.areaH * 0.115 })
        Ellipse({ width: this.areaW * 0.30, height: this.areaH * 0.14 })
          .fill('#38ff4b32')
          .stroke('#99ff7b52')
          .strokeWidth(1)
          .position({ x: this.areaW * 0.56, y: this.areaH * 0.17 })

        Row({ space: 3 }) {
          Text('▲')
            .fontSize(8)
            .fontColor('#ffb24a')
          Text('火灾区域')
            .fontSize(9)
            .fontWeight(FontWeight.Bold)
            .fontColor('#fff4ee')
        }
        .padding({ left: 5, right: 5, top: 2, bottom: 2 })
        .backgroundColor('#cc7a2618')
        .borderRadius(3)
        .border({ width: 1, color: '#ff7b52' })
        .position({ x: this.areaW * 0.51, y: this.areaH * 0.235 })

        // 目标点：橙色空心圈 + 脉动外环。
        Circle()
          .width(30)
          .height(30)
          .fill('#22ffb24a')
          .stroke('#66ffb24a')
          .strokeWidth(1)
          .position({ x: this.areaW * TRACK[TRACK.length - 1].x - 15, y: this.areaH * TRACK[TRACK.length - 1].y - 15 })
        Circle()
          .width(20)
          .height(20)
          .fill('#00000000')
          .stroke('#ffb24a')
          .strokeWidth(2.2)
          .position({ x: this.areaW * TRACK[TRACK.length - 1].x - 10, y: this.areaH * TRACK[TRACK.length - 1].y - 10 })
        Circle()
          .width(7)
          .height(7)
          .fill('#ffb24a')
          .position({ x: this.areaW * TRACK[TRACK.length - 1].x - 3.5, y: this.areaH * TRACK[TRACK.length - 1].y - 3.5 })

        // UAV：光晕 + 亮色三角 + 呼号标签，位置沿固定航迹循环。
        Circle()
          .width(34)
          .height(34)
          .fill('#332bd6ff')
          .stroke('#552bd6ff')
          .strokeWidth(1)
          .position({ x: this.uavX() - 17, y: this.uavY() - 17 })
        Text('▲')
          .fontSize(22)
          .fontColor('#e9fbff')
          .rotate({ angle: 90 })
          .shadow({ radius: 6, color: '#cc2bd6ff', offsetX: 0, offsetY: 0 })
          .position({ x: this.uavX() - 11, y: this.uavY() - 11 })
        Row() {
          Text(uavCallSign(this.nodeId))
            .fontSize(9)
            .fontWeight(FontWeight.Bold)
            .fontColor('#e9fbff')
        }
        .padding({ left: 6, right: 6, top: 2, bottom: 2 })
        .backgroundColor('#dd07131f')
        .borderRadius(4)
        .border({ width: 1, color: '#2bd6ff' })
        .position({ x: this.labelX(), y: this.labelY() })

        // 指北针。
        Column({ space: 0 }) {
          Text('N')
            .fontSize(9)
            .fontWeight(FontWeight.Bold)
            .fontColor('#f4fbff')
          Text('▲')
            .fontSize(10)
            .fontColor('#f4fbff')
        }
        .width(24)
        .height(32)
        .justifyContent(FlexAlign.Center)
        .backgroundColor('#77060d17')
        .borderRadius(12)
        .position({ x: this.areaW - 32, y: 8 })
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#07131f')
    .borderRadius(6)
    .border({ width: 1, color: '#1c5f9e' })
    .clip(true)
    .onAreaChange((oldValue: Area, newValue: Area): void => {
      const w: number = Number(newValue.width);
      const h: number = Number(newValue.height);
      if (w > 0 && h > 0 && (w !== this.areaW || h !== this.areaH)) {
        this.areaW = w;
        this.areaH = h;
      }
    })
  }
}
