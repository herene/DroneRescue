// verifier-v020 independent harness: native OpenHarmony kit stubs.
// Only used inside the Node shadow build under tmp; never shipped or bundled into the HAP.
export const common = {};
export const hilog = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  fatal: () => {}
};
export class BusinessError extends Error {
  code = 0;
}
export const abilityAccessCtrl = {};
export const bundleManager = {};
export const deviceInfo = {};
export const window = {};
export const router = {};
export const promptAction = {};
export const UIAbility = class UIAbility {};
export const Want = class Want {};
// v0.3.0: TaskSimulator now statically imports the OpenHarmony HTTP transport for the local
// Qwen/vision side-channel. Pure v0.2 tests never call it; this placeholder only satisfies
// the ESM named import during shadow linking.
export const http = {
  RequestMethod: { GET: 'GET', POST: 'POST' },
  HttpDataType: { STRING: 'STRING' },
  createHttp: () => {
    throw new Error('http stub is not callable in the pure v0.2 shadow');
  }
};
export default {
  common,
  hilog,
  BusinessError,
  abilityAccessCtrl,
  bundleManager,
  deviceInfo,
  window,
  router,
  promptAction,
  UIAbility,
  Want,
  http
};
