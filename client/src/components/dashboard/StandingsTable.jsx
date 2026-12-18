import { useState, useRef } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { Target, Trophy, Crown, Star, Download } from "lucide-react"
import { toPng } from "html-to-image"
import { teamsApi } from "../../lib/api"
import { cn } from "../../lib/utils"
import { useTopScorers, useTeamLeaguePlayoffs, useFixtures } from "../../lib/queries"
import { TeamAvatar, TeamLogoIcon } from "../common/TeamLogo"
import PlayerAvatarIcon from "../common/PlayerAvatarIcon"
import RankBadge from "../common/RankBadge"
import { useRankChanges } from "../../hooks/useRankChanges"
import { getAvatarById } from "../../lib/avatars"
import teamLeagueTrophy from "../../../images/Team League.png"
import goldenBoot from "../../../images/Golden Boot.png"
import appLogo from "../../../images/logo.png"

// ── Export branding (edit these to rebrand the exported images) ───────────────
const BRAND_NAME = "Fluxion Arena League"
const BRAND_SITE = "fluxionarena.com"

const TABLE_COLS = "44px 1fr 34px 34px 34px 34px 44px 44px 50px 64px"
const BOOT_COLS  = "44px 1fr 150px 64px"
const RANK_TONES = [
  { color: "#34d399", bg: "linear-gradient(90deg, rgba(16,185,129,0.20), rgba(16,185,129,0.04))" },
  { color: "#60a5fa", bg: "linear-gradient(90deg, rgba(59,130,246,0.20), rgba(59,130,246,0.04))" },
  { color: "#fbbf24", bg: "linear-gradient(90deg, rgba(245,158,11,0.20), rgba(245,158,11,0.04))" },
  { color: "#a78bfa", bg: "linear-gradient(90deg, rgba(139,92,246,0.20), rgba(139,92,246,0.04))" },
  { color: "#22d3ee", bg: "linear-gradient(90deg, rgba(6,182,212,0.20), rgba(6,182,212,0.04))" },
]
const MEDAL_TONES = [
  { color: "#f59e0b", bg: "linear-gradient(90deg, rgba(245,158,11,0.16), rgba(245,158,11,0.03))" },
  { color: "#cbd5e1", bg: "linear-gradient(90deg, rgba(148,163,184,0.12), rgba(148,163,184,0.02))" },
  { color: "#d97706", bg: "linear-gradient(90deg, rgba(217,119,6,0.16), rgba(217,119,6,0.03))" },
]

// One playoff match card — shows both teams, the score once played, and
// highlights the winner in green. `label` is the match name shown above it.
function PlayoffMatchCard({ label, match }) {
  const isCompleted = match?.status === "completed"
  const t1Won = isCompleted && match.winnerTeamId === match.team1Id
  const t2Won = isCompleted && match.winnerTeamId === match.team2Id
  return (
    <div className="bg-pitch-800 border border-surface-border rounded-xl px-4 py-3 w-full max-w-[15rem]">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 text-center">{label}</p>
      <div className="flex items-center justify-between">
        <span className={cn("text-sm font-medium truncate flex-1 inline-flex items-center gap-1.5",
          !match?.team1Name ? "text-slate-600 italic" : t1Won ? "text-emerald-400" : "text-white"
        )}>
          <TeamLogoIcon logoUrl={match?.team1Logo} name={match?.team1Name} />
          {match?.team1Name ?? "TBD"}
        </span>
        <span className="text-xs font-mono text-slate-500 px-2 flex-shrink-0">
          {isCompleted ? match.team1Score : ""}
        </span>
      </div>
      <div className="flex items-center justify-between mt-1">
        <span className={cn("text-sm font-medium truncate flex-1 inline-flex items-center gap-1.5",
          !match?.team2Name ? "text-slate-600 italic" : t2Won ? "text-emerald-400" : "text-white"
        )}>
          <TeamLogoIcon logoUrl={match?.team2Logo} name={match?.team2Name} />
          {match?.team2Name ?? "TBD"}
        </span>
        <span className="text-xs font-mono text-slate-500 px-2 flex-shrink-0">
          {isCompleted ? match.team2Score : ""}
        </span>
      </div>
      {!isCompleted && (!match?.team1Name || !match?.team2Name) && (
        <p className="text-[10px] text-slate-600 text-center mt-1.5">Awaiting</p>
      )}
    </div>
  )
}

export default function StandingsTable({ teams, players, onPlayerClick, view: controlledView, onViewChange }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const leagueRankChanges  = useRankChanges("league-table", teams.map(t => t.id))
  const [internalView, setInternalView] = useState("table")
  const view    = controlledView || internalView
  const setView = onViewChange || setInternalView
  const { data: scorers = [] } = useTopScorers()
  const scorerRankChanges = useRankChanges("league-golden-boot", scorers.map(s => s.id))

  // Best Player — pre-compute here so the hook is always called unconditionally
  const bpPlayers = players.map(p => ({ ...p }))
  const bpSorted = [...bpPlayers].sort((a, b) =>
    (b.bestPlayerPoints - a.bestPlayerPoints) || (b.bestPlayerMatches - a.bestPlayerMatches) || a.name.localeCompare(b.name)
  )
  const bpMax = bpSorted[0]?.bestPlayerPoints || 1
  const bpRankChanges = useRankChanges("best-player-ranking", bpSorted.map(p => p.id))
  const { data: playoffsData } = useTeamLeaguePlayoffs()
  const { data: fixtures = [] } = useFixtures()
  const [activeFixtureRound, setActiveFixtureRound] = useState(1)

  // Export
  const exportRef = useRef(null)
  const goldenBootExportRef = useRef(null)
  const bestPlayerExportRef = useRef(null)
  const [exporting, setExporting] = useState(false)
  const [logoDataUrls, setLogoDataUrls] = useState({}) // teamId → base64 data URL
  const [activeExport, setActiveExport] = useState(null) // "table" | "boot" | "best" | null — card is shown on-screen while captured (like Fixtures export)
  const [scorerAvatars, setScorerAvatars] = useState({}) // playerId → base64 avatar
  const exportDate = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
  const [logoByName, setLogoByName]     = useState({}) // teamName → base64 data URL

  // Pre-fetch a single image as a base64 data URL (bypasses CORS taint in canvas)
  async function fetchAsDataUrl(url) {
    if (!url) return null
    try {
      const res = await fetch(url)
      const blob = await res.blob()
      return await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = reject
        reader.readAsDataURL(blob)
      })
    } catch {
      return null
    }
  }

  // Resolve every team's logo to a base64 data URL (by id and by name).
  // Uses team.logoUrl when the list already has it, otherwise fetches it from
  // GET /teams/:id/logo (the list endpoints leave logos out — they are large).
  async function loadTeamLogos() {
    const entries = await Promise.all(
      teams.map(async t => {
        let src = null
        // Same source the Fixtures export uses (works for every team)
        try {
          const r = await teamsApi.logo(t.id)
          src = r?.logoUrl || null
        } catch { /* fall through to list value */ }
        if (!src) src = t.logoUrl || null
        if (!src) return null
        try {
          const data = src.startsWith("data:") ? src : await fetchAsDataUrl(src)
          return data ? [t, data] : null
        } catch { return null }
      })
    )
    const byId = {}, byName = {}
    for (const e of entries) {
      if (!e) continue
      byId[e[0].id] = e[1]
      byName[e[0].name] = e[1]
    }
    setLogoDataUrls(byId)
    setLogoByName(byName)
  }

  // Wait for React to paint the logos, make sure every <img> has loaded,
  // then capture twice (first call is a warmup that avoids blank output).
  async function captureCard(el) {
    await new Promise(r => setTimeout(r, 300))
    await Promise.all(
      [...el.querySelectorAll("img")].map(img =>
        img.complete ? Promise.resolve() : new Promise(res => { img.onload = img.onerror = res })
      )
    )
    const opts = { cacheBust: true, pixelRatio: 2, width: el.scrollWidth, height: el.scrollHeight }
    await toPng(el, opts)
    return toPng(el, opts)
  }

  async function runExport(ref, filename, key) {
    if (!ref.current || exporting) return
    setExporting(true)
    setActiveExport(key)
    try {
      await loadTeamLogos()
      if (key === "boot") {
        const av = await Promise.all(scorers.slice(0, 10).map(async sc => {
          const src = sc.avatarUrl || getAvatarById(sc.avatarId)?.thumb
          return [sc.id, src ? await fetchAsDataUrl(src) : null]
        }))
        setScorerAvatars(Object.fromEntries(av.filter(([, v]) => v)))
      }
      const dataUrl = await captureCard(ref.current)
      const a = document.createElement("a")
      a.href = dataUrl
      a.download = filename
      a.click()
    } catch (e) {
      console.error("Export failed", e)
    } finally {
      setExporting(false)
      setActiveExport(null)
    }
  }

  const handleExport           = () => runExport(exportRef,           "Auction Tour - Points Table.png", "table")
  const handleGoldenBootExport = () => runExport(goldenBootExportRef, "Auction Tour - Golden Boot.png", "boot")
  const handleBestPlayerExport = () => runExport(bestPlayerExportRef, "Auction Tour - Best Players.png", "best")

  // Group fixtures by round number; also derive which leg each round belongs to
  // (leg 1 = first half, leg 2 = return leg).  When the leg column is missing
  // from older rows we fall back to comparing against the midpoint round.
  const roundsByNumber = fixtures.reduce((acc, f) => {
    (acc[f.round] ??= []).push(f)
    return acc
  }, {})
  const allRoundNumbers = Object.keys(roundsByNumber).map(Number).sort((a, b) => a - b)

  // Determine leg for each round number.  If `leg` is on the fixture rows, use
  // it directly (majority vote per round).  Otherwise split at the midpoint.
  const midRound = allRoundNumbers.length > 0
    ? allRoundNumbers[Math.floor(allRoundNumbers.length / 2) - 1]
    : 0
  const roundLeg = {}
  for (const r of allRoundNumbers) {
    const sample = roundsByNumber[r][0]
    roundLeg[r] = sample?.leg != null ? sample.leg : (r <= midRound ? 1 : 2)
  }

  // Progressive-unlock: a round is browsable once every fixture in every
  // earlier round is completed.
  const firstIncompleteRound = allRoundNumbers.find(r => roundsByNumber[r].some(f => f.status !== "completed"))
  const unlockedFixtureRounds = firstIncompleteRound != null
    ? allRoundNumbers.filter(r => r <= firstIncompleteRound)
    : allRoundNumbers
  const currentFixtureRound = unlockedFixtureRounds.includes(activeFixtureRound)
    ? activeFixtureRound
    : (unlockedFixtureRounds[unlockedFixtureRounds.length - 1] ?? 1)
  const visibleFixtures = roundsByNumber[currentFixtureRound] || []

  // Count completed matches for a "X / Y played" indicator
  const totalFixtures   = fixtures.length
  const completedCount  = fixtures.filter(f => f.status === "completed").length
  const firstHalfTotal  = fixtures.filter(f => roundLeg[f.round] === 1).length
  const firstHalfDone   = fixtures.filter(f => roundLeg[f.round] === 1 && f.status === "completed").length
  const inReturnLeg     = firstHalfDone === firstHalfTotal && firstHalfTotal > 0

  return (
    <div className="card overflow-hidden">
      {/* Hidden export card — Points Table */}
      <div style={{ position: "fixed", top: 0, left: activeExport === "table" ? 0 : -9999, width: 700, zIndex: activeExport === "table" ? 9999 : -1, opacity: activeExport === "table" ? 1 : 0, pointerEvents: "none" }}>
        <div ref={exportRef} style={{ width: 700, background: "linear-gradient(180deg,#0b1428 0%,#080d1c 100%)", fontFamily: "Inter, system-ui, sans-serif", borderRadius: 24, overflow: "hidden", border: "1px solid rgba(255,255,255,0.06)" }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", gap: 20, padding: "28px 29px 26px", background: "linear-gradient(135deg,#0d2040 0%,#0a1224 60%,#080d1c 100%)", borderBottom: "2px solid rgba(59,130,246,0.25)" }}>
            <img src={appLogo} alt="" style={{ width: 54, height: 54, borderRadius: 14, objectFit: "cover", flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <p style={{ color: "#64748b", fontSize: 11, fontWeight: 600, letterSpacing: 5, textTransform: "uppercase", margin: "0 0 6px" }}>{BRAND_NAME}</p>
              <p style={{ color: "#ffffff", fontSize: 30, fontWeight: 800, letterSpacing: -0.5, textTransform: "uppercase", margin: "0 0 6px", lineHeight: 1 }}>Auction Tour</p>
              <p style={{ color: "#60a5fa", fontSize: 12, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", margin: 0 }}>Season Standings</p>
            </div>
            <span style={{ color: "#64748b", fontSize: 12, alignSelf: "flex-start", marginTop: 6 }}>{exportDate}</span>
          </div>

          {/* Column header */}
          <div style={{ display: "grid", gridTemplateColumns: TABLE_COLS, alignItems: "center", padding: "0 20px", height: 36, background: "rgba(255,255,255,0.02)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
            {["#", "Team", "P", "W", "D", "L", "GF", "GA", "GD", "Pts"].map(h => (
              <span key={h} style={{ color: h === "Pts" ? "#a78bfa" : "#475569", fontSize: 11, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", textAlign: h === "Team" ? "left" : "center" }}>{h}</span>
            ))}
          </div>

          {/* Rows */}
          {teams.map((team, i) => {
            const tone = RANK_TONES[i]
            const logoSrc = logoDataUrls[team.id] || null
            const gd = Number(team.gd)
            return (
              <div key={team.id} style={{
                display: "grid", gridTemplateColumns: TABLE_COLS, alignItems: "center",
                padding: "0 20px", height: 55,
                background: tone ? tone.bg : "transparent",
                borderBottom: "1px solid rgba(255,255,255,0.04)",
              }}>
                <div style={{ display: "flex", justifyContent: "center" }}>
                  {tone ? (
                    <span style={{ width: 22, height: 22, borderRadius: 6, border: `1px solid ${tone.color}`, background: "rgba(255,255,255,0.03)", color: tone.color, fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{team.position}</span>
                  ) : (
                    <span style={{ color: "#475569", fontSize: 13, fontWeight: 600 }}>{team.position}</span>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, overflow: "hidden", paddingLeft: 4 }}>
                  {logoSrc ? (
                    <img src={logoSrc} alt="" style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: `2px solid ${tone ? tone.color + "55" : "rgba(255,255,255,0.1)"}` }} />
                  ) : (
                    <div style={{ width: 32, height: 32, borderRadius: "50%", background: "rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <span style={{ color: "#64748b", fontSize: 10, fontWeight: 700 }}>{team.name?.slice(0, 2).toUpperCase()}</span>
                    </div>
                  )}
                  <span style={{ color: tone ? "#ffffff" : "#94a3b8", fontSize: 15, fontWeight: tone ? 800 : 500, textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{team.name}</span>
                </div>
                <span style={{ color: "#64748b", fontSize: 14, textAlign: "center" }}>{team.played}</span>
                <span style={{ color: "#34d399", fontSize: 14, fontWeight: 700, textAlign: "center" }}>{team.won}</span>
                <span style={{ color: "#64748b", fontSize: 14, textAlign: "center" }}>{team.drawn}</span>
                <span style={{ color: "#fb7185", fontSize: 14, fontWeight: 700, textAlign: "center" }}>{team.lost}</span>
                <span style={{ color: "#64748b", fontSize: 14, textAlign: "center" }}>{team.gf}</span>
                <span style={{ color: "#64748b", fontSize: 14, textAlign: "center" }}>{team.ga}</span>
                <span style={{ color: gd > 0 ? "#34d399" : gd < 0 ? "#fb7185" : "#64748b", fontSize: 14, fontWeight: 700, textAlign: "center" }}>{gd > 0 ? `+${gd}` : gd}</span>
                <div style={{ display: "flex", justifyContent: "center" }}>
                  <span style={{ minWidth: 36, height: 30, padding: "0 6px", borderRadius: 8, border: `1px solid ${tone ? tone.color + "66" : "rgba(255,255,255,0.08)"}`, background: tone ? tone.color + "22" : "rgba(255,255,255,0.04)", color: tone ? tone.color : "#ffffff", fontSize: 16, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{team.points}</span>
                </div>
              </div>
            )
          })}

          {/* Footer */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 29px", height: 44, background: "rgba(0,0,0,0.35)", borderTop: "2px solid rgba(59,130,246,0.2)" }}>
            <span style={{ color: "#334155", fontSize: 12 }}>{BRAND_SITE}</span>
            <div style={{ display: "flex", gap: 8 }}>
              {["#34d399", "#60a5fa", "#fbbf24"].map(c => <span key={c} style={{ width: 7, height: 7, borderRadius: "50%", background: c }} />)}
            </div>
          </div>
        </div>
      </div>

      {/* Hidden export card — Golden Boot */}
      <div style={{ position: "fixed", top: 0, left: activeExport === "boot" ? 0 : -9999, width: 560, zIndex: activeExport === "boot" ? 9999 : -1, opacity: activeExport === "boot" ? 1 : 0, pointerEvents: "none" }}>
        <div ref={goldenBootExportRef} style={{ width: 560, background: "linear-gradient(180deg,#0b1428 0%,#080d1c 100%)", fontFamily: "Inter, system-ui, sans-serif", borderRadius: 24, overflow: "hidden", border: "1px solid rgba(255,255,255,0.06)" }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", gap: 20, padding: "28px 29px 26px", background: "linear-gradient(135deg,#1f1706 0%,#0e1222 55%,#080d1c 100%)", borderBottom: "2px solid rgba(245,158,11,0.3)" }}>
            <img src={appLogo} alt="" style={{ width: 54, height: 54, borderRadius: 14, objectFit: "cover", flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <p style={{ color: "#64748b", fontSize: 11, fontWeight: 600, letterSpacing: 5, textTransform: "uppercase", margin: "0 0 6px" }}>{BRAND_NAME}</p>
              <p style={{ color: "#ffffff", fontSize: 30, fontWeight: 800, letterSpacing: -0.5, textTransform: "uppercase", margin: "0 0 6px", lineHeight: 1 }}>Golden Boot</p>
              <p style={{ color: "#f59e0b", fontSize: 12, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", margin: 0 }}>Auction Tour · Top Scorers</p>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
              <img src={goldenBoot} alt="" style={{ width: 56, height: 56, objectFit: "contain" }} />
              <span style={{ color: "#64748b", fontSize: 12 }}>{exportDate}</span>
            </div>
          </div>

          {/* Column header */}
          <div style={{ display: "grid", gridTemplateColumns: BOOT_COLS, alignItems: "center", padding: "0 20px", height: 36, background: "rgba(255,255,255,0.02)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
            {["#", "Player", "Team", "Goals"].map(h => (
              <span key={h} style={{ color: h === "Goals" ? "#f59e0b" : "#475569", fontSize: 11, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", textAlign: h === "Goals" ? "center" : "left" }}>{h}</span>
            ))}
          </div>

          {/* Rows */}
          {scorers.slice(0, 10).map((scorer, idx) => {
            const medal = MEDAL_TONES[idx]
            const avatar = scorerAvatars[scorer.id]
            const teamLogo = logoByName[scorer.team]
            return (
              <div key={scorer.id} style={{
                display: "grid", gridTemplateColumns: BOOT_COLS, alignItems: "center",
                padding: "0 20px", height: idx < 3 ? 55 : 54,
                background: medal ? medal.bg : "transparent",
                borderBottom: "1px solid rgba(255,255,255,0.04)",
              }}>
                <div style={{ display: "flex", justifyContent: "flex-start", paddingLeft: 4 }}>
                  {medal ? (
                    <span style={{ width: 24, height: 24, borderRadius: "50%", background: medal.color, color: "#0b1020", fontSize: 12, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 0 0 3px ${medal.color}33` }}>{idx + 1}</span>
                  ) : (
                    <span style={{ color: "#475569", fontSize: 14, fontWeight: 600 }}>{idx + 1}</span>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 14, overflow: "hidden" }}>
                  {avatar ? (
                    <img src={avatar} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: `2px solid ${medal ? medal.color + "88" : "rgba(255,255,255,0.12)"}` }} />
                  ) : (
                    <div style={{ width: 40, height: 40, borderRadius: "50%", background: "#1e3a6e", border: `2px solid ${medal ? medal.color + "88" : "rgba(255,255,255,0.12)"}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <span style={{ color: "#dbeafe", fontSize: 16, fontWeight: 800 }}>{scorer.name?.[0]?.toUpperCase()}</span>
                    </div>
                  )}
                  <span style={{ color: medal ? "#ffffff" : "#cbd5e1", fontSize: 15, fontWeight: medal ? 800 : 500, textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scorer.name}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, overflow: "hidden" }}>
                  {teamLogo && <img src={teamLogo} alt="" style={{ width: 26, height: 26, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />}
                  <span style={{ color: "#64748b", fontSize: 12, fontWeight: 500, textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{scorer.team ?? "—"}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "center" }}>
                  <span style={{ minWidth: 40, height: idx === 0 ? 34 : 30, padding: "0 8px", borderRadius: 9, border: `1px solid ${medal ? medal.color + "77" : "rgba(255,255,255,0.08)"}`, background: medal ? medal.color + "1f" : "rgba(255,255,255,0.04)", color: medal ? medal.color : "#ffffff", fontSize: idx === 0 ? 20 : 17, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{scorer.goals}</span>
                </div>
              </div>
            )
          })}

          {/* Footer */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 29px", height: 44, background: "rgba(0,0,0,0.35)", borderTop: "2px solid rgba(245,158,11,0.2)" }}>
            <span style={{ color: "#334155", fontSize: 12 }}>{BRAND_SITE}</span>
            <div style={{ display: "flex", gap: 8 }}>
              {["#f59e0b", "#94a3b8", "#f97316"].map(c => <span key={c} style={{ width: 7, height: 7, borderRadius: "50%", background: c }} />)}
            </div>
          </div>
        </div>
      </div>

      {/* Hidden export card — Best Players */}
      <div style={{ position: "fixed", top: 0, left: activeExport === "best" ? 0 : -9999, width: 480, zIndex: activeExport === "best" ? 9999 : -1, opacity: activeExport === "best" ? 1 : 0, pointerEvents: "none" }}>
        <div ref={bestPlayerExportRef} style={{ background: "#0f1923", padding: 24, fontFamily: "sans-serif", borderRadius: 12 }}>
          <div style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: 14, marginBottom: 16, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, background: "rgba(52,211,153,0.15)", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <span style={{ color: "#34d399", fontSize: 20 }}>⭐</span>
            </div>
            <div>
              <p style={{ color: "#64748b", fontSize: 11, textTransform: "uppercase", letterSpacing: 2, margin: "0 0 4px" }}>Pes Park · Auction Tour</p>
              <p style={{ color: "#ffffff", fontSize: 20, fontWeight: 800, margin: 0 }}>Best Players</p>
            </div>
          </div>
          {bpSorted.slice(0, 10).map((player, idx) => {
            const isFirst = idx === 0
            return (
              <div key={player.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "9px 4px", borderBottom: "1px solid rgba(255,255,255,0.05)", background: isFirst ? "rgba(52,211,153,0.06)" : "transparent" }}>
                <span style={{ color: isFirst ? "#34d399" : "#64748b", fontSize: 13, fontWeight: 700, width: 24, textAlign: "center", flexShrink: 0 }}>{idx + 1}</span>
                <span style={{ color: isFirst ? "#ffffff" : "#e2e8f0", fontSize: 13, fontWeight: 600, flex: 1 }}>{player.name}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 6, color: "#94a3b8", fontSize: 11 }}>
                  {logoByName[player.teamName] && <img src={logoByName[player.teamName]} alt="" style={{ width: 20, height: 20, borderRadius: 4, objectFit: "contain", flexShrink: 0 }} />}
                  {player.teamName ?? "—"}
                </span>
                <span style={{ color: isFirst ? "#34d399" : "#ffffff", fontSize: 14, fontWeight: 800, minWidth: 28, textAlign: "right" }}>{player.bestPlayerPoints}</span>
              </div>
            )
          })}
          <p style={{ color: "#1e3a5f", fontSize: 10, textAlign: "center", marginTop: 14, marginBottom: 0 }}>pespark.in</p>
        </div>
      </div>

      {/* Header with dropdown */}
      <div className="px-5 py-4 border-b border-surface-border flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          {view === "bestplayer" ? (
            <div className="w-9 h-9 rounded-lg bg-emerald-400/15 flex items-center justify-center flex-shrink-0">
              <Star className="w-5 h-5 text-emerald-400" />
            </div>
          ) : (
            <img
              src={view === "scorers" ? goldenBoot : teamLeagueTrophy}
              alt={view === "scorers" ? "Golden Boot" : "Points Table"}
              className="w-9 h-9 object-contain flex-shrink-0"
            />
          )}
          <div>
            <p className="section-label mb-0.5">Points Table</p>
            <h2 className="text-base font-semibold text-white">
              {view === "table" ? "Season standings" : view === "fixtures" ? "Fixtures" : view === "playoffs" ? "Playoffs" : view === "bestplayer" ? "Best Player" : "Golden Boot"}
            </h2>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {view === "table" && teams.length > 0 && (
            <button
              onClick={handleExport}
              disabled={exporting}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-600/40 text-slate-400 hover:text-white hover:border-slate-500 text-xs font-semibold transition-colors disabled:opacity-40">
              <Download className="w-3.5 h-3.5" />
              {exporting ? "Exporting…" : "Download"}
            </button>
          )}
          {view === "scorers" && scorers.length > 0 && (
            <button
              onClick={handleGoldenBootExport}
              disabled={exporting}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-600/40 text-slate-400 hover:text-white hover:border-slate-500 text-xs font-semibold transition-colors disabled:opacity-40">
              <Download className="w-3.5 h-3.5" />
              {exporting ? "Exporting…" : "Download"}
            </button>
          )}
          {view === "bestplayer" && bpSorted.length > 0 && (
            <button
              onClick={handleBestPlayerExport}
              disabled={exporting}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-600/40 text-slate-400 hover:text-white hover:border-slate-500 text-xs font-semibold transition-colors disabled:opacity-40">
              <Download className="w-3.5 h-3.5" />
              {exporting ? "Exporting…" : "Download"}
            </button>
          )}
          <select
            value={view}
            onChange={e => setView(e.target.value)}
            className="bg-pitch-800 border border-surface-border rounded-xl px-3 py-1.5 text-sm text-white focus:outline-none focus:border-accent/40 transition-colors"
          >
            <option value="table">Points Table</option>
            <option value="fixtures">Fixtures</option>
            <option value="playoffs">Playoffs</option>
            <option value="scorers">Golden Boot</option>
            <option value="bestplayer">Best Player</option>
          </select>
        </div>
      </div>

      {/* Fixtures — round-by-round results, only revealing a round once
          every fixture in the round before it is completed */}
      {view === "fixtures" && (
        fixtures.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-slate-500">No fixtures generated yet</p>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-0 border-b border-surface-border/60">
              {/* Phase headers + round buttons */}
              {[1, 2].map(legNum => {
                const legRounds = unlockedFixtureRounds.filter(r => roundLeg[r] === legNum)
                if (legRounds.length === 0) return null
                const legDone = legRounds.every(r => roundsByNumber[r].every(f => f.status === "completed"))
                return (
                  <div key={legNum}>
                    <div className="flex items-center gap-2 px-5 pt-2.5 pb-1">
                      <span className={cn(
                        "text-[10px] font-bold uppercase tracking-wider",
                        legNum === 2 ? "text-amber-400/80" : "text-slate-500"
                      )}>
                        {legNum === 1 ? "First Half" : "⟳ Return Leg"}
                      </span>
                      {legDone && legNum === 1 && (
                        <span className="text-[9px] text-emerald-400/70 font-semibold tracking-wide">✓ Done</span>
                      )}
                    </div>
                    <div className="flex gap-1.5 px-5 pb-2.5 overflow-x-auto">
                      {legRounds.map(r => (
                        <button key={r} onClick={() => setActiveFixtureRound(r)}
                          className={cn("px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors",
                            r === currentFixtureRound
                              ? legNum === 2 ? "bg-amber-500/80 text-white" : "bg-accent text-white"
                              : "bg-pitch-800 text-slate-500 hover:text-white"
                          )}>
                          Round {r}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
            <div>
              {visibleFixtures.map(f => {
                const isCompleted = f.status === "completed"
                const homeWon = isCompleted && f.homeScore > f.awayScore
                const awayWon = isCompleted && f.awayScore > f.homeScore
                return (
                  <div key={f.id} className="flex items-center justify-between px-5 py-3 border-b border-surface-border/50">
                    <span
                      className={cn("flex-1 min-w-0 flex items-center justify-end gap-1.5 truncate font-medium text-right pr-3",
                        homeWon ? "text-emerald-400" : "text-white"
                      )}>
                      {f.home ?? "TBD"}
                      <TeamLogoIcon logoUrl={f.homeLogo} name={f.home} />
                    </span>
                    <span className="flex-shrink-0 text-xs px-2">
                      {isCompleted ? (
                        <span className="font-mono font-bold text-white bg-pitch-800 px-2 py-0.5 rounded">
                          {f.homeScore} - {f.awayScore}
                        </span>
                      ) : (
                        <span className="text-slate-600">vs</span>
                      )}
                    </span>
                    <span
                      className={cn("flex-1 min-w-0 flex items-center gap-1.5 truncate font-medium pl-3",
                        awayWon ? "text-emerald-400" : "text-white"
                      )}>
                      <TeamLogoIcon logoUrl={f.awayLogo} name={f.away} />
                      {f.away ?? "TBD"}
                    </span>
                  </div>
                )
              })}
            </div>
          </>
        )
      )}

      {/* Playoffs */}
      {view === "playoffs" && (
        !playoffsData?.matches || playoffsData.matches.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <Trophy className="w-6 h-6 text-slate-600 mx-auto mb-2" />
            <p className="text-sm text-slate-500">Playoffs haven't started yet</p>
            <p className="text-xs text-slate-600 mt-1">They'll appear here once the group stage finishes</p>
          </div>
        ) : (() => {
          const find = (type) => playoffsData.matches.find(m => m.matchType === type)
          const q1 = find("qualifier1"), elim = find("eliminator"), ko = find("knockout"), q2 = find("qualifier2"), final = find("final")
          const championName = final?.status === "completed"
            ? (final.winnerTeamId === final.team1Id ? final.team1Name : final.team2Name)
            : null
          return (
            <div className="px-5 py-8">
              {championName && (
                <div className="flex items-center justify-center gap-2 mb-6 text-gold">
                  <Trophy className="w-5 h-5" />
                  <span className="font-bold text-lg">{championName}</span>
                  <span className="text-sm text-slate-400">are Auction Tour Champions!</span>
                </div>
              )}
              <div className="flex flex-col items-center gap-6">
                <div className="flex flex-wrap items-start justify-center gap-6 w-full">
                  <div className="flex flex-col items-center gap-1.5">
                    <PlayoffMatchCard label="Qualifier 1 · 1st v 2nd" match={q1} />
                    <p className="text-[10px] text-slate-600">Winner → Final · Loser → Qualifier 2</p>
                  </div>
                  <div className="flex flex-col items-center gap-1.5">
                    <PlayoffMatchCard label="Eliminator · 4th v 5th" match={elim} />
                    <p className="text-[10px] text-slate-600">Winner → Knockout Round · Loser is out (5th)</p>
                  </div>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <PlayoffMatchCard label="Knockout Round · 3rd v Eliminator winner" match={ko} />
                  <p className="text-[10px] text-slate-600">Winner → Qualifier 2 · Loser is out (4th)</p>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <PlayoffMatchCard label="Qualifier 2" match={q2} />
                  <p className="text-[10px] text-slate-600">Winner → Final · Loser is out (3rd)</p>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <PlayoffMatchCard label="Final" match={final} />
                </div>
              </div>
            </div>
          )
        })()
      )}

      {/* Auction Tour Points Table */}
      {view === "table" && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-surface-border">
                {["#", "Team", "P", "W", "D", "L", "GF", "GA", "GD", "Pts"].map((h) => (
                  <th
                    key={h}
                    className={cn(
                      "py-2.5 text-xs font-semibold text-slate-500 tracking-wide",
                      h === "Team" ? "text-left px-4" : "text-center px-2",
                      h === "Pts"  && "text-gold"
                    )}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {teams.map((team) => {
                const pos     = Number(team.position)
                const isFirst = pos === 1
                return (
                  <tr
                    key={team.id}
                    onClick={() => navigate(`/team-roster/${team.id}?${searchParams.toString()}`)}
                    className={cn(
                      "border-b border-surface-border/50 transition-colors cursor-pointer",
                      "table-row-hover",
                      isFirst && "bg-gold/5 border-l-2 border-l-gold/60"
                    )}
                  >
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center gap-0.5">
                        <span className={cn("text-sm font-medium",
                          pos <= 5 ? "text-emerald-400" : "text-slate-500"
                        )}>{pos}</span>
                        <RankBadge change={leagueRankChanges[team.id]} />
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <TeamAvatar
                          teamId={team.id}
                          logoUrl={team.logoUrl}
                          name={team.name}
                          fallbackClassName={isFirst ? "bg-gold/25 text-gold" : "bg-surface-border text-slate-400"}
                        />
                        <span className={cn("font-medium", isFirst ? "text-gold" : "text-slate-300")}>
                          {team.name}
                        </span>
                      </div>
                    </td>
                    {[team.played, team.won, team.drawn, team.lost, team.gf, team.ga].map((val, i) => (
                      <td key={i} className="py-3 px-2 text-center text-slate-400">{val}</td>
                    ))}
                    <td className={cn("py-3 px-2 text-center font-medium text-sm",
                      team.gd > 0 ? "text-emerald-400" : team.gd < 0 ? "text-rose-400" : "text-slate-400"
                    )}>
                      {team.gd > 0 ? `+${team.gd}` : team.gd}
                    </td>
                    <td className={cn(
                      "py-3 px-2 text-center font-bold text-sm",
                      isFirst ? "text-gold" : "text-white"
                    )}>
                      {team.points}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {view === "table" && teams.length >= 4 && (
        <div className="px-5 py-3 border-t border-surface-border/60 flex items-center justify-between gap-4 flex-wrap text-xs text-slate-500">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400/60" /> Top 5 qualify for Playoffs</span>
          {totalFixtures > 0 && (
            <span className={cn(
              "flex items-center gap-1.5 font-medium",
              inReturnLeg ? "text-amber-400/80" : "text-slate-500"
            )}>
              {inReturnLeg ? "⟳ Return Leg · " : ""}
              {completedCount}/{totalFixtures} matches played
            </span>
          )}
        </div>
      )}

      {/* Best Player View */}
      {view === "bestplayer" && (
        bpSorted.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <Star className="w-6 h-6 text-slate-600 mx-auto mb-2" />
            <p className="text-sm text-slate-500">No best player data yet</p>
          </div>
        ) : (
          <div className="divide-y divide-surface-border">
            {bpSorted.map((player, idx) => {
              const isFirst = idx === 0
              const barPct  = (player.bestPlayerPoints / bpMax) * 100
              const preset  = getAvatarById(player.avatarId)
              const avatarSrc = player.avatarUrl || preset?.thumb
              return (
                <div
                  key={player.id}
                  onClick={() => onPlayerClick?.(player)}
                  className={cn(
                    "px-5 py-3.5 flex items-center gap-4 transition-colors cursor-pointer",
                    isFirst ? "bg-emerald-400/5 hover:bg-emerald-400/8" : "hover:bg-surface-hover"
                  )}
                >
                  <div className="w-6 flex-shrink-0 text-center">
                    {isFirst
                      ? <Crown className="w-4 h-4 text-emerald-400 mx-auto" />
                      : <span className="flex items-center gap-0.5"><span className="text-sm font-medium text-slate-500">#{idx + 1}</span><RankBadge change={bpRankChanges[player.id]} /></span>
                    }
                  </div>
                  {avatarSrc ? (
                    <img src={avatarSrc} alt={player.name} className="w-[43px] h-[43px] rounded-lg object-cover flex-shrink-0" />
                  ) : (
                    <div className={cn(
                      "w-[43px] h-[43px] rounded-lg flex items-center justify-center text-sm font-bold flex-shrink-0",
                      isFirst ? "bg-emerald-400/20 text-emerald-400" : "bg-surface-border text-slate-400"
                    )}>
                      {player.name.split(" ").map(n => n[0]).join("")}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <span className={cn("font-semibold text-sm truncate block mb-0.5", isFirst ? "text-white" : "text-slate-300")}>
                      {player.name}
                    </span>
                    <div className="flex items-center gap-1.5 mt-1">
                      <div className="flex-1 h-1 bg-surface-border rounded-full overflow-hidden">
                        <div
                          className={cn("h-full rounded-full transition-all", isFirst ? "bg-emerald-400" : "bg-accent/60")}
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <span className={cn("font-bold text-sm font-mono", isFirst ? "text-emerald-400" : "text-white")}>
                      {player.bestPlayerPoints}
                    </span>
                    <p className="text-xs text-slate-600 mt-0.5">{player.bestPlayerMatches || 0} matches</p>
                  </div>
                </div>
              )
            })}
          </div>
        )
      )}

      {/* Top 10 Goal Scorers View */}
      {view === "scorers" && (
        scorers.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <Target className="w-6 h-6 text-slate-600 mx-auto mb-2" />
            <p className="text-sm text-slate-500">No goals logged yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-border">
                  <th className="py-2.5 px-3 text-center text-xs font-semibold text-slate-500 tracking-wide w-10">#</th>
                  <th className="py-2.5 px-4 text-left text-xs font-semibold text-slate-500 tracking-wide">Player</th>
                  <th className="py-2.5 px-4 text-left text-xs font-semibold text-slate-500 tracking-wide">Team</th>
                  <th className="py-2.5 px-3 text-center text-xs font-semibold text-emerald-400 tracking-wide">Goals</th>
                </tr>
              </thead>
              <tbody>
                {scorers.map((scorer, idx) => {
                  const isFirst = idx === 0
                  const player  = players?.find(p => p.id === scorer.id)
                  return (
                    <tr
                      key={scorer.id}
                      onClick={() => player && onPlayerClick?.(player)}
                      className={cn(
                        "border-b border-surface-border/50 transition-colors",
                        player ? "cursor-pointer table-row-hover" : "",
                        isFirst && "bg-emerald-400/5"
                      )}
                    >
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center gap-0.5">
                          {isFirst
                            ? <span className="rank-gold text-sm">1</span>
                            : <span className="text-slate-500 text-sm">{idx + 1}</span>
                          }
                          <RankBadge change={scorerRankChanges[scorer.id]} />
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={cn("inline-flex items-center gap-2 font-medium", isFirst ? "text-white" : "text-slate-300")}>
                          <PlayerAvatarIcon player={scorer} />
                          {scorer.name}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-400 text-xs">
                        <span className="inline-flex items-center gap-1.5">
                          <TeamLogoIcon logoUrl={scorer.teamLogo} name={scorer.team} />
                          {scorer.team ?? "—"}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className={cn("font-bold font-mono text-sm", isFirst ? "text-emerald-400" : "text-white")}>
                          {scorer.goals}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  )
}