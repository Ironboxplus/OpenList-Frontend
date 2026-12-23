// P1-20: the editors read their `:id` once, when made; going from one item's
// editor to another's, the router kept the page on the first item.
import {
  memoryIntegration,
  Route,
  Router,
  Routes,
  useNavigate,
  useParams,
} from "@solidjs/router"
import { cleanup, render, waitFor } from "@solidjs/testing-library"
import { onCleanup } from "solid-js"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("~/features/settings/SettingsHome", () => ({
  SettingsHome: () => null,
}))
vi.mock("~/features/shell/states", () => ({ Forbidden: () => null }))
vi.mock("~/store", () => ({ me: () => ({}) }))

import { perId } from "../routes"

afterEach(cleanup)

const made: string[] = []
const left: string[] = []

/** An editor as the four are written: its id read once, when it is made. */
const Editor = () => {
  const { id } = useParams()
  made.push(id)
  onCleanup(() => left.push(id))
  return <p data-testid="editing">{id}</p>
}

let go!: (to: string) => void
const Nav = () => {
  go = useNavigate()
  return null
}

describe("an editor of one item", () => {
  it("is made anew for another item's address", async () => {
    made.length = 0
    left.length = 0
    const { getByTestId } = render(() => (
      <Router source={memoryIntegration()}>
        <Nav />
        <Routes>
          <Route path="/" component={() => null} />
          <Route path="/edit/:id" component={perId(Editor)} />
        </Routes>
      </Router>
    ))
    go("/edit/1")
    await waitFor(() => expect(getByTestId("editing").textContent).toBe("1"))
    go("/edit/2")
    await waitFor(() => expect(getByTestId("editing").textContent).toBe("2"))
    expect(made).toEqual(["1", "2"])
    expect(left).toEqual(["1"])
  })
})
