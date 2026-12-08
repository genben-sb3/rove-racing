// Particle effects (smoke, dust, sparks) and skid marks, all pooled with hard limits.
import * as THREE from 'three';

export class Particles {
  constructor(scene, max = 380) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.baseAlpha = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 500 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying float vA; varying vec3 vC; uniform float uScale;
        void main(){ vA = alpha; vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size*uScale/max(0.5,-mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC;
        void main(){ float d = length(gl_PointCoord-vec2(0.5)); float a = smoothstep(0.5,0.05,d)*vA; if(a<0.01) discard; gl_FragColor = vec4(vC,a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.scene = scene;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -100;
    this.floor = new Float32Array(max);   // ground height under each particle (hills)
  }

  emit(x, y, z, vx, vy, vz, color, size, life, grow = 1, alpha = 0.5, grav = 0, floor = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.floor[i] = floor;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y + floor; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    const c = color;
    this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
    this.life[i] = life; this.maxLife[i] = life;
    this.baseSize[i] = size; this.size[i] = size; this.grow[i] = grow;
    this.baseAlpha[i] = alpha; this.alpha[i] = alpha; this.grav[i] = grav;
  }

  update(dt, camera, viewportHeight) {
    const { pos, vel, life, maxLife, size, alpha, baseSize, baseAlpha, grow, grav } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { if (alpha[i] !== 0) { alpha[i] = 0; pos[i * 3 + 1] = -100; } continue; }
      life[i] -= dt;
      const t = 1 - Math.max(0, life[i]) / maxLife[i];
      vel[i * 3 + 1] -= grav[i] * dt;
      const drag = Math.max(0, 1 - 1.6 * dt);
      vel[i * 3] *= drag; vel[i * 3 + 2] *= drag;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] = Math.max(this.floor[i] + 0.03, pos[i * 3 + 1] + vel[i * 3 + 1] * dt); pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      size[i] = baseSize[i] * (1 + grow[i] * t);
      alpha[i] = baseAlpha[i] * (1 - t) * (t < 0.1 ? t * 10 : 1);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
    this.mat.uniforms.uScale.value = viewportHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  clear() { this.life.fill(0); }
  dispose() { this.scene.remove(this.points); this.geo.dispose(); this.mat.dispose(); }
}

export class SkidMarks {
  constructor(scene, max = 700) {
    this.max = max;
    this.cursor = 0;
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 });
    this.mesh = new THREE.InstancedMesh(g, this.mat, max);
    this.mesh.frustumCulled = false;
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, m);
    scene.add(this.mesh);
    this.scene = scene;
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3();
    this.last = new Map();
  }

  add(key, x, z, y = 0) {
    const prev = this.last.get(key);
    if (!prev) { this.last.set(key, { x, z }); return; }
    const dx = x - prev.x, dz = z - prev.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.6) return;
    if (d > 6) { prev.x = x; prev.z = z; return; }
    this.e.set(0, Math.atan2(dx, dz), 0);
    this.q.setFromEuler(this.e);
    this.v.set((x + prev.x) / 2, y + 0.045, (z + prev.z) / 2);
    this.s.set(0.34, 1, d + 0.08);
    this.m4.compose(this.v, this.q, this.s);
    this.mesh.setMatrixAt(this.cursor, this.m4);
    this.cursor = (this.cursor + 1) % this.max;
    this.mesh.instanceMatrix.needsUpdate = true;
    prev.x = x; prev.z = z;
  }
  release(key) { this.last.delete(key); }

  clear() {
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, m);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.last.clear();
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

const SMOKE = new THREE.Color('#d9dde2');
const DUST_GRASS = new THREE.Color('#6d8a45');
const DUST_GRAVEL = new THREE.Color('#c9b07a');
const SPARK = new THREE.Color('#ffb347');
const SPARK2 = new THREE.Color('#fff2c4');
const SPRAY = new THREE.Color('#cfd8e0');

/** Spawns effects for cars each frame, with per-car distance culling. */
export class CarEffects {
  constructor(scene) {
    this.particles = new Particles(scene);
    this.skids = new SkidMarks(scene);
    this.acc = new Map();
  }

  update(dt, cars, camPos) {
    for (const car of cars) {
      const dx = car.x - camPos.x, dz = car.z - camPos.z;
      const near = dx * dx + dz * dz < 140 * 140;
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      const rx = -fz, rz = fx;
      const rearX = car.x - fx * 1.75, rearZ = car.z - fz * 1.75;
      const onTarmac = car.surface === 'asphalt' || car.surface === 'pit' || car.surface === 'curb';
      // skid marks + tyre smoke
      if (car.slide > 0.45 && onTarmac && car.speed > 8) {
        const cy = car.y || 0;
        this.skids.add(car.id + 'L', rearX + rx * 0.8, rearZ + rz * 0.8, cy);
        this.skids.add(car.id + 'R', rearX - rx * 0.8, rearZ - rz * 0.8, cy);
        if (near) {
          const a = (this.acc.get(car.id) || 0) + dt * (car.isPlayer ? 45 : 18) * car.slide;
          let n = Math.floor(a);
          this.acc.set(car.id, a - n);
          while (n-- > 0) {
            const side = Math.random() < 0.5 ? 1 : -1;
            this.particles.emit(rearX + rx * 0.8 * side, 0.25, rearZ + rz * 0.8 * side, car.vx * 0.2 + (Math.random() - 0.5), 0.6 + Math.random() * 0.6, car.vz * 0.2 + (Math.random() - 0.5), SMOKE, 1.6, 0.9 + Math.random() * 0.5, 2.6, 0.38, 0, car.y || 0);
          }
        }
      } else { this.skids.release(car.id + 'L'); this.skids.release(car.id + 'R'); }
      // spray on a wet road
      if (near && (car.wet || 0) > 0.2 && onTarmac && car.speed > 14) {
        const a = (this.acc.get(car.id + 'w') || 0) + dt * Math.min(70, car.speed * 0.9) * (car.wet || 0);
        let n = Math.floor(a);
        this.acc.set(car.id + 'w', a - n);
        while (n-- > 0) {
          const side = Math.random() < 0.5 ? 1 : -1;
          this.particles.emit(rearX + rx * 0.9 * side, 0.2, rearZ + rz * 0.9 * side, car.vx * 0.35 + (Math.random() - 0.5) * 2, 1.2 + Math.random() * 2.2, car.vz * 0.35 + (Math.random() - 0.5) * 2, SPRAY, 1.3, 0.55 + Math.random() * 0.4, 2.4, 0.3, 1.5, car.y || 0);
        }
      }
      // dust / grass / gravel spray
      if (near && (car.surface === 'grass' || car.surface === 'gravel') && car.speed > 9) {
        const a = (this.acc.get(car.id + 'd') || 0) + dt * Math.min(60, car.speed * 1.2);
        let n = Math.floor(a);
        this.acc.set(car.id + 'd', a - n);
        const col = car.surface === 'grass' ? DUST_GRASS : DUST_GRAVEL;
        while (n-- > 0) {
          const side = Math.random() < 0.5 ? 1 : -1;
          this.particles.emit(rearX + rx * 0.8 * side, 0.15, rearZ + rz * 0.8 * side, car.vx * 0.15 + (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2.5, car.vz * 0.15 + (Math.random() - 0.5) * 3, col, 1.1, 0.7 + Math.random() * 0.5, 1.8, 0.5, 4, car.y || 0);
        }
      }
    }
  }

  sparks(x, z, strength, dirX = 0, dirZ = 0, y0 = 0) {
    const n = Math.min(26, 6 + Math.floor(strength * 1.2));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 8;
      this.particles.emit(x, 0.3 + Math.random() * 0.4, z, Math.cos(a) * s + dirX * 0.3, 1.5 + Math.random() * 4, Math.sin(a) * s + dirZ * 0.3, Math.random() < 0.5 ? SPARK : SPARK2, 0.28, 0.35 + Math.random() * 0.35, -0.3, 1, 14, y0);
    }
    for (let i = 0; i < 3; i++) this.particles.emit(x, 0.5, z, (Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2, SMOKE, 1.4, 1.1, 2.4, 0.3, 0, y0);
  }

  reset() { this.particles.clear(); this.skids.clear(); this.acc.clear(); }
  render(dt, camera, h) { this.particles.update(dt, camera, h); }
  dispose() { this.particles.dispose(); this.skids.dispose(); }
}
