/**
 * DroneRescue M4 · 环境信息卡底部的趋势折线图。
 * 当前环境数值为界面占位结构（真实环境/气象接口后续接入），曲线为固定形状；
 * 纯 ArkUI Shape 绘制，无图片 / 网络 / Canvas 依赖。
 */

const CHART_VALUES: Array<number> = [
  0.72, 0.64, 0.68, 0.58, 0.62, 0.52, 0.58, 0.49, 0.54, 0.44,
  0.48, 0.38, 0.43, 0.34, 0.40, 0.30, 0.35, 0.26, 0.30, 0.22,
  0.27, 0.19, 0.24, 0.16, 0.22, 0.18
];

@Component
export struct EnvChart {
  @State areaW: number = 0;
  @State areaH: number = 0;

  private chartPoints(): Array<Array<number>> {
    const points: Array<Array<number>> = [];
    points.push([0, this.areaH]);
    for (let i = 0; i < CHART_VALUES.length; i++) {
      const x: number = this.areaW * i / (CHART_VALUES.length - 1);
      const y: number = this.areaH * CHART_VALUES[i];
      points.push([x, y]);
    }
    points.push([this.areaW, this.areaH]);
    return points;
  }

  private linePoints(): Array<Array<number>> {
    const points: Array<Array<number>> = [];
    for (let i = 0; i < CHART_VALUES.length; i++) {
      const x: number = this.areaW * i / (CHART_VALUES.length - 1);
      const y: number = this.areaH * CHART_VALUES[i];
      points.push([x, y]);
    }
    return points;
  }

  private dotX(): number {
    return this.areaW;
  }

  private dotY(): number {
    return this.areaH * CHART_VALUES[CHART_VALUES.length - 1];
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      if (this.areaW > 0 && this.areaH > 0) {
        Polygon({ width: this.areaW, height: this.areaH })
          .points(this.chartPoints())
          .fill('#33189bff')
        Polyline({ width: this.areaW, height: this.areaH })
          .points(this.linePoints())
          .fill('#00000000')
          .stroke('#2bd6ff')
          .strokeWidth(1.8)
          .strokeLineJoin(LineJoinStyle.Round)
          .strokeLineCap(LineCapStyle.Round)
        Circle()
          .width(5)
          .height(5)
          .fill('#eafcff')
          .stroke('#2bd6ff')
          .strokeWidth(1)
          .position({ x: this.dotX() - 2.5, y: this.dotY() - 2.5 })
      }
    }
    .width('100%')
    .height('100%')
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
