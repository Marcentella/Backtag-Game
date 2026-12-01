import { useId, useState } from 'react'
import { ACCESSORIES, BODIES, COLOR_ORDER, COLORS, EYES, MOUTHS, randomAvatar, type Avatar as AvatarData } from '../shared/avatar'
import { cleanText } from '../shared/game'
import { NICK_MAX } from '../shared/config'
import { Avatar } from './Avatar'
import { type MsgKey, play, type Profile, t } from './lib'
import { Icon } from './ui'

type Tab = 'color' | 'body' | 'face' | 'extras'
const TABS: Tab[] = ['color', 'body', 'face', 'extras']
const range = (n: number) => Array.from({ length: n }, (_, i) => i)

export function AvatarMaker({ initial, onDone, firstTime }: { initial: Profile | null; onDone: (p: Profile) => void; firstTime?: boolean }) {
  const [a, setA] = useState<AvatarData>(initial?.avatar ?? randomAvatar())
  const [name, setName] = useState(initial?.name ?? '')
  const [tab, setTab] = useState<Tab>('color')
  const [spin, setSpin] = useState(0)
  const nameId = useId()
  const clean = cleanText(name, NICK_MAX)

  const set = (i: number, v: number) => {
    const n = [...a] as AvatarData
    n[i] = v
    setA(n)
  }
  const toggle = (bit: number) => set(4, a[4] ^ (1 << bit))
  const with_ = (i: number, v: number) => {
    const n = [...a] as AvatarData
    n[i] = v
    return n
  }

  return (
    <form
      className="maker"
      onSubmit={e => {
        e.preventDefault()
        if (clean) onDone({ name: clean, avatar: a })
      }}
    >
      <h1 className="maker-title">{firstTime ? t('makerTitleNew') : t('makerTitleEdit')}</h1>

      <div className="maker-stage">
        <div className="maker-preview" key={spin}>
          <Avatar a={a} size={168} label={t('yourAvatar')} />
        </div>
        <button
          type="button"
          className="icon-btn maker-dice"
          aria-label={t('randomize')}
          title={t('randomize')}
          onClick={() => {
            setA(randomAvatar())
            setSpin(s => s + 1)
            play('tap')
          }}
        >
          <Icon name="dice" />
        </button>
      </div>

      <label className="field" htmlFor={nameId}>
        <span className="field-label">{t('nickname')}</span>
        <input
          id={nameId}
          className="input input-name"
          value={name}
          maxLength={NICK_MAX * 2}
          autoComplete="nickname"
          enterKeyHint="done"
          placeholder={t('nicknamePlaceholder')}
          onChange={e => setName(e.target.value)}
        />
      </label>

      <div className="seg" role="tablist" aria-label={t('avatarParts')}>
        {TABS.map(x => (
          <button
            key={x}
            type="button"
            role="tab"
            aria-selected={tab === x}
            className="seg-btn"
            onClick={() => setTab(x)}
          >
            {t(`tab_${x}` as MsgKey)}
          </button>
        ))}
      </div>

      <div className="maker-panel" role="tabpanel">
        {tab === 'color' && (
          <div className="swatches">
            {COLOR_ORDER.map((i, k) => (
              <button
                key={i}
                type="button"
                className="swatch"
                style={{ background: COLORS[i] }}
                aria-pressed={a[0] === i}
                aria-label={t('colorN', { n: k + 1 })}
                onClick={() => set(0, i)}
              />
            ))}
          </div>
        )}
        {tab === 'body' && (
          <div className="options">
            {range(BODIES).map(i => (
              <Option key={i} a={with_(1, i)} on={a[1] === i} label={t('bodyN', { n: i + 1 })} onClick={() => set(1, i)} />
            ))}
          </div>
        )}
        {tab === 'face' && (
          <>
            <p className="maker-sub">{t('eyes')}</p>
            <div className="options">
              {range(EYES).map(i => (
                <Option key={i} a={with_(2, i)} on={a[2] === i} label={t('eyesN', { n: i + 1 })} onClick={() => set(2, i)} crop />
              ))}
            </div>
            <p className="maker-sub">{t('mouth')}</p>
            <div className="options">
              {range(MOUTHS).map(i => (
                <Option key={i} a={with_(3, i)} on={a[3] === i} label={t('mouthN', { n: i + 1 })} onClick={() => set(3, i)} crop />
              ))}
            </div>
          </>
        )}
        {tab === 'extras' && (
          <>
            <p className="maker-sub">{t('extrasHint')}</p>
            <div className="options">
              {ACCESSORIES.map((x, bit) => (
                <Option
                  key={x}
                  a={with_(4, 1 << bit)}
                  on={(a[4] & (1 << bit)) !== 0}
                  label={t(`acc_${x}` as MsgKey)}
                  onClick={() => toggle(bit)}
                  caption
                />
              ))}
            </div>
          </>
        )}
      </div>

      <div className="maker-foot">
        <button className="btn btn-primary btn-block" disabled={!clean}>
          {firstTime ? t('makerDoneNew') : t('makerDoneEdit')}
        </button>
      </div>
    </form>
  )
}

function Option({ a, on, label, onClick, crop, caption }: { a: AvatarData; on: boolean; label: string; onClick: () => void; crop?: boolean; caption?: boolean }) {
  return (
    <button type="button" className="option" data-crop={crop || undefined} aria-pressed={on} aria-label={label} title={label} onClick={onClick}>
      <Avatar a={a} size={crop ? 64 : 56} face={crop} />
      {caption && <span className="option-cap" aria-hidden="true">{label}</span>}
    </button>
  )
}
