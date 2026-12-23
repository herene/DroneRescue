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
  Want
};
