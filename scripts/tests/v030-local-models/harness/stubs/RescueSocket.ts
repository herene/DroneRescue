// verifier-v020 independent shadow stub for service/RescueSocket.
// It records every outbound call and lets a test play PC callbacks synchronously.
export class RescueSocket {
  connected: boolean = false;
  calls: Array<{ m: string; a: Array<any> }> = [];
  cbConn: any = null;
  cbCommand: any = null;
  cbReset: any = null;
  cbFleet: any = null;

  constructor() {
    const g = globalThis as any;
    if (!Array.isArray(g.__rescueSockets)) {
      g.__rescueSockets = [];
    }
    g.__rescueSockets.push(this);
  }

  onConnectionChange(cb: any): void { this.cbConn = cb; }
  onCommand(cb: any): void { this.cbCommand = cb; }
  onReset(cb: any): void { this.cbReset = cb; }
  onFleetSummary(cb: any): void { this.cbFleet = cb; }

  async connect(cfg: any): Promise<void> {
    this.calls.push({ m: 'connect', a: [JSON.parse(JSON.stringify(cfg))] });
    if ((globalThis as any).__autoConnect === true) {
      this.connected = true;
      if (this.cbConn !== null) {
        this.cbConn(true, 'fake-socket');
      }
    }
  }

  disconnect(): void {
    this.calls.push({ m: 'disconnect', a: [] });
    this.connected = false;
  }

  isConnected(): boolean { return this.connected; }

  sendStatus(msg: any): void { this.calls.push({ m: 'sendStatus', a: [structuredClone(msg)] }); }
  sendPersonFound(msg: any): void { this.calls.push({ m: 'sendPersonFound', a: [structuredClone(msg)] }); }
  sendFireDetected(msg: any): void { this.calls.push({ m: 'sendFireDetected', a: [structuredClone(msg)] }); }
  sendRelayReady(msg: any): void { this.calls.push({ m: 'sendRelayReady', a: [structuredClone(msg)] }); }
  sendTaskResult(msg: any): void { this.calls.push({ m: 'sendTaskResult', a: [structuredClone(msg)] }); }
  send(msg: any): void { this.calls.push({ m: 'send', a: [structuredClone(msg)] }); }

  // --- test drivers ---
  emitCommand(cmd: any): void { if (this.cbCommand !== null) { this.cbCommand(cmd); } }
  emitReset(msg: any): void { if (this.cbReset !== null) { this.cbReset(msg); } }
  emitFleet(msg: any): void { if (this.cbFleet !== null) { this.cbFleet(msg); } }
  emitConnection(connected: boolean, info: string = ''): void {
    this.connected = connected;
    if (this.cbConn !== null) { this.cbConn(connected, info); }
  }
  sent(): Array<any> { return this.calls.filter((c) => c.m.indexOf('send') === 0).map((c) => c.a[0]); }
  sentBy(m: string): Array<any> { return this.calls.filter((c) => c.m === m).map((c) => c.a[0]); }
  clearCalls(): void { this.calls = []; }
}
export default { RescueSocket };
