import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Quaternion, Vector3 } from 'three'
import type { Group } from 'three'
import type { Position } from '../atlas/data'
import type { SimulatedNeedle } from './simulation'
import { needleFrame } from './simulation'

export function surfaceTangent(normal: Vector3) {
  const reference = Math.abs(normal.y) > 0.97 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0)
  return reference.addScaledVector(normal, -reference.dot(normal)).normalize()
}

export function needleDirection(normal: Position, angle: number, azimuth: number) {
  const outward = new Vector3(...normal).normalize()
  const around = azimuth * Math.PI / 180
  const tilt = angle * Math.PI / 180
  const tangent = surfaceTangent(outward).applyAxisAngle(outward, around)
  return tangent.multiplyScalar(Math.cos(tilt)).addScaledVector(outward, -Math.sin(tilt)).normalize()
}

export function NeedleMesh({ needle, dark }: { needle: SimulatedNeedle; dark: boolean }) {
  const group = useRef<Group>(null)
  const handle = useRef<Group>(null)
  const invalidate = useThree((state) => state.invalidate)
  const motionPreference = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const base = useMemo(() => new Vector3(...needle.origin).multiplyScalar(0.001), [needle.origin])
  const axis = useMemo(() => needleDirection(needle.normal, needle.angle, needle.azimuth), [needle.normal, needle.angle, needle.azimuth])
  const rotation = useMemo(() => new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.clone().negate()), [axis])
  const length = needle.lengthMm / 1000
  const radius = needle.diameterMm / 2000
  const handleLength = 0.012
  const tipLength = 0.0008

  function draw() {
    if (!group.current || !handle.current) return
    const frame = needleFrame(needle, Date.now(), motionPreference.matches)
    group.current.position.copy(base).addScaledVector(axis, frame.tipMm / 1000)
    group.current.visible = frame.visible
    handle.current.rotation.y = frame.roll
    if (frame.moving) invalidate()
  }

  useLayoutEffect(() => {
    draw()
    invalidate()
  })
  useFrame(draw)

  return (
    <group ref={group} quaternion={rotation} renderOrder={2}>
      <mesh position-y={tipLength / 2}>
        <cylinderGeometry args={[radius, 0, tipLength, 6]} />
        <meshStandardMaterial color={dark ? '#e3f2f0' : '#325553'} roughness={0.3} />
      </mesh>
      <mesh position-y={(length + tipLength) / 2}>
        <cylinderGeometry args={[radius, radius, length - tipLength, 8]} />
        <meshStandardMaterial color={dark ? '#e3f2f0' : '#325553'} roughness={0.3} />
      </mesh>
      <group ref={handle} position-y={length} renderOrder={2}>
        <mesh position-y={handleLength / 2}>
          <cylinderGeometry args={[0.0011, 0.0009, handleLength, 10]} />
          <meshStandardMaterial color={dark ? '#79c8b4' : '#286557'} roughness={0.44} />
        </mesh>
        <mesh position={[0.0011, handleLength * 0.69, 0]}>
          <boxGeometry args={[0.0007, 0.005, 0.0008]} />
          <meshBasicMaterial color={dark ? '#f5ddbb' : '#ab543b'} />
        </mesh>
      </group>
    </group>
  )
}
