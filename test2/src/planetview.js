// The planet as the player sees it: a cube-sphere quadtree of terrain patches around the camera (fine near, coarse far, hidden past the horizon),
// merged into one dynamic mesh for the renderer. Patches over the real island are skipped triangle by triangle, so the island's own mesh
// is the only thing drawn there. Patches are cheap (about half a millisecond each), so they are built on the main thread a few per frame.
import { PLANET, CENTRE, MAX_LEVEL, PATCH_N, PATCH_VERTS, patchArc, patchData, patchIndices, cubeDir } from './planet.js';

const R = PLANET.R, K = 2.4, MAXP = 520, PER_FRAME = 6;
const TRIS = PATCH_N * PATCH_N * 6 + 4 * PATCH_N * 12;                    // indices per patch, before island culling
export const PLANET_VERT_CAP = MAXP * PATCH_VERTS;
export const PLANET_INDEX_CAP = MAXP * TRIS;

export class PlanetView {
  constructor(mesh) {
    this.mesh = mesh; this.nodes = new Map(); this.vbuf = new Float32Array(PLANET_VERT_CAP * 9); this.ibuf = new Uint32Array(PLANET_INDEX_CAP);
    this.queue = []; this.visible = []; this.sig = ''; this.t = 0; this.built = 0; this.lastCam = [1e9, 1e9, 1e9]; this.dirty = true;
    this.roots = [0, 1, 2, 3, 4, 5].map(f => this._node(f, 0, 0, 0));
  }
  _node(face, level, i, j) {
    const key = face + '/' + level + '/' + i + '/' + j; let n = this.nodes.get(key); if (n) return n;
    const m = 1 << level, c = cubeDir(face, -1 + (2 * i + 1) / m, -1 + (2 * j + 1) / m, [0, 0, 0]);
    n = { key, face, level, i, j, c, data: null, queued: false, used: 0, size: patchArc(level) };
    this.nodes.set(key, n); return n;
  }
  /** Update for a camera at (x, y, z) in game coordinates. Returns the number of patches shown. */
  update(x, y, z, dt) {
    this.t += dt;
    const vx = x - CENTRE[0], vy = y - CENTRE[1], vz = z - CENTRE[2], rc = Math.hypot(vx, vy, vz), cx = vx / rc, cy = vy / rc, cz = vz / rc;
    const horizon = rc > R ? Math.acos(R / rc) : 0, alt = Math.max(rc - R, 1);
    // build a few of the patches asked for last time, nearest first
    for (let b = 0; b < PER_FRAME && this.queue.length; b++) {
      let bi = 0, bd = 1e18; for (let k = 0; k < this.queue.length; k++) if (this.queue[k].d < bd) { bd = this.queue[k].d; bi = k; }
      const nd = this.queue.splice(bi, 1)[0].n; nd.queued = false; nd.data = patchData(nd.face, nd.level, nd.i, nd.j); this.built++; this.dirty = true;
    }
    // only reselect when the camera has moved enough to matter (or patches arrived)
    const moved = Math.hypot(x - this.lastCam[0], y - this.lastCam[1], z - this.lastCam[2]);
    if (moved < Math.min(alt * .05, 400) && !this.dirty && this.visible.length) return this.visible.length;
    this.lastCam = [x, y, z]; this.dirty = false;
    for (const q of this.queue) q.n.queued = false;
    this.queue.length = 0;
    const out = [];
    const visit = (n, o) => {
      const ang = Math.acos(Math.min(1, n.c[0] * cx + n.c[1] * cy + n.c[2] * cz)), rad = n.size * .75 / R;
      if (ang - rad > horizon + .02) return true;                           // behind the horizon
      const px = CENTRE[0] + n.c[0] * R - x, py = CENTRE[1] + n.c[1] * R - y, pz = CENTRE[2] + n.c[2] * R - z, d = Math.max(Math.hypot(px, py, pz) - n.size * .75, alt * .8);
      const split = n.level < MAX_LEVEL && d < K * n.size;
      if (!split) { this._want(n, d); if (n.data) { n.used = this.t; o.push(n); return true; } return false; }
      const tmp = []; let ok = true;
      for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) ok = visit(this._node(n.face, n.level + 1, n.i * 2 + di, n.j * 2 + dj), tmp) && ok;
      if (ok) { for (const t of tmp) o.push(t); return true; }
      this._want(n, d * .5); if (n.data) { n.used = this.t; o.push(n); return true; }
      for (const t of tmp) o.push(t); return false;
    };
    for (const r of this.roots) visit(r, out);
    if (out.length > MAXP) { out.sort((a, b) => a.level - b.level); out.length = MAXP; }
    const sig = out.map(n => n.key).join(',');
    this.visible = out;
    if (sig !== this.sig) { this.sig = sig; this._merge(); }
    this._evict();
    return out.length;
  }
  _want(n, d) { if (!n.data && !n.queued) { n.queued = true; this.queue.push({ n, d }); } }
  _merge() {
    let v = 0, ix = 0; const vb = this.vbuf, ib = this.ibuf;
    for (const n of this.visible) {
      const dt = n.data, base = v; vb.set(dt.verts, v * 9); v += PATCH_VERTS;
      const tpl = patchIndices(dt.flip), f = dt.flags;
      for (let t = 0; t < tpl.length; t += 3) { const a = tpl[t], b = tpl[t + 1], c = tpl[t + 2]; if (f[a] && f[b] && f[c]) continue; ib[ix++] = base + a; ib[ix++] = base + b; ib[ix++] = base + c; }
    }
    this.mesh.write(vb, v, ix); this.mesh.setIndices(ib, ix);
  }
  _evict() {                                                                // forget patches nobody has looked at for a while
    if (this.nodes.size < 1500) return;
    for (const [k, n] of this.nodes) if (n.level > 2 && this.t - n.used > 20) this.nodes.delete(k);
  }
}
