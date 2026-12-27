if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface VideoFx_Params {
    areaH?: number;
    scanY?: number;
    timer?: number;
}
/**
 * DroneRescue M4 · 实时图像卡片的取景叠层。
 * 只做视觉：四角取景框、中央准星、从上到下循环的扫描线。
 * 不参与任何数据含义，也不接收/修改业务状态。
 */
const CORNER_LEN: number = 16;
const CORNER_THICK: number = 1.4;
export class VideoFx extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__areaH = new ObservedPropertySimplePU(0, this, "areaH");
        this.__scanY = new ObservedPropertySimplePU(0, this, "scanY");
        this.timer = -1;
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: VideoFx_Params) {
        if (params.areaH !== undefined) {
            this.areaH = params.areaH;
        }
        if (params.scanY !== undefined) {
            this.scanY = params.scanY;
        }
        if (params.timer !== undefined) {
            this.timer = params.timer;
        }
    }
    updateStateVars(params: VideoFx_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__areaH.purgeDependencyOnElmtId(rmElmtId);
        this.__scanY.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__areaH.aboutToBeDeleted();
        this.__scanY.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __areaH: ObservedPropertySimplePU<number>;
    get areaH() {
        return this.__areaH.get();
    }
    set areaH(newValue: number) {
        this.__areaH.set(newValue);
    }
    private __scanY: ObservedPropertySimplePU<number>;
    get scanY() {
        return this.__scanY.get();
    }
    set scanY(newValue: number) {
        this.__scanY.set(newValue);
    }
    private timer: number;
    aboutToAppear(): void {
        this.timer = setInterval((): void => {
            if (this.areaH > 0) {
                this.scanY = this.scanY + 2.4;
                if (this.scanY > this.areaH) {
                    this.scanY = 0;
                }
            }
        }, 40);
    }
    aboutToDisappear(): void {
        if (this.timer !== -1) {
            clearInterval(this.timer);
            this.timer = -1;
        }
    }
    /** kind: 0 左上 / 1 右上 / 2 左下 / 3 右下。 */
    Corner(kind: number, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width(CORNER_LEN);
            Stack.height(CORNER_LEN);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (kind === 0 || kind === 1) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.width(CORNER_LEN);
                        Row.height(CORNER_THICK);
                        Row.backgroundColor('#dff4fbff');
                        Row.position({ x: 0, y: 0 });
                    }, Row);
                    Row.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.width(CORNER_LEN);
                        Row.height(CORNER_THICK);
                        Row.backgroundColor('#dff4fbff');
                        Row.position({ x: 0, y: CORNER_LEN - CORNER_THICK });
                    }, Row);
                    Row.pop();
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (kind === 0 || kind === 2) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create();
                        Column.width(CORNER_THICK);
                        Column.height(CORNER_LEN);
                        Column.backgroundColor('#dff4fbff');
                        Column.position({ x: 0, y: 0 });
                    }, Column);
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create();
                        Column.width(CORNER_THICK);
                        Column.height(CORNER_LEN);
                        Column.backgroundColor('#dff4fbff');
                        Column.position({ x: CORNER_LEN - CORNER_THICK, y: 0 });
                    }, Column);
                    Column.pop();
                });
            }
        }, If);
        If.pop();
        Stack.pop();
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width('100%');
            Stack.height('100%');
            Stack.hitTestBehavior(HitTestMode.None);
            Stack.onAreaChange((oldValue: Area, newValue: Area): void => {
                const h: number = Number(newValue.height);
                if (h > 0 && h !== this.areaH) {
                    this.areaH = h;
                }
            });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.areaH > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.width('100%');
                        Row.height(1.4);
                        Row.linearGradient({
                            angle: 90,
                            colors: [['#002bd6ff', 0.0], ['#882bd6ff', 0.5], ['#002bd6ff', 1.0]]
                        });
                        Row.position({ x: 0, y: this.scanY });
                        Row.opacity(0.85);
                    }, Row);
                    Row.pop();
                });
            }
            // 外侧四角取景框。
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 外侧四角取景框。
            Stack.create({ alignContent: Alignment.TopStart });
            // 外侧四角取景框。
            Stack.width('100%');
            // 外侧四角取景框。
            Stack.height('100%');
            // 外侧四角取景框。
            Stack.padding({ left: 12, top: 12 });
        }, Stack);
        this.Corner.bind(this)(0);
        // 外侧四角取景框。
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopEnd });
            Stack.width('100%');
            Stack.height('100%');
            Stack.padding({ right: 12, top: 12 });
        }, Stack);
        this.Corner.bind(this)(1);
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.BottomStart });
            Stack.width('100%');
            Stack.height('100%');
            Stack.padding({ left: 12, bottom: 12 });
        }, Stack);
        this.Corner.bind(this)(2);
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.BottomEnd });
            Stack.width('100%');
            Stack.height('100%');
            Stack.padding({ right: 12, bottom: 12 });
        }, Stack);
        this.Corner.bind(this)(3);
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 中央准星：小方框 + 十字。
            Stack.create({ alignContent: Alignment.Center });
            // 中央准星：小方框 + 十字。
            Stack.width('100%');
            // 中央准星：小方框 + 十字。
            Stack.height('100%');
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width(64);
            Stack.height(64);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopStart });
            Stack.width('100%');
            Stack.height('100%');
        }, Stack);
        this.Corner.bind(this)(0);
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopEnd });
            Stack.width('100%');
            Stack.height('100%');
        }, Stack);
        this.Corner.bind(this)(1);
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.BottomStart });
            Stack.width('100%');
            Stack.height('100%');
        }, Stack);
        this.Corner.bind(this)(2);
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.BottomEnd });
            Stack.width('100%');
            Stack.height('100%');
        }, Stack);
        this.Corner.bind(this)(3);
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(18);
            Row.height(1);
            Row.backgroundColor('#b3f4fbff');
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width(1);
            Column.height(18);
            Column.backgroundColor('#b3f4fbff');
        }, Column);
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(4);
            Circle.height(4);
            Circle.fill('#cc9fe8ff');
        }, Circle);
        Stack.pop();
        // 中央准星：小方框 + 十字。
        Stack.pop();
        Stack.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
}
