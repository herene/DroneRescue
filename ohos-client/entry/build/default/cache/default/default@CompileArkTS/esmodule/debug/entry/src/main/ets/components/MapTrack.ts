if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface MapTrack_Params {
    nodeId?: string;
    areaW?: number;
    areaH?: number;
    tick?: number;
    timer?: number;
}
import { uavCallSign } from "@bundle:com.ache.aeromesh/entry/ets/model/DroneState";
interface RoutePoint {
    x: number;
    y: number;
}
const TRACK: Array<RoutePoint> = [
    { x: 0.12, y: 0.72 },
    { x: 0.21, y: 0.66 },
    { x: 0.30, y: 0.61 },
    { x: 0.39, y: 0.58 },
    { x: 0.49, y: 0.57 },
    { x: 0.58, y: 0.53 },
    { x: 0.67, y: 0.52 },
    { x: 0.76, y: 0.50 }
];
const TRACK_TICKS: number = 200;
const TICK_MS: number = 70;
export class MapTrack extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__nodeId = new SynchedPropertySimpleOneWayPU(params.nodeId, this, "nodeId");
        this.__areaW = new ObservedPropertySimplePU(0, this, "areaW");
        this.__areaH = new ObservedPropertySimplePU(0, this, "areaH");
        this.__tick = new ObservedPropertySimplePU(0, this, "tick");
        this.timer = -1;
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: MapTrack_Params) {
        if (params.nodeId === undefined) {
            this.__nodeId.set('drone_01');
        }
        if (params.areaW !== undefined) {
            this.areaW = params.areaW;
        }
        if (params.areaH !== undefined) {
            this.areaH = params.areaH;
        }
        if (params.tick !== undefined) {
            this.tick = params.tick;
        }
        if (params.timer !== undefined) {
            this.timer = params.timer;
        }
    }
    updateStateVars(params: MapTrack_Params) {
        this.__nodeId.reset(params.nodeId);
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__nodeId.purgeDependencyOnElmtId(rmElmtId);
        this.__areaW.purgeDependencyOnElmtId(rmElmtId);
        this.__areaH.purgeDependencyOnElmtId(rmElmtId);
        this.__tick.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__nodeId.aboutToBeDeleted();
        this.__areaW.aboutToBeDeleted();
        this.__areaH.aboutToBeDeleted();
        this.__tick.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __nodeId: SynchedPropertySimpleOneWayPU<string>;
    get nodeId() {
        return this.__nodeId.get();
    }
    set nodeId(newValue: string) {
        this.__nodeId.set(newValue);
    }
    private __areaW: ObservedPropertySimplePU<number>;
    get areaW() {
        return this.__areaW.get();
    }
    set areaW(newValue: number) {
        this.__areaW.set(newValue);
    }
    private __areaH: ObservedPropertySimplePU<number>;
    get areaH() {
        return this.__areaH.get();
    }
    set areaH(newValue: number) {
        this.__areaH.set(newValue);
    }
    private __tick: ObservedPropertySimplePU<number>;
    get tick() {
        return this.__tick.get();
    }
    set tick(newValue: number) {
        this.__tick.set(newValue);
    }
    private timer: number;
    aboutToAppear(): void {
        this.timer = setInterval((): void => {
            this.tick = (this.tick + 1) % TRACK_TICKS;
        }, TICK_MS);
    }
    aboutToDisappear(): void {
        if (this.timer !== -1) {
            clearInterval(this.timer);
            this.timer = -1;
        }
    }
    private phase(): number {
        return this.tick / TRACK_TICKS;
    }
    private routeAt(t: number): RoutePoint {
        const segCount: number = TRACK.length - 1;
        const scaled: number = t * segCount;
        let index: number = Math.floor(scaled);
        if (index >= segCount) {
            index = segCount - 1;
        }
        if (index < 0) {
            index = 0;
        }
        const f: number = scaled - index;
        const a: RoutePoint = TRACK[index];
        const b: RoutePoint = TRACK[index + 1];
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    private uavX(): number {
        return this.areaW * this.routeAt(this.phase()).x;
    }
    private uavY(): number {
        return this.areaH * this.routeAt(this.phase()).y;
    }
    private labelX(): number {
        const x: number = this.uavX() - 26;
        return x < 4 ? 4 : (x > this.areaW - 66 ? this.areaW - 66 : x);
    }
    private labelY(): number {
        const y: number = this.uavY() + 15;
        return y > this.areaH - 26 ? this.uavY() - 34 : y;
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopStart });
            Stack.width('100%');
            Stack.height('100%');
            Stack.backgroundColor('#07131f');
            Stack.borderRadius(6);
            Stack.border({ width: 1, color: '#1c5f9e' });
            Stack.clip(true);
            Stack.onAreaChange((oldValue: Area, newValue: Area): void => {
                const w: number = Number(newValue.width);
                const h: number = Number(newValue.height);
                if (w > 0 && h > 0 && (w !== this.areaW || h !== this.areaH)) {
                    this.areaW = w;
                    this.areaH = h;
                }
            });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Image.create({ "id": 0, "type": 30000, params: ['console_media/task_map.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" });
            Image.width('100%');
            Image.height('100%');
            Image.objectFit(ImageFit.Cover);
            Image.interpolation(ImageInterpolation.Medium);
        }, Image);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 轻微压暗，保证叠加的航迹/文字在明亮地形上仍清晰。
            Row.create();
            // 轻微压暗，保证叠加的航迹/文字在明亮地形上仍清晰。
            Row.width('100%');
            // 轻微压暗，保证叠加的航迹/文字在明亮地形上仍清晰。
            Row.height('100%');
            // 轻微压暗，保证叠加的航迹/文字在明亮地形上仍清晰。
            Row.backgroundColor('#1f060d17');
        }, Row);
        // 轻微压暗，保证叠加的航迹/文字在明亮地形上仍清晰。
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.areaW > 0 && this.areaH > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 固定航迹（橙色虚线）。
                        ForEach.create();
                        const forEachItemGenFunction = (_item, index: number) => {
                            const point = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                If.create();
                                if (index < TRACK.length - 1) {
                                    this.ifElseBranchUpdateFunction(0, () => {
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            Line.create();
                                            Line.width(this.areaW);
                                            Line.height(this.areaH);
                                            Line.startPoint([this.areaW * point.x, this.areaH * point.y]);
                                            Line.endPoint([this.areaW * TRACK[index + 1].x, this.areaH * TRACK[index + 1].y]);
                                            Line.stroke('#ffb24a');
                                            Line.strokeWidth(1.6);
                                            Line.strokeDashArray([5, 4]);
                                            Line.opacity(0.92);
                                        }, Line);
                                    });
                                }
                                else {
                                    this.ifElseBranchUpdateFunction(1, () => {
                                    });
                                }
                            }, If);
                            If.pop();
                        };
                        this.forEachUpdateFunction(elmtId, TRACK, forEachItemGenFunction, (point: RoutePoint, index: number) => 'track-' + index.toString(), true, true);
                    }, ForEach);
                    // 固定航迹（橙色虚线）。
                    ForEach.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 火区：两层半透明的红色危险区。
                        Ellipse.create({ width: this.areaW * 0.46, height: this.areaH * 0.21 });
                        // 火区：两层半透明的红色危险区。
                        Ellipse.fill('#33ff4b32');
                        // 火区：两层半透明的红色危险区。
                        Ellipse.stroke('#ccff7b52');
                        // 火区：两层半透明的红色危险区。
                        Ellipse.strokeWidth(1.2);
                        // 火区：两层半透明的红色危险区。
                        Ellipse.position({ x: this.areaW * 0.48, y: this.areaH * 0.115 });
                    }, Ellipse);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Ellipse.create({ width: this.areaW * 0.30, height: this.areaH * 0.14 });
                        Ellipse.fill('#38ff4b32');
                        Ellipse.stroke('#99ff7b52');
                        Ellipse.strokeWidth(1);
                        Ellipse.position({ x: this.areaW * 0.56, y: this.areaH * 0.17 });
                    }, Ellipse);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 3 });
                        Row.padding({ left: 5, right: 5, top: 2, bottom: 2 });
                        Row.backgroundColor('#cc7a2618');
                        Row.borderRadius(3);
                        Row.border({ width: 1, color: '#ff7b52' });
                        Row.position({ x: this.areaW * 0.51, y: this.areaH * 0.235 });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('▲');
                        Text.fontSize(8);
                        Text.fontColor('#ffb24a');
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('火灾区域');
                        Text.fontSize(9);
                        Text.fontWeight(FontWeight.Bold);
                        Text.fontColor('#fff4ee');
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 目标点：橙色空心圈 + 脉动外环。
                        Circle.create();
                        // 目标点：橙色空心圈 + 脉动外环。
                        Circle.width(30);
                        // 目标点：橙色空心圈 + 脉动外环。
                        Circle.height(30);
                        // 目标点：橙色空心圈 + 脉动外环。
                        Circle.fill('#22ffb24a');
                        // 目标点：橙色空心圈 + 脉动外环。
                        Circle.stroke('#66ffb24a');
                        // 目标点：橙色空心圈 + 脉动外环。
                        Circle.strokeWidth(1);
                        // 目标点：橙色空心圈 + 脉动外环。
                        Circle.position({ x: this.areaW * TRACK[TRACK.length - 1].x - 15, y: this.areaH * TRACK[TRACK.length - 1].y - 15 });
                    }, Circle);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Circle.create();
                        Circle.width(20);
                        Circle.height(20);
                        Circle.fill('#00000000');
                        Circle.stroke('#ffb24a');
                        Circle.strokeWidth(2.2);
                        Circle.position({ x: this.areaW * TRACK[TRACK.length - 1].x - 10, y: this.areaH * TRACK[TRACK.length - 1].y - 10 });
                    }, Circle);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Circle.create();
                        Circle.width(7);
                        Circle.height(7);
                        Circle.fill('#ffb24a');
                        Circle.position({ x: this.areaW * TRACK[TRACK.length - 1].x - 3.5, y: this.areaH * TRACK[TRACK.length - 1].y - 3.5 });
                    }, Circle);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // UAV：光晕 + 亮色三角 + 呼号标签，位置沿固定航迹循环。
                        Circle.create();
                        // UAV：光晕 + 亮色三角 + 呼号标签，位置沿固定航迹循环。
                        Circle.width(34);
                        // UAV：光晕 + 亮色三角 + 呼号标签，位置沿固定航迹循环。
                        Circle.height(34);
                        // UAV：光晕 + 亮色三角 + 呼号标签，位置沿固定航迹循环。
                        Circle.fill('#332bd6ff');
                        // UAV：光晕 + 亮色三角 + 呼号标签，位置沿固定航迹循环。
                        Circle.stroke('#552bd6ff');
                        // UAV：光晕 + 亮色三角 + 呼号标签，位置沿固定航迹循环。
                        Circle.strokeWidth(1);
                        // UAV：光晕 + 亮色三角 + 呼号标签，位置沿固定航迹循环。
                        Circle.position({ x: this.uavX() - 17, y: this.uavY() - 17 });
                    }, Circle);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('▲');
                        Text.fontSize(22);
                        Text.fontColor('#e9fbff');
                        Text.rotate({ angle: 90 });
                        Text.shadow({ radius: 6, color: '#cc2bd6ff', offsetX: 0, offsetY: 0 });
                        Text.position({ x: this.uavX() - 11, y: this.uavY() - 11 });
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.padding({ left: 6, right: 6, top: 2, bottom: 2 });
                        Row.backgroundColor('#dd07131f');
                        Row.borderRadius(4);
                        Row.border({ width: 1, color: '#2bd6ff' });
                        Row.position({ x: this.labelX(), y: this.labelY() });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(uavCallSign(this.nodeId));
                        Text.fontSize(9);
                        Text.fontWeight(FontWeight.Bold);
                        Text.fontColor('#e9fbff');
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        // 指北针。
                        Column.create({ space: 0 });
                        // 指北针。
                        Column.width(24);
                        // 指北针。
                        Column.height(32);
                        // 指北针。
                        Column.justifyContent(FlexAlign.Center);
                        // 指北针。
                        Column.backgroundColor('#77060d17');
                        // 指北针。
                        Column.borderRadius(12);
                        // 指北针。
                        Column.position({ x: this.areaW - 32, y: 8 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('N');
                        Text.fontSize(9);
                        Text.fontWeight(FontWeight.Bold);
                        Text.fontColor('#f4fbff');
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('▲');
                        Text.fontSize(10);
                        Text.fontColor('#f4fbff');
                    }, Text);
                    Text.pop();
                    // 指北针。
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Stack.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
}
