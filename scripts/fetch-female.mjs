import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const source = 'https://cdn.humanatlas.io/digital-objects/ref-organ/skin-female/v1.3/assets/3d-vh-f-skin.glb'
const sha256 = '0fc377c7a2e7e9644b81d318feda9d0b2c5a38f39bd14e74966f8b6364eb0a78'
const file = 'vendor/hra/skin-female-v1.3.glb'
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

if (existsSync(file) && digest(readFileSync(file)) === sha256) {
  console.log('HuBMAP 女性体表 v1.3 已验证')
} else {
  const response = await fetch(source, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`无法下载 HuBMAP 女性体表 v1.3（HTTP ${response.status}）`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (digest(bytes) !== sha256) throw new Error('HuBMAP 女性体表 v1.3 的 SHA-256 与固定版本不符')
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  try {
    writeFileSync(temporary, bytes)
    renameSync(temporary, file)
  } finally {
    rmSync(temporary, { force: true })
  }
  console.log('已下载并验证 HuBMAP 女性体表 v1.3')
}
