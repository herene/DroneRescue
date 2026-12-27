import UIAbility from "@ohos:app.ability.UIAbility";
import abilityAccessCtrl from "@ohos:abilityAccessCtrl";
import ConfigurationConstant from "@ohos:app.ability.ConfigurationConstant";
import type AbilityConstant from "@ohos:app.ability.AbilityConstant";
import type Want from "@ohos:app.ability.Want";
import type { PermissionRequestResult, Permissions } from "@ohos:abilityAccessCtrl";
import type { BusinessError } from "@ohos:base";
import hilog from "@ohos:hilog";
import window from "@ohos:window";
import { distributedRelay, taskSimulator } from "@bundle:com.ache.aeromesh/entry/ets/service/TaskSimulator";
const DOMAIN: number = 0x2026;
const TAG: string = 'DroneRescueM4';
export default class EntryAbility extends UIAbility {
    private permissionRequested: boolean = false;
    onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
        hilog.info(DOMAIN, TAG, 'EntryAbility onCreate');
        try {
            this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_DARK);
        }
        catch (err) {
            const error: BusinessError = err as BusinessError;
            hilog.warn(DOMAIN, TAG, 'setColorMode failed: %{public}s', error.message);
        }
        try {
            distributedRelay.init(this.context);
            hilog.info(DOMAIN, TAG, 'DistributedRelay initialised');
        }
        catch (err) {
            const error: BusinessError = err as BusinessError;
            hilog.error(DOMAIN, TAG, 'DistributedRelay init failed: %{public}s', error.message);
        }
        try {
            // 冷启动时若由另一块板的 Want 唤起，先交给继电器；此时 Index 尚未订阅，M3 会暂存卡片
            distributedRelay.handleIncomingWant(want);
            hilog.info(DOMAIN, TAG, 'onCreate Want handled');
        }
        catch (err) {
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
        }
        catch (err) {
            const error: BusinessError = err as BusinessError;
            hilog.error(DOMAIN, TAG, 'handleIncomingWant onNewWant failed: %{public}s', error.message);
        }
    }
    onWindowStageCreate(windowStage: window.WindowStage): void {
        windowStage.loadContent('pages/Index', (err: BusinessError) => {
            if (err.code) {
                hilog.error(DOMAIN, TAG, 'loadContent pages/Index failed: %{public}s', err.message);
                return;
            }
            hilog.info(DOMAIN, TAG, 'pages/Index loaded');
            // 在内容加载完成后再调整窗口：过早调用会得到 “This window state is abnormal”。
            try {
                const mainWindow: window.Window = windowStage.getMainWindowSync();
                this.applyPadWindow(mainWindow);
            }
            catch (err) {
                const error: BusinessError = err as BusinessError;
                hilog.warn(DOMAIN, TAG, 'applyPadWindow failed: %{public}s', error.message);
            }
        });
    }
    /**
     * 把窗口锁成横屏 Pad：
     *  1) module.json5 的 ability.orientation 已声明 landscape；
     *  2) 运行时再调用 setPreferredOrientation(LANDSCAPE) 双保险；
     *  3) 沉浸式全屏并隐藏系统状态栏 / 导航栏，让横屏可用区域达到整块 1280×800。
     * 任一步失败只记日志，不阻塞页面加载。
     */
    private applyPadWindow(mainWindow: window.Window): void {
        try {
            mainWindow.setWindowBackgroundColor('#060d17');
        }
        catch (err) {
            const error: BusinessError = err as BusinessError;
            hilog.warn(DOMAIN, TAG, 'setWindowBackgroundColor failed: %{public}s', error.message);
        }
        mainWindow.setPreferredOrientation(window.Orientation.LANDSCAPE).catch((err: BusinessError): void => {
            hilog.warn(DOMAIN, TAG, 'setPreferredOrientation failed: %{public}s', err.message);
        });
        mainWindow.setWindowLayoutFullScreen(true).then((): void => {
            const hideBars: Array<'status' | 'navigation'> = [];
            mainWindow.setWindowSystemBarEnable(hideBars).then((): void => {
                hilog.info(DOMAIN, TAG, 'landscape immersive window ready');
            }).catch((err: BusinessError): void => {
                hilog.warn(DOMAIN, TAG, 'setWindowSystemBarEnable failed: %{public}s', err.message);
            });
        }).catch((err: BusinessError): void => {
            hilog.warn(DOMAIN, TAG, 'setWindowLayoutFullScreen failed: %{public}s', err.message);
        });
    }
    onWindowStageDestroy(): void {
        hilog.info(DOMAIN, TAG, 'onWindowStageDestroy');
    }
    onDestroy(): void {
        hilog.info(DOMAIN, TAG, 'EntryAbility onDestroy');
        try {
            taskSimulator.dispose();
        }
        catch (err) {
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
                }
                else {
                    hilog.warn(DOMAIN, TAG, 'DISTRIBUTED_DATASYNC not granted; distributed discovery/bind unavailable');
                }
            })
                .catch((err: BusinessError): void => {
                hilog.error(DOMAIN, TAG, 'requestPermissionsFromUser failed: %{public}s code=%{public}d', err.message, err.code);
            });
        }
        catch (err) {
            const error: BusinessError = err as BusinessError;
            hilog.error(DOMAIN, TAG, 'requestPermissionsFromUser threw: %{public}s', error.message);
        }
    }
}
