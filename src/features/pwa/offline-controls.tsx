import { useEffect, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Download } from 'lucide-react'
import { AppDialog } from '@/components/ui/app-dialog'
import { Button } from '@/components/ui/button'
import { assetUrl } from '../atlas/data'
import { modelCacheName, offlineModelAssets } from '../atlas/model-assets'

interface InstallEvent extends Event {
  prompt(): Promise<unknown>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

async function countModels() {
  const cache = await caches.open(modelCacheName)
  const matches = await Promise.all(offlineModelAssets.map((path) => cache.match(assetUrl(path))))
  return matches.filter((response) => response?.ok).length
}

export function OfflineControls({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const [connected, setConnected] = useState(navigator.onLine)
  const [registered, setRegistered] = useState(false)
  const [prompt, setPrompt] = useState<InstallEvent | null>(null)
  const [installed, setInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
  const [cached, setCached] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const [registerError, setRegisterError] = useState(false)
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    immediate: true,
    onRegisterError: () => setRegisterError(true),
  })

  useEffect(() => {
    let active = true
    const install = (event: Event) => {
      event.preventDefault()
      setPrompt(event as InstallEvent)
    }
    const installed = () => { setInstalled(true); setPrompt(null) }
    const updateNetwork = () => setConnected(navigator.onLine)
    navigator.serviceWorker?.ready.then(() => { if (active) setRegistered(true) }).catch(() => {})
    window.addEventListener('beforeinstallprompt', install)
    window.addEventListener('appinstalled', installed)
    window.addEventListener('online', updateNetwork)
    window.addEventListener('offline', updateNetwork)
    return () => {
      active = false
      window.removeEventListener('beforeinstallprompt', install)
      window.removeEventListener('appinstalled', installed)
      window.removeEventListener('online', updateNetwork)
      window.removeEventListener('offline', updateNetwork)
    }
  }, [])

  useEffect(() => {
    if (!open || !registered || !('caches' in window) || downloading) return
    let active = true
    void countModels().then((count) => { if (active) setCached(count) }, () => {
      if (active) setError('模型缓存无法读取。')
    })
    return () => { active = false }
  }, [open, registered, downloading])

  async function download() {
    setError('')
    setDownloading(true)
    try {
      const cache = await caches.open(modelCacheName)
      let count = await countModels()
      for (const path of offlineModelAssets) {
        const url = assetUrl(path)
        const previous = await cache.match(url)
        if (previous?.ok) continue
        const response = await fetch(url)
        if (!response.ok) throw new Error('模型下载失败。')
        const bytes = await response.clone().arrayBuffer()
        if (bytes.byteLength < 12 || new DataView(bytes).getUint32(0, true) !== 0x46546c67) {
          throw new Error('下载资源不是有效的 GLB 模型。')
        }
        await cache.put(url, response)
        setCached(++count)
      }
      setCached(await countModels())
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '模型下载失败。')
    } finally {
      setDownloading(false)
    }
  }

  async function install() {
    if (!prompt) return
    const event = prompt
    setPrompt(null)
    setError('')
    try {
      await event.prompt()
      if ((await event.userChoice).outcome === 'accepted') setInstalled(true)
    } catch {
      setError('无法打开安装提示，可使用浏览器菜单安装。')
    }
  }

  const complete = cached === offlineModelAssets.length
  return <>
    <button className="footer-link" type="button" onClick={() => { setError(''); onOpen() }}>
      {needRefresh ? '应用有更新' : '安装与离线'}
    </button>
    {open && <AppDialog title="安装与离线" icon={<Download size={19} aria-hidden="true" />} closeLabel="关闭安装与离线" onClose={onClose}>
      <div className="offline-panel">
        <section>
          <h3>安装玄经络</h3>
          {installed ? <p className="plan-note">已安装到此设备。</p> : <>
            {prompt && <Button className="plan-primary" onClick={() => void install()}>安装应用</Button>}
            <p className="plan-note">也可使用浏览器菜单安装。在 iPhone 或 iPad 上，可从 Safari 的分享菜单添加到主屏幕。</p>
          </>}
        </section>
        <section>
          <div className="plan-section-heading"><h3>离线模型</h3><span>{connected ? '在线' : '离线'}</span></div>
          {registered ? <>
            <p className="plan-note" role="status">{complete ? '全部模型已准备好，可离线切换图层。' : `已缓存 ${cached} / ${offlineModelAssets.length} 个模型文件。`}</p>
            <progress aria-label="离线模型缓存进度" value={cached} max={offlineModelAssets.length} />
            <Button disabled={!connected || downloading || complete || !('caches' in window)} onClick={() => void download()}>
              {downloading ? '正在下载…' : '下载全部离线模型'}
            </Button>
          </> : <p className="plan-note">{registerError ? '离线服务注册失败。' : import.meta.env.DEV ? '请打开生产预览使用安装和离线缓存。' : '正在准备离线服务…'}</p>}
        </section>
        {needRefresh && <section>
          <h3>应用更新</h3>
          <p className="plan-note">刷新会结束当前页面上的模拟会话。已保存的本地记录会保留。</p>
          <Button className="plan-primary" onClick={() => void updateServiceWorker(true).catch(() => setError('应用更新失败，请稍后重试。'))}>更新并刷新</Button>
        </section>}
        {error && <p className="plan-error" role="alert">{error}</p>}
      </div>
    </AppDialog>}
  </>
}
