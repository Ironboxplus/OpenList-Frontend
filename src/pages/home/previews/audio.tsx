import "aplayer/dist/APlayer.min.css"
import "./audio.css"
import APlayer from "aplayer"
import { createSignal, onCleanup, onMount } from "solid-js"
import { useLink, useRouter, useT, useTitle } from "~/hooks"
import { getMainColor, getSetting, getSettingBool, objStore } from "~/store"
import { ObjType, StoreObj } from "~/types"
import { baseName, fsGet, asPreview } from "~/utils"
import { bindMediaSession, showNowPlaying } from "./media-session"

const Preview = () => {
  const t = useT()
  const { previewLink, previewPage } = useLink()
  const { searchParams } = useRouter()
  let audios = objStore.objs.filter((obj) => obj.type === ObjType.AUDIO)
  if (audios.length === 0 || searchParams["from"] === "search") {
    audios = [objStore.obj]
  }
  let ap: any
  // the track playing names the page (useTitle is a hook: it belongs here,
  // not in the player's play handler, where it ran outside any owner, P1-10)
  const [playing, setPlaying] = createSignal<string>()
  useTitle(() => playing() ?? document.title)
  let unbindSession = () => {}
  const objToAudio = (obj: StoreObj) => {
    let lrc = undefined
    const lrcObj = objStore.objs.find((o) => {
      return baseName(o.name) === baseName(obj.name) && o.name.endsWith(".lrc")
    })
    if (lrcObj) {
      lrc = previewLink(lrcObj, true)
    }
    let cover = undefined
    const coverObj = objStore.objs.find((o) => {
      return (
        o.type === ObjType.IMAGE &&
        (baseName(o.name).toLowerCase() === baseName(obj.name).toLowerCase() ||
          baseName(o.name).toLowerCase() === "front" ||
          baseName(o.name).toLowerCase() === "cover" ||
          baseName(o.name).toLowerCase() === "folder")
      )
    })
    if (coverObj) {
      cover = previewLink(coverObj, true)
    } else {
      cover =
        obj.thumb ||
        getSetting("audio_cover") ||
        "https://res.oplist.org/logo/logo.svg"
    }
    const audio = {
      name: obj.name,
      artist: "Unknown",
      // Use objStore.raw_url for current file (has correct auth tokens from backend)
      // Use rawLink for other files in playlist
      url:
        obj.name === objStore.obj.name
          ? asPreview(objStore.raw_url)
          : previewLink(obj, true),
      cover: cover,
      lrc: lrc,
    }
    if (objStore.provider === "NeteaseMusic") {
      const matched = obj.name.match(/((.+)\s-\s)?(.+)\.(mp3|flac)/)
      audio.artist = matched?.[2] || "Unknown"
      audio.name = matched?.[3] || obj.name
      const lrcURL = new URL(previewPage(obj).replace(/\.(mp3|flac)/, ".lrc"))
      audio.lrc = decodeURIComponent(lrcURL.pathname)
    }
    return audio
  }
  onMount(() => {
    ap = new APlayer({
      container: document.querySelector("#audio-player"),
      mini: false,
      // Started below, once the current file is selected: APlayer's own
      // autoplay plays the first track, and switching tracks while playing
      // calls audio.play() without handling its rejection (a page error when
      // the browser blocks autoplay).
      autoplay: false,
      theme: getMainColor(),
      loop: "all",
      order: "list",
      preload: "auto",
      volume: 1.0,
      mutex: true,
      listFolded: false,
      lrcType: objStore.provider === "NeteaseMusic" ? 1 : 3,
      audio: audios.map(objToAudio),
    })

    // Apply monkey patch to fix https://github.com/DIYgod/APlayer/issues/283
    const _switch = ap.lrc.switch
    const _update = ap.lrc.update
    ap.lrc.switch = (index: any) => {
      ap.lrc.update = () => {}
      _switch.call(ap.lrc, index)
      ap.lrc.update = _update
    }

    if (objStore.provider === "NeteaseMusic") {
      ap.on("loadstart", () => {
        const i = ap.list.index
        if (!ap.list.audios[i].lrc) return
        const lrcURL = ap.list.audios[i].lrc
        fsGet(lrcURL).then((resp) => {
          ap.lrc.async = true
          ap.lrc.parsed[i] = undefined
          ap.list.audios[i].lrc = asPreview(resp.data.raw_url)
          ap.lrc.switch(i) // fetch lrc into `parsed`
          ap.list.audios[i].lrc = ""
          ap.lrc.async = false
        })
      })
    }
    const curIndex = audios.findIndex((obj) => obj.name === objStore.obj.name)
    if (curIndex !== -1) {
      ap.list.switch(curIndex)
    }
    if (getSettingBool("audio_autoplay")) {
      // As APlayer.play(), plus telling the user when the browser refused to
      // start without a click: the player stays paused with its play button.
      ap.setUIPlaying()
      ap.audio.play()?.catch((e: DOMException) => {
        ap.setUIPaused()
        if (e.name === "NotAllowedError")
          ap.notice(t("home.preview.click_to_play"), 0)
      })
      ap.on("play", () => ap.notice("", 1))
    }
    unbindSession = bindMediaSession({
      seek: (t) => ap.seek(t),
      previous: ap.list.audios.length > 1 ? () => ap.skipBack() : undefined,
      next: ap.list.audios.length > 1 ? () => ap.skipForward() : undefined,
    })
    ap.on("play", () => {
      const current = ap.list.audios[ap.list.index]
      setPlaying(current.name)
      showNowPlaying({
        title: current.name,
        artist: current.artist === "Unknown" ? undefined : current.artist,
        cover: current.cover,
      })
    })
  })
  onCleanup(() => {
    unbindSession()
    ap?.destroy()
  })
  return <div class="w-full" id="audio-player" />
}

export default Preview
