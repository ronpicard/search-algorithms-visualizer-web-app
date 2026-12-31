// Binary min-heap on (k1, k2, insertion order). Stale entries are left in place
// and skipped by the caller ("lazy deletion").
export class Heap {
  constructor() { this.a = []; this.seq = 0; }
  get size() { return this.a.length; }
  peek() { return this.a[0]; }
  push(k1, k2, v, g = 0) {
    const a = this.a, e = { k1, k2, s: this.seq++, v, g };
    let i = a.length;
    a.push(e);
    while (i) { const p = (i - 1) >> 1; if (!less(e, a[p])) break; a[i] = a[p]; i = p; }
    a[i] = e;
  }
  pop() {
    const a = this.a, top = a[0], e = a.pop();
    if (a.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && less(a[c + 1], a[c])) c++;
        if (!less(a[c], e)) break;
        a[i] = a[c]; i = c;
      }
      a[i] = e;
    }
    return top;
  }
}
const less = (a, b) => a.k1 !== b.k1 ? a.k1 < b.k1 : a.k2 !== b.k2 ? a.k2 < b.k2 : a.s < b.s;
