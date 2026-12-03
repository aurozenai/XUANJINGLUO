import { useEffect, useState } from 'react'
import { assetUrl } from './data'
import type { AlternateBody, Body, BodyLayout } from './data'

export function useBodyLayout(body: Body) {
  const [layouts, setLayouts] = useState<Partial<Record<AlternateBody, BodyLayout>>>({})
  const [failedBody, setFailedBody] = useState<AlternateBody>()
  const layout = body === 'male' ? undefined : layouts[body]

  useEffect(() => {
    if (body === 'male' || layout) return

    const controller = new AbortController()
    setFailedBody(undefined)
    fetch(assetUrl(`data/body-${body}.v1.json`), { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`体表数据请求失败（HTTP ${response.status}）`)
        return response.json() as Promise<BodyLayout>
      })
      .then((data) => {
        if (data.schemaVersion !== 1 || data.model !== body || !Number.isFinite(data.heightMm)
          || data.heightMm <= 0 || !data.coordinates || !data.paths) throw new Error('体表资源版本不符')
        if (!controller.signal.aborted) setLayouts((current) => ({ ...current, [body]: data }))
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailedBody(body)
      })
    return () => controller.abort()
  }, [body, layout])

  return { layout, available: body === 'male' || Boolean(layout), failed: body === failedBody }
}
