import type common from "@ohos:app.ability.common";
import preferences from "@ohos:data.preferences";
import hilog from "@ohos:hilog";
import { createDefaultConfig } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
import type { NodeConfig, TransportMode } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
const LOG_DOMAIN: number = 0x2026;
const TAG: string = 'ConfigStore';
export class ConfigStore {
    private static readonly STORE_NAME: string = 'dronerescue_cfg';
    private static readonly CONFIG_KEY: string = 'config_json';
    /**
     * 读取并校验已保存的节点配置。
     * 首次启动（无记录 / 空串）、JSON 解析失败、任一字段缺失或类型不对、preferences 本身报错，
     * 一律返回 createDefaultConfig()，不让 App 崩溃。
     */
    async loadConfig(context: common.Context): Promise<NodeConfig> {
        try {
            const pref: preferences.Preferences = await preferences.getPreferences(context, ConfigStore.STORE_NAME);
            const raw: preferences.ValueType = await pref.get(ConfigStore.CONFIG_KEY, '');
            if (typeof raw !== 'string' || raw.trim().length === 0) {
                return createDefaultConfig();
            }
            const parsed: NodeConfig | undefined = this.parseConfig(raw);
            if (parsed === undefined) {
                hilog.warn(LOG_DOMAIN, TAG, '%{public}s', 'config_json 无效（解析失败或字段不合法），回退到默认配置');
                return createDefaultConfig();
            }
            return parsed;
        }
        catch (err) {
            const error: Error = err as Error;
            const detail: string = error !== undefined && error !== null && error.message !== undefined ? error.message : '';
            hilog.error(LOG_DOMAIN, TAG, '%{public}s', 'loadConfig 失败，回退到默认配置：' + detail);
            return createDefaultConfig();
        }
    }
    /**
     * 规整并保存节点配置：serverHost 去首尾空白，transportMode 只留 'http' 或 'ws'，只写契约里的字段。
     * put 之后必须 flush 才真正落盘；这里不吞任何异常，getPreferences / put / flush 失败都会原样抛给调用方，
     * 由界面提示“保存失败”。（put 已写入内存缓存而 flush 失败时无法回滚内存值，重启后仍是旧值。）
     */
    async saveConfig(context: common.Context, config: NodeConfig): Promise<void> {
        const normalized: NodeConfig = this.normalizeForSave(config);
        const pref: preferences.Preferences = await preferences.getPreferences(context, ConfigStore.STORE_NAME);
        await pref.put(ConfigStore.CONFIG_KEY, JSON.stringify(normalized));
        await pref.flush();
    }
    /** 保存前的规整，与 load 的规整口径保持一致，保证存进去什么、读出来就是什么 */
    private normalizeForSave(config: NodeConfig): NodeConfig {
        const mode: TransportMode = config.transportMode === 'http' ? 'http' : 'ws';
        return {
            nodeId: config.nodeId,
            role: config.role,
            displayName: config.displayName,
            deviceName: config.deviceName,
            serverHost: config.serverHost.trim(),
            transportMode: mode
        };
    }
    /**
     * 解析并逐字段校验 JSON 字符串。
     * 约束：五个文本字段必须是 string，transportMode 必须是 string；
     * 任一字段缺失或类型不对返回 undefined；transportMode 只认 'http'，其余一律归为 'ws'；serverHost 去首尾空白。
     * 文本字段不额外做非空或改写，原样保留（只有 serverHost 按契约 trim）。
     */
    private parseConfig(raw: string): NodeConfig | undefined {
        let parsed: Record<string, Object>;
        try {
            parsed = JSON.parse(raw) as Record<string, Object>;
        }
        catch (err) {
            return undefined;
        }
        if (parsed === null || parsed === undefined || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return undefined;
        }
        const nodeId: string | undefined = this.readString(parsed, 'nodeId');
        const role: string | undefined = this.readString(parsed, 'role');
        const displayName: string | undefined = this.readString(parsed, 'displayName');
        const deviceName: string | undefined = this.readString(parsed, 'deviceName');
        const serverHostRaw: string | undefined = this.readString(parsed, 'serverHost');
        const transportRaw: string | undefined = this.readString(parsed, 'transportMode');
        if (nodeId === undefined || role === undefined || displayName === undefined || deviceName === undefined ||
            serverHostRaw === undefined || transportRaw === undefined) {
            return undefined;
        }
        const mode: TransportMode = transportRaw === 'http' ? 'http' : 'ws';
        return {
            nodeId: nodeId,
            role: role,
            displayName: displayName,
            deviceName: deviceName,
            serverHost: serverHostRaw.trim(),
            transportMode: mode
        };
    }
    /** 仅当键存在且值为 string 时返回该字符串，否则返回 undefined（number/boolean/对象/数组/缺失均视为类型不对） */
    private readString(record: Record<string, Object>, key: string): string | undefined {
        const value: Object = record[key];
        if (typeof value === 'string') {
            return value;
        }
        return undefined;
    }
}
/** 便利单例：整个 App 共用一份，无状态，可放心复用 */
export const configStore: ConfigStore = new ConfigStore();
