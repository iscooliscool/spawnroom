// Moving the camera around while you edit: WASD to fly, right mouse to look, scroll towards the cursor.
import * as THREE from 'three';
import { bounds, clamp } from '../core/geometry.js';
import { store } from '../core/store.js';

const V3 = THREE.Vector3, MOVE = { KeyW: 'f', KeyS: 'b', KeyA: 'l', KeyD: 'r', KeyE: 'u', KeyQ: 'd', ArrowUp: 'f', ArrowDown: 'b', ArrowLeft: 'l', ArrowRight: 'r' };
export const isMoveKey = code => code in MOVE;

export class Navigator {
  constructor(view) { this.view = view; this.down = new Set(); this.vel = new V3(); this.glide = new V3(); this.looking = false; this.fast = false; }
  key(code, on) { if (/^Shift/.test(code)) this.fast = on; else if (on) this.down.add(MOVE[code]); else this.down.delete(MOVE[code]); if (on) { this.view.fly = null; this.view.touch(); } }
  stop() { this.down.clear(); this.fast = false; this.vel.set(0, 0, 0); this.glide.set(0, 0, 0); }
  get busy() { return this.down.size > 0 || this.vel.lengthSq() > 1e-6 || this.glide.lengthSq() > 1e-7; }
  dir() { return this.view.camera.getWorldDirection(new V3()); }

  /** How far away the thing on a ray is, so moves are small up close and big from far off. */
  reach(ray) {
    const v = this.view; v.ray.ray.copy(ray); const roots = [...[...v.items.values()].filter(e => e.group.visible).map(e => e.group), ...(v.room ? [...v.room.walls.filter(w => w.group.visible).map(w => w.group), v.room.floor] : [])];
    const hit = v.ray.intersectObjects(roots, true).find(h => h.object.userData.item || h.object.userData.pick); if (hit) return hit.distance;
    const ground = ray.intersectPlane(new THREE.Plane(new V3(0, 1, 0), 0), new V3()); return clamp(ground ? ground.distanceTo(ray.origin) : 6, 0.5, 25);
  }
  /** Puts the point you orbit around on whatever is in the middle of the screen. The picture doesn't move. */
  retarget() { const c = this.view.camera; c.updateMatrixWorld(); const d = this.dir(); this.view.controls.target.copy(c.position).addScaledVector(d, clamp(this.reach(new THREE.Ray(c.position.clone(), d)), 0.8, 30)); }

  look(mx, my) {
    const v = this.view, c = v.camera, d = this.dir(), k = 0.0032 * (v.app.settings.lookSpeed || 1), yaw = Math.atan2(d.x, -d.z) + mx * k, pitch = clamp(Math.asin(clamp(d.y, -1, 1)) - my * k, -1.45, 1.45), far = Math.max(0.8, c.position.distanceTo(v.controls.target));
    v.controls.target.set(c.position.x + Math.sin(yaw) * Math.cos(pitch) * far, c.position.y + Math.sin(pitch) * far, c.position.z - Math.cos(yaw) * Math.cos(pitch) * far); c.lookAt(v.controls.target); c.updateMatrixWorld(); v.touch();
  }
  wheel(ev) {
    const v = this.view; v.fly = null; const px = ev.deltaY * (ev.deltaMode === 1 ? 33 : 1);
    if (this.looking) { v.app.setMoveSpeed((v.app.settings.moveSpeed || 1) * (px < 0 ? 1.15 : 1 / 1.15)); return; }
    v.camera.updateMatrixWorld(); const ray = v.cast(ev).ray.clone(), far = this.reach(ray), amount = 1 - Math.exp(-Math.min(300, Math.abs(px)) * (ev.ctrlKey ? 0.01 : 0.0022)), step = Math.max(far * amount, 0.12);
    this.glide.addScaledVector(ray.direction, px < 0 ? step : -step); v.touch();
  }

  /** Runs every frame. Returns true while the camera is moving. */
  step(dt) {
    if (!this.busy) return false;
    const v = this.view, c = v.camera, k = this.down, wish = new V3(), d = this.dir();
    if (k.size) {
      // holding the right mouse button flies where you look; otherwise you glide level, like sliding a map
      const f = d.clone(); if (!this.looking) { f.y = 0; if (f.lengthSq() < 0.02) f.set(0, 1, 0).applyQuaternion(c.quaternion).setY(0); } f.normalize();
      const r = new V3(1, 0, 0).applyQuaternion(c.quaternion).setY(0).normalize(), n = (a, b) => (k.has(a) ? 1 : 0) - (k.has(b) ? 1 : 0);
      wish.addScaledVector(f, n('f', 'b')).addScaledVector(r, n('r', 'l')); wish.y += n('u', 'd');
      const size = clamp(c.position.distanceTo(v.controls.target) / 5, 0.55, 2.4); if (wish.lengthSq()) wish.normalize().multiplyScalar(3 * size * (v.app.settings.moveSpeed || 1) * (this.fast ? 2.6 : 1));
    }
    this.vel.lerp(wish, v.app.reduced ? 1 : 1 - Math.exp(-dt * 13)); if (!k.size && this.vel.lengthSq() < 1e-4) this.vel.set(0, 0, 0);
    const part = v.app.reduced ? 1 : 1 - Math.exp(-dt * 15), move = this.vel.clone().multiplyScalar(dt).addScaledVector(this.glide, part); this.glide.multiplyScalar(1 - part); if (this.glide.lengthSq() < 1e-6) this.glide.set(0, 0, 0);
    // stay near the room, and never go under the floor
    const b = bounds(store.project.room.points), p = c.position, to = new V3(clamp(p.x + move.x, Math.min(p.x, b.x0 - 14), Math.max(p.x, b.x1 + 14)), clamp(p.y + move.y, 0.12, Math.max(p.y, 24)), clamp(p.z + move.z, Math.min(p.z, b.y0 - 14), Math.max(p.z, b.y1 + 14))), did = to.sub(p);
    c.position.add(did); v.controls.target.add(did); c.updateMatrixWorld(); v.touch(); return true;
  }
}
