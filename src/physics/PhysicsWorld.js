import RAPIER from '@dimforge/rapier3d-compat';

export class PhysicsWorld {
  static async create() {
    await RAPIER.init();
    const physics = new PhysicsWorld();
    physics.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    physics.world.timestep = 1 / 60;

    const floor = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(100, 0.1, 100).setTranslation(0, -0.1, 0),
      floor
    );
    return physics;
  }

  createPlayer() {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, 1.1, 0)
        .lockRotations()
        .setLinearDamping(0.8)
        .setCcdEnabled(true)
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(0.55, 0.35).setFriction(0),
      body
    );
    return { body, collider };
  }

  step(delta) {
    this.world.timestep = Math.min(delta, 1 / 30);
    this.world.step();
  }

  dispose() {
    this.world.free();
  }
}
