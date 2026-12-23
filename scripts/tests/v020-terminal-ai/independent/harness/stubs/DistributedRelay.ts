// verifier-v020 independent shadow stub for service/DistributedRelay.
export class DistributedRelay {
  calls: Array<{ m: string; a: Array<any> }> = [];
  cbPeers: any = null;
  cbNotice: any = null;
  cbCard: any = null;

  constructor() {
    const g = globalThis as any;
    if (!Array.isArray(g.__fakeRelays)) {
      g.__fakeRelays = [];
    }
    g.__fakeRelays.push(this);
  }

  onPeersChange(cb: any): void { this.cbPeers = cb; }
  onNotice(cb: any): void { this.cbNotice = cb; }
  onRescueCardReceived(cb: any): void { this.cbCard = cb; }

  startDiscover(): void { this.calls.push({ m: 'startDiscover', a: [] }); }
  stopDiscover(): void { this.calls.push({ m: 'stopDiscover', a: [] }); }
  async bindPeer(id: string): Promise<void> { this.calls.push({ m: 'bindPeer', a: [id] }); }
  async sendRescueCard(targetId: string, card: any): Promise<boolean> {
    this.calls.push({ m: 'sendRescueCard', a: [targetId, structuredClone(card)] });
    return true;
  }

  // --- test drivers ---
  emitCard(card: any): void { if (this.cbCard !== null) { this.cbCard(structuredClone(card)); } }
  emitPeers(peers: Array<any>): void { if (this.cbPeers !== null) { this.cbPeers(structuredClone(peers)); } }
  emitNotice(text: string): void { if (this.cbNotice !== null) { this.cbNotice(text); } }
}
export default { DistributedRelay };
