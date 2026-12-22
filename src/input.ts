import { clamp } from './sim/terrain';

/** Keyboard, gamepad and touch blended into smooth analogue axes. */
export class Input {
  down = new Set<string>(); pitch = 0; roll = 0; yaw = 0; brake = 0; thr = 0; invert = false; stick = { x: 0, y: 0, on: false }; tBrake = false; tRev = false; look = { x: 0, y: 0, drag: false, idle: 9 }; zoom = 1; private pads = new Set<number>(); usingPad = false; thrAbs: number | null = null;
  onKey: (k: string, shift: boolean) => void = () => {};
  constructor(el: HTMLElement) {
    addEventListener('keydown', e => { if ((e.target as HTMLElement)?.matches?.('input,select')) return; const k = e.key === ' ' ? 'space' : e.key.toLowerCase(); if (['space', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'tab', 'pageup', 'pagedown'].includes(k) && !(e.target as HTMLElement)?.matches?.('button')) e.preventDefault(); if (e.metaKey || e.ctrlKey) return; if (!this.down.has(k)) this.onKey(k, e.shiftKey); this.down.add(k); });
    addEventListener('keyup', e => this.down.delete(e.key === ' ' ? 'space' : e.key.toLowerCase())); addEventListener('blur', () => this.down.clear());
    let id = -1, lx = 0, ly = 0; el.addEventListener('pointerdown', e => { id = e.pointerId; lx = e.clientX; ly = e.clientY; this.look.drag = true; }); addEventListener('pointermove', e => { if (e.pointerId !== id) return; this.look.x += (e.clientX - lx) * 0.0042; this.look.y = clamp(this.look.y + (e.clientY - ly) * 0.0036, -1.2, 1.2); lx = e.clientX; ly = e.clientY; this.look.idle = 0; }); const up = (e: PointerEvent) => { if (e.pointerId === id) { id = -1; this.look.drag = false; } }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => { this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.0008), 0.45, 2.6); }, { passive: true });
  }
  has(...k: string[]) { return k.some(x => this.down.has(x)); }
  update(dt: number) {
    let p = (this.has('s', 'arrowdown') ? 1 : 0) - (this.has('w', 'arrowup') ? 1 : 0), r = (this.has('d', 'arrowright') ? 1 : 0) - (this.has('a', 'arrowleft') ? 1 : 0), y = (this.has('e') ? 1 : 0) - (this.has('q') ? 1 : 0), t = (this.has('r', 'pageup', '=', '+') ? 1 : 0) - (this.has('f', 'pagedown', '-') ? 1 : 0), b = this.has('space') || this.tBrake ? 1 : 0;
    if (this.invert) p = -p; const ramp = (c: number, g: number) => { const k = g === 0 || Math.sign(g) !== Math.sign(c) ? 7 : 2.6; return c + clamp(g - c, -k * dt, k * dt); };
    this.pitch = ramp(this.pitch, p); this.roll = ramp(this.roll, r); this.yaw = ramp(this.yaw, y);
    if (this.stick.on) { this.pitch = curve(this.stick.y) * (this.invert ? -1 : 1); this.roll = curve(this.stick.x); }
    const g = navigator.getGamepads?.()[0]; if (g?.connected) { const d = (v: number) => (Math.abs(v) < 0.09 ? 0 : v); const px = d(g.axes[0] ?? 0), py = d(g.axes[1] ?? 0); if (px || py) this.usingPad = true; if (px || py || this.usingPad) { if (!p && !this.stick.on) this.pitch = curve(py) * (this.invert ? -1 : 1); if (!r && !this.stick.on) this.roll = curve(px); } t += (g.buttons[7]?.value ?? 0) - (g.buttons[6]?.value ?? 0); if (g.buttons[1]?.pressed) b = 1; const rx = d(g.axes[2] ?? 0), ry = d(g.axes[3] ?? 0); if (rx || ry) { this.look.x += rx * dt * 2; this.look.y = clamp(this.look.y + ry * dt * 1.6, -1.2, 1.2); this.look.idle = 0; }
      const map: Record<number, string> = { 0: 'g', 2: 'v', 3: 'c', 4: 'x', 5: 'v', 8: 'z', 9: 'escape', 12: 'b', 13: 'p', 14: 'l', 15: 'enter' }; g.buttons.forEach((q, i) => { if (q.pressed && !this.pads.has(i)) { this.pads.add(i); if (map[i]) this.onKey(map[i], false); } else if (!q.pressed) this.pads.delete(i); }); }
    this.thr = t; this.brake = b; this.look.idle += dt;
  }
}
const curve = (v: number) => Math.sign(v) * Math.abs(v) ** 1.5;
