// Stream the score through the existing effects mixer. A full decoded copy
// of a three-minute stereo track would take about 75 MB per board.
export function battleMusic(win = window, doc = document, src = '/art/bg-sound.mp3') {
  const level = .18
  let context, master, track, gain, active = false, away = false, enabled = false
  function sync() {
    if (!active || !enabled || away || doc.hidden || !master) {
      if (track && !track.paused) track.pause()
      return
    }
    try {
      if (!track) {
        const media = new win.Audio()
        media.loop = true
        const mixer = context.createGain()
        gain = mixer.gain
        gain.value = level
        context.createMediaElementSource(media).connect(mixer)
        mixer.connect(master)
        media.src = src
        track = media
      }
      // A blocked start is retried by the mixer's next user gesture.
      if (track.paused && !track.error) track.play().catch(() => {})
    } catch {} // Missing media support must never interrupt the battle.
  }
  doc.addEventListener('visibilitychange', sync)
  win.addEventListener('pagehide', () => { away = true; sync() })
  win.addEventListener('pageshow', () => { away = false; sync() })
  return {
    mix(ctx, output, audible) {
      context = ctx
      master = output
      enabled = audible
      sync()
    },
    playback(playing, reset = false) {
      active = playing
      sync()
      if (reset && track) {
        track.currentTime = 0
        gain.cancelScheduledValues(context.currentTime)
        gain.value = level
      }
    },
    duck() {
      if (!track || track.paused) return
      const t = context.currentTime
      gain.cancelScheduledValues(t)
      gain.setTargetAtTime(.085, t, .035)
      gain.setTargetAtTime(level, t + 1, .35)
    }
  }
}

export const viennaScore='art/vienna/siege-of-vienna.mp3'
