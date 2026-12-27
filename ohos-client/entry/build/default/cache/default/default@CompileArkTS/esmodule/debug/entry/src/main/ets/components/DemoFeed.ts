if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface DemoFeed_Params {
    useVideo?: boolean;
    role?: string;
    frameIndex?: number;
    videoFailed?: boolean;
    frameTimer?: number;
    videoController?: VideoController;
}
import type { BusinessError } from "@ohos:base";
const FEED_FRAME_COUNT: number = 12;
export class DemoFeed extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__useVideo = new SynchedPropertySimpleTwoWayPU(params.useVideo, this, "useVideo");
        this.__role = new SynchedPropertySimpleOneWayPU(params.role, this, "role");
        this.__frameIndex = new ObservedPropertySimplePU(0, this, "frameIndex");
        this.__videoFailed = new ObservedPropertySimplePU(false, this, "videoFailed");
        this.frameTimer = -1;
        this.videoController = new VideoController();
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: DemoFeed_Params) {
        if (params.role === undefined) {
            this.__role.set('search');
        }
        if (params.frameIndex !== undefined) {
            this.frameIndex = params.frameIndex;
        }
        if (params.videoFailed !== undefined) {
            this.videoFailed = params.videoFailed;
        }
        if (params.frameTimer !== undefined) {
            this.frameTimer = params.frameTimer;
        }
        if (params.videoController !== undefined) {
            this.videoController = params.videoController;
        }
    }
    updateStateVars(params: DemoFeed_Params) {
        this.__role.reset(params.role);
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__useVideo.purgeDependencyOnElmtId(rmElmtId);
        this.__role.purgeDependencyOnElmtId(rmElmtId);
        this.__frameIndex.purgeDependencyOnElmtId(rmElmtId);
        this.__videoFailed.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__useVideo.aboutToBeDeleted();
        this.__role.aboutToBeDeleted();
        this.__frameIndex.aboutToBeDeleted();
        this.__videoFailed.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    /** true = 使用 ArkUI Video 播放当前角色的 MP4；false = 使用同角色 12 帧图片循环。 */
    private __useVideo: SynchedPropertySimpleTwoWayPU<boolean>;
    get useVideo() {
        return this.__useVideo.get();
    }
    set useVideo(newValue: boolean) {
        this.__useVideo.set(newValue);
    }
    /** 当前节点角色：01 search / 02 scout / 03 transport / 04 relay / 05 coordinate。 */
    private __role: SynchedPropertySimpleOneWayPU<string>;
    get role() {
        return this.__role.get();
    }
    set role(newValue: string) {
        this.__role.set(newValue);
    }
    private __frameIndex: ObservedPropertySimplePU<number>;
    get frameIndex() {
        return this.__frameIndex.get();
    }
    set frameIndex(newValue: number) {
        this.__frameIndex.set(newValue);
    }
    private __videoFailed: ObservedPropertySimplePU<boolean>;
    get videoFailed() {
        return this.__videoFailed.get();
    }
    set videoFailed(newValue: boolean) {
        this.__videoFailed.set(newValue);
    }
    private frameTimer: number;
    private videoController: VideoController;
    aboutToAppear(): void {
        this.startFrameTimer();
    }
    aboutToDisappear(): void {
        this.stopFrameTimer();
    }
    private startFrameTimer(): void {
        this.stopFrameTimer();
        this.frameTimer = setInterval((): void => {
            this.frameIndex = (this.frameIndex + 1) % FEED_FRAME_COUNT;
        }, 250);
    }
    private stopFrameTimer(): void {
        if (this.frameTimer !== -1) {
            clearInterval(this.frameTimer);
            this.frameTimer = -1;
        }
    }
    private videoSource(): Resource {
        if (this.role === 'scout') {
            return { "id": 0, "type": 30000, params: ['console_media/fire_feed.mp4'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
        if (this.role === 'transport') {
            return { "id": 0, "type": 30000, params: ['console_media/transport_feed.mp4'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
        if (this.role === 'relay') {
            return { "id": 0, "type": 30000, params: ['console_media/relay_feed.mp4'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
        if (this.role === 'coordinate') {
            return { "id": 0, "type": 30000, params: ['console_media/coordinate_feed.mp4'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
        return { "id": 0, "type": 30000, params: ['console_media/search_feed.mp4'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
    }
    private previewSource(): Resource {
        if (this.role === 'scout') {
            return { "id": 0, "type": 30000, params: ['console_media/fire_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
        if (this.role === 'transport') {
            return { "id": 0, "type": 30000, params: ['console_media/transport_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
        if (this.role === 'relay') {
            return { "id": 0, "type": 30000, params: ['console_media/relay_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
        if (this.role === 'coordinate') {
            return { "id": 0, "type": 30000, params: ['console_media/coordinate_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
        return { "id": 0, "type": 30000, params: ['console_media/search_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
    }
    // $rawfile 使用字面量路径，避免动态拼接资源名在 ArkTS 编译期的限制。
    private frameResource(): Resource {
        if (this.role === 'transport') {
            switch (this.frameIndex) {
                case 0: return { "id": 0, "type": 30000, params: ['console_media/transport_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 1: return { "id": 0, "type": 30000, params: ['console_media/transport_001.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 2: return { "id": 0, "type": 30000, params: ['console_media/transport_002.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 3: return { "id": 0, "type": 30000, params: ['console_media/transport_003.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 4: return { "id": 0, "type": 30000, params: ['console_media/transport_004.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 5: return { "id": 0, "type": 30000, params: ['console_media/transport_005.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 6: return { "id": 0, "type": 30000, params: ['console_media/transport_006.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 7: return { "id": 0, "type": 30000, params: ['console_media/transport_007.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 8: return { "id": 0, "type": 30000, params: ['console_media/transport_008.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 9: return { "id": 0, "type": 30000, params: ['console_media/transport_009.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 10: return { "id": 0, "type": 30000, params: ['console_media/transport_010.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                default: return { "id": 0, "type": 30000, params: ['console_media/transport_011.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            }
        }
        if (this.role === 'relay') {
            switch (this.frameIndex) {
                case 0: return { "id": 0, "type": 30000, params: ['console_media/relay_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 1: return { "id": 0, "type": 30000, params: ['console_media/relay_001.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 2: return { "id": 0, "type": 30000, params: ['console_media/relay_002.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 3: return { "id": 0, "type": 30000, params: ['console_media/relay_003.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 4: return { "id": 0, "type": 30000, params: ['console_media/relay_004.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 5: return { "id": 0, "type": 30000, params: ['console_media/relay_005.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 6: return { "id": 0, "type": 30000, params: ['console_media/relay_006.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 7: return { "id": 0, "type": 30000, params: ['console_media/relay_007.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 8: return { "id": 0, "type": 30000, params: ['console_media/relay_008.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 9: return { "id": 0, "type": 30000, params: ['console_media/relay_009.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 10: return { "id": 0, "type": 30000, params: ['console_media/relay_010.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                default: return { "id": 0, "type": 30000, params: ['console_media/relay_011.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            }
        }
        if (this.role === 'coordinate') {
            switch (this.frameIndex) {
                case 0: return { "id": 0, "type": 30000, params: ['console_media/coordinate_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 1: return { "id": 0, "type": 30000, params: ['console_media/coordinate_001.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 2: return { "id": 0, "type": 30000, params: ['console_media/coordinate_002.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 3: return { "id": 0, "type": 30000, params: ['console_media/coordinate_003.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 4: return { "id": 0, "type": 30000, params: ['console_media/coordinate_004.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 5: return { "id": 0, "type": 30000, params: ['console_media/coordinate_005.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 6: return { "id": 0, "type": 30000, params: ['console_media/coordinate_006.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 7: return { "id": 0, "type": 30000, params: ['console_media/coordinate_007.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 8: return { "id": 0, "type": 30000, params: ['console_media/coordinate_008.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 9: return { "id": 0, "type": 30000, params: ['console_media/coordinate_009.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 10: return { "id": 0, "type": 30000, params: ['console_media/coordinate_010.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                default: return { "id": 0, "type": 30000, params: ['console_media/coordinate_011.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            }
        }
        if (this.role === 'scout') {
            switch (this.frameIndex) {
                case 0: return { "id": 0, "type": 30000, params: ['console_media/fire_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 1: return { "id": 0, "type": 30000, params: ['console_media/fire_001.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 2: return { "id": 0, "type": 30000, params: ['console_media/fire_002.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 3: return { "id": 0, "type": 30000, params: ['console_media/fire_003.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 4: return { "id": 0, "type": 30000, params: ['console_media/fire_004.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 5: return { "id": 0, "type": 30000, params: ['console_media/fire_005.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 6: return { "id": 0, "type": 30000, params: ['console_media/fire_006.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 7: return { "id": 0, "type": 30000, params: ['console_media/fire_007.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 8: return { "id": 0, "type": 30000, params: ['console_media/fire_008.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 9: return { "id": 0, "type": 30000, params: ['console_media/fire_009.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                case 10: return { "id": 0, "type": 30000, params: ['console_media/fire_010.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
                default: return { "id": 0, "type": 30000, params: ['console_media/fire_011.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            }
        }
        switch (this.frameIndex) {
            case 0: return { "id": 0, "type": 30000, params: ['console_media/search_000.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 1: return { "id": 0, "type": 30000, params: ['console_media/search_001.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 2: return { "id": 0, "type": 30000, params: ['console_media/search_002.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 3: return { "id": 0, "type": 30000, params: ['console_media/search_003.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 4: return { "id": 0, "type": 30000, params: ['console_media/search_004.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 5: return { "id": 0, "type": 30000, params: ['console_media/search_005.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 6: return { "id": 0, "type": 30000, params: ['console_media/search_006.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 7: return { "id": 0, "type": 30000, params: ['console_media/search_007.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 8: return { "id": 0, "type": 30000, params: ['console_media/search_008.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 9: return { "id": 0, "type": 30000, params: ['console_media/search_009.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            case 10: return { "id": 0, "type": 30000, params: ['console_media/search_010.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
            default: return { "id": 0, "type": 30000, params: ['console_media/search_011.jpg'], "bundleName": "com.ache.aeromesh", "moduleName": "entry" };
        }
    }
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width('100%');
            Stack.height('100%');
            Stack.backgroundColor('#060d17');
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.useVideo) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Video.create({
                            src: this.videoSource(),
                            previewUri: this.previewSource(),
                            controller: this.videoController
                        });
                        Video.width('100%');
                        Video.height('100%');
                        Video.autoPlay(true);
                        Video.loop(true);
                        Video.controls(false);
                        Video.muted(true);
                        Video.objectFit(ImageFit.Cover);
                        Video.onError((err: BusinessError): void => {
                            // 某些板卡若没有可用的 H.264 解码器，自动回退到同角色连续帧循环。
                            this.videoFailed = true;
                            this.useVideo = false;
                        });
                    }, Video);
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Image.create(this.frameResource());
                        Image.width('100%');
                        Image.height('100%');
                        Image.objectFit(ImageFit.Cover);
                        Image.interpolation(ImageInterpolation.Medium);
                    }, Image);
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.videoFailed && !this.useVideo) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('视频解码不可用，已回退至连续帧');
                        Text.fontSize(8);
                        Text.fontColor('#ffd98a');
                        Text.padding({ left: 6, right: 6, top: 3, bottom: 3 });
                        Text.backgroundColor('#cc231407');
                        Text.borderRadius(4);
                        Text.position({ x: 10, y: 34 });
                    }, Text);
                    Text.pop();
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
