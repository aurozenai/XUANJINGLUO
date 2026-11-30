import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { channels, extraordinary, isExtra, type Channels, type Entry, type Point, type Vec } from './data.ts';

type View = 'front' | 'back' | 'side';
type Transform = { position: T.Vector3; normal: T.Vector3 };
const vec = ([x, y, z]: Vec) => new T.Vector3(x, y, z).multiplyScalar(0.001);
const center = new T.Vector3(0, 0.85, 0);

export async function createViewer(
  host: HTMLElement, entries: Entry[], routes: Channels, onPick: (point: Point) => void,
) {
  const model = await new GLTFLoader().loadAsync(new URL('./assets/body.glb', document.baseURI).href);
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.localClippingEnabled = true;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(34, 1, 0.003, 20);
  camera.position.set(0, 0.85, 3.3);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(center);
  controls.minDistance = 0.11;
  controls.maxDistance = 6;
  controls.enableDamping = true;
  controls.update();
  const light = new T.DirectionalLight(0xffe3c3, 3.2);
  light.position.set(-2, 3, 3);
  const rim = new T.DirectionalLight(0x81e5d4, 1.9);
  rim.position.set(2, 1.7, -2);
  scene.add(new T.HemisphereLight(0xf3faf2, 0x424749, 2.35), light, rim);

  const skin = new T.MeshStandardMaterial({
    color: 0xb3a891, metalness: 0.17, roughness: 0.57, side: T.DoubleSide,
  });
  model.scene.scale.setScalar(0.001);
  let surface: T.Mesh | undefined;
  model.scene.traverse(object => {
    if (object instanceof T.Mesh) {
      object.material = skin;
      surface = object;
    }
  });
  if (!surface) throw new Error('Body surface missing');
  const body = surface as T.Mesh<T.BufferGeometry>;
  scene.add(model.scene);
  model.scene.updateMatrixWorld(true);
  const surfaceRay = new T.Raycaster();
  const positions = body.geometry.getAttribute('position');
  const normals = body.geometry.getAttribute('normal');
  const normalMatrix = new T.Matrix3().getNormalMatrix(body.matrixWorld);
  const vertices = Array.from({ length: positions.count }, (_, i) =>
    new T.Vector3().fromBufferAttribute(positions, i).applyMatrix4(body.matrixWorld));
  function closest(position: T.Vector3): Transform {
    let index = 0;
    let best = Infinity;
    for (let i = 0; i < vertices.length; i++) {
      const distance = position.distanceToSquared(vertices[i]);
      if (distance < best) {
        index = i;
        best = distance;
      }
    }
    return {
      position: vertices[index].clone(),
      normal: new T.Vector3().fromBufferAttribute(normals, index).applyNormalMatrix(normalMatrix),
    };
  }
  function projection(position: T.Vector3, normal: T.Vector3, distance = 0.1) {
    surfaceRay.set(position.clone().addScaledVector(normal, distance), normal.clone().negate());
    const hit = surfaceRay.intersectObject(body)[0];
    if (hit && hit.point.distanceTo(position) < distance) {
      return { position: hit.point, normal: hit.normal?.clone().applyNormalMatrix(normalMatrix) ?? normal };
    }
    return closest(position);
  }

  const points = new Map<string, { point: Point; frame: Transform }>();
  for (const entry of entries) {
    for (const point of entry.points) {
      const position = vec(point.pos);
      const frame = entry.code === 'GV24+'
        ? projection(position, new T.Vector3(0, 0, 1), 0.05)
        : { position, normal: closest(position).normal };
      points.set(point.id, { point, frame });
    }
  }

  const layout = new T.Group();
  const marks = new T.Group();
  const needles = new T.Group();
  scene.add(layout, marks, needles);
  const lineObjects = new Map<string, T.Group>();
  function lineGroup(id: string) {
    const group = new T.Group();
    const color = channels.get(id)!.color;
    const material = new T.LineBasicMaterial({ color, transparent: true, opacity: isExtra(id) ? 0.76 : 0.94 });
    function addLine(path: T.Vector3[]) {
      if (path.length < 2) return;
      group.add(new T.Line(new T.BufferGeometry().setFromPoints(path), material));
    }
    if (isExtra(id)) {
      if (id === 'DM') {
        const waist = points.get('GB26_L')?.frame.position.y ?? 1;
        const path: T.Vector3[] = [];
        for (let i = 0; i <= 144; i++) {
          const angle = i * Math.PI / 72;
          const normal = new T.Vector3(Math.sin(angle), 0, Math.cos(angle));
          const origin = new T.Vector3(0, waist, -0.026);
          surfaceRay.set(origin.clone().addScaledVector(normal, 0.22), normal.clone().negate());
          const hits = surfaceRay.intersectObject(body);
          const hit = hits.find(candidate => candidate.point.distanceTo(origin) < 0.19);
          if (hit) path.push(hit.point.addScaledVector(normal, 0.003));
        }
        addLine(path);
      } else {
        for (const side of ['L', 'R']) {
          const anchors = extraordinary[id].route.flatMap(code => {
            const p = points.get(`${code}_${side}`) ?? points.get(`${code}_M`);
            return p ? [p.frame] : [];
          });
          if (anchors.length < 2) continue;
          const path: T.Vector3[] = [];
          for (let i = 1; i < anchors.length; i++) {
            const a = anchors[i - 1];
            const b = anchors[i];
            const samples = Math.max(2, Math.ceil(a.position.distanceTo(b.position) / 0.012));
            for (let j = 0; j < samples; j++) {
              const t = j / samples;
              const position = a.position.clone().lerp(b.position, t);
              const normal = a.normal.clone().lerp(b.normal, t).normalize();
              const projected = projection(position, normal, 0.16);
              path.push(projected.position.clone().addScaledVector(projected.normal, 0.0033));
            }
          }
          const last = anchors.at(-1)!;
          path.push(last.position.clone().addScaledVector(last.normal, 0.0033));
          addLine(path);
        }
      }
    } else {
      for (const line of Object.values(routes[id]?.lines ?? {}).flat()) addLine(line.points.map(vec));
    }
    lineObjects.set(id, group);
    return group;
  }

  const markerGeometry = new T.SphereGeometry(1, 12, 8);
  const markerMaterials = new Map<string, T.MeshBasicMaterial>();
  const selectedMaterial = new T.MeshBasicMaterial({ color: 0xffe39c, depthTest: false });
  const ringMaterial = new T.MeshBasicMaterial({ color: 0xffdc89, transparent: true, opacity: 0.65, depthTest: false });
  const ringGeometry = new T.RingGeometry(0.010, 0.011, 32);
  const markerObjects = new Map<string, T.Mesh>();
  let selectedPoint: Point | undefined;
  let visibleCodes = new Set<string>();
  const mark = (point: Point) => {
    const frame = points.get(point.id)!.frame;
    const selected = point.id === selectedPoint?.id;
    const id = point.code.slice(0, 2);
    if (!markerMaterials.has(id)) markerMaterials.set(id, new T.MeshBasicMaterial({ color: channels.get(id)!.color }));
    const mesh = new T.Mesh(markerGeometry, selected ? selectedMaterial : markerMaterials.get(id));
    mesh.position.copy(frame.position).addScaledVector(frame.normal, selected ? 0.003 : 0.002);
    mesh.scale.setScalar(selected ? 0.0063 : 0.0039);
    mesh.renderOrder = selected ? 4 : 0;
    mesh.userData.point = point;
    if (selected) {
      const halo = new T.Mesh(ringGeometry, ringMaterial);
      halo.position.copy(mesh.position);
      halo.renderOrder = 3;
      marks.add(halo);
    }
    marks.add(mesh);
    markerObjects.set(point.id, mesh);
  };
  function updateMarks() {
    marks.clear();
    markerObjects.clear();
    for (const { point } of points.values()) {
      if (visibleCodes.has(point.code) || selectedPoint?.id === point.id) mark(point);
    }
  }
  function setLayers(ids: Set<string>, codes: Set<string>) {
    layout.clear();
    for (const id of ids) layout.add(lineObjects.get(id) ?? lineGroup(id));
    visibleCodes = codes;
    updateMarks();
  }
  function defaultDistance() {
    const fov = Math.min(T.MathUtils.degToRad(camera.fov), 2 * Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * camera.aspect));
    return Math.max(3.45, 0.63 / Math.tan(fov / 2));
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let move: { from: T.Vector3; to: T.Vector3; start: T.Vector3; end: T.Vector3; time: number } | undefined;
  function moveCamera(target: T.Vector3, position: T.Vector3) {
    if (reduced.matches) {
      controls.target.copy(target);
      camera.position.copy(position);
      controls.update();
      move = undefined;
      return;
    }
    move = { from: camera.position.clone(), to: position, start: controls.target.clone(), end: target, time: performance.now() };
  }
  controls.addEventListener('start', () => { move = undefined; });
  function setView(view: View) {
    skin.clippingPlanes = [];
    const distance = defaultDistance();
    const direction = view === 'back' ? new T.Vector3(0, 0, -1) : view === 'side' ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 0, 1);
    moveCamera(center, center.clone().addScaledVector(direction, distance));
  }
  function select(point?: Point, focus = true) {
    selectedPoint = point;
    updateMarks();
    skin.clippingPlanes = [];
    if (!point || !focus) return;
    const frame = points.get(point.id)!.frame;
    let direction = frame.normal.clone();
    if (point.code === 'GV28') {
      direction = new T.Vector3(0.32, 0.1, 1).normalize();
      skin.clippingPlanes = [new T.Plane(new T.Vector3(0, 0, -1), frame.position.z + 0.002)];
    }
    if (Math.abs(direction.y) > 0.94) direction.add(new T.Vector3(0, 0, 0.32)).normalize();
    moveCamera(frame.position, frame.position.clone().addScaledVector(direction, point.code === 'GV28' ? 0.31 : 0.54));
  }
  function zoom(factor: number) {
    const delta = camera.position.clone().sub(controls.target);
    moveCamera(controls.target.clone(), controls.target.clone().add(delta.setLength(T.MathUtils.clamp(delta.length() * factor, 0.11, 6))));
  }

  const needleMaterial = new T.MeshStandardMaterial({ color: 0xf4eacc, metalness: 0.78, roughness: 0.23 });
  const handleMaterial = new T.MeshStandardMaterial({ color: 0xf0c878, metalness: 0.55, roughness: 0.34 });
  const needleGeometry = new T.CylinderGeometry(0.00095, 0.00025, 0.035, 9);
  const handleGeometry = new T.CylinderGeometry(0.0021, 0.0021, 0.013, 10);
  const needleAnimations: { group: T.Group; frame: Transform; start: number }[] = [];
  function placeNeedle(point: Point) {
    const frame = points.get(point.id)!.frame;
    const group = new T.Group();
    const shaft = new T.Mesh(needleGeometry, needleMaterial);
    shaft.position.y = 0.0175;
    const handle = new T.Mesh(handleGeometry, handleMaterial);
    handle.position.y = 0.040;
    group.add(shaft, handle);
    group.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), frame.normal);
    group.position.copy(frame.position).addScaledVector(frame.normal, reduced.matches ? 0 : 0.055);
    needles.add(group);
    if (!reduced.matches) needleAnimations.push({ group, frame, start: performance.now() });
  }
  function clearNeedles() {
    needles.clear();
    needleAnimations.length = 0;
  }

  const pickRay = new T.Raycaster();
  let press: T.Vector2 | undefined;
  renderer.domElement.addEventListener('pointerdown', event => {
    press = new T.Vector2(event.clientX, event.clientY);
  });
  renderer.domElement.addEventListener('pointerup', event => {
    if (!press || press.distanceTo(new T.Vector2(event.clientX, event.clientY)) > 6) return;
    const bounds = renderer.domElement.getBoundingClientRect();
    pickRay.setFromCamera(new T.Vector2((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2), camera);
    const skinHit = pickRay.intersectObject(body).find(hit => (skin.clippingPlanes ?? []).every(plane => plane.distanceToPoint(hit.point) >= 0));
    const dotHit = pickRay.intersectObjects([...markerObjects.values()]).find(hit => hit.object.userData.point.id === selectedPoint?.id || !skinHit || hit.distance < skinHit.distance + 0.007);
    if (dotHit) {
      onPick(dotHit.object.userData.point as Point);
      return;
    }
    if (!skinHit) return;
    const nearby = [...markerObjects.values()]
      .map(marker => ({ point: marker.userData.point as Point, distance: marker.position.distanceTo(skinHit.point) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (nearby && nearby.distance < 0.015) onPick(nearby.point);
  });
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '可拖动旋转的三维人体模型');
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    canvas.dispatchEvent(new Event('atlas-context-lost', { bubbles: true }));
  });
  canvas.addEventListener('webglcontextrestored', () => canvas.dispatchEvent(new Event('atlas-context-restored', { bubbles: true })));
  host.replaceChildren(canvas);
  const resize = () => {
    const { width, height } = host.getBoundingClientRect();
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  };
  new ResizeObserver(resize).observe(host);
  resize();
  camera.position.set(0, 0.85, defaultDistance());
  controls.update();

  renderer.setAnimationLoop(time => {
    if (move) {
      const t = T.MathUtils.smoothstep((time - move.time) / 450, 0, 1);
      const startDirection = move.from.clone().sub(move.start);
      const endDirection = move.to.clone().sub(move.end);
      const startLength = startDirection.length();
      const endLength = endDirection.length();
      const rotation = new T.Quaternion().setFromUnitVectors(startDirection.normalize(), endDirection.normalize());
      const direction = startDirection.applyQuaternion(new T.Quaternion().slerp(rotation, t));
      controls.target.lerpVectors(move.start, move.end, t);
      camera.position.copy(controls.target).addScaledVector(direction, T.MathUtils.lerp(startLength, endLength, t));
      if (t >= 1) move = undefined;
    }
    for (let i = needleAnimations.length - 1; i >= 0; i--) {
      const { group, frame, start } = needleAnimations[i];
      const t = T.MathUtils.smoothstep((time - start) / 480, 0, 1);
      group.position.copy(frame.position).addScaledVector(frame.normal, 0.055 * (1 - t));
      if (t >= 1) needleAnimations.splice(i, 1);
    }
    controls.update();
    for (const child of marks.children) if (child instanceof T.Mesh && child.geometry === ringGeometry) child.quaternion.copy(camera.quaternion);
    renderer.render(scene, camera);
  });
  return { select, setLayers, setView, zoom, placeNeedle, clearNeedles };
}

export type Viewer = Awaited<ReturnType<typeof createViewer>>;
