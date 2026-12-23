/**
 * DroneRescue M4 · 实时图像卡片的取景叠层。
 * 只做视觉：四角取景框、中央准星、从上到下循环的扫描线。
 * 不参与任何数据含义，也不接收/修改业务状态。
 */

const CORNER_LEN: number = 16;
const CORNER_THICK: number = 1.4;

@Component
export struct VideoFx {
  @State areaH: number = 0;
  @State scanY: number = 0;
  private timer: number = -1;

  aboutToAppear(): void {
    this.timer = setInterval((): void => {
      if (this.areaH > 0) {
        this.scanY = this.scanY + 2.4;
        if (this.scanY > this.areaH) {
          this.scanY = 0;
        }
      }
    }, 40);
  }

  aboutToDisappear(): void {
    if (this.timer !== -1) {
      clearInterval(this.timer);
      this.timer = -1;
    }
  }

  /** kind: 0 左上 / 1 右上 / 2 左下 / 3 右下。 */
  @Builder
  Corner(kind: number) {
    Stack() {
      if (kind === 0 || kind === 1) {
        Row()
          .width(CORNER_LEN)
          .height(CORNER_THICK)
          .backgroundColor('#dff4fbff')
          .position({ x: 0, y: 0 })
      } else {
        Row()
          .width(CORNER_LEN)
          .height(CORNER_THICK)
          .backgroundColor('#dff4fbff')
          .position({ x: 0, y: CORNER_LEN - CORNER_THICK })
      }
      if (kind === 0 || kind === 2) {
        Column()
          .width(CORNER_THICK)
          .height(CORNER_LEN)
          .backgroundColor('#dff4fbff')
          .position({ x: 0, y: 0 })
      } else {
        Column()
          .width(CORNER_THICK)
          .height(CORNER_LEN)
          .backgroundColor('#dff4fbff')
          .position({ x: CORNER_LEN - CORNER_THICK, y: 0 })
      }
    }
    .width(CORNER_LEN)
    .height(CORNER_LEN)
  }

  build() {
    Stack() {
      if (this.areaH > 0) {
        Row()
          .width('100%')
          .height(1.4)
          .linearGradient({
            angle: 90,
            colors: [['#002bd6ff', 0.0], ['#882bd6ff', 0.5], ['#002bd6ff', 1.0]]
          })
          .position({ x: 0, y: this.scanY })
          .opacity(0.85)
      }

      // 外侧四角取景框。
      Stack({ alignContent: Alignment.TopStart }) {
        this.Corner(0)
      }
      .width('100%')
      .height('100%')
      .padding({ left: 12, top: 12 })

      Stack({ alignContent: Alignment.TopEnd }) {
        this.Corner(1)
      }
      .width('100%')
      .height('100%')
      .padding({ right: 12, top: 12 })

      Stack({ alignContent: Alignment.BottomStart }) {
        this.Corner(2)
      }
      .width('100%')
      .height('100%')
      .padding({ left: 12, bottom: 12 })

      Stack({ alignContent: Alignment.BottomEnd }) {
        this.Corner(3)
      }
      .width('100%')
      .height('100%')
      .padding({ right: 12, bottom: 12 })

      // 中央准星：小方框 + 十字。
      Stack({ alignContent: Alignment.Center }) {
        Stack() {
          Stack({ alignContent: Alignment.TopStart }) {
            this.Corner(0)
          }
          .width('100%')
          .height('100%')
          Stack({ alignContent: Alignment.TopEnd }) {
            this.Corner(1)
          }
          .width('100%')
          .height('100%')
          Stack({ alignContent: Alignment.BottomStart }) {
            this.Corner(2)
          }
          .width('100%')
          .height('100%')
          Stack({ alignContent: Alignment.BottomEnd }) {
            this.Corner(3)
          }
          .width('100%')
          .height('100%')
          Row()
            .width(18)
            .height(1)
            .backgroundColor('#b3f4fbff')
          Column()
            .width(1)
            .height(18)
            .backgroundColor('#b3f4fbff')
          Circle()
            .width(4)
            .height(4)
            .fill('#cc9fe8ff')
        }
        .width(64)
        .height(64)
      }
      .width('100%')
      .height('100%')
    }
    .width('100%')
    .height('100%')
    .hitTestBehavior(HitTestMode.None)
    .onAreaChange((oldValue: Area, newValue: Area): void => {
      const h: number = Number(newValue.height);
      if (h > 0 && h !== this.areaH) {
        this.areaH = h;
      }
    })
  }
}
