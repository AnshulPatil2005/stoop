import { useOutletContext } from 'react-router-dom'
import type { BlockData, useBlock } from './useBlock'

export type BlockCtx = Omit<ReturnType<typeof useBlock>, 'data'> & {
  data: BlockData
  isCaptain: boolean
}

export function useBlockCtx(): BlockCtx {
  return useOutletContext<BlockCtx>()
}
