/**
 * DroneRescue v0.2.0 —— 固定翼 04/05 纯逻辑飞行剖面仿真 + 01–03 旋翼运动描述透传。
 *
 * 这个文件不依赖 @kit.*、不引用 Protocol/DroneState/网络/定时器：纯函数、无副作用、可离线重复。
 *
 * 诚实边界：
 *  - 这里不是飞控、不是气动模型、不是真实航迹。所有坐标都是 0–100 归一化地图坐标系里的“仿真图形参数”，
 *    只用于让 04/05 在终端上表现为盘旋/巡航而不是直线后定点悬停；不代表真实速度、转弯半径、航时或定位精度。
 *  - 04/05 空闲时停在传入的位置（通常是基地），不虚构起飞；只有 executing/completed/returning 才返回轨道采样点。
 *  - 01–03 始终按旋翼处理：原样返回传入的位置与 v0.1 状态标签，不改写任何原有动作。
 *
 * 给 m4 集成者的用法：
 *   import { describeFlight, FlightMotionView } from '../model/airframe/FixedWingMotion';
 *   const view = describeFlight(role, status, progress, position, targetPosition, startPosition);
 *   仅当 role 为 'relay' 或 'coordinate' 且 view.orbitSimulated === true 时，才把 view.position 当作仿真轨道位置写入 state.position。
 *   idle 时 view.position 就是传入的（已夹到 0–100 的）原位，不需要覆盖。
 */
/** 归一化地图坐标点，与公共协议 Point2D 同构 */
export interface PointLike {
    x: number;
    y: number;
}
/**
 * 飞行阶段。
 *  - 旋翼（01–03）：rotor_standby / rotor_flying / rotor_completed / rotor_returning，仅描述 v0.1 原状态，不参与固定翼轨道。
 *  - 固定翼（04/05）：parked（地面待命，未起飞）、orbit_relay（04 仿真盘旋执行中）、
 *    cruise_coordinate（05 仿真巡航执行中）、hold_relay（04 盘旋值守）、hold_coordinate（05 巡航汇总）、
 *    returning（仿真返航段）。
 *  - outbound：为对齐契约字面量保留；本模型的 executing 从第一个进度点起就直接采样盘旋/巡航回路，
 *    不单独产生出航阶段，运行时不会返回该值。
 */
export type FlightPhase = 'rotor_standby' | 'rotor_flying' | 'rotor_completed' | 'rotor_returning' | 'parked' | 'outbound' | 'orbit_relay' | 'cruise_coordinate' | 'hold_relay' | 'hold_coordinate' | 'returning';
/** 某个角色/状态/进度下，界面和任务模拟器需要的运动视图（纯数据） */
export interface FlightMotionView {
    /** 机体种类：01–03 恒为 rotary_wing；04/05 恒为 fixed_wing */
    airframeKind: 'rotary_wing' | 'fixed_wing';
    /** 机型标签：旋翼 / 固定翼 */
    airframeLabel: string;
    /** 运动形态：01–03 rotor；04 orbit；05 cruise */
    motionPattern: 'rotor' | 'orbit' | 'cruise';
    /** 飞行阶段（见 FlightPhase 注释） */
    phase: FlightPhase;
    /** 给用户看的运动/状态主标签，例如 地面待命 / 仿真盘旋中 / 仿真巡航中 / 盘旋值守 / 巡航汇总 */
    flightLabel: string;
    /** 给用户看的航迹说明（点明是仿真采样点，不是真实飞行航迹） */
    trackLabel: string;
    /** 位置：旋翼为原位置透传；固定翼 idle 为传入的原位（夹到 0–100）；固定翼其余状态为仿真航迹采样点（0–100） */
    position: PointLike;
    /** true 当且仅当 position 是本模块算出的固定翼仿真航迹采样点（04/05 的 executing/completed/returning）；其余为 false */
    orbitSimulated: boolean;
}
// ------------------------------------------------------------------
// 仿真图形常量（归一化地图坐标 0–100 的“绘图单位”，不是米/公里/节等真实飞行单位，也不是真实性能指标）
// ------------------------------------------------------------------
/** 仿真基地/默认回收锚点 (12,82)，与 v0.1 基地坐标一致；本文件独立声明，避免跨模块耦合 */
export const SIM_RECOVERY_BASE_X: number = 12;
export const SIM_RECOVERY_BASE_Y: number = 82;
/** 04 通信中继机：以任务目标点为中心的椭圆盘旋轨道（半长轴/半短轴，绘图单位） */
export const RELAY_ORBIT_RADIUS_X: number = 10;
export const RELAY_ORBIT_RADIUS_Y: number = 7;
/** 04 从进度 0 到 100 完成的仿真盘旋圈数（一圈即回到相位起点，可重复的闭合轨道） */
export const RELAY_ORBIT_LAPS: number = 1;
/** 05 指挥机：绕任务目标点附近空域的“跑道形”巡航回路（两段直边 + 两个半圆弯），单位同上是绘图单位 */
export const COORD_CRUISE_CORNER_RADIUS: number = 7;
export const COORD_CRUISE_STRAIGHT_HALF: number = 9;
/** 05 从进度 0 到 100 完成的仿真巡航圈数（一圈闭合回到起点） */
export const COORD_CRUISE_LAPS: number = 1;
/** 返航段仿真弧线：控制点相对中点的最大法向偏移量与距离比例（纯图形参数） */
export const RETURN_ARC_MAX_BULGE: number = 10;
export const RETURN_ARC_BULGE_RATIO: number = 0.2;
/** 仿真口径提示，可直接显示在能力/遥测卡上 */
export const SIMULATION_TRACK_NOTE: string = '固定翼轨迹为归一化地图上的纯逻辑图形仿真，仅表达盘旋/巡航形态；不是真实飞控、导航或性能数据。';
/** 04/05 默认任务目标点仅作为调用方传入非法目标值时的兜底，分别取 v0.1 本地计划的 B 区中继点与协调巡航目标 */
const DEFAULT_RELAY_TARGET_X: number = 58;
const DEFAULT_RELAY_TARGET_Y: number = 25;
const DEFAULT_COORD_TARGET_X: number = 22;
const DEFAULT_COORD_TARGET_Y: number = 76;
function round1(value: number): number {
    const rounded: number = Math.round(value * 10) / 10;
    return rounded === 0 ? 0 : rounded;
}
function clampNumber(value: number, min: number, max: number): number {
    if (value < min) {
        return min;
    }
    if (value > max) {
        return max;
    }
    return value;
}
function clampToMap(value: number): number {
    return clampNumber(value, 0, 100);
}
/** 进度规整：非有限数按 0，其余夹到 [0,100]（100 为满进度，不改变步进节奏） */
function normalizeProgress(progress: number): number {
    if (typeof progress !== 'number' || !Number.isFinite(progress)) {
        return 0;
    }
    return clampNumber(progress, 0, 100);
}
/** 取有限且落在 0–100 的坐标；缺失/非有限分量用 fallback，越界值夹回地图内，不修改入参 */
function sanitizePoint(point: PointLike | undefined, fallback: PointLike): PointLike {
    if (point === undefined || point === null) {
        return { x: fallback.x, y: fallback.y };
    }
    const rawX: number = point.x;
    const rawY: number = point.y;
    const safeX: number = typeof rawX === 'number' && Number.isFinite(rawX) ? rawX : fallback.x;
    const safeY: number = typeof rawY === 'number' && Number.isFinite(rawY) ? rawY : fallback.y;
    return { x: clampToMap(safeX), y: clampToMap(safeY) };
}
function recoveryFallback(): PointLike {
    return { x: SIM_RECOVERY_BASE_X, y: SIM_RECOVERY_BASE_Y };
}
function relayTargetFallback(): PointLike {
    return { x: DEFAULT_RELAY_TARGET_X, y: DEFAULT_RELAY_TARGET_Y };
}
function coordTargetFallback(): PointLike {
    return { x: DEFAULT_COORD_TARGET_X, y: DEFAULT_COORD_TARGET_Y };
}
/** 01–03 旋翼：原样透传位置与 v0.1 状态标签，orbitSimulated 恒为 false */
function buildRotorView(status: string, position: PointLike): FlightMotionView {
    let phase: FlightPhase = 'rotor_standby';
    let flightLabel: string = '待命';
    if (status === 'executing') {
        phase = 'rotor_flying';
        flightLabel = '执行中';
    }
    else if (status === 'completed') {
        phase = 'rotor_completed';
        flightLabel = '已完成';
    }
    else if (status === 'returning') {
        phase = 'rotor_returning';
        flightLabel = '返航中';
    }
    let pos: PointLike = recoveryFallback();
    if (position !== undefined && position !== null) {
        pos = { x: position.x, y: position.y };
    }
    return {
        airframeKind: 'rotary_wing',
        airframeLabel: '旋翼',
        motionPattern: 'rotor',
        phase: phase,
        flightLabel: flightLabel,
        trackLabel: '旋翼航迹 · 沿用原位置与动作名（不改写）',
        position: pos,
        orbitSimulated: false
    };
}
// ------------------------------------------------------------------
// 04 椭圆盘旋轨迹
// ------------------------------------------------------------------
/**
 * 04 在执行/完成时按进度采样椭圆盘旋轨道。
 * 轨道中心取任务目标点并夹到安全区，保证整条椭圆都在 [0,100] 内；startPosition 只用来对齐初始相位
 * （取“轨道中心指向起飞点”的方向为进度 0 的起始角），不改变中心与半轴。
 */
function sampleRelayOrbit(progress: number, targetPosition: PointLike | undefined, startPosition: PointLike | undefined): PointLike {
    const target: PointLike = sanitizePoint(targetPosition, relayTargetFallback());
    const anchor: PointLike = sanitizePoint(startPosition, recoveryFallback());
    const radiusX: number = RELAY_ORBIT_RADIUS_X;
    const radiusY: number = RELAY_ORBIT_RADIUS_Y;
    const centerX: number = clampNumber(target.x, radiusX, 100 - radiusX);
    const centerY: number = clampNumber(target.y, radiusY, 100 - radiusY);
    const startAngle: number = Math.atan2(anchor.y - centerY, anchor.x - centerX);
    const theta: number = startAngle + 2 * Math.PI * RELAY_ORBIT_LAPS * (progress / 100);
    const x: number = centerX + radiusX * Math.cos(theta);
    const y: number = centerY + radiusY * Math.sin(theta);
    return { x: clampToMap(round1(x)), y: clampToMap(round1(y)) };
}
// ------------------------------------------------------------------
// 05 跑道形巡航回路
// ------------------------------------------------------------------
/** 05 跑道形回路一圈的仿真弧长（绘图单位）：两条直边各 2L，两个半圆合计 2πR */
export const COORD_CRUISE_PERIMETER: number = 4 * COORD_CRUISE_STRAIGHT_HALF +
    2 * Math.PI * COORD_CRUISE_CORNER_RADIUS;
function positiveMod(value: number, modulus: number): number {
    let result: number = value % modulus;
    if (result < 0) {
        result += modulus;
    }
    return result;
}
/**
 * 跑道形回路按弧长 s 采样相对中心的局部坐标（绘图单位）。
 * 起点在左下直边端点 (-L, +R)，先沿下直边向右，再绕右半圆到上直边，向左，再绕左半圆回到底边，形成闭合回路。
 * 局部 x 范围 [-(L+R), +(L+R)]，局部 y 范围 [-R, +R]；外层把中心夹到对应安全区，故绝对坐标必在 [0,100]。
 */
function racetrackLocalPoint(s: number): PointLike {
    const radius: number = COORD_CRUISE_CORNER_RADIUS;
    const half: number = COORD_CRUISE_STRAIGHT_HALF;
    const straight: number = 2 * half;
    const semicircle: number = Math.PI * radius;
    const modulus: number = 4 * half + 2 * semicircle;
    const offset: number = positiveMod(s, modulus);
    if (offset < straight) {
        return { x: -half + offset, y: radius };
    }
    if (offset < straight + semicircle) {
        const traveled: number = offset - straight;
        const phi: number = Math.PI / 2 - traveled / radius;
        return { x: half + radius * Math.cos(phi), y: radius * Math.sin(phi) };
    }
    if (offset < 2 * straight + semicircle) {
        const traveled: number = offset - (straight + semicircle);
        return { x: half - traveled, y: -radius };
    }
    const traveled: number = offset - (2 * straight + semicircle);
    const phi: number = -Math.PI / 2 - traveled / radius;
    return { x: -half + radius * Math.cos(phi), y: radius * Math.sin(phi) };
}
/**
 * 05 在执行/完成时按进度采样跑道形巡航回路。
 * 回路中心取任务目标点并夹到安全区；进度 0 从左下直边端点进入，进度到 100 恰好绕完一圈回到起点。
 * startPosition 不参与在站巡航回路的相位（跑道朝向固定为地图横轴方向），只用于返航段回收锚点。
 */
function sampleCoordCruise(progress: number, targetPosition: PointLike | undefined): PointLike {
    const target: PointLike = sanitizePoint(targetPosition, coordTargetFallback());
    const radius: number = COORD_CRUISE_CORNER_RADIUS;
    const reachX: number = COORD_CRUISE_STRAIGHT_HALF + radius;
    const centerX: number = clampNumber(target.x, reachX, 100 - reachX);
    const centerY: number = clampNumber(target.y, radius, 100 - radius);
    const perimeter: number = COORD_CRUISE_PERIMETER;
    const arcLength: number = positiveMod((progress / 100) * COORD_CRUISE_LAPS * perimeter, perimeter);
    const local: PointLike = racetrackLocalPoint(arcLength);
    return { x: clampToMap(round1(centerX + local.x)), y: clampToMap(round1(centerY + local.y)) };
}
function sampleOnStation(role: string, progress: number, targetPosition: PointLike | undefined, startPosition: PointLike | undefined): PointLike {
    if (role === 'relay') {
        return sampleRelayOrbit(progress, targetPosition, startPosition);
    }
    return sampleCoordCruise(progress, targetPosition);
}
// ------------------------------------------------------------------
// 返航段（v0.1 定时器当前不会产生 returning，但类型里有；这里给出确定、有界、非悬停的仿真曲线）
// ------------------------------------------------------------------
/**
 * 返航仿真：以在站轨道的进场起点（同目标/起始点下 progress=0 的轨道采样点）为返航出发点，
 * 沿一条二次贝塞尔弧线飞向回收锚点（startPosition 若给出则作为锚点，否则用仿真基地 (12,82)）。
 * 返航段自己有独立的 0–100 航程：进度 0 在在站轨道起点，进度 100 到达锚点，中间是平滑弧线；
 * 不再跟随在站回路继续绕圈，因此是一条真正“往回走”的转场曲线。
 * 控制点夹在 [0,100] 内，贝塞尔曲线是点的凸组合，所以整段都在地图内。仅用于表述“仿真返航中”，不接真实回收航路。
 */
function buildReturningPosition(role: string, progress: number, targetPosition: PointLike | undefined, startPosition: PointLike | undefined): PointLike {
    const station: PointLike = sampleOnStation(role, 0, targetPosition, startPosition);
    const recovery: PointLike = sanitizePoint(startPosition, recoveryFallback());
    const deltaX: number = recovery.x - station.x;
    const deltaY: number = recovery.y - station.y;
    const distance: number = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    let controlX: number = station.x;
    let controlY: number = station.y;
    if (distance > 0.000001) {
        const bulge: number = Math.min(RETURN_ARC_MAX_BULGE, distance * RETURN_ARC_BULGE_RATIO);
        const normalX: number = -deltaY / distance;
        const normalY: number = deltaX / distance;
        controlX = clampToMap((station.x + recovery.x) / 2 + normalX * bulge);
        controlY = clampToMap((station.y + recovery.y) / 2 + normalY * bulge);
    }
    const t: number = progress / 100;
    const remain: number = 1 - t;
    const x: number = remain * remain * station.x + 2 * remain * t * controlX + t * t * recovery.x;
    const y: number = remain * remain * station.y + 2 * remain * t * controlY + t * t * recovery.y;
    return { x: clampToMap(round1(x)), y: clampToMap(round1(y)) };
}
// ------------------------------------------------------------------
// 对外唯一入口
// ------------------------------------------------------------------
/**
 * 根据角色、状态、进度与位置，返回运动视图。纯函数：同样入参永远同样输出，不改任何入参对象。
 *
 * @param role           节点配置里的 role 字符串。只有 'relay'（UAV-04）与 'coordinate'（UAV-05）走固定翼仿真；
 *                       'search'/'scout'/'transport' 以及任何未知字符串都按旋翼透传处理。
 * @param status         任务状态字符串：'idle' | 'executing' | 'completed' | 'returning'（与 DroneStatusValue 同构）。
 * @param progress       任务进度，单位 %，取值 0–100（非有限数按 0，越界夹回）。
 * @param position       当前所在位置（归一化地图坐标 0–100）。旋翼原样透传；固定翼 idle 返回该位置（夹到 0–100）。
 * @param targetPosition 任务目标点（归一化地图坐标 0–100）。固定翼以它为盘旋/巡航回路中心的锚点，靠边时自动内收保证不出界。
 * @param startPosition  可选。起飞点/回收锚点，默认仿真基地 (12,82)。
 *                       04 executing/completed：只用于对齐盘旋初始相位，改变它会改变相位起点但不改变椭圆中心/半径；
 *                       05 executing/completed：在站回路不使用它；
 *                       returning：作为返航弧线的目标锚点。
 *
 * 固定翼标签约定：
 *   idle      地面待命           phase parked             orbitSimulated=false（位置=传入原位，通常基地）
 *   executing 04 仿真盘旋中 / 05 仿真巡航中   phase orbit_relay / cruise_coordinate   orbitSimulated=true
 *   completed 04 盘旋值守   / 05 巡航汇总     phase hold_relay / hold_coordinate      orbitSimulated=true
 *   returning 仿真返航中         phase returning          orbitSimulated=true
 *   completed 的位置与同进度 executing 完全一致（在站轨道采样点，不会回到目标点定点悬停）。
 * 05 的 completed 叫“巡航汇总”，语义是巡航回路上的任务汇总阶段，不是降落或悬停。
 */
export function describeFlight(role: string, status: string, progress: number, position: PointLike, targetPosition: PointLike, startPosition?: PointLike): FlightMotionView {
    if (role !== 'relay' && role !== 'coordinate') {
        return buildRotorView(status, position);
    }
    const isRelay: boolean = role === 'relay';
    const motionPattern: 'orbit' | 'cruise' = isRelay ? 'orbit' : 'cruise';
    const safeProgress: number = normalizeProgress(progress);
    if (status === 'executing' || status === 'completed') {
        const onStation: PointLike = sampleOnStation(role, safeProgress, targetPosition, startPosition);
        if (status === 'executing') {
            if (isRelay) {
                return {
                    airframeKind: 'fixed_wing',
                    airframeLabel: '固定翼',
                    motionPattern: motionPattern,
                    phase: 'orbit_relay',
                    flightLabel: '仿真盘旋中',
                    trackLabel: '仿真椭圆盘旋轨道 · 轨道采样点（非真实飞行航迹）',
                    position: onStation,
                    orbitSimulated: true
                };
            }
            return {
                airframeKind: 'fixed_wing',
                airframeLabel: '固定翼',
                motionPattern: motionPattern,
                phase: 'cruise_coordinate',
                flightLabel: '仿真巡航中',
                trackLabel: '仿真跑道形巡航回路 · 回路采样点（非真实飞行航迹）',
                position: onStation,
                orbitSimulated: true
            };
        }
        if (isRelay) {
            return {
                airframeKind: 'fixed_wing',
                airframeLabel: '固定翼',
                motionPattern: motionPattern,
                phase: 'hold_relay',
                flightLabel: '盘旋值守',
                trackLabel: '仿真盘旋值守轨道 · 轨道采样点（非真实飞行航迹）',
                position: onStation,
                orbitSimulated: true
            };
        }
        return {
            airframeKind: 'fixed_wing',
            airframeLabel: '固定翼',
            motionPattern: motionPattern,
            phase: 'hold_coordinate',
            flightLabel: '巡航汇总',
            trackLabel: '仿真巡航回路值守 · 回路采样点（非真实飞行航迹）',
            position: onStation,
            orbitSimulated: true
        };
    }
    if (status === 'returning') {
        const inbound: PointLike = buildReturningPosition(role, safeProgress, targetPosition, startPosition);
        return {
            airframeKind: 'fixed_wing',
            airframeLabel: '固定翼',
            motionPattern: motionPattern,
            phase: 'returning',
            flightLabel: '仿真返航中',
            trackLabel: '仿真返航弧线 · 飞向回收点（非真实飞行航迹）',
            position: inbound,
            orbitSimulated: true
        };
    }
    // idle 及任何未识别状态：地面待命，不虚构起飞；位置保持传入的原位（规整到地图内）。
    const parked: PointLike = sanitizePoint(position, recoveryFallback());
    return {
        airframeKind: 'fixed_wing',
        airframeLabel: '固定翼',
        motionPattern: motionPattern,
        phase: 'parked',
        flightLabel: '地面待命',
        trackLabel: '地面停放 · 未起飞（不虚构起飞动作）',
        position: parked,
        orbitSimulated: false
    };
}
