/**
 * DroneRescue M4 · 无人机 Pad —— 实时画面区域的“演示图传”源。
 *
 * 重要口径：当前没有接入真实无人机相机 / 图传。这里展示的是 simfire 场景的
 * 12 帧演示输入（约 4 fps 循环）或由同一批帧合成的 H.264 MP4（ArkUI Video），
 * 画面上会由外层明确标注“模拟图传 · 非真实无人机相机”。
 *
 * 接入真实图传时：保留外层视频卡片与 REC 叠层，只替换本组件的媒体来源即可
 * （例如换成真实 RTSP/WebRTC 解码后的 PixelMap，或真实相机预览帧）。
 */
import { BusinessError } from '@kit.BasicServicesKit';

const DEMO_FRAME_COUNT: number = 12;

@Component
export struct DemoFeed {
  /** true = 使用 ArkUI Video 播放 MP4；false = 使用 12 帧图片循环（默认，稳定）。 */
  @Link useVideo: boolean;
  @State frameIndex: number = 0;
  @State videoFailed: boolean = false;
  private frameTimer: number = -1;
  private videoController: VideoController = new VideoController();

  aboutToAppear(): void {
    this.startFrameTimer();
  }

  aboutToDisappear(): void {
    this.stopFrameTimer();
  }

  private startFrameTimer(): void {
    this.stopFrameTimer();
    this.frameTimer = setInterval((): void => {
      this.frameIndex = (this.frameIndex + 1) % DEMO_FRAME_COUNT;
    }, 250);
  }

  private stopFrameTimer(): void {
    if (this.frameTimer !== -1) {
      clearInterval(this.frameTimer);
      this.frameTimer = -1;
    }
  }

  // $rawfile 使用字面量路径，避免动态拼接资源名在 ArkTS 编译期的限制。
  private frameResource(): Resource {
    switch (this.frameIndex) {
      case 0: return $rawfile('demo_feed/frame_000.jpg');
      case 1: return $rawfile('demo_feed/frame_001.jpg');
      case 2: return $rawfile('demo_feed/frame_002.jpg');
      case 3: return $rawfile('demo_feed/frame_003.jpg');
      case 4: return $rawfile('demo_feed/frame_004.jpg');
      case 5: return $rawfile('demo_feed/frame_005.jpg');
      case 6: return $rawfile('demo_feed/frame_006.jpg');
      case 7: return $rawfile('demo_feed/frame_007.jpg');
      case 8: return $rawfile('demo_feed/frame_008.jpg');
      case 9: return $rawfile('demo_feed/frame_009.jpg');
      case 10: return $rawfile('demo_feed/frame_010.jpg');
      default: return $rawfile('demo_feed/frame_011.jpg');
    }
  }

  build() {
    Stack() {
      if (this.useVideo) {
        Video({
          src: $rawfile('demo_feed/demo_feed.mp4'),
          previewUri: $rawfile('demo_feed/frame_000.jpg'),
          controller: this.videoController
        })
          .width('100%')
          .height('100%')
          .autoPlay(true)
          .loop(true)
          .controls(false)
          .muted(true)
          .objectFit(ImageFit.Cover)
          .onError((err: BusinessError): void => {
            // 某些板卡若没有可用的 H.264 解码器，自动回退到稳定的演示帧循环。
            this.videoFailed = true;
            this.useVideo = false;
          })
      } else {
        Image(this.frameResource())
          .width('100%')
          .height('100%')
          .objectFit(ImageFit.Cover)
          .interpolation(ImageInterpolation.Medium)
      }

      if (this.videoFailed && !this.useVideo) {
        Text('Video 解码不可用，已回退到演示帧循环')
          .fontSize(6.7)
          .fontColor('#FDE68A')
          .padding({ left: 5.3, right: 5.3, top: 2, bottom: 2 })
          .backgroundColor('#B3472A0E')
          .borderRadius(2.7)
          .position({ x: 8, y: 28 })
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#040A12')
  }
}
