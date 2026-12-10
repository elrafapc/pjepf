import { useState } from 'react'
import { BottomSheet } from './BottomSheet.tsx'
import { Button } from './Button.tsx'
import { InfoIcon } from './icons.tsx'

type InfoTipProps = {
  /** What the help is about; names the button ("Ajuda: <title>") and the sheet. */
  title: string
  text: string
}

const text = {
  label: (title: string) => `Ajuda: ${title}`,
  close: 'Fechar',
}

/** Small ⓘ button (44px hit area) that opens a short help sheet. */
export function InfoTip({ title, text: help }: InfoTipProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="icon-btn info-tip"
        aria-label={text.label(title)}
        // Reading help changes nothing, so a closed month lets it through.
        data-closed-exempt
        onClick={() => setOpen(true)}
      >
        <InfoIcon size={18} />
      </button>
      <BottomSheet
        open={open}
        title={title}
        onClose={() => setOpen(false)}
        action={
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {text.close}
          </Button>
        }
      >
        <p className="t-body">{help}</p>
      </BottomSheet>
    </>
  )
}
