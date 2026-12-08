import { PlusIcon } from './icons.tsx'

/** Floating "+ Gasto" above the bottom nav. */
export function FabGasto({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="fab-gasto" onClick={onClick}>
      <PlusIcon size={20} />
      Gasto
    </button>
  )
}
