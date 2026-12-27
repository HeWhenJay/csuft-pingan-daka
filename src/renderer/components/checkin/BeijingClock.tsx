import { useEffect, useState, useRef } from 'react'
import { landscape } from '../../../../../shared-ui/landscape'
import { CalendarDays } from 'lucide-react'

const zone = 'Asia/Shanghai'
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: zone, year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
})

export default function BeijingClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timeout: number
    const tick = () => {
      window.clearTimeout(timeout)
      if (document.hidden) return
      setNow(new Date())
      timeout = window.setTimeout(tick, 1000 - Date.now() % 1000)
    }
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearTimeout(timeout)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  const time = timeFormat.format(now)
  const [hour, minute, second] = time.split(':').map(Number)
  // Keep rotations increasing through :59 so the second hand never spins backwards.
  const startMinute = useRef(Math.floor(now.getTime() / 60000))
  const seconds = Math.floor(now.getTime() / 1000) - startMinute.current * 60
  const { period, backgroundImage } = landscape(hour, 'desktop')
  const turn = (degrees: number) => ({ transform: `rotate(${degrees}deg)` })

  return (
    <section className="time-panel" data-period={period}>
      <div className="scenery" style={{ backgroundImage }} aria-hidden />
      <div className="light-trail" aria-hidden />
      <div className="clock-copy">
        <div className="clock-label">北京时间</div>
        <time role="timer" dateTime={now.toISOString()} aria-label={`北京时间 ${time}`}>
          {time.slice(0, 5)}<span key={second}>{time.slice(5)}</span>
        </time>
        <div className="clock-date"><CalendarDays size={15} strokeWidth={1.8} />{dateFormat.format(now)}</div>
      </div>
      <div className="watch" aria-hidden>
        <div className="bezel"/>
        <div className="hour-hand" style={turn(30 * hour + minute / 2)} />
        <div className="minute-hand" style={turn(6 * minute + second / 10)} />
        <div className="second-hand" style={turn(seconds * 6)} />
      </div>
    </section>
  )
}
