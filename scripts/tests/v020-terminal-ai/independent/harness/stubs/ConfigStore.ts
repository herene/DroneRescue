// verifier-v020 independent shadow stub for common/ConfigStore (native preferences not available in Node).
export const configStore = {
  async loadConfig(_ctx: any): Promise<any> {
    const cfg = (globalThis as any).__fakeConfig;
    if (cfg === undefined) {
      throw new Error('fake ConfigStore: no __fakeConfig set');
    }
    return JSON.parse(JSON.stringify(cfg));
  },
  async saveConfig(_ctx: any, cfg: any): Promise<void> {
    const g = globalThis as any;
    if (!Array.isArray(g.__savedConfigs)) {
      g.__savedConfigs = [];
    }
    g.__savedConfigs.push(JSON.parse(JSON.stringify(cfg)));
  }
};
export default { configStore };
