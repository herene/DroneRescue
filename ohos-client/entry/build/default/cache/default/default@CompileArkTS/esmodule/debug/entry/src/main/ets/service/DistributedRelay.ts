import type common from "@ohos:app.ability.common";
import type Want from "@ohos:app.ability.Want";
import distributedDeviceManager from "@ohos:distributedDeviceManager";
import type { BusinessError } from "@ohos:base";
import hilog from "@ohos:hilog";
import { RESCUE_HANDOFF_TYPE, RESCUE_HANDOFF_KEY } from "@bundle:com.ache.aeromesh/entry/ets/common/Protocol";
import type { RescueHandoffCard, PeerInfo } from "@bundle:com.ache.aeromesh/entry/ets/common/Protocol";
const TAG: string = '[DistributedRelay]';
const TARGET_BUNDLE_NAME: string = 'com.ache.aeromesh';
const TARGET_ABILITY_NAME: string = 'EntryAbility';
const TARGET_APP_NAME: string = 'DroneRescue';
const BIND_TYPE_PIN: number = 1;
/** 系统会先让对端确认信任，再要求输入连接码；给足人工操作时间，超时才释放“绑定中”。 */
const BIND_TIMEOUT_MS: number = 120000;
const DISCOVER_TARGET_DEVICE: number = 1;
const ERR_CODE_EXPIRED: number = 401;
const ERR_CODE_DISCOVERY_UNAVAILABLE: number = 11600104;
const MAX_RECOVERY_RETRY: number = 1;
interface NativeDeviceError {
    code?: number | string;
    message?: string;
    errInfo?: string;
}
interface BoundResult {
    deviceId: string;
}
const LOG_DOMAIN: number = 0x2026;
const LOG_PREFIX: string = 'DroneRescue';
/** 文件内私有日志封装：与旧 AeroMesh Logger 输出格式一致，不依赖旧工程文件。 */
class RelayLog {
    static info(tag: string, message: string): void {
        hilog.info(LOG_DOMAIN, LOG_PREFIX, '%{public}s %{public}s', tag, message);
    }
    static warn(tag: string, message: string): void {
        hilog.warn(LOG_DOMAIN, LOG_PREFIX, '%{public}s %{public}s', tag, message);
    }
    static error(tag: string, message: string): void {
        hilog.error(LOG_DOMAIN, LOG_PREFIX, '%{public}s %{public}s', tag, message);
    }
}
/**
 * 分布式直连与救援交接中继。
 * 职责：发现附近同应用设备、绑定、汇总 peer 列表、通过跨设备 Want 发送/接收人员救援交接卡。
 */
export class DistributedRelay {
    private context: common.UIAbilityContext | undefined = undefined;
    private manager: distributedDeviceManager.DeviceManager | undefined = undefined;
    private boundMap: Map<string, PeerInfo> = new Map();
    private discoveredMap: Map<string, PeerInfo> = new Map();
    private discovering: boolean = false;
    private peerListeners: Set<(peers: Array<PeerInfo>) => void> = new Set();
    private noticeListeners: Set<(message: string) => void> = new Set();
    private cardListeners: Set<(card: RescueHandoffCard) => void> = new Set();
    private pendingCards: Array<RescueHandoffCard> = [];
    // ---------------------------------------------------------------------------
    // 生命周期与设备管理器
    // ---------------------------------------------------------------------------
    init(context: common.UIAbilityContext): void {
        if (context === undefined || context === null) {
            RelayLog.error(TAG, '初始化失败：UIAbilityContext 为空');
            return;
        }
        this.context = context;
        // 重复 init 先释放旧的 manager 与监听，避免重复回调。
        this.releaseCurrentManager();
        this.discoveredMap.clear();
        RelayLog.info(TAG, '初始化分布式救援中继');
        this.ensureManager();
        this.notifyPeersChanged();
    }
    private ensureManager(): boolean {
        if (this.manager !== undefined) {
            return true;
        }
        let created: distributedDeviceManager.DeviceManager | undefined = undefined;
        try {
            created = distributedDeviceManager.createDeviceManager(TARGET_BUNDLE_NAME);
            this.manager = created;
            this.registerManagerCallbacks(created);
            this.refreshBoundDevices();
            RelayLog.info(TAG, '分布式设备管理器已就绪');
            return true;
        }
        catch (err) {
            RelayLog.error(TAG, `创建分布式设备管理器失败: ${this.formatError(err as Object)}`);
            this.manager = undefined;
            if (created !== undefined) {
                try {
                    distributedDeviceManager.releaseDeviceManager(created);
                }
                catch (releaseErr) {
                    RelayLog.warn(TAG, `释放创建失败的设备管理器告警: ${this.formatError(releaseErr as Object)}`);
                }
            }
            this.notifyNotice('分布式设备管理初始化失败，请稍后重试。');
            return false;
        }
    }
    private registerManagerCallbacks(mgr: distributedDeviceManager.DeviceManager): void {
        mgr.on('deviceStateChange', (data) => {
            if (this.manager !== mgr) {
                return;
            }
            const dev: distributedDeviceManager.DeviceBasicInfo = data.device;
            const devName: string = dev.deviceName ?? dev.deviceId ?? '未知节点';
            if (data.action === distributedDeviceManager.DeviceStateChange.AVAILABLE) {
                const refreshed: boolean = this.refreshBoundDevices();
                if (!refreshed) {
                    const peer: PeerInfo = this.toPeerInfo(dev, true);
                    if (peer.deviceId.length > 0) {
                        this.boundMap.set(peer.deviceId, peer);
                        this.notifyPeersChanged();
                    }
                }
                this.notifyNotice(`节点上线：${devName}`);
            }
            else if (data.action === distributedDeviceManager.DeviceStateChange.UNAVAILABLE) {
                this.boundMap.delete(dev.deviceId);
                this.notifyPeersChanged();
                this.notifyNotice(`节点离线：${devName}`);
            }
            else {
                this.refreshBoundDevices();
            }
        });
        mgr.on('serviceDie', () => {
            if (this.manager !== mgr) {
                return;
            }
            RelayLog.error(TAG, '分布式设备管理服务已断开，将在下次操作时重建');
            this.manager = undefined;
            this.discovering = false;
            this.boundMap = new Map();
            this.discoveredMap.clear();
            this.notifyPeersChanged();
            this.notifyNotice('分布式设备服务断开，请重新搜索节点。');
        });
    }
    /** 摘掉旧 manager 的全部监听并释放；不清 UI 侧订阅者，也不通知。 */
    private releaseCurrentManager(): void {
        const old: distributedDeviceManager.DeviceManager | undefined = this.manager;
        this.manager = undefined;
        this.discovering = false;
        this.boundMap = new Map();
        if (old === undefined) {
            return;
        }
        try {
            old.off('deviceStateChange');
        }
        catch (err) {
            RelayLog.warn(TAG, `注销 deviceStateChange 监听告警: ${this.formatError(err as Object)}`);
        }
        try {
            old.off('serviceDie');
        }
        catch (err) {
            RelayLog.warn(TAG, `注销 serviceDie 监听告警: ${this.formatError(err as Object)}`);
        }
        this.detachDiscoveryListeners(old);
        try {
            distributedDeviceManager.releaseDeviceManager(old);
        }
        catch (err) {
            RelayLog.warn(TAG, `释放设备管理器告警: ${this.formatError(err as Object)}`);
        }
    }
    /** 释放旧 manager 后重建；返回是否已拿到可用 manager。 */
    private rebuildManager(): boolean {
        this.releaseCurrentManager();
        this.discoveredMap.clear();
        this.notifyPeersChanged();
        return this.ensureManager();
    }
    private detachDiscoveryListeners(mgr: distributedDeviceManager.DeviceManager): void {
        try {
            mgr.off('discoverSuccess');
        }
        catch (err) {
            RelayLog.warn(TAG, `注销 discoverSuccess 监听告警: ${this.formatError(err as Object)}`);
        }
        try {
            mgr.off('discoverFailure');
        }
        catch (err) {
            RelayLog.warn(TAG, `注销 discoverFailure 监听告警: ${this.formatError(err as Object)}`);
        }
    }
    /** 用系统已授权可连接设备列表重建内部已绑定表；不修改系统对象。 */
    private refreshBoundDevices(): boolean {
        const mgr: distributedDeviceManager.DeviceManager | undefined = this.manager;
        if (mgr === undefined) {
            return false;
        }
        try {
            const list: Array<distributedDeviceManager.DeviceBasicInfo> = mgr.getAvailableDeviceListSync();
            const next: Map<string, PeerInfo> = new Map();
            list.forEach((dev: distributedDeviceManager.DeviceBasicInfo) => {
                if (dev === undefined || dev === null) {
                    return;
                }
                const peer: PeerInfo = this.toPeerInfo(dev, true);
                if (peer.deviceId.length > 0) {
                    next.set(peer.deviceId, peer);
                }
            });
            this.boundMap = next;
            this.notifyPeersChanged();
            return true;
        }
        catch (err) {
            RelayLog.error(TAG, `获取已绑定设备列表失败: ${this.formatError(err as Object)}`);
            return false;
        }
    }
    private toPeerInfo(dev: distributedDeviceManager.DeviceBasicInfo, bound: boolean): PeerInfo {
        const rawId: string | undefined = dev.deviceId;
        const id: string = rawId ?? '';
        const rawNet: string | undefined = dev.networkId;
        const net: string = rawNet ?? '';
        const rawName: string | undefined = dev.deviceName;
        const rawNameText: string = rawName ?? '';
        const name: string = rawNameText.length > 0 ? rawNameText : id;
        return { deviceId: id, networkId: net, deviceName: name, bound: bound };
    }
    // ---------------------------------------------------------------------------
    // 发现
    // ---------------------------------------------------------------------------
    startDiscover(): void {
        this.ensureManager();
        const mgr: distributedDeviceManager.DeviceManager | undefined = this.manager;
        if (mgr === undefined) {
            RelayLog.error(TAG, '启动搜索失败：设备管理器不可用');
            return;
        }
        this.beginDiscover(mgr, 0);
    }
    private beginDiscover(mgr: distributedDeviceManager.DeviceManager, retry: number): void {
        if (this.manager !== mgr) {
            return;
        }
        // 清旧发现状态：先停掉上一轮，再摘掉上一轮监听，稍后只注册一次。
        this.resetDiscoverySession(mgr);
        this.discoveredMap.clear();
        this.notifyPeersChanged();
        try {
            mgr.on('discoverSuccess', (data) => {
                if (this.manager !== mgr) {
                    return;
                }
                const dev: distributedDeviceManager.DeviceBasicInfo = data.device;
                if (dev === undefined || dev === null) {
                    return;
                }
                const peer: PeerInfo = this.toPeerInfo(dev, false);
                if (peer.deviceId.length === 0) {
                    return;
                }
                this.discoveredMap.set(peer.deviceId, peer);
                RelayLog.info(TAG, `发现附近设备: ${peer.deviceName} (${peer.deviceId})`);
                this.notifyPeersChanged();
                this.notifyNotice(`发现附近节点：${peer.deviceName}`);
            });
            mgr.on('discoverFailure', (data) => {
                if (this.manager !== mgr) {
                    return;
                }
                this.discovering = false;
                RelayLog.error(TAG, `搜索附近设备失败 reason=${data.reason}`);
                this.notifyNotice('搜索附近设备失败，请确认设备无线网络已开启。');
            });
            const discoverParam: Record<string, Object> = { 'discoverTargetType': DISCOVER_TARGET_DEVICE };
            mgr.startDiscovering(discoverParam);
            this.discovering = true;
            RelayLog.info(TAG, '已启动附近设备搜索');
            this.notifyNotice('正在搜索附近节点...');
        }
        catch (err) {
            this.discovering = false;
            const errObj: Object | undefined = err as Object;
            const msg: string = this.formatError(errObj);
            this.detachDiscoveryListeners(mgr);
            if (retry < MAX_RECOVERY_RETRY && this.isErrorCode(errObj, ERR_CODE_EXPIRED)) {
                RelayLog.warn(TAG, `启动搜索返回 401（会话过期），重建设备管理器后重试一次: ${msg}`);
                const rebuilt: boolean = this.rebuildManager();
                const fresh: distributedDeviceManager.DeviceManager | undefined = this.manager;
                if (rebuilt && fresh !== undefined) {
                    this.beginDiscover(fresh, retry + 1);
                }
                else {
                    RelayLog.error(TAG, '401 重建后仍无法启动搜索');
                    this.notifyNotice('启动搜索失败：分布式设备管理服务不可用。');
                }
                return;
            }
            if (retry < MAX_RECOVERY_RETRY && this.isErrorCode(errObj, ERR_CODE_DISCOVERY_UNAVAILABLE)) {
                RelayLog.warn(TAG, `启动搜索返回 11600104（可能仍在发现中），停止后重试一次: ${msg}`);
                try {
                    mgr.stopDiscovering();
                }
                catch (stopErr) {
                    RelayLog.warn(TAG, `重试前停止搜索告警: ${this.formatError(stopErr as Object)}`);
                }
                this.beginDiscover(mgr, retry + 1);
                return;
            }
            RelayLog.error(TAG, `启动搜索失败: ${msg}`);
            this.notifyNotice(`启动搜索失败：${msg}`);
        }
    }
    private resetDiscoverySession(mgr: distributedDeviceManager.DeviceManager): void {
        if (this.discovering) {
            try {
                mgr.stopDiscovering();
            }
            catch (err) {
                RelayLog.warn(TAG, `停止上一轮搜索告警: ${this.formatError(err as Object)}`);
            }
        }
        this.discovering = false;
        this.detachDiscoveryListeners(mgr);
    }
    /** 停止搜索；保留已发现的列表供界面选择绑定。 */
    stopDiscover(): void {
        const mgr: distributedDeviceManager.DeviceManager | undefined = this.manager;
        if (mgr === undefined) {
            this.discovering = false;
            return;
        }
        if (this.discovering) {
            try {
                mgr.stopDiscovering();
            }
            catch (err) {
                const errObj: Object = err as Object;
                RelayLog.warn(TAG, `停止搜索告警: ${this.formatError(errObj)}`);
                if (this.isErrorCode(errObj, ERR_CODE_EXPIRED)) {
                    this.rebuildManager();
                    return;
                }
            }
        }
        this.discovering = false;
        this.detachDiscoveryListeners(mgr);
        RelayLog.info(TAG, '已停止附近设备搜索');
    }
    // ---------------------------------------------------------------------------
    // 绑定与 peer 列表
    // ---------------------------------------------------------------------------
    async bindPeer(deviceId: string): Promise<void> {
        if (deviceId === undefined || deviceId === null || deviceId.trim().length === 0) {
            RelayLog.warn(TAG, '绑定失败：deviceId 为空');
            throw new Error('绑定失败：deviceId 不能为空');
        }
        this.ensureManager();
        const mgr: distributedDeviceManager.DeviceManager | undefined = this.manager;
        if (mgr === undefined) {
            throw new Error('绑定失败：分布式设备管理器不可用');
        }
        try {
            await this.bindAttempt(mgr, deviceId, 0);
        }
        catch (err) {
            const msg: string = this.formatError(err as Object);
            RelayLog.error(TAG, `绑定节点失败: ${msg}`);
            this.notifyNotice(`绑定节点失败：${msg}`);
            throw new Error(`绑定节点失败：${msg}`);
        }
        this.refreshBoundDevices();
        const peerName: string = this.lookupPeerName(deviceId);
        RelayLog.info(TAG, `已绑定节点: ${peerName} (${deviceId})`);
        this.notifyNotice(`已绑定节点：${peerName}`);
    }
    private async bindAttempt(mgr: distributedDeviceManager.DeviceManager, deviceId: string, retry: number): Promise<void> {
        try {
            await this.bindWithManager(mgr, deviceId);
        }
        catch (err) {
            const errObj: Object | undefined = err as Object;
            if (retry < MAX_RECOVERY_RETRY && this.isErrorCode(errObj, ERR_CODE_EXPIRED)) {
                RelayLog.warn(TAG, `绑定返回 401（会话过期），重建设备管理器后重试一次: ${this.formatError(errObj)}`);
                const rebuilt: boolean = this.rebuildManager();
                const fresh: distributedDeviceManager.DeviceManager | undefined = this.manager;
                if (!rebuilt || fresh === undefined) {
                    throw new Error('401 后重建设备管理器失败');
                }
                await this.bindAttempt(fresh, deviceId, retry + 1);
                return;
            }
            throw new Error(this.formatError(errObj));
        }
    }
    /** SDK 的 bindTarget 是回调式 AsyncCallback，这里包成 Promise；失败时原样带出错误码供 401 判断。 */
    private bindWithManager(mgr: distributedDeviceManager.DeviceManager, deviceId: string): Promise<void> {
        const bindParam: Record<string, Object> = {
            'bindType': BIND_TYPE_PIN,
            'targetPkgName': TARGET_BUNDLE_NAME,
            'appName': TARGET_APP_NAME,
            'appOperation': '发现被困人员后，向协同救援物资机推送位置与物资需求',
            'customDescription': 'DroneRescue 低空智援：跨设备直推被困人员救援卡'
        };
        return new Promise<void>((resolve, reject) => {
            let settled: boolean = false;
            const timer: number = setTimeout(() => {
                if (settled) {
                    return;
                }
                settled = true;
                reject(new Error('绑定超时：请确认对端设备 RoboPi-03 已解锁、在线并允许设备协同'));
            }, BIND_TIMEOUT_MS);
            try {
                mgr.bindTarget(deviceId, bindParam, (err: BusinessError, data: BoundResult) => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    clearTimeout(timer);
                    if (err) {
                        reject(err as Object);
                        return;
                    }
                    const boundId: string = data !== undefined && data !== null && data.deviceId !== undefined
                        ? data.deviceId : deviceId;
                    RelayLog.info(TAG, `绑定回调成功: ${boundId}`);
                    resolve();
                });
            }
            catch (err) {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timer);
                reject(err as Object);
            }
        });
    }
    private lookupPeerName(deviceId: string): string {
        const bound: PeerInfo | undefined = this.boundMap.get(deviceId);
        if (bound !== undefined && bound.deviceName.length > 0) {
            return bound.deviceName;
        }
        const found: PeerInfo | undefined = this.discoveredMap.get(deviceId);
        if (found !== undefined && found.deviceName.length > 0) {
            return found.deviceName;
        }
        return deviceId;
    }
    /**
     * 同步返回当前 peer 快照：已绑定在前，再是仅发现未绑定；按 deviceId 去重排序。
     * 返回全新数组与新对象，外部改动不影响内部状态。
     */
    getPeers(): Array<PeerInfo> {
        const merged: Map<string, PeerInfo> = new Map();
        this.boundMap.forEach((peer: PeerInfo, id: string) => {
            merged.set(id, this.copyPeer(peer, peer.networkId, peer.deviceName, true));
        });
        this.discoveredMap.forEach((peer: PeerInfo, id: string) => {
            const existing: PeerInfo | undefined = merged.get(id);
            if (existing === undefined) {
                merged.set(id, this.copyPeer(peer, peer.networkId, peer.deviceName, false));
                return;
            }
            // 同一 deviceId 已绑定优先；仅当已绑定记录缺 networkId/名称时用发现记录补齐。
            const net: string = existing.networkId.length > 0 ? existing.networkId : peer.networkId;
            const name: string = existing.deviceName.length > 0 && existing.deviceName !== id
                ? existing.deviceName : peer.deviceName;
            merged.set(id, this.copyPeer(existing, net, name, true));
        });
        const result: Array<PeerInfo> = [];
        merged.forEach((peer: PeerInfo) => {
            result.push(this.copyPeer(peer, peer.networkId, peer.deviceName, peer.bound));
        });
        result.sort((a: PeerInfo, b: PeerInfo): number => {
            if (a.bound !== b.bound) {
                return a.bound ? -1 : 1;
            }
            if (a.deviceId < b.deviceId) {
                return -1;
            }
            if (a.deviceId > b.deviceId) {
                return 1;
            }
            return 0;
        });
        return result;
    }
    private copyPeer(peer: PeerInfo, networkId: string, deviceName: string, bound: boolean): PeerInfo {
        return {
            deviceId: peer.deviceId,
            networkId: networkId,
            deviceName: deviceName,
            bound: bound
        };
    }
    // ---------------------------------------------------------------------------
    // 发送与接收救援交接卡
    // ---------------------------------------------------------------------------
    async sendRescueCard(targetNetworkId: string, card: RescueHandoffCard): Promise<boolean> {
        if (targetNetworkId === undefined || targetNetworkId === null || targetNetworkId.trim().length === 0) {
            RelayLog.warn(TAG, '发送救援交接卡失败：targetNetworkId 为空');
            return false;
        }
        if (card === undefined || card === null) {
            RelayLog.warn(TAG, '发送救援交接卡失败：card 为空');
            return false;
        }
        const ctx: common.UIAbilityContext | undefined = this.context;
        if (ctx === undefined) {
            RelayLog.warn(TAG, '发送救援交接卡失败：尚未 init(context)');
            return false;
        }
        try {
            const payload: string = JSON.stringify(card);
            const params: Record<string, Object> = {};
            params[RESCUE_HANDOFF_KEY] = payload;
            const want: Want = {
                deviceId: targetNetworkId,
                bundleName: TARGET_BUNDLE_NAME,
                abilityName: TARGET_ABILITY_NAME,
                parameters: params
            };
            await ctx.startAbility(want);
            RelayLog.info(TAG, `已发送救援交接卡: type=${card.handoffType}, from=${card.fromNodeId}, to=${card.toNodeId}, target=${targetNetworkId}`);
            return true;
        }
        catch (err) {
            RelayLog.error(TAG, `发送救援交接卡失败 target=${targetNetworkId}: ${this.formatError(err as Object)}`);
            return false;
        }
    }
    handleIncomingWant(want: Want): void {
        if (want === undefined || want === null) {
            return;
        }
        const params: Record<string, Object> | undefined = want.parameters;
        if (params === undefined || params === null) {
            return;
        }
        const raw: Object | undefined = params[RESCUE_HANDOFF_KEY];
        if (raw === undefined || raw === null) {
            // 无关 Want：静默返回。
            return;
        }
        if (typeof raw !== 'string') {
            RelayLog.warn(TAG, `忽略救援交接卡载荷：期望 string，实际 ${typeof raw}`);
            return;
        }
        const card: RescueHandoffCard | undefined = this.parseRescueCard(raw as string);
        if (card === undefined) {
            return;
        }
        RelayLog.info(TAG, `收到救援交接卡: type=${card.handoffType}, from=${card.fromNodeId}, to=${card.toNodeId}, zone=${card.zone}, peopleCount=${card.peopleCount}`);
        this.deliverCard(card);
    }
    private deliverCard(card: RescueHandoffCard): void {
        if (this.cardListeners.size === 0) {
            this.pendingCards.push(card);
            RelayLog.info(TAG, `界面尚未注册接收回调，救援交接卡已暂存，待取 ${this.pendingCards.length} 张`);
            return;
        }
        let delivered: number = 0;
        this.cardListeners.forEach((cb: (card: RescueHandoffCard) => void) => {
            try {
                cb(card);
                delivered++;
            }
            catch (err) {
                RelayLog.error(TAG, `救援交接卡回调处理失败: ${this.formatError(err as Object)}`);
            }
        });
        if (delivered === 0) {
            this.pendingCards.push(card);
            RelayLog.warn(TAG, '所有接收回调均抛错，救援交接卡已暂存，待后续订阅时交付');
        }
    }
    /**
     * 注册救援交接卡接收回调（可多个）。
     * 若此前已有暂存卡片（界面晚于 onCreate 注册），注册后立即按 FIFO 交付并清空。
     */
    onRescueCardReceived(cb: (card: RescueHandoffCard) => void): void {
        if (cb === undefined || cb === null) {
            RelayLog.warn(TAG, '忽略空的救援交接卡接收回调');
            return;
        }
        this.cardListeners.add(cb);
        if (this.pendingCards.length === 0) {
            return;
        }
        const queued: Array<RescueHandoffCard> = this.pendingCards;
        this.pendingCards = [];
        RelayLog.info(TAG, `向新注册的接收回调交付暂存救援交接卡 ${queued.length} 张`);
        queued.forEach((card: RescueHandoffCard) => {
            try {
                cb(card);
            }
            catch (err) {
                RelayLog.error(TAG, `交付暂存救援交接卡失败: ${this.formatError(err as Object)}`);
                this.pendingCards.push(card);
            }
        });
    }
    /** 校验并解析交接卡；任何字段类型不符或类型标识不符都忽略，不抛异常。 */
    private parseRescueCard(text: string): RescueHandoffCard | undefined {
        if (text.length === 0) {
            RelayLog.warn(TAG, '忽略空的救援交接卡载荷');
            return undefined;
        }
        let raw: Object | null = null;
        try {
            raw = JSON.parse(text) as Object | null;
        }
        catch (err) {
            RelayLog.warn(TAG, `救援交接卡 JSON 解析失败，已忽略: ${this.formatError(err as Object)}`);
            return undefined;
        }
        if (raw === null || raw === undefined || typeof raw !== 'object') {
            RelayLog.warn(TAG, '救援交接卡载荷不是 JSON 对象，已忽略');
            return undefined;
        }
        const parsed: RescueHandoffCard = raw as RescueHandoffCard;
        if (typeof parsed.handoffType !== 'string') {
            RelayLog.warn(TAG, '忽略载荷：缺少字符串 handoffType');
            return undefined;
        }
        if (parsed.handoffType !== RESCUE_HANDOFF_TYPE) {
            RelayLog.warn(TAG, `忽略非人员救援交接类型的 Want: handoffType=${parsed.handoffType}`);
            return undefined;
        }
        if (typeof parsed.fromNodeId !== 'string' || typeof parsed.toNodeId !== 'string' ||
            typeof parsed.zone !== 'string' || typeof parsed.note !== 'string') {
            RelayLog.warn(TAG, '忽略救援交接卡：节点/区域/备注字段类型不符');
            return undefined;
        }
        if (typeof parsed.peopleCount !== 'number' || !Number.isFinite(parsed.peopleCount) ||
            typeof parsed.timestamp !== 'number' || !Number.isFinite(parsed.timestamp)) {
            RelayLog.warn(TAG, '忽略救援交接卡：人数或时间戳不是有效数字');
            return undefined;
        }
        const pos = parsed.position;
        if (pos === undefined || pos === null || typeof pos !== 'object' ||
            typeof pos.x !== 'number' || typeof pos.y !== 'number' ||
            !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
            RelayLog.warn(TAG, '忽略救援交接卡：position 缺失或坐标不是有效数字');
            return undefined;
        }
        return {
            handoffType: parsed.handoffType,
            fromNodeId: parsed.fromNodeId,
            toNodeId: parsed.toNodeId,
            zone: parsed.zone,
            position: { x: pos.x, y: pos.y },
            peopleCount: parsed.peopleCount,
            note: parsed.note,
            timestamp: parsed.timestamp
        };
    }
    // ---------------------------------------------------------------------------
    // 额外便利订阅与通知（7 个主方法之外，界面可选）
    // ---------------------------------------------------------------------------
    /** 订阅 peer 列表变化；注册时立即用当前快照回调一次。 */
    onPeersChange(cb: (peers: Array<PeerInfo>) => void): void {
        if (cb === undefined || cb === null) {
            return;
        }
        this.peerListeners.add(cb);
        try {
            cb(this.getPeers());
        }
        catch (err) {
            RelayLog.error(TAG, `peer 监听首次回调失败: ${this.formatError(err as Object)}`);
        }
    }
    /** 订阅状态提示文本（供界面展示，不弹 toast、不做弹窗）。 */
    onNotice(cb: (message: string) => void): void {
        if (cb === undefined || cb === null) {
            return;
        }
        this.noticeListeners.add(cb);
    }
    private notifyPeersChanged(): void {
        if (this.peerListeners.size === 0) {
            return;
        }
        this.peerListeners.forEach((cb: (peers: Array<PeerInfo>) => void) => {
            try {
                cb(this.getPeers());
            }
            catch (err) {
                RelayLog.error(TAG, `peer 变化回调失败: ${this.formatError(err as Object)}`);
            }
        });
    }
    private notifyNotice(message: string): void {
        RelayLog.info(TAG, `提示: ${message}`);
        this.noticeListeners.forEach((cb: (message: string) => void) => {
            try {
                cb(message);
            }
            catch (err) {
                RelayLog.error(TAG, `提示回调失败: ${this.formatError(err as Object)}`);
            }
        });
    }
    private isErrorCode(error: Object | undefined, code: number): boolean {
        if (error === undefined || error === null) {
            return false;
        }
        const e: NativeDeviceError = error as NativeDeviceError;
        return e.code === code || e.code === code.toString();
    }
    private formatError(error: Object | undefined): string {
        if (error === undefined || error === null) {
            return '未知系统错误';
        }
        const e: NativeDeviceError = error as NativeDeviceError;
        const detail: string = e.errInfo ?? e.message ?? '未知系统错误';
        if (e.code !== undefined) {
            return `${detail} (code=${e.code})`;
        }
        return detail;
    }
}
