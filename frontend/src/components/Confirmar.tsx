import { useState, type ReactNode } from 'react'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'

/** Confirmação para ações sensíveis. Renderiza o gatilho e abre o diálogo ao clicar. */
export function Confirmar({
  titulo,
  descricao,
  rotuloAcao,
  aoConfirmar,
  destrutiva,
  gatilho,
}: {
  titulo: string
  descricao: ReactNode
  rotuloAcao: string
  aoConfirmar: () => Promise<unknown> | void
  destrutiva?: boolean
  gatilho: (abrir: () => void) => ReactNode
}) {
  const [aberto, setAberto] = useState(false)
  const [executando, setExecutando] = useState(false)
  return (
    <>
      {gatilho(() => setAberto(true))}
      <AlertDialog open={aberto} onOpenChange={(v) => !executando && setAberto(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{titulo}</AlertDialogTitle>
            <AlertDialogDescription>{descricao}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={executando}>Cancelar</AlertDialogCancel>
            <Button
              variant={destrutiva ? 'destructive' : 'default'}
              disabled={executando}
              onClick={async () => {
                setExecutando(true)
                try {
                  await aoConfirmar()
                  setAberto(false)
                } finally {
                  setExecutando(false)
                }
              }}
            >
              {rotuloAcao}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
