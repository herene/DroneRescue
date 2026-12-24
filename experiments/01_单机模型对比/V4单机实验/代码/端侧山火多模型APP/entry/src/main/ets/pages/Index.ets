import { BenchRunner } from '../service/BenchRunner';

@Entry
@Component
struct Index {
  @State status: string = '准备中';
  @State progress: string = '';
  @State summary: string = '';
  private timer: number = -1;

  aboutToAppear(): void {
    this.timer = setInterval(() => {
      const runner: BenchRunner = BenchRunner.getInstance();
      this.status = runner.getStatus();
      this.progress = runner.getProgress();
      this.summary = runner.getSummary();
    }, 300);
  }

  aboutToDisappear(): void {
    if (this.timer >= 0) {
      clearInterval(this.timer);
    }
  }

  build() {
    Column() {
      Text('山火场景多模型决策实验')
        .fontSize(26)
        .fontWeight(FontWeight.Bold)
        .fontColor('#FFFFFF')
        .margin({ top: 36, bottom: 8 })
      Text('YOLOv5s · GroundingDINO · Qwen3 · PC DSH')
        .fontSize(16)
        .fontColor('#8FAFC7')
        .margin({ bottom: 36 })

      Column() {
        Text('当前状态')
          .fontSize(14)
          .fontColor('#7E9BB5')
        Text(this.status)
          .fontSize(22)
          .fontWeight(FontWeight.Medium)
          .fontColor('#FFFFFF')
          .margin({ top: 8 })
        Text(this.progress)
          .fontSize(14)
          .fontColor('#8FAFC7')
          .margin({ top: 8 })
      }
      .width('88%')
      .padding(22)
      .backgroundColor('#152438')
      .borderRadius(14)

      Column() {
        Text('结果')
          .fontSize(14)
          .fontColor('#7E9BB5')
        Text(this.summary.length > 0 ? this.summary : '实验进行中，完成后显示汇总')
          .fontSize(17)
          .fontColor('#FFFFFF')
          .margin({ top: 8 })
          .lineHeight(26)
      }
      .width('88%')
      .padding(22)
      .backgroundColor('#152438')
      .borderRadius(14)
      .margin({ top: 18 })

      Text('本应用为独立实验 APP，不修改现有应用。')
        .fontSize(13)
        .fontColor('#5F7D96')
        .margin({ top: 28 })
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#0B1320')
    .alignItems(HorizontalAlign.Center)
  }
}
