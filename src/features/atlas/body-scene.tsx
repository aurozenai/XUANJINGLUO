import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import {
  Color, DoubleSide, Mesh, Object3D, PerspectiveCamera, Vector3,
} from 'three'
import type { InstancedMesh, MeshStandardMaterial } from 'three'
import { NeedleMesh, surfaceTangent } from '../simulation/needle-scene'
import type { SimulatedNeedle } from '../simulation/simulation'
import { isCoveredByGarment } from './acu361-display'
import { modelAsset } from './model-assets'
import { assetUrl, bodyLabels } from './data'
import type { Body, Layer, Position, Side } from './data'

export type View = 'front' | 'back' | 'left' | 'right'
export type Orientation = 'front' | 'back' | 'left-near' | 'right-near'
export type CameraAction = { view: View } | { zoom: number } | { focus: Position; normal?: Position }
export interface Marker {
  pointId: string
  side: Side
  position: Position
  color: string
}

interface Props {
  body: Body | null
  heightMm: number
  layers: Record<Layer, boolean>
  markers: Marker[]
  needles: SimulatedNeedle[]
  selected: Marker | null
  paths: { id: string; positions: Position[]; color: string; schematic: boolean }[]
  action: CameraAction
  dark: boolean
  onSelect: (id: string, side: Side) => void
  onOrient: (orientation: Orientation) => void
  onView: (view: View | null) => void
  onReady: () => void
}

const viewVectors: Record<View, [number, number, number]> = {
  front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0],
}

const modelColors = {
  skin: ['#dfc2a2', '#d8bea1'],
  garment: ['#afa296', '#867d71'],
  muscle: ['#ad6054', '#b66f63'],
  bone: ['#e5d8c2', '#dbcbb0'],
} as const

type Model = keyof typeof modelColors

// The Acu361 display garment makes room for clipping the underlying skin in this volume.
function trimCoveredSkin(mesh: Mesh) {
  const geometry = mesh.geometry.clone()
  const positions = geometry.getAttribute('position')
  const index = geometry.getIndex()
  if (!index) return geometry

  const vertex = new Vector3()
  const covered = new Uint8Array(positions.count)
  for (let i = 0; i < positions.count; i++) {
    const { x, y, z } = vertex.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld)
    covered[i] = Number(isCoveredByGarment(x, y, z))
  }
  const visible: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    if (!covered[a] && !covered[b] && !covered[c]) visible.push(a, b, c)
  }
  geometry.setIndex(visible)
  return geometry
}

function BodyLayer({ model, body, dark, translucent = false }: { model: Model; body: Body; dark: boolean; translucent?: boolean }) {
  const { scene } = useGLTF(assetUrl(modelAsset(body, model)), false)
  const needsTrim = model === 'skin' && body === 'male'
  const material = useRef<MeshStandardMaterial>(null)
  const copy = useMemo(() => {
    const clone = scene.clone(true)
    if (needsTrim) {
      clone.updateMatrixWorld()
      clone.traverse((object) => {
        if (object instanceof Mesh) object.geometry = trimCoveredSkin(object)
      })
    }
    return clone
  }, [needsTrim, scene])
  useEffect(() => () => {
    if (needsTrim) {
      copy.traverse((object) => {
        if (object instanceof Mesh) object.geometry.dispose()
      })
    }
  }, [copy, needsTrim])
  useLayoutEffect(() => {
    copy.traverse((object) => {
      if (object instanceof Mesh && material.current) object.material = material.current
    })
  }, [copy])

  return (
    <group scale={0.001} onClick={(event) => event.stopPropagation()}>
      <meshStandardMaterial
        ref={material}
        color={modelColors[model][dark ? 1 : 0]}
        side={DoubleSide}
        roughness={0.9}
        transparent={translucent}
        opacity={translucent ? 0.2 : 1}
        depthWrite={!translucent}
      />
      <primitive object={copy} />
    </group>
  )
}

function PlottedPoints({ markers, onSelect, radius }: Pick<Props, 'markers' | 'onSelect'> & { radius: number }) {
  const mesh = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const object = new Object3D()
    const color = new Color()
    const instance = mesh.current
    if (!instance) return
    markers.forEach(({ position, color: hex }, index) => {
      object.position.fromArray(position).multiplyScalar(0.001)
      object.updateMatrix()
      instance.setMatrixAt(index, object.matrix)
      instance.setColorAt(index, color.set(hex))
    })
    instance.instanceMatrix.needsUpdate = true
    if (instance.instanceColor) instance.instanceColor.needsUpdate = true
    instance.computeBoundingSphere()
  }, [markers, radius])

  if (markers.length === 0) return null
  return (
    <instancedMesh key={markers.length} ref={mesh} args={[undefined, undefined, markers.length]} onClick={(event) => {
      if (event.delta > 5 || event.instanceId == null) return
      const marker = markers[event.instanceId]
      if (marker) {
        event.stopPropagation()
        onSelect(marker.pointId, marker.side)
      }
    }}>
      <sphereGeometry args={[radius, 8, 6]} />
      <meshBasicMaterial />
    </instancedMesh>
  )
}

function PathLine({ positions, color, schematic }: Props['paths'][number]) {
  const coordinates = useMemo(() => {
    const pairs: number[] = []
    let walked = 0
    for (let i = 1; i < positions.length; i++) {
      const a = positions[i - 1]
      const b = positions[i]
      const length = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      if (!schematic || walked % 10 < 6) pairs.push(...a.map((axis) => axis / 1000), ...b.map((axis) => axis / 1000))
      walked += length
    }
    return new Float32Array(pairs)
  }, [positions, schematic])
  return (
    <lineSegments>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[coordinates, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color={color} transparent opacity={schematic ? 0.82 : 0.95} />
    </lineSegments>
  )
}

function CameraControls({ action, onOrient, onView, heightMm }: Pick<Props, 'action' | 'onOrient' | 'onView' | 'heightMm'>) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const size = useThree((state) => state.size)
  const controls = useRef<OrbitControlsImpl>(null)
  const centerY = heightMm / 2000
  const aspect = useRef(size.width / Math.max(1, size.height))
  aspect.current = size.width / Math.max(1, size.height)

  useLayoutEffect(() => {
    const orbit = controls.current
    if (!orbit) return

    if ('zoom' in action) {
      const offset = camera.position.clone().sub(orbit.target)
      const distance = Math.min(orbit.maxDistance, Math.max(orbit.minDistance, offset.length() * action.zoom))
      camera.position.copy(orbit.target).add(offset.setLength(distance))
    } else if ('focus' in action) {
      const position = new Vector3(...action.focus).multiplyScalar(0.001)
      const direction = action.normal
        ? new Vector3(...action.normal).normalize()
        : new Vector3(position.x * 1.8, 0.12, position.z).normalize()
      if (action.normal) direction.addScaledVector(surfaceTangent(direction), 0.75).normalize()
      orbit.target.copy(position)
      camera.position.copy(position).addScaledVector(direction, action.normal ? 0.3 : 0.52)
    } else {
      const distance = Math.max(3.4, 1.5 / Math.max(0.24, aspect.current))
      orbit.target.set(0, centerY, 0)
      camera.position.copy(orbit.target).addScaledVector(new Vector3(...viewVectors[action.view]), distance)
    }
    orbit.update()
    updateOrientation()
  }, [action, camera, centerY])

  // The camera's horizontal axis determines which patient side projects to screen right.
  function updateOrientation() {
    const orbit = controls.current
    if (!orbit) return
    const offset = camera.position.clone().sub(orbit.target)
    if (Math.abs(offset.z) < Math.abs(offset.x) * 0.2) {
      onOrient(offset.x > 0 ? 'left-near' : 'right-near')
    } else {
      onOrient(offset.z >= 0 ? 'front' : 'back')
    }

    const centered = orbit.target.distanceToSquared(new Vector3(0, centerY, 0)) < 0.0001
    const direction = offset.normalize()
    const view = centered && (Object.keys(viewVectors) as View[]).find((name) =>
      direction.dot(new Vector3(...viewVectors[name])) > 0.996,
    )
    onView(view || null)
  }

  return <OrbitControls ref={controls} makeDefault enableDamping minDistance={0.2} maxDistance={8} onChange={updateOrientation} />
}

function Ready({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady])
  return null
}

function SceneContent({ body, heightMm, layers, markers, needles, selected, paths, action, dark, onSelect, onOrient, onView, onReady }: Props) {
  const innerLayer = layers.bone || layers.muscle
  return (
    <>
      <ambientLight intensity={dark ? 1.35 : 1.5} />
      <directionalLight position={[-3, 4, 5]} intensity={2.1} color="#fff3de" />
      <directionalLight position={[3, 1, -4]} intensity={1.8} color="#e2eaff" />
      <CameraControls action={action} onOrient={onOrient} onView={onView} heightMm={heightMm} />
      {body && <Suspense fallback={null}>
        {layers.bone && <BodyLayer model="bone" body={body} dark={dark} />}
        {layers.muscle && <BodyLayer model="muscle" body={body} dark={dark} translucent={layers.bone} />}
        {layers.skin && <>
          <BodyLayer model="skin" body={body} dark={dark} translucent={innerLayer} />
          {body !== 'female' && <BodyLayer model="garment" body={body} dark={dark} />}
        </>}
        <Ready key={body} onReady={onReady} />
        {paths.map((path) => <PathLine key={path.id} {...path} />)}
        <PlottedPoints markers={markers} onSelect={onSelect} radius={'focus' in action && action.normal ? 0.002 : 0.005} />
        {needles.map((needle) => <NeedleMesh key={needle.id} needle={needle} dark={dark} />)}
        {selected && <group position={selected.position.map((axis) => axis / 1000) as Position}>
          <mesh renderOrder={3}>
            <sphereGeometry args={[0.011, 16, 10]} />
            <meshBasicMaterial color={dark ? '#ffd9a0' : '#fff4dc'} depthTest={false} depthWrite={false} transparent opacity={0.95} />
          </mesh>
          <mesh renderOrder={4}>
            <sphereGeometry args={[0.006, 16, 10]} />
            <meshBasicMaterial color="#b34b36" depthTest={false} depthWrite={false} transparent />
          </mesh>
        </group>}
      </Suspense>}
    </>
  )
}

class ModelBoundary extends Component<{ body: Body | null; children: ReactNode; fallback: ReactNode }, { body: Body | null; failed: boolean }> {
  state = { body: this.props.body, failed: false }

  static getDerivedStateFromProps(props: { body: Body | null }, state: { body: Body | null }) {
    return props.body === state.body ? null : { body: props.body, failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export default function BodyScene(props: Props) {
  return (
    <ModelBoundary body={props.body} fallback={<div className="scene-message" role="alert">无法载入 3D 模型。请确认已构建图谱资源，并启用 WebGL。</div>}>
      <Canvas
        aria-label={props.body ? `${bodyLabels[props.body]}人体 3D 模型` : '人体 3D 模型'}
        fallback={<div className="scene-message" role="alert">当前浏览器无法使用 WebGL。</div>}
        camera={{ fov: 33, near: 0.015, far: 50, position: [0, 0.855, 3.4] }}
        dpr={[1, 1.75]}
        frameloop="demand"
      >
        <SceneContent {...props} />
      </Canvas>
    </ModelBoundary>
  )
}
