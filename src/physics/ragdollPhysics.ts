import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { ARENA_HALF_SIZE, ARENA_RAMPS } from '../game/arenaMap';
import { STATIC_COLLISION_WORLD } from '../game/collision';
import { RAGDOLL_CONFIG } from '../game/constants';

const GROUP_WORLD = 1;
const GROUP_RAGDOLL = 2;

export interface RagdollLimbTransform {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

export interface RagdollTransforms {
  torso: RagdollLimbTransform;
  head: RagdollLimbTransform;
  armL: RagdollLimbTransform;
  armR: RagdollLimbTransform;
  legL: RagdollLimbTransform;
  legR: RagdollLimbTransform;
}

export const MAX_ACTIVE_RAGDOLLS = 4;

interface CharacterRagdollInstance {
  id: string;
  active: boolean;
  activatedAtOrder: number;
  torso: CANNON.Body;
  head: CANNON.Body;
  armL: CANNON.Body;
  armR: CANNON.Body;
  legL: CANNON.Body;
  legR: CANNON.Body;
  bodies: CANNON.Body[];
  constraints: CANNON.Constraint[];
}

export class RagdollPhysicsWorld {
  public readonly world: CANNON.World;
  private ragdolls = new Map<string, CharacterRagdollInstance>();
  private worldMat: CANNON.Material;
  private ragdollMat: CANNON.Material;
  private activationCounter = 0;
  private readonly tmpCannonQuat = new CANNON.Quaternion();
  private readonly tmpCannonVec = new CANNON.Vec3();
  private readonly tmpCannonRotOff = new CANNON.Vec3();
  private readonly scratchWorldState = {
    torsoPos: new THREE.Vector3(),
    torsoQuat: new THREE.Quaternion(),
    headQuat: new THREE.Quaternion(),
    armLQuat: new THREE.Quaternion(),
    armRQuat: new THREE.Quaternion(),
    legLQuat: new THREE.Quaternion(),
    legRQuat: new THREE.Quaternion(),
  };

  constructor() {
    this.world = new CANNON.World();
    this.world.gravity.set(0, -32, 0);
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;

    this.worldMat = new CANNON.Material('arenaWorld');
    this.ragdollMat = new CANNON.Material('ragdollBody');

    const contact = new CANNON.ContactMaterial(this.worldMat, this.ragdollMat, {
      friction: RAGDOLL_CONFIG.floorFriction,
      restitution: RAGDOLL_CONFIG.wallRestitution,
      contactEquationStiffness: 1e7,
      contactEquationRelaxation: 3,
    });
    this.world.addContactMaterial(contact);

    this.buildStaticWorld();
  }

  private buildStaticWorld(): void {
    // Ground floor plane (y = 0)
    const groundBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: this.worldMat,
      collisionFilterGroup: GROUP_WORLD,
      collisionFilterMask: GROUP_RAGDOLL,
    });
    groundBody.addShape(new CANNON.Plane());
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(groundBody);

    // Boundary perimeter walls
    const wallHalf = ARENA_HALF_SIZE;
    const wallConfigs: Array<[number, number, number, number, number, number]> = [
      [0, 6, -wallHalf - 1, wallHalf + 2, 6, 1],
      [0, 6, wallHalf + 1, wallHalf + 2, 6, 1],
      [-wallHalf - 1, 6, 0, 1, 6, wallHalf + 2],
      [wallHalf + 1, 6, 0, 1, 6, wallHalf + 2],
    ];
    for (const [x, y, z, hx, hy, hz] of wallConfigs) {
      const b = new CANNON.Body({
        type: CANNON.Body.STATIC,
        material: this.worldMat,
        position: new CANNON.Vec3(x, y, z),
        collisionFilterGroup: GROUP_WORLD,
        collisionFilterMask: GROUP_RAGDOLL,
      });
      b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      this.world.addBody(b);
    }

    // Solid boxes from STATIC_COLLISION_WORLD (includes buildings, props, landmarks, arches, kiosks)
    for (const box of STATIC_COLLISION_WORLD.boxes) {
      const hx = Math.max(0.15, (box.maxX - box.minX) * 0.5);
      const hz = Math.max(0.15, (box.maxZ - box.minZ) * 0.5);
      const hy = Math.max(0.2, (box.topY - box.baseY) * 0.5);
      const cx = (box.minX + box.maxX) * 0.5;
      const cy = box.baseY + hy;
      const cz = (box.minZ + box.maxZ) * 0.5;
      const b = new CANNON.Body({
        type: CANNON.Body.STATIC,
        material: this.worldMat,
        position: new CANNON.Vec3(cx, cy, cz),
        collisionFilterGroup: GROUP_WORLD,
        collisionFilterMask: GROUP_RAGDOLL,
      });
      b.addShape(new CANNON.Box(new CANNON.Vec3(hx, hy, hz)));
      this.world.addBody(b);
    }

    // Solid cylinders (e.g. central clock tower base)
    for (const cyl of STATIC_COLLISION_WORLD.cylinders) {
      const h = Math.max(0.4, cyl.topY - cyl.baseY);
      const b = new CANNON.Body({
        type: CANNON.Body.STATIC,
        material: this.worldMat,
        position: new CANNON.Vec3(cyl.x, cyl.baseY + h * 0.5, cyl.z),
        collisionFilterGroup: GROUP_WORLD,
        collisionFilterMask: GROUP_RAGDOLL,
      });
      b.addShape(new CANNON.Cylinder(cyl.radius, cyl.radius, h, 16));
      this.world.addBody(b);
    }

    // Ramps as inclined static boxes so ragdolls roll down and fly off ramps
    for (const ramp of ARENA_RAMPS) {
      const run = ramp.axis === 'x' ? ramp.halfW * 2 : ramp.halfD * 2;
      const rise = ramp.highY - ramp.lowY;
      const len = Math.hypot(run, rise);
      const angle = Math.atan2(rise, run);
      const halfThickness = 0.125;
      const midY = (ramp.lowY + ramp.highY) * 0.5 - halfThickness / Math.max(0.1, Math.cos(angle));

      const b = new CANNON.Body({
        type: CANNON.Body.STATIC,
        material: this.worldMat,
        position: new CANNON.Vec3(ramp.x, midY, ramp.z),
        collisionFilterGroup: GROUP_WORLD,
        collisionFilterMask: GROUP_RAGDOLL,
      });

      const hx = ramp.axis === 'x' ? len * 0.5 : ramp.halfW;
      const hz = ramp.axis === 'z' ? len * 0.5 : ramp.halfD;
      b.addShape(new CANNON.Box(new CANNON.Vec3(hx, halfThickness, hz)));

      if (ramp.axis === 'x') {
        b.quaternion.setFromEuler(0, 0, ramp.dir * angle);
      } else {
        b.quaternion.setFromEuler(-ramp.dir * angle, 0, 0);
      }
      this.world.addBody(b);
    }
  }

  private createPart(
    mass: number,
    shape: CANNON.Shape,
    x: number,
    y: number,
    z: number,
  ): CANNON.Body {
    const body = new CANNON.Body({
      mass,
      material: this.ragdollMat,
      position: new CANNON.Vec3(x, y, z),
      linearDamping: 0.08,
      angularDamping: 0.14,
      collisionFilterGroup: GROUP_RAGDOLL,
      // Only collide with static world (GROUP_WORLD=1), never rigidly with other ragdolls!
      collisionFilterMask: GROUP_WORLD,
    });
    body.addShape(shape);
    body.sleep();
    this.world.addBody(body);
    return body;
  }

  public ensureRagdoll(id: string): CharacterRagdollInstance {
    const existing = this.ragdolls.get(id);
    if (existing) return existing;

    const torso = this.createPart(18, new CANNON.Box(new CANNON.Vec3(0.26, 0.34, 0.18)), 0, 1.0, 0);
    const head = this.createPart(5, new CANNON.Sphere(0.24), 0, 1.62, 0);
    const armL = this.createPart(3, new CANNON.Box(new CANNON.Vec3(0.11, 0.28, 0.11)), -0.38, 1.04, 0);
    const armR = this.createPart(3, new CANNON.Box(new CANNON.Vec3(0.11, 0.28, 0.11)), 0.38, 1.04, 0);
    const legL = this.createPart(4.5, new CANNON.Box(new CANNON.Vec3(0.12, 0.32, 0.12)), -0.15, 0.36, 0);
    const legR = this.createPart(4.5, new CANNON.Box(new CANNON.Vec3(0.12, 0.32, 0.12)), 0.15, 0.36, 0);

    const constraints: CANNON.Constraint[] = [
      // Neck ConeTwist
      new CANNON.ConeTwistConstraint(torso, head, {
        pivotA: new CANNON.Vec3(0, 0.38, 0),
        pivotB: new CANNON.Vec3(0, -0.24, 0),
        axisA: new CANNON.Vec3(0, 1, 0),
        axisB: new CANNON.Vec3(0, 1, 0),
        angle: Math.PI / 4,
        twistAngle: Math.PI / 5,
      }),
      // Left & Right shoulders
      new CANNON.ConeTwistConstraint(torso, armL, {
        pivotA: new CANNON.Vec3(-0.32, 0.26, 0),
        pivotB: new CANNON.Vec3(0, 0.24, 0),
        axisA: new CANNON.Vec3(-1, 0, 0),
        axisB: new CANNON.Vec3(0, 1, 0),
        angle: Math.PI * 0.65,
        twistAngle: Math.PI / 3,
      }),
      new CANNON.ConeTwistConstraint(torso, armR, {
        pivotA: new CANNON.Vec3(0.32, 0.26, 0),
        pivotB: new CANNON.Vec3(0, 0.24, 0),
        axisA: new CANNON.Vec3(1, 0, 0),
        axisB: new CANNON.Vec3(0, 1, 0),
        angle: Math.PI * 0.65,
        twistAngle: Math.PI / 3,
      }),
      // Left & Right hips (hinge-like wide swing)
      new CANNON.HingeConstraint(torso, legL, {
        pivotA: new CANNON.Vec3(-0.15, -0.34, 0),
        axisA: new CANNON.Vec3(1, 0, 0),
        pivotB: new CANNON.Vec3(0, 0.32, 0),
        axisB: new CANNON.Vec3(1, 0, 0),
      }),
      new CANNON.HingeConstraint(torso, legR, {
        pivotA: new CANNON.Vec3(0.15, -0.34, 0),
        axisA: new CANNON.Vec3(1, 0, 0),
        pivotB: new CANNON.Vec3(0, 0.32, 0),
        axisB: new CANNON.Vec3(1, 0, 0),
      }),
    ];

    for (const c of constraints) {
      c.collideConnected = false;
      this.world.addConstraint(c);
    }

    for (const b of [torso, head, armL, armR, legL, legR]) {
      b.sleepSpeedLimit = 0.45;
      b.sleepTimeLimit = 0.35;
    }

    const inst: CharacterRagdollInstance = {
      id,
      active: false,
      activatedAtOrder: 0,
      torso,
      head,
      armL,
      armR,
      legL,
      legR,
      bodies: [torso, head, armL, armR, legL, legR],
      constraints,
    };
    this.ragdolls.set(id, inst);
    return inst;
  }

  public getActiveRagdollCount(): number {
    let count = 0;
    for (const r of this.ragdolls.values()) {
      if (r.active) count += 1;
    }
    return count;
  }

  public activateRagdoll(
    id: string,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    yaw: number,
    reason: 'punch' | 'banana' | 'ultimate',
  ): void {
    // Enforce cap of 4 simultaneous active physics ragdolls (oldest sleeps early)
    let activeCount = 0;
    let oldest: CharacterRagdollInstance | null = null;
    for (const entry of this.ragdolls.values()) {
      if (entry.active && entry.id !== id) {
        activeCount += 1;
        if (!oldest || entry.activatedAtOrder < oldest.activatedAtOrder) {
          oldest = entry;
        }
      }
    }
    if (activeCount >= MAX_ACTIVE_RAGDOLLS && oldest) {
      this.deactivateRagdoll(oldest.id);
    }

    const r = this.ensureRagdoll(id);
    r.active = true;
    r.activatedAtOrder = ++this.activationCounter;

    const q = this.tmpCannonQuat;
    q.setFromEuler(0, yaw + Math.PI, 0);

    const torqueMult = RAGDOLL_CONFIG.spinTorqueMult;
    const spinX = (reason === 'banana' ? 8.5 : (Math.random() - 0.5) * 9) * torqueMult;
    const spinY = (reason === 'banana' ? 14.0 : (Math.random() - 0.5) * 8) * torqueMult;
    const spinZ = (reason === 'banana' ? 11.0 : (Math.random() - 0.5) * 9) * torqueMult;

    const bodies = r.bodies;
    const oxList = [0, 0, -0.38, 0.38, -0.15, 0.15];
    const oyList = [1.0, 1.62, 1.04, 1.04, 0.36, 0.36];
    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i];
      this.tmpCannonVec.set(oxList[i], oyList[i], 0);
      q.vmult(this.tmpCannonVec, this.tmpCannonRotOff);
      body.wakeUp();
      body.position.set(x + this.tmpCannonRotOff.x, Math.max(0.3, y + this.tmpCannonRotOff.y), z + this.tmpCannonRotOff.z);
      body.quaternion.copy(q);
      body.velocity.set(vx, vy, vz);
      body.angularVelocity.set(
        spinX + (Math.random() - 0.5) * 3 * torqueMult,
        spinY + (Math.random() - 0.5) * 3 * torqueMult,
        spinZ + (Math.random() - 0.5) * 3 * torqueMult,
      );
    }
    if (reason === 'banana') {
      // Banana whip: reduced spin torque while preserving comedic tumble
      r.legL.velocity.y += 3.2;
      r.legR.velocity.y += 3.2;
      r.head.angularVelocity.x -= 3.5 * torqueMult;
    }
  }

  public getRagdollFaceOrientation(id: string): 'faceUp' | 'faceDown' {
    const r = this.ragdolls.get(id);
    if (!r) return 'faceUp';
    // Character model front/chest is local +Z; transform +Z by torso quaternion and check world Y
    this.tmpCannonVec.set(0, 0, 1);
    r.torso.quaternion.vmult(this.tmpCannonVec, this.tmpCannonRotOff);
    return this.tmpCannonRotOff.y >= 0 ? 'faceUp' : 'faceDown';
  }

  public deactivateRagdoll(id: string): void {
    const r = this.ragdolls.get(id);
    if (!r) return;
    r.active = false;
    for (const b of r.bodies) {
      b.velocity.setZero();
      b.angularVelocity.setZero();
      b.sleep();
    }
  }

  public isRagdollActive(id: string): boolean {
    return Boolean(this.ragdolls.get(id)?.active);
  }

  public syncFromHostRoot(
    id: string,
    hostX: number,
    hostY: number,
    hostZ: number,
    hostVx: number,
    hostVy: number,
    hostVz: number,
  ): void {
    const r = this.ragdolls.get(id);
    if (!r || !r.active) return;

    const targetY = hostY + 0.55;
    const dx = hostX - r.torso.position.x;
    const dy = targetY - r.torso.position.y;
    const dz = hostZ - r.torso.position.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist > 4.5) {
      // Hard snap if severely diverged
      for (const b of r.bodies) {
        b.position.x += dx;
        b.position.y += dy;
        b.position.z += dz;
        b.velocity.set(hostVx, hostVy, hostVz);
      }
    } else {
      // Soft spring pull on torso toward authoritative host root
      r.torso.velocity.x += (hostVx - r.torso.velocity.x) * 0.22 + dx * 6.5;
      r.torso.velocity.y += (hostVy - r.torso.velocity.y) * 0.14 + dy * 4.5;
      r.torso.velocity.z += (hostVz - r.torso.velocity.z) * 0.22 + dz * 6.5;
    }
  }

  public step(dt: number): void {
    let anyActive = false;
    for (const r of this.ragdolls.values()) {
      if (r.active) {
        anyActive = true;
        break;
      }
    }
    if (!anyActive) return;
    this.world.step(1 / 60, Math.min(dt, 0.05), 3);
  }

  public getHeadCameraTransform(
    id: string,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
  ): boolean {
    const r = this.ragdolls.get(id);
    if (!r || !r.active) return false;
    outPos.set(r.head.position.x, Math.max(0.28, r.head.position.y), r.head.position.z);
    outQuat.set(r.head.quaternion.x, r.head.quaternion.y, r.head.quaternion.z, r.head.quaternion.w);
    return true;
  }

  public getRagdollWorldState(id: string): {
    torsoPos: THREE.Vector3;
    torsoQuat: THREE.Quaternion;
    headQuat: THREE.Quaternion;
    armLQuat: THREE.Quaternion;
    armRQuat: THREE.Quaternion;
    legLQuat: THREE.Quaternion;
    legRQuat: THREE.Quaternion;
  } | null {
    const r = this.ragdolls.get(id);
    if (!r || !r.active) return null;
    const s = this.scratchWorldState;
    s.torsoPos.set(r.torso.position.x, r.torso.position.y, r.torso.position.z);
    s.torsoQuat.set(r.torso.quaternion.x, r.torso.quaternion.y, r.torso.quaternion.z, r.torso.quaternion.w);
    s.headQuat.set(r.head.quaternion.x, r.head.quaternion.y, r.head.quaternion.z, r.head.quaternion.w);
    s.armLQuat.set(r.armL.quaternion.x, r.armL.quaternion.y, r.armL.quaternion.z, r.armL.quaternion.w);
    s.armRQuat.set(r.armR.quaternion.x, r.armR.quaternion.y, r.armR.quaternion.z, r.armR.quaternion.w);
    s.legLQuat.set(r.legL.quaternion.x, r.legL.quaternion.y, r.legL.quaternion.z, r.legL.quaternion.w);
    s.legRQuat.set(r.legR.quaternion.x, r.legR.quaternion.y, r.legR.quaternion.z, r.legR.quaternion.w);
    return s;
  }

  public dispose(): void {
    for (const r of this.ragdolls.values()) {
      for (const c of r.constraints) this.world.removeConstraint(c);
      for (const b of r.bodies) this.world.removeBody(b);
    }
    this.ragdolls.clear();
  }
}
