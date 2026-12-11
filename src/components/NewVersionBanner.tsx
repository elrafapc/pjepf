import { Button } from '../ui/Button.tsx'
import { useNewVersion } from './useNewVersion.ts'

const text = { available: 'Nova versão disponível ·', reload: 'Recarregar' }

const reloadPage = () => window.location.reload()

/**
 * Offers the newer deploy. The page is only reloaded by the button, never on its own, so a form
 * being filled is not lost; an open sheet covers the banner.
 */
export function NewVersionBanner({ onReload = reloadPage }: { onReload?: () => void }) {
  if (!useNewVersion()) return null
  return (
    <div className="version-banner" role="status">
      <span className="t-label">{text.available}</span>
      <Button variant="ghost" onClick={onReload}>
        {text.reload}
      </Button>
    </div>
  )
}
