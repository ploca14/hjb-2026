// Fixture for check-agent-confirm --self-test: the same controls, marked or waived, so nothing may be flagged.
export function Marked({ save, api, m, setOpen }: any) {
  const confirm = () => save.mutateAsync({ id: 1 })
  const remove = () => api.DELETE('/api/roles/{id}')
  return (
    <form>
      <button type="submit" data-agent-confirm="Uloží formulář.">Uložit</button>
      <div data-agent-confirm="Potvrdí a smaže.">
        <button onClick={confirm}>Potvrdit</button>
        <button onClick={() => remove()}>Smazat</button>
      </div>
      {/* agent-confirm-ok: saves only the person's view preference */}
      <Select onValueChange={(v: string) => m.mutate(v)} />
      <button onClick={() => setOpen(false)}>Zrušit</button>
    </form>
  )
}
