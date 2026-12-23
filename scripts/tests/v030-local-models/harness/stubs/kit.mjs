// v0.3 shadow-only native OpenHarmony stubs. Never shipped or bundled into the HAP.
export const common = {};
export const hilog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, fatal: () => {} };
export class BusinessError extends Error { code = 0; }
export const preferences = {};
export const abilityAccessCtrl = {};
export const bundleManager = {};
export const deviceInfo = {};
export const window = {};
export const router = {};
export const promptAction = {};
export const UIAbility = class UIAbility {};
export const Want = class Want {};
// TaskSimulator statically imports the OpenHarmony transport; tests must inject fake
// transports into VisionClient/QwenLocalModelBackend instead of using this stub.
export const http = {
  RequestMethod: { GET: 'GET', POST: 'POST' },
  HttpDataType: { STRING: 'STRING' },
  createHttp: () => {
    throw new Error('http stub is not callable in the v0.3 pure shadow');
  }
};
export default { common, hilog, BusinessError, preferences, abilityAccessCtrl, bundleManager, deviceInfo, window, router, promptAction, UIAbility, Want, http };
