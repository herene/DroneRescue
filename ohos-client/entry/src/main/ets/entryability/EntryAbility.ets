/**
 * DroneRescue M4 —— UIAbility 入口。
 * 负责暗色窗口、启动 M3 分布式底座、申请跨设备权限、投递冷/热启动 Want，并在退出时释放模拟器。
 */
import {
  AbilityConstant, UIAbility, Want, abilityAccessCtrl, ConfigurationConstant, PermissionRequestResult, Permissions
} from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window } from '@kit.ArkUI';
import { distributedRelay, taskSimulator } from '../service/TaskSimulator';

const DOMAIN: number = 0x2026;
const TAG: string = 'DroneRescueM4';

export default class EntryAbility extends UIAbility {
  private permissionRequested: boolean = false;

  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onCreate');
    try {
      this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_DARK);
    } catch (err) {
      const error: BusinessError = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'setColorMode failed: %{public}s', error.message);
    }
    try {
      distributedRelay.init(this.context);
      hilog.info(DOMAIN, TAG, 'DistributedRelay initialised');
    } catch (err) {
      const error: BusinessError = err as BusinessError;
      hilog.error(DOMAIN, TAG, 'DistributedRelay init failed: %{public}s', error.message);
    }
    try {
      // 冷启动时若由另一块板的 Want 唤起，先交给继电器；此时 Index 尚未订阅，M3 会暂存卡片
      distributedRelay.handleIncomingWant(want);
      hilog.info(DOMAIN, TAG, 'onCreate Want handled');
    } catch (err) {
      const error: BusinessError = err as BusinessError;
      hilog.error(DOMAIN, TAG, 'handleIncomingWant onCreate failed: %{public}s', error.message);
    }
    this.requestDistributedPermission();
  }

  onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onNewWant');
    try {
      // 热启动（应用已在后台/前台）再次收到直推救援卡
      distributedRelay.handleIncomingWant(want);
    } catch (err) {
      const error: BusinessError = err as BusinessError;
      hilog.error(DOMAIN, TAG, 'handleIncomingWant onNewWant failed: %{public}s', error.message);
    }
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    try {
      const mainWindow: window.Window = windowStage.getMainWindowSync();
      mainWindow.setWindowBackgroundColor('#0B1320');
    } catch (err) {
      const error: BusinessError = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'setWindowBackgroundColor failed: %{public}s', error.message);
    }
    windowStage.loadContent('pages/Index', (err: BusinessError) => {
      if (err.code) {
        hilog.error(DOMAIN, TAG, 'loadContent pages/Index failed: %{public}s', err.message);
        return;
      }
      hilog.info(DOMAIN, TAG, 'pages/Index loaded');
    });
  }

  onWindowStageDestroy(): void {
    hilog.info(DOMAIN, TAG, 'onWindowStageDestroy');
  }

  onDestroy(): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onDestroy');
    try {
      taskSimulator.dispose();
    } catch (err) {
      const error: BusinessError = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'taskSimulator dispose failed: %{public}s', error.message);
    }
  }

  /** 申请跨设备数据同步权限；失败只记日志，不阻塞界面，也不影响本地模拟。 */
  private requestDistributedPermission(): void {
    if (this.permissionRequested) {
      return;
    }
    this.permissionRequested = true;
    try {
      const atManager: abilityAccessCtrl.AtManager = abilityAccessCtrl.createAtManager();
      const permissions: Array<Permissions> = ['ohos.permission.DISTRIBUTED_DATASYNC'];
      atManager.requestPermissionsFromUser(this.context, permissions)
        .then((result: PermissionRequestResult): void => {
          const authResults: Array<number> = result.authResults;
          hilog.info(DOMAIN, TAG, 'permission result authResults=%{public}s', authResults.join(','));
          if (authResults.length > 0 && authResults[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED) {
            hilog.info(DOMAIN, TAG, 'DISTRIBUTED_DATASYNC granted');
          } else {
            hilog.warn(DOMAIN, TAG, 'DISTRIBUTED_DATASYNC not granted; distributed discovery/bind unavailable');
          }
        })
        .catch((err: BusinessError): void => {
          hilog.error(DOMAIN, TAG, 'requestPermissionsFromUser failed: %{public}s code=%{public}d', err.message, err.code);
        });
    } catch (err) {
      const error: BusinessError = err as BusinessError;
      hilog.error(DOMAIN, TAG, 'requestPermissionsFromUser threw: %{public}s', error.message);
    }
  }
}
