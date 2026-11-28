import { useEffect, useState } from 'react'
import { BRAND, CODE_ALPHABET, CODE_LENGTH } from '../shared/config'
import { Avatar } from './Avatar'
import { AvatarMaker } from './AvatarMaker'
import { type Lang, LANGS, langStore, loadProfile, navigate, type Profile, saveProfile, setLang, t } from './lib'
import { Room } from './Room'
import { Icon, MuteToggle, Sheet } from './ui'

const ROOM_PATH = new RegExp(`^/r/([${CODE_ALPHABET}]{${CODE_LENGTH}})/?$`, 'i')

export function App() {
  const lang = langStore.use()
  const [path, setPath] = useState(location.pathname)
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined) // undefined = still loading
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = BRAND.name
  }, [lang])
  useEffect(() => {
    void loadProfile().then(setProfile)
    const onPop = () => setPath(location.pathname)
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  const save = (p: Profile) => {
    setProfile(p)
    setEditing(false)
    void saveProfile(p)
  }

  if (profile === undefined) return null
  const code = path.match(ROOM_PATH)?.[1]?.toUpperCase()

  // First-timers (or evicted Safari storage) make a profile first. The room code stays in the URL.
  if (code && !profile) {
    return (
      <main className="screen screen-maker">
        <p className="maker-joining">{t('joiningRoom', { code })}</p>
        <AvatarMaker initial={null} onDone={save} firstTime />
      </main>
    )
  }

  const nav = (
    <header className="nav">
      {profile ? (
        <button className="me-chip" onClick={() => setEditing(true)} aria-label={t('editProfile')}>
          <Avatar a={profile.avatar} size={34} />
          <span className="me-name" dir="auto">{profile.name}</span>
          <Icon name="pencil" size={16} />
        </button>
      ) : (
        <span className="nav-brand">{BRAND.name}</span>
      )}
      <div className="nav-tools">
        <label className="lang">
          <span className="sr-only">{t('language')}</span>
          <select value={lang} onChange={e => setLang(e.target.value as Lang)}>
            {Object.entries(LANGS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <MuteToggle />
      </div>
    </header>
  )

  return (
    <>
      {code && profile ? (
        <Room code={code} profile={profile} nav={nav} />
      ) : (
        <Landing profile={profile} nav={nav} onNeedProfile={() => setEditing(true)} />
      )}
      <Sheet open={editing} onClose={() => setEditing(false)} label={t('editProfile')} wide>
        <AvatarMaker initial={profile} onDone={save} firstTime={!profile} />
      </Sheet>
    </>
  )
}

function Landing({ profile, nav, onNeedProfile }: { profile: Profile | null; nav: React.ReactNode; onNeedProfile: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const valid = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`).test(code)

  const host = async () => {
    if (!profile) return onNeedProfile()
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/rooms', { method: 'POST' })
      const j = (await r.json()) as { code?: string; error?: string }
      if (!r.ok) throw new Error(j.error)
      navigate(`/r/${j.code}`)
    } catch (e) {
      setError((e as Error).message === 'rateLimited' ? t('err_rateLimited') : t('err_createFailed'))
      setBusy(false)
    }
  }

  return (
    <main className="screen screen-landing">
      {nav}
      <section className="hero">
        <div className="hero-tag" aria-hidden="true">
          <div className="hero-tag-band">{BRAND.name}</div>
          <div className="hero-tag-body">?</div>
        </div>
        <h1 className="hero-title">{t('tagline')}</h1>
        <p className="hero-sub">{t('description')}</p>
      </section>

      <section className="start">
        <button className="btn btn-primary btn-block" onClick={host} disabled={busy}>
          {busy ? t('creatingRoom') : t('hostGame')}
        </button>
        <form
          className="join"
          onSubmit={e => {
            e.preventDefault()
            if (valid) navigate(`/r/${code}`)
          }}
        >
          <label className="sr-only" htmlFor="code">{t('roomCode')}</label>
          <input
            id="code"
            className="input input-code"
            value={code}
            placeholder={t('roomCodePlaceholder')}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            inputMode="text"
            enterKeyHint="go"
            maxLength={CODE_LENGTH}
            onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH))}
          />
          <button className="btn btn-secondary" disabled={!valid}>{t('join')}</button>
        </form>
        {code.length === CODE_LENGTH && !valid && <p className="hint" role="status">{t('codeLooksWrong')}</p>}
        {error && <p className="hint hint-error" role="alert">{error}</p>}
      </section>

      <footer className="foot">{t('footNote')}</footer>
    </main>
  )
}
