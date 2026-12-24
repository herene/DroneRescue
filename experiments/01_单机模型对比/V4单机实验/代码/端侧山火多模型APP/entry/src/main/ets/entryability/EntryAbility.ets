import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { BenchRunner } from '../service/BenchRunner';

const TAG: string = 'YoloBenchAbility';
const LOG_DOMAIN: number = 0x2027;

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(LOG_DOMAIN, TAG, 'ON_CREATE');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(LOG_DOMAIN, TAG, 'LOAD_CONTENT_FAIL code=%{public}d', err.code);
        return;
      }
      try {
        windowStage.getMainWindowSync().setWindowBackgroundColor('#0B1320');
      } catch (e) {
        hilog.warn(LOG_DOMAIN, TAG, 'SET_BG_FAIL');
      }
      try {
        windowStage.getMainWindowSync().setWindowKeepScreenOn(true).catch((e: BusinessError) => {
          hilog.warn(LOG_DOMAIN, TAG, 'KEEP_SCREEN_FAIL %{public}s', e.message);
        });
      } catch (e) {
        hilog.warn(LOG_DOMAIN, TAG, 'KEEP_SCREEN_THROW');
      }
      BenchRunner.getInstance().start(this.context);
    });
  }
}
