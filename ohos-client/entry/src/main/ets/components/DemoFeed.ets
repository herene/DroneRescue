/**
 * DroneRescue M4 · 无人机 Pad —— 实时图像媒体源。
 *
 * 按当前节点角色选择 console_media 下的视频 / 连续帧：
 *   · 01 search（人员搜索）→ search_feed.mp4 / search_000..011.jpg（1080P）
 *   · 02 scout（火情侦察）→ fire_feed.mp4 / fire_000..011.jpg（1080P）
 *   · 03 transport（物资运输）→ transport_feed.mp4 / transport_000..011.jpg（720P）
 *   · 04 relay（通信中继）→ relay_feed.mp4 / relay_000..011.jpg（720P）
 *   · 05 coordinate（综合协调）→ coordinate_feed.mp4 / coordinate_000..011.jpg（720P）
 * 视频均为静音循环 H.264 MP4；板卡或解码器不支持时，由 onError 自动回退到同一角色
 * 的 12 帧连续循环（250 ms/帧）。旧 rawfile/demo_feed 资源保留在工程里，但本组件
 * 不再引用，也不作为主显示。
 */
import { BusinessError } from '@kit.BasicServicesKit';

const FEED_FRAME_COUNT: number = 12;

@Component
export struct DemoFeed {
  /** true = 使用 ArkUI Video 播放当前角色的 MP4；false = 使用同角色 12 帧图片循环。 */
  @Link useVideo: boolean;
  /** 当前节点角色：01 search / 02 scout / 03 transport / 04 relay / 05 coordinate。 */
  @Prop role: string = 'search';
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
      this.frameIndex = (this.frameIndex + 1) % FEED_FRAME_COUNT;
    }, 250);
  }

  private stopFrameTimer(): void {
    if (this.frameTimer !== -1) {
      clearInterval(this.frameTimer);
      this.frameTimer = -1;
    }
  }

  private videoSource(): Resource {
    if (this.role === 'scout') {
      return $rawfile('console_media/fire_feed.mp4');
    }
    if (this.role === 'transport') {
      return $rawfile('console_media/transport_feed.mp4');
    }
    if (this.role === 'relay') {
      return $rawfile('console_media/relay_feed.mp4');
    }
    if (this.role === 'coordinate') {
      return $rawfile('console_media/coordinate_feed.mp4');
    }
    return $rawfile('console_media/search_feed.mp4');
  }

  private previewSource(): Resource {
    if (this.role === 'scout') {
      return $rawfile('console_media/fire_000.jpg');
    }
    if (this.role === 'transport') {
      return $rawfile('console_media/transport_000.jpg');
    }
    if (this.role === 'relay') {
      return $rawfile('console_media/relay_000.jpg');
    }
    if (this.role === 'coordinate') {
      return $rawfile('console_media/coordinate_000.jpg');
    }
    return $rawfile('console_media/search_000.jpg');
  }

  // $rawfile 使用字面量路径，避免动态拼接资源名在 ArkTS 编译期的限制。
  private frameResource(): Resource {
    if (this.role === 'transport') {
      switch (this.frameIndex) {
        case 0: return $rawfile('console_media/transport_000.jpg');
        case 1: return $rawfile('console_media/transport_001.jpg');
        case 2: return $rawfile('console_media/transport_002.jpg');
        case 3: return $rawfile('console_media/transport_003.jpg');
        case 4: return $rawfile('console_media/transport_004.jpg');
        case 5: return $rawfile('console_media/transport_005.jpg');
        case 6: return $rawfile('console_media/transport_006.jpg');
        case 7: return $rawfile('console_media/transport_007.jpg');
        case 8: return $rawfile('console_media/transport_008.jpg');
        case 9: return $rawfile('console_media/transport_009.jpg');
        case 10: return $rawfile('console_media/transport_010.jpg');
        default: return $rawfile('console_media/transport_011.jpg');
      }
    }
    if (this.role === 'relay') {
      switch (this.frameIndex) {
        case 0: return $rawfile('console_media/relay_000.jpg');
        case 1: return $rawfile('console_media/relay_001.jpg');
        case 2: return $rawfile('console_media/relay_002.jpg');
        case 3: return $rawfile('console_media/relay_003.jpg');
        case 4: return $rawfile('console_media/relay_004.jpg');
        case 5: return $rawfile('console_media/relay_005.jpg');
        case 6: return $rawfile('console_media/relay_006.jpg');
        case 7: return $rawfile('console_media/relay_007.jpg');
        case 8: return $rawfile('console_media/relay_008.jpg');
        case 9: return $rawfile('console_media/relay_009.jpg');
        case 10: return $rawfile('console_media/relay_010.jpg');
        default: return $rawfile('console_media/relay_011.jpg');
      }
    }
    if (this.role === 'coordinate') {
      switch (this.frameIndex) {
        case 0: return $rawfile('console_media/coordinate_000.jpg');
        case 1: return $rawfile('console_media/coordinate_001.jpg');
        case 2: return $rawfile('console_media/coordinate_002.jpg');
        case 3: return $rawfile('console_media/coordinate_003.jpg');
        case 4: return $rawfile('console_media/coordinate_004.jpg');
        case 5: return $rawfile('console_media/coordinate_005.jpg');
        case 6: return $rawfile('console_media/coordinate_006.jpg');
        case 7: return $rawfile('console_media/coordinate_007.jpg');
        case 8: return $rawfile('console_media/coordinate_008.jpg');
        case 9: return $rawfile('console_media/coordinate_009.jpg');
        case 10: return $rawfile('console_media/coordinate_010.jpg');
        default: return $rawfile('console_media/coordinate_011.jpg');
      }
    }
    if (this.role === 'scout') {
      switch (this.frameIndex) {
        case 0: return $rawfile('console_media/fire_000.jpg');
        case 1: return $rawfile('console_media/fire_001.jpg');
        case 2: return $rawfile('console_media/fire_002.jpg');
        case 3: return $rawfile('console_media/fire_003.jpg');
        case 4: return $rawfile('console_media/fire_004.jpg');
        case 5: return $rawfile('console_media/fire_005.jpg');
        case 6: return $rawfile('console_media/fire_006.jpg');
        case 7: return $rawfile('console_media/fire_007.jpg');
        case 8: return $rawfile('console_media/fire_008.jpg');
        case 9: return $rawfile('console_media/fire_009.jpg');
        case 10: return $rawfile('console_media/fire_010.jpg');
        default: return $rawfile('console_media/fire_011.jpg');
      }
    }
    switch (this.frameIndex) {
      case 0: return $rawfile('console_media/search_000.jpg');
      case 1: return $rawfile('console_media/search_001.jpg');
      case 2: return $rawfile('console_media/search_002.jpg');
      case 3: return $rawfile('console_media/search_003.jpg');
      case 4: return $rawfile('console_media/search_004.jpg');
      case 5: return $rawfile('console_media/search_005.jpg');
      case 6: return $rawfile('console_media/search_006.jpg');
      case 7: return $rawfile('console_media/search_007.jpg');
      case 8: return $rawfile('console_media/search_008.jpg');
      case 9: return $rawfile('console_media/search_009.jpg');
      case 10: return $rawfile('console_media/search_010.jpg');
      default: return $rawfile('console_media/search_011.jpg');
    }
  }

  build() {
    Stack() {
      if (this.useVideo) {
        Video({
          src: this.videoSource(),
          previewUri: this.previewSource(),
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
            // 某些板卡若没有可用的 H.264 解码器，自动回退到同角色连续帧循环。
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
        Text('视频解码不可用，已回退至连续帧')
          .fontSize(8)
          .fontColor('#ffd98a')
          .padding({ left: 6, right: 6, top: 3, bottom: 3 })
          .backgroundColor('#cc231407')
          .borderRadius(4)
          .position({ x: 10, y: 34 })
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#060d17')
  }
}
