if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface EnvChart_Params {
    areaW?: number;
    areaH?: number;
}
/**
 * DroneRescue M4 · 环境信息卡底部的趋势折线图。
 * 当前环境数值为界面占位结构（真实环境/气象接口后续接入），曲线为固定形状；
 * 纯 ArkUI Shape 绘制，无图片 / 网络 / Canvas 依赖。
 */
const CHART_VALUES: Array<number> = [
    0.72, 0.64, 0.68, 0.58, 0.62, 0.52, 0.58, 0.49, 0.54, 0.44,
    0.48, 0.38, 0.43, 0.34, 0.40, 0.30, 0.35, 0.26, 0.30, 0.22,
    0.27, 0.19, 0.24, 0.16, 0.22, 0.18
];
export class EnvChart extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__areaW = new ObservedPropertySimplePU(0, this, "areaW");
        this.__areaH = new ObservedPropertySimplePU(0, this, "areaH");
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: EnvChart_Params) {
        if (params.areaW !== undefined) {
            this.areaW = params.areaW;
        }
        if (params.areaH !== undefined) {
            this.areaH = params.areaH;
        }
    }
    updateStateVars(params: EnvChart_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__areaW.purgeDependencyOnElmtId(rmElmtId);
        this.__areaH.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__areaW.aboutToBeDeleted();
        this.__areaH.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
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
    private chartPoints(): Array<Array<number>> {
        const points: Array<Array<number>> = [];
        points.push([0, this.areaH]);
        for (let i = 0; i < CHART_VALUES.length; i++) {
            const x: number = this.areaW * i / (CHART_VALUES.length - 1);
            const y: number = this.areaH * CHART_VALUES[i];
            points.push([x, y]);
        }
        points.push([this.areaW, this.areaH]);
        return points;
    }
    private linePoints(): Array<Array<number>> {
        const points: Array<Array<number>> = [];
        for (let i = 0; i < CHART_VALUES.length; i++) {
            const x: number = this.areaW * i / (CHART_VALUES.length - 1);
            const y: number = this.areaH * CHART_VALUES[i];
            points.push([x, y]);
        }
        return points;
    }
    private dotX(): number {
        return this.areaW;
    }
    private dotY(): number {
        return this.areaH * CHART_VALUES[CHART_VALUES.length - 1];
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopStart });
            Stack.width('100%');
            Stack.height('100%');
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
            If.create();
            if (this.areaW > 0 && this.areaH > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Polygon.create({ width: this.areaW, height: this.areaH });
                        Polygon.points(this.chartPoints());
                        Polygon.fill('#33189bff');
                    }, Polygon);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Polyline.create({ width: this.areaW, height: this.areaH });
                        Polyline.points(this.linePoints());
                        Polyline.fill('#00000000');
                        Polyline.stroke('#2bd6ff');
                        Polyline.strokeWidth(1.8);
                        Polyline.strokeLineJoin(LineJoinStyle.Round);
                        Polyline.strokeLineCap(LineCapStyle.Round);
                    }, Polyline);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Circle.create();
                        Circle.width(5);
                        Circle.height(5);
                        Circle.fill('#eafcff');
                        Circle.stroke('#2bd6ff');
                        Circle.strokeWidth(1);
                        Circle.position({ x: this.dotX() - 2.5, y: this.dotY() - 2.5 });
                    }, Circle);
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
