import * as T from 'three';
import { aimGuideEnd } from './aim-guide.ts';
import { BALL_COLORS, FRAME_RATE, FRAME_STRIDE, POCKETED, headString } from './model.ts';
import type { Layout, Point, Position, Trajectory } from './model.ts';

const AIM_CAMERA_HEIGHT = .43;

const projected = new T.Vector3();
const qA = new T.Quaternion();
const qB = new T.Quaternion();

function meshBox(width: number, height: number, length: number, material: T.Material) {
  return new T.Mesh(new T.BoxGeometry(width, height, length), material);
}

function material(color: string, roughness = 0.63) {
  return new T.MeshStandardMaterial({ color, roughness });
}

function ballTexture(id: number, renderer: T.WebGLRenderer) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = id === 9 ? BALL_COLORS[0] : BALL_COLORS[id];
  ctx.fillRect(0, 0, 512, 256);
  if (id === 9) {
    ctx.fillStyle = BALL_COLORS[9];
    ctx.fillRect(0, 76, 512, 104);
  }
  if (id > 0) {
    for (const x of [128, 384]) {
      ctx.beginPath();
      ctx.arc(x, 128, 32, 0, Math.PI * 2);
      ctx.fillStyle = '#fff8e9';
      ctx.fill();
      ctx.fillStyle = '#191914';
      ctx.font = 'bold 44px system-ui';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(String(id), x, 130);
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  return texture;
}

export class TableView {
  readonly renderer = new T.WebGLRenderer({ alpha: false, antialias: true });
  private readonly scene = new T.Scene();
  private readonly top = new T.OrthographicCamera(-2, 2, 1, -1, 0.01, 25);
  private readonly low = new T.PerspectiveCamera(38, 1, 0.015, 25);
  private readonly ray = new T.Raycaster();
  private readonly ground = new T.Plane(new T.Vector3(0, 1, 0), 0);
  private readonly balls: T.Mesh[] = [];
  private readonly openingArea: T.Mesh;
  private readonly cue = new T.Group();
  private readonly guide = new T.Group();
  private readonly guideLine: T.Mesh;
  private readonly ghost: T.Mesh;
  private readonly trails = new T.Group();
  private camera: T.Camera = this.top;
  private readonly observer: ResizeObserver;

  constructor(private readonly host: HTMLElement, private readonly layout: Layout) {
    const { table, radius } = layout;
    this.scene.background = new T.Color('#18231e');
    this.scene.fog = new T.Fog('#18231e', 5, 12);
    const ambient = new T.HemisphereLight('#fff7e9', '#526859', 2.1);
    const key = new T.DirectionalLight('#fff1d7', 2.0);
    key.position.set(-3, 6, 2.5);
    this.scene.add(ambient, key);

    const floor = meshBox(24, .04, 24, material('#26352d'));
    floor.position.y = -.79;
    const cabinet = meshBox(table.width + .21, .15, table.length + .21, material('#443027'));
    cabinet.position.y = -.11;
    const cloth = meshBox(table.width + .103, .017, table.length + .103, material('#236748', .92));
    cloth.position.y = -.0085;
    this.scene.add(floor, cabinet, cloth);
    const legs = material('#382d27');
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const leg = meshBox(.17, .66, .19, legs);
      leg.position.set(x * .49, -.44, y * 1.01);
      this.scene.add(leg);
    }

    const rubber = material('#23563f', .82);
    const wood = material('#643e2b', .45);
    const trim = material('#a19b6e', .57);
    for (const segment of table.linear) {
      const { p1, p2, height } = segment;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const length = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const addRail = (width: number, offset: number, surface: T.Material) => {
        const rail = meshBox(length, height, width, surface);
        rail.rotation.y = angle;
        rail.position.set(
          (p1.x + p2.x) / 2 + (dy / length) * offset, height / 2,
          -(p1.y + p2.y) / 2 + (dx / length) * offset,
        );
        this.scene.add(rail);
        return rail;
      };
      addRail(.031, .0155, rubber);
      if (length > .5) {
        const rail = addRail(.075, .0685, wood);
        for (const along of [-.27, 0, .27]) {
          const diamond = meshBox(.011, .002, .011, trim);
          diamond.rotation.y = angle + Math.PI / 4;
          diamond.position.copy(rail.position);
          diamond.position.x += dx * along;
          diamond.position.z -= dy * along;
          diamond.position.y = height + .001;
          this.scene.add(diamond);
        }
      }
    }
    for (const { center, radius: jawRadius, height } of table.circular) {
      const jaw = new T.Mesh(new T.CylinderGeometry(jawRadius, jawRadius, height, 22), rubber);
      jaw.position.set(center.x, height / 2, -center.y);
      this.scene.add(jaw);
    }
    for (const { center, radius: pocketRadius } of table.pockets) {
      const pocket = new T.Mesh(new T.CylinderGeometry(pocketRadius, pocketRadius, .014, 36),
        material('#111714', .95));
      pocket.position.set(center.x, -.005, -center.y);
      this.scene.add(pocket);
    }

    const head = headString(layout);
    const headLine = new T.Mesh(new T.PlaneGeometry(table.width, .005),
      new T.MeshBasicMaterial({ color: '#eee4bb', transparent: true, opacity: .76, depthWrite: false }));
    headLine.rotation.x = -Math.PI / 2;
    headLine.position.set(0, .004, -head);
    const back = -table.length / 2 + radius;
    this.openingArea = new T.Mesh(new T.PlaneGeometry(table.width - 2 * radius, head - back),
      new T.MeshBasicMaterial({ color: '#c3dd94', transparent: true, opacity: .13, depthWrite: false }));
    this.openingArea.rotation.x = -Math.PI / 2;
    this.openingArea.position.set(0, .002, -(head + back) / 2);
    this.openingArea.visible = false;
    this.scene.add(this.openingArea, headLine);
    const spot = new T.Mesh(new T.CircleGeometry(.009, 20), material('#d6c9a3'));
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(0, .001, -table.length / 4);
    this.scene.add(spot);

    const sphere = new T.SphereGeometry(radius, 30, 22);
    for (let id = 0; id <= 9; id++) {
      const ball = new T.Mesh(sphere, new T.MeshStandardMaterial({
        map: ballTexture(id, this.renderer), roughness: .25,
      }));
      ball.visible = false;
      this.balls.push(ball);
      this.scene.add(ball);
    }
    this.ghost = new T.Mesh(sphere, new T.MeshBasicMaterial({ color: '#fff3d2', transparent: true, opacity: .6 }));
    this.ghost.visible = false;
    this.scene.add(this.ghost);

    const tip = new T.Mesh(new T.CylinderGeometry(.006, .006, .023, 14), material('#b7bdad'));
    tip.position.y = .0115;
    const shaft = new T.Mesh(new T.CylinderGeometry(.012, .006, .79, 18), material('#d9ae6f', .48));
    shaft.position.y = .418;
    const butt = new T.Mesh(new T.CylinderGeometry(.016, .012, .50, 18), material('#57392d', .45));
    butt.position.y = 1.063;
    this.cue.add(tip, shaft, butt);
    this.cue.visible = false;
    this.scene.add(this.cue);

    const guideMaterial = new T.MeshBasicMaterial({ color: '#fff5d6', transparent: true, opacity: .85, depthWrite: false });
    this.guideLine = new T.Mesh(new T.PlaneGeometry(1, .007), guideMaterial);
    this.guideLine.rotation.x = -Math.PI / 2;
    const guideEnd = new T.Mesh(new T.RingGeometry(radius - .004, radius, 40), guideMaterial.clone());
    guideEnd.rotation.x = -Math.PI / 2;
    this.guide.add(this.guideLine, guideEnd);
    this.guide.visible = false;
    this.scene.add(this.guide);
    this.scene.add(this.trails);

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.host.prepend(this.renderer.domElement);
    this.top.up.set(-1, 0, 0);
    this.top.position.set(0, 5, 0);
    this.top.lookAt(0, 0, 0);
    this.low.position.set(0, AIM_CAMERA_HEIGHT, 1.5);
    this.low.lookAt(0, 0, 0);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  private resize() {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    const { table } = this.layout;
    const halfHeight = Math.max((table.width + .34) / 2, (table.length + .35) / (2 * aspect));
    this.top.left = -halfHeight * aspect;
    this.top.right = halfHeight * aspect;
    this.top.top = halfHeight;
    this.top.bottom = -halfHeight;
    this.top.updateProjectionMatrix();
    this.low.aspect = aspect;
    this.low.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.render();
  }

  shotPullback(shotDuration: number, charge: number) {
    const start = this.low.position.clone();
    const back = new T.Vector3(0, 0, 1).applyQuaternion(this.low.quaternion);
    const toCamera = this.low.quaternion.clone().invert();
    const { width, length } = this.layout.table;
    const halfWidth = width / 2 + .12;
    const halfLength = length / 2 + .12;
    const corner = new T.Vector3();
    const verticalSlope = Math.tan(T.MathUtils.degToRad(this.low.fov / 2)) * .92;
    let fullDistance = .8;
    // At full charge, fit the playing surface along the current viewing axis.
    for (const x of [-halfWidth, halfWidth]) {
      for (const z of [-halfLength, halfLength]) {
        corner.set(x, 0, z).sub(start).applyQuaternion(toCamera);
        const depth = Math.max(Math.abs(corner.x) / this.low.aspect, Math.abs(corner.y)) / verticalSlope;
        fullDistance = Math.max(fullDistance, corner.z + depth);
      }
    }
    const distance = T.MathUtils.lerp(.2, fullDistance, charge ** 2);
    const duration = Math.min(.45, shotDuration);
    return (time: number) => {
      const progress = T.MathUtils.smoothstep(time, 0, duration);
      this.low.position.copy(start).addScaledVector(back, distance * progress);
    };
  }

  setPositions(balls: Position[]) {
    this.balls.forEach(ball => { ball.visible = false; });
    for (const ball of balls) {
      const mesh = this.balls[ball.id];
      mesh.position.set(ball.x, this.layout.radius, -ball.y);
      mesh.rotation.set(Math.PI / 5, Math.PI / 3 + ball.id * .8, Math.PI / 4);
      mesh.visible = true;
    }
  }

  setFrame({ duration, frames, ballIds }: Trajectory, time: number) {
    const index = Math.min(time * FRAME_RATE, Math.ceil(duration * FRAME_RATE));
    const start = Math.floor(index);
    const end = Math.min(start + 1, Math.ceil(duration * FRAME_RATE));
    const relative = end > start ? (time - start / FRAME_RATE) /
      (Math.min(end / FRAME_RATE, duration) - start / FRAME_RATE) : 0;
    const blend = T.MathUtils.clamp(relative, 0, 1);
    const stride = ballIds.length * FRAME_STRIDE;
    this.balls.forEach(ball => { ball.visible = false; });
    for (const [index, id] of ballIds.entries()) {
      const a = start * stride + index * FRAME_STRIDE;
      const b = end * stride + index * FRAME_STRIDE;
      const mesh = this.balls[id];
      mesh.visible = frames[a + 7] !== POCKETED && (blend < 1 || frames[b + 7] !== POCKETED);
      if (!mesh.visible) continue;
      mesh.position.set(
        T.MathUtils.lerp(frames[a], frames[b], blend),
        Math.max(.004, T.MathUtils.lerp(frames[a + 2], frames[b + 2], blend)),
        -T.MathUtils.lerp(frames[a + 1], frames[b + 1], blend),
      );
      qA.set(frames[a + 4], frames[a + 6], -frames[a + 5], frames[a + 3]);
      qB.set(frames[b + 4], frames[b + 6], -frames[b + 5], frames[b + 3]);
      mesh.quaternion.copy(qA.slerp(qB, blend));
    }
  }

  setCamera(top: boolean, position?: Point, angle = 0) {
    this.camera = top ? this.top : this.low;
    if (top || !position) return;
    const { x, y } = position;
    const dx = Math.cos(angle);
    const dz = -Math.sin(angle);
    this.low.position.set(x - dx * .56, AIM_CAMERA_HEIGHT, -y - dz * .56);
    this.low.lookAt(x + dx * .36, this.layout.radius, -y + dz * .36);
  }

  aim(position?: Point, angle = 0, side = 0, lift = 0, charge = 0) {
    this.cue.visible = !!position;
    if (!position) return;
    const { radius, tilt } = this.layout;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const back = new T.Vector3(-x * Math.cos(tilt), Math.sin(tilt), y * Math.cos(tilt));
    this.cue.quaternion.setFromUnitVectors(T.Object3D.DEFAULT_UP, back);
    this.cue.position.set(position.x + y * side * radius, radius + lift * radius, -position.y + x * side * radius)
      .addScaledVector(back, radius + .012 + charge * .14);
  }

  setAimGuide(position: Point | undefined, angle: number, balls: readonly Position[]) {
    this.guide.visible = !!position;
    if (!position) return;
    const { radius } = this.layout;
    const end = aimGuideEnd(this.layout, position, angle, balls);
    const length = Math.hypot(end.x - position.x, end.y - position.y) - 2 * radius;
    this.guide.position.set(end.x, .007, -end.y);
    this.guide.rotation.y = angle;
    this.guideLine.visible = length > 0;
    if (length <= 0) return;
    this.guideLine.position.x = -radius - length / 2;
    this.guideLine.scale.x = length;
  }

  placement(point?: Point, valid = false, opening = false) {
    this.openingArea.visible = opening;
    this.ghost.visible = !!point;
    if (!point) return;
    this.ghost.position.set(point.x, this.layout.radius, -point.y);
    (this.ghost.material as T.MeshBasicMaterial).color.set(valid ? '#fff3d2' : '#ee785d');
  }

  setTrails(trajectory?: Trajectory) {
    for (const child of [...this.trails.children] as T.Line<T.BufferGeometry, T.LineBasicMaterial>[]) {
      this.trails.remove(child);
      child.geometry.dispose();
      child.material.dispose();
    }
    if (!trajectory) return;
    const { frames, ballIds } = trajectory;
    const stride = ballIds.length * FRAME_STRIDE;
    for (const [index, id] of ballIds.entries()) {
      const points: T.Vector3[] = [];
      for (let offset = index * FRAME_STRIDE; offset < frames.length; offset += stride) {
        if (frames[offset + 7] === POCKETED) break;
        const point = new T.Vector3(frames[offset], .006, -frames[offset + 1]);
        if (!points.length || point.distanceToSquared(points.at(-1)!) >= .0000025) points.push(point);
      }
      if (points.length < 2) continue;
      this.trails.add(new T.Line(new T.BufferGeometry().setFromPoints(points),
        new T.LineBasicMaterial({ color: BALL_COLORS[id], transparent: true, opacity: .72 })));
    }
  }

  pointAt(clientX: number, clientY: number): Point | undefined {
    const box = this.host.getBoundingClientRect();
    this.ray.setFromCamera(new T.Vector2(
      ((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2,
    ), this.camera);
    const hit = this.ray.ray.intersectPlane(this.ground, projected);
    return hit ? { x: projected.x, y: -projected.z } : undefined;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.scene.traverse(object => {
      if (object instanceof T.Mesh || object instanceof T.Line) {
        object.geometry.dispose();
        const material = object.material as T.Material & { map?: T.Texture };
        material.map?.dispose();
        material.dispose();
      }
    });
    this.observer.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
