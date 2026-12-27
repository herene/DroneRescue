/**
 * DroneRescue v0.2.0 —— 机体平台与任务舱能力目录（纯数据 + 纯函数，无 @kit.* / 无网络 / 无副作用）。
 *
 * 口径来源：
 *  - 《固定翼04-05-能力定义.md》（v0.1 建议稿）：FW-BASE-01~06、FW-04-01~04、FW-05-01~04。
 *  - 《AI三机能力与接口规划-v1.md》：01–03 的角色职责与 AI 适用边界（只有 01–03 加载本地模型）。
 *
 * 三条诚实边界（改文案前先读）：
 *  1. 这里只是终端展示用的能力定义目录，不是真实硬件/飞控/传感器已接入的证明。
 *  2. “固定翼”是仿真平台设定：本终端只做纯逻辑与轨迹图形仿真，不接真实飞控、雷达或惯导。
 *  3. 不写任何航时、速度、转弯半径、链路距离、导航精度等未经标定的量化指标。
 *
 * 成熟度状态的含义：
 *  - simulated         模拟可用：终端的纯逻辑/界面确实能演示这一项（且只是仿真）。
 *  - interface_reserved 接口预留：终端登记了能力位与权限边界，但真实载荷/数据通路尚未接入或实现。
 *  - unverified        待实测/待验证：原件里的平台设定或待标定能力，目前没有终端行为或实测证据支撑。
 */
/** 机体种类：旋翼（01–03）或固定翼（04–05） */
export type AirframeKind = 'rotary_wing' | 'fixed_wing';
/** 能力成熟度标记（显示文案见 capabilityStatusLabel） */
export type CapabilityStatus = 'simulated' | 'interface_reserved' | 'unverified';
/** 运动/任务剖面形态：旋翼、固定翼盘旋、固定翼巡航 */
export type MotionPattern = 'rotor' | 'orbit' | 'cruise';
/** 能力目录里的一条能力；id 在原件的编号基础上仅对旋翼条目做了显式编号（原件未给旋翼编号） */
export interface CapabilityItem {
    /** 能力编号：固定翼条目严格照原件 FW-BASE-xx / FW-04-xx / FW-05-xx；旋翼条目为本目录自拟的 RW- 编号 */
    id: string;
    /** 中文能力名（固定翼条目照原件） */
    title: string;
    /** 一句话定义/输入输出概述，不含量化承诺 */
    summary: string;
    /** 成熟度：模拟可用 / 接口预留 / 待实测或待验证 */
    status: CapabilityStatus;
    /** 原件限定、短板、权限或“为什么是当前状态”的说明，UI 可作小字或详情展示 */
    ownerNote?: string;
}
/** 一台终端按其 role 得到的能力档案 */
export interface AirframeProfile {
    /** 节点编号，例如 drone_04 */
    nodeId: string;
    /** 角色配置字符串：search / scout / transport / relay / coordinate */
    role: string;
    /** 机体种类：01–03 为旋翼，04/05 为同一固定翼平台 */
    airframeKind: AirframeKind;
    /** 机型标签：“旋翼”或“固定翼” */
    airframeLabel: string;
    /** 运动剖面：01–03 rotor；04 orbit（盘旋）；05 cruise（巡航） */
    motionPattern: MotionPattern;
    /** 是否允许加载本地模型运行时：只有 01–03 为 true，04/05 恒为 false */
    aiRuntimeEligible: boolean;
    /** 基础平台能力：04/05 共用同一份固定翼基础清单，01–03 共用同一份旋翼基础清单 */
    baseCapabilities: Array<CapabilityItem>;
    /** 任务舱/角色能力：04 与 05 不同舱；01–03 各自角色能力 */
    missionCapabilities: Array<CapabilityItem>;
    /** 职责与权限边界（最终任务权威、不能做什么、由谁补位） */
    authorityNote: string;
}
/** 把成熟度枚举转成界面可直接显示的中文标签，不夸大成熟度 */
export function capabilityStatusLabel(status: CapabilityStatus): string {
    if (status === 'simulated') {
        return '模拟可用';
    }
    if (status === 'interface_reserved') {
        return '接口预留';
    }
    if (status === 'unverified') {
        return '待实测/待验证';
    }
    return '待确认';
}
/** 机体种类中文标签 */
export function airframeKindLabel(kind: AirframeKind): string {
    return kind === 'fixed_wing' ? '固定翼' : '旋翼';
}
// ------------------------------------------------------------------
// 旋翼平台（01–03 共用基础；RW- 编号为本目录自拟，原件未给旋翼正式编号）
// ------------------------------------------------------------------
/** 旋翼基础平台能力：01/02/03 共用同一套小型多旋翼平台 */
export const ROTARY_BASE_CAPABILITIES: Array<CapabilityItem> = [
    {
        id: 'RW-BASE-01',
        title: '垂直起降与悬停机动',
        summary: '小型多旋翼可垂直起降、悬停、低速飞行和小半径机动，承担贴近与末端执行。',
        status: 'simulated',
        ownerNote: '终端沿用 v0.1 简化运动仿真：由基地出发沿直线接近目标点并停留。只是逻辑演示，不是真实飞控。'
    },
    {
        id: 'RW-BASE-02',
        title: '贴近与局部精细感知',
        summary: '旋翼组负责贴近、悬停、局部精细感知和末端执行，补固定翼“看远但不能贴近”的短板。',
        status: 'interface_reserved',
        ownerNote: '真实摄像头、热成像、激光测风等机载传感器均未接入终端；本项只标平台分工，不代表已有真实感知能力。'
    },
    {
        id: 'RW-BASE-03',
        title: '同一 HAP 与统一协议',
        summary: '01–03 运行同一 OpenHarmony 应用与现有公共协议，仅靠角色配置区分职责。',
        status: 'simulated',
        ownerNote: 'v0.1 终端工程与既有协议已在用；v0.2.0 新增能力目录不修改协议消息类型与字段。'
    },
    {
        id: 'RW-BASE-04',
        title: '任务遥测与事件上报',
        summary: '由既有定时器推进进度、位置和电量，周期上报 status 心跳，并在规则阈值处上报角色事件。',
        status: 'simulated',
        ownerNote: '进度每步 +10%、电量每步 −1、完成即停等均为 v0.1 既有确定性仿真参数，本轮未改。'
    }
];
/** UAV-01 人员搜索机角色能力 */
export const SEARCH_CAPABILITIES: Array<CapabilityItem> = [
    {
        id: 'RW-01-01',
        title: 'A 区人员搜索与发现上报',
        summary: '执行 A 区人员搜索，按进度推进；规则阈值到达时上报人员发现事件 person_found。',
        status: 'simulated',
        ownerNote: '终端既有确定性规则：进度到 60% 产生 person_found 仿真固定值（A 区 (30,45)、1 人）；不等待模型，也不由模型改写。'
    },
    {
        id: 'RW-01-02',
        title: '人员候选复核与研判建议',
        summary: '对人员候选证据做多帧、区域内、人数一致性复核，给出确认、疑似、误报或继续搜索的建议和中文依据。',
        status: 'interface_reserved',
        ownerNote: '按《AI三机能力与接口规划》第 3 节规划。真实视觉检测器未接入、本地模型未接入 HAP；当前只预留研判接口与规则兜底，不代表真实识人，也不表示本地模型在运行。'
    },
    {
        id: 'RW-01-03',
        title: '救援交接摘要',
        summary: '把已确认的人员位置、人数和疑似需求整理成交给 UAV-03 的救援交接信息。',
        status: 'interface_reserved',
        ownerNote: '现有跨设备救援卡与 rescue_handoff 字段保持原样；研判生成的交接文字只是建议，实际投送仍由 PC 与 03 的规则核对。'
    }
];
/** UAV-02 火情侦察机角色能力 */
export const SCOUT_CAPABILITIES: Array<CapabilityItem> = [
    {
        id: 'RW-02-01',
        title: 'C 区火情侦察与告警上报',
        summary: '执行 C 区火情侦察，按进度推进；规则阈值到达时上报火情事件 fire_detected。',
        status: 'simulated',
        ownerNote: '终端既有确定性规则：进度到 50% 产生 fire_detected 仿真固定值（C 区 (75,68)、严重度 high、危险半径 14）；最终值不由模型生成。'
    },
    {
        id: 'RW-02-02',
        title: '烟热证据研判建议',
        summary: '综合烟评分、火点评分、热区增长与连续帧，给出严重度、趋势、建议半径和依据；高危证据不得被降级或取消。',
        status: 'interface_reserved',
        ownerNote: '按规划第 4 节。真实烟火检测器未接入、本地模型未接入 HAP；当前只预留研判接口，告警发不发、半径取多少仍由确定性规则决定。'
    },
    {
        id: 'RW-02-03',
        title: '近地局部测风',
        summary: '作为旋翼近距节点，为 03 投送点等局部位置提供近地风测参考。',
        status: 'unverified',
        ownerNote: '原件把 UAV-02（激光测风）列为落点近地风的主要来源；终端目前没有真实测风载荷或风场数据，待实测。固定翼的清洁大气参考不能替代本项。'
    }
];
/** UAV-03 物资运输机角色能力 */
export const TRANSPORT_CAPABILITIES: Array<CapabilityItem> = [
    {
        id: 'RW-03-01',
        title: '物资投送模拟与结果上报',
        summary: '执行物资投送任务，按进度模拟投送过程，进度到 100% 上报 task_result(completed)。',
        status: 'simulated',
        ownerNote: 'v0.1 既有仿真：投送由进度与规则事件表达，不是真实投放机构动作；result 字段由模拟器规则确定。'
    },
    {
        id: 'RW-03-02',
        title: '末端悬停与精确投送执行',
        summary: '悬停在投送点上方完成末端精确投放与落点确认，是固定翼无法承担的末端动作。',
        status: 'interface_reserved',
        ownerNote: '真实投送机构与飞控未接入；终端只在旋翼仿真动作和进度里体现末端投送，不表示已完成真实投放。'
    },
    {
        id: 'RW-03-03',
        title: '机载物资核查与投送建议',
        summary: '按库存白名单、电量、载重、危险区、重复投送等硬约束逐项核对，给出可投送、待确认或拒绝的建议。',
        status: 'interface_reserved',
        ownerNote: '按规划第 5 节：模型只组织建议文字，硬约束不通过不得投送。终端既有协议库存未扩展；研判用的仿真库存只属于本机 AI 模块，不改变真实协议库存。'
    }
];
// ------------------------------------------------------------------
// 固定翼共享基础平台（04/05 同一份数据语义；FW 编号严格照原件）
// ------------------------------------------------------------------
/**
 * 固定翼基础能力 FW-BASE-01 ~ FW-BASE-06：04/05 共用同一固定翼基础平台。
 * 这些是平台共性，不是任一角色独有；高精度导航不在其中（它是 05 的任务载荷）。
 */
export const FIXED_WING_BASE: Array<CapabilityItem> = [
    {
        id: 'FW-BASE-01',
        title: '长航时巡航',
        summary: '以固定翼巡航方式在任务空域长时间滞空，比旋翼更适合持续覆盖、长时间中继和指挥值班。',
        status: 'simulated',
        ownerNote: '终端只用可重复的仿真盘旋/巡航轨迹表达值班，轨迹常量是归一化地图上的绘图参数；航时、巡航速度、转弯半径均未标定，不代表真实飞行性能。'
    },
    {
        id: 'FW-BASE-02',
        title: '较大载荷/供电',
        summary: '较大机体带来更大的载荷舱、供电和散热余量，能承载中继、指挥融合、高精度导航等任务舱。',
        status: 'unverified',
        ownerNote: '原件同时提示载荷增加会影响续航、需权衡。终端不模拟载重、供电或散热余量，也不给出任何未标定的量化数值；待实测。'
    },
    {
        id: 'FW-BASE-03',
        title: '清洁大气测量',
        summary: '无旋翼下洗；可通过空速、静压、静温加导航估计环境大气与风场趋势，提供任务高度层/区域的气象参考。',
        status: 'unverified',
        ownerNote: '不等于 3D 激光测风，不能替代 03 投送点的近地局部风测（仍需 02 的激光测风或其他近距测点）。终端没有大气/风场数据源，仅作平台能力定义，待实测。'
    },
    {
        id: 'FW-BASE-04',
        title: '宽域链路',
        summary: '较大供电与天线安装条件支持更远、更稳定的平台自身通信，可做广域中继、远程回传和指挥链路。',
        status: 'unverified',
        ownerNote: '这是 04/05 共同的平台基础通信能力；04 的任务级中继转发是另一项载荷能力（FW-04-01）。轨道位置变化、地形遮挡仍有盲区；终端不模拟链路距离、吞吐或抗干扰指标，待实测。'
    },
    {
        id: 'FW-BASE-05',
        title: '通用导航与稳定平台',
        summary: '04/05 基础配置均提供通用 GNSS/INS、固定翼飞控与较好的姿态稳定性，适合远距传感器与长期值班。',
        status: 'unverified',
        ownerNote: '高精度导航当前属于 05 的任务载荷（FW-05-03），不是固定翼基础。当前无真实固定翼飞控、GNSS 或惯导接入，终端里的位置是仿真坐标，待实测。'
    },
    {
        id: 'FW-BASE-06',
        title: '同一 HAP / 同一协议',
        summary: '04/05 运行同一 OpenHarmony 应用与协议，通过角色配置切换任务舱，降低维护、部署和升级成本。',
        status: 'simulated',
        ownerNote: '终端以同一工程按 role 识别 04（relay）/05（coordinate）并加载各自能力目录；角色载荷由 UI/配置识别，不能混用。只做纯逻辑与仿真验证，未做实机。'
    }
];
/** UAV-04 通信中继机任务舱能力 FW-04-01 ~ FW-04-04（通信中继/轻量测距舱） */
export const RELAY_CAPABILITIES: Array<CapabilityItem> = [
    {
        id: 'FW-04-01',
        title: '广域中继转发',
        summary: '接收并转发 PC、编队、终端之间的控制与业务数据，延长通信距离；输出转发数据与链路质量。',
        status: 'interface_reserved',
        ownerNote: '04 的角色任务载荷能力定义。终端只登记能力与权限边界，不接真实中继载荷、不实现转发数据通路，当前不宣称已有真实中继负载。'
    },
    {
        id: 'FW-04-02',
        title: '链路扩展与多链路管理',
        summary: '利用广域链路为远端节点提供回传，监测链路质量与可用性；输出链路状态、告警和可选路由建议。',
        status: 'interface_reserved',
        ownerNote: '输入为节点在线状态、SNR/时延/链路质量。终端未接入真实链路质量数据，只预留能力位；现有终端到 PC 的连接不等于本项已实现，输出也仅为建议。'
    },
    {
        id: 'FW-04-03',
        title: '轻量测距',
        summary: '对已知合作节点做轻量测距与相对位置辅助；输出相对距离、质量/利用率。',
        status: 'interface_reserved',
        ownerNote: '输入限合作节点身份与参考位置。是轻量测距，不等于全功能雷达，不宣称真实毫米波雷达硬件；终端无实测数据。'
    },
    {
        id: 'FW-04-04',
        title: '轻量边缘缓存/协议转换（建议）',
        summary: '链路中断时缓存少量必要状态，做协议适配和重发；输出缓存状态与可选补偿。',
        status: 'unverified',
        ownerNote: '原件列为后续扩展建议：V2 当前 PPT 未单独列为正式能力，不把它写成本次已实现能力。终端未实现缓存或协议转换，也无实测数据。'
    }
];
/** UAV-05 指挥机任务舱能力 FW-05-01 ~ FW-05-04（融合指挥/高精度导航舱） */
export const COORDINATE_CAPABILITIES: Array<CapabilityItem> = [
    {
        id: 'FW-05-01',
        title: '多源信息融合',
        summary: '汇总风场、视频/目标、雷达航迹、导航状态等，生成区域态势与置信度、事件摘要。',
        status: 'interface_reserved',
        ownerNote: '输入为 01/02/03/04 的共享样本与 PC 任务信息。终端只预留机载融合展示位，未实现真实多源融合；仅靠 05 高空视角无法确认烟尘/树冠下目标，不接真实火控、飞控或武器系统。'
    },
    {
        id: 'FW-05-02',
        title: '任务协调与指挥建议',
        summary: '根据当前态势做局部任务协调、阶段总结和指挥建议；输出协调建议与救援摘要。',
        status: 'interface_reserved',
        ownerNote: '05 只做空中协调与建议，不派单、不直接向 03 下发投送。任务下发、轮次控制、复位与安全护栏仍在 PC；终端未实现自动调度。'
    },
    {
        id: 'FW-05-03',
        title: '高精度导航载荷（当前角色载荷）',
        summary: '为编队提供高精度位置、速度、姿态参考；输出导航基准及质量/协方差状态。',
        status: 'unverified',
        ownerNote: '这是 05 当前的任务载荷，不是固定翼基础配置，04 当前不具备。终端没有真实 GNSS/INS 或高精度导航数据；精度、更新率等指标原件明确留待实测，不编造。'
    },
    {
        id: 'FW-05-04',
        title: '机载指挥显示/决策支持',
        summary: '在 05 的竖屏或机载界面汇总五机态势，借助 PC 推送的 fleet_summary 与融合结果辅助空中指挥；输出态势卡片、告警与摘要。',
        status: 'interface_reserved',
        ownerNote: '终端只预留机载指挥展示位并沿用本机遥测/汇总显示，未实现完整五机融合态势与决策支持；显示内容不改变 PC 的最终任务权威。'
    }
];
// ------------------------------------------------------------------
// 五个角色的能力档案
// ------------------------------------------------------------------
const SEARCH_AUTHORITY: string = 'UAV-01 是旋翼人员搜索机：执行 A 区搜索并为 01/02 近距确认提供人员候选画面。研判只是建议，规则与 PC 决定是否上报及派单；本地模型仅用于 01–03，且不直接控制飞控或改写事件。';
const SCOUT_AUTHORITY: string = 'UAV-02 是旋翼火情侦察机：执行 C 区侦察，并为落点提供近地局部测风与局部复核。高危证据不得被模型降级，火情是否上报与危险半径由确定性规则决定；最终任务权威在 PC。';
const TRANSPORT_AUTHORITY: string = 'UAV-03 是旋翼物资运输机：只按 PC 的 deliver 指令执行末端投送，硬约束（电池、载重、坐标、危险区、重复投送、来源冲突）不通过时任何建议都无效；最终任务权威在 PC。';
const RELAY_AUTHORITY: string = 'UAV-04 是固定翼通信中继机（通信骨干），只承担广域中继、链路扩展与轻量测距支撑：不是现场指挥权威，任务派发仍归 PC；不产生完整态势结论，不悬停、不做末端投送，近地局部风测与补盲需 01/02/03 协同。本角色不加载本地模型。';
const COORDINATE_AUTHORITY: string = 'UAV-05 是固定翼指挥机（空中指挥/融合与显示节点），只汇总态势、给出协调建议和机载展示：不替代 PC，不接管派单、轮次、复位或安全护栏，也不直接向 03 下发送；不悬停、不贴近、不做末端投送，局部确认与局部风测需 01/02/03 提供，高精度导航是 05 的任务载荷而非固定翼基础。本角色不加载本地模型。';
/**
 * 五套能力档案的只读主数据。调用方请通过 getAirframeProfile(role) 获取独立副本，不要直接修改这里的数组。
 * 04/05 的 baseCapabilities 引用同一份 FIXED_WING_BASE，保证“同型基础配置相同”。
 */
export const AIRFRAME_PROFILES: Array<AirframeProfile> = [
    {
        nodeId: 'drone_01',
        role: 'search',
        airframeKind: 'rotary_wing',
        airframeLabel: '旋翼',
        motionPattern: 'rotor',
        aiRuntimeEligible: true,
        baseCapabilities: ROTARY_BASE_CAPABILITIES,
        missionCapabilities: SEARCH_CAPABILITIES,
        authorityNote: SEARCH_AUTHORITY
    },
    {
        nodeId: 'drone_02',
        role: 'scout',
        airframeKind: 'rotary_wing',
        airframeLabel: '旋翼',
        motionPattern: 'rotor',
        aiRuntimeEligible: true,
        baseCapabilities: ROTARY_BASE_CAPABILITIES,
        missionCapabilities: SCOUT_CAPABILITIES,
        authorityNote: SCOUT_AUTHORITY
    },
    {
        nodeId: 'drone_03',
        role: 'transport',
        airframeKind: 'rotary_wing',
        airframeLabel: '旋翼',
        motionPattern: 'rotor',
        aiRuntimeEligible: true,
        baseCapabilities: ROTARY_BASE_CAPABILITIES,
        missionCapabilities: TRANSPORT_CAPABILITIES,
        authorityNote: TRANSPORT_AUTHORITY
    },
    {
        nodeId: 'drone_04',
        role: 'relay',
        airframeKind: 'fixed_wing',
        airframeLabel: '固定翼',
        motionPattern: 'orbit',
        aiRuntimeEligible: false,
        baseCapabilities: FIXED_WING_BASE,
        missionCapabilities: RELAY_CAPABILITIES,
        authorityNote: RELAY_AUTHORITY
    },
    {
        nodeId: 'drone_05',
        role: 'coordinate',
        airframeKind: 'fixed_wing',
        airframeLabel: '固定翼',
        motionPattern: 'cruise',
        aiRuntimeEligible: false,
        baseCapabilities: FIXED_WING_BASE,
        missionCapabilities: COORDINATE_CAPABILITIES,
        authorityNote: COORDINATE_AUTHORITY
    }
];
/** 复制一条能力，返回与入参互不影响的新对象 */
export function cloneCapability(item: CapabilityItem): CapabilityItem {
    const copy: CapabilityItem = {
        id: item.id,
        title: item.title,
        summary: item.summary,
        status: item.status
    };
    if (item.ownerNote !== undefined) {
        copy.ownerNote = item.ownerNote;
    }
    return copy;
}
function cloneCapabilityList(list: Array<CapabilityItem>): Array<CapabilityItem> {
    const next: Array<CapabilityItem> = [];
    for (let i = 0; i < list.length; i++) {
        next.push(cloneCapability(list[i]));
    }
    return next;
}
/** 复制一份能力档案（深拷贝数组与条目），界面可安全持有，不会因修改副本污染主数据 */
export function cloneAirframeProfile(profile: AirframeProfile): AirframeProfile {
    return {
        nodeId: profile.nodeId,
        role: profile.role,
        airframeKind: profile.airframeKind,
        airframeLabel: profile.airframeLabel,
        motionPattern: profile.motionPattern,
        aiRuntimeEligible: profile.aiRuntimeEligible,
        baseCapabilities: cloneCapabilityList(profile.baseCapabilities),
        missionCapabilities: cloneCapabilityList(profile.missionCapabilities),
        authorityNote: profile.authorityNote
    };
}
/**
 * 按角色配置取能力档案。每次返回全新的深拷贝，调用方可以安全修改。
 * 只认五个既有 role 字符串：search/scout/transport 为旋翼，relay/coordinate 为同一固定翼平台的两个任务舱。
 * 未知 role 不抛异常：按旋翼基础平台兜底，不加载本地模型、不给任何任务舱能力，提示检查配置。
 */
export function getAirframeProfile(role: string): AirframeProfile {
    for (let i = 0; i < AIRFRAME_PROFILES.length; i++) {
        if (AIRFRAME_PROFILES[i].role === role) {
            return cloneAirframeProfile(AIRFRAME_PROFILES[i]);
        }
    }
    return {
        nodeId: '',
        role: role,
        airframeKind: 'rotary_wing',
        airframeLabel: '旋翼',
        motionPattern: 'rotor',
        aiRuntimeEligible: false,
        baseCapabilities: cloneCapabilityList(ROTARY_BASE_CAPABILITIES),
        missionCapabilities: [],
        authorityNote: '未识别的角色配置：按旋翼基础平台兜底，仅列出旋翼共性能力；不加载本地模型、不赋予任何任务舱能力，也不会改变既有任务动作，请检查 role 配置。'
    };
}
