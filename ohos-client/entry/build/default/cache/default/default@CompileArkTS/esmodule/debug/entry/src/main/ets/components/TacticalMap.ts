if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface TacticalMap_Params {
    state?: DroneRuntimeState;
    mapSize?: number;
    gridTicks?: Array<number>;
}
import { BASE_X, BASE_Y, PERSON_X, PERSON_Y, FIRE_X, FIRE_Y, FIRE_RADIUS, RELAY_X, RELAY_Y, RELAY_RADIUS, uavCallSign, createInitialState } from "@bundle:com.ache.aeromesh/entry/ets/model/DroneState";
import type { DroneRuntimeState } from "@bundle:com.ache.aeromesh/entry/ets/model/DroneState";
import { createDefaultConfig } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
export class TacticalMap extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__state = new SynchedPropertyObjectOneWayPU(params.state, this, "state");
        this.__mapSize = new SynchedPropertySimpleOneWayPU(params.mapSize, this, "mapSize");
        this.gridTicks = [20, 40, 60, 80];
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: TacticalMap_Params) {
        if (params.state === undefined) {
            this.__state.set(createInitialState(createDefaultConfig()));
        }
        if (params.mapSize === undefined) {
            this.__mapSize.set(184);
        }
        if (params.gridTicks !== undefined) {
            this.gridTicks = params.gridTicks;
        }
    }
    updateStateVars(params: TacticalMap_Params) {
        this.__state.reset(params.state);
        this.__mapSize.reset(params.mapSize);
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__state.purgeDependencyOnElmtId(rmElmtId);
        this.__mapSize.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__state.aboutToBeDeleted();
        this.__mapSize.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __state: SynchedPropertySimpleOneWayPU<DroneRuntimeState>;
    get state() {
        return this.__state.get();
    }
    set state(newValue: DroneRuntimeState) {
        this.__state.set(newValue);
    }
    private __mapSize: SynchedPropertySimpleOneWayPU<number>;
    get mapSize() {
        return this.__mapSize.get();
    }
    set mapSize(newValue: number) {
        this.__mapSize.set(newValue);
    }
    private gridTicks: Array<number>;
    // 逻辑坐标 (x,y) → 地图内像素（y 向下，x 向右）。
    private px(value: number): number {
        return Math.round(this.mapSize * value / 100);
    }
    private py(value: number): number {
        return Math.round(this.mapSize * value / 100);
    }
    private zoneSize(radius: number): number {
        return Math.round(this.mapSize * radius * 2 / 100);
    }
    private hasPath(): boolean {
        return Math.abs(this.state.targetPosition.x - this.state.position.x) > 0.05 ||
            Math.abs(this.state.targetPosition.y - this.state.position.y) > 0.05;
    }
    private uavLabelLeft(): number {
        const right: number = this.px(this.state.position.x) + 6;
        const limit: number = this.mapSize - 37;
        return right > limit ? limit : right;
    }
    private uavLabelTop(): number {
        const top: number = this.py(this.state.position.y) - 15;
        return top < 3 ? this.py(this.state.position.y) + 5 : top;
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopStart });
            Stack.width(this.mapSize);
            Stack.height(this.mapSize);
            Stack.backgroundColor('#07131f');
            Stack.borderRadius(5.3);
            Stack.border({ width: 1, color: '#1459a6' });
            Stack.clip(true);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 底色 + 细网格（20% 间隔，仅装饰与对位）。
            Column.create();
            // 底色 + 细网格（20% 间隔，仅装饰与对位）。
            Column.width('100%');
            // 底色 + 细网格（20% 间隔，仅装饰与对位）。
            Column.height('100%');
            // 底色 + 细网格（20% 间隔，仅装饰与对位）。
            Column.backgroundColor('#07131f');
        }, Column);
        // 底色 + 细网格（20% 间隔，仅装饰与对位）。
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const tick = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Row.create();
                    Row.width('100%');
                    Row.height(0.7);
                    Row.backgroundColor('#123955');
                    Row.position({ x: 0, y: Math.round(this.mapSize * tick / 100) });
                }, Row);
                Row.pop();
            };
            this.forEachUpdateFunction(elmtId, this.gridTicks, forEachItemGenFunction, (tick: number) => 'h' + tick.toString(), false, false);
        }, ForEach);
        ForEach.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const tick = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Column.create();
                    Column.width(0.7);
                    Column.height('100%');
                    Column.backgroundColor('#123955');
                    Column.position({ x: Math.round(this.mapSize * tick / 100), y: 0 });
                }, Column);
                Column.pop();
            };
            this.forEachUpdateFunction(elmtId, this.gridTicks, forEachItemGenFunction, (tick: number) => 'v' + tick.toString(), false, false);
        }, ForEach);
        ForEach.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 中继覆盖圈（场景常量，蓝色虚线）。
            Circle.create();
            // 中继覆盖圈（场景常量，蓝色虚线）。
            Circle.width(this.zoneSize(RELAY_RADIUS));
            // 中继覆盖圈（场景常量，蓝色虚线）。
            Circle.height(this.zoneSize(RELAY_RADIUS));
            // 中继覆盖圈（场景常量，蓝色虚线）。
            Circle.fill('#1a189bff');
            // 中继覆盖圈（场景常量，蓝色虚线）。
            Circle.stroke('#2b82c4');
            // 中继覆盖圈（场景常量，蓝色虚线）。
            Circle.strokeWidth(1);
            // 中继覆盖圈（场景常量，蓝色虚线）。
            Circle.strokeDashArray([4, 4]);
            // 中继覆盖圈（场景常量，蓝色虚线）。
            Circle.position({
                x: this.px(RELAY_X) - Math.round(this.zoneSize(RELAY_RADIUS) / 2),
                y: this.py(RELAY_Y) - Math.round(this.zoneSize(RELAY_RADIUS) / 2)
            });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('中继覆盖 · B 区');
            Text.fontSize(6.3);
            Text.fontColor('#6FA8CE');
            Text.position({ x: this.px(RELAY_X) - 8, y: this.py(RELAY_Y) - Math.round(this.zoneSize(RELAY_RADIUS) / 2) + 2.7 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
            Circle.create();
            // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
            Circle.width(this.zoneSize(FIRE_RADIUS));
            // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
            Circle.height(this.zoneSize(FIRE_RADIUS));
            // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
            Circle.fill('#33ff5d35');
            // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
            Circle.stroke('#ff7b52');
            // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
            Circle.strokeWidth(1.5);
            // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
            Circle.strokeDashArray([5, 4]);
            // 火区危险圈（场景常量，红色虚线圈 + 半透明填充）。
            Circle.position({
                x: this.px(FIRE_X) - Math.round(this.zoneSize(FIRE_RADIUS) / 2),
                y: this.py(FIRE_Y) - Math.round(this.zoneSize(FIRE_RADIUS) / 2)
            });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('火区 · C');
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#fff0eb');
            Text.position({ x: this.px(FIRE_X) - 10, y: this.py(FIRE_Y) - 3.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 场景预设点位：人员点 / 中继点 / 基地。
            Circle.create();
            // 场景预设点位：人员点 / 中继点 / 基地。
            Circle.width(6.7);
            // 场景预设点位：人员点 / 中继点 / 基地。
            Circle.height(6.7);
            // 场景预设点位：人员点 / 中继点 / 基地。
            Circle.fill('#ffb347');
            // 场景预设点位：人员点 / 中继点 / 基地。
            Circle.stroke('#ffd9a0');
            // 场景预设点位：人员点 / 中继点 / 基地。
            Circle.strokeWidth(1);
            // 场景预设点位：人员点 / 中继点 / 基地。
            Circle.position({ x: this.px(PERSON_X) - 3.3, y: this.py(PERSON_Y) - 3.3 });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('人员 · A');
            Text.fontSize(6.3);
            Text.fontColor('#ffd9a0');
            Text.position({ x: this.px(PERSON_X) + 4.7, y: this.py(PERSON_Y) - 5.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('◆');
            Text.fontSize(8.3);
            Text.fontColor('#189bff');
            Text.position({ x: this.px(RELAY_X) - 3.3, y: this.py(RELAY_Y) - 4.7 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('中继 · B');
            Text.fontSize(6.3);
            Text.fontColor('#8CC9EE');
            Text.position({ x: this.px(RELAY_X) + 4.7, y: this.py(RELAY_Y) - 5.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('▣');
            Text.fontSize(8.3);
            Text.fontColor('#91aec8');
            Text.position({ x: this.px(BASE_X) - 3.3, y: this.py(BASE_Y) - 4.7 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('基地');
            Text.fontSize(6.3);
            Text.fontColor('#8fadc8');
            Text.position({ x: this.px(BASE_X) + 4.7, y: this.py(BASE_Y) - 5.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            // 本机 → 目标点的逻辑连线（仅当二者不重合）。
            if (this.hasPath()) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Line.create();
                        Line.width(this.mapSize);
                        Line.height(this.mapSize);
                        Line.startPoint([this.px(this.state.position.x), this.py(this.state.position.y)]);
                        Line.endPoint([this.px(this.state.targetPosition.x), this.py(this.state.targetPosition.y)]);
                        Line.stroke('#2bd6ff');
                        Line.strokeWidth(1.5);
                        Line.strokeDashArray([5, 4]);
                        Line.opacity(0.9);
                    }, Line);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 目标点：琥珀色空心圈。
                        Circle.create();
                        // 目标点：琥珀色空心圈。
                        Circle.width(12);
                        // 目标点：琥珀色空心圈。
                        Circle.height(12);
                        // 目标点：琥珀色空心圈。
                        Circle.fill('#00000000');
                        // 目标点：琥珀色空心圈。
                        Circle.stroke('#ff8c1a');
                        // 目标点：琥珀色空心圈。
                        Circle.strokeWidth(2);
                        // 目标点：琥珀色空心圈。
                        Circle.position({ x: this.px(this.state.targetPosition.x) - 6, y: this.py(this.state.targetPosition.y) - 6 });
                    }, Circle);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('目标');
                        Text.fontSize(6.3);
                        Text.fontColor('#ffd9a0');
                        Text.position({ x: this.px(this.state.targetPosition.x) - 6, y: this.py(this.state.targetPosition.y) + 6.7 });
                    }, Text);
                    Text.pop();
                });
            }
            // 本机：外圈光晕 + 高亮实心点 + 呼号。
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 本机：外圈光晕 + 高亮实心点 + 呼号。
            Circle.create();
            // 本机：外圈光晕 + 高亮实心点 + 呼号。
            Circle.width(16);
            // 本机：外圈光晕 + 高亮实心点 + 呼号。
            Circle.height(16);
            // 本机：外圈光晕 + 高亮实心点 + 呼号。
            Circle.fill('#332bd6ff');
            // 本机：外圈光晕 + 高亮实心点 + 呼号。
            Circle.position({ x: this.px(this.state.position.x) - 8, y: this.py(this.state.position.y) - 8 });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(6.7);
            Circle.height(6.7);
            Circle.fill('#2bd6ff');
            Circle.stroke('#f4fbff');
            Circle.strokeWidth(1.5);
            Circle.position({ x: this.px(this.state.position.x) - 3.3, y: this.py(this.state.position.y) - 3.3 });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(uavCallSign(this.state.config.nodeId));
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#9fe8ff');
            Text.padding({ left: 2.7, right: 2.7, top: 0.7, bottom: 0.7 });
            Text.backgroundColor('#dd07131f');
            Text.borderRadius(2);
            Text.position({ x: this.uavLabelLeft(), y: this.uavLabelTop() });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 逻辑坐标轴提示。
            Text.create('x →');
            // 逻辑坐标轴提示。
            Text.fontSize(6.3);
            // 逻辑坐标轴提示。
            Text.fontColor('#6f8ca6');
            // 逻辑坐标轴提示。
            Text.position({ x: this.mapSize - 16, y: this.mapSize - 8.7 });
        }, Text);
        // 逻辑坐标轴提示。
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('y ↓');
            Text.fontSize(6.3);
            Text.fontColor('#6f8ca6');
            Text.position({ x: 3.3, y: this.mapSize - 8.7 });
        }, Text);
        Text.pop();
        Stack.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
}
